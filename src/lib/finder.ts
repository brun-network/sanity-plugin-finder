export type NudgeKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'

export const nudgeStep = (key: NudgeKey, columns: number) =>
  ({ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns})[key]

/** Where an arrow key moves the tile at `index` of a grid of `columns`, or null at an edge. */
export function nudgeTarget(index: number, length: number, columns: number, key: NudgeKey): number | null {
  const to = index + nudgeStep(key, columns)
  if (to >= 0 && to < length) return to
  const lastRow = Math.floor((length - 1) / columns)
  return key === 'ArrowDown' && Math.floor(index / columns) < lastRow ? length - 1 : null
}

/** `keys` with the `selected` ones moved `step` places as a block, gaps kept; null when it would leave the grid. */
export function shiftBlock(keys: string[], selected: string[], step: number): string[] | null {
  const moved = new Map<number, string>()
  for (const [index, key] of keys.entries()) {
    if (!selected.includes(key)) continue
    const to = index + step
    if (to < 0 || to >= keys.length) return null
    moved.set(to, key)
  }
  if (!moved.size || !step) return null
  const rest = keys.filter((key) => !selected.includes(key))
  return keys.map((_, index) => moved.get(index) ?? rest.shift()!)
}

/** `items` in the order of `keys`, or null when they do not hold the same keys. */
export function inOrder<T extends {_key: string}>(items: T[], keys: string[]): T[] | null {
  if (keys.length !== items.length) return null
  const byKey = new Map(items.map((item) => [item._key, item]))
  const sorted = keys.map((key) => byKey.get(key))
  return sorted.every((item) => item !== undefined) ? sorted : null
}

/** A tile's slot on screen. */
export type Box = {left: number; top: number; width: number; height: number}

/** The middle of a slot that takes drops (a folder) nests into it; only its edges are places between slots. */
export const NEST = [0.25, 0.75] as const

/** Whether the point `at` on a slot's axis is in its outer quarters: never in its middle, nor outside it. */
export function onEdge(start: number, size: number, at: number): boolean {
  const across = (at - start) / size
  return (across >= 0 && across < NEST[0]) || (across > NEST[1] && across <= 1)
}

/**
 * The index files dropped at a point take among the slots, in the order shown: past every row above and
 * every slot of its row whose middle it passed (a list: every row whose middle it passed). Null outside them.
 */
export function dropIndex(boxes: Box[], x: number, y: number, list: boolean): number | null {
  const inside =
    x >= Math.min(...boxes.map((box) => box.left)) &&
    x <= Math.max(...boxes.map((box) => box.left + box.width)) &&
    y >= Math.min(...boxes.map((box) => box.top)) &&
    y <= Math.max(...boxes.map((box) => box.top + box.height))
  if (!inside) return null
  return boxes.filter((box) =>
    list
      ? y >= box.top + box.height / 2
      : y >= box.top + box.height || (y >= box.top && x >= box.left + box.width / 2),
  ).length
}

const EXTENSION = /\.[a-z0-9]{1,5}$/i

/** A file name's editable part and its extension, kept out of the rename field. */
export function splitName(name: string): {base: string; extension: string} {
  const extension = name.match(EXTENSION)?.[0] ?? ''
  const base = name.slice(0, name.length - extension.length)
  return base ? {base, extension} : {base: name, extension: ''}
}

/** The asset's new name for a typed base, its extension put back; null when empty or unchanged. */
export function renamedFile(name: string, typed: string): string | null {
  const {extension} = splitName(name)
  let base = typed.trim()
  if (extension && base.toLowerCase().endsWith(extension.toLowerCase()))
    base = base.slice(0, -extension.length).trim()
  const next = base && `${base}${extension}`
  return next && next !== name ? next : null
}

/** What a rename reads of a field's compiled type: it derives from the core type its `type` names. */
type FieldType = {
  name?: string
  jsonType?: string
  type?: FieldType
  options?: unknown
  readOnly?: unknown
  hidden?: unknown
}

/** What a rename reads of a member's schema type. */
export type RenameType = {
  fields?: {name: string; type: FieldType}[]
  preview?: {select?: Record<string, unknown>}
}

const derives = (type: FieldType | undefined, name: string): boolean =>
  !!type && (type.name === name || derives(type.type, name))

/**
 * What Rename edits on a member of `type`: `'asset'` (its asset's name), a field stored as a string
 * (`multiline`: a text, which keeps its lines), or null (off). `option` is the field the project names;
 * without it a media renames its asset, a module the plain string field its preview title names.
 */
export function renameTarget(
  type: RenameType | undefined,
  option: string | false | undefined,
  media: boolean,
): 'asset' | {field: string; multiline: boolean} | null {
  if (option === false) return null
  if (option === undefined && media) return 'asset'
  const title = type?.preview?.select?.title
  const name = option ?? (typeof title === 'string' && !/[.[>]/.test(title) ? title : undefined)
  const field = type?.fields?.find((candidate) => candidate.name === name)?.type
  if (field?.jsonType !== 'string') return null
  // A guess takes a plain string the editor may type in: any other field is the project's to name.
  const choices = (field.options as {list?: unknown} | undefined)?.list
  const plain = derives(field, 'string') && !choices && !field.readOnly && !field.hidden
  if (option === undefined && !plain) return null
  return {field: name!, multiline: derives(field, 'text')}
}

/**
 * Listener batches for `ids`: a batch still holding a wanted id stays the same array, new ids fill the
 * last batch (a new array) then open more, so each id that lands re-listens one batch at most.
 */
export function assetBatches(batches: string[][], ids: string[], size: number): string[][] {
  const wanted = new Set(ids)
  const next = batches.filter((batch) => batch.some((id) => wanted.has(id)))
  const covered = new Set(next.flat())
  const fresh = ids.filter((id) => !covered.has(id))
  const last = next.at(-1)
  if (last && fresh.length && last.length < size)
    next[next.length - 1] = [...last, ...fresh.splice(0, size - last.length)]
  for (let index = 0; index < fresh.length; index += size) next.push(fresh.slice(index, index + size))
  return next
}

/** Sanity's clipboard item out of a clipboard entry: its own JSON type, else the copy its HTML carries. */
export function clipboardPayload(json: string | null, html: string | null): unknown {
  try {
    if (json) return JSON.parse(json)
    const base64 = html?.match(/data-sanity-clipboard-base64=["']([^"']+)["']/)?.[1]
    if (!base64) return null
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
}

/** `3 folders`, `1 item`, or `''` for none. */
export const plural = (count: number, word: string) =>
  count ? `${count} ${word}${count === 1 ? '' : 's'}` : ''

/** `3 folders, 2 items`, or `empty` when the level holds nothing; `folder` is the field's word for one. */
export const summary = (folders: number, media: number, empty: string, folder = 'folder') =>
  [plural(folders, folder), plural(media, 'item')].filter(Boolean).join(', ') || empty

export const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/** The words of a field's labels: what it calls a folder, and what a level holds besides folders. */
export type Words = {folder: string; content: 'media' | 'items'}

export const wordsOf = (folder = 'folder', modules = false): Words => ({
  folder,
  content: modules ? 'items' : 'media',
})

/**
 * How an empty level says to fill it: files (the Upload button on `touch`, which carries none), Add when
 * the field holds modules, and `newFolder`, that button's label, null where no folder may be made.
 */
export function emptyHint(
  kinds: {media: boolean; modules: boolean},
  touch: boolean,
  newFolder: string | null,
): string {
  const buttons = [kinds.modules && 'Add', newFolder].filter(Boolean).join(' or ')
  if (!kinds.media) return buttons && `Use ${buttons}.`
  return `${touch ? 'Use Upload' : 'Drop files here'}${buttons && `, or use ${buttons}`}.`
}

/** `tiles`: a grid; `list`: one row per item; `strip`: one horizontal line of tiles. */
export type View = 'tiles' | 'list' | 'strip'

/** The view a field shows: the stored one while the field still allows it, else the first allowed. */
export const viewOf = (stored: string | null, views: View[] = []): View =>
  views.find((view) => view === stored) ?? views[0] ?? 'tiles'

/** The localStorage key of a field's view: its path, without the keys of the array items on the way. */
export const viewKey = (path: unknown[]) =>
  `finder:view:${path.filter((segment) => typeof segment === 'string').join('.')}`

/** What the Add menus read of Sanity's `options.insertMenu`. */
export type InsertMenu = {
  filter?: 'auto' | boolean
  groups?: {name: string; title?: string; of?: string[]}[]
}

/** Whether a list of `count` types gets a search field: Sanity's rule, `'auto'` being more than 5. */
export const insertSearch = (count: number, filter: InsertMenu['filter'] = 'auto') =>
  filter === 'auto' ? count > 5 : filter

/**
 * The types a search keeps, under the groups the field declares; a type no group names comes last,
 * untitled, and a section left empty is dropped.
 */
export function insertSections<T extends {name: string; title?: string}>(
  types: T[],
  groups: NonNullable<InsertMenu['groups']> = [],
  query = '',
): {title: string | null; types: T[]}[] {
  const asked = query.trim().toLowerCase()
  const kept = types.filter((type) =>
    type.title ? type.title.toLowerCase().includes(asked) : type.name.includes(asked),
  )
  const grouped = new Set(groups.flatMap((group) => group.of ?? []))
  return [
    ...groups.map((group) => ({
      title: group.title ?? capitalize(group.name),
      types: kept.filter((type) => group.of?.includes(type.name)),
    })),
    {title: null, types: kept.filter((type) => !grouped.has(type.name))},
  ].filter((section) => section.types.length)
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit += 1
  }
  return `${unit ? value.toFixed(1) : value} ${units[unit]}`
}
