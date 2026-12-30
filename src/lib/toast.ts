import type {ToastParams} from '@sanity/ui/toast'

/**
 * Shows each toast in place of the one before, under an id of its own.
 * Sanity UI loses a toast pushed under the id of one that is leaving.
 */
export function replacingToast(push: (params: ToastParams) => string) {
  let shown: string | undefined
  return (params: Omit<ToastParams, 'id'>) => {
    // A duration of 0.01 is how Sanity UI closes a toast by its id.
    if (shown !== undefined) push({id: shown, duration: 0.01})
    shown = push(params)
  }
}
