import type {ComponentType} from 'react'

import {defineArrayMember, defineField} from 'sanity'
import type {ArrayDefinition, FieldDefinitionBase, ObjectDefinition, SanityClient} from 'sanity'

import {capitalize} from './lib/finder.ts'
import {FOLDER_TYPE} from './lib/tree.ts'
import type {FinderMember} from './components/finder.tsx'
import type {View} from './lib/finder.ts'
import type {Arrangement} from './lib/tree.ts'

export type FinderArrangement = Arrangement

/** A custom rename: `read` gives the name the field opens with, `write` stores the typed one. */
export type FinderRename = {
  read: (member: FinderMember) => string
  /** The member's fields to set (an undefined one is unset); nothing when the name is stored elsewhere. */
  write: (
    name: string,
    context: {member: FinderMember; client: SanityClient},
  ) => Record<string, unknown> | void | Promise<Record<string, unknown> | void>
}

/** What Rename edits on a member type: a string field's name, a custom rename, or `false` (off). */
export type FinderRenameTarget = string | false | FinderRename

export type FinderFieldOptions = {
  maxDepth: number
  arrangement: FinderArrangement
  /** What the field calls a folder in its labels. */
  folder: string
  /** The type names of the media members; absent, the images, or every member with a `useUpload`. */
  media?: string[]
  /** The views the field allows; the first one opens first. */
  views: View[]
  /** The rename target of the member types that declare one, by type name. */
  rename?: Record<string, FinderRenameTarget>
}

declare module 'sanity' {
  interface ArrayOptions {
    /** Set by `defineFinderField`: the plugin's input renders the Finder for this array. */
    finder?: FinderFieldOptions
  }
}

type Members = ArrayDefinition['of']

type FinderFieldProps = Omit<ArrayDefinition, 'type' | 'of'> &
  FieldDefinitionBase & {
    /** The members of every level: any type an array takes. */
    of: Members
    /** The members Upload creates, added to `of`. Left out, they are the images of `of`. */
    media?: Members
    /** Folder levels under the field. */
    maxDepth?: number
    /** How folders and media share a level: a display and insertion rule, never a data constraint. */
    arrangement?: FinderArrangement
    /** The field's word and icon for a folder (`slide`, `section`), and the rules a folder must meet. */
    folder?: {name?: string; icon?: ComponentType; validation?: ObjectDefinition['validation']}
    /** The views the editor may switch between, the first one opens first; one view shows no toggle. */
    views?: View[]
    /** What Rename edits, by member type name; a type left out keeps its default (see README). */
    rename?: Record<string, FinderRenameTarget>
  }

/** An array field edited as a Finder: its members plus `finderFolder` objects nested down to `maxDepth`. */
export function defineFinderField({
  of,
  media,
  maxDepth = 2,
  arrangement = 'foldersFirst',
  folder: {name: folder = 'folder', icon, validation} = {},
  views = ['tiles'],
  rename,
  ...field
}: FinderFieldProps) {
  const members = [...of, ...(media ?? [])]
  // Unrolled, not a recursive named type: each field has its own members and depth.
  const level = (depth: number): Members =>
    depth >= maxDepth
      ? members
      : [
          ...members,
          defineArrayMember({
            type: 'object',
            name: FOLDER_TYPE,
            title: capitalize(folder),
            ...(icon && {icon}),
            ...(validation && {validation}),
            fields: [
              defineField({name: 'title', title: 'Title', type: 'string'}),
              defineField({name: 'slug', title: 'Slug', type: 'slug'}),
              defineField({name: 'items', title: 'Items', type: 'array', of: level(depth + 1)}),
            ],
            preview: {select: {title: 'title'}},
          }),
        ]
  return defineField({
    ...field,
    type: 'array',
    of: level(0),
    options: {
      ...field.options,
      finder: {
        maxDepth,
        arrangement,
        folder,
        ...(media && {media: media.map((member) => member.name ?? member.type)}),
        views,
        ...(rename && {rename}),
      },
    },
  })
}
