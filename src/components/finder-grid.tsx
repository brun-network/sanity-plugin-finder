import {motion, useDragControls, useReducedMotion} from 'motion/react'
import {Fragment, useEffect, useRef, useState} from 'react'
import {styled} from 'styled-components'
import type {ReactNode} from 'react'

import {Text} from '@sanity/ui'

import {NEST} from '../lib/finder.ts'
import type {Box, View} from '../lib/finder.ts'

// In the list a strip under the last row stays empty canvas: its menu, a marquee, a file drop.
const Grid = styled.div`
  position: relative;
  display: grid;
  grid-template-columns: repeat(
    auto-fill,
    minmax(calc(var(--finder-tile-width, 124px) * var(--finder-scale, 1)), 1fr)
  );
  gap: 24px 12px;
  border-radius: 6px;
  outline: none;

  &[data-list] {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
    padding-bottom: 16px;
  }

  &[data-strip] {
    grid-auto-columns: calc(var(--finder-tile-width, 124px) * var(--finder-scale, 1));
    grid-auto-flow: column;
    grid-template-columns: none;
    width: max-content;
  }

  &:focus-visible [data-active],
  &:focus-visible:not(:has([data-active])) {
    outline: 2px solid var(--card-focus-ring-color);
    outline-offset: 2px;
  }
`

// The padding keeps the focus ring and the lifted tile inside what scrolls.
const Strip = styled.div`
  margin: -16px;
  padding: 16px;
  overflow: auto hidden;
`

// `display: contents` keeps every tile a child of the one grid; its label starts each group on a new row.
const Section = styled.div`
  display: contents;
`

const GroupLabel = styled.div`
  grid-column: 1 / -1;
  margin-bottom: -12px;

  [data-list] & {
    margin: 8px 8px 4px;
  }
  [data-strip] & {
    display: none;
  }
`

/** One tile's slot: only the tile's drawing takes the pointer, the slot itself lets it through. */
const Cell = styled(motion.div)`
  position: relative;
  border-radius: 6px;
  outline: none;
  pointer-events: none;
`

const Fan = styled(motion.div)`
  position: absolute;
  inset: 0;
  z-index: -1;
  transform-origin: 50% calc(50px * var(--finder-scale, 1));

  & * {
    pointer-events: none !important;
  }

  & > div > :not(:first-child) {
    visibility: hidden;
  }
`

const Count = styled.span`
  position: absolute;
  top: -6px;
  right: -6px;
  z-index: 1;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  box-sizing: border-box;
  border-radius: 11px;
  background: var(--card-focus-ring-color);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  line-height: 22px;
  text-align: center;
`

const LIFTED = {scale: 0.9, filter: 'drop-shadow(0px 6px 12px var(--card-shadow-umbra-color))'}
// Over a folder or a crumb the carried tile shrinks, so what it is about to drop into shows.
const ABOVE = {...LIFTED, scale: 0.5, opacity: 0.85}
// A row spans the list: it barely shrinks, and fades over a target instead.
const LIFTED_ROW = {...LIFTED, scale: 0.98}
const ABOVE_ROW = {...LIFTED, scale: 0.94, opacity: 0.6}
// Motion only restores a whileDrag value that the animate target names: without it the shadow stays.
const RESTING = {opacity: 1, scale: 1, filter: 'drop-shadow(0px 0px 0px var(--card-shadow-umbra-color))'}
// A press held this long lifts the tile before it moves; a click or a double click stays flat.
const HOLD_MS = 150
const FAN = [-7, 7]
const SPRING = {type: 'spring' as const, stiffness: 600, damping: 45}
// Carried this close to an edge of what scrolls the form, the tile scrolls it, faster the closer.
const SCROLL_EDGE = 48
const SCROLL_SPEED = 16

type Offset = {x: number; y: number}

export type GridItem = {
  key: string
  name: string
  /** What a screen reader adds after the name: the item's validation messages. */
  description?: string
  testId: string
  /** `Folders` or `Media` when the level shows two groups, null when it is one free order. */
  group: string | null
  locked: boolean
  /** Locked because the selection holds both kinds: a drag is answered with `onStuck`. */
  stuck: boolean
  selected: boolean
  node: ReactNode
}

type FinderGridProps = {
  /** A list is one row per tile: a drag then reads the pointer's height, not its x. */
  view: View
  /** Prefix of the tiles' ids: the listbox names its active one by it. */
  id: string
  label: string
  /** The tile the keyboard acts from: it carries the focus ring while the grid has the focus. */
  active: string | null
  items: GridItem[]
  /** The selected keys, in order: dragging one of them carries them all. */
  group: string[]
  /** The index `key` may take in `order`, for a `target` under the pointer. */
  clamp: (order: string[], key: string, target: number) => number
  /** False when the order could not be written: the grid shows the stored one again. */
  onOrder: (next: string[]) => boolean
  accepts: (target: string) => boolean
  onHover: (target: string | null, keys: string[]) => void
  onDrop: (target: string, keys: string[]) => void
  onStuck: () => void
}

type Axis = 'x' | 'y'

/** The nearest ancestor that scrolls along `axis`: the strip's own box, or the pane. */
function scrollParent(element: HTMLElement, axis: Axis): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const {overflowX, overflowY} = getComputedStyle(parent)
    const room =
      axis === 'x' ? parent.scrollWidth - parent.clientWidth : parent.scrollHeight - parent.clientHeight
    if (/auto|scroll/.test(axis === 'x' ? overflowX : overflowY) && room > 0) return parent
  }
  return null
}

/** The layout slot of every tile of a grid, in order: transforms ignored, so a sliding tile never flips back. */
export function slotBoxes(grid: HTMLElement): (Box & {key: string})[] {
  const origin = grid.getBoundingClientRect()
  return [...grid.querySelectorAll<HTMLElement>('[data-key]')].map((cell) => ({
    key: cell.dataset.key!,
    left: origin.left + cell.offsetLeft,
    top: origin.top + cell.offsetTop,
    width: cell.offsetWidth,
    height: cell.offsetHeight,
  }))
}

/** The slot holding the point, and its span along the axis tiles are passed on: across, or down in the list. */
function slotAt(
  grid: HTMLElement,
  x: number,
  y: number,
  list: boolean,
): {index: number; start: number; size: number} | null {
  for (const [index, box] of slotBoxes(grid).entries())
    if (x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height)
      return list ? {index, start: box.top, size: box.height} : {index, start: box.left, size: box.width}
  return null
}

const edgeOf = (slot: {start: number; size: number}, at: number) => {
  const across = (at - slot.start) / slot.size
  return across < NEST[0] ? 'before' : across > NEST[1] ? 'after' : null
}

/** The `data-drop` target of this Finder under the point, outside the grid (its own tiles go through `NEST`). */
function dropAt(x: number, y: number, grid: Element): string | null {
  const finder = grid.closest('[data-finder]')
  for (const element of document.elementsFromPoint(x, y)) {
    if (grid.contains(element) || !finder?.contains(element)) continue
    const target = element.closest<HTMLElement>('[data-drop]')
    if (target?.dataset.drop) return target.dataset.drop
  }
  return null
}

const swallow = (event: Event) => {
  event.stopPropagation()
  event.preventDefault()
}

type Drag = {
  key: string
  carried: string[]
  from: string
  order: string[]
  /** The slot last under the pointer: with reduced motion the order only changes on release. */
  over: string | null
  /** The pointer's last place on the axis, to tell an edge crossed into from one entered from outside. */
  at: number | null
  target: string | null
  /** Where the pointer is, for the frames that scroll under it without a move. */
  pointer: Point | null
  scroller: HTMLElement | null
  frame: number
}

type Point = {clientX: number; clientY: number}

/** The tiles of one level: they sort by drag with a live reflow, or drop onto a folder or a crumb. */
export function FinderGrid({
  view,
  id,
  label,
  active,
  items,
  group,
  clamp,
  onOrder,
  accepts,
  onHover,
  onDrop,
  onStuck,
}: FinderGridProps) {
  const list = view === 'list'
  const axis: Axis = view === 'strip' ? 'x' : 'y'
  const reduced = useReducedMotion() ?? false
  const grid = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [local, setLocal] = useState<{order: string[]; from: string} | null>(null)
  const [carry, setCarry] = useState<{key: string; carried: string[]; from: Offset[]} | null>(null)
  const [lifted, setLifted] = useState<string | null>(null)
  const [above, setAbove] = useState(false)
  const [returning, setReturning] = useState<string[]>([])
  useEffect(() => () => cancelAnimationFrame(drag.current?.frame ?? 0), [])

  const keys = items.map((item) => item.key)
  const signature = keys.join()
  if (local && !carry && local.from !== signature) setLocal(null)
  const byKey = new Map(items.map((item) => [item.key, item]))
  const order = local
    ? [
        ...local.order.filter((key) => byKey.has(key)),
        ...keys.filter((key) => !local.order.includes(key) && !carry?.carried.includes(key)),
      ]
    : keys

  const cellOf = (key: string) => grid.current?.querySelector<HTMLElement>(`[data-key="${key}"]`) ?? null
  const moved = (current: Drag, over: string) => {
    const next = current.order.filter((key) => key !== current.key)
    next.splice(clamp(current.order, current.key, current.order.indexOf(over)), 0, current.key)
    return next
  }

  const start = (key: string) => {
    const carried = group.length > 1 && group.includes(key) ? group.filter((other) => other !== key) : []
    const shown = order.filter((other) => !carried.includes(other))
    drag.current = {
      key,
      carried,
      from: signature,
      order: shown,
      over: null,
      at: null,
      target: null,
      pointer: null,
      scroller: grid.current && scrollParent(grid.current, axis),
      frame: requestAnimationFrame(autoScroll),
    }
    // Where each carried tile sits now, from the grabbed one: the fan flies in from there.
    const origin = cellOf(key)?.getBoundingClientRect()
    const from = carried.map((other) => {
      const box = cellOf(other)?.getBoundingClientRect()
      return box && origin ? {x: box.left - origin.left, y: box.top - origin.top} : {x: 0, y: 0}
    })
    setCarry({key, carried, from})
    setLifted(key)
    setReturning([])
    setLocal({order: shown, from: signature})
    window.getSelection()?.removeAllRanges()
    document.documentElement.style.setProperty('user-select', 'none')
    window.addEventListener('click', swallow, true)
  }

  const autoScroll = () => {
    const current = drag.current
    if (!current) return
    current.frame = requestAnimationFrame(autoScroll)
    const {scroller, pointer} = current
    if (!scroller || !pointer) return
    const box = scroller.getBoundingClientRect()
    const [at, start, end, offset] =
      axis === 'x'
        ? ([pointer.clientX, box.left, box.right, 'scrollLeft'] as const)
        : ([pointer.clientY, box.top, box.bottom, 'scrollTop'] as const)
    const near = Math.min(at - start, end - at)
    if (near >= SCROLL_EDGE) return
    const before = scroller[offset]
    const speed = Math.ceil(SCROLL_SPEED * (1 - Math.max(0, near) / SCROLL_EDGE))
    scroller[offset] += at - start < SCROLL_EDGE ? -speed : speed
    // The tiles moved under a still pointer: what it is over is read again.
    if (scroller[offset] !== before) move(pointer)
  }

  const move = (event: Point) => {
    const current = drag.current
    if (!current || !grid.current) return
    current.pointer = {clientX: event.clientX, clientY: event.clientY}
    const slot = slotAt(grid.current, event.clientX, event.clientY, list)
    const at = list ? event.clientY : event.clientX
    const last = current.at ?? at
    current.at = at
    const edge = slot && edgeOf(slot, at)
    // Slots are read by index in the order asked for: the grid may not have rendered it yet.
    const over = slot ? current.order[slot.index] : undefined
    const own = over && over !== current.key ? cellOf(over)?.querySelector<HTMLElement>('[data-drop]') : null
    const droppable = own?.dataset.drop && accepts(own.dataset.drop)
    const nested = droppable && !edge ? own.dataset.drop! : null
    const found = nested ?? dropAt(event.clientX, event.clientY, grid.current)
    const target = found && accepts(found) ? found : null
    if (target !== current.target) {
      current.target = target
      setAbove(target !== null)
      onHover(target, [current.key, ...current.carried])
    }
    if (target || !slot || !over || over === current.key) return
    // A folder is passed only when the pointer crosses into its edge away from the carried tile.
    const far = slot.index > current.order.indexOf(current.key) ? 'after' : 'before'
    if (droppable && (edge !== far || edgeOf(slot, last) === far)) return
    if (reduced) {
      current.over = over
      return
    }
    current.order = moved(current, over)
    setLocal({order: current.order, from: current.from})
  }

  const end = () => {
    const current = drag.current
    drag.current = null
    cancelAnimationFrame(current?.frame ?? 0)
    setAbove(false)
    document.documentElement.style.removeProperty('user-select')
    setTimeout(() => window.removeEventListener('click', swallow, true))
    if (!current) return
    const members = keys.filter((key) => key === current.key || current.carried.includes(key))
    setCarry(null)
    setReturning(current.carried)
    if (current.target) {
      onHover(null, [])
      setLocal(null)
      onDrop(current.target, members)
      return
    }
    if (current.over) current.order = moved(current, current.over)
    const final = current.order.flatMap((key) => (key === current.key ? members : [key]))
    if (final.join() === current.from) return setLocal(null)
    setLocal(onOrder(final) ? {order: final, from: current.from} : null)
  }

  const spring = reduced ? {duration: 0} : SPRING
  const shown = order.join()
  // Without motion, Motion's own overdamped bounce settings: the tile jumps into its slot.
  const settle = reduced
    ? {bounceStiffness: 1_000_000, bounceDamping: 10_000_000}
    : {bounceStiffness: SPRING.stiffness, bounceDamping: SPRING.damping}

  const sections: {group: string | null; keys: string[]}[] = []
  for (const key of order) {
    const current = sections.at(-1)
    const name = byKey.get(key)!.group
    if (current && current.group === name) current.keys.push(key)
    else sections.push({group: name, keys: [key]})
  }
  const tile = (key: string) => (
    <Fragment key={key}>
      <Tile
        item={byKey.get(key)!}
        id={`${id}-${key}`}
        active={active === key}
        lifted={lifted === key}
        list={list}
        above={above && lifted === key}
        returning={returning.includes(key)}
        fan={
          carry?.key === key
            ? carry.carried.flatMap((other, index) => {
                const item = byKey.get(other)
                return item ? [{item, from: carry.from[index] ?? {x: 0, y: 0}}] : []
              })
            : []
        }
        spring={spring}
        shown={shown}
        settle={settle}
        reduced={reduced}
        onStart={() => start(key)}
        onMove={move}
        onEnd={end}
        onSettled={() => setLifted((current) => (current === key ? null : current))}
        onStuck={onStuck}
      />
    </Fragment>
  )

  const tiles = (
    <Grid
      ref={grid}
      data-list={list || undefined}
      data-strip={view === 'strip' || undefined}
      role='listbox'
      tabIndex={0}
      aria-multiselectable
      aria-label={label}
      aria-activedescendant={active && byKey.has(active) ? `${id}-${active}` : undefined}
    >
      {sections.map((section) =>
        section.group ? (
          <Section key={section.group} role='group' aria-label={section.group}>
            {sections.length > 1 && (
              <GroupLabel aria-hidden>
                <Text size={0} muted weight='medium'>
                  {section.group}
                </Text>
              </GroupLabel>
            )}
            {section.keys.map(tile)}
          </Section>
        ) : (
          section.keys.map(tile)
        ),
      )}
    </Grid>
  )
  return view === 'strip' ? <Strip>{tiles}</Strip> : tiles
}

type TileProps = {
  list: boolean
  id: string
  item: GridItem
  active: boolean
  lifted: boolean
  /** Carried over a drop target. */
  above: boolean
  returning: boolean
  fan: {item: GridItem; from: Offset}[]
  spring: {duration: number} | typeof SPRING
  /** The grid's order: a tile at rest measures its layout only when it changes. */
  shown: string
  settle: {bounceStiffness: number; bounceDamping: number}
  reduced: boolean
  onStart: () => void
  onMove: (event: PointerEvent) => void
  onEnd: () => void
  onSettled: () => void
  onStuck: () => void
}

function Tile({
  list,
  id,
  item,
  active,
  lifted,
  above,
  returning,
  fan,
  spring,
  shown,
  settle,
  reduced,
  onStart,
  onMove,
  onEnd,
  onSettled,
  onStuck,
}: TileProps) {
  const controls = useDragControls()
  // Motion measures a `drag` element on every render and a render that finds its layout unchanged ends a
  // running layout animation with a jump: drag is only armed from a press until the tile settles.
  const [armed, setArmed] = useState(false)
  const [held, setHeld] = useState(false)
  const dragging = useRef(false)
  const holding = useRef(0)
  const carried = list ? LIFTED_ROW : LIFTED
  return (
    <Cell
      role='option'
      id={id}
      data-testid={item.testId}
      data-key={item.key}
      data-active={active || undefined}
      aria-label={item.name}
      aria-describedby={item.description ? `${id}-description` : undefined}
      aria-selected={item.selected}
      layout={!reduced}
      layoutDependency={shown}
      transition={spring}
      initial={returning ? {opacity: 0, scale: 0.8} : false}
      animate={held ? {...RESTING, ...carried} : RESTING}
      drag={!item.locked && armed}
      dragControls={controls}
      dragListener={false}
      dragMomentum={false}
      dragSnapToOrigin
      dragTransition={settle}
      whileDrag={above ? (list ? ABOVE_ROW : ABOVE) : carried}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        if (item.stuck) {
          // Such a tile does not lift: a press that travels like a drag is told why.
          const {clientX, clientY} = event
          const travel = (moved: globalThis.PointerEvent) => {
            if (Math.hypot(moved.clientX - clientX, moved.clientY - clientY) < 5) return
            done()
            onStuck()
          }
          const done = () => {
            window.removeEventListener('pointermove', travel)
            window.removeEventListener('pointerup', done)
            window.removeEventListener('pointercancel', done)
          }
          window.addEventListener('pointermove', travel)
          window.addEventListener('pointerup', done)
          window.addEventListener('pointercancel', done)
        }
        if (item.locked) return
        setArmed(true)
        holding.current = window.setTimeout(() => setHeld(true), HOLD_MS)
        const release = () => {
          window.removeEventListener('pointerup', release)
          window.removeEventListener('pointercancel', release)
          window.clearTimeout(holding.current)
          setHeld(false)
          if (!dragging.current) setArmed(false)
        }
        window.addEventListener('pointerup', release)
        window.addEventListener('pointercancel', release)
        controls.start(event, {distanceThreshold: 5})
      }}
      onDragStart={() => {
        window.clearTimeout(holding.current)
        dragging.current = true
        onStart()
      }}
      onDrag={onMove}
      onDragEnd={onEnd}
      onDragTransitionEnd={() => {
        dragging.current = false
        setArmed(false)
        onSettled()
      }}
      // No custom transform-origin: Motion's layout measures assume its own, and each one would shift the drag.
      // A lifted tile shows over the Finder's header (z-index 2), which it crosses on its way to a crumb.
      style={{zIndex: lifted ? 3 : undefined}}
    >
      {item.description && (
        <span id={`${id}-description`} hidden>
          {item.description}
        </span>
      )}
      {fan.length > 0 && <Count>{fan.length + 1}</Count>}
      {fan.map(({item: other, from}, index) => (
        <Fan
          key={other.key}
          data-fan={other.key}
          initial={{...from, rotate: 0}}
          // Fanned rows would swing wide: they stack under the grabbed one instead.
          animate={list ? {x: 0, y: Math.min(index + 1, 2) * 4} : {x: 0, y: -2, rotate: FAN[index] ?? 0}}
          transition={spring}
          style={{zIndex: -1 - index}}
        >
          {other.node}
        </Fan>
      ))}
      {item.node}
    </Cell>
  )
}
