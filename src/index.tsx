import {definePlugin, isArrayOfObjectsSchemaType} from 'sanity'
import type {ArrayOfObjectsInputProps} from 'sanity'

import {Finder} from './components/finder.tsx'
import type {FinderPluginOptions} from './components/finder.tsx'
import {folderTemplates, LIST_FOLDER_TYPE, listFolderType, orderedTypes} from './list/fields.ts'

export {defineFinderField} from './define-finder-field.ts'
export {FOLDER_TYPE as FINDER_FOLDER_TYPE} from './lib/tree.ts'
export {FOLDER_FIELD, finderListFields, finderListOrdering, LIST_FOLDER_TYPE} from './list/fields.ts'
export {RANK_FIELD} from './list/rank.ts'
export {finderList} from './list/structure.ts'
export type {
  FinderArrangement,
  FinderFieldOptions,
  FinderRename,
  FinderRenameTarget,
} from './define-finder-field.ts'
export type {FinderFolder, FinderMember, FinderPluginOptions, FinderUpload} from './components/finder.tsx'
export type {FinderListFieldsOptions} from './list/fields.ts'
export type {
  FinderListComponents,
  FinderListFolderProps,
  FinderListItemProps,
  FinderListOptions,
} from './list/structure.ts'

/** Renders every field made by `defineFinderField` as a Finder, and registers the folders of the lists (see README.md). */
export const finder = definePlugin<FinderPluginOptions | void>((options) => ({
  name: 'finder',
  schema: {
    types: [listFolderType],
    templates: (templates, {schema}) => [...templates, ...folderTemplates(orderedTypes(schema))],
  },
  document: {
    // A folder is made in its list only: it would have no place anywhere else.
    newDocumentOptions: (items) => items.filter(({templateId}) => templateId !== LIST_FOLDER_TYPE),
  },
  form: {
    components: {
      input: (props) =>
        isArrayOfObjectsSchemaType(props.schemaType) && props.schemaType.options?.finder ? (
          <Finder {...(props as ArrayOfObjectsInputProps)} options={options ?? {}} />
        ) : (
          props.renderDefault(props)
        ),
    },
  },
}))
