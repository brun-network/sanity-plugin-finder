import assert from 'node:assert/strict'
import test from 'node:test'

import {
  assetBatches,
  capitalize,
  clipboardPayload,
  dropIndex,
  emptyHint,
  formatBytes,
  inOrder,
  insertSearch,
  insertSections,
  nudgeTarget,
  onEdge,
  renamedFile,
  renameTarget,
  shiftBlock,
  splitName,
  summary,
  viewKey,
  viewOf,
  wordsOf,
} from '../src/lib/finder.ts'

const items = (...keys: string[]) => keys.map((_key) => ({_key}))

test('nudgeTarget moves one place or one row and stops at the edges', () => {
  assert.equal(nudgeTarget(0, 5, 3, 'ArrowRight'), 1)
  assert.equal(nudgeTarget(0, 5, 3, 'ArrowLeft'), null)
  assert.equal(nudgeTarget(1, 5, 3, 'ArrowDown'), 4)
  assert.equal(nudgeTarget(2, 5, 3, 'ArrowDown'), 4)
  assert.equal(nudgeTarget(4, 5, 3, 'ArrowDown'), null)
  assert.equal(nudgeTarget(4, 5, 3, 'ArrowUp'), 1)
})

test('shiftBlock moves a selection as a block and keeps its gaps', () => {
  assert.deepEqual(shiftBlock(['a', 'b', 'c', 'd'], ['a', 'c'], 1), ['b', 'a', 'd', 'c'])
  assert.equal(shiftBlock(['a', 'b', 'c'], ['a', 'c'], 1), null)
  assert.equal(shiftBlock(['a', 'b'], [], 1), null)
})

test('dropIndex reads the place of a drop from the pointer, across a row of tiles then down the rows', () => {
  // 3 columns of 100 x 100 from (50, 50), gaps 12 across and 24 down, 5 tiles.
  const tiles = [0, 1, 2, 3, 4].map((index) => ({
    left: 50 + (index % 3) * 112,
    top: 50 + Math.floor(index / 3) * 124,
    width: 100,
    height: 100,
  }))
  assert.equal(dropIndex(tiles, 60, 60, false), 0)
  assert.equal(dropIndex(tiles, 140, 60, false), 1)
  assert.equal(dropIndex(tiles, 180, 100, false), 1)
  assert.equal(dropIndex(tiles, 230, 100, false), 2)
  // The gap between two tiles, the gap between two rows, the empty end of the last row.
  assert.equal(dropIndex(tiles, 155, 100, false), 1)
  assert.equal(dropIndex(tiles, 300, 160, false), 3)
  assert.equal(dropIndex(tiles, 60, 200, false), 3)
  assert.equal(dropIndex(tiles, 350, 200, false), 5)
  // Outside the tiles there is no place: the files go to the end.
  assert.equal(dropIndex(tiles, 0, 0, false), null)
  assert.equal(dropIndex(tiles, 60, 300, false), null)
  assert.equal(dropIndex([], 60, 60, false), null)
})

test('dropIndex reads a list by the half of the row under the pointer', () => {
  const rows = [0, 1, 2].map((index) => ({left: 50, top: 50 + index * 46, width: 400, height: 44}))
  assert.equal(dropIndex(rows, 400, 60, true), 0)
  assert.equal(dropIndex(rows, 60, 80, true), 1)
  assert.equal(dropIndex(rows, 60, 100, true), 1)
  assert.equal(dropIndex(rows, 60, 130, true), 2)
  assert.equal(dropIndex(rows, 60, 185, true), 3)
  assert.equal(dropIndex(rows, 0, 0, true), null)
})

test('onEdge is the outer quarters of a slot, never its middle nor outside it', () => {
  assert.equal(onEdge(100, 40, 105), true)
  assert.equal(onEdge(100, 40, 135), true)
  assert.equal(onEdge(100, 40, 120), false)
  assert.equal(onEdge(100, 40, 0), false)
  assert.equal(onEdge(100, 40, 200), false)
})

test('inOrder sorts by keys or refuses a different set', () => {
  assert.deepEqual(inOrder(items('a', 'b'), ['b', 'a']), items('b', 'a'))
  assert.equal(inOrder(items('a', 'b'), ['a', 'c']), null)
  assert.equal(inOrder(items('a', 'b'), ['a']), null)
})

test('splitName and renamedFile keep the extension out of the field', () => {
  assert.deepEqual(splitName('shot.final.JPG'), {base: 'shot.final', extension: '.JPG'})
  assert.deepEqual(splitName('.env'), {base: '.env', extension: ''})
  assert.equal(renamedFile('shot.jpg', ' cover '), 'cover.jpg')
  assert.equal(renamedFile('shot.jpg', 'cover.jpg'), 'cover.jpg')
  assert.equal(renamedFile('shot.jpg', 'shot'), null)
  assert.equal(renamedFile('shot.jpg', '  '), null)
  assert.equal(renamedFile('clip', 'reel'), 'reel')
})

test('assetBatches keeps the batches that still hold a wanted id', () => {
  const first = assetBatches([], ['a', 'b', 'c'], 2)
  assert.deepEqual(first, [['a', 'b'], ['c']])
  const second = assetBatches(first, ['a', 'b', 'c', 'd', 'e'], 2)
  assert.equal(second[0], first[0])
  assert.deepEqual(second, [['a', 'b'], ['c', 'd'], ['e']])
  assert.deepEqual(assetBatches(second, ['e'], 2), [['e']])
})

test('summary and formatBytes', () => {
  assert.equal(summary(3, 1, 'Empty'), '3 folders, 1 item')
  assert.equal(summary(0, 2, 'Empty'), '2 items')
  assert.equal(summary(0, 0, 'Empty'), 'Empty')
  assert.equal(formatBytes(512), '512 B')
  assert.equal(formatBytes(1_500_000), '1.5 MB')
})

test('the labels follow the field: its folder word, and items once it holds modules', () => {
  assert.deepEqual(wordsOf(), {folder: 'folder', content: 'media'})
  assert.deepEqual(wordsOf('section', true), {folder: 'section', content: 'items'})
  assert.deepEqual(wordsOf('slide'), {folder: 'slide', content: 'media'})
  assert.equal(summary(3, 1, 'Empty', 'section'), '3 sections, 1 item')
  assert.equal(summary(1, 0, 'Empty', 'slide'), '1 slide')
  // The group headings of a grouped level.
  assert.deepEqual([capitalize('folders'), capitalize(wordsOf().content)], ['Folders', 'Media'])
  assert.deepEqual(
    [capitalize('sections'), capitalize(wordsOf('section', true).content)],
    ['Sections', 'Items'],
  )
})

test('emptyHint names every way to fill an empty level: files, Add, a new folder', () => {
  const media = {media: true, modules: false}
  const both = {media: true, modules: true}
  const modules = {media: false, modules: true}
  // A field of media only keeps its words.
  assert.equal(emptyHint(media, false, 'New folder'), 'Drop files here, or use New folder.')
  assert.equal(emptyHint(media, false, null), 'Drop files here.')
  assert.equal(emptyHint(media, true, 'New folder'), 'Use Upload, or use New folder.')
  assert.equal(emptyHint(media, true, null), 'Use Upload.')
  assert.equal(emptyHint(both, false, 'New section'), 'Drop files here, or use Add or New section.')
  assert.equal(emptyHint(both, true, 'New section'), 'Use Upload, or use Add or New section.')
  assert.equal(emptyHint(both, false, null), 'Drop files here, or use Add.')
  assert.equal(emptyHint(modules, true, 'New folder'), 'Use Add or New folder.')
  // A level at maxDepth of a field without media still says how to fill it.
  assert.equal(emptyHint(modules, false, null), 'Use Add.')
  assert.equal(emptyHint({media: false, modules: false}, false, null), '')
})

test('insertSearch follows Sanity: on demand, or past 5 types when auto', () => {
  assert.equal(insertSearch(5), false)
  assert.equal(insertSearch(6), true)
  assert.equal(insertSearch(6, 'auto'), true)
  assert.equal(insertSearch(2, true), true)
  assert.equal(insertSearch(9, false), false)
})

test('insertSections lists the types under the declared groups, and what a search keeps', () => {
  const types = [
    {name: 'hero', title: 'Hero'},
    {name: 'text', title: 'Text'},
    {name: 'carousel', title: 'Carousel'},
    {name: 'rawThing'},
  ]
  const names = (sections: {title: string | null; types: {name: string}[]}[]) =>
    sections.map((section) => [section.title, ...section.types.map((type) => type.name)])
  assert.deepEqual(names(insertSections(types)), [[null, 'hero', 'text', 'carousel', 'rawThing']])
  const groups = [
    {name: 'intro', title: 'Intro', of: ['text', 'hero']},
    // A type the menu does not list (a media, a typo) is ignored, and a group left empty is dropped.
    {name: 'media', of: ['carousel', 'image']},
    {name: 'empty', of: ['image']},
    {name: 'bare'},
  ]
  assert.deepEqual(names(insertSections(types, groups)), [
    ['Intro', 'hero', 'text'],
    ['Media', 'carousel'],
    // Named in no group: still listed, last and untitled.
    [null, 'rawThing'],
  ])
  // The title is searched whatever its case, the name only when the type has no title.
  assert.deepEqual(names(insertSections(types, groups, ' TEX ')), [['Intro', 'text']])
  assert.deepEqual(names(insertSections(types, groups, 'raw')), [[null, 'rawThing']])
  assert.deepEqual(names(insertSections(types, [], 'ro')), [[null, 'hero', 'carousel']])
  assert.deepEqual(insertSections(types, groups, 'nothing'), [])
  // A type named by two groups shows in both.
  assert.deepEqual(
    names(
      insertSections(types, [
        {name: 'a', of: ['hero']},
        {name: 'b', of: ['hero']},
      ]),
    ),
    [
      ['A', 'hero'],
      ['B', 'hero'],
      [null, 'text', 'carousel', 'rawThing'],
    ],
  )
})

test('viewOf keeps the stored view while the field allows it, else opens the first allowed', () => {
  assert.equal(viewOf(null, ['list', 'tiles']), 'list')
  assert.equal(viewOf('tiles', ['list', 'tiles']), 'tiles')
  assert.equal(viewOf('list', ['tiles']), 'tiles')
  assert.equal(viewOf('columns', ['tiles', 'list']), 'tiles')
  assert.equal(viewOf('list'), 'tiles')
  assert.equal(viewOf(null, []), 'tiles')
})

test('viewKey names a field by its path, without the keys of the items on the way', () => {
  assert.equal(viewKey(['gallery']), 'finder:view:gallery')
  assert.equal(viewKey(['section', 'gallery']), 'finder:view:section.gallery')
  assert.equal(viewKey(['pages', {_key: 'a1'}, 'modules']), 'finder:view:pages.modules')
})

const JSON_TYPES: Record<string, string> = {object: 'object', number: 'number'}

/** A field as Sanity compiles it: its type derives from the core type its `type` names. */
const field = (name: string, type = 'string', extra: Record<string, unknown> = {}) => ({
  name,
  type: {name: type, jsonType: JSON_TYPES[type] ?? 'string', type: {name: type}, ...extra},
})
const moduleType = (title: unknown, ...fields: ReturnType<typeof field>[]) => ({
  fields,
  preview: {select: {title}},
})

test('renameTarget: a media renames its asset, a module the plain string field its preview title names', () => {
  const hero = moduleType('heading', field('heading'), field('image', 'object'))
  assert.equal(renameTarget(moduleType('filename', field('asset', 'object')), undefined, true), 'asset')
  assert.deepEqual(renameTarget(hero, undefined, false), {field: 'heading', multiline: false})
  // A named string type is still a string.
  const alias = {name: 'shortText', jsonType: 'string', type: {name: 'shortText', type: {name: 'string'}}}
  assert.deepEqual(renameTarget({fields: [{name: 'title', type: alias}]}, 'title', false), {
    field: 'title',
    multiline: false,
  })
  assert.deepEqual(
    renameTarget(
      {fields: [{name: 'title', type: alias}], preview: {select: {title: 'title'}}},
      undefined,
      false,
    ),
    {field: 'title', multiline: false},
  )
  // A title read through a reference, an asset or an array is no field of the member.
  for (const title of ['author.name', 'image.asset.url', 'tags[0]', 'author->name', undefined, 3])
    assert.equal(renameTarget(moduleType(title, field('author', 'object')), undefined, false), null)
  // The title names a field that is not a string, or that the type does not declare.
  assert.equal(renameTarget(moduleType('count', field('count', 'number')), undefined, false), null)
  assert.equal(renameTarget(moduleType('title'), undefined, false), null)
  assert.equal(renameTarget(undefined, undefined, false), null)
  assert.equal(renameTarget({}, undefined, false), null)
})

test('renameTarget: a guess never takes a text, a date, a url, a list of choices, a read-only or hidden field', () => {
  const guessed = (...fields: ReturnType<typeof field>[]) =>
    renameTarget(moduleType('title', ...fields), undefined, false)
  for (const type of ['text', 'date', 'datetime', 'url', 'email'])
    assert.equal(guessed(field('title', type)), null)
  assert.equal(guessed(field('title', 'string', {options: {list: ['a', 'b']}})), null)
  assert.equal(guessed(field('title', 'string', {readOnly: true})), null)
  assert.equal(guessed(field('title', 'string', {readOnly: () => true})), null)
  assert.equal(guessed(field('title', 'string', {hidden: true})), null)
  assert.deepEqual(guessed(field('title', 'string', {options: {}, readOnly: false})), {
    field: 'title',
    multiline: false,
  })
})

test('renameTarget: the field option names a field stored as a string, a text keeping its lines, or turns rename off', () => {
  const contact = moduleType(
    'title',
    field('title'),
    field('email'),
    field('age', 'number'),
    field('bio', 'text'),
  )
  assert.equal(renameTarget(contact, false, false), null)
  assert.equal(renameTarget(contact, false, true), null)
  assert.deepEqual(renameTarget(contact, 'email', false), {field: 'email', multiline: false})
  assert.deepEqual(renameTarget(contact, 'bio', false), {field: 'bio', multiline: true})
  // The project names it: a date or a list of choices then takes the typed text.
  assert.deepEqual(renameTarget(moduleType('title', field('day', 'date')), 'day', false), {
    field: 'day',
    multiline: false,
  })
  // Also on a media: its field is renamed instead of its asset.
  assert.deepEqual(renameTarget(contact, 'email', true), {field: 'email', multiline: false})
  assert.equal(renameTarget(contact, 'age', false), null)
  assert.equal(renameTarget(contact, 'missing', false), null)
})

test("clipboardPayload reads Sanity's clipboard item from its own type, else from the copy in the HTML", () => {
  const payload = {
    type: 'sanityClipboardItem',
    patchType: 'append',
    value: [{_type: 'image', title: 'Été ☀'}],
  }
  const json = JSON.stringify(payload)
  const base64 = Buffer.from(json, 'utf8').toString('base64')
  assert.deepEqual(clipboardPayload(json, null), payload)
  assert.deepEqual(
    clipboardPayload(null, `<div data-sanity-clipboard-base64="${base64}"><p>x</p></div>`),
    payload,
  )
  assert.deepEqual(
    clipboardPayload(null, `<meta charset='utf-8'><div data-sanity-clipboard-base64='${base64}'>`),
    payload,
  )
  assert.equal(clipboardPayload(null, '<p>plain</p>'), null)
  assert.equal(clipboardPayload(null, '<div data-sanity-clipboard-base64="%%%">'), null)
  assert.equal(clipboardPayload('{broken', null), null)
  assert.equal(clipboardPayload(null, null), null)
})
