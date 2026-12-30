import {useToast} from '@sanity/ui/toast'
import {useState} from 'react'

import {replacingToast} from '../lib/toast.ts'

/** A toast that takes the place of the one this caller showed before. */
export function useReplacingToast() {
  const {push} = useToast()
  return useState(() => replacingToast(push))[0]
}
