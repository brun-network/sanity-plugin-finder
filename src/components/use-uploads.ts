import {useEffect, useRef, useState} from 'react'

import {useToast} from '@sanity/ui/toast'

import {createQueue} from '../lib/queue.ts'
import {levelId, randomKey} from '../lib/tree.ts'
import type {Keyed, Level} from '../lib/tree.ts'

/** Uploads one file and resolves with the member to insert (its `_type` set, no `_key`). */
export type FinderUpload = (
  file: File,
  onProgress: (percent: number) => void,
) => Promise<{_type: string; [field: string]: unknown}>

/** `before`: the tile the file was dropped before, by key; `after`: the file of the same drop it follows. */
export type Upload = {filename: string; level: string; before?: string; after?: string; progress?: number}

// How long a landed upload keeps its progress look while the preview store loads the fresh asset.
const FINALIZING_MS = 1200

// Shared by every Finder of the Studio: a large drop must not open a connection per file.
const enqueue = createQueue(4)

/** The files on their way, by the key their member takes; `land` stores one, or tells why it cannot. */
export function useUploads(
  upload: FinderUpload,
  land: (member: Keyed, to: Level, before?: string, after?: string) => string | null,
  readOnly: boolean,
) {
  const toast = useToast()
  const [uploads, setUploads] = useState<Record<string, Upload>>({})
  // The name of every file sent, by key: it outlives the upload, which leaves once its member landed.
  const filenames = useRef(new Map<string, string>())
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  /** `before`: the tile of `to` the files go before, in the order they came; none: the end. */
  function uploadFiles(files: File[], to: Level, before?: string) {
    if (readOnly) return
    // Uploads run a few at a time; their members land one after the other, in the order the files came.
    let landing = Promise.resolve()
    const failures: {name: string; reason: string | undefined}[] = []
    let earlier: string | undefined
    // The files of one drop stay together: each lands after the last one that did, whatever became of `before`.
    let landed: string | undefined
    for (const file of files) {
      const key = randomKey()
      const after = earlier
      earlier = key
      const update = (next: Partial<Upload> | null) =>
        setUploads((previous) => {
          const {[key]: current, ...rest} = previous
          if (!current) return previous
          return next ? {...previous, [key]: {...current, ...next}} : rest
        })
      let shownProgress: number | undefined
      filenames.current.set(key, file.name)
      setUploads((previous) => ({
        ...previous,
        [key]: {filename: file.name, level: levelId(to), before, after},
      }))
      const outcome = enqueue(() =>
        upload(file, (percent) => {
          const progress = Math.round(percent)
          if (progress === shownProgress) return
          shownProgress = progress
          update({progress})
        }),
      ).then(
        (member) => ({member}),
        (error: unknown) => ({error}),
      )
      landing = landing.then(async () => {
        const result = await outcome
        if (!mounted.current) return
        // The tile keeps the upload's key: it turns into the media without a remount.
        const refused =
          'error' in result ? result.error : land({...result.member, _key: key}, to, before, landed)
        if (refused === null) {
          landed = key
          return void setTimeout(() => update(null), FINALIZING_MS)
        }
        update(null)
        failures.push({
          name: file.name,
          reason:
            refused instanceof Error ? refused.message : typeof refused === 'string' ? refused : undefined,
        })
      })
    }
    void landing.then(() => {
      if (!failures.length || !mounted.current) return
      const [first] = failures
      toast.push({
        status: 'error',
        title: failures.length === 1 ? `Not added: ${first!.name}` : `Not added: ${failures.length} files`,
        description:
          failures.length === 1
            ? first!.reason
            : failures.map(({name, reason}) => (reason ? `${name} (${reason})` : name)).join(', '),
      })
    })
  }

  return {uploads, uploadFiles, filenames: filenames.current}
}
