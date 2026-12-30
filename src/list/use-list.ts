import {useEffect, useRef, useState} from 'react'

import {getPublishedId, useClient, usePerspective} from 'sanity'
import {useToast} from '@sanity/ui/toast'
import type {SanityClient} from 'sanity'

import {API_VERSION, FOLDER_FIELD, folderReference, LIST_FOLDER_TYPE} from './fields.ts'
import {RANK_FIELD} from './rank.ts'
import {applyBatch} from './tree.ts'
import type {Batch, Entry, EntryChange, ListFolder} from './tree.ts'

/** A document of the list: `data` holds what the list's `fields` projection reads. */
export type ListDocument = Entry & {kind: 'document'; type: string; data: Record<string, unknown>}
export type ListEntry = ListDocument | ListFolder

export type ListQuery = {
  type: string
  filter?: string
  params?: Record<string, unknown>
  fields?: string
}

const REFETCH_MS = 150

const asError = (cause: unknown) => (cause instanceof Error ? cause : new Error(String(cause)))

const listQuery = ({filter, fields}: ListQuery) => `{
  "documents": *[_type == $finderType${filter ? ` && (${filter})` : ''}]{
    _id, "rank": ${RANK_FIELD}, "parent": ${FOLDER_FIELD}._ref, "data": {${fields ?? ''}}
  },
  "folders": *[_type == "${LIST_FOLDER_TYPE}" && documentType == $finderType]{
    _id, title, "slug": slug.current, "rank": ${RANK_FIELD}, "parent": parent._ref
  }
}`

type Row = {_id: string; rank: string | null; parent: string | null}
type Result = {
  documents: (Row & {data: Record<string, unknown>})[]
  folders: (Row & {title: string | null; slug: string | null})[]
}

const toEntries = (type: string, {documents, folders}: Result): ListEntry[] => [
  ...documents.map(({_id, rank, parent, data}) => ({
    id: getPublishedId(_id),
    kind: 'document' as const,
    type,
    rank,
    parent,
    data,
  })),
  ...folders.map(({_id, rank, parent, title, slug}) => ({
    id: _id,
    kind: 'folder' as const,
    rank,
    parent,
    title: title ?? '',
    slug: slug ?? undefined,
  })),
]

function patchOf(change: EntryChange, folder: boolean) {
  const set: Record<string, unknown> = {}
  const unset: string[] = []
  const put = (field: string, value: unknown) => {
    if (value === null || value === undefined) unset.push(field)
    else set[field] = value
  }
  if ('rank' in change) put(RANK_FIELD, change.rank)
  if ('parent' in change)
    put(folder ? 'parent' : FOLDER_FIELD, change.parent ? folderReference(change.parent) : null)
  if ('title' in change) put('title', change.title)
  if ('slug' in change) put('slug', change.slug ? {_type: 'slug', current: change.slug} : null)
  return {set, unset}
}

/** Sends `batch`: a document's draft, published and release versions get the same place, so none undoes it. */
async function commit(client: SanityClient, type: string, batch: Batch) {
  const stored = await client.fetch<string[]>(
    '*[_type == $type]._id',
    {type},
    {perspective: 'raw', tag: 'finder.versions'},
  )
  const variants = new Map<string, string[]>()
  for (const id of stored) {
    const published = getPublishedId(id)
    variants.set(published, [...(variants.get(published) ?? []), id])
  }
  const send = (releases: boolean) => {
    const transaction = client.transaction()
    for (const folder of batch.create ?? []) {
      const {set} = patchOf(folder, true)
      transaction.createIfNotExists({_id: folder.id, _type: LIST_FOLDER_TYPE, documentType: type, ...set})
    }
    for (const [id, change] of batch.change ?? []) {
      const documents = variants.get(id)
      for (const target of documents ?? [id])
        if (releases || !target.startsWith('versions.'))
          transaction.patch(target, patchOf(change, !documents))
    }
    for (const id of batch.remove ?? []) transaction.delete(id)
    return transaction.commit({visibility: 'sync', tag: 'finder.write'})
  }
  const versioned = [...(batch.change?.keys() ?? [])].some((id) =>
    variants.get(id)?.some((variant) => variant.startsWith('versions.')),
  )
  if (!versioned) return send(false)
  // The versions of a scheduled release are locked, and one refused patch refuses the whole transaction.
  return send(true).catch(() => send(false))
}

/** The entries of a list, live, and `write`: shown at once, sent in order, taken back when refused. */
export function useList(query: ListQuery) {
  const {perspectiveStack} = usePerspective()
  const client = useClient({apiVersion: API_VERSION})
  const toast = useToast()
  const [result, setResult] = useState<ListEntry[] | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [waiting, setWaiting] = useState<Batch[]>([])
  const queue = useRef<Batch[]>([])
  const sending = useRef(false)
  const asked = useRef(0)
  const sent = useRef<Batch[]>([])

  const groq = listQuery(query)
  const params = JSON.stringify({...query.params, finderType: query.type})
  const stack = JSON.stringify(perspectiveStack)

  /** Reads the list again; an answer older than the last one asked for is dropped. */
  const load = async () => {
    const turn = (asked.current += 1)
    const written = [...sent.current]
    try {
      const next = await client
        .withConfig({perspective: perspectiveStack})
        .fetch<Result>(groq, JSON.parse(params) as Record<string, unknown>, {tag: 'finder.list'})
      if (turn !== asked.current) return
      setResult(toEntries(query.type, next))
      setError(null)
      // This answer holds what was written before it was asked for: those batches leave the screen with it.
      sent.current = sent.current.filter((batch) => !written.includes(batch))
      setWaiting((batches) => batches.filter((batch) => !written.includes(batch)))
    } catch (cause) {
      if (turn === asked.current) setError(asError(cause))
    }
  }
  const latest = useRef(load)
  useEffect(() => {
    latest.current = load
  })

  useEffect(() => {
    let timer = 0
    void latest.current()
    const subscription = client
      .listen(
        '*[_type in $types]',
        {types: [query.type, LIST_FOLDER_TYPE]},
        {
          events: ['welcome', 'mutation'],
          includeResult: false,
          includeAllVersions: true,
          visibility: 'query',
          tag: 'finder.listen',
        },
      )
      .subscribe({
        next: () => {
          window.clearTimeout(timer)
          timer = window.setTimeout(() => void latest.current(), REFETCH_MS)
        },
        error: (cause: unknown) => setError(asError(cause)),
      })
    return () => {
      window.clearTimeout(timer)
      subscription.unsubscribe()
    }
  }, [client, groq, params, stack, query.type])

  const entries = result && waiting.reduce<ListEntry[]>((all, batch) => applyBatch(all, batch), result)

  const drain = async () => {
    if (sending.current) return
    sending.current = true
    for (let batch = queue.current.shift(); batch; batch = queue.current.shift()) {
      try {
        await commit(client, query.type, batch)
      } catch (cause) {
        toast.push({
          status: 'error',
          title: 'The new order was not saved',
          description: cause instanceof Error ? cause.message : undefined,
        })
      }
      sent.current.push(batch)
    }
    sending.current = false
    await latest.current()
  }

  function write(batch: Batch) {
    setWaiting((batches) => [...batches, batch])
    queue.current.push(batch)
    void drain()
  }

  return {entries, error, write}
}
