import {useEffect, useId, useMemo, useRef, useState} from 'react'
import type {ReactNode} from 'react'

import {insert, set, setIfMissing, unset, useClient} from 'sanity'
import {useToast} from '@sanity/ui/toast'
import type {ArrayOfObjectsInputProps, ArraySchemaType, FormPatch} from 'sanity'

import {inOrder, renamedFile, wordsOf} from '../lib/finder.ts'
import {
  addMembers,
  apply,
  assetRef,
  assetRefs,
  displayOrder,
  existingLevel,
  fieldKinds,
  FOLDER_TYPE,
  insertIndex,
  itemsAt,
  kindOf,
  levelId,
  reorderOps,
  same,
} from '../lib/tree.ts'
import {UndoToast} from './finder-dialogs.tsx'
import {FinderLevel} from './finder-level.tsx'
import {API_VERSION, nameField, useAssets} from './use-assets.ts'
import {useClipboard} from './use-clipboard.ts'
import {useReplacingToast} from './use-replacing-toast.ts'
import {useUploads} from './use-uploads.ts'
import type {Keyed, Level, Op} from '../lib/tree.ts'
import type {FinderUpload} from './use-uploads.ts'

export type {FinderUpload}

/** A media member of the field, as stored. */
export type FinderMember = {_key: string; _type: string; [field: string]: unknown}

/** A folder as stored: `M` is the field's media members. */
export type FinderFolder<M extends FinderMember = FinderMember> = {
  _type: typeof FOLDER_TYPE
  _key: string
  title: string
  slug: {_type: 'slug'; current: string}
  items: Array<M | FinderFolder<M>>
}

export type FinderPluginOptions = {
  /**
   * A hook called with the field's schema type: the project's upload pipeline. It refuses, before sending
   * anything, a file no media member of the field can hold. Default: images to Sanity.
   */
  useUpload?: (field: ArraySchemaType) => FinderUpload
  /** `accept` of the Upload file picker. */
  accept?: string
  /** What the preview dialog shows for a member that is not a Sanity image; nothing falls back to its preview. */
  renderPreview?: (member: FinderMember) => ReactNode
}

/** The files held over a drop target: its id, the level it uploads to and how many files. */
export type Over = {id: string; to: Level; files: number}

const ORDER_PATCH_MS = 300
const UPLOAD_TYPE = 'finder.upload'

function toPatches(ops: Op[]): FormPatch[] {
  return ops.map((op) => {
    if (op.type === 'set') return set(op.value, op.path)
    if (op.type === 'unset') return unset(op.path)
    if (op.type === 'setIfMissing') return setIfMissing(op.value, op.path)
    return insert(op.items, op.position, op.path)
  })
}

const useNoUpload = () => null

/** Whether a member is Sanity's image, or a type made from it. */
function isImage(type: {name: string; type?: unknown}): boolean {
  return type.name === 'image' || (!!type.type && isImage(type.type as typeof type))
}

/** A Finder field: the open level, the uploads and every write. `FinderLevel` draws one level at a time. */
export function Finder({options, ...props}: ArrayOfObjectsInputProps & {options: FinderPluginOptions}) {
  const {value, onChange, schemaType} = props
  const readOnly = Boolean(props.readOnly)
  const {arrangement = 'foldersFirst', folder} = schemaType.options?.finder ?? {}
  // Without a pipeline of the project only images can be uploaded: any other member is added, and opens its form.
  const media = useMemo(
    () =>
      schemaType.options?.finder?.media ??
      (options.useUpload ? undefined : schemaType.of.filter(isImage).map((type) => type.name)),
    [schemaType, options.useUpload],
  )
  const id = useId()
  const toast = useToast()
  const show = useReplacingToast()
  const client = useClient({apiVersion: API_VERSION})
  const customUpload = (options.useUpload ?? useNoUpload)(schemaType)
  const latest = useRef({value, onChange})
  useEffect(() => {
    latest.current.onChange = onChange
  })
  // Only a new value replaces the one predicted after a patch: a render in between still holds the old prop.
  useEffect(() => {
    latest.current.value = value
  }, [value])

  const [asked, setLevel] = useState<Level>([])
  const [over, setOver] = useState<Over | null>(null)
  // The order the arrow keys asked for, shown at once and written `ORDER_PATCH_MS` after the last press.
  const [ordered, setOrdered] = useState<{at: string; keys: string[]} | null>(null)
  const queued = useRef<{level: Level; keys: string[]; timer: number} | null>(null)
  // A media's new name by asset id, shown while its stored name is still `from` (the listener trails the patch).
  const [renamed, setRenamed] = useState(() => new Map<string, {from: string; to: string}>())
  const undoStep = useRef<{before: unknown; after: unknown} | null>(null)
  const focusWithin = useRef(false)

  // A folder of the open path can vanish (deleted elsewhere): the deepest level left stays open.
  const level = existingLevel(value, asked)
  const stored = itemsAt(value, level) ?? []
  const refs = assetRefs(stored, media)
  const assets = useAssets(refs)
  const imageType = schemaType.of.find((type) => isImage(type) && (!media || media.includes(type.name)))
  const kinds = fieldKinds(
    schemaType.of.map((type) => type.name),
    media,
  )
  const words = wordsOf(folder, kinds.modules)
  // A field without a media member refuses every file here: the project's pipeline never sees it.
  const upload: FinderUpload = !kinds.media
    ? () => Promise.reject(new Error('This field takes no files'))
    : (customUpload ??
      (async (file) => {
        if (!imageType || !file.type.startsWith('image/')) throw new Error('This field only takes images')
        const asset = await client.assets.upload('image', file, {filename: file.name})
        return {_type: imageType.name, asset: {_type: 'reference', _ref: asset._id}}
      }))

  function send(ops: Op[]) {
    latest.current.onChange(toPatches(ops))
    // The value prop trails its patches: a second patch in the same tick must see the first.
    latest.current.value = apply(latest.current.value, ops) as typeof value
  }

  function flushOrder() {
    const order = queued.current
    if (!order) return
    queued.current = null
    clearTimeout(order.timer)
    const ops = reorderOps(latest.current.value, order.level, order.keys, arrangement)
    if (ops.length) send(ops)
    else setOrdered(null)
  }
  // An order still queued at unmount is written: everything `flushOrder` reads is a ref.
  useEffect(() => flushOrder, [])

  function order(keys: string[]) {
    if (readOnly) return
    clearTimeout(queued.current?.timer)
    setOrdered({at: levelId(level), keys})
    // One patch once the presses stop: patching on each press stalls the frames the tiles glide on.
    queued.current = {level, keys, timer: window.setTimeout(flushOrder, ORDER_PATCH_MS)}
  }

  /** Writes what `build` makes of the stored value, a queued order first; null when nothing was written. */
  function write(build: (root: unknown) => Op[]) {
    if (readOnly) return null
    flushOrder()
    const before: unknown = latest.current.value
    const ops = build(before)
    if (!ops.length) return null
    send(ops)
    return {before, after: latest.current.value as unknown}
  }

  const {uploads, uploadFiles, filenames} = useUploads(
    upload,
    (member, to, before, after) => {
      // The pipeline refuses such a file before it uploads; a member the field cannot hold is never stored.
      const known = schemaType.of.some((type) => type.name === member._type)
      if (kindOf(member, media) !== 'media' || !known) return `This field takes no ${member._type}`
      // The file is paid for by now (a video on Mux): a folder deleted meanwhile hands it to the level above.
      const landed = write((root) =>
        addMembers(root, existingLevel(root, to), [member], arrangement, after ? [after] : [], before),
      )
      return landed ? null : 'This field is read only'
    },
    readOnly,
  )

  // Called after the effect that refreshes `latest`: its own effect patches the value that one stored.
  const clipboard = useClipboard({
    input: props,
    readOnly,
    latest,
    words,
    flush: flushOrder,
    write,
    isUpload: (key) => filenames.has(key),
  })

  /** Undoes the last `change`; false when there is none. */
  function undo() {
    const step = undoStep.current
    undoStep.current = null
    if (!step) return false
    flushOrder()
    // The field is no longer what the change left: restoring would erase the edit made since.
    if (!same(latest.current.value, step.after))
      show({status: 'warning', title: "Can't undo: the content changed since", closable: true})
    else if (
      write(() => [
        step.before === undefined ? {type: 'unset', path: []} : {type: 'set', path: [], value: step.before},
      ])
    )
      show({status: 'success', title: 'Undone', duration: 2500})
    return true
  }

  /** A write that one Undo (its toast, or Cmd+Z) takes back. */
  function change(build: (root: unknown) => Op[], title: string) {
    const written = write(build)
    if (!written) return false
    undoStep.current = written
    show({
      status: 'info',
      description: <UndoToast title={title} onUndo={undo} />,
      closable: true,
      duration: 8000,
    })
    return true
  }

  // An upload in flight shows as a tile of its level, where its member will land, until it is stored there.
  const landed = new Set(stored.map((item) => item._key))
  let withPending = stored
  for (const [key, entry] of Object.entries(uploads)) {
    if (entry.level !== levelId(level) || landed.has(key)) continue
    const previous = withPending.findIndex((item) => item._key === entry.after)
    const index = previous >= 0 ? previous + 1 : insertIndex(withPending, false, arrangement, entry.before)
    withPending = withPending.toSpliced(index, 0, {_key: key, _type: UPLOAD_TYPE})
  }
  const display = displayOrder(withPending, arrangement)
  const asOrdered = ordered?.at === levelId(level) ? inOrder(display, ordered.keys) : null
  // The value trails its patches: the asked order shows until the stored one reaches it, or cannot.
  if (ordered && (!asOrdered || display.map((item) => item._key).join() === ordered.keys.join()))
    setOrdered(null)

  function mediaName(item: Keyed) {
    const ref = assetRef(item)
    const asset = ref ? assets.get(ref) : undefined
    const waiting = ref ? renamed.get(ref) : undefined
    if (waiting && (asset?.name ?? '') === waiting.from) return waiting.to
    // A fresh upload keeps its file's name until its asset document is read.
    const known = asset?.name ?? filenames.get(item._key)
    return known ?? schemaType.of.find((type) => type.name === item._type)?.title ?? 'Media'
  }

  async function renameMedia(item: Keyed, typed: string) {
    const ref = assetRef(item)
    const asset = ref ? assets.get(ref) : undefined
    const from = asset?.name ?? ''
    const to = renamedFile(ref ? (renamed.get(ref)?.to ?? from) : from, typed)
    if (!ref || !asset || !to) return
    setRenamed((previous) => new Map(previous).set(ref, {from, to}))
    try {
      await client
        .patch(ref)
        .set({[nameField(asset)]: to})
        .commit()
    } catch {
      setRenamed((previous) => {
        const next = new Map(previous)
        next.delete(ref)
        return next
      })
      toast.push({status: 'error', title: `Could not rename ${from || 'the media'}`})
    }
  }

  return (
    <>
      <FinderLevel
        key={levelId(level)}
        input={props}
        readOnly={readOnly}
        options={options}
        kinds={kinds}
        media={media}
        words={words}
        id={id}
        level={level}
        onLevel={(target) => {
          flushOrder()
          setLevel(target)
        }}
        stored={stored}
        shown={asOrdered ?? display}
        refs={refs}
        assets={assets}
        mediaName={mediaName}
        renameMedia={renameMedia}
        uploads={uploads}
        uploadFiles={uploadFiles}
        latest={latest}
        patch={(build) => !!write(build)}
        change={change}
        undo={undo}
        onCopy={(keys) => clipboard.copy(level, keys)}
        onPaste={(after) => void clipboard.paste(level, after)}
        onOrder={order}
        over={over}
        setOver={setOver}
        focusWithin={focusWithin}
      />
    </>
  )
}
