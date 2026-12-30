import {useEffect, useRef, useState} from 'react'

import {useClient, useDocumentStore} from 'sanity'

import {assetBatches} from '../lib/finder.ts'

export const API_VERSION = '2025-02-19'

const QUERY = `*[_id in $ids]{
  _id, _type, size, url,
  "name": select(_type == "mux.videoAsset" => filename, originalFilename)
}`

// The listener refuses a query string over its URL limit: about 40 ids per query fit.
const LISTEN_BATCH = 40

export type Asset = {_id: string; _type: string; name?: string; size?: number; url?: string}

/** The asset field that names it: Mux keeps `filename`, Sanity images and files `originalFilename`. */
export const nameField = (asset: Asset) =>
  asset._type === 'mux.videoAsset' ? 'filename' : 'originalFilename'

/** Live asset documents for `ids`: their type, name, size and URL. */
export function useAssets(ids: string[]): Map<string, Asset> {
  const documentStore = useDocumentStore()
  const client = useClient({apiVersion: API_VERSION})
  const key = [...ids].sort().join(',')
  const [assets, setAssets] = useState(() => new Map<string, Asset>())
  // One listener per batch of ids; an id landing only re-listens the last batch, not every one.
  const live = useRef(new Map<string[], {unsubscribe: () => void}>())
  const read = useRef(new Set<string>())
  useEffect(() => {
    // A query can be answered by a replica that has not seen a fresh upload yet, and nothing asks it
    // again: an id it misses is read once by id, on the endpoint that reads its own writes.
    const readMissing = (batch: string[], rows: Asset[]) => {
      const found = new Set(rows.map((row) => row._id))
      const missing = batch.filter((id) => !found.has(id) && !read.current.has(id))
      if (!missing.length) return
      for (const id of missing) read.current.add(id)
      void client.getDocuments<Record<string, unknown>>(missing).then(
        (documents) =>
          setAssets((previous) => {
            const next = new Map(previous)
            for (const document of documents)
              if (document && !next.has(document._id))
                next.set(document._id, {
                  _id: document._id,
                  _type: document._type,
                  name: document[nameField(document)] as string | undefined,
                  size: document.size as number | undefined,
                  url: document.url as string | undefined,
                })
            return next
          }),
        () => undefined,
      )
    }
    const listen = (batch: string[]) =>
      documentStore
        .listenQuery(QUERY, {ids: batch}, {apiVersion: API_VERSION, tag: 'finder.assets'})
        .subscribe({
          next: (rows: Asset[]) => {
            setAssets((previous) => new Map([...previous, ...rows.map((row) => [row._id, row] as const)]))
            readMissing(batch, rows)
          },
          error: () => undefined,
        })
    const batches = live.current
    const next = assetBatches([...batches.keys()], key ? key.split(',') : [], LISTEN_BATCH)
    for (const [batch, subscription] of batches)
      if (!next.includes(batch)) {
        subscription.unsubscribe()
        batches.delete(batch)
      }
    for (const batch of next) if (!batches.has(batch)) batches.set(batch, listen(batch))
  }, [documentStore, client, key])
  useEffect(() => {
    const batches = live.current
    return () => {
      for (const subscription of batches.values()) subscription.unsubscribe()
      batches.clear()
    }
  }, [])
  return assets
}
