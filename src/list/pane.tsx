import {useEffect, useEffectEvent, useId, useRef, useState} from 'react'
import {styled} from 'styled-components'
import type {CSSProperties, KeyboardEvent, MouseEvent, ReactNode} from 'react'

import {useSchema} from 'sanity'
import {useRouter} from 'sanity/router'
import {usePaneRouter} from 'sanity/structure'
import {AddIcon} from '@sanity/icons/Add'
import {ArrowDownIcon} from '@sanity/icons/ArrowDown'
import {ArrowLeftIcon} from '@sanity/icons/ArrowLeft'
import {ArrowRightIcon} from '@sanity/icons/ArrowRight'
import {ArrowUpIcon} from '@sanity/icons/ArrowUp'
import {ComposeIcon} from '@sanity/icons/Compose'
import {EditIcon} from '@sanity/icons/Edit'
import {FolderIcon} from '@sanity/icons/Folder'
import {InlineIcon} from '@sanity/icons/Inline'
import {RemoveIcon} from '@sanity/icons/Remove'
import {ThLargeIcon} from '@sanity/icons/ThLarge'
import {ThListIcon} from '@sanity/icons/ThList'
import {TrashIcon} from '@sanity/icons/Trash'
import {Box, Button, Card, Flex, Spinner, Text} from '@sanity/ui'
import {Breadcrumbs} from '@sanity/ui/breadcrumbs'
import {Menu, MenuDivider, MenuGroup, MenuItem} from '@sanity/ui/menu'
import {Popover} from '@sanity/ui/popover'
import {Tooltip} from '@sanity/ui/tooltip'

import {UndoToast} from '../components/finder-dialogs.tsx'
import {FinderGrid} from '../components/finder-grid.tsx'
import {FolderTile} from '../components/finder-tiles.tsx'
import {useReplacingToast} from '../components/use-replacing-toast.ts'
import {useView} from '../components/use-view.ts'
import {useZoom} from '../components/use-zoom.ts'
import {capitalize, nudgeStep, nudgeTarget, plural, shiftBlock, summary} from '../lib/finder.ts'
import {freeSlug, toSlug} from '../lib/tree.ts'
import {DocumentTile} from './document-tile.tsx'
import {folderTemplateId} from './fields.ts'
import {
  canMove,
  clampTo,
  folderBatch,
  invertBatch,
  levelOf,
  moveBatch,
  orderBatch,
  pathTo,
  ungroupBatch,
} from './tree.ts'
import {useList} from './use-list.ts'
import type {NudgeKey, View} from '../lib/finder.ts'
import type {FinderListOptions} from './structure.ts'
import type {Batch, ListFolder} from './tree.ts'
import type {ListEntry} from './use-list.ts'

const VIEWS: Record<View, {label: string; icon: typeof ThLargeIcon}> = {
  tiles: {label: 'View as tiles', icon: ThLargeIcon},
  list: {label: 'View as list', icon: ThListIcon},
  strip: {label: 'View as a horizontal strip', icon: InlineIcon},
}

const ARROWS: string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] satisfies NudgeKey[]
const INTO = 'into:'
const CRUMB = 'crumb:'
const NO_ENTRIES: ListEntry[] = []

const Root = styled(Card)`
  && {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  outline: none;
`

const Bar = styled(Flex)`
  flex: none;

  &[data-bar='header'] {
    border-bottom: 1px solid var(--card-border-color);
  }
  &[data-bar='footer'] {
    border-top: 1px solid var(--card-border-color);
  }
`

const Crumbs = styled.div`
  flex: 1;
  min-width: 0;

  & ol {
    flex-wrap: nowrap;
  }
  & li:not([aria-hidden]),
  & button,
  & button > span {
    min-width: 0;
    max-width: 100%;
  }
`

const Content = styled.div`
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden auto;
  padding: 16px;
`

type MenuState = {x: number; y: number; keys: string[]}

export type FinderListPaneProps = {
  options: FinderListOptions & {id: string; title: string}
  /** The document open in the next pane. */
  childItemId?: string
}

/** The pane of a list: one level of folders and documents, ordered and moved by drag. */
export default function FinderListPane({options, childItemId}: FinderListPaneProps) {
  const {type, title, arrangement = 'foldersFirst', views = ['tiles', 'list'], components = {}} = options
  const folderOptions = options.folders === false ? null : {name: 'folder', maxDepth: 2, ...options.folders}
  const word = folderOptions?.name ?? 'folder'
  const maxDepth = folderOptions?.maxDepth ?? 0
  const id = useId()
  const show = useReplacingToast()
  const showStuck = useReplacingToast()
  const router = useRouter()
  const {routerPanesState, groupIndex} = usePaneRouter()
  const schemaType = useSchema().get(type)
  const {entries: loaded, error, write} = useList(options)
  const entries = loaded ?? NO_ENTRIES
  const [view, setView] = useView([options.id], views)
  const {zoom, zoomIn, zoomOut} = useZoom()
  const root = useRef<HTMLDivElement>(null)
  const undoBatch = useRef<Batch | null>(null)

  const [at, setAt] = useState<string | null>(null)
  const [selection, setSelection] = useState<string[]>([])
  const [anchor, setAnchor] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [over, setOver] = useState<{target: string; keys: string[]} | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [menuAnchor, setMenuAnchor] = useState<HTMLDivElement | null>(null)
  // What the schema's preview prepared for each document: its name for a screen reader.
  const [titles, setTitles] = useState(() => new Map<string, string>())

  // A list opened by a link to a document shows the folder that holds it.
  const [placed, setPlaced] = useState(false)
  if (loaded && !placed) {
    setPlaced(true)
    const opened = loaded.find((entry) => entry.id === childItemId)
    if (opened?.parent) setAt(opened.parent)
  }

  // The folder shown can be deleted elsewhere: the root is shown then.
  const trail = folderOptions ? pathTo(entries, at) : []
  const level = trail.at(-1) ?? null
  const shown = folderOptions
    ? levelOf(entries, level, arrangement)
    : levelOf(
        entries.filter((entry) => entry.kind === 'document').map((entry) => ({...entry, parent: null})),
        null,
        'mixed',
      )
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const order = shown.map((entry) => entry.id)
  const isFolder = (key: string) => byId.get(key)?.kind === 'folder'
  const selected = order.filter((key) => selection.includes(key))
  // With folders first, folders and documents never move together.
  const stuck = arrangement === 'foldersFirst' && selected.some(isFolder) && !selected.every(isFolder)
  const folderName = (key: string | null) => {
    const entry = key ? byId.get(key) : undefined
    return entry?.kind === 'folder' ? entry.title.trim() || `Untitled ${word}` : title
  }
  const documentWord = schemaType?.title ?? type

  // Once drawn: the grid that had the focus may leave with its last item, and Cmd+Z needs it back.
  const focusGrid = () =>
    requestAnimationFrame(() => {
      // A rename that just opened keeps the focus: it ends when it loses it.
      if (root.current?.querySelector('[data-testid="finder-rename"]')) return
      const grid = root.current?.querySelector<HTMLElement>('[role="listbox"]')
      ;(grid ?? root.current)?.focus({preventScroll: true})
    })

  function pick(key: string | null) {
    setSelection(key ? [key] : [])
    setAnchor(key)
  }

  function openLevel(next: string | null) {
    setAt(next)
    setRenaming(null)
    pick(null)
    focusGrid()
  }

  function openDocument(key: string, params: Record<string, string> = {}, payload?: unknown) {
    const panes = routerPanesState.slice(0, groupIndex + 1)
    router.navigate({panes: [...panes, [{id: key, params: {type, ...params}, payload}]]})
  }

  function createDocument() {
    const key = crypto.randomUUID()
    openDocument(key, {template: level ? folderTemplateId(type) : type}, level ? {folder: level} : undefined)
  }

  function undo() {
    const batch = undoBatch.current
    undoBatch.current = null
    if (!batch) return false
    write(batch)
    show({status: 'success', title: 'Undone', duration: 2500})
    return true
  }

  /** Writes `batch`, which Cmd+Z takes back; a `message` offers it in a toast too. */
  function change(batch: Batch, message?: string) {
    if (!batch.change?.size && !batch.create?.length && !batch.remove?.length) return false
    undoBatch.current = invertBatch(entries, batch)
    write(batch)
    if (message)
      show({
        status: 'info',
        description: <UndoToast title={message} onUndo={undo} />,
        closable: true,
        duration: 8000,
      })
    return true
  }

  const reorder = (keys: string[]) =>
    change(
      orderBatch(
        keys.flatMap((key) => shown.find((entry) => entry.id === key) ?? []),
        arrangement,
      ),
    )

  function moveTo(keys: string[], to: string | null) {
    const check = canMove(entries, keys, to, maxDepth, word)
    if (!check.ok) {
      show({status: 'error', title: check.reason, duration: 3000})
      return
    }
    change(
      moveBatch(entries, keys, to, arrangement),
      `${plural(keys.length, 'item')} moved to ${folderName(to)}`,
    )
    pick(null)
    focusGrid()
  }

  const slugsAt = (parent: string | null, except?: string) =>
    levelOf(entries, parent, arrangement).flatMap((entry) =>
      entry.kind === 'folder' && entry.id !== except ? [entry.slug] : [],
    )

  const canAddFolder = (keys: string[] = []) =>
    !!folderOptions && trail.length < maxDepth && !keys.some(isFolder)

  function newFolder(keys: string[] = []) {
    const name = `untitled ${word}`
    const folder: ListFolder = {
      id: crypto.randomUUID(),
      kind: 'folder',
      title: name,
      slug: freeSlug(toSlug(name), slugsAt(level)),
      parent: level,
    }
    change(folderBatch(entries, folder, keys, arrangement))
    pick(folder.id)
    setRenaming(folder.id)
  }

  function renameFolder(key: string, typed: string, keyboard: boolean) {
    setRenaming(null)
    const name = typed.trim()
    const entry = byId.get(key)
    if (name && entry?.kind === 'folder' && name !== entry.title)
      change({change: new Map([[key, {title: name, slug: freeSlug(toSlug(name), slugsAt(level, key))}]])})
    if (keyboard) focusGrid()
  }

  function deleteFolder(key: string) {
    const inside = levelOf(entries, key, arrangement).length
    const kept = inside ? `, ${plural(inside, 'item')} moved to ${folderName(level)}` : ''
    change(ungroupBatch(entries, key, arrangement), `${folderName(key)} deleted${kept}`)
    pick(null)
    focusGrid()
  }

  /** Enter, a double click, a double tap. */
  function openKey(key: string) {
    if (isFolder(key)) openLevel(key)
    else openDocument(key)
  }

  /** The order once `keys` went one place, each kind in its part when folders come first. */
  function nudged(keys: string[], arrow: NudgeKey): string[] | null {
    const first = keys[0]
    if (!first || stuck) return null
    const run = arrangement === 'mixed' ? order : order.filter((key) => isFolder(key) === isFolder(first))
    const grid = root.current?.querySelector('[role="listbox"]')
    const columns =
      grid && view === 'tiles' ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1
    let next: string[] | null = null
    if (keys.length > 1) next = shiftBlock(run, keys, nudgeStep(arrow, columns))
    else {
      const index = run.indexOf(first)
      const to = nudgeTarget(index, run.length, columns, arrow)
      if (to !== null) {
        next = [...run]
        next.splice(to, 0, ...next.splice(index, 1))
      }
    }
    if (!next) return null
    const moved = [...next]
    return order.map((key) => (run.includes(key) ? moved.shift()! : key))
  }
  function nudge(keys: string[], arrow: NudgeKey) {
    const next = nudged(keys, arrow)
    if (next) reorder(next)
  }

  /** The item an arrow, Home or End selects. */
  function neighbour(key: string): string | undefined {
    const index = anchor ? order.indexOf(anchor) : -1
    if (key === 'End') return order.at(-1)
    if (index < 0 || key === 'Home') return order[0]
    const cellOf = (other: string) =>
      root.current?.querySelector<HTMLElement>(`[role="option"][data-key="${other}"]`)
    const here = cellOf(order[index]!)
    if (view !== 'tiles' || key === 'ArrowLeft' || key === 'ArrowRight' || !here)
      return order[index + (key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 1)]
    const way = key === 'ArrowDown' ? 1 : -1
    let best: {key: string; distance: number} | undefined
    for (const other of order) {
      const there = cellOf(other)
      const rows = there ? (there.offsetTop - here.offsetTop) * way : 0
      if (!there || rows <= 0) continue
      const distance = rows * 1e4 + Math.abs(there.offsetLeft - here.offsetLeft)
      if (!best || distance < best.distance) best = {key: other, distance}
    }
    return best?.key
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const from = event.target as Element
    if (!event.currentTarget.contains(from) || menu || from.closest('input, textarea')) return
    const command = event.metaKey || event.ctrlKey
    const only = selected.length === 1 ? selected[0]! : null
    if (command && !event.shiftKey && event.key.toLowerCase() === 'z') {
      if (!undo()) return
    } else if (!from.closest('[role="listbox"]')) return
    else if (command && event.key === 'a') setSelection(order)
    else if (command || event.shiftKey) return
    else if (event.key === 'Escape' && selected.length) pick(null)
    else if (ARROWS.includes(event.key) && event.altKey) nudge(selected, event.key as NudgeKey)
    else if ([...ARROWS, 'Home', 'End'].includes(event.key)) {
      const next = neighbour(event.key)
      if (next) {
        pick(next)
        root.current
          ?.querySelector(`[role="option"][data-key="${next}"]`)
          ?.scrollIntoView({block: 'nearest', inline: 'nearest'})
      }
    } else if (!only) return
    else if (event.key === 'Enter') openKey(only)
    else if (event.key === 'F2' && isFolder(only)) setRenaming(only)
    else return
    event.preventDefault()
  }

  function openMenu(key: string | null, x: number, y: number) {
    const keys = key && selected.length > 1 && selected.includes(key) ? selected : key ? [key] : []
    if (keys.length < 2) pick(key)
    setMenu({x, y, keys})
  }
  function closeMenu() {
    setMenu(null)
    focusGrid()
  }

  const targetOf = (drop: string): string | null =>
    drop.startsWith(INTO) ? drop.slice(INTO.length) : (trail[Number(drop.slice(CRUMB.length)) - 1] ?? null)

  function dropState(key: string): boolean | 'refused' {
    if (over?.target !== `${INTO}${key}`) return false
    return canMove(entries, over.keys, key, maxDepth, word).ok || 'refused'
  }

  const tileProps = (key: string) => ({
    list: view === 'list',
    selected: selected.includes(key),
    renaming: renaming === key,
    onMenu: (box: DOMRect) => openMenu(key, box.left, box.bottom),
    onClick: (event: MouseEvent<HTMLDivElement>) => {
      event.stopPropagation()
      if (event.metaKey || event.ctrlKey) {
        setSelection((current) =>
          current.includes(key) ? current.filter((other) => other !== key) : [...current, key],
        )
        setAnchor(key)
      } else if (event.shiftKey && anchor && order.includes(anchor)) {
        const [from = 0, to = 0] = [order.indexOf(anchor), order.indexOf(key)].sort((a, b) => a - b)
        setSelection(order.slice(from, to + 1))
      } else {
        pick(key)
        // As in Sanity's lists, one click opens a document.
        if (!isFolder(key)) openDocument(key)
      }
    },
    onContextMenu: (event: MouseEvent<HTMLDivElement>) => {
      event.preventDefault()
      event.stopPropagation()
      openMenu(key, event.clientX, event.clientY)
    },
  })

  function menuItems({keys}: MenuState): ReactNode {
    const run = (action: () => void) => () => {
      closeMenu()
      action()
    }
    const only = keys.length === 1 ? keys[0]! : null
    if (!keys.length)
      return (
        <>
          {options.create !== false && (
            <MenuItem
              text={`New ${documentWord}`}
              icon={ComposeIcon}
              fontSize={1}
              onClick={run(createDocument)}
            />
          )}
          {folderOptions && (
            <MenuItem
              text={`New ${word}`}
              icon={FolderIcon}
              fontSize={1}
              disabled={!canAddFolder()}
              onClick={run(() => newFolder())}
            />
          )}
        </>
      )
    const destinations = folderOptions
      ? [
          ...[null, ...trail].slice(0, -1),
          ...shown.flatMap((entry) =>
            entry.kind === 'folder' && !keys.includes(entry.id) ? [entry.id] : [],
          ),
        ]
      : []
    const across = view !== 'list'
    return (
      <>
        {only && (
          <MenuItem
            text='Open'
            icon={isFolder(only) ? FolderIcon : ComposeIcon}
            fontSize={1}
            onClick={run(() => openKey(only))}
          />
        )}
        {only && isFolder(only) && (
          <MenuItem text='Rename' icon={EditIcon} fontSize={1} onClick={run(() => setRenaming(only))} />
        )}
        {canAddFolder(keys) && (
          <MenuItem
            text={`New ${word} with ${plural(keys.length, 'item')}`}
            icon={FolderIcon}
            fontSize={1}
            onClick={run(() => newFolder(keys))}
          />
        )}
        {destinations.length > 0 && (
          <MenuGroup text='Move to…' icon={FolderIcon} fontSize={1} popover={{portal: true}}>
            {destinations.map((to) => (
              <MenuItem
                key={to ?? 'root'}
                text={folderName(to)}
                icon={FolderIcon}
                fontSize={1}
                disabled={!canMove(entries, keys, to, maxDepth, word).ok}
                onClick={run(() => moveTo(keys, to))}
              />
            ))}
          </MenuGroup>
        )}
        <MenuItem
          text='Move earlier'
          icon={across ? ArrowLeftIcon : ArrowUpIcon}
          fontSize={1}
          disabled={!nudged(keys, 'ArrowLeft')}
          onClick={run(() => nudge(keys, 'ArrowLeft'))}
        />
        <MenuItem
          text='Move later'
          icon={across ? ArrowRightIcon : ArrowDownIcon}
          fontSize={1}
          disabled={!nudged(keys, 'ArrowRight')}
          onClick={run(() => nudge(keys, 'ArrowRight'))}
        />
        {only && isFolder(only) && (
          <>
            <MenuDivider />
            <MenuItem
              text={`Delete ${word}, keep its content`}
              icon={TrashIcon}
              tone='critical'
              fontSize={1}
              onClick={run(() => deleteFolder(only))}
            />
          </>
        )}
      </>
    )
  }

  // The open document is the selected one, also when another pane or a link opened it.
  const showOpen = useEffectEvent((key: string) => {
    if (order.includes(key) && !selection.includes(key)) pick(key)
  })
  useEffect(() => {
    if (childItemId) showOpen(childItemId)
  }, [childItemId, loaded === null])

  if (!schemaType) return null
  const folderCount = shown.filter((entry) => entry.kind === 'folder').length

  return (
    <Root
      ref={root}
      tabIndex={-1}
      role='group'
      aria-label={title}
      data-finder
      data-testid='finder-list'
      style={
        {
          '--finder-scale': view === 'list' ? 1 : zoom,
          ...(options.tile?.width && {'--finder-tile-width': `${options.tile.width}px`}),
          ...(options.tile?.height && {'--finder-tile-height': `${options.tile.height}px`}),
        } as CSSProperties
      }
      onKeyDown={onKeyDown}
    >
      <Bar data-bar='header' align='center' gap={1} padding={2}>
        <Crumbs>
          <Breadcrumbs>
            {[null, ...trail].map((crumb, index) => {
              const drop = `${CRUMB}${index}`
              const current = index === trail.length
              return (
                <Button
                  key={crumb ?? 'root'}
                  mode='bleed'
                  fontSize={1}
                  padding={2}
                  icon={index ? undefined : FolderIcon}
                  aria-label={index ? undefined : title}
                  aria-current={current ? 'page' : undefined}
                  data-testid='finder-crumb'
                  data-drop={current ? undefined : drop}
                  tone={over?.target === drop ? 'primary' : 'default'}
                  selected={over?.target === drop}
                  onClick={() => openLevel(crumb)}
                >
                  {index > 0 && (
                    <Text size={1} weight='medium' textOverflow='ellipsis'>
                      {folderName(crumb)}
                    </Text>
                  )}
                </Button>
              )
            })}
          </Breadcrumbs>
        </Crumbs>
        {views.length > 1 &&
          views.map((name) => (
            <Tooltip
              key={name}
              content={<Text size={1}>{VIEWS[name].label}</Text>}
              placement='bottom'
              padding={2}
              portal
            >
              <Button
                mode='bleed'
                fontSize={1}
                padding={2}
                icon={VIEWS[name].icon}
                aria-label={VIEWS[name].label}
                aria-pressed={view === name}
                selected={view === name}
                data-testid={`finder-view-${name}`}
                onClick={() => setView(name)}
              />
            </Tooltip>
          ))}
        {folderOptions && (
          <Tooltip content={<Text size={1}>New {word}</Text>} placement='bottom' padding={2} portal>
            <Button
              mode='bleed'
              fontSize={1}
              padding={2}
              icon={FolderIcon}
              aria-label={`New ${word}`}
              disabled={!loaded || !canAddFolder()}
              data-testid='finder-new-folder'
              onClick={() => newFolder()}
            />
          </Tooltip>
        )}
        {options.create !== false && (
          <Tooltip content={<Text size={1}>New {documentWord}</Text>} placement='bottom' padding={2} portal>
            <Button
              mode='bleed'
              fontSize={1}
              padding={2}
              icon={AddIcon}
              aria-label={`New ${documentWord}`}
              data-testid='finder-new-document'
              onClick={createDocument}
            />
          </Tooltip>
        )}
      </Bar>
      <Content
        onClick={() => pick(null)}
        onContextMenu={(event) => {
          event.preventDefault()
          openMenu(null, event.clientX, event.clientY)
        }}
      >
        {shown.length > 0 && (
          <FinderGrid
            key={`${view}:${level ?? ''}`}
            view={view}
            id={id}
            label={level ? folderName(level) : title}
            active={anchor}
            group={stuck ? [] : selected}
            clamp={(keys, key, target) =>
              clampTo(
                keys.flatMap((other) => byId.get(other) ?? []),
                key,
                target,
                arrangement,
              )
            }
            onOrder={reorder}
            accepts={(target) => target.startsWith(INTO) || target.startsWith(CRUMB)}
            onHover={(target, keys) => setOver(target ? {target, keys} : null)}
            onDrop={(target, keys) => moveTo(keys, targetOf(target))}
            onStuck={() =>
              showStuck({
                status: 'info',
                title: `Select only ${word}s or only documents to move them`,
                duration: 3000,
              })
            }
            items={shown.map((entry) => {
              const key = entry.id
              const state = {
                key,
                selected: selected.includes(key),
                locked: renaming === key || (stuck && selected.includes(key)),
                stuck: stuck && selected.includes(key),
                group:
                  arrangement === 'mixed'
                    ? null
                    : capitalize(entry.kind === 'folder' ? `${word}s` : 'documents'),
              }
              if (entry.kind === 'document')
                return {
                  ...state,
                  name: titles.get(key) ?? documentWord,
                  testId: 'finder-document',
                  node: (
                    <DocumentTile
                      {...tileProps(key)}
                      entry={entry}
                      schemaType={schemaType}
                      view={view}
                      components={components}
                      onTitle={(name) =>
                        setTitles((known) =>
                          known.get(key) === name ? known : new Map(known).set(key, name),
                        )
                      }
                    />
                  ),
                }
              const inside = levelOf(entries, key, 'mixed')
              const folders = inside.filter((other) => other.kind === 'folder').length
              const Drawing = components.folder
              const target = dropState(key)
              return {
                ...state,
                name: folderName(key),
                testId: 'finder-folder',
                node: (
                  <FolderTile
                    {...tileProps(key)}
                    name={folderName(key)}
                    initial={entry.title}
                    type={capitalize(word)}
                    meta={summary(folders, inside.length - folders, 'Empty', word)}
                    drop={`${INTO}${key}`}
                    target={target}
                    drawing={
                      Drawing &&
                      ((drawn: ReactNode) => (
                        <Drawing
                          folder={{_id: key, title: entry.title, slug: entry.slug}}
                          count={inside.length}
                          view={view}
                          selected={state.selected}
                          target={target === true}
                        >
                          {drawn}
                        </Drawing>
                      ))
                    }
                    onOpen={() => openLevel(key)}
                    onRename={() => setRenaming(key)}
                    onRenameSubmit={(typed, keyboard) => renameFolder(key, typed, keyboard)}
                    onRenameCancel={() => {
                      setRenaming(null)
                      focusGrid()
                    }}
                  />
                ),
              }
            })}
          />
        )}
        {!shown.length && (
          <Flex flex={1} direction='column' align='center' justify='center' gap={3} padding={4}>
            {loaded ? (
              <Text size={1} muted>
                {level ? `${folderName(level)} is empty` : 'Nothing here yet'}
              </Text>
            ) : error ? (
              <Text size={1} muted>
                The list could not be read: {error.message}
              </Text>
            ) : (
              <Spinner muted />
            )}
          </Flex>
        )}
      </Content>
      <Bar data-bar='footer' align='center' gap={1} padding={2}>
        <Box flex={1} padding={2}>
          <Text size={1} muted data-testid='finder-count'>
            {selected.length > 1
              ? `${selected.length} of ${order.length} selected`
              : summary(folderCount, shown.length - folderCount, '0 items', word)}
          </Text>
        </Box>
        {view !== 'list' && (
          <>
            <Button
              mode='bleed'
              fontSize={1}
              padding={2}
              icon={RemoveIcon}
              aria-label='Zoom out'
              disabled={!zoomOut}
              onClick={zoomOut}
            />
            <Button
              mode='bleed'
              fontSize={1}
              padding={2}
              icon={AddIcon}
              aria-label='Zoom in'
              disabled={!zoomIn}
              onClick={zoomIn}
            />
          </>
        )}
      </Bar>
      {menu && (
        <>
          <div
            ref={setMenuAnchor}
            style={{position: 'fixed', left: menu.x, top: menu.y, width: 1, height: 1, pointerEvents: 'none'}}
          />
          <Popover
            open
            portal
            placement='bottom-start'
            referenceElement={menuAnchor}
            referenceBoundary={document.body}
            content={
              <Menu onClickOutside={closeMenu} onEscape={closeMenu} shouldFocus='first'>
                {menuItems(menu)}
              </Menu>
            }
          />
        </>
      )}
    </Root>
  )
}
