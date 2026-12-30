import {useState} from 'react'

import type {Path} from 'sanity'

import {viewKey, viewOf} from '../lib/finder.ts'
import type {View} from '../lib/finder.ts'

/** The view of the field at `path`, among those it allows: the editor's choice is kept in localStorage. */
export function useView(path: Path, views: View[] | undefined) {
  const key = viewKey(path)
  const [stored, setStored] = useState(() => localStorage.getItem(key))
  const setView = (view: View) => {
    localStorage.setItem(key, view)
    setStored(view)
  }
  return [viewOf(stored, views), setView] as const
}
