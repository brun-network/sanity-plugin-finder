import {capitalize, wordsOf} from './finder.ts'
import type {Words} from './finder.ts'

/** Folder keys from the field's root down to a level: `[]` is the root. */
export type Level = string[]

/** How folders and media share a level: two groups, or one free order. A display rule, never a data one. */
export type Arrangement = 'foldersFirst' | 'mediaFirst' | 'mixed'

/** A member of a level: a media member of the field, or a folder. */
export type Keyed = {_key: string; _type?: string; [field: string]: unknown}

export type Folder = Keyed & {title?: string; slug?: {_type?: string; current?: string}; items?: unknown[]}

export type Path = (string | number | {_key: string})[]

/** A patch operation relative to the field, mapped onto Sanity's `set`/`unset`/`setIfMissing`/`insert`. */
export type Op =
  | {type: 'set'; path: Path; value: unknown}
  | {type: 'unset'; path: Path}
  | {type: 'setIfMissing'; path: Path; value: unknown}
  | {type: 'insert'; position: 'before' | 'after'; path: Path; items: unknown[]}

export type Check = {ok: true} | {ok: false; reason: string}

export const FOLDER_TYPE = 'finderFolder'

/** Array item `_key` in the 12-character shape the Studio generates. */
export const randomKey = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12)

const isKeyed = (value: unknown): value is Keyed =>
  typeof (value as {_key?: unknown} | null)?._key === 'string'

export const keyed = (value: unknown): Keyed[] => (Array.isArray(value) ? value.filter(isKeyed) : [])

export const isFolder = (item: Keyed): item is Folder => item._type === FOLDER_TYPE

/** A member's kind: a module is a member the field does not name as media. */
export type Kind = 'folder' | 'media' | 'module'

/** `media`: the field's media type names; without it every member that is not a folder is media. */
export const kindOf = (item: Keyed, media?: string[]): Kind =>
  isFolder(item) ? 'folder' : !media || media.includes(item._type ?? '') ? 'media' : 'module'

/** Whether the member types of a field hold media, and modules. */
export function fieldKinds(types: string[], media?: string[]): {media: boolean; modules: boolean} {
  const kinds = types
    .filter((name) => name !== FOLDER_TYPE)
    .map((name) => kindOf({_key: '', _type: name}, media))
  return {media: kinds.includes('media'), modules: kinds.includes('module')}
}

export const levelId = (level: Level) => level.join('/')

/** Path of a level's array: `[]` for the field itself, then `{_key}, 'items'` per level. */
export const itemsPath = (level: Level): Path => level.flatMap((key) => [{_key: key}, 'items'])

/** The members of `level`, or null when one of its folders no longer exists. */
export function itemsAt(root: unknown, level: Level): Keyed[] | null {
  let items = keyed(root)
  for (const key of level) {
    const folder = items.find((item) => item._key === key && isFolder(item))
    if (!folder) return null
    items = keyed(folder.items)
  }
  return items
}

/** The deepest level of the path `level` that still exists: a folder on the way may be gone. */
export function existingLevel(root: unknown, level: Level): Level {
  let found = level
  while (found.length && !itemsAt(root, found)) found = found.slice(0, -1)
  return found
}

/** Folder levels a folder takes: 1 without subfolders. */
export const height = (folder: Folder): number =>
  1 + Math.max(0, ...keyed(folder.items).filter(isFolder).map(height))

/** Strict kebab-case from a title, accents dropped: `01_Final Délivery` gives `01-final-delivery`. */
export function toSlug(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96)
    .replace(/-+$/, '')
  return slug || 'untitled'
}

/** `base`, or `base-2`, `base-3`... when `taken` already holds it. */
export function freeSlug(base: string, taken: Iterable<string | undefined>): string {
  const used = new Set(taken)
  if (!used.has(base)) return base
  let n = 2
  while (used.has(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}

const slugsOf = (items: Keyed[], exceptKey?: string) =>
  items.filter((item) => isFolder(item) && item._key !== exceptKey).map((item: Folder) => item.slug?.current)

/** The level as shown: stored order when mixed, else a stable sort by kind. */
export function displayOrder<T extends Keyed>(items: T[], arrangement: Arrangement): T[] {
  if (arrangement === 'mixed') return items
  const folders = items.filter(isFolder)
  const media = items.filter((item) => !isFolder(item))
  return arrangement === 'foldersFirst' ? [...folders, ...media] : [...media, ...folders]
}

/** `target` kept inside the run of `key`'s kind in the shown `order`: a tile never leaves its group. */
export function clampIndex(order: Keyed[], key: string, target: number, arrangement: Arrangement): number {
  const item = order.find((other) => other._key === key)
  const same = order.flatMap((other, index) =>
    arrangement === 'mixed' || !item || isFolder(other) === isFolder(item) ? [index] : [],
  )
  return Math.max(same[0] ?? 0, Math.min(target, same.at(-1) ?? 0))
}

/**
 * Where a new folder or media goes in the stored `items`: the end of its group, the end when mixed. With
 * `before`, the place of that tile, while it is there and of the same kind (any kind when mixed).
 */
export function insertIndex(
  items: Keyed[],
  folder: boolean,
  arrangement: Arrangement,
  before?: string,
): number {
  const anchor = items.findIndex((item) => item._key === before)
  if (anchor >= 0 && (arrangement === 'mixed' || isFolder(items[anchor]!) === folder)) return anchor
  if (arrangement === 'mixed') return items.length
  const last = items.findLastIndex((item) => isFolder(item) === folder)
  if (last >= 0) return last + 1
  return (arrangement === 'foldersFirst') === folder ? 0 : items.length
}

/** Ops that put `added` at `index` of the array at `path`, anchored on sibling keys. */
function insertOps(path: Path, siblings: Keyed[], index: number, added: unknown[]): Op[] {
  const anchor = siblings[index]
  const last = siblings.at(-1)
  if (anchor)
    return [{type: 'insert', position: 'before', path: [...path, {_key: anchor._key}], items: added}]
  if (last) return [{type: 'insert', position: 'after', path: [...path, {_key: last._key}], items: added}]
  return [
    {type: 'setIfMissing', path, value: []},
    {type: 'insert', position: 'after', path: [...path, -1], items: added},
  ]
}

/**
 * Ops that put `added` in `level`: right after the last of the tiles `after`, each kind after the last of
 * its own when grouped (else at the nearest edge of its group); without them before the tile `before`,
 * else at the end of its group.
 */
export function addMembers(
  root: unknown,
  level: Level,
  added: Keyed[],
  arrangement: Arrangement,
  after: string[] = [],
  before?: string,
): Op[] {
  const stored = itemsAt(root, level)
  if (!stored) return []
  let siblings: Keyed[] = stored
  const groups =
    arrangement === 'mixed' ? [added] : [added.filter(isFolder), added.filter((item) => !isFolder(item))]
  const ops: Op[] = []
  for (const group of groups) {
    const first = group[0]
    if (!first) continue
    const folder = isFolder(first)
    const ownKind = (item: Keyed) => arrangement === 'mixed' || isFolder(item) === folder
    const asked = (item: Keyed) => after.includes(item._key)
    const anchor = siblings.findLastIndex((item) => asked(item) && ownKind(item))
    const start = siblings.findIndex(ownKind)
    const index =
      anchor >= 0
        ? anchor + 1
        : siblings.some(asked) && (arrangement === 'foldersFirst') !== folder && start >= 0
          ? start
          : insertIndex(siblings, folder, arrangement, before)
    ops.push(...insertOps(itemsPath(level), siblings, index, group))
    siblings = siblings.toSpliced(index, 0, ...group)
  }
  return ops
}

/**
 * The tile dropped media go before, `next` being the shown tiles from the drop on: the first one, past the
 * folders of a grouped level (the media stay in their group). None: the end of the group.
 */
export const dropAnchor = (next: Keyed[], arrangement: Arrangement): string | undefined =>
  next.find((item) => arrangement === 'mixed' || !isFolder(item))?._key

/** A new folder at the end of the folder group of `level`; null for a blank title or a level at `maxDepth`. */
export function addFolder(
  root: unknown,
  level: Level,
  title: string,
  maxDepth: number,
  arrangement: Arrangement,
): {ops: Op[]; key: string} | null {
  const siblings = itemsAt(root, level)
  const name = title.trim()
  if (!siblings || !name || level.length >= maxDepth) return null
  const key = randomKey()
  const slug = {_type: 'slug', current: freeSlug(toSlug(name), slugsOf(siblings))}
  const folder = {_type: FOLDER_TYPE, _key: key, title: name, slug, items: []}
  return {
    key,
    ops: insertOps(itemsPath(level), siblings, insertIndex(siblings, true, arrangement), [folder]),
  }
}

/** Sets the title of folder `key` of `level` and the slug it gives, unique among its siblings. */
export function renameFolder(root: unknown, level: Level, key: string, title: string): Op[] {
  const siblings = itemsAt(root, level) ?? []
  const name = title.trim()
  const folder = siblings.find((item) => item._key === key && isFolder(item))
  if (!name || !folder || folder.title === name) return []
  const path = [...itemsPath(level), {_key: key}]
  const slug = {_type: 'slug', current: freeSlug(toSlug(name), slugsOf(siblings, key))}
  return [
    {type: 'set', path: [...path, 'title'], value: name},
    {type: 'set', path: [...path, 'slug'], value: slug},
  ]
}

/** Sets `fields` on member `key` of `level`, an undefined one unset; nothing once it is gone or unchanged. */
export function setFields(root: unknown, level: Level, key: string, fields: Record<string, unknown>): Op[] {
  const member = itemsAt(root, level)?.find((item) => item._key === key)
  if (!member) return []
  return Object.entries(fields).flatMap(([field, value]): Op[] => {
    const path = [...itemsPath(level), {_key: key}, field]
    if (same(member[field], value)) return []
    return [value === undefined ? {type: 'unset', path} : {type: 'set', path, value}]
  })
}

/** Removes members of `level` by key. */
export const removeOps = (level: Level, keys: string[]): Op[] =>
  keys.map((key) => ({type: 'unset', path: [...itemsPath(level), {_key: key}]}))

const depthReason = (depth: number, maxDepth: number, {folder, content}: Words) =>
  depth >= maxDepth
    ? `This ${folder} holds ${content} only`
    : `${capitalize(folder)}s nest ${maxDepth} ${maxDepth === 1 ? 'level' : 'levels'} deep at most`

/** Whether members `keys` of `from` may move into `to`: a folder never into itself, never past `maxDepth`. */
export function canMove(
  root: unknown,
  from: Level,
  keys: string[],
  to: Level,
  maxDepth: number,
  words: Words = wordsOf(),
): Check {
  const {folder} = words
  const gone: Check = {ok: false, reason: `This ${folder} no longer exists`}
  const source = itemsAt(root, from)
  if (!source || !itemsAt(root, to)) return gone
  for (const key of keys) {
    const item = source.find((other) => other._key === key)
    if (!item) return gone
    if (!isFolder(item)) continue
    if ([...from, key].every((part, index) => to[index] === part))
      return {ok: false, reason: `A ${folder} can't go inside itself`}
    if (to.length + height(item) > maxDepth)
      return {ok: false, reason: depthReason(to.length, maxDepth, words)}
  }
  return {ok: true}
}

/** A copy of `item` with a fresh key on it and on every member down its folder levels. */
export function rekey<T extends Keyed>(item: T): T {
  // The keys inside a member stay: they are local to its arrays, and a text's marks point at them.
  const inside = isFolder(item) && item.items ? {items: keyed(item.items).map(rekey)} : null
  return {...item, _key: randomKey(), ...inside}
}

/** `items` with every folder slug free among `taken` and among themselves. */
function withFreeSlugs(items: Keyed[], taken: (string | undefined)[]): Keyed[] {
  const used = [...taken]
  return items.map((item) => {
    if (!isFolder(item)) return item
    const current = freeSlug(item.slug?.current ?? toSlug(item.title ?? ''), used)
    used.push(current)
    return {...item, slug: {_type: 'slug', current}}
  })
}

/** Copies of members `keys` of `level` right after the last of them, in the shown order, and their keys. */
export function duplicateOps(
  root: unknown,
  level: Level,
  keys: string[],
  arrangement: Arrangement,
): {ops: Op[]; keys: string[]} {
  const siblings = itemsAt(root, level) ?? []
  const picked = displayOrder(siblings, arrangement).filter((item) => keys.includes(item._key))
  const copies = withFreeSlugs(picked.map(rekey), slugsOf(siblings))
  return {ops: addMembers(root, level, copies, arrangement, keys), keys: copies.map((copy) => copy._key)}
}

/**
 * Whether Sanity's clipboard item `payload` may be pasted into a level `depth` folders deep: a list to
 * append whose every type, down its folders, is one of `types`, and whose folders fit under `maxDepth`.
 */
export function canPaste(
  payload: unknown,
  types: string[],
  depth: number,
  maxDepth: number,
  words: Words = wordsOf(),
): Check {
  const {patchType, value} = (payload ?? {}) as {patchType?: unknown; value?: unknown}
  const nothing: Check = {ok: false, reason: 'Nothing to paste here'}
  // Sanity's paste replaces the target with any other payload: only a list to append is ever passed on.
  if (patchType !== 'append' || !Array.isArray(value) || !value.length) return nothing
  const check = (items: unknown[], at: number): Check => {
    for (const item of items) {
      const type = (item as Keyed | null)?._type
      if (typeof type !== 'string') return nothing
      if (type !== FOLDER_TYPE) {
        if (!types.includes(type)) return {ok: false, reason: `This field takes no ${type}`}
        continue
      }
      const folder = item as Folder
      if (at + height(folder) > maxDepth)
        return {
          ok: false,
          reason: maxDepth ? depthReason(at, maxDepth, words) : `This field takes no ${words.folder}`,
        }
      const inside = check(Array.isArray(folder.items) ? folder.items : [], at + 1)
      if (!inside.ok) return inside
    }
    return {ok: true}
  }
  return check(value, depth)
}

/**
 * The keys a paste of `count` items appended to `items`: the last `count` of the keys that were not
 * `known` before it and that `skip` does not name (the Finder's own uploads). None until it lands.
 */
export const pastedKeys = (
  items: Keyed[],
  known: string[],
  count: number,
  skip: (key: string) => boolean = () => false,
): string[] =>
  count > 0
    ? items
        .map((item) => item._key)
        .filter((key) => !known.includes(key) && !skip(key))
        .slice(-count)
    : []

/**
 * The members `keys` a paste appended to `level`, put right after the tiles `after` with folder slugs
 * free among their siblings; `[]` when it is already so.
 */
export function placePasted(
  root: unknown,
  level: Level,
  keys: string[],
  arrangement: Arrangement,
  after: string[] = [],
): Op[] {
  const siblings = itemsAt(root, level) ?? []
  const pasted = siblings.filter((item) => keys.includes(item._key))
  if (!pasted.length) return []
  const removed = removeOps(
    level,
    pasted.map((item) => item._key),
  )
  const slugs = slugsOf(siblings.filter((item) => !keys.includes(item._key)))
  const placed = addMembers(apply(root, removed), level, withFreeSlugs(pasted, slugs), arrangement, after)
  const ops = [...removed, ...placed]
  return same(apply(root, ops), root) ? [] : ops
}

/**
 * Moves members `keys` of `from` to the end of their group in `to`; `[]` when refused or already there.
 * A key or a folder slug that clashes at the destination is renamed.
 */
export function moveItems(
  root: unknown,
  from: Level,
  keys: string[],
  to: Level,
  maxDepth: number,
  arrangement: Arrangement,
): Op[] {
  if (levelId(from) === levelId(to) || !canMove(root, from, keys, to, maxDepth).ok) return []
  let siblings = itemsAt(root, to) ?? []
  const takenKeys = new Set(siblings.map((item) => item._key))
  const takenSlugs = slugsOf(siblings)
  const moved = (itemsAt(root, from) ?? [])
    .filter((item) => keys.includes(item._key))
    .map((item): Keyed => {
      const _key = takenKeys.has(item._key) ? randomKey() : item._key
      takenKeys.add(_key)
      if (!isFolder(item)) return {...item, _key}
      const current = freeSlug(item.slug?.current ?? toSlug(item.title ?? ''), takenSlugs)
      takenSlugs.push(current)
      return {...item, _key, slug: {_type: 'slug', current}}
    })
  const folders = moved.filter(isFolder)
  const media = moved.filter((item) => !isFolder(item))
  const groups =
    arrangement === 'mixed' ? [moved] : arrangement === 'mediaFirst' ? [media, folders] : [folders, media]
  const ops = removeOps(from, keys)
  for (const group of groups) {
    const first = group[0]
    if (!first) continue
    const index = insertIndex(siblings, isFolder(first), arrangement)
    ops.push(...insertOps(itemsPath(to), siblings, index, group))
    siblings = siblings.toSpliced(index, 0, ...group)
  }
  return moved.length ? ops : []
}

/** Keyed moves that turn `items` into the `next` order of the same keys, moving as few items as possible. */
export function orderOps(items: Keyed[], next: string[], path: Path): Op[] {
  const byKey = new Map(items.map((item, index) => [item._key, {item, index}]))
  if (next.length !== items.length || new Set(next).size !== next.length) return []
  if (!next.every((key) => byKey.has(key))) return []
  // The longest run of keys already in the asked order stays put; every other key moves once.
  const from = next.map((key) => byKey.get(key)!.index)
  const run = from.map(() => 1)
  const before = from.map(() => -1)
  let best = 0
  from.forEach((position, index) => {
    for (let earlier = 0; earlier < index; earlier++)
      if (from[earlier]! < position && run[earlier]! + 1 > run[index]!) {
        run[index] = run[earlier]! + 1
        before[index] = earlier
      }
    if (run[index]! > run[best]!) best = index
  })
  const kept = new Set<string>()
  for (let index = best; index >= 0 && next[index]; index = before[index]!) kept.add(next[index]!)
  const firstKept = next.find((key) => kept.has(key))!
  return next.flatMap((key, index): Op[] =>
    kept.has(key)
      ? []
      : [
          {type: 'unset', path: [...path, {_key: key}]},
          {
            type: 'insert',
            position: index ? 'after' : 'before',
            path: [...path, {_key: index ? next[index - 1]! : firstKept}],
            items: [byKey.get(key)!.item],
          },
        ],
  )
}

/**
 * The patch that puts the members of `level` in the shown `next` order, read on the `root` it is sent on:
 * a key that came or went since stays put. Grouped arrangements order each kind on its own.
 */
export function reorderOps(root: unknown, level: Level, next: string[], arrangement: Arrangement): Op[] {
  const asked = new Set(next)
  const items = (itemsAt(root, level) ?? []).filter((item) => asked.has(item._key))
  const lists =
    arrangement === 'mixed' ? [items] : [items.filter(isFolder), items.filter((item) => !isFolder(item))]
  return lists.flatMap((list) => {
    const keys = new Set(list.map((item) => item._key))
    return orderOps(
      list,
      next.filter((key) => keys.has(key)),
      itemsPath(level),
    )
  })
}

const child = (container: unknown, segment: Path[number]): unknown => {
  if (typeof segment === 'string') return (container as Record<string, unknown> | null)?.[segment]
  if (!Array.isArray(container)) return undefined
  return typeof segment === 'number'
    ? container.at(segment)
    : container.find((item) => isKeyed(item) && item._key === segment._key)
}

/** The field's value after `ops`, applied as Sanity does: an op whose path is missing changes nothing. */
export function apply(root: unknown, ops: Op[]): unknown {
  const box: {root?: unknown} = {root: structuredClone(root)}
  for (const op of ops) {
    const path: Path = ['root', ...op.path]
    const parent = path.slice(0, -1).reduce<unknown>(child, box)
    const last = path.at(-1)
    if (typeof last === 'string') {
      if (typeof parent !== 'object' || parent === null) continue
      const fields = parent as Record<string, unknown>
      if (op.type === 'unset') delete fields[last]
      else if (op.type === 'set' || (op.type === 'setIfMissing' && fields[last] === undefined))
        fields[last] = op.value
      continue
    }
    if (!Array.isArray(parent) || last === undefined) continue
    const index =
      typeof last === 'number'
        ? last < 0
          ? parent.length + last
          : last
        : parent.findIndex((item) => isKeyed(item) && item._key === last._key)
    if (op.type === 'insert') {
      if (index < 0 && typeof last !== 'number') continue
      parent.splice(op.position === 'after' ? index + 1 : Math.max(0, index), 0, ...op.items)
    } else if (op.type === 'unset' && index >= 0) parent.splice(index, 1)
  }
  return box.root
}

/** Whether two JSON values hold the same content, whatever the order of their keys. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b))
    return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
  )
}

/** The first `asset._ref` found in a member, whatever its shape. */
export function assetRef(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const ref = (value as {asset?: {_ref?: unknown}}).asset?._ref
  if (typeof ref === 'string') return ref
  for (const nested of Object.values(value)) {
    const found = assetRef(nested)
    if (found) return found
  }
  return undefined
}

/** Asset ids referenced by the media of `items` and of everything under their folders. */
export function assetRefs(items: Keyed[], media?: string[]): string[] {
  const walk = (list: Keyed[]): (string | undefined)[] =>
    list.flatMap((item) => {
      const kind = kindOf(item, media)
      return kind === 'folder'
        ? walk(keyed((item as Folder).items))
        : kind === 'media'
          ? [assetRef(item)]
          : []
    })
  return [...new Set(walk(items))].filter((ref) => ref !== undefined)
}
