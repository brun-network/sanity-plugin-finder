import {byRank, rankPatches} from './rank.ts'
import type {Ranked} from './rank.ts'

/** A document or a folder of the list, by published id; `parent` is the folder that holds it. */
export type Entry = Ranked & {kind: 'document' | 'folder'; parent?: string | null}

/** How folders and documents share a level. */
export type ListArrangement = 'foldersFirst' | 'mixed'

export type MoveCheck = {ok: true} | {ok: false; reason: string}

const folderMap = (entries: Entry[]) =>
  new Map(entries.filter((entry) => entry.kind === 'folder').map((entry) => [entry.id, entry]))

/** The folders from the root down to `id`, itself included; a deleted parent or a loop ends the way up. */
export function pathTo(entries: Entry[], id: string | null | undefined): string[] {
  const folders = folderMap(entries)
  const path: string[] = []
  for (let at = id ? folders.get(id) : undefined; at; at = at.parent ? folders.get(at.parent) : undefined) {
    if (path.includes(at.id)) return []
    path.unshift(at.id)
  }
  return path
}

/** The entries of the folder `at` (null: the root), in order. One whose folder is gone shows at the root. */
export function levelOf<T extends Entry>(entries: T[], at: string | null, arrangement: ListArrangement): T[] {
  const folders = folderMap(entries)
  const reachable = new Set([...folders.keys()].filter((id) => pathTo(entries, id).length > 0))
  const parentOf = (entry: T) => {
    if (entry.kind === 'folder' && !reachable.has(entry.id)) return null
    return entry.parent && reachable.has(entry.parent) ? entry.parent : null
  }
  const level = entries.filter((entry) => parentOf(entry) === at).sort(byRank)
  return arrangement === 'mixed' ? level : foldersFirst(level)
}

const foldersFirst = <T extends Entry>(level: T[]): T[] => [
  ...level.filter((entry) => entry.kind === 'folder'),
  ...level.filter((entry) => entry.kind === 'document'),
]

/** Folder levels at and under `id`: 1 for a folder that holds no folder. */
export function heightOf(entries: Entry[], id: string, seen: string[] = []): number {
  if (seen.includes(id)) return 0
  const inside = entries.filter((entry) => entry.kind === 'folder' && entry.parent === id)
  return 1 + Math.max(0, ...inside.map((entry) => heightOf(entries, entry.id, [...seen, id])))
}

/** Whether `ids` may move into the folder `to` (null: the root). */
export function canMove(
  entries: Entry[],
  ids: string[],
  to: string | null,
  maxDepth: number,
  word = 'folder',
): MoveCheck {
  const path = pathTo(entries, to)
  if (ids.some((id) => path.includes(id))) return {ok: false, reason: `A ${word} cannot go inside itself`}
  const folders = folderMap(entries)
  const deepest = Math.max(0, ...ids.filter((id) => folders.has(id)).map((id) => heightOf(entries, id)))
  if (deepest && path.length + deepest > maxDepth)
    return {ok: false, reason: `This ${word} takes no other ${word}`}
  return {ok: true}
}

/** The index `id` may take in `order` for a `target`: with folders first, each kind keeps to its part. */
export function clampTo(order: Entry[], id: string, target: number, arrangement: ListArrangement): number {
  const moved = order.find((entry) => entry.id === id)
  if (arrangement === 'mixed' || !moved) return target
  const folders = order.filter((entry) => entry.kind === 'folder' && entry.id !== id).length
  return moved.kind === 'folder' ? Math.min(target, folders) : Math.max(target, folders)
}

/** What a write changes of an entry; an absent key stays as it is. */
export type EntryChange = {rank?: string | null; parent?: string | null; title?: string; slug?: string}

/** One write of the list, applied at once on screen and sent as one transaction. */
export type Batch = {
  create?: ListFolder[]
  change?: Map<string, EntryChange>
  remove?: string[]
}

/** A folder of the list, as its document stores it. */
export type ListFolder = Entry & {kind: 'folder'; title: string; slug?: string}

/** The entries once `batch` is written. */
export function applyBatch<T extends Entry>(entries: T[], batch: Batch): (T | ListFolder)[] {
  const removed = new Set(batch.remove)
  const known = new Set(entries.map((entry) => entry.id))
  return [...entries, ...(batch.create ?? []).filter((folder) => !known.has(folder.id))]
    .filter((entry) => !removed.has(entry.id))
    .map((entry) => {
      const change = batch.change?.get(entry.id)
      return change ? {...entry, ...change} : entry
    })
}

/** The batch that takes `batch` back, from the entries as they were before it. */
export function invertBatch(entries: Entry[], batch: Batch): Batch {
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  const change = new Map<string, EntryChange>()
  for (const [id, next] of batch.change ?? []) {
    const entry = byId.get(id)
    if (!entry) continue
    const before = entry as unknown as Record<string, string | null | undefined>
    change.set(
      id,
      Object.fromEntries(Object.keys(next).map((key) => [key, before[key] ?? null])) as EntryChange,
    )
  }
  return {
    create: (batch.remove ?? []).flatMap((id) => (byId.get(id) as ListFolder | undefined) ?? []),
    change,
    remove: (batch.create ?? []).map((folder) => folder.id),
  }
}

/** The ranks to write for a level: with folders first, each kind is ordered on its own. */
const levelRanks = (order: Entry[], arrangement: ListArrangement) =>
  arrangement === 'mixed'
    ? rankPatches(order)
    : new Map([
        ...rankPatches(order.filter((entry) => entry.kind === 'folder')),
        ...rankPatches(order.filter((entry) => entry.kind === 'document')),
      ])

/** The batch that shows a level in this order. */
export const orderBatch = (order: Entry[], arrangement: ListArrangement): Batch => ({
  change: new Map([...levelRanks(order, arrangement)].map(([id, rank]) => [id, {rank}])),
})

/** Moves `ids` to the end of the folder `to`, in the order given. */
export function moveBatch(
  entries: Entry[],
  ids: string[],
  to: string | null,
  arrangement: ListArrangement,
): Batch {
  const moved = ids.flatMap((id) => entries.find((entry) => entry.id === id) ?? [])
  const level = levelOf(entries, to, arrangement).filter((entry) => !ids.includes(entry.id))
  const change = new Map<string, EntryChange>()
  for (const [id, rank] of levelRanks([...level, ...moved], arrangement)) change.set(id, {rank})
  for (const {id, parent} of moved)
    if ((parent ?? null) !== to) change.set(id, {...change.get(id), parent: to})
  return {change}
}

/** Adds `folder` to its level: after the other folders, or at the end of a mixed level; `ids` go into it. */
export function folderBatch(
  entries: Entry[],
  folder: ListFolder,
  ids: string[],
  arrangement: ListArrangement,
): Batch {
  const level = levelOf(entries, folder.parent ?? null, arrangement)
  const order = [...level.filter((entry) => !ids.includes(entry.id)), {...folder, rank: null}]
  const ranks = levelRanks(order, arrangement)
  const change = new Map<string, EntryChange>()
  for (const [id, rank] of ranks) if (id !== folder.id) change.set(id, {rank})
  for (const id of ids) change.set(id, {parent: folder.id})
  return {create: [{...folder, rank: ranks.get(folder.id)}], change}
}

/** Deletes the folder `id`: what it holds takes its place, one level up. Documents are never deleted. */
export function ungroupBatch(entries: Entry[], id: string, arrangement: ListArrangement): Batch {
  const parent = pathTo(entries, id).at(-2) ?? null
  const inside = levelOf(entries, id, arrangement)
  const order = levelOf(entries, parent, arrangement).flatMap((entry) => (entry.id === id ? inside : [entry]))
  const ranks = levelRanks(order, arrangement)
  const change = new Map<string, EntryChange>([...ranks].map(([key, rank]) => [key, {rank}]))
  for (const entry of inside) change.set(entry.id, {...change.get(entry.id), parent})
  return {change, remove: [id]}
}
