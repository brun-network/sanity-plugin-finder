import {useSyncExternalStore} from 'react'

const STEPS = [0.75, 0.875, 1, 1.25, 1.5, 1.75, 2]
const KEY = 'finder:zoom'

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

function read() {
  const saved = Number(localStorage.getItem(KEY))
  return STEPS.includes(saved) ? saved : 1
}

function write(zoom: number | undefined) {
  if (zoom === undefined) return
  localStorage.setItem(KEY, String(zoom))
  for (const listener of listeners) listener()
}

/** The tile scale every Finder shares, kept in localStorage: a step taken in one shows in all of them. */
export function useZoom() {
  const zoom = useSyncExternalStore(subscribe, read)
  const step = STEPS.indexOf(zoom)
  return {
    zoom,
    zoomOut: step > 0 ? () => write(STEPS[step - 1]) : undefined,
    zoomIn: step < STEPS.length - 1 ? () => write(STEPS[step + 1]) : undefined,
  }
}
