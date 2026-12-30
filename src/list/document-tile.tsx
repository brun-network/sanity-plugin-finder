import {useEffect, useEffectEvent, useMemo} from 'react'
import type {ReactNode} from 'react'

import {getPublishedId, useDocumentVersions} from 'sanity'
// Sanity allows this entry in lazy code only, which the pane of a list is; its own ordered list draws with it too.
import {
  DocumentVersionsStatusIndicator,
  Preview,
} from 'sanity/_dangerously_use_private_internals_that_do_not_follow_semver/lazy'
import type {SchemaType} from 'sanity'

import {MediaTile} from '../components/finder-tiles.tsx'
import {usePrepared} from '../components/use-prepared.ts'
import type {FinderTileProps} from '../components/finder-tiles.tsx'
import type {View} from '../lib/finder.ts'
import type {FinderListComponents} from './structure.ts'
import type {ListDocument} from './use-list.ts'

const nothing = () => undefined

type DocumentTileProps = Pick<
  FinderTileProps,
  'list' | 'selected' | 'renaming' | 'onMenu' | 'onClick' | 'onContextMenu'
> & {
  entry: ListDocument
  schemaType: SchemaType
  view: View
  components: FinderListComponents
  /** The title the schema's preview prepared. */
  onTitle: (title: string) => void
}

/** A document: what its schema's `preview` prepares, or the list's own components. */
export function DocumentTile({entry, schemaType, view, components, onTitle, ...tile}: DocumentTileProps) {
  const {id, type} = entry
  const value = useMemo(() => ({_id: id, _type: type}), [id, type])
  const {title, subtitle} = usePrepared(schemaType, value)
  const {versions} = useDocumentVersions({documentId: getPublishedId(id)})
  const name = title || 'Untitled'
  const report = useEffectEvent(onTitle)
  useEffect(() => report(name), [name])
  const {preview: Picture, item: Item} = components
  const shared = {
    document: {...entry.data, ...value},
    schemaType,
    title: name,
    subtitle: subtitle || undefined,
    view,
    selected: !!tile.selected,
  }
  const drawn = <Preview layout='media' schemaType={schemaType} value={value} />
  return (
    <MediaTile
      {...tile}
      name={name}
      meta={subtitle ?? ''}
      type=''
      preview={Picture ? <Picture {...shared}>{drawn}</Picture> : drawn}
      status={<DocumentVersionsStatusIndicator documentVersions={versions} />}
      drawing={Item && ((children: ReactNode) => <Item {...shared}>{children}</Item>)}
      // One click opens a document already, and its name is a field of its form.
      onOpen={nothing}
      onRename={nothing}
      onRenameSubmit={nothing}
      onRenameCancel={nothing}
    />
  )
}
