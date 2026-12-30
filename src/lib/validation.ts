import {capitalize, summary} from './finder.ts'
import {FOLDER_TYPE} from './tree.ts'

const LEVELS = ['error', 'warning', 'info'] as const

export type Tone = (typeof LEVELS)[number]

/** A validation marker as Sanity's form state holds it on the node of its exact path. */
export type Marker = {level: Tone; message: string}

/** What the walk reads of a Sanity form node. */
export type FormNode = {
  validation?: Marker[]
  value?: unknown
  path?: unknown[]
  schemaType?: {title?: string}
  members?: FormMember[]
  /** An object's fields whatever group is selected: `members` drops the others. */
  _allMembers?: FormMember[]
}

/** What the walk reads of a member: an array item, a field, a fieldset; an error member holds no node. */
export type FormMember = {
  kind: string
  name?: string
  item?: FormNode
  field?: FormNode
  fieldSet?: {members: FormMember[]}
}

const membersOf = (node: FormNode | undefined): FormMember[] =>
  (node?._allMembers ?? node?.members ?? []).flatMap((member) =>
    member.kind === 'fieldSet' ? (member.fieldSet?.members ?? []) : [member],
  )

const typeOf = (node: FormNode) => (node.value as {_type?: unknown} | undefined)?._type
const keyOf = (node: FormNode) => (node.value as {_key?: unknown} | undefined)?._key

const itemsOf = (members: FormMember[]): FormNode[] => members.flatMap((member) => member.item ?? [])

/** The item nodes a folder holds: the members of its `items` field. */
const contentOf = (folder: FormNode | undefined): FormNode[] =>
  itemsOf(membersOf(folder).find((member) => member.name === 'items')?.field?.members ?? [])

/** The form nodes of a level's items by key, from the field's own members down each folder of `level`. */
export function nodesAt(members: FormMember[] = [], level: string[]): Map<string, FormNode> {
  let nodes = itemsOf(members)
  for (const key of level) nodes = contentOf(nodes.find((node) => keyOf(node) === key))
  return new Map(nodes.map((node) => [String(keyOf(node)), node]))
}

const isFolderNode = (node: FormNode) => typeOf(node) === FOLDER_TYPE

/**
 * Every marker of a node and under it; one found under a field is named by that field's title.
 * A folder's items are other tiles: of its `items` field only the array's own markers are the folder's.
 */
function markersOf(node: FormNode, label = '', deep = true): Marker[] {
  const own = (node.validation ?? []).map(({level, message}) => ({
    level,
    message: label ? `${label}: ${message}` : message,
  }))
  if (!deep) return own
  const folder = isFolderNode(node)
  return [
    ...own,
    ...membersOf(node).flatMap((member) => {
      const child = member.item ?? member.field
      const title = label || (member.field?.schemaType?.title ?? '')
      return child ? markersOf(child, title, !(folder && member.name === 'items')) : []
    }),
  ]
}

/** The invalid items under a folder, at any depth, each with its worst level. */
function invalidInside(folder: FormNode): {level: Tone; folder: boolean}[] {
  return contentOf(folder).flatMap((node) => {
    const level = toneOf(markersOf(node))
    const own = level ? [{level, folder: isFolderNode(node)}] : []
    return isFolderNode(node) ? [...own, ...invalidInside(node)] : own
  })
}

const ONE = {error: 'has an error', warning: 'has a warning', info: 'has a note'}
const MANY = {error: 'have errors', warning: 'have warnings', info: 'have notes'}

/**
 * What a tile says of its item: its own markers, then for a folder one line per level counting the invalid
 * items it holds (`1 section, 2 items inside have errors`). No rule is run: the form state is read.
 */
export function tileMarkers(node: FormNode | undefined, folderWord = 'folder'): Marker[] {
  if (!node) return []
  const inside = isFolderNode(node) ? invalidInside(node) : []
  return [
    ...markersOf(node),
    ...LEVELS.flatMap((level) => {
      const found = inside.filter((entry) => entry.level === level)
      const folders = found.filter((entry) => entry.folder).length
      const counted = summary(folders, found.length - folders, '', folderWord)
      const message = `${counted} inside ${(found.length === 1 ? ONE : MANY)[level]}`
      return found.length ? [{level, message}] : []
    }),
  ]
}

/** The worst level of the markers, or null without any. */
export const toneOf = (markers: Marker[]): Tone | null =>
  LEVELS.find((level) => markers.some((marker) => marker.level === level)) ?? null

/** The markers in one sentence each, for an accessible description. */
export const describeMarkers = (markers: Marker[]) =>
  markers.map((marker) => `${capitalize(marker.level)}: ${marker.message}`).join('. ')
