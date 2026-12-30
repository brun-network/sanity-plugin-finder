import assert from 'node:assert/strict'
import {test} from 'node:test'

import {createQueue} from '../src/lib/queue.ts'

test('runs at most the limit at a time, in order, and goes on after a failure', async () => {
  const enqueue = createQueue(2)
  const started: number[] = []
  let running = 0
  let peak = 0
  const task = (index: number) => async () => {
    started.push(index)
    peak = Math.max(peak, ++running)
    await new Promise((resolve) => setTimeout(resolve, 2))
    running--
    if (index === 1) throw new Error('refused')
    return index
  }
  const results = await Promise.allSettled([0, 1, 2, 3, 4].map((index) => enqueue(task(index))))
  assert.equal(peak, 2)
  assert.deepEqual(started, [0, 1, 2, 3, 4])
  assert.deepEqual(
    results.map((result) => result.status),
    ['fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled'],
  )
})
