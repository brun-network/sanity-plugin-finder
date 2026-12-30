import {lazy} from 'react'
import type {ComponentType, ReactNode} from 'react'

import type {ConfigContext, SchemaType} from 'sanity'
import type {ListItem, MenuItem, StructureBuilder} from 'sanity/structure'

import type {View} from '../lib/finder.ts'
import type {ListArrangement} from './tree.ts'

/** What a custom picture or item receives. */
export type FinderListItemProps = {
  /** The published id and type, then what the list's `fields` reads. */
  document: {_id: string; _type: string; [field: string]: unknown}
  schemaType: SchemaType
  /** What the schema's `preview` prepares. */
  title: string
  subtitle?: string
  view: View
  selected: boolean
  /** The part of the Finder this component takes the place of. */
  children: ReactNode
}

export type FinderListFolderProps = {
  folder: {_id: string; title: string; slug?: string}
  /** How many documents and folders it holds, one level down. */
  count: number
  view: View
  selected: boolean
  /** Something it accepts is carried over it. */
  target: boolean
  children: ReactNode
}

export type FinderListComponents = {
  /** The picture of a document; its name, its menu and its state stay the Finder's. */
  preview?: ComponentType<FinderListItemProps>
  /** A whole document, name included; the Finder keeps the drag, the selection and the menu. */
  item?: ComponentType<FinderListItemProps>
  /** The drawing of a folder. */
  folder?: ComponentType<FinderListFolderProps>
}

export type FinderListOptions = {
  /** The document type; its schema needs `finderListFields`. */
  type: string
  /** The id of the list in the structure, for two lists of one type. */
  id?: string
  title?: string
  icon?: ComponentType
  /** A GROQ filter that narrows the list, and its params. */
  filter?: string
  params?: Record<string, unknown>
  /** A GROQ projection, without its braces: the fields the custom components read. */
  fields?: string
  /** `false`: no folders. Else the word for one, and how many levels may nest (2 by default). */
  folders?: false | {name?: string; maxDepth?: number}
  /** How folders and documents share a level. */
  arrangement?: ListArrangement
  /** The views the editor may switch between, the first one opens first. */
  views?: View[]
  /** The size of a tile's picture, in pixels at zoom 1. */
  tile?: {width?: number; height?: number}
  components?: FinderListComponents
  /** Added to the menu of the pane. */
  menuItems?: MenuItem[]
  /** `false`: no button to create a document. */
  create?: boolean
}

const FinderListPane = lazy(() => import('./pane.tsx'))

/** A structure item that lists the documents of a type in a Finder: ordered by drag, put in folders. */
export function finderList(
  S: StructureBuilder,
  context: ConfigContext,
  options: FinderListOptions,
): ListItem {
  const {type, icon, create = true} = options
  const schemaType = context.schema.get(type)
  if (!schemaType) throw new Error(`finderList: the schema has no type "${type}"`)
  const id = options.id ?? `finder-${type}`
  const title = options.title ?? schemaType.title ?? type
  const list = S.documentTypeList(type)
    .id(id)
    .title(title)
    .canHandleIntent((_, params) => create && params?.type === type)
    .serialize()
  const item = S.listItem().id(id).title(title).schemaType(type)
  // The list keeps its child resolver, which opens a document, and is drawn by the Finder instead.
  const child = Object.assign(list, {
    __preserveInstance: true,
    key: id,
    type: 'component',
    component: FinderListPane,
    options: {...options, id, title},
    menuItems: options.menuItems ?? [],
    menuItemGroups: [],
  })
  return (icon ? item.icon(icon) : item).child(child).serialize()
}
