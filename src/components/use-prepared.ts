import {useEffect, useState} from 'react'

import {useDocumentPreviewStore, usePerspective} from 'sanity'
import type {Previewable, SchemaType} from 'sanity'

/** What Sanity's preview of a member prepares for its tile. */
export type Prepared = {title?: string; subtitle?: string}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** The title and subtitle the preview of `value` prepares, its references followed; empty until it is read. */
export function usePrepared(schemaType: SchemaType | undefined, value: unknown): Prepared {
  const {observeForPreview} = useDocumentPreviewStore()
  const {perspectiveStack} = usePerspective()
  const [prepared, setPrepared] = useState<Prepared>({})
  useEffect(() => {
    if (!schemaType || !value) return
    const subscription = observeForPreview(value as Previewable, schemaType, {
      perspective: perspectiveStack,
    }).subscribe({
      next: ({snapshot}) => setPrepared({title: text(snapshot?.title), subtitle: text(snapshot?.subtitle)}),
      error: () => undefined,
    })
    return () => subscription.unsubscribe()
  }, [observeForPreview, perspectiveStack, schemaType, value])
  return prepared
}
