import assert from 'node:assert/strict'
import {test} from 'node:test'

import {replacingToast} from '../src/lib/toast.ts'

test('each toast gets an id of its own and closes the one before', () => {
  const pushed: {id?: string; title?: unknown; duration?: number}[] = []
  let next = 0
  const show = replacingToast((params) => {
    pushed.push(params)
    return params.id ?? `toast-${next++}`
  })

  show({title: 'One'})
  show({title: 'Undone', duration: 2500})
  show({title: 'Two'})

  assert.deepEqual(pushed, [
    {title: 'One'},
    {id: 'toast-0', duration: 0.01},
    {title: 'Undone', duration: 2500},
    {id: 'toast-1', duration: 0.01},
    {title: 'Two'},
  ])
})

test('two callers do not close the toast of one another', () => {
  const closed: string[] = []
  let next = 0
  const push = (params: {id?: string}) => {
    if (params.id) closed.push(params.id)
    return params.id ?? `toast-${next++}`
  }
  const first = replacingToast(push)
  const second = replacingToast(push)

  first({title: 'A'})
  second({title: 'B'})
  first({title: 'C'})

  assert.deepEqual(closed, ['toast-0'])
})
