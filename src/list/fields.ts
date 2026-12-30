import {defineField, defineType} from 'sanity'
import type {
  FieldDefinition,
  Schema,
  FieldDefinitionBase,
  SortOrdering,
  StringDefinition,
  Template,
} from 'sanity'

import {newRank, RANK_FIELD} from './rank.ts'

/** The `_type` of the documents that hold the folders of a list. */
export const LIST_FOLDER_TYPE = 'finder.folder'

/** The hidden field that says which folder holds a document. */
export const FOLDER_FIELD = 'orderFolder'

export const API_VERSION = 'v2025-06-27'

export type FinderListFieldsOptions = Partial<Omit<StringDefinition, 'name' | 'type' | 'initialValue'>> &
  Pick<FieldDefinitionBase, 'group' | 'fieldset'> & {
    /** The document type the fields are added to. */
    type: string
    /** Where a new document goes in its level. */
    newDocuments?: 'first' | 'last'
  }

/** The two hidden fields a document needs to be ordered and put in folders by `finderList`. */
export function finderListFields({
  type,
  newDocuments = 'last',
  ...field
}: FinderListFieldsOptions): FieldDefinition[] {
  if (!type) throw new Error("finderListFields needs the document type: finderListFields({type: 'project'})")
  const {title, description, ...rest} = {hidden: true, readOnly: true, ...field}
  return [
    defineField({
      title: title ?? 'Order',
      description,
      ...rest,
      name: RANK_FIELD,
      type: 'string',
      initialValue: async (_, {getClient}) => {
        const side = newDocuments === 'first' ? 'asc' : 'desc'
        const edge: unknown = await getClient({apiVersion: API_VERSION}).fetch(
          `*[_type in $types && defined(${RANK_FIELD})] | order(${RANK_FIELD} ${side})[0].${RANK_FIELD}`,
          {types: [type, LIST_FOLDER_TYPE]},
          {perspective: 'raw', tag: 'finder.new-rank'},
        )
        return newRank(edge, newDocuments)
      },
    }),
    defineField({
      hidden: rest.hidden,
      readOnly: rest.readOnly,
      group: rest.group,
      fieldset: rest.fieldset,
      name: FOLDER_FIELD,
      title: 'Folder',
      type: 'reference',
      to: [{type: LIST_FOLDER_TYPE}],
      weak: true,
    }),
  ]
}

/** Sorts Sanity's own lists of the type by the Finder's order, for `orderings` of the document type. */
export const finderListOrdering: SortOrdering = {
  name: 'finder',
  title: 'Finder order',
  by: [{field: RANK_FIELD, direction: 'asc'}],
}

/** The folders of the lists: written by the Finder only, so the form is read only. */
export const listFolderType = defineType({
  name: LIST_FOLDER_TYPE,
  title: 'Folder',
  type: 'document',
  readOnly: true,
  fields: [
    defineField({name: 'title', title: 'Title', type: 'string'}),
    defineField({name: 'slug', title: 'Slug', type: 'slug'}),
    defineField({name: 'documentType', title: 'Type of its documents', type: 'string'}),
    defineField({name: RANK_FIELD, title: 'Order', type: 'string'}),
    defineField({
      name: 'parent',
      title: 'Parent folder',
      type: 'reference',
      to: [{type: LIST_FOLDER_TYPE}],
      weak: true,
    }),
  ],
})

/** The template that opens a new document of `type` inside a folder. */
export const folderTemplateId = (type: string) => `finder-list-${type}`

export const folderReference = (id: string) => ({_type: 'reference', _ref: id, _weak: true})

/** One template per type that has the fields. It takes a parameter, so no "New document" menu lists it. */
export const folderTemplates = (types: string[]): Template[] =>
  types.map((type) => ({
    id: folderTemplateId(type),
    title: 'In a folder',
    schemaType: type,
    parameters: [{name: 'folder', title: 'Folder', type: 'string'}],
    value: ({folder}: {folder?: string}) => (folder ? {[FOLDER_FIELD]: folderReference(folder)} : {}),
  }))

/** The document types that have the fields of `finderListFields`. */
export const orderedTypes = (schema: Schema): string[] =>
  schema.getTypeNames().filter((name) => {
    const type = schema.get(name)
    // Sanity's own core types are named too, without fields.
    return !!type && 'fields' in type && !!type.fields?.some((field) => field.name === FOLDER_FIELD)
  })
