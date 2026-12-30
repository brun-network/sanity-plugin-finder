import assert from 'node:assert/strict'
import {test} from 'node:test'
import {LexoRank} from 'lexorank'
import {byRank, newRank, rankPatches} from '../src/list/rank.ts'
import {
  applyBatch,
  canMove,
  clampTo,
  folderBatch,
  invertBatch,
  levelOf,
  moveBatch,
  orderBatch,
  pathTo,
  ungroupBatch,
} from '../src/list/tree.ts'
import type {Ranked} from '../src/list/rank.ts'
import type {Entry} from '../src/list/tree.ts'

const applied = (order: Ranked[]) => {
  const patches = rankPatches(order)
  return order.map((entry) => ({...entry, rank: patches.get(entry.id) ?? entry.rank}))
}
const assertSorted = (order: Ranked[]) => {
  assert.deepEqual(
    [...order].sort(byRank).map((e) => e.id),
    order.map((e) => e.id),
  )
  assert.equal(new Set(order.map((e) => e.rank)).size, order.length)
}

test('an order made by orderable-document-list is kept: one move writes one document', () => {
  let rank = LexoRank.min()
  const order = Array.from({length: 50}, (_, i) => ({
    id: `d${i}`,
    rank: (rank = rank.genNext().genNext()).toString(),
  }))
  assert.equal(rankPatches(order).size, 0)
  const [moved] = order.splice(40, 1)
  order.splice(3, 0, moved!)
  assert.deepEqual([...rankPatches(order).keys()], ['d40'])
  assertSorted(applied(order))
})

test('missing, broken and duplicate ranks are repaired', () => {
  const m = LexoRank.middle().toString()
  for (const ranks of [
    [null, null, null],
    ['nope', m, m, m],
    [m, null, '1|hzzzzz:', undefined],
    ['', m, '0|'],
  ]) {
    const next = applied(ranks.map((rank, i) => ({id: String(i), rank})))
    assertSorted(next)
    assert.equal(rankPatches(next).size, 0)
  }
})

test('random moves never lose the order, at the ends included', () => {
  let seed = 7
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (const size of [2, 3, 8, 30]) {
    let order: Ranked[] = applied(Array.from({length: size}, (_, i) => ({id: String(i)})))
    for (let step = 0; step < 1500; step += 1) {
      const from = step % 3 ? random(size) : size - 1
      const to = step % 3 ? random(size) : step % 2 ? 0 : 1
      const next = [...order]
      next.splice(to, 0, ...next.splice(from, 1))
      order = applied(next)
      assertSorted(order)
      for (const entry of order) assert.equal(LexoRank.parse(entry.rank!).toString(), entry.rank)
    }
    assert.ok(
      order.every((entry) => entry.rank!.length < 200),
      'ranks stay short',
    )
  }
})

test('a new document goes to its end', () => {
  let edge = newRank(null, 'last')
  for (let i = 0; i < 2000; i += 1) {
    const next = newRank(edge, 'last')
    assert.ok(next > edge)
    edge = next
  }
  edge = newRank('broken', 'first')
  for (let i = 0; i < 2000; i += 1) {
    const next = newRank(edge, 'first')
    assert.ok(next < edge)
    edge = next
  }
  assert.ok(
    newRank(LexoRank.min().genNext().genNext().toString(), 'first') <
      LexoRank.min().genNext().genNext().toString(),
  )
})

const f = (id: string, parent?: string, rank?: string): Entry => ({id, kind: 'folder', parent, rank})
const d = (id: string, parent?: string, rank?: string): Entry => ({id, kind: 'document', parent, rank})

test('levels: order, folders first, and nothing is ever lost', () => {
  const entries = [
    d('a', undefined, 'b'),
    f('F', undefined, 'c'),
    d('b', 'F', 'a'),
    f('G', 'F', 'z'),
    d('lost', 'gone'),
    f('X', 'Y'),
    f('Y', 'X'),
    d('inX', 'X'),
  ]
  const ids = (at: string | null, arrangement: 'mixed' | 'foldersFirst') =>
    levelOf(entries, at, arrangement).map((e) => e.id)
  assert.deepEqual(ids(null, 'mixed'), ['a', 'F', 'lost', 'X', 'Y', 'inX'])
  assert.deepEqual(ids(null, 'foldersFirst'), ['F', 'X', 'Y', 'a', 'lost', 'inX'])
  assert.deepEqual(ids('F', 'mixed'), ['b', 'G'])
  assert.deepEqual(pathTo(entries, 'G'), ['F', 'G'])
  assert.deepEqual(pathTo(entries, 'X'), [])
})

test('moves: not into itself, not past the depth', () => {
  const entries = [f('F'), f('G', 'F'), f('H'), d('a')]
  assert.equal(canMove(entries, ['F'], 'G', 5).ok, false)
  assert.equal(canMove(entries, ['F'], 'H', 2).ok, false)
  assert.equal(canMove(entries, ['F'], 'H', 3).ok, true)
  assert.equal(canMove(entries, ['a'], 'G', 2).ok, true)
  assert.equal(canMove(entries, ['G', 'a'], null, 1).ok, true)
  const order = [f('F'), f('H'), d('a'), d('b')]
  assert.equal(clampTo(order, 'b', 0, 'foldersFirst'), 2)
  assert.equal(clampTo(order, 'F', 3, 'foldersFirst'), 1)
  assert.equal(clampTo(order, 'b', 0, 'mixed'), 0)
})

const sortedIds = (entries: Entry[], at: string | null) =>
  levelOf(entries, at, 'mixed').map((entry) => entry.id)
const start: Entry[] = [
  f('F', undefined, '0|h00000:'),
  d('a', undefined, '0|i00000:'),
  d('b', undefined, '0|j00000:'),
  d('c', 'F', '0|k00000:'),
]

test('a move into a folder, a new folder and a deleted one: written, then taken back', () => {
  const batches = {
    move: moveBatch(start, ['a'], 'F', 'mixed'),
    group: folderBatch(start, {id: 'N', kind: 'folder', title: 'New', parent: null}, ['a', 'b'], 'mixed'),
    ungroup: ungroupBatch(start, 'F', 'mixed'),
    order: orderBatch(
      ['b', 'F', 'a'].map((id) => start.find((entry) => entry.id === id)!),
      'mixed',
    ),
  }
  const after = (name: keyof typeof batches) => applyBatch(start, batches[name]) as Entry[]
  assert.deepEqual(sortedIds(after('move'), 'F'), ['c', 'a'])
  assert.deepEqual(sortedIds(after('group'), null), ['F', 'N'])
  assert.deepEqual(sortedIds(after('group'), 'N'), ['a', 'b'])
  assert.deepEqual(sortedIds(after('ungroup'), null), ['c', 'a', 'b'])
  assert.deepEqual(sortedIds(after('order'), null), ['b', 'F', 'a'])
  assert.equal(batches.order.change!.size, 1)
  for (const batch of Object.values(batches)) {
    const back = applyBatch(applyBatch(start, batch) as Entry[], invertBatch(start, batch)) as Entry[]
    assert.deepEqual(sortedIds(back, null), ['F', 'a', 'b'])
    assert.deepEqual(sortedIds(back, 'F'), ['c'])
  }
})

test('with folders first, moving a document never writes a folder', () => {
  const order = [start[0]!, start[2]!, start[1]!]
  assert.deepEqual(
    [...orderBatch(order, 'foldersFirst').change!.keys()].filter((id) => id === 'F'),
    [],
  )
  assert.equal(orderBatch(order, 'foldersFirst').change!.size, 1)
})
