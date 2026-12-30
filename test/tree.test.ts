import assert from 'node:assert/strict'
import test from 'node:test'

import {
  addFolder,
  addMembers,
  apply,
  assetRef,
  assetRefs,
  canMove,
  canPaste,
  clampIndex,
  displayOrder,
  dropAnchor,
  duplicateOps,
  existingLevel,
  fieldKinds,
  freeSlug,
  height,
  insertIndex,
  isFolder,
  itemsAt,
  itemsPath,
  keyed,
  kindOf,
  moveItems,
  orderOps,
  pastedKeys,
  placePasted,
  rekey,
  removeOps,
  renameFolder,
  reorderOps,
  same,
  setFields,
  toSlug,
} from '../src/lib/tree.ts'
import type {Arrangement, Folder, Keyed, Level, Op, Path} from '../src/lib/tree.ts'

const ARRANGEMENTS: Arrangement[] = ['foldersFirst', 'mediaFirst', 'mixed']

const image = (key: string, ref = `image-${key}-1x1-png`): Keyed => ({
  _key: key,
  _type: 'image',
  asset: {_type: 'reference', _ref: ref},
})
const video = (key: string): Keyed => ({
  _key: key,
  _type: 'muxVideo',
  video: {_type: 'mux.video', asset: {_type: 'reference', _ref: `mux-${key}`}},
})
const folder = (key: string, items?: Keyed[]): Folder => ({
  _type: 'finderFolder',
  _key: key,
  title: key.toUpperCase(),
  slug: {_type: 'slug', current: key},
  ...(items && {items}),
})

// root: a (a1 (a1x, m4), m3, a2) | m1 | b | m2: stored mixed on purpose.
const tree = (): Keyed[] => [
  folder('a', [folder('a1', [folder('a1x'), image('m4')]), image('m3'), folder('a2')]),
  image('m1'),
  folder('b'),
  video('m2'),
]

const keys = (items: Keyed[] | null) => (items ?? []).map((item) => item._key)
const at = (root: unknown, level: Level = []) => keys(itemsAt(root, level))

test('itemsAt walks key paths at any depth', () => {
  assert.deepEqual(at(tree()), ['a', 'm1', 'b', 'm2'])
  assert.deepEqual(at(tree(), ['a', 'a1']), ['a1x', 'm4'])
  assert.deepEqual(at(tree(), ['a', 'a1', 'a1x']), [])
  assert.equal(itemsAt(tree(), ['a', 'gone']), null)
  assert.equal(itemsAt(tree(), ['m1']), null)
  assert.deepEqual(itemsAt(undefined, []), [])
})

test('itemsPath is relative to the field', () => {
  assert.deepEqual(itemsPath([]), [])
  assert.deepEqual(itemsPath(['a', 'a1']), [{_key: 'a'}, 'items', {_key: 'a1'}, 'items'])
})

test('toSlug and freeSlug', () => {
  assert.equal(toSlug('01_Final Délivery'), '01-final-delivery')
  assert.equal(toSlug('  ***  '), 'untitled')
  assert.equal(freeSlug('a', ['b']), 'a')
  assert.equal(freeSlug('a', ['a', 'a-2']), 'a-3')
})

test('height counts the folder levels of a subtree', () => {
  assert.equal(height(folder('x')), 1)
  assert.equal(height(folder('x', [image('m')])), 1)
  assert.equal(height(tree()[0]!), 3)
})

test('displayOrder groups by kind with a stable sort, or keeps the stored order', () => {
  assert.deepEqual(keys(displayOrder(tree(), 'foldersFirst')), ['a', 'b', 'm1', 'm2'])
  assert.deepEqual(keys(displayOrder(tree(), 'mediaFirst')), ['m1', 'm2', 'a', 'b'])
  assert.deepEqual(keys(displayOrder(tree(), 'mixed')), ['a', 'm1', 'b', 'm2'])
})

test('clampIndex keeps a tile inside its group, and anywhere when mixed', () => {
  const foldersFirst = displayOrder(tree(), 'foldersFirst')
  assert.equal(clampIndex(foldersFirst, 'm2', 0, 'foldersFirst'), 2)
  assert.equal(clampIndex(foldersFirst, 'm2', 2, 'foldersFirst'), 2)
  assert.equal(clampIndex(foldersFirst, 'a', 3, 'foldersFirst'), 1)
  const mediaFirst = displayOrder(tree(), 'mediaFirst')
  assert.equal(clampIndex(mediaFirst, 'm1', 3, 'mediaFirst'), 1)
  assert.equal(clampIndex(mediaFirst, 'b', 0, 'mediaFirst'), 2)
  assert.equal(clampIndex(tree(), 'm2', 0, 'mixed'), 0)
  assert.equal(clampIndex(tree(), 'a', 9, 'mixed'), 3)
})

test('insertIndex is the end of the group in the stored order', () => {
  // a m1 b m2
  assert.equal(insertIndex(tree(), true, 'foldersFirst'), 3)
  assert.equal(insertIndex(tree(), false, 'foldersFirst'), 4)
  assert.equal(insertIndex(tree(), true, 'mediaFirst'), 3)
  assert.equal(insertIndex(tree(), true, 'mixed'), 4)
  assert.equal(insertIndex(tree(), false, 'mixed'), 4)
  const media = [image('m1'), image('m2')]
  assert.equal(insertIndex(media, true, 'foldersFirst'), 0)
  assert.equal(insertIndex(media, true, 'mediaFirst'), 2)
  const folders = [folder('a'), folder('b')]
  assert.equal(insertIndex(folders, false, 'foldersFirst'), 2)
  assert.equal(insertIndex(folders, false, 'mediaFirst'), 0)
  assert.equal(insertIndex([], true, 'foldersFirst'), 0)
})

test('addFolder creates the field array and gives a unique slug', () => {
  const first = addFolder(undefined, [], ' Stills ', 2, 'foldersFirst')!
  const root = apply(undefined, first.ops)
  assert.deepEqual(root, [
    {
      _type: 'finderFolder',
      _key: first.key,
      title: 'Stills',
      slug: {_type: 'slug', current: 'stills'},
      items: [],
    },
  ])
  const second = addFolder(root, [], 'Stills', 2, 'foldersFirst')!
  assert.equal((itemsAt(apply(root, second.ops), [])![1] as Folder).slug?.current, 'stills-2')
})

test('addFolder lands at the end of the folder group in every arrangement', () => {
  const grouped: Keyed[] = [folder('a'), folder('b'), image('m1'), image('m2')]
  const add = (root: Keyed[], arrangement: Arrangement) => {
    const added = addFolder(root, [], 'New', 3, arrangement)!
    return at(apply(root, added.ops)).map((key) => (key === added.key ? 'NEW' : key))
  }
  assert.deepEqual(add(grouped, 'foldersFirst'), ['a', 'b', 'NEW', 'm1', 'm2'])
  assert.deepEqual(add(grouped, 'mixed'), ['a', 'b', 'm1', 'm2', 'NEW'])
  assert.deepEqual(add([image('m1'), folder('a')], 'mediaFirst'), ['m1', 'a', 'NEW'])
  assert.deepEqual(add([image('m1')], 'foldersFirst'), ['NEW', 'm1'])
  assert.deepEqual(add([image('m1')], 'mediaFirst'), ['m1', 'NEW'])
  // Stored mixed, shown foldersFirst: last of the folders, the stored order untouched around it.
  assert.deepEqual(add(tree(), 'foldersFirst'), ['a', 'm1', 'b', 'NEW', 'm2'])
})

test('addFolder nests under a key path and stops at maxDepth', () => {
  const added = addFolder(tree(), ['a', 'a1'], 'Deep', 3, 'foldersFirst')!
  assert.deepEqual(at(apply(tree(), added.ops), ['a', 'a1']), ['a1x', added.key, 'm4'])
  const intoEmpty = addFolder(tree(), ['b'], 'First', 3, 'foldersFirst')!
  assert.deepEqual(at(apply(tree(), intoEmpty.ops), ['b']), [intoEmpty.key])
  assert.equal(addFolder(tree(), ['a', 'a1', 'a1x'], 'Too deep', 3, 'mixed'), null)
  assert.equal(addFolder(tree(), [], 'None', 0, 'mixed'), null)
  assert.equal(addFolder(tree(), [], '   ', 3, 'mixed'), null)
  assert.equal(addFolder(tree(), ['gone'], 'Lost', 3, 'mixed'), null)
})

test('addMembers lands one member at the end of the media group in every arrangement', () => {
  const add = (root: Keyed[], arrangement: Arrangement, level: Level = []) =>
    at(apply(root, addMembers(root, level, [image('NEW')], arrangement)), level)
  assert.deepEqual(add(tree(), 'foldersFirst'), ['a', 'm1', 'b', 'm2', 'NEW'])
  assert.deepEqual(add([image('m1'), folder('a')], 'mediaFirst'), ['m1', 'NEW', 'a'])
  assert.deepEqual(add([folder('a')], 'mediaFirst'), ['NEW', 'a'])
  assert.deepEqual(add([folder('a')], 'foldersFirst'), ['a', 'NEW'])
  assert.deepEqual(add([image('m1'), folder('a')], 'mixed'), ['m1', 'a', 'NEW'])
  assert.deepEqual(add(tree(), 'foldersFirst', ['b']), ['NEW'])
  assert.deepEqual(apply(undefined, addMembers(undefined, [], [image('NEW')], 'mixed')), [image('NEW')])
  assert.deepEqual(addMembers(tree(), ['gone'], [image('NEW')], 'mixed'), [])
})

test('addMembers puts a member right after a tile, and never among the folders of a grouped level', () => {
  const add = (root: Keyed[], arrangement: Arrangement, after: string, level: Level = []) =>
    at(apply(root, addMembers(root, level, [image('NEW')], arrangement, [after])), level)
  for (const arrangement of ARRANGEMENTS) {
    assert.deepEqual(add(tree(), arrangement, 'm1'), ['a', 'm1', 'NEW', 'b', 'm2'])
    assert.deepEqual(add(tree(), arrangement, 'm2'), ['a', 'm1', 'b', 'm2', 'NEW'])
    assert.deepEqual(add(tree(), arrangement, 'm3', ['a']), ['a1', 'm3', 'NEW', 'a2'])
  }
  // After a folder: right after it when mixed, else the nearest edge of the other group.
  assert.deepEqual(add(tree(), 'mixed', 'a'), ['a', 'NEW', 'm1', 'b', 'm2'])
  assert.deepEqual(add(tree(), 'foldersFirst', 'b'), ['a', 'NEW', 'm1', 'b', 'm2'])
  assert.deepEqual(add(tree(), 'mediaFirst', 'a'), ['a', 'm1', 'b', 'm2', 'NEW'])
  assert.deepEqual(add([folder('a'), folder('b')], 'foldersFirst', 'a'), ['a', 'b', 'NEW'])
  assert.deepEqual(add([folder('a'), folder('b')], 'mediaFirst', 'a'), ['NEW', 'a', 'b'])
  // A tile deleted since goes to the end of its group; a level that is gone takes nothing.
  assert.deepEqual(add(tree(), 'foldersFirst', 'gone'), ['a', 'm1', 'b', 'm2', 'NEW'])
  assert.deepEqual(addMembers(tree(), ['gone'], [image('NEW')], 'mixed', ['m1']), [])
})

test('insertIndex before a tile is its place, while the tile is there and of the same kind', () => {
  assert.equal(insertIndex(tree(), false, 'mixed', 'a'), 0)
  assert.equal(insertIndex(tree(), false, 'mixed', 'b'), 2)
  assert.equal(insertIndex(tree(), false, 'foldersFirst', 'm2'), 3)
  assert.equal(insertIndex(tree(), false, 'mediaFirst', 'm1'), 1)
  assert.equal(insertIndex(tree(), false, 'foldersFirst', 'b'), 4)
  assert.equal(insertIndex(tree(), false, 'mixed', 'gone'), 4)
})

test('dropAnchor is the next tile, past the folders of a grouped level', () => {
  const shown = (arrangement: Arrangement, index: number) =>
    dropAnchor(displayOrder(tree(), arrangement).slice(index), arrangement)
  // Shown `a m1 b m2`, `a b m1 m2` and `m1 m2 a b`.
  assert.equal(shown('mixed', 0), 'a')
  assert.equal(shown('mixed', 2), 'b')
  assert.equal(shown('mixed', 4), undefined)
  assert.equal(shown('foldersFirst', 0), 'm1')
  assert.equal(shown('foldersFirst', 3), 'm2')
  assert.equal(shown('foldersFirst', 4), undefined)
  assert.equal(shown('mediaFirst', 1), 'm2')
  assert.equal(shown('mediaFirst', 2), undefined)
})

test('addMembers puts dropped media before a tile, in drop order, and at the end of the group without it', () => {
  const drop = (root: Keyed[], arrangement: Arrangement, before?: string, level: Level = []) => {
    const first = apply(root, addMembers(root, level, [image('N1')], arrangement, [], before))
    return at(apply(first, addMembers(first, level, [image('N2')], arrangement, [], before)), level)
  }
  assert.deepEqual(drop(tree(), 'mixed', 'b'), ['a', 'm1', 'N1', 'N2', 'b', 'm2'])
  assert.deepEqual(drop(tree(), 'mixed', 'a'), ['N1', 'N2', 'a', 'm1', 'b', 'm2'])
  assert.deepEqual(drop(tree(), 'mixed', 'm3', ['a']), ['a1', 'N1', 'N2', 'm3', 'a2'])
  assert.deepEqual(drop(tree(), 'foldersFirst', 'm2'), ['a', 'm1', 'b', 'N1', 'N2', 'm2'])
  // Dropped among the folders shown first: before the first media, which `dropAnchor` names.
  assert.deepEqual(drop(tree(), 'foldersFirst', 'm1'), ['a', 'N1', 'N2', 'm1', 'b', 'm2'])
  // No tile, or one deleted since: the end of the group, as an upload from the button.
  for (const arrangement of ARRANGEMENTS) {
    assert.deepEqual(drop(tree(), arrangement), ['a', 'm1', 'b', 'm2', 'N1', 'N2'])
    assert.deepEqual(drop(tree(), arrangement, 'gone'), ['a', 'm1', 'b', 'm2', 'N1', 'N2'])
  }
  assert.deepEqual(addMembers(tree(), ['gone'], [image('NEW')], 'mixed', [], 'm1'), [])
})

test('renameFolder sets the title and a slug unique among siblings', () => {
  const next = apply(tree(), renameFolder(tree(), ['a'], 'a2', 'A1'))
  const renamed = itemsAt(next, ['a'])![2] as Folder
  assert.equal(renamed.title, 'A1')
  assert.equal(renamed.slug?.current, 'a1-2')
  assert.deepEqual(renameFolder(tree(), [], 'a', 'A'), [])
  assert.deepEqual(renameFolder(tree(), [], 'a', '  '), [])
  assert.deepEqual(renameFolder(tree(), [], 'm1', 'X'), [])
})

test('setFields sets fields on a member of any level, unsets an undefined one and skips what is unchanged', () => {
  const next = apply(tree(), setFields(tree(), ['a'], 'm3', {caption: 'Dawn', asset: undefined}))
  assert.deepEqual(itemsAt(next, ['a'])![1], {_key: 'm3', _type: 'image', caption: 'Dawn'})
  assert.deepEqual(setFields(next, ['a'], 'm3', {caption: 'Dawn', asset: undefined}), [])
  assert.deepEqual(setFields(tree(), [], 'm1', {caption: 'Dusk'}), [
    {type: 'set', path: [{_key: 'm1'}, 'caption'], value: 'Dusk'},
  ])
  // The member left the level since the rename began: nothing is written.
  assert.deepEqual(setFields(tree(), ['a'], 'm1', {caption: 'Dusk'}), [])
  assert.deepEqual(setFields(tree(), ['gone'], 'm1', {caption: 'Dusk'}), [])
})

test('removeOps deletes members of one level', () => {
  const next = apply(tree(), removeOps(['a'], ['a2', 'm3']))
  assert.deepEqual(at(next, ['a']), ['a1'])
  assert.deepEqual(at(next), ['a', 'm1', 'b', 'm2'])
})

test('moveItems moves media between any two levels, in order', () => {
  const down = apply(tree(), moveItems(tree(), [], ['m2', 'm1'], ['a', 'a1'], 3, 'foldersFirst'))
  assert.deepEqual(at(down), ['a', 'b'])
  assert.deepEqual(at(down, ['a', 'a1']), ['a1x', 'm4', 'm1', 'm2'])
  const up = apply(tree(), moveItems(tree(), ['a', 'a1'], ['m4'], [], 3, 'foldersFirst'))
  assert.deepEqual(at(up), ['a', 'm1', 'b', 'm2', 'm4'])
  const intoEmpty = apply(tree(), moveItems(tree(), [], ['m1'], ['b'], 3, 'mixed'))
  assert.deepEqual(itemsAt(intoEmpty, ['b']), [image('m1')])
})

test('moveItems refuses the same level, a missing one, and re-keys a clash', () => {
  assert.deepEqual(moveItems(tree(), [], ['m1'], [], 3, 'mixed'), [])
  assert.deepEqual(moveItems(tree(), [], ['m1'], ['gone'], 3, 'mixed'), [])
  assert.deepEqual(moveItems(tree(), [], ['nope'], ['a'], 3, 'mixed'), [])
  const root = [image('m3', 'image-other'), folder('a', [image('m3')])]
  const moved = itemsAt(apply(root, moveItems(root, [], ['m3'], ['a'], 3, 'mixed')), ['a'])!
  assert.equal(moved.length, 2)
  assert.notEqual(moved[1]!._key, 'm3')
  assert.equal(assetRef(moved[1]), 'image-other')
})

test('canMove refuses a folder into itself or a descendant', () => {
  const inside = "A folder can't go inside itself"
  assert.deepEqual(canMove(tree(), [], ['a'], ['a'], 3), {ok: false, reason: inside})
  assert.deepEqual(canMove(tree(), [], ['a'], ['a', 'a1'], 9), {ok: false, reason: inside})
  assert.equal(canMove(tree(), ['a'], ['a2'], ['a', 'a1'], 3).ok, true)
  assert.equal(canMove(tree(), [], ['gone'], ['b'], 3).ok, false)
  assert.equal(canMove(tree(), [], ['b'], ['gone'], 3).ok, false)
  // Media go anywhere, the deepest level included.
  assert.equal(canMove(tree(), [], ['m1', 'm2'], ['a', 'a1', 'a1x'], 3).ok, true)
})

test('canMove counts the height of the moved subtree against maxDepth', () => {
  // a1 is 2 levels high: under b it reaches level 3.
  assert.equal(canMove(tree(), ['a'], ['a1'], ['b'], 3).ok, true)
  assert.equal(canMove(tree(), ['a'], ['a1'], [], 3).ok, true)
  assert.deepEqual(canMove(tree(), ['a'], ['a1'], ['b'], 2), {
    ok: false,
    reason: 'Folders nest 2 levels deep at most',
  })
  // a is 3 levels high: it fits nowhere but the root.
  assert.equal(canMove(tree(), [], ['a'], ['b'], 3).ok, false)
  // One refusal refuses the group, media included.
  assert.equal(canMove(tree(), ['a'], ['a2', 'm3', 'a1'], ['b'], 2).ok, false)
  assert.equal(canMove(tree(), ['a'], ['a2', 'm3'], ['b'], 2).ok, true)
})

test('canMove at maxDepth 1: folders never nest', () => {
  const flat = [folder('a'), folder('b'), image('m1')]
  assert.deepEqual(canMove(flat, [], ['a'], ['b'], 1), {ok: false, reason: 'This folder holds media only'})
  assert.deepEqual(moveItems(flat, [], ['a'], ['b'], 1, 'foldersFirst'), [])
  assert.deepEqual(at(apply(flat, moveItems(flat, [], ['m1'], ['b'], 1, 'foldersFirst')), ['b']), ['m1'])
})

test('moveItems nests, promotes and keeps the subtree', () => {
  const nested = apply(tree(), moveItems(tree(), [], ['b'], ['a', 'a1'], 3, 'foldersFirst'))
  assert.deepEqual(at(nested), ['a', 'm1', 'm2'])
  assert.deepEqual(at(nested, ['a', 'a1']), ['a1x', 'b', 'm4'])
  const promoted = apply(tree(), moveItems(tree(), ['a'], ['a1'], [], 3, 'foldersFirst'))
  assert.deepEqual(at(promoted), ['a', 'm1', 'b', 'a1', 'm2'])
  assert.deepEqual(at(promoted, ['a']), ['m3', 'a2'])
  assert.deepEqual(at(promoted, ['a1']), ['a1x', 'm4'])
})

test('moveItems places a mixed selection by arrangement', () => {
  const move = (arrangement: Arrangement, target: Keyed[]) => {
    const root = [folder('x'), image('y'), folder('into', target)]
    return at(apply(root, moveItems(root, [], ['x', 'y'], ['into'], 3, arrangement)), ['into'])
  }
  assert.deepEqual(move('foldersFirst', []), ['x', 'y'])
  assert.deepEqual(move('mediaFirst', []), ['y', 'x'])
  assert.deepEqual(move('mixed', []), ['x', 'y'])
  assert.deepEqual(move('foldersFirst', [folder('f')]), ['f', 'x', 'y'])
  assert.deepEqual(move('foldersFirst', [image('m')]), ['x', 'm', 'y'])
  assert.deepEqual(move('mediaFirst', [folder('f')]), ['y', 'f', 'x'])
  assert.deepEqual(move('mixed', [image('m'), folder('f')]), ['m', 'f', 'x', 'y'])
})

test('moveItems does nothing when refused or already there', () => {
  assert.deepEqual(moveItems(tree(), [], ['a'], ['b'], 3, 'mixed'), [])
  assert.deepEqual(moveItems(tree(), [], ['a'], [], 3, 'mixed'), [])
  assert.deepEqual(moveItems(tree(), [], ['a'], ['a', 'a1'], 9, 'mixed'), [])
  // A refused folder keeps the media carried with it in place too.
  assert.deepEqual(moveItems(tree(), [], ['a', 'm1'], ['b'], 3, 'mixed'), [])
})

test('moveItems renames a clashing slug and key at the destination', () => {
  const root = [folder('a', [folder('b')]), folder('b')]
  const moved = itemsAt(apply(root, moveItems(root, [], ['b'], ['a'], 2, 'foldersFirst')), ['a'])!
  assert.deepEqual(
    moved.map((item: Folder) => item.slug?.current),
    ['b', 'b-2'],
  )
  assert.equal(new Set(keys(moved)).size, 2)
})

test('orderOps reaches any order and moves as few items as possible', () => {
  const items = ['a', 'b', 'c', 'd'].map((key) => image(key))
  const reach = (next: string[]) => at(apply(items, orderOps(items, next, [])))
  for (const next of [
    ['d', 'a', 'c', 'b'],
    ['d', 'c', 'b', 'a'],
    ['b', 'c', 'd', 'a'],
    ['a', 'b', 'c', 'd'],
  ])
    assert.deepEqual(reach(next), next)
  assert.deepEqual(orderOps(items, ['a', 'b', 'c', 'd'], []), [])
  assert.deepEqual(orderOps(items, ['b', 'c', 'd', 'a'], ['x']), [
    {type: 'unset', path: ['x', {_key: 'a'}]},
    {type: 'insert', position: 'after', path: ['x', {_key: 'd'}], items: [image('a')]},
  ])
  assert.deepEqual(orderOps(items, ['d', 'a', 'b', 'c'], []), [
    {type: 'unset', path: [{_key: 'd'}]},
    {type: 'insert', position: 'before', path: [{_key: 'a'}], items: [image('d')]},
  ])
  // Not the same keys: nothing is written.
  assert.deepEqual(orderOps(items, ['a', 'b', 'c'], []), [])
  assert.deepEqual(orderOps(items, ['a', 'b', 'c', 'x'], []), [])
})

test('reorderOps on data stored mixed and shown grouped writes only the moved item', () => {
  for (const arrangement of ['foldersFirst', 'mediaFirst'] as const) {
    const shown = keys(displayOrder(tree(), arrangement))
    // Nothing moved: showing groups never rewrites the stored order.
    assert.deepEqual(reorderOps(tree(), [], shown, arrangement), [])
    const next = shown.map((key) => (key === 'm1' ? 'm2' : key === 'm2' ? 'm1' : key))
    const ops = reorderOps(tree(), [], next, arrangement)
    assert.equal(ops.length, 2)
    const stored = apply(tree(), ops)
    assert.deepEqual(at(stored), ['a', 'b', 'm2', 'm1'])
    assert.deepEqual(keys(displayOrder(itemsAt(stored, [])!, arrangement)), next)
  }
})

test('reorderOps keeps a level readable under every arrangement after a reorder in another', () => {
  const afterMixed = itemsAt(apply(tree(), reorderOps(tree(), [], ['m2', 'b', 'm1', 'a'], 'mixed')), [])!
  assert.deepEqual(keys(afterMixed), ['m2', 'b', 'm1', 'a'])
  assert.deepEqual(keys(displayOrder(afterMixed, 'foldersFirst')), ['b', 'a', 'm2', 'm1'])
  assert.deepEqual(keys(displayOrder(afterMixed, 'mediaFirst')), ['m2', 'm1', 'b', 'a'])
  // A grouped reorder of the folders leaves the media where they were stored.
  const grouped = apply(afterMixed, reorderOps(afterMixed, [], ['a', 'b', 'm2', 'm1'], 'foldersFirst'))
  assert.deepEqual(keys(displayOrder(itemsAt(grouped, [])!, 'foldersFirst')), ['a', 'b', 'm2', 'm1'])
  assert.deepEqual(
    at(grouped).filter((key) => key.startsWith('m')),
    ['m2', 'm1'],
  )
})

test('reorderOps works at a nested path', () => {
  const ops = reorderOps(tree(), ['a'], ['a2', 'a1', 'm3'], 'foldersFirst')
  const stored = itemsAt(apply(tree(), ops), ['a'])!
  assert.deepEqual(keys(stored), ['m3', 'a2', 'a1'])
  assert.deepEqual(keys(displayOrder(stored, 'foldersFirst')), ['a2', 'a1', 'm3'])
})

test('every arrangement reads the same stored tree', () => {
  for (const arrangement of ARRANGEMENTS)
    assert.deepEqual(keys(displayOrder(tree(), arrangement)).toSorted(), ['a', 'b', 'm1', 'm2'])
})

test('apply ignores an op whose path is missing, and can unset the field', () => {
  const ops = moveItems(tree(), [], ['m1'], ['b'], 3, 'mixed')
  assert.deepEqual(apply([image('m1')], ops), [])
  assert.equal(apply(tree(), [{type: 'unset', path: []}]), undefined)
  assert.deepEqual(apply(undefined, [{type: 'set', path: [], value: tree()}]), tree())
})

test('reorderOps reads the tree it is sent on: what landed since the order was asked is kept', () => {
  // `b` before `a` was asked on tree(); since then one upload landed inside `a` and one at the root.
  const asked = ['b', 'a', 'm1', 'm2']
  const inside = apply(tree(), addMembers(tree(), ['a'], [image('up1')], 'mixed'))
  const later = apply(inside, addMembers(inside, [], [image('up2')], 'mixed'))
  for (const arrangement of ARRANGEMENTS) {
    const stored = apply(later, reorderOps(later, [], asked, arrangement))
    assert.deepEqual(at(stored).toSorted(), ['a', 'b', 'm1', 'm2', 'up2'])
    assert.deepEqual(
      at(stored).filter((key) => key === 'a' || key === 'b'),
      ['b', 'a'],
    )
    assert.deepEqual(at(stored, ['a']), ['a1', 'm3', 'a2', 'up1'])
  }
  assert.deepEqual(at(apply(later, reorderOps(later, [], asked, 'mixed'))), ['b', 'a', 'm1', 'm2', 'up2'])
})

test('reorderOps orders what is left when a key vanished, and nothing when the level did', () => {
  const asked = ['m2', 'b', 'm1', 'a']
  const without = apply(tree(), removeOps([], ['m1']))
  assert.deepEqual(at(apply(without, reorderOps(without, [], asked, 'mixed'))), ['m2', 'b', 'a'])
  assert.deepEqual(reorderOps(tree(), ['gone'], ['x', 'y'], 'mixed'), [])
  assert.deepEqual(reorderOps(undefined, [], asked, 'mixed'), [])
})

test('moveItems moves between sibling subtrees two levels down', () => {
  const media = apply(tree(), moveItems(tree(), ['a', 'a1'], ['m4'], ['a', 'a2'], 3, 'foldersFirst'))
  assert.deepEqual(at(media, ['a', 'a1']), ['a1x'])
  assert.deepEqual(at(media, ['a', 'a2']), ['m4'])
  assert.deepEqual(at(media, ['a']), ['a1', 'm3', 'a2'])
  const folder = apply(tree(), moveItems(tree(), ['a', 'a1'], ['a1x'], ['a', 'a2'], 3, 'foldersFirst'))
  assert.deepEqual(at(folder, ['a', 'a1']), ['m4'])
  assert.deepEqual(at(folder, ['a', 'a2']), ['a1x'])
  // One level too many for the subtree: refused, nothing written.
  assert.deepEqual(moveItems(tree(), ['a'], ['a1'], ['a', 'a2'], 3, 'foldersFirst'), [])
})

test('maxDepth 0: no folder is made and none moves in', () => {
  for (const arrangement of ARRANGEMENTS)
    assert.equal(addFolder([image('m1')], [], 'New', 0, arrangement), null)
  assert.deepEqual(canMove(tree(), ['a'], ['a2'], [], 0), {ok: false, reason: 'This folder holds media only'})
  assert.deepEqual(canMove(tree(), ['a'], ['m3'], [], 0), {ok: true})
})

test('apply leaves an insert on a missing anchor undone, as Sanity does', () => {
  // Checked against @sanity/mutator: a keyed path that matches nothing delivers no patch.
  for (const position of ['before', 'after'] as const) {
    const insert = (path: Path): Op[] => [{type: 'insert', position, path, items: [image('new')]}]
    assert.deepEqual(apply(tree(), insert([{_key: 'gone'}])), tree())
    assert.deepEqual(apply(tree(), insert([{_key: 'a'}, 'items', {_key: 'gone'}])), tree())
    assert.deepEqual(apply(tree(), insert([{_key: 'gone'}, 'items', {_key: 'm3'}])), tree())
    assert.deepEqual(apply([], insert([{_key: 'gone'}])), [])
  }
  // An index anchors even an empty array, which is how the first member of a level is inserted.
  assert.deepEqual(at(apply([], [{type: 'insert', position: 'after', path: [-1], items: [image('new')]}])), [
    'new',
  ])
})

test('same compares two values whatever the order of their keys, down to member fields', () => {
  const shuffled = tree().map((item) => Object.fromEntries(Object.entries(item).toReversed()))
  assert.equal(same(tree(), shuffled), true)
  const captioned = tree()
  captioned[3]!.caption = 'New'
  assert.equal(same(tree(), captioned), false)
  assert.equal(same(tree(), tree().toReversed()), false)
  assert.equal(same([], undefined), false)
  assert.equal(same(undefined, undefined), true)
  // An undo applies while the field still is what the undone change left.
  const ops = moveItems(tree(), [], ['m1'], ['b'], 3, 'mixed')
  assert.equal(same(apply(tree(), ops), apply(tree(), ops)), true)
  assert.equal(same(apply(tree(), ops), apply(captioned, ops)), false)
})

test('assetRef finds the first asset reference of any member shape', () => {
  assert.equal(assetRef(image('m1')), 'image-m1-1x1-png')
  assert.equal(assetRef(video('m2')), 'mux-m2')
  assert.equal(assetRef({_key: 'x', _type: 'image'}), undefined)
  assert.equal(assetRef(null), undefined)
})

test('assetRefs gathers a level and everything under it, once each', () => {
  const root = [...tree(), image('dup', 'image-m1-1x1-png')]
  assert.deepEqual(assetRefs(root), ['image-m4-1x1-png', 'image-m3-1x1-png', 'image-m1-1x1-png', 'mux-m2'])
  assert.deepEqual(assetRefs(itemsAt(root, ['a', 'a1'])!), ['image-m4-1x1-png'])
  assert.deepEqual(assetRefs([]), [])
})

const hero = (key: string): Keyed => ({
  _key: key,
  _type: 'hero',
  image: {_type: 'image', asset: {_type: 'reference', _ref: `image-${key}-1x1-png`}},
})

test('kindOf: every member is media unless the field names its media, then the others are modules', () => {
  assert.equal(kindOf(folder('a')), 'folder')
  assert.equal(kindOf(hero('h1')), 'media')
  assert.equal(kindOf(hero('h1'), ['image', 'muxVideo']), 'module')
  assert.equal(kindOf(image('m1'), ['image', 'muxVideo']), 'media')
  assert.equal(kindOf(folder('a'), ['image']), 'folder')
  assert.equal(kindOf(image('m1'), []), 'module')
})

test('fieldKinds says whether a field takes media (Upload) and modules (Items)', () => {
  const types = ['image', 'muxVideo', 'finderFolder']
  assert.deepEqual(fieldKinds(types), {media: true, modules: false})
  assert.deepEqual(fieldKinds(['hero', ...types], ['image', 'muxVideo']), {media: true, modules: true})
  assert.deepEqual(fieldKinds(['hero', 'finderFolder'], []), {media: false, modules: true})
  assert.deepEqual(fieldKinds(['finderFolder']), {media: false, modules: false})
})

test('assetRefs leaves the assets held by a module out', () => {
  const root = [hero('h1'), folder('a', [hero('h2'), image('m1')]), video('m2')]
  assert.deepEqual(assetRefs(root, ['image', 'muxVideo']), ['image-m1-1x1-png', 'mux-m2'])
  assert.equal(assetRefs(root).length, 4)
})

test("canMove words its refusals with the field's vocabulary", () => {
  const words = {folder: 'section', content: 'items'} as const
  assert.deepEqual(canMove(tree(), [], ['a'], ['a'], 3, words), {
    ok: false,
    reason: "A section can't go inside itself",
  })
  assert.deepEqual(canMove(tree(), [], ['gone'], ['b'], 3, words), {
    ok: false,
    reason: 'This section no longer exists',
  })
  assert.deepEqual(canMove(tree(), ['a'], ['a1'], ['b'], 2, words), {
    ok: false,
    reason: 'Sections nest 2 levels deep at most',
  })
  assert.deepEqual(canMove(tree(), [], ['a'], ['b'], 1, words), {
    ok: false,
    reason: 'This section holds items only',
  })
})

test('addMembers puts a list after the last of the tiles it follows, each kind in its own group', () => {
  const add = (arrangement: Arrangement, after: string[], added = [folder('F'), image('M'), image('N')]) =>
    at(apply(tree(), addMembers(tree(), [], added, arrangement, after)))
  assert.deepEqual(add('mixed', ['a', 'm1']), ['a', 'm1', 'F', 'M', 'N', 'b', 'm2'])
  assert.deepEqual(add('mixed', []), ['a', 'm1', 'b', 'm2', 'F', 'M', 'N'])
  assert.deepEqual(add('mixed', ['gone']), ['a', 'm1', 'b', 'm2', 'F', 'M', 'N'])
  // Grouped: the folders follow the last folder asked, the others the last of their kind.
  assert.deepEqual(add('foldersFirst', ['a', 'm1']), ['a', 'F', 'm1', 'M', 'N', 'b', 'm2'])
  assert.deepEqual(add('mediaFirst', ['a', 'm1']), ['a', 'F', 'm1', 'M', 'N', 'b', 'm2'])
  // A kind none of the tiles has takes the nearest edge of its own group.
  assert.deepEqual(add('foldersFirst', ['m1']), ['a', 'm1', 'M', 'N', 'b', 'F', 'm2'])
  assert.deepEqual(add('mediaFirst', ['m1']), ['F', 'a', 'm1', 'M', 'N', 'b', 'm2'])
  assert.deepEqual(add('foldersFirst', ['b'], [image('M')]), ['a', 'M', 'm1', 'b', 'm2'])
  assert.deepEqual(add('mediaFirst', ['b'], [image('M')]), ['a', 'm1', 'b', 'm2', 'M'])
  // An empty field, a nested level, a level that is gone.
  const pair = [folder('F'), image('M')]
  assert.deepEqual(at(apply(undefined, addMembers(undefined, [], pair, 'mediaFirst'))), ['M', 'F'])
  assert.deepEqual(at(apply(undefined, addMembers(undefined, [], pair, 'mixed'))), ['F', 'M'])
  assert.deepEqual(at(apply(tree(), addMembers(tree(), ['a'], pair, 'mixed', ['m3'])), ['a']), [
    'a1',
    'm3',
    'F',
    'M',
    'a2',
  ])
  assert.deepEqual(addMembers(tree(), ['gone'], pair, 'mixed'), [])
  assert.deepEqual(addMembers(tree(), [], [], 'mixed', ['a']), [])
})

test('rekey gives a copy fresh keys down its folder levels and leaves the content of a member as it is', () => {
  const block = {_key: 'blk', markDefs: [{_key: 'link1'}], children: [{_key: 's', marks: ['link1']}]}
  const text: Keyed = {_key: 't1', _type: 'textModule', body: [block]}
  const source = folder('a', [folder('a1', [text]), image('m3')])
  const copy = rekey(source)
  const inside = (item: Keyed) => keyed((item as Folder).items)
  const all = (item: Keyed): string[] => [item._key, ...inside(item).flatMap(all)]
  assert.deepEqual(all(source), ['a', 'a1', 't1', 'm3'])
  assert.equal(new Set([...all(source), ...all(copy)]).size, 8)
  for (const key of all(copy)) assert.match(key, /^[0-9a-f]{12}$/)
  // Same content, same order; the keys inside a member are local to it and still link its marks.
  const bare = (item: Keyed): unknown => ({...item, _key: '', items: inside(item).map(bare)})
  assert.deepEqual(bare(copy), bare(source))
  assert.deepEqual(inside(inside(copy)[0]!)[0]!.body, [block])
  // A folder stored without `items` gets none.
  assert.equal('items' in rekey(folder('b')), false)
})

test('duplicateOps copies the selection right after its last tile, in the shown order, with free slugs', () => {
  const run = (root: Keyed[], picked: string[], arrangement: Arrangement, level: Level = []) => {
    const made = duplicateOps(root, level, picked, arrangement)
    return {made, next: itemsAt(apply(root, made.ops), level)!}
  }
  const flat = [image('m1'), image('m2'), image('m3'), image('m4')]
  const {made, next} = run(flat, ['m3', 'm1'], 'mixed')
  assert.deepEqual(keys(next), ['m1', 'm2', 'm3', ...made.keys, 'm4'])
  assert.deepEqual(next.slice(3, 5).map(assetRef), ['image-m1-1x1-png', 'image-m3-1x1-png'])
  assert.equal(new Set(keys(next)).size, 6)

  // A folder: its whole subtree with fresh keys, and a slug free among its siblings.
  const twice = [
    folder('a', [folder('a1', [image('m4')]), image('m3')]),
    {...folder('x'), slug: {current: 'a-2'}},
  ]
  const copied = run(twice, ['a'], 'foldersFirst')
  assert.deepEqual(keys(copied.next), ['a', copied.made.keys[0], 'x'])
  const copy = copied.next[1] as Folder
  assert.equal(copy.title, 'A')
  assert.deepEqual(copy.slug, {_type: 'slug', current: 'a-3'})
  const inner = keyed(copy.items)
  assert.deepEqual(
    inner.map((item) => item._type),
    ['finderFolder', 'image'],
  )
  assert.equal(
    inner.some((item) => ['a1', 'm3'].includes(item._key)),
    false,
  )
  assert.notEqual(keyed((inner[0] as Folder).items)[0]!._key, 'm4')
  assert.deepEqual((inner[0] as Folder).slug, {_type: 'slug', current: 'a1'})
  // Two copies of one folder in a row never share a slug.
  const again = run(copied.next, ['a', copied.made.keys[0]!], 'mixed')
  assert.deepEqual(
    again.next.filter((item) => item._type === 'finderFolder').map((item: Folder) => item.slug?.current),
    ['a', 'a-3', 'a-4', 'a-3-2', 'a-2'],
  )

  // Grouped: each kind after the last selected tile of its kind. Stored: a | m1 | b | m2.
  const grouped = run(tree(), ['m1', 'a'], 'mediaFirst')
  const [mediaCopy, folderCopy] = grouped.made.keys
  assert.deepEqual(keys(grouped.next), ['a', folderCopy, 'm1', mediaCopy, 'b', 'm2'])
  // A nested level, a key that is gone, a level that is gone.
  const nested = run(tree(), ['m3', 'gone'], 'mixed', ['a'])
  assert.deepEqual(keys(nested.next), ['a1', 'm3', nested.made.keys[0], 'a2'])
  assert.deepEqual(duplicateOps(tree(), ['gone'], ['m1'], 'mixed'), {ops: [], keys: []})
  assert.deepEqual(duplicateOps(tree(), [], ['gone'], 'mixed'), {ops: [], keys: []})
})

test('canPaste takes a list to append whose every type, nested ones too, fits the level', () => {
  const types = ['image', 'muxVideo']
  const list = (...value: unknown[]) => ({type: 'sanityClipboardItem', patchType: 'append', value})
  assert.deepEqual(canPaste(list(image('x'), video('y')), types, 0, 2), {ok: true})
  assert.deepEqual(canPaste(list(folder('f', [image('x'), folder('g', [video('y')])])), types, 0, 2), {
    ok: true,
  })
  const refused = (reason: string) => ({ok: false, reason})
  // One type the field does not declare refuses the whole list, at any depth.
  const hero = {_key: 'h', _type: 'heroModule'}
  assert.deepEqual(canPaste(list(image('x'), hero), types, 0, 2), refused('This field takes no heroModule'))
  assert.deepEqual(
    canPaste(list(folder('f', [folder('g', [hero])])), types, 0, 2),
    refused('This field takes no heroModule'),
  )
  assert.deepEqual(canPaste(list(image('x')), ['heroModule'], 1, 2), refused('This field takes no image'))
  // A folder lands at the depth of the level: the same refusals as a move.
  const tall = folder('f', [folder('g')])
  assert.deepEqual(canPaste(list(tall), types, 1, 3), {ok: true})
  assert.deepEqual(canPaste(list(tall), types, 1, 2), refused('Folders nest 2 levels deep at most'))
  assert.deepEqual(canPaste(list(folder('f')), types, 1, 1), refused('This folder holds media only'))
  assert.deepEqual(
    canPaste(list(folder('f')), types, 1, 1, {folder: 'slide', content: 'items'}),
    refused('This slide holds items only'),
  )
  assert.deepEqual(canPaste(list(folder('f')), types, 0, 0), refused('This field takes no folder'))
  // Anything but a list to append: Sanity's paste would replace the level with it.
  const nothing = refused('Nothing to paste here')
  assert.deepEqual(canPaste({patchType: 'replace', value: [image('x')]}, types, 0, 2), nothing)
  assert.deepEqual(canPaste({value: [image('x')]}, types, 0, 2), nothing)
  assert.deepEqual(canPaste({patchType: 'append', value: image('x')}, types, 0, 2), nothing)
  assert.deepEqual(canPaste(list(), types, 0, 2), nothing)
  assert.deepEqual(canPaste(null, types, 0, 2), nothing)
  assert.deepEqual(canPaste('text', types, 0, 2), nothing)
  assert.deepEqual(canPaste(list('text'), types, 0, 2), nothing)
  assert.deepEqual(canPaste(list({title: 'untyped'}), types, 0, 2), nothing)
})

test('pastedKeys claims the last keys a paste appended, never a member, an upload or more than it pasted', () => {
  const known = ['a', 'm1', 'b', 'm2']
  const level = (...added: string[]) => [...tree(), ...added.map((key) => image(key))]
  assert.deepEqual(pastedKeys(level('p1', 'p2'), known, 2), ['p1', 'p2'])
  // Nothing landed yet, or Sanity wrote nothing: no member that was there is ever claimed.
  assert.deepEqual(pastedKeys(tree(), known, 2), [])
  // Sanity dropped a part: what it kept, never an older member to make the count.
  assert.deepEqual(pastedKeys(level('p1'), known, 3), ['p1'])
  // A member that came in while the paste was read (a collaborator's insert) sits before what was appended.
  assert.deepEqual(pastedKeys(level('other', 'p1', 'p2'), known, 2), ['p1', 'p2'])
  // An upload of the Finder that landed meanwhile is not the paste, wherever it sits.
  const upload = (key: string) => key.startsWith('up')
  assert.deepEqual(pastedKeys(level('p1', 'up1', 'p2', 'up2'), known, 2, upload), ['p1', 'p2'])
  assert.deepEqual(pastedKeys(level('up1'), known, 1, upload), [])
  // A second paste was read before the first one landed: the keys the first one claimed are known to it.
  const both = level('p1', 'p2', 'q1', 'q2')
  const first = pastedKeys(level('p1', 'p2'), known, 2)
  assert.deepEqual(pastedKeys(both, [...known, ...first], 2), ['q1', 'q2'])
  assert.deepEqual(pastedKeys(level('p1'), known, 0), [])
})

test('placePasted moves what a paste appended right after the selection and frees its slugs', () => {
  const pasted = [...tree(), image('p1'), {...folder('p2'), slug: {_type: 'slug', current: 'a'}}, image('p3')]
  const keys3 = ['p1', 'p2', 'p3']
  const place = (arrangement: Arrangement, after: string[] = []) =>
    itemsAt(apply(pasted, placePasted(pasted, [], keys3, arrangement, after)), [])!
  assert.deepEqual(keys(place('mixed', ['a', 'm1'])), ['a', 'm1', 'p1', 'p2', 'p3', 'b', 'm2'])
  assert.deepEqual(keys(place('foldersFirst', ['m1'])), ['a', 'm1', 'p1', 'p3', 'b', 'p2', 'm2'])
  // Without a selection the list stays at the end; only the clashing slug is written.
  const end = place('mixed')
  assert.deepEqual(keys(end), ['a', 'm1', 'b', 'm2', 'p1', 'p2', 'p3'])
  assert.deepEqual((end[5] as Folder).slug, {_type: 'slug', current: 'a-2'})
  assert.equal(assetRef(end[4]), 'image-p1-1x1-png')
  // Nothing to change: already in place with free slugs, nothing pasted, a level that is gone.
  const fine = [...tree(), image('p1'), folder('p2')]
  assert.deepEqual(placePasted(fine, [], ['p1', 'p2'], 'mixed'), [])
  assert.deepEqual(placePasted(fine, [], ['p1', 'p2'], 'mixed', ['m2']), [])
  assert.deepEqual(placePasted(tree(), [], [], 'mixed', ['a']), [])
  assert.deepEqual(placePasted(fine, ['gone'], ['p1'], 'mixed', ['a']), [])
  // A nested level.
  const inside = apply(tree(), addMembers(tree(), ['a'], [image('p1')], 'mixed'))
  assert.deepEqual(at(apply(inside, placePasted(inside, ['a'], ['p1'], 'mixed', ['a1'])), ['a']), [
    'a1',
    'p1',
    'm3',
    'a2',
  ])
})

test('placePasted frees the slugs of a second paste among the copies of the first', () => {
  const copy = (key: string) => ({...folder(key), slug: {_type: 'slug', current: 'a'}})
  const one = [...tree(), copy('p1')]
  const first = apply(one, placePasted(one, [], ['p1'], 'mixed', ['a'])) as Keyed[]
  const two = [...first, copy('q1')]
  const second = itemsAt(apply(two, placePasted(two, [], ['q1'], 'mixed', ['a'])), [])!
  assert.deepEqual(keys(second), ['a', 'q1', 'p1', 'm1', 'b', 'm2'])
  assert.deepEqual(
    second.filter(isFolder).map((item) => item.slug?.current),
    ['a', 'a-3', 'a-2', 'b'],
  )
})

test('existingLevel is the deepest level of a path that still exists', () => {
  assert.deepEqual(existingLevel(tree(), ['a', 'a1']), ['a', 'a1'])
  assert.deepEqual(existingLevel(tree(), ['a', 'gone', 'deeper']), ['a'])
  assert.deepEqual(existingLevel(tree(), ['gone']), [])
  assert.deepEqual(existingLevel(tree(), ['m1']), [])
  assert.deepEqual(existingLevel(undefined, ['a']), [])
  assert.deepEqual(existingLevel(tree(), []), [])
})

test('addMembers keeps the files of one drop together: after the last one landed, else before their tile', () => {
  const land = (root: unknown, key: string, arrangement: Arrangement, after?: string, before?: string) =>
    apply(root, addMembers(root, [], [image(key)], arrangement, after ? [after] : [], before))
  for (const arrangement of ['mixed', 'foldersFirst'] as const) {
    const first = land(tree(), 'N1', arrangement, undefined, 'm2')
    assert.deepEqual(at(first), ['a', 'm1', 'b', 'N1', 'm2'])
    // The tile they were dropped before is deleted between two landings.
    const gone = apply(first, removeOps([], ['m2']))
    assert.deepEqual(at(land(gone, 'N2', arrangement, 'N1', 'm2')), ['a', 'm1', 'b', 'N1', 'N2'])
    assert.deepEqual(at(land(first, 'N2', arrangement, 'N1', 'm2')), ['a', 'm1', 'b', 'N1', 'N2', 'm2'])
  }
  // The first file is gone too: the next one falls back on the tile, then on the end of the group.
  assert.deepEqual(at(land(tree(), 'N2', 'mixed', 'gone', 'b')), ['a', 'm1', 'N2', 'b', 'm2'])
  assert.deepEqual(at(land(tree(), 'N2', 'mixed', 'gone', 'gone')), ['a', 'm1', 'b', 'm2', 'N2'])
  // One landed above its tile in the same order stays put when the tile is deleted first.
  const before = removeOps([], ['b'])
  const moved = land(apply(land(tree(), 'N1', 'mixed', undefined, 'b'), before), 'N2', 'mixed', 'N1', 'b')
  assert.deepEqual(at(moved), ['a', 'm1', 'N1', 'N2', 'm2'])
})
