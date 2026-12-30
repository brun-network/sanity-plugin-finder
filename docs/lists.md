# Lists of documents

A Finder for the documents of a type, in the structure of the Studio: order them by drag, put them in folders, draw them your way. It takes the place of `@sanity/orderable-document-list`, and keeps the order you already have.

## 1. Register the plugin

```ts
// sanity.config.ts
import {finder, finderList} from '@brun-network/sanity-plugin-finder'
import {structureTool} from 'sanity/structure'

export default defineConfig({
  plugins: [
    finder(),
    structureTool({
      structure: (S, context) =>
        S.list()
          .title('Content')
          .items([finderList(S, context, {type: 'project', title: 'Projects'})]),
    }),
  ],
})
```

If your structure also lists `S.documentTypeListItems()`, filter out `project` and `LIST_FOLDER_TYPE` (`'finder.folder'`, the type of the folders).

## 2. Add the hidden fields

```ts
// project.ts
import {finderListFields} from '@brun-network/sanity-plugin-finder'

defineType({
  name: 'project',
  type: 'document',
  fields: [...finderListFields({type: 'project'}), defineField({name: 'title', type: 'string'})],
})
```

| Field         | Holds                                                                        |
| ------------- | ---------------------------------------------------------------------------- |
| `orderRank`   | The place of the document, a LexoRank string. A move writes one document.    |
| `orderFolder` | A weak reference to its folder, a `finder.folder` document. None at the root. |

`newDocuments: 'first'` puts new documents at the start instead of the end. `hidden: false` shows the fields.

## 3. Query the order

```groq
// No folders, or their order does not matter
*[_type == "project"] | order(orderRank)

// The folders at the root, each with its documents
*[_type == "finder.folder" && documentType == "project" && !defined(parent)] | order(orderRank){
  title,
  "slug": slug.current,
  "projects": *[_type == "project" && orderFolder._ref == ^._id] | order(orderRank){title}
}

// One folder, by its slug
*[_type == "project" && orderFolder->slug.current == $folder] | order(orderRank)
```

## Your own components

The list draws each document with its schema's own `preview`, and the type's `components.preview` when it has one, as Sanity's lists do. Start there: it needs nothing from this plugin. `components` is for what should only show in this list.

```tsx
finderList(S, context, {
  type: 'project',
  views: ['strip', 'tiles', 'list'],
  tile: {width: 220, height: 180},
  fields: 'year, "cover": cover.asset->url',
  components: {
    preview: ({document}) => <img src={`${document.cover}?w=400`} alt="" />,
  },
})
```

| Component | Draws                                                           |
| --------- | --------------------------------------------------------------- |
| `preview` | The picture of a document. Its name, state and menu stay.       |
| `item`    | A whole document, name included. The drag, the selection and the menu stay. |
| `folder`  | The drawing of a folder.                                        |

`preview` and `item` receive `document` (`_id`, `_type` and what `fields` reads), `title`, `subtitle`, `schemaType`, `view`, `selected`, and `children`, the default drawing. `folder` receives `folder`, `count`, `view`, `selected`, `target` and `children`.

## Options

| Option        | Default             |                                                                                  |
| ------------- | ------------------- | -------------------------------------------------------------------------------- |
| `type`        | required            | The document type.                                                               |
| `id`          | `finder-<type>`     | The id in the structure, for two lists of one type.                              |
| `title`, `icon` | the type's title  | The structure item.                                                              |
| `views`       | `['tiles', 'list']` | `tiles` (a grid), `list` (vertical rows), `strip` (one horizontal line).         |
| `folders`     | `{name: 'folder', maxDepth: 2}` | The word for a folder and how many levels nest. `false`: no folders. |
| `arrangement` | `'foldersFirst'`    | `'mixed'` lets folders and documents share one order.                            |
| `tile`        | `124 x 100`         | The size of a tile in pixels.                                                    |
| `fields`      | none                | A GROQ projection, without braces, for your components.                          |
| `components`  | none                | See above.                                                                       |
| `filter`, `params` | none           | A GROQ filter that narrows the list.                                             |
| `menuItems`   | none                | Added to the menu of the pane.                                                   |
| `create`      | `true`              | `false` hides the button that creates a document.                                |

## Good to know

- **From `orderable-document-list`**: replace `orderRankField` with `finderListFields` and `orderableDocumentListDeskItem` with `finderList`. The field name and the format are the same, so nothing has to be migrated.
- **Order is not content**: a move is written on the published document, its draft and its release versions at once, so publishing never undoes it, and it is live without publishing.
- **Deleting a folder keeps its documents**: they move one level up. The list never deletes a document.
- Lists of one type share their folders, whatever their `filter`.
- The whole list is loaded and drawn: it is made for the tens or hundreds of documents one orders by hand, not for thousands.
