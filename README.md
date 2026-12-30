# @brun-network/sanity-plugin-finder

[![npm](https://img.shields.io/npm/v/@brun-network/sanity-plugin-finder)](https://www.npmjs.com/package/@brun-network/sanity-plugin-finder)
[![CI](https://github.com/brun-network/sanity-plugin-finder/actions/workflows/ci.yml/badge.svg)](https://github.com/brun-network/sanity-plugin-finder/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/@brun-network/sanity-plugin-finder)](LICENSE)

**A Finder for Sanity Studio.**

Images, videos, projects or pages, in folders, dragged into place as in the Finder of your computer. It is built on Sanity's own previews, forms and options, so your types and those of other plugins work in it as they are. Use it for:

1. **[Lists of documents](#lists-of-documents)**: order the projects or products of your Studio, in folders, in a grid, a list or a horizontal strip.
2. **[The Finder field](#the-finder-field)**: images, videos, slides and page builder modules in one document. You read a plain ordered array.

![A Finder field with a folder, images and a video](https://raw.githubusercontent.com/brun-network/sanity-plugin-finder/main/docs/finder.png)

## Install

```sh
npm install @brun-network/sanity-plugin-finder
```

Sanity Studio 6.28 or later, version 7 included.

Its dependencies are the ones Sanity has, in the versions Sanity asks for, so the Studio keeps one copy of each: `@sanity/ui`, `@sanity/icons` and Motion. The only other one is `lexorank`, the format of the order `@sanity/orderable-document-list` writes.

```ts
// sanity.config.ts
import {finder} from '@brun-network/sanity-plugin-finder'

export default defineConfig({
  // ...
  plugins: [finder()],
})
```

## Lists of documents

```ts
// sanity.config.ts
import {finder, finderList} from '@brun-network/sanity-plugin-finder'

plugins: [
  finder(),
  structureTool({
    structure: (S, context) =>
      S.list()
        .title('Content')
        .items([finderList(S, context, {type: 'project', title: 'Projects'})]),
  }),
]
```

```ts
// project.ts: two hidden fields hold the place and the folder
import {finderListFields} from '@brun-network/sanity-plugin-finder'

fields: [...finderListFields({type: 'project'}), defineField({name: 'title', type: 'string'})]
```

```groq
*[_type == "project"] | order(orderRank){title, "folder": orderFolder->title}
```

It takes the place of `@sanity/orderable-document-list` and keeps the order you already have. Documents show with the `preview` of their schema, or with a component of yours:

```tsx
finderList(S, context, {
  type: 'project',
  views: ['strip', 'tiles', 'list'],
  tile: {width: 220, height: 180},
  fields: '"cover": cover.asset->url',
  components: {preview: ({document}) => <img src={`${document.cover}?w=400`} alt="" />},
})
```

![A list of projects with a folder](https://raw.githubusercontent.com/brun-network/sanity-plugin-finder/main/docs/lists.png)

[Lists of documents](https://github.com/brun-network/sanity-plugin-finder/blob/main/docs/lists.md) has every option, the queries for folders, and what a move writes.

## The Finder field

```ts
// In any document or object
import {defineFinderField} from '@brun-network/sanity-plugin-finder'

defineFinderField({name: 'gallery', title: 'Gallery', of: [{type: 'image'}]})
```

`of` takes any type an array takes. Images are uploaded from the toolbar or dropped on the field. Everything else comes from the Add menu and opens its own form.

```ts
// Modules of a page builder, in sections
defineFinderField({
  name: 'modules',
  of: [{type: 'hero'}, {type: 'text'}, {type: 'image'}],
  folder: {name: 'section'},
  arrangement: 'mixed',
  views: ['list', 'tiles'],
})

// Slides of one or two images
defineFinderField({
  name: 'slides',
  of: [{type: 'image'}],
  folder: {
    name: 'slide',
    validation: (rule) =>
      rule.custom((slide) => ((slide?.items as unknown[]) ?? []).length <= 2 || 'A slide holds at most 2 images'),
  },
  maxDepth: 1,
})
```

| Prop | Default | |
| --- | --- | --- |
| `of` | required | The members, at every level |
| `media` | the images of `of` | The members Upload creates, added to `of` |
| `maxDepth` | `2` | Levels of folders. `0` makes none |
| `arrangement` | `'foldersFirst'` | `'mediaFirst'`, or `'mixed'` for one free order |
| `folder` | `{name: 'folder'}` | The word for a folder, its icon and its validation |
| `views` | `['tiles']` | `'tiles'`, `'list'`, `'strip'` (one horizontal line), or several with a toggle. The first one opens first |
| `rename` | the field of the preview title | What Rename edits, for each type |

The props of an array field work as usual, `validation` and `options.insertMenu` included. The [reference](https://github.com/brun-network/sanity-plugin-finder/blob/main/docs/reference.md) has every detail: rename, keyboard, touch, limits.

### What it stores

An ordered array, and folders that hold the next level:

```ts
[
  {_type: 'image', _key: 'a', asset: {_ref: 'image-...'}},
  {
    _type: 'finderFolder',
    _key: 'b',
    title: 'Backstage',
    slug: {_type: 'slug', current: 'backstage'},
    items: [{_type: 'image', _key: 'c', asset: {_ref: 'image-...'}}],
  },
]
```

```groq
gallery[]{
  ...,
  _type == "finderFolder" => {title, "slug": slug.current, items[]{...}}
}
```

### Videos

Any object type works, so a video plugin does too. With [sanity-plugin-praxi](https://github.com/brun-network/sanity-plugin-praxi):

```ts
plugins: [finder(), praxiInput()]
```

```ts
defineFinderField({name: 'media', of: [{type: 'image'}, {type: 'praxi.video'}]})
```

Add a video, and its importer opens in the form. This needs a version of sanity-plugin-praxi later than 0.1.1, which loses the key of a video imported in an array. To upload videos dropped on the field, plug your own pipeline with [`useUpload`](https://github.com/brun-network/sanity-plugin-finder/blob/main/docs/reference.md#an-upload-pipeline).

## Contributing

See [CONTRIBUTING.md](https://github.com/brun-network/sanity-plugin-finder/blob/main/CONTRIBUTING.md).

## License

[MIT](https://github.com/brun-network/sanity-plugin-finder/blob/main/LICENSE)
