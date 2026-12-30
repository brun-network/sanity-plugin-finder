import {useEffect, useEffectEvent, useRef} from 'react'
import {styled} from 'styled-components'
import type {ComponentProps, ComponentType, CSSProperties, MouseEvent, ReactNode} from 'react'

import {EllipsisHorizontalIcon} from '@sanity/icons/EllipsisHorizontal'
import {ErrorOutlineIcon} from '@sanity/icons/ErrorOutline'
import {InfoOutlineIcon} from '@sanity/icons/InfoOutline'
import {WarningOutlineIcon} from '@sanity/icons/WarningOutline'
import {Button, Flex, Spinner, Stack, Text} from '@sanity/ui'
import {Tooltip} from '@sanity/ui/tooltip'
import type {SchemaType} from 'sanity'

import {toneOf} from '../lib/validation.ts'
import {usePrepared} from './use-prepared.ts'
import type {Marker, Tone} from '../lib/validation.ts'
import type {Prepared} from './use-prepared.ts'

// Touch fires no dblclick everywhere: a second tap on a selected tile within this delay opens it.
const DOUBLE_TAP_MS = 400

const ACCENT = 'var(--card-focus-ring-color)'
const CRITICAL = 'var(--card-badge-critical-dot-color)'

/** A tile length at the Finder's zoom (`--finder-scale` on its root); text keeps its size. */
const scaled = (px: number) => `calc(${px}px * var(--finder-scale, 1))`

// Only what is drawn takes a click or a drag: the space around it behaves like empty canvas.
// A list row (`data-list`) takes them on its whole width.
const Tile = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  cursor: default;
  user-select: none;
  pointer-events: none;

  &[data-list] {
    flex-direction: row;
    gap: 12px;
    min-height: 44px;
    padding: 4px 8px;
    border-radius: 3px;
    pointer-events: auto;
  }
  &[data-list][data-selected] {
    background: color-mix(in srgb, var(--card-muted-fg-color) 14%, transparent);
  }
  &[data-list][data-target] {
    background: color-mix(in srgb, ${ACCENT} 12%, transparent);
    box-shadow: inset 0 0 0 1.5px ${ACCENT};
  }
  &[data-list][data-target='refused'] {
    background: color-mix(in srgb, ${CRITICAL} 14%, transparent);
    box-shadow: inset 0 0 0 1.5px ${CRITICAL};
  }
`

const IconBox = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: calc(var(--finder-tile-width, 124px) * var(--finder-scale, 1));
  max-width: 100%;
  height: calc(var(--finder-tile-height, 100px) * var(--finder-scale, 1));
  border-radius: 6px;
  transition: background-color 150ms ease-out;

  [data-selected] > & {
    background: color-mix(in srgb, var(--card-muted-fg-color) 14%, transparent);
  }

  [data-target] > & {
    background: color-mix(in srgb, ${ACCENT} 12%, transparent);
    box-shadow: inset 0 0 0 1.5px ${ACCENT};
  }

  [data-target='refused'] > & {
    background: color-mix(in srgb, ${CRITICAL} 14%, transparent);
    box-shadow: inset 0 0 0 1.5px ${CRITICAL};
  }

  [data-list] > & {
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 3px;
    overflow: hidden;
    background: none;
    box-shadow: none;
  }
`

// Always there on touch, which has no hover; with a mouse it shows on the hovered or selected tile.
const MenuSlot = styled.span`
  position: absolute;
  top: 0;
  right: 0;
  z-index: 1;
  border-radius: 3px;
  background: var(--card-bg-color);
  pointer-events: auto;

  [data-list] > & {
    position: relative;
    order: 1;
    flex: none;
    background: none;
  }

  @media (pointer: coarse) {
    & > button::after {
      content: '';
      position: absolute;
      top: 50%;
      left: 50%;
      width: 44px;
      height: 44px;
      transform: translate(-50%, -50%);
    }
  }

  @media (hover: hover) {
    opacity: 0;

    ${Tile}:hover &,
    [data-selected] &,
    &:focus-within {
      opacity: 1;
    }
  }
`

// Sanity's own status icon and tooltip, on the corner of the tile's own picture the menu button leaves free.
const Status = styled.span`
  position: absolute;
  top: 0;
  left: max(0px, calc(50% - ${scaled(50)}));
  z-index: 1;
  display: flex;
  padding: 8px;
  border-radius: 3px;
  background: var(--card-bg-color);
  pointer-events: auto;

  [data-list] > & {
    position: relative;
    left: auto;
    flex: none;
    background: none;
  }
`

const CaptionBox = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;

  [data-list] > & {
    flex: 1;
    align-items: flex-start;
  }
`

const CaptionName = styled.div`
  box-sizing: border-box;
  max-width: ${scaled(120)};
  padding: 3px 6px;
  border-radius: 3px;
  pointer-events: auto;

  [data-selected] & {
    background: ${ACCENT};
    --card-fg-color: #fff;
  }
  [data-list] & {
    max-width: 100%;
  }
`

const CaptionMeta = styled.div`
  max-width: ${scaled(120)};

  [data-list] & {
    max-width: 100%;
    padding: 0 6px;
  }
`

const TypeCell = styled.div`
  flex: none;
  max-width: 35%;
`

const StateCell = styled.div`
  flex: none;
  pointer-events: auto;
`

// A project's own drawing of a whole item: it takes the press that drags, and an image in it must not.
const Drawing = styled.div`
  flex: 1;
  min-width: 0;
  width: 100%;
  pointer-events: auto;

  & img {
    -webkit-user-drag: none;
  }
`

// Starts as one line and wraps up to four, like the macOS Finder.
const NameField = styled.textarea`
  box-sizing: border-box;
  display: block;
  pointer-events: auto;
  width: ${scaled(120)};
  field-sizing: content;
  min-height: 18px;
  max-height: 72px;
  resize: none;
  overflow-y: auto;
  scrollbar-width: none;
  overflow-wrap: anywhere;
  margin: 0;
  padding: 0 6px;
  border: 0;
  border-radius: 3px;
  outline: none;
  box-shadow:
    inset 0 0 0 1px ${ACCENT},
    0 0 0 2px color-mix(in srgb, ${ACCENT} 25%, transparent);
  background: var(--card-bg-color);
  color: var(--card-fg-color);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
  text-align: center;

  [data-list] & {
    align-self: stretch;
    width: auto;
    text-align: left;
  }

  @media (pointer: coarse) {
    font-size: 16px;
  }
`

const Glyph = styled.svg`
  width: ${scaled(108)};
  height: ${scaled(85)};
  pointer-events: auto;
  --finder-glyph: var(--card-muted-fg-color);

  [data-target] & {
    --finder-glyph: ${ACCENT};
  }
  [data-target='refused'] & {
    --finder-glyph: ${CRITICAL};
  }
  [data-list] & {
    width: 100%;
    height: auto;
  }
`

// The member's own Sanity preview: it alone takes the click and the drag, nothing inside it does.
// That preview pads itself 8px: in a list row the box bleeds by as much, so the picture fills its square.
// A module's preview is an icon or an emoji sized in em: its tile enlarges the text they scale with.
const Picture = styled.div`
  width: ${scaled(100)};
  max-width: 100%;
  border-radius: 3px;
  overflow: hidden;
  pointer-events: auto;

  & * {
    pointer-events: none !important;
  }

  &[data-pending] {
    display: flex;
    align-items: center;
    justify-content: center;
    height: ${scaled(100)};
    background: var(--card-skeleton-color-from);
  }
  &[data-module] {
    font-size: ${scaled(32)};
  }
  [data-list] & {
    flex: none;
    width: 48px;
    max-width: none;
    font-size: inherit;
  }
  [data-list] &[data-pending] {
    height: 48px;
  }
`

const FOLDER_BACK =
  'M0 10a6 6 0 0 1 6-6h27a6 6 0 0 1 4.4 1.9L44 12h58a6 6 0 0 1 6 6v61a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6z'

function FolderGlyph() {
  return (
    <Glyph viewBox='0 0 108 85' aria-hidden>
      <path
        d={FOLDER_BACK}
        style={{fill: 'color-mix(in srgb, var(--finder-glyph) 55%, var(--card-bg-color))'}}
      />
      <rect
        y='24'
        width='108'
        height='61'
        rx='6'
        style={{fill: 'color-mix(in srgb, var(--finder-glyph) 32%, var(--card-bg-color))'}}
      />
    </Glyph>
  )
}

function RenameField({
  initial,
  placeholder,
  label,
  multiline,
  onSubmit,
  onCancel,
}: {
  initial: string
  /** What an empty field shows: the name the tile had. */
  placeholder: string
  label: string
  /** The name is a text: its lines are kept, and Shift+Enter starts one. */
  multiline?: boolean
  /** `keyboard`: submitted with Enter, not by a blur that already moved the focus elsewhere. */
  onSubmit: (title: string, keyboard: boolean) => void
  onCancel: () => void
}) {
  const done = useRef(false)
  const finish = (title: string | null, keyboard = false) => {
    if (done.current) return
    done.current = true
    if (title === null) onCancel()
    else onSubmit(title, keyboard)
  }
  return (
    <NameField
      autoFocus
      rows={1}
      defaultValue={initial}
      placeholder={placeholder}
      aria-label={label}
      data-testid='finder-rename'
      onChange={(event) => {
        const flat = event.currentTarget.value.replace(/[\r\n]+/g, ' ')
        if (!multiline && flat !== event.currentTarget.value) event.currentTarget.value = flat
      }}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={(event) => finish(event.currentTarget.value)}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !(multiline && event.shiftKey)) finish(event.currentTarget.value, true)
        else if (event.key === 'Escape') finish(null)
      }}
    />
  )
}

type TileState = {
  selected: boolean
  /** `refused`: a drop target that refuses what is carried, drawn in the critical colour. */
  target?: boolean | 'refused'
}

type TileProps = Omit<ComponentProps<'div'>, 'children'> & TileState

export type FinderTileProps = TileProps & {
  name: string
  meta: string
  /** A list row instead of a tile; `type` is then what its last cell says the item is. */
  list?: boolean
  type?: string
  initial?: string
  /** The rename field keeps the lines of a text. */
  multiline?: boolean
  /** The validation markers of the item, a folder's content summed up: none shows no status. */
  validation?: Marker[]
  readOnly?: boolean
  renaming: boolean
  onOpen: () => void
  onRename: () => void
  onRenameSubmit: (title: string, keyboard: boolean) => void
  onRenameCancel: () => void
  onMenu: (anchor: DOMRect) => void
  /** Shown with the name: the state of a document. */
  status?: ReactNode
  /** Draws the item in place of its picture and caption, which it receives. */
  drawing?: (children: ReactNode) => ReactNode
  children: ReactNode
}

const STATUS: Record<Tone, {icon: ComponentType; color: string}> = {
  error: {icon: ErrorOutlineIcon, color: 'var(--card-badge-critical-icon-color)'},
  warning: {icon: WarningOutlineIcon, color: 'var(--card-badge-caution-icon-color)'},
  info: {icon: InfoOutlineIcon, color: 'var(--card-badge-primary-icon-color)'},
}

function StatusIcon({tone}: {tone: Tone}) {
  const {icon: Icon, color} = STATUS[tone]
  return (
    <Text size={1} style={{'--card-icon-color': color} as CSSProperties}>
      <Icon />
    </Text>
  )
}

// A tap opens the tooltip, then its click would close it: Sanity UI closes on any click.
const keepOpenOnTouch = (event: MouseEvent) => {
  if (window.matchMedia('(pointer: coarse)').matches) event.stopPropagation()
}

/** The status icon of an item that breaks a rule, in its worst tone; its tooltip lists the messages. */
function ValidationStatus({markers}: {markers: Marker[]}) {
  const tone = toneOf(markers)
  if (!tone) return null
  return (
    <Status data-testid='finder-validation' data-tone={tone}>
      <Tooltip
        content={
          <Stack gap={3} style={{maxWidth: 250}}>
            {markers.map((marker, index) => (
              <Flex key={index} gap={2}>
                <StatusIcon tone={marker.level} />
                <Text size={1}>{marker.message}</Text>
              </Flex>
            ))}
          </Stack>
        }
        placement='bottom'
        padding={3}
        portal
      >
        <div>
          <span onClick={keepOpenOnTouch}>
            <StatusIcon tone={tone} />
          </span>
        </div>
      </Tooltip>
    </Status>
  )
}

/** A tile: its drawing, its "..." menu button and its caption (the name, or the field that renames it). */
function FinderTile({
  name,
  meta,
  list,
  type,
  initial = name,
  multiline,
  validation = [],
  readOnly,
  renaming,
  onOpen,
  onRename,
  onRenameSubmit,
  onRenameCancel,
  onMenu,
  status,
  drawing,
  onClick,
  selected,
  target,
  children,
  ...rest
}: FinderTileProps) {
  // A double click opens the tile; on the name of a tile selected before it began, it renames.
  const wasSelected = useRef(false)
  // What pressed this tile last. A dblclick only counts from a mouse: one left over by a double tap
  // lands on whatever the level it opened shows there.
  const pointer = useRef('')
  const tapped = useRef(0)
  const drawn = (
    <>
      {children}
      <CaptionBox>
        {renaming ? (
          <RenameField
            initial={initial}
            placeholder={name}
            label='Name'
            multiline={multiline}
            onSubmit={onRenameSubmit}
            onCancel={onRenameCancel}
          />
        ) : (
          <CaptionName data-name title={name}>
            <Text size={1} weight='medium' textOverflow='ellipsis' align={list ? 'left' : 'center'}>
              {name}
            </Text>
          </CaptionName>
        )}
        {meta && (
          <CaptionMeta>
            <Text size={0} muted textOverflow='ellipsis' align={list ? 'left' : 'center'}>
              {meta}
            </Text>
          </CaptionMeta>
        )}
      </CaptionBox>
      {status && <StateCell>{status}</StateCell>}
    </>
  )
  return (
    <Tile
      data-list={list || undefined}
      data-selected={selected || undefined}
      data-target={target || undefined}
      {...rest}
      onPointerDown={(event) => {
        pointer.current = event.pointerType
      }}
      onMouseDown={(event: MouseEvent) => {
        if (event.detail === 1) wasSelected.current = selected
      }}
      onClick={(event) => {
        onClick?.(event)
        if (pointer.current === 'mouse') return
        const second = event.timeStamp - tapped.current < DOUBLE_TAP_MS
        tapped.current = event.timeStamp
        if (second && !renaming) onOpen()
      }}
      onDoubleClick={(event: MouseEvent) => {
        if (renaming || pointer.current !== 'mouse') return
        if (wasSelected.current && (event.target as Element).closest('[data-name]')) onRename()
        else onOpen()
      }}
    >
      {drawing && !renaming ? (
        <Drawing onDragStart={(event) => event.preventDefault()}>{drawing(drawn)}</Drawing>
      ) : (
        drawn
      )}
      {!readOnly && (
        <MenuSlot>
          <Button
            mode='bleed'
            fontSize={1}
            padding={2}
            icon={EllipsisHorizontalIcon}
            aria-label={`Actions for ${name}`}
            // The tiles are one tab stop: the toolbar menu holds the same actions for the keyboard.
            tabIndex={-1}
            data-testid='finder-tile-menu'
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              onMenu(event.currentTarget.getBoundingClientRect())
            }}
          />
        </MenuSlot>
      )}
      <ValidationStatus markers={validation} />
      {list && type && (
        <TypeCell data-testid='finder-type'>
          <Text size={1} muted textOverflow='ellipsis' align='right'>
            {type}
          </Text>
        </TypeCell>
      )}
    </Tile>
  )
}

/** `drop`: the icon box's drop target id, a tile released on it moves into the folder. */
export function FolderTile({drop, drawing, ...tile}: Omit<FinderTileProps, 'children'> & {drop: string}) {
  const glyph = <FolderGlyph />
  return (
    <FinderTile {...tile}>
      <IconBox data-drop={drop}>{drawing ? <Drawing>{drawing(glyph)}</Drawing> : glyph}</IconBox>
    </FinderTile>
  )
}

export function MediaTile({
  preview,
  module,
  ...tile
}: Omit<FinderTileProps, 'children'> & {preview: ReactNode; module?: boolean}) {
  return (
    <FinderTile {...tile}>
      <IconBox>
        <Picture data-module={module || undefined}>{preview}</Picture>
      </IconBox>
    </FinderTile>
  )
}

/** A member that is not media: its prepared title and subtitle are read here, and the level names it by them. */
export function ModuleTile({
  schemaType,
  value,
  onPrepared,
  ...tile
}: ComponentProps<typeof MediaTile> & {
  schemaType: SchemaType | undefined
  value: unknown
  onPrepared: (prepared: Prepared) => void
}) {
  const {title, subtitle} = usePrepared(schemaType, value)
  const report = useEffectEvent(onPrepared)
  useEffect(() => report({title, subtitle}), [title, subtitle])
  return <MediaTile {...tile} />
}

/** A file on its way: `progress` is 0 to 100 once bytes flow. */
export function UploadTile({
  filename,
  progress,
  list,
}: {
  filename: string
  progress?: number
  list?: boolean
}) {
  const align = list ? 'left' : 'center'
  return (
    <Tile data-list={list || undefined}>
      <IconBox>
        <Picture data-pending>
          <Spinner muted />
        </Picture>
      </IconBox>
      <CaptionBox>
        <CaptionName title={filename}>
          <Text size={1} weight='medium' textOverflow='ellipsis' align={align}>
            {filename}
          </Text>
        </CaptionName>
        <CaptionMeta>
          <Text size={0} muted align={align}>
            {progress === undefined
              ? 'Preparing...'
              : progress < 100
                ? `Uploading ${Math.round(progress)}%`
                : 'Processing...'}
          </Text>
        </CaptionMeta>
      </CaptionBox>
    </Tile>
  )
}
