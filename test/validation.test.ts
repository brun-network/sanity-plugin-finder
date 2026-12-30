import assert from 'node:assert/strict'
import test from 'node:test'

import {describeMarkers, nodesAt, tileMarkers, toneOf} from '../src/lib/validation.ts'
import type {FormMember, FormNode, Marker} from '../src/lib/validation.ts'

const error = (message: string): Marker => ({level: 'error', message})
const warning = (message: string): Marker => ({level: 'warning', message})
const info = (message: string): Marker => ({level: 'info', message})

const field = (name: string, node: FormNode = {}): FormMember => ({
  kind: 'field',
  name,
  field: {schemaType: {title: name.charAt(0).toUpperCase() + name.slice(1)}, ...node},
})
const item = (key: string, type: string, node: FormNode = {}): FormMember => ({
  kind: 'item',
  item: {value: {_key: key, _type: type}, ...node},
})
const member = (key: string, ...members: FormMember[]) => item(key, 'heroModule', {members})
const folder = (key: string, items: FormMember[], validation: Marker[] = []) =>
  item(key, 'finderFolder', {
    validation,
    members: [field('title'), field('slug'), field('items', {members: items})],
  })

test('nodesAt gives the nodes of a level by key, through the items of each folder', () => {
  const root: FormMember[] = [
    member('m1'),
    folder('f1', [member('a1'), folder('f2', [member('b1')])]),
    {kind: 'error'},
  ]
  assert.deepEqual([...nodesAt(root, []).keys()], ['m1', 'f1'])
  assert.deepEqual([...nodesAt(root, ['f1']).keys()], ['a1', 'f2'])
  assert.deepEqual([...nodesAt(root, ['f1', 'f2']).keys()], ['b1'])
  assert.equal(
    nodesAt(root, ['f1', 'f2']).get('b1'),
    root[1]!.item!.members![2]!.field!.members![1]!.item!.members![2]!.field!.members![0]!.item,
  )
  assert.deepEqual([...nodesAt(root, ['gone']).keys()], [])
  assert.deepEqual([...nodesAt(undefined, []).keys()], [])
})

test('tileMarkers reads a member: its own markers, then its fields named by their title', () => {
  const hero = member(
    'h1',
    field('heading', {validation: [error('Required')]}),
    field('image', {members: [field('asset', {validation: [warning('Pick an image')]})]}),
  ).item!
  assert.deepEqual(tileMarkers({...hero, validation: [info('Check this')]}), [
    info('Check this'),
    error('Heading: Required'),
    warning('Image: Pick an image'),
  ])
  assert.deepEqual(tileMarkers(member('h2', field('heading')).item), [])
  // An upload on its way, or a member Sanity could not prepare, has no node.
  assert.deepEqual(tileMarkers(undefined), [])
})

test('tileMarkers reads the fields a group hides, the fieldsets, and skips what has no node', () => {
  const node: FormNode = {
    members: [field('shown')],
    _allMembers: [
      field('shown'),
      field('hidden', {validation: [error('Required')]}),
      {
        kind: 'fieldSet',
        fieldSet: {members: [field('inSet', {validation: [warning('Too long')]}), {kind: 'error'}]},
      },
      {kind: 'error'},
      {kind: 'decoration'},
    ],
  }
  assert.deepEqual(tileMarkers(node), [error('Hidden: Required'), warning('InSet: Too long')])
})

test('tileMarkers reads the array items of a member under the field that holds them', () => {
  const carousel = member(
    'c1',
    field('slides', {members: [member('s1', field('alt', {validation: [error('Required')]}))]}),
  )
  assert.deepEqual(tileMarkers(carousel.item), [error('Slides: Required')])
})

test('tileMarkers sums up what a folder holds, after its own markers', () => {
  const heroless = () => field('heading', {validation: [error('Required')]})
  const slide = folder(
    'f1',
    [member('a1'), member('a2', heroless()), member('a3', heroless())],
    [error('A slide holds at most 2 items')],
  ).item
  assert.deepEqual(tileMarkers(slide, 'slide'), [
    error('A slide holds at most 2 items'),
    error('2 items inside have errors'),
  ])
  assert.deepEqual(tileMarkers(folder('f1', [member('a1', heroless())]).item), [
    error('1 item inside has an error'),
  ])
  assert.deepEqual(tileMarkers(folder('f1', [member('a1')]).item), [])
})

test('tileMarkers counts every invalid item below a folder once, by its worst tone, folders by their word', () => {
  const section = folder('f1', [
    member('a1', field('heading', {validation: [warning('Short'), error('Required')]})),
    member('a2', field('heading', {validation: [warning('Short')]})),
    member('a3', field('heading', {validation: [info('Nice')]})),
    folder('f2', [member('b1', field('heading', {validation: [error('Required')]}))], [error('Too many')]),
    folder('f3', [member('c1', field('heading', {validation: [warning('Short')]}))]),
  ]).item
  assert.deepEqual(tileMarkers(section, 'section'), [
    error('1 section, 2 items inside have errors'),
    warning('2 items inside have warnings'),
    info('1 item inside has a note'),
  ])
})

test("tileMarkers keeps a folder's own fields as its own markers", () => {
  const node = item('f1', 'finderFolder', {
    members: [
      field('title', {validation: [error('Required')]}),
      field('items', {validation: [warning('At least one')], members: [member('a1')]}),
    ],
  }).item
  assert.deepEqual(tileMarkers(node), [error('Title: Required'), warning('Items: At least one')])
})

test('toneOf is the worst level, and describeMarkers says each one', () => {
  assert.equal(toneOf([info('a'), warning('b'), error('c')]), 'error')
  assert.equal(toneOf([info('a'), warning('b')]), 'warning')
  assert.equal(toneOf([info('a')]), 'info')
  assert.equal(toneOf([]), null)
  assert.equal(
    describeMarkers([error('A slide holds at most 2 items'), warning('1 item inside has a warning')]),
    'Error: A slide holds at most 2 items. Warning: 1 item inside has a warning',
  )
  assert.equal(describeMarkers([]), '')
})
