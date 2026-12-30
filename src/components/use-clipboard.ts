import {useEffect, useEffectEvent, useRef} from 'react'
import type {RefObject} from 'react'

import {useCopyPaste, useGetFormValue} from 'sanity'
import {useToast} from '@sanity/ui/toast'
import type {ArrayOfObjectsInputProps, FormDocumentValue, Path} from 'sanity'

import {clipboardPayload} from '../lib/finder.ts'
import {
  apply,
  canPaste,
  displayOrder,
  FOLDER_TYPE,
  itemsAt,
  itemsPath,
  levelId,
  pastedKeys,
  placePasted,
} from '../lib/tree.ts'
import type {Words} from '../lib/finder.ts'
import type {Path as FieldPath, Level, Op} from '../lib/tree.ts'

const CLIPBOARD_TYPE = 'web application/vnd.sanity-clipboard-item+json'
const SOURCE = {context: {source: 'keyboardShortcut'}} as const
// How long a paste may take to reach the value before its place is given up.
const PASTED_MS = 2000

/** A paste on its way: `known` are the keys of its level before it, `sent` once Sanity took it. */
type Pasting = {level: Level; known: string[]; count: number; after: string[]; sent: boolean}

// The copy on its way to the clipboard, whichever Finder made it: a paste pressed right after waits for it.
let copying: Promise<void> = Promise.resolve()

/** Sanity's clipboard item, or null when the clipboard holds none; rejects when the browser refuses. */
async function readClipboard(): Promise<unknown> {
  for (const entry of await navigator.clipboard.read()) {
    const text = async (type: string) =>
      entry.types.includes(type) ? (await entry.getType(type)).text() : null
    const payload = clipboardPayload(await text(CLIPBOARD_TYPE), await text('text/html'))
    if (payload) return payload
  }
  return null
}

/**
 * Copy and paste through Sanity's clipboard (`useCopyPaste`): Sanity writes and transfers the values, the
 * Finder says what is copied, refuses a list that does not fit and puts what was pasted in its place.
 */
export function useClipboard({
  input,
  readOnly,
  latest,
  words,
  flush,
  write,
  isUpload,
}: {
  input: ArrayOfObjectsInputProps
  readOnly: boolean
  /** The stored value as the last patch left it; `flush` writes a queued order into it first. */
  latest: RefObject<{value: ArrayOfObjectsInputProps['value']}>
  /** The field's words, for the reason of a refused paste. */
  words: Words
  flush: () => void
  write: (build: (root: unknown) => Op[]) => unknown
  /** Whether a key is a file the Finder uploaded: one that lands during a paste is not what was pasted. */
  isUpload: (key: string) => boolean
}) {
  const {schemaType, value} = input
  const {maxDepth = 2, arrangement = 'foldersFirst'} = schemaType.options?.finder ?? {}
  const {onCopy, onPaste} = useCopyPaste()
  const getFormValue = useGetFormValue()
  const toast = useToast()
  const pasting = useRef<Pasting[]>([])
  const pathOf = (level: Level): Path => [...input.path, ...itemsPath(level)]

  /** Copies members `keys` of `level`, in the shown order. */
  function copy(level: Level, keys: string[]) {
    flush()
    const items = displayOrder(itemsAt(latest.current.value, level) ?? [], arrangement).filter((item) =>
      keys.includes(item._key),
    )
    const path = pathOf(level)
    // Sanity copies one path: it reads it in a document whose level holds the selection alone.
    const document = apply(getFormValue([]), [{type: 'set', path: path as FieldPath, value: items}])
    copying = onCopy(path, document as FormDocumentValue, {...SOURCE, patchType: 'append'}).catch(() => {})
  }

  /** Pastes into `level`, right after the tiles `after`; a list that does not fit whole is refused. */
  async function paste(level: Level, after: string[]) {
    if (readOnly) return
    flush()
    let payload: unknown
    try {
      await copying
      payload = await readClipboard()
    } catch {
      toast.push({status: 'error', title: 'The browser did not let the clipboard be read'})
      return
    }
    // A copied field is no list of items: Sanity pastes it on the field, which it replaces, as on any array.
    if ((payload as {patchType?: unknown} | null)?.patchType === 'replace')
      return void onPaste(input.path, getFormValue([]) as FormDocumentValue, SOURCE)
    const types = schemaType.of.map((type) => type.name).filter((name) => name !== FOLDER_TYPE)
    const check = canPaste(payload, types, level.length, maxDepth, words)
    if (!check.ok) {
      toast.push({status: 'error', title: check.reason, duration: 3000})
      return
    }
    const known = (itemsAt(latest.current.value, level) ?? []).map((item) => item._key)
    const mine: Pasting = {
      level,
      known,
      count: (payload as {value: unknown[]}).value.length,
      after,
      sent: false,
    }
    pasting.current.push(mine)
    try {
      await onPaste(pathOf(level), getFormValue([]) as FormDocumentValue, SOURCE)
    } finally {
      mine.sent = true
      place()
      // Sanity does not say whether it wrote: a paste that wrote nothing must not claim a later insert.
      window.setTimeout(() => {
        pasting.current = pasting.current.filter((other) => other !== mine)
        place()
      }, PASTED_MS)
    }
  }

  // Sanity appends through the document's own patch channel: the pasted keys are the last ones the level
  // gained. Pastes are placed in the order they were asked, each one once Sanity took it.
  function place() {
    for (;;) {
      const paste = pasting.current[0]
      if (!paste?.sent) return
      const items = itemsAt(latest.current.value, paste.level) ?? []
      const keys = pastedKeys(items, paste.known, paste.count, isUpload)
      if (!keys.length) return
      pasting.current.shift()
      for (const later of pasting.current)
        if (levelId(later.level) === levelId(paste.level)) later.known.push(...keys)
      write((root) => placePasted(root, paste.level, keys, arrangement, paste.after))
    }
  }
  // Declared after the Finder's effect that refreshes `latest`: it reads the value that one stored.
  const onValue = useEffectEvent(place)
  useEffect(() => onValue(), [value])

  return {copy, paste}
}
