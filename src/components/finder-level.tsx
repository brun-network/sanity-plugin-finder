import {useEffect, useEffectEvent, useLayoutEffect, useRef, useState} from 'react'
import {styled} from 'styled-components'
import type {
  CSSProperties,
  Dispatch,
  DragEvent,
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
  RefObject,
  SetStateAction,
} from 'react'

import {useClient} from 'sanity'
import {AddIcon} from '@sanity/icons/Add'
import {AddCircleIcon} from '@sanity/icons/AddCircle'
import {ArrowDownIcon} from '@sanity/icons/ArrowDown'
import {ArrowLeftIcon} from '@sanity/icons/ArrowLeft'
import {ArrowRightIcon} from '@sanity/icons/ArrowRight'
import {ArrowUpIcon} from '@sanity/icons/ArrowUp'
import {ClipboardIcon} from '@sanity/icons/Clipboard'
import {ComposeIcon} from '@sanity/icons/Compose'
import {CopyIcon} from '@sanity/icons/Copy'
import {DocumentsIcon} from '@sanity/icons/Documents'
import {EditIcon} from '@sanity/icons/Edit'
import {EllipsisHorizontalIcon} from '@sanity/icons/EllipsisHorizontal'
import {ExpandIcon} from '@sanity/icons/Expand'
import {FolderIcon} from '@sanity/icons/Folder'
import {InlineIcon} from '@sanity/icons/Inline'
import {InsertBelowIcon} from '@sanity/icons/InsertBelow'
import {RemoveIcon} from '@sanity/icons/Remove'
import {SearchIcon} from '@sanity/icons/Search'
import {ThLargeIcon} from '@sanity/icons/ThLarge'
import {ThListIcon} from '@sanity/icons/ThList'
import {TrashIcon} from '@sanity/icons/Trash'
import {UploadIcon} from '@sanity/icons/Upload'
import {Box, Button, Card, Dialog, Flex, Label, Stack, Text, TextInput, useMediaIndex} from '@sanity/ui'
import {Breadcrumbs} from '@sanity/ui/breadcrumbs'
import {Menu, MenuButton, MenuDivider, MenuGroup, MenuItem} from '@sanity/ui/menu'
import {Popover} from '@sanity/ui/popover'
import {useToast} from '@sanity/ui/toast'
import {Tooltip} from '@sanity/ui/tooltip'
import type {ArrayOfObjectsInputProps, InsertMenuOptions, SchemaType} from 'sanity'

import {
  capitalize,
  dropIndex,
  emptyHint,
  formatBytes,
  insertSearch,
  insertSections,
  nudgeStep,
  nudgeTarget,
  onEdge,
  plural,
  renameTarget,
  shiftBlock,
  splitName,
  summary,
} from '../lib/finder.ts'
import {
  addFolder,
  addMembers,
  assetRef,
  assetRefs,
  canMove,
  clampIndex,
  dropAnchor,
  duplicateOps,
  FOLDER_TYPE,
  isFolder,
  itemsAt,
  keyed,
  kindOf,
  levelId,
  moveItems,
  randomKey,
  removeOps,
  renameFolder,
  reorderOps,
  setFields,
} from '../lib/tree.ts'
import {describeMarkers, nodesAt, tileMarkers} from '../lib/validation.ts'
import {DeleteDialog, PreviewDialog} from './finder-dialogs.tsx'
import {FinderGrid, slotBoxes} from './finder-grid.tsx'
import {FolderTile, MediaTile, ModuleTile, UploadTile} from './finder-tiles.tsx'
import {MemberForm} from './member-form.tsx'
import {API_VERSION} from './use-assets.ts'
import {useReplacingToast} from './use-replacing-toast.ts'
import {useView} from './use-view.ts'
import {useZoom} from './use-zoom.ts'
import type {FinderRename} from '../define-finder-field.ts'
import type {NudgeKey, Words} from '../lib/finder.ts'
import type {Folder, Keyed, Level, Op} from '../lib/tree.ts'
import type {FinderMember, FinderPluginOptions, Over} from './finder.tsx'
import type {Asset} from './use-assets.ts'
import type {Prepared} from './use-prepared.ts'
import type {Upload} from './use-uploads.ts'

type MenuTarget = {kind: 'folder' | 'media' | 'module' | 'selection' | 'canvas'; key: string | null}

const VIEWS = [
  {name: 'tiles', label: 'View as tiles', icon: ThLargeIcon},
  {name: 'list', label: 'View as list', icon: ThListIcon},
  {name: 'strip', label: 'View as a horizontal strip', icon: InlineIcon},
] as const

const NUDGE_KEYS: string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] satisfies NudgeKey[]
const MOVE_KEYS = [...NUDGE_KEYS, 'Home', 'End']
const SPRING_MS = 700
const RENAMED_MS = 2000

// Ids: `folder:<key>` for a file drop target, `into:<key>` (a folder's icon) and `crumb:<index>` for a carried tile.
const FOLDER = 'folder:'
const INTO = 'into:'
const CRUMB = 'crumb:'
const keyOf = (id: string) => id.slice(id.indexOf(':') + 1)

const folderName = (folder: Folder | undefined) => folder?.title?.trim() || 'Untitled'
const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')
const fileCount = (event: DragEvent) =>
  [...event.dataTransfer.items].filter((item) => item.kind === 'file').length

const Root = styled(Card)`
  --finder-scale: 1;
  outline: none;
`

const Bar = styled(Flex)`
  &[data-bar='header'] {
    position: sticky;
    top: var(--finder-sticky-top, 0px);
    z-index: 2;
    border-bottom: 1px solid var(--card-border-color);
    border-radius: inherit;
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
    background: var(--card-bg-color);
  }
  &[data-bar='footer'] {
    border-top: 1px solid var(--card-border-color);
  }
`

// Every box from the bar down to a crumb's text may shrink, so a long path ends in an ellipsis.
const Crumbs = styled.div`
  flex: 1;
  min-width: 0;

  & ol,
  & li:not([aria-hidden]),
  & button,
  & button > span {
    min-width: 0;
  }
  & ol {
    flex-wrap: nowrap;
  }
  & button {
    max-width: 100%;
  }
  & li:first-child {
    flex: none;
  }
`

const Content = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 220px;
  padding: 16px;
  outline: none;

  &:focus-visible {
    box-shadow: inset 0 0 0 2px var(--card-focus-ring-color);
  }

  &[data-target] {
    background: color-mix(in srgb, var(--card-focus-ring-color) 8%, transparent);
    box-shadow: inset 0 0 0 2px var(--card-focus-ring-color);
  }
`

const DropPill = styled(Card)`
  position: absolute;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  pointer-events: none;
`

const Marquee = styled.div`
  position: fixed;
  z-index: 10;
  border: 1px solid var(--card-focus-ring-color);
  background: color-mix(in srgb, var(--card-focus-ring-color) 8%, transparent);
  pointer-events: none;
`

// 16 px on a touch screen, so iOS does not zoom into the field.
const Search = styled.div`
  @media (pointer: coarse) {
    & input {
      font-size: 16px;
    }
  }
`

/** A folder holding a plus, drawn like a Sanity icon (Sanity UI sizes it): New folder, next to Add's plus. */
function NewFolderIcon() {
  return (
    <svg data-sanity-icon='folder-add' width='1em' height='1em' viewBox='0 0 25 25' fill='none'>
      <path
        d='M11.5 8.5H19.5V18.5H5.5V5.5H10.5L11.5 8.5ZM11.5 8.5H5.5M12.5 11V16M10 13.5H15'
        stroke='currentColor'
        strokeWidth={1.2}
        strokeLinejoin='round'
      />
    </svg>
  )
}

/** The module types an Add menu lists, searched and grouped as the field's `options.insertMenu` says. */
function AddItems({
  types,
  menu,
  onPick,
}: {
  types: SchemaType[]
  menu: InsertMenuOptions | undefined
  onPick: (type: SchemaType) => void
}) {
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  // Sanity UI keeps a closed menu mounted and hidden: every opening focuses an empty search field.
  // Not on a touch screen, where the focus would raise the keyboard over the list.
  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) search.current?.focus()
    return () => setQuery('')
  }, [])
  const sections = insertSections(types, menu?.groups, query)
  return (
    <>
      {insertSearch(types.length, menu?.filter) && (
        <Search>
          <TextInput
            ref={search}
            border={false}
            fontSize={1}
            icon={SearchIcon}
            placeholder='Search'
            aria-label='Search'
            data-testid='finder-add-search'
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            // Sanity UI's menus take Home, End (they leave the field) and the left arrow (it closes a submenu).
            onKeyDown={(event) => {
              const list = event.currentTarget.closest('[role="menu"]')
              if (event.key === 'Enter') list?.querySelector<HTMLElement>('[role="menuitem"]')?.click()
              else if (['ArrowLeft', 'Home', 'End'].includes(event.key)) event.stopPropagation()
            }}
          />
        </Search>
      )}
      {sections.map((section, index) => (
        <Stack
          key={section.title ?? ''}
          gap={1}
          {...(section.title && {role: 'group', 'aria-label': section.title})}
        >
          {index > 0 && <MenuDivider />}
          {section.title && (
            <Box paddingX={3} paddingY={2}>
              <Label size={0} muted>
                {section.title}
              </Label>
            </Box>
          )}
          {section.types.map((type) => (
            <MenuItem
              key={type.name}
              text={type.title ?? type.name}
              icon={menu?.showIcons === false ? undefined : type.icon}
              fontSize={1}
              onClick={() => onPick(type)}
            />
          ))}
        </Stack>
      ))}
      {!sections.length && (
        <Box padding={3}>
          <Text size={1} muted>
            No items found
          </Text>
        </Box>
      )}
    </>
  )
}

export type FinderLevelProps = {
  /** The field's own input props, as the form gives them: a member's form is rendered from them too. */
  input: ArrayOfObjectsInputProps
  readOnly: boolean
  options: FinderPluginOptions
  /** Whether the field holds media, and modules; its words for a folder and for what a level holds. */
  kinds: {media: boolean; modules: boolean}
  /** The type names of the media members; none: every member is media. */
  media: string[] | undefined
  words: Words
  /** The Finder's id: its dialogs are named after it. */
  id: string
  level: Level
  onLevel: (level: Level) => void
  /** The stored members of `level`, the tiles to show for it, and every asset id under them. */
  stored: Keyed[]
  shown: Keyed[]
  refs: string[]
  assets: Map<string, Asset>
  mediaName: (item: Keyed) => string
  renameMedia: (item: Keyed, typed: string) => Promise<void>
  uploads: Record<string, Upload>
  uploadFiles: (files: File[], to: Level, before?: string) => void
  latest: RefObject<{value: ArrayOfObjectsInputProps['value']}>
  /** Writes what `build` makes of the stored value; `change` also offers one Undo. False: nothing written. */
  patch: (build: (root: unknown) => Op[]) => boolean
  change: (build: (root: unknown) => Op[], title: string) => boolean
  undo: () => boolean
  /** Copies members of the level to the clipboard; pastes into it, right after the tiles `after`. */
  onCopy: (keys: string[]) => void
  onPaste: (after: string[]) => void
  /** Shows the level in this order at once and writes it shortly after. */
  onOrder: (keys: string[]) => void
  over: Over | null
  setOver: Dispatch<SetStateAction<Over | null>>
  /** Whether the focus was inside the level that just left: the next one takes it. */
  focusWithin: RefObject<boolean>
}

/** One level of a Finder: its tiles, its selection and everything that acts on them. Remounts per level. */
export function FinderLevel({
  options,
  kinds,
  words,
  id,
  level,
  onLevel,
  stored,
  shown,
  refs,
  assets,
  mediaName,
  renameMedia,
  uploads,
  uploadFiles,
  latest,
  patch,
  change,
  undo,
  onCopy,
  onPaste,
  onOrder,
  over,
  setOver,
  focusWithin,
  input,
  readOnly,
  media,
}: FinderLevelProps) {
  const {value, schemaType, renderPreview, elementProps} = input
  const {
    maxDepth = 2,
    arrangement = 'foldersFirst',
    views = [],
    rename: renames,
  } = schemaType.options?.finder ?? {}
  const client = useClient({apiVersion: API_VERSION})
  const [view, setView] = useView(input.path, views)
  const list = view === 'list'
  const title = schemaType.title ?? 'Finder'
  const moduleTypes = schemaType.of.filter((type) => kindOf({_key: '', _type: type.name}, media) === 'module')
  const insertMenu = schemaType.options?.insertMenu
  const newFolderLabel = `New ${words.folder}`
  const untitled = `untitled ${words.folder}`
  const oneKindOnly = `select only ${words.folder}s or only ${words.content} to move them`
  const OwnFolderIcon = schemaType.of.find((type) => type.name === FOLDER_TYPE)?.icon ?? FolderIcon
  const toast = useToast()
  const showStuck = useReplacingToast()
  const {zoom, zoomOut, zoomIn} = useZoom()
  // A screen without hover has no pointer to carry a file: its empty level names the button instead.
  const touchOnly = window.matchMedia('(hover: none)').matches
  const hint = emptyHint(kinds, touchOnly, level.length < maxDepth ? newFolderLabel : null)
  // Below Sanity's small breakpoint the toolbar buttons keep their icon only.
  const narrow = useMediaIndex() < 2
  const root = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  // On a phone the pane header sticks inside the same scroller as the form: the bar sticks below it.
  const [stickyTop, setStickyTop] = useState(0)
  useLayoutEffect(() => {
    const header = root.current
      ?.closest('[data-testid="document-pane"]')
      ?.querySelector('[data-testid="pane-header"]')
    if (!(header instanceof HTMLElement)) return
    // On a desktop the pane header sits above what scrolls the form: the bar then sticks at its very top.
    let scroller = root.current?.parentElement
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY))
      scroller = scroller.parentElement
    const above = !scroller || scroller.contains(header)
    const measure = () =>
      setStickyTop(above && getComputedStyle(header).position === 'sticky' ? header.offsetHeight : 0)
    const observer = new ResizeObserver(measure)
    observer.observe(header)
    return () => observer.disconnect()
  }, [])
  /** The focus goes to the tiles, which take the keyboard, or to the canvas of an empty level. */
  function focusLevel() {
    root.current?.querySelector<HTMLElement>('[role="listbox"], [data-empty]')?.focus({preventScroll: true})
  }
  // A level change remounts the root: the focus the old one held moves to the new one.
  useLayoutEffect(() => {
    const element = root.current
    if (focusWithin.current) focusLevel()
    return () => {
      focusWithin.current = !!element?.contains(document.activeElement)
    }
  }, [focusWithin])

  const [selection, setSelection] = useState<string[]>([])
  const [anchor, setAnchor] = useState<string | null>(null)
  const [marquee, setMarquee] = useState<{left: number; top: number; width: number; height: number} | null>(
    null,
  )
  const afterMarquee = useRef(false)
  const [dropOver, setDropOver] = useState<{id: string; keys: string[]} | null>(null)
  const [confirm, setConfirm] = useState<string[] | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [fresh, setFresh] = useState<string | null>(null)
  const [menu, setMenu] = useState<(MenuTarget & {x: number; y: number}) | null>(null)
  const [menuAnchor, setMenuAnchor] = useState<HTMLDivElement | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  // What each module tile of the level read from Sanity's preview: a module is named by its prepared title.
  const [prepared, setPrepared] = useState(() => new Map<string, Prepared>())
  // A module's typed name, shown while its prepared title is still `from` (the preview trails the patch).
  const [renamed, setRenamed] = useState(() => new Map<string, {from: string; to: string}>())

  const byKey = new Map(shown.map((item) => [item._key, item]))
  // Read from the form state of the input: no rule is run here.
  const nodes = nodesAt(input.members, level)
  const markersOf = (key: string) => tileMarkers(nodes.get(key), words.folder)
  const order = shown.map((item) => item._key)
  const folderKey = (key: string) => {
    const item = byKey.get(key)
    return !!item && isFolder(item)
  }
  // An upload in flight is never selected, moved or deleted.
  const settled = (key: string) => !uploads[key]
  const selectedKeys = order.filter((key) => selection.includes(key) && settled(key))
  const selected = selectedKeys.length === 1 ? selectedKeys[0]! : null
  // In a grouped arrangement folders and media never move together: such a selection does not drag.
  const stuck = arrangement !== 'mixed' && selectedKeys.some(folderKey) && !selectedKeys.every(folderKey)
  // The footer weighs the selection when there is one, else the level and everything under it.
  const weighed =
    selectedKeys.length > 1
      ? assetRefs(
          selectedKeys.flatMap((key) => byKey.get(key) ?? []),
          media,
        )
      : refs
  const totalSize = weighed.reduce((sum, ref) => sum + (assets.get(ref)?.size ?? 0), 0)
  const memberType = (item: Keyed) => schemaType.of.find((type) => type.name === item._type)
  const kindOfKey = (key: string) => {
    const item = byKey.get(key)
    return item && kindOf(item, media)
  }
  const nameOfItem = (item: Keyed) => {
    const kind = kindOf(item, media)
    if (kind !== 'module') return kind === 'folder' ? folderName(item) : mediaName(item)
    const title = prepared.get(item._key)?.title?.trim() ?? ''
    const waiting = renamed.get(item._key)
    return (waiting?.from === title ? waiting.to : title) || (memberType(item)?.title ?? 'Item')
  }
  // Resolved from the schema and the options, never from the value: a module holding an image is no media.
  const renameOf = (item: Keyed): 'asset' | (FinderRename & {multiline?: boolean}) | null => {
    const option = renames?.[item._type ?? '']
    if (typeof option === 'object') return option
    const target = renameTarget(memberType(item), option, kindOf(item, media) === 'media')
    if (!target || target === 'asset') return target
    const {field, multiline} = target
    return {
      multiline,
      read: (member) => (typeof member[field] === 'string' ? member[field] : ''),
      write: (name) => ({[field]: name}),
    }
  }
  function pick(key: string | null) {
    setSelection(key ? [key] : [])
    setAnchor(key)
  }

  // The portaled menu takes the focus with it: back on the tiles, the keyboard still answers.
  function closeMenu() {
    setMenu(null)
    focusLevel()
  }

  const nameOf = (target: Level) => {
    const key = target.at(-1)
    if (!key) return title
    return folderName(itemsAt(value, target.slice(0, -1))?.find((item) => item._key === key))
  }

  const nameOfKey = (key: string) => {
    const item = byKey.get(key)
    return item ? nameOfItem(item) : 'this item'
  }

  function open(target: Level) {
    setRenaming(null)
    pick(null)
    onLevel(target)
    focusLevel()
  }

  const springKey = over?.id.startsWith(FOLDER) ? keyOf(over.id) : null
  const springOpen = useEffectEvent((key: string) => open([...level, key]))
  useEffect(() => {
    if (!springKey) return
    const timer = setTimeout(() => springOpen(springKey), SPRING_MS)
    return () => clearTimeout(timer)
  }, [springKey])

  function newFolder() {
    if (fresh !== null) return
    let key = ''
    const made = patch((root) => {
      const added = addFolder(root, level, untitled, maxDepth, arrangement)
      key = added?.key ?? ''
      return added?.ops ?? []
    })
    if (!made) return
    pick(key)
    setRenaming(key)
    setFresh(key)
  }

  /** A new member of `type` right after the tile `after`, else at the end of the level; its form opens. */
  async function add(type: SchemaType, after?: string) {
    let initial: object | undefined
    try {
      initial = await input.resolveInitialValue(type, {})
    } catch (error) {
      toast.push({
        status: 'error',
        title: `Could not resolve the initial value of ${type.title ?? type.name}`,
        description: error instanceof Error ? error.message : undefined,
      })
      return
    }
    const key = randomKey()
    const member = {...initial, _type: type.name, _key: key}
    if (!patch((root) => addMembers(root, level, [member], arrangement, after ? [after] : []))) return
    pick(key)
    setEditing(key)
  }

  const isEmpty = (key: string) => {
    const item = byKey.get(key)
    return !!item && isFolder(item) && !item.items?.length
  }

  // Every delete can be undone; only one that takes a folder's content with it asks first.
  function askDelete(keys: string[]) {
    if (!keys.length || readOnly) return
    if (keys.some((key) => folderKey(key) && !isEmpty(key))) setConfirm(keys)
    else deleteNow(keys)
  }

  function deleteNow(all: string[]) {
    const keys = all.filter(settled)
    if (change(() => removeOps(level, keys), `${plural(keys.length, 'item')} deleted`)) pick(null)
  }

  // A folder New folder just made, left unnamed and still empty, was never wanted: it goes.
  function dropFresh(key: string) {
    setRenaming(null)
    setFresh(null)
    if (isEmpty(key)) patch(() => removeOps(level, [key]))
  }

  function moveTo(keys: string[], to: Level) {
    const moving = keys.filter(settled)
    const check = canMove(latest.current.value, level, moving, to, maxDepth, words)
    if (!check.ok) {
      toast.push({status: 'error', title: check.reason, duration: 3000})
      return
    }
    const title = `${plural(moving.length, 'item')} moved to ${nameOf(to)}`
    if (!change((root) => moveItems(root, level, moving, to, maxDepth, arrangement), title)) return
    pick(null)
    focusLevel()
  }

  /** Copies of `keys` right after the last of them, selected; one Undo takes them back. */
  function duplicate(keys: string[]) {
    const copied = keys.filter(settled)
    let copies: string[] = []
    const build = (root: unknown) => {
      const made = duplicateOps(root, level, copied, arrangement)
      copies = made.keys
      return made.ops
    }
    if (!change(build, `${plural(copied.length, 'item')} duplicated`)) return
    setSelection(copies)
    setAnchor(copies.at(-1) ?? null)
    focusLevel()
  }

  /** A folder, or a member whose type has a rename target; an asset rename needs its asset loaded. */
  const canRename = (key: string) => {
    const item = byKey.get(key)
    if (readOnly || !item || !settled(key)) return false
    if (isFolder(item)) return true
    const target = renameOf(item)
    return target === 'asset' ? !!assets.get(assetRef(item) ?? '') : !!target
  }
  /** Why Rename is off for an item whose type has no rename target, else null. */
  const renameOff = (key: string) => {
    const item = byKey.get(key)
    if (readOnly || !item || !settled(key) || isFolder(item) || renameOf(item)) return null
    return `Rename is off for ${memberType(item)?.title ?? 'this item'}`
  }
  const rename = (key: string) => {
    if (canRename(key)) setRenaming(key)
  }

  async function renameMember(item: Keyed, target: FinderRename, typed: string) {
    const key = item._key
    const member = item as FinderMember
    const name = typed.trim()
    if (!name || name === target.read(member)) return
    const forget = () =>
      setRenamed((previous) => {
        const next = new Map(previous)
        next.delete(key)
        return next
      })
    const from = prepared.get(key)?.title?.trim() ?? ''
    setRenamed((previous) => new Map(previous).set(key, {from, to: name}))
    try {
      const fields = await target.write(name, {member, client})
      if (fields) patch((root) => setFields(root, level, key, fields))
      // A rename that leaves the prepared title as it was has no preview to wait for.
      window.setTimeout(forget, RENAMED_MS)
    } catch (error) {
      forget()
      toast.push({
        status: 'error',
        title: `Could not rename ${nameOfItem(item)}`,
        description: error instanceof Error ? error.message : undefined,
      })
    }
  }

  /** The rename field of a media or a module: what it opens with and where the typed name goes. */
  const memberRename = (item: Keyed) => {
    const target = renameOf(item)
    return {
      initial:
        target && target !== 'asset' ? target.read(item as FinderMember) : splitName(nameOfItem(item)).base,
      multiline: target !== 'asset' && !!target?.multiline,
      onRenameSubmit: (typed: string, keyboard: boolean) => {
        setRenaming(null)
        if (target === 'asset') void renameMedia(item, typed)
        else if (target) void renameMember(item, target, typed)
        if (keyboard) focusLevel()
      },
      onRenameCancel: () => {
        setRenaming(null)
        focusLevel()
      },
    }
  }

  // A member deleted elsewhere takes its Edit dialog with it; one just added is not in the value yet.
  const editingShown = editing !== null && byKey.has(editing)
  const [editingSeen, setEditingSeen] = useState(false)
  if (editingShown !== editingSeen) {
    setEditingSeen(editingShown)
    if (!editingShown) setEditing(null)
  }

  const previewable = shown.filter((item) => kindOf(item, media) === 'media' && settled(item._key))
  const previewIndex = previewable.findIndex((item) => item._key === preview)
  const previewed = previewable[previewIndex]
  if (preview !== null && !previewed) setPreview(null)
  const openPreview = (key: string) => {
    if (previewable.some((item) => item._key === key)) setPreview(key)
  }
  /** Enter, a double click, a double tap: a folder opens its level, a media its preview, a module its form. */
  function openKey(key: string) {
    const kind = kindOfKey(key)
    if (kind === 'folder') open([...level, key])
    else if (kind === 'module' && settled(key)) setEditing(key)
    else openPreview(key)
  }
  const sanityPreview = (item: Keyed) => {
    const type = memberType(item)
    return type ? renderPreview({layout: 'media', schemaType: type, value: item}) : null
  }
  function previewOf(item: Keyed) {
    const asset = assets.get(assetRef(item) ?? '')
    if (asset?._type === 'sanity.imageAsset' && asset.url)
      return <img src={`${asset.url}?w=1600&fit=max&auto=format`} alt={mediaName(item)} />
    return options.renderPreview?.(item as FinderMember) ?? sanityPreview(item)
  }

  function folderTarget(key: string): boolean | 'refused' {
    if (over?.id === `${FOLDER}${key}`) return true
    if (dropOver?.id !== `${INTO}${key}`) return false
    return canMove(value, level, dropOver.keys, [...level, key], maxDepth, words).ok || 'refused'
  }

  const trail: Level[] = [[], ...level.map((_, index) => level.slice(0, index + 1))]
  const targetLevel = (drop: string): Level =>
    drop.startsWith(INTO) ? [...level, keyOf(drop)] : (trail[Number(keyOf(drop))] ?? [])

  /** The level's order once `moving` went one place or one row as a block, inside its kind when grouped. */
  function nudged(moving: string[], arrow: NudgeKey): string[] | null {
    const first = moving[0]
    if (readOnly || !first) return null
    if (arrangement !== 'mixed' && moving.some(folderKey) && !moving.every(folderKey)) return null
    const run = arrangement === 'mixed' ? order : order.filter((key) => folderKey(key) === folderKey(first))
    const grid = root.current?.querySelector('[role="listbox"]')
    const columns = grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 1
    let next: string[] | null = null
    if (moving.length === 1) {
      const index = run.indexOf(first)
      const to = nudgeTarget(index, run.length, columns, arrow)
      if (to !== null) {
        next = [...run]
        next.splice(to, 0, ...next.splice(index, 1))
      }
    } else next = shiftBlock(run, moving, nudgeStep(arrow, columns))
    if (!next || next.some((key, index) => key !== run[index] && !settled(key))) return null
    const moved = [...next]
    return order.map((key) => (run.includes(key) ? moved.shift()! : key))
  }
  function nudge(moving: string[], arrow: NudgeKey) {
    const next = nudged(moving, arrow)
    if (next) onOrder(next)
  }

  /** The tile an arrow, Home or End selects, from the last one picked: the first tile when there is none. */
  function neighbour(key: string): string | null {
    const keys = order.filter(settled)
    const cell = (other: string) =>
      root.current?.querySelector<HTMLElement>(`[role="option"][data-key="${other}"]`)
    const here = anchor && keys.includes(anchor) ? cell(anchor) : null
    if (key === 'End') return keys.at(-1) ?? null
    if (!anchor || !here || key === 'Home') return keys[0] ?? null
    if (key === 'ArrowLeft' || key === 'ArrowRight')
      return keys[keys.indexOf(anchor) + (key === 'ArrowLeft' ? -1 : 1)] ?? null
    // Up and down take the nearest tile of the next row that holds one: a group starts its own row.
    let best: {key: string; rows: number; across: number} | null = null
    for (const other of keys) {
      const there = cell(other)
      const rows = there ? (there.offsetTop - here.offsetTop) * (key === 'ArrowDown' ? 1 : -1) : 0
      if (!there || rows <= 0) continue
      const across = Math.abs(there.offsetLeft - here.offsetLeft)
      if (!best || rows < best.rows || (rows === best.rows && across < best.across))
        best = {key: other, rows, across}
    }
    return best?.key ?? null
  }

  function startMarquee(event: PointerEvent<HTMLDivElement>) {
    afterMarquee.current = false
    if (event.button !== 0 || (event.target as Element).closest('[data-key], input, textarea, button')) return
    const base = event.metaKey || event.ctrlKey || event.shiftKey ? selectedKeys : []
    const x0 = event.clientX
    const y0 = event.clientY
    const tiles = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-key]')]
      .map((element) => ({key: element.dataset.key!, rect: element.getBoundingClientRect()}))
      .filter((tile) => settled(tile.key))
    let moved = false
    let pointer = {x: x0, y: y0}
    let frame = 0
    let hits: string | null = null
    let last: string | undefined
    const draw = () => {
      frame = 0
      const left = Math.min(x0, pointer.x)
      const top = Math.min(y0, pointer.y)
      const right = Math.max(x0, pointer.x)
      const bottom = Math.max(y0, pointer.y)
      setMarquee({left, top, width: right - left, height: bottom - top})
      const hit = tiles
        .filter(({rect}) => rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top)
        .map((tile) => tile.key)
      if (hit.join() === hits) return
      hits = hit.join()
      last = hit.at(-1)
      setSelection([...new Set([...base, ...hit])])
    }
    const move = (moveEvent: globalThis.PointerEvent) => {
      if (!moved && Math.hypot(moveEvent.clientX - x0, moveEvent.clientY - y0) < 4) return
      moved = true
      pointer = {x: moveEvent.clientX, y: moveEvent.clientY}
      frame ||= requestAnimationFrame(draw)
    }
    const up = (upEvent: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (frame) {
        cancelAnimationFrame(frame)
        draw()
      }
      setMarquee(null)
      if (last) setAnchor(last)
      afterMarquee.current = moved && upEvent.type === 'pointerup'
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function hover(target: string | null, to: Level = [], files = 0) {
    setOver((previous) =>
      target === null || readOnly
        ? null
        : previous?.id === target && previous.files === files
          ? previous
          : {id: target, to, files},
    )
  }

  /** The tile files dropped on the canvas go before: the one at the pointer's place, none at the end. */
  function dropPlace(event: DragEvent) {
    const grid = root.current?.querySelector<HTMLElement>('[role="listbox"]')
    const slots = grid ? slotBoxes(grid) : []
    const index = dropIndex(slots, event.clientX, event.clientY, list)
    if (index === null) return undefined
    const next = slots.slice(index).flatMap((slot) => (settled(slot.key) ? (byKey.get(slot.key) ?? []) : []))
    return dropAnchor(next, arrangement)
  }

  const fileProps = (target: string, to: Level) => {
    // Rows touch: the top and bottom quarters of a folder row are places between rows, left to the canvas.
    const between = (event: DragEvent) => {
      if (!list || !target.startsWith(FOLDER)) return false
      const box = event.currentTarget.getBoundingClientRect()
      return onEdge(box.top, box.height, event.clientY)
    }
    return {
      onDragOver: (event: DragEvent) => {
        if (!hasFiles(event) || readOnly || between(event)) return
        event.stopPropagation()
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        // A field without media still takes the drop, to say why it refuses the files.
        if (kinds.media) hover(target, to, fileCount(event))
      },
      onDrop: (event: DragEvent) => {
        if (!hasFiles(event) || readOnly || between(event)) return
        event.preventDefault()
        event.stopPropagation()
        setOver(null)
        uploadFiles([...event.dataTransfer.files], to, target === 'area' ? dropPlace(event) : undefined)
      },
    }
  }

  const openMenu = (target: MenuTarget, x: number, y: number) => {
    if (
      target.kind !== 'canvas' &&
      target.key &&
      !(selectedKeys.length > 1 && selectedKeys.includes(target.key))
    )
      pick(target.key)
    setMenu({...target, x, y})
  }

  const tileMenu = (key: string): MenuTarget =>
    selectedKeys.length > 1 && selectedKeys.includes(key)
      ? {kind: 'selection', key: null}
      : {kind: kindOfKey(key) ?? 'media', key}

  const tileProps = (key: string) => ({
    list,
    validation: markersOf(key),
    selected: selectedKeys.includes(key),
    readOnly,
    renaming: renaming === key,
    onRename: () => rename(key),
    onMenu: (box: DOMRect) => openMenu(tileMenu(key), box.left, box.bottom),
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
      } else pick(key)
    },
    onContextMenu: (event: MouseEvent<HTMLDivElement>) => {
      event.preventDefault()
      event.stopPropagation()
      openMenu(tileMenu(key), event.clientX, event.clientY)
    },
  })

  /** The same actions for the right-click menu, a tile's "..." button and the toolbar menu. */
  function menuItems(target: MenuTarget, close: () => void) {
    const run = (action: () => void) => () => {
      close()
      action()
    }
    if (target.kind === 'canvas')
      return (
        <>
          {kinds.media && (
            <MenuItem
              text='Upload'
              icon={UploadIcon}
              fontSize={1}
              disabled={readOnly}
              onClick={run(() => fileInput.current?.click())}
            />
          )}
          {kinds.modules && !readOnly && (
            <MenuGroup text='Add' icon={AddCircleIcon} fontSize={1} popover={{portal: true}}>
              <AddItems
                types={moduleTypes}
                menu={insertMenu}
                onPick={(type) => {
                  close()
                  void add(type)
                }}
              />
            </MenuGroup>
          )}
          <MenuItem
            text={newFolderLabel}
            icon={NewFolderIcon}
            fontSize={1}
            disabled={readOnly || level.length >= maxDepth}
            onClick={run(newFolder)}
          />
          <MenuItem
            text='Paste'
            icon={ClipboardIcon}
            fontSize={1}
            disabled={readOnly}
            onClick={run(() => onPaste(selectedKeys))}
          />
        </>
      )
    const key = target.key
    const keys = key ? [key] : selectedKeys
    // Every level above this one, then the folders of this one: what a drag reaches, for touch and keyboard.
    const destinations: Level[] = [
      ...trail.slice(0, -1),
      ...shown.flatMap((item) =>
        isFolder(item) && settled(item._key) && !keys.includes(item._key) ? [[...level, item._key]] : [],
      ),
    ]
    return (
      <>
        {key && target.kind !== 'module' && (
          <MenuItem
            text='Open'
            icon={target.kind === 'folder' ? OwnFolderIcon : ExpandIcon}
            fontSize={1}
            onClick={run(() => openKey(key))}
          />
        )}
        {key && canRename(key) && (
          <MenuItem text='Rename' icon={EditIcon} fontSize={1} onClick={run(() => rename(key))} />
        )}
        {key && renameOff(key) && (
          <Tooltip content={<Text size={1}>{renameOff(key)}</Text>} placement='right' padding={2} portal>
            <div>
              <MenuItem text='Rename' icon={EditIcon} fontSize={1} disabled />
            </div>
          </Tooltip>
        )}
        {key && target.kind !== 'folder' && (
          <MenuItem text='Edit' icon={ComposeIcon} fontSize={1} onClick={run(() => setEditing(key))} />
        )}
        <MenuItem
          text='Duplicate'
          icon={DocumentsIcon}
          fontSize={1}
          disabled={readOnly}
          onClick={run(() => duplicate(keys))}
        />
        <MenuItem text='Copy' icon={CopyIcon} fontSize={1} onClick={run(() => onCopy(keys))} />
        {key && kinds.modules && !readOnly && (
          <MenuGroup text='Insert after' icon={InsertBelowIcon} fontSize={1} popover={{portal: true}}>
            <AddItems
              types={moduleTypes}
              menu={insertMenu}
              onPick={(type) => {
                close()
                void add(type, key)
              }}
            />
          </MenuGroup>
        )}
        {destinations.length > 0 && (
          <MenuGroup text='Move to…' icon={FolderIcon} fontSize={1} popover={{portal: true}}>
            {destinations.map((to) => (
              <MenuItem
                key={levelId(to) || 'root'}
                text={nameOf(to)}
                icon={to.length ? OwnFolderIcon : FolderIcon}
                fontSize={1}
                disabled={readOnly || !canMove(value, level, keys, to, maxDepth, words).ok}
                onClick={run(() => moveTo(keys, to))}
              />
            ))}
          </MenuGroup>
        )}
        <MenuItem
          text='Move earlier'
          icon={list ? ArrowUpIcon : ArrowLeftIcon}
          fontSize={1}
          disabled={!nudged(keys, 'ArrowLeft')}
          onClick={run(() => nudge(keys, 'ArrowLeft'))}
        />
        <MenuItem
          text='Move later'
          icon={list ? ArrowDownIcon : ArrowRightIcon}
          fontSize={1}
          disabled={!nudged(keys, 'ArrowRight')}
          onClick={run(() => nudge(keys, 'ArrowRight'))}
        />
        <MenuDivider />
        <MenuItem
          text={
            key
              ? target.kind === 'folder'
                ? `Delete ${words.folder}`
                : 'Delete'
              : `Delete ${keys.length} items`
          }
          icon={TrashIcon}
          tone='critical'
          fontSize={1}
          disabled={readOnly}
          onClick={run(() => askDelete(keys))}
        />
      </>
    )
  }

  /**
   * Whether a menu or a dialog has the keys: the Finder's own, or any other over it (Sanity's dialog of
   * a member's form may leave the focus on the tiles). A dialog the Finder sits in is not over it.
   */
  const covered = () =>
    !!confirm ||
    !!menu ||
    !!editing ||
    preview !== null ||
    [...document.querySelectorAll('[role="dialog"]')].some((dialog) => !dialog.contains(root.current))

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Portaled menus and dialogs bubble here through React: only the Finder's own DOM counts.
    const target = event.target as Element
    if (!event.currentTarget.contains(target)) return
    if (covered() || target.closest('input, textarea')) return
    const command = event.metaKey || event.ctrlKey
    if (command && !event.shiftKey && event.key.toLowerCase() === 'z') {
      if (!undo()) return
    } else if (event.key === 'Escape') {
      // The toolbar menu keeps the focus on its button: this Escape only closes it.
      if (target.closest('[aria-expanded="true"]')) return
      if (selectedKeys.length) pick(null)
      else return
    } else if (event.key === 'a' && command) setSelection(order.filter(settled))
    else if ((event.key === 'Backspace' || event.key === 'Delete') && selectedKeys.length)
      askDelete(selectedKeys)
    // The keys below belong to the tiles: a focused toolbar button keeps its own.
    else if (!target.closest('[role="listbox"]') || command || event.shiftKey) return
    else if (NUDGE_KEYS.includes(event.key) && event.altKey) nudge(selectedKeys, event.key as NudgeKey)
    else if (MOVE_KEYS.includes(event.key)) {
      const next = neighbour(event.key)
      if (next) {
        pick(next)
        root.current?.querySelector(`[role="option"][data-key="${next}"]`)?.scrollIntoView({block: 'nearest'})
      }
    } else if (!selected) return
    else if (event.key === 'Enter') openKey(selected)
    else if (event.key === ' ' && !folderKey(selected)) openPreview(selected)
    else if (event.key === 'F2') rename(selected)
    else return
    event.preventDefault()
  }

  // Sanity's pane takes mod+C and mod+V in a native listener, for the path the form focused last: only
  // a native listener below it runs first (React's `onKeyDown` comes after both).
  const onClipboardKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    const key = event.key.toLowerCase()
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
    if (key !== 'c' && key !== 'v') return
    if ((event.target as Element).closest('input, textarea, [contenteditable="true"]')) return
    // Left to Sanity's pane: a key a dialog owns, and a copy with no tile selected (the focused field).
    if (covered() || (key === 'c' && !selectedKeys.length)) return
    event.stopPropagation()
    event.preventDefault()
    if (key === 'c') onCopy(selectedKeys)
    else onPaste(selectedKeys)
  })
  useEffect(() => {
    const element = root.current
    const listener = (event: globalThis.KeyboardEvent) => onClipboardKey(event)
    element?.addEventListener('keydown', listener)
    return () => element?.removeEventListener('keydown', listener)
  }, [])

  const folders = stored.filter(isFolder).length
  const selectedMenu: MenuTarget | null = selected
    ? tileMenu(selected)
    : selectedKeys.length
      ? {kind: 'selection', key: null}
      : null

  return (
    <Root
      ref={(element: HTMLDivElement | null) => {
        root.current = element
        elementProps.ref.current = element
      }}
      border
      radius={2}
      tabIndex={-1}
      role='group'
      id={elementProps.id}
      data-testid='finder'
      data-finder
      aria-label={title}
      aria-describedby={elementProps['aria-describedby']}
      style={
        {
          ...elementProps.style,
          '--finder-scale': list ? 1 : zoom,
          '--finder-sticky-top': `${stickyTop}px`,
        } as CSSProperties
      }
      // The form focuses the root, as a click between two tiles does: the tiles take it from there.
      onFocus={(event: FocusEvent<HTMLDivElement>) => {
        elementProps.onFocus(event)
        if (event.target === event.currentTarget) focusLevel()
      }}
      onBlur={elementProps.onBlur}
      onKeyDown={onKeyDown}
      onDragOver={(event: DragEvent) => {
        hover(null)
        // Files dropped outside a target would otherwise open in the browser tab.
        if (hasFiles(event)) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'none'
        }
      }}
      onDragLeave={(event: DragEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) hover(null)
      }}
      onDrop={(event: DragEvent) => event.preventDefault()}
    >
      <Bar data-bar='header' align='center' gap={1} padding={2}>
        <Crumbs>
          <Breadcrumbs>
            {trail.map((crumb, index) => {
              const drop = `${CRUMB}${index}`
              const current = index === trail.length - 1
              return (
                <Button
                  key={levelId(crumb) || 'root'}
                  mode='bleed'
                  fontSize={1}
                  padding={2}
                  // The field's own label already names the root: its crumb is the folder icon alone.
                  icon={index ? undefined : FolderIcon}
                  aria-label={index ? undefined : title}
                  data-testid='finder-crumb'
                  data-drop={current ? undefined : drop}
                  aria-current={current ? 'page' : undefined}
                  tone={dropOver?.id === drop ? 'primary' : 'default'}
                  selected={over?.id === drop || dropOver?.id === drop}
                  onClick={() => open(crumb)}
                  {...fileProps(drop, crumb)}
                >
                  {index > 0 && (
                    <Text size={1} weight='medium' textOverflow='ellipsis'>
                      {nameOf(crumb)}
                    </Text>
                  )}
                </Button>
              )
            })}
          </Breadcrumbs>
        </Crumbs>
        {views.length > 1 &&
          VIEWS.filter(({name}) => views.includes(name)).map(({name, label, icon}) => (
            <Tooltip key={name} content={<Text size={1}>{label}</Text>} placement='bottom' padding={2} portal>
              <Button
                mode='bleed'
                fontSize={1}
                padding={2}
                icon={icon}
                aria-label={label}
                aria-pressed={view === name}
                selected={view === name}
                data-testid={`finder-view-${name}`}
                onClick={() => setView(name)}
              />
            </Tooltip>
          ))}
        {kinds.media && (
          <Button
            mode='bleed'
            fontSize={1}
            padding={2}
            icon={UploadIcon}
            text={narrow ? undefined : 'Upload'}
            aria-label='Upload'
            disabled={readOnly}
            data-testid='finder-upload'
            onClick={() => fileInput.current?.click()}
          />
        )}
        {kinds.modules && (
          <MenuButton
            id={`${id}-add`}
            button={
              <Button
                mode='bleed'
                fontSize={1}
                padding={2}
                icon={AddCircleIcon}
                text={narrow ? undefined : 'Add'}
                aria-label='Add'
                disabled={readOnly}
                data-testid='finder-add'
              />
            }
            menu={
              <Menu>
                <AddItems types={moduleTypes} menu={insertMenu} onPick={(type) => void add(type)} />
              </Menu>
            }
            popover={{portal: true, placement: 'bottom-end'}}
          />
        )}
        <Button
          mode='bleed'
          fontSize={1}
          padding={2}
          icon={NewFolderIcon}
          text={narrow ? undefined : newFolderLabel}
          aria-label={newFolderLabel}
          disabled={readOnly || level.length >= maxDepth}
          data-testid='finder-new-folder'
          // While a new folder waits for its name, its field keeps the focus: a blur would drop and remake it.
          onMouseDown={(event: MouseEvent) => fresh !== null && event.preventDefault()}
          onClick={newFolder}
        />
        <MenuButton
          id={`${id}-menu`}
          button={
            <Button
              mode='bleed'
              fontSize={1}
              padding={2}
              icon={EllipsisHorizontalIcon}
              aria-label='Actions'
              data-testid='finder-menu'
            />
          }
          menu={
            <Menu>
              {menuItems({kind: 'canvas', key: null}, () => undefined)}
              {selectedMenu && <MenuDivider />}
              {selectedMenu && menuItems(selectedMenu, () => undefined)}
            </Menu>
          }
          popover={{portal: true, placement: 'bottom-end'}}
        />
        <input
          ref={fileInput}
          type='file'
          multiple
          accept={options.accept ?? (options.useUpload ? undefined : 'image/*')}
          hidden
          onChange={(event) => {
            uploadFiles([...(event.currentTarget.files ?? [])], level)
            event.currentTarget.value = ''
          }}
        />
      </Bar>
      <Content
        data-target={over?.id === 'area' || undefined}
        data-empty={shown.length ? undefined : ''}
        tabIndex={shown.length ? undefined : 0}
        onClick={() => {
          if (afterMarquee.current) afterMarquee.current = false
          else pick(null)
        }}
        onPointerDown={startMarquee}
        onContextMenu={(event) => {
          event.preventDefault()
          pick(null)
          setMenu({kind: 'canvas', key: null, x: event.clientX, y: event.clientY})
        }}
        {...fileProps('area', level)}
      >
        {shown.length > 0 ? (
          <FinderGrid
            key={view}
            view={view}
            id={id}
            label={title}
            active={anchor}
            group={stuck ? [] : selectedKeys}
            onStuck={() =>
              showStuck({
                status: 'info',
                title: capitalize(oneKindOnly),
                duration: 3000,
              })
            }
            clamp={(keys, key, target) =>
              clampIndex(
                keys.flatMap((other) => byKey.get(other) ?? []),
                key,
                target,
                arrangement,
              )
            }
            onOrder={(next) => patch((root) => reorderOps(root, level, next, arrangement))}
            accepts={(target) => target.startsWith(CRUMB) || target.startsWith(INTO)}
            onHover={(target, keys) => setDropOver(target ? {id: target, keys} : null)}
            onDrop={(target, keys) => moveTo(keys, targetLevel(target))}
            items={shown.map((item) => {
              const key = item._key
              const uploading = uploads[key]
              const folder = isFolder(item)
              const name = uploading ? uploading.filename : nameOfItem(item)
              const state = {
                key,
                name,
                description: describeMarkers(markersOf(key)),
                group:
                  arrangement === 'mixed' ? null : capitalize(folder ? `${words.folder}s` : words.content),
                selected: selectedKeys.includes(key),
                stuck: stuck && selectedKeys.includes(key) && !readOnly,
                locked: readOnly || !!uploading || renaming === key || (stuck && selectedKeys.includes(key)),
              }
              if (uploading)
                return {
                  ...state,
                  testId: 'finder-uploading',
                  node: (
                    <UploadTile filename={uploading.filename} progress={uploading.progress} list={list} />
                  ),
                }
              if (kindOf(item, media) === 'module') {
                const typeTitle = memberType(item)?.title ?? ''
                return {
                  ...state,
                  testId: 'finder-module',
                  node: (
                    <ModuleTile
                      {...tileProps(key)}
                      name={name}
                      type={typeTitle}
                      meta={prepared.get(key)?.subtitle || (list || name === typeTitle ? '' : typeTitle)}
                      preview={sanityPreview(item)}
                      module
                      schemaType={memberType(item)}
                      value={item}
                      onPrepared={(next) =>
                        setPrepared((previous) => {
                          const known = previous.get(key)
                          return known?.title === next.title && known?.subtitle === next.subtitle
                            ? previous
                            : new Map(previous).set(key, next)
                        })
                      }
                      onOpen={() => openKey(key)}
                      {...memberRename(item)}
                    />
                  ),
                }
              }
              if (!folder)
                return {
                  ...state,
                  testId: 'finder-media',
                  node: (
                    <MediaTile
                      {...tileProps(key)}
                      name={name}
                      type={memberType(item)?.title ?? ''}
                      meta={list ? '' : (memberType(item)?.title ?? '')}
                      preview={sanityPreview(item)}
                      onOpen={() => openPreview(key)}
                      {...memberRename(item)}
                    />
                  ),
                }
              const inside = Object.values(uploads).filter((entry) =>
                `${entry.level}/`.startsWith(`${levelId([...level, key])}/`),
              ).length
              const content = keyed(item.items)
              const subfolders = content.filter(isFolder).length
              return {
                ...state,
                testId: 'finder-folder',
                node: (
                  <FolderTile
                    {...tileProps(key)}
                    name={name}
                    type={capitalize(words.folder)}
                    meta={
                      inside
                        ? `Uploading ${plural(inside, 'file')}`
                        : summary(subfolders, content.length - subfolders, 'Empty', words.folder)
                    }
                    drop={`${INTO}${key}`}
                    target={folderTarget(key)}
                    onOpen={() => open([...level, key])}
                    onRenameSubmit={(typed, keyboard) => {
                      const unnamed = !typed.trim() || (!keyboard && typed.trim() === untitled)
                      if (fresh === key && unnamed) return dropFresh(key)
                      patch((root) => renameFolder(root, level, key, typed))
                      setRenaming(null)
                      setFresh(null)
                      if (keyboard) focusLevel()
                    }}
                    onRenameCancel={() => {
                      if (fresh === key) dropFresh(key)
                      else setRenaming(null)
                      focusLevel()
                    }}
                    {...fileProps(`${FOLDER}${key}`, [...level, key])}
                  />
                ),
              }
            })}
          />
        ) : (
          <Flex flex={1} direction='column' align='center' justify='center' gap={3} padding={4}>
            <Text size={1} weight='medium'>
              {level.length ? `${nameOf(level)} is empty` : 'Nothing here yet'}
            </Text>
            {hint && (
              <Text size={1} muted>
                {hint}
              </Text>
            )}
          </Flex>
        )}
        {over?.files ? (
          <DropPill tone='primary' radius={6} padding={2} shadow={2}>
            <Text size={1}>
              Drop {plural(over.files, 'file')} into {nameOf(over.to)}
            </Text>
          </DropPill>
        ) : null}
      </Content>
      {marquee && <Marquee style={marquee} />}
      <Bar data-bar='footer' align='center' gap={1} padding={2}>
        <Box flex={1} padding={2}>
          <Text size={1} muted data-testid='finder-count'>
            {selectedKeys.length > 1
              ? `${selectedKeys.length} of ${order.length} selected${stuck ? ` · ${oneKindOnly}` : ''}`
              : summary(folders, stored.length - folders, '0 items', words.folder)}
            {totalSize > 0 && ` / ${formatBytes(totalSize)}`}
          </Text>
        </Box>
        {!list && (
          <>
            <Button
              mode='bleed'
              fontSize={1}
              padding={2}
              icon={RemoveIcon}
              aria-label='Zoom out'
              data-testid='finder-zoom-out'
              disabled={!zoomOut}
              onClick={zoomOut}
            />
            <Button
              mode='bleed'
              fontSize={1}
              padding={2}
              icon={AddIcon}
              aria-label='Zoom in'
              data-testid='finder-zoom-in'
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
            // The pane would hide a menu whose point sits on its bottom edge (a button flush with it).
            referenceBoundary={document.body}
            content={
              <Menu onClickOutside={closeMenu} onEscape={closeMenu} shouldFocus='first'>
                {menuItems(menu, closeMenu)}
              </Menu>
            }
          />
        </>
      )}
      {previewed && (
        <PreviewDialog
          id={`${id}-preview`}
          name={mediaName(previewed)}
          index={previewIndex}
          count={previewable.length}
          onStep={(step) => setPreview(previewable[previewIndex + step]?._key ?? preview)}
          onClose={() => {
            setPreview(null)
            focusLevel()
          }}
        >
          {previewOf(previewed)}
        </PreviewDialog>
      )}
      {editing && byKey.has(editing) && (
        <Dialog
          id={`${id}-edit`}
          header={`Edit ${nameOfKey(editing)}`}
          width={1}
          data-testid='finder-edit'
          onClose={() => {
            setEditing(null)
            focusLevel()
          }}
        >
          <Box padding={4}>
            <MemberForm input={input} keys={[...level, editing]} />
          </Box>
        </Dialog>
      )}
      {confirm && (
        <DeleteDialog
          id={`${id}-delete`}
          title={
            confirm.length === 1 ? `Delete ${nameOfKey(confirm[0]!)}?` : `Delete ${confirm.length} items?`
          }
          onCancel={() => {
            setConfirm(null)
            focusLevel()
          }}
          onDelete={() => {
            deleteNow(confirm)
            setConfirm(null)
            focusLevel()
          }}
        />
      )}
    </Root>
  )
}
