import {definePlugin, isArrayOfObjectsSchemaType} from 'sanity'
import type {ArrayOfObjectsInputProps} from 'sanity'

import {Finder} from './components/finder.tsx'
import type {FinderPluginOptions} from './components/finder.tsx'

export {defineFinderField} from './define-finder-field.ts'
export {FOLDER_TYPE as FINDER_FOLDER_TYPE} from './lib/tree.ts'
export type {
  FinderArrangement,
  FinderFieldOptions,
  FinderRename,
  FinderRenameTarget,
} from './define-finder-field.ts'
export type {FinderFolder, FinderMember, FinderPluginOptions, FinderUpload} from './components/finder.tsx'

/** Renders every field made by `defineFinderField` as a Finder (see README.md). */
export const finder = definePlugin<FinderPluginOptions | void>((options) => ({
  name: 'finder',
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
