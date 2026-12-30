# Reference

What the Finder field takes, stores and does. For a first field, start with the [README](../README.md).

## Public API

Everything below is exported by the package, and nothing else is public.

| Export                | Kind     |                                                                                     |
| --------------------- | -------- | ----------------------------------------------------------------------------------- |
| `finder`              | plugin   | `finder(options?: FinderPluginOptions)`, for `plugins` in the config.               |
| `defineFinderField`   | function | The schema field: an array whose value is the root level.                           |
| `FINDER_FOLDER_TYPE`  | constant | `'finderFolder'`, the `_type` of a folder.                                          |
| `FinderPluginOptions` | type     | The options of `finder()`.                                                          |
| `FinderUpload`        | type     | What `useUpload` returns: one file in, one member out.                              |
| `FinderMember`        | type     | A member as stored: `_key`, `_type` and its own fields.                             |
| `FinderFolder<M>`     | type     | A folder as stored, `M` being the field's members.                                  |
| `FinderArrangement`   | type     | `'foldersFirst' \| 'mediaFirst' \| 'mixed'`.                                        |
| `FinderFieldOptions`  | type     | `options.finder`: `{maxDepth, arrangement, folder, media?, views, rename?}`. |
| `FinderRenameTarget`  | type     | What Rename edits on a member type: a value of the `rename` prop.                   |
| `FinderRename`        | type     | A custom rename: `{read, write}`.                                                   |

The list exports (`finderList`, `finderListFields`, `finderListOrdering`, `RANK_FIELD`, `FOLDER_FIELD`, `LIST_FOLDER_TYPE`
and their types) are described in [Lists of documents](./lists.md).

## Field: `defineFinderField(props)`

Every prop of an array field (`name`, `title`, `description`, `group`, `validation`, `options`...), plus:

| Prop          | Type                           | Default          |                                                                       |
| ------------- | ------------------------------ | ---------------- | --------------------------------------------------------------------- |
| `of`          | array members                  | required         | The members of every level: any type an array takes.       |
| `media`       | array members                  | the images of `of` | The members Upload creates, added to `of`.                          |
| `maxDepth`    | `number`                       | `2`              | Folder levels under the field. `0`: no folders at all.                |
| `arrangement` | `FinderArrangement`            | `'foldersFirst'` | How folders and the other members share a level.                      |
| `folder`      | `{name?, icon?, validation?}`  | see below        | The field's word and icon for a folder, and the rules a folder meets. |
| `views`       | `Array<'tiles' \| 'list' \| 'strip'>` | `['tiles']`      | The views the editor may switch between; the first one opens first.   |
| `rename`      | `{[type]: FinderRenameTarget}` | see below        | What Rename edits, by member type name.                               |

`options` passed to the field are kept next to `options.finder`.

### Member kinds: `media`

A member of a level is a folder, a media or a module.

- A **media** comes from a file. It is named by its asset, previews in the preview dialog, renames its asset, weighs in the footer, and is what Upload and dropped files create.
- A **module** is any other object: a block of a page builder, a video of a plugin. It is named by the title Sanity's preview prepares for it, else by its type's title, and shows the prepared subtitle and media (icon, emoji or image, a type's `components.preview` honoured). It is created from the Add menu, and opening it opens its form, with the type's own input component.

Which members are media:

| Declaration | Media |
| --- | --- |
| `of` alone | The images. With `useUpload`, every member: the project's pipeline makes them |
| `of` and `media` | The members of `media`. Every member of `of` is a module |
| `media: []` | None |

```ts
defineFinderField({name: 'gallery', of: [{type: 'image'}]}) // images
defineFinderField({name: 'media', of: [{type: 'image'}, {type: 'praxi.video'}]}) // images, and videos from Add
defineFinderField({name: 'modules', of: [hero, text], media: [{type: 'image'}]}) // modules and images
defineFinderField({name: 'notes', of: [text, contact]}) // modules only
```

A field without a media has no Upload, and refuses a dropped file with a toast before anything is uploaded. A field without a module has no Add.

A schema cannot read the plugin's options. To give every field of a project the same media, wrap `defineFinderField` once:

```ts
type Props = Parameters<typeof defineFinderField>[0]

export const finderField = ({of = [], ...props}: Omit<Props, 'of'> & Partial<Pick<Props, 'of'>>) =>
  defineFinderField({media: [{type: 'image'}], of, ...props})
```

### Add menus: `options.insertMenu`

A field with modules lists their types in its Add menus (the Add button, "Add" and "Insert after" in the
menus), each with its schema icon and title. The list reads the array's stock `options.insertMenu`
(`InsertMenuOptions` of `sanity`), so a field moved from Sanity's array input keeps its declaration:

```ts
defineFinderField({
  name: 'modules',
  of: [hero, text, carousel, testimonial, contact],
  media: [{type: 'image'}],
  options: {
    insertMenu: {
      filter: true,
      groups: [
        {name: 'intro', title: 'Intro', of: ['heroModule', 'textModule']},
        {name: 'people', of: ['testimonialModule', 'contactModule']},
      ],
    },
  },
})
```

- `groups`: each group is a titled part of the list (its `title`, else its `name` capitalized) holding the
  module types its `of` names, in the field's order. A type no group names comes last, untitled; a type two
  groups name shows in both; a name that is not a module of the field is ignored.
- `filter`: `true` puts a search field above the list, `false` never does, `'auto'` (the default) does past 5
  module types, Sanity's own rule. The search keeps the types whose title holds the typed text, whatever the
  case (the type's name when it has no title). Enter adds the first type left.
- `showIcons: false` hides the icons. `views` is not read: the list is always a list.

### Vocabulary: `folder`

```ts
defineFinderField({
  name: 'slides',
  of: [{type: 'image'}],
  arrangement: 'mixed',
  maxDepth: 1,
  folder: {
    name: 'slide',
    icon: ImagesIcon,
    validation: (rule) =>
      rule.custom(
        (slide) =>
          ((slide?.items as unknown[] | undefined)?.length ?? 0) <= 2 || 'A slide holds at most 2 items',
      ),
  },
})
```

- `name` (default `folder`): the word every label uses. "New slide", "untitled slide", "Delete slide",
  "2 slides, 1 item", "This slide holds media only", "Drop files here, or use New slide.". The plural adds an
  "s". The group headings of a grouped arrangement follow it ("Slides"), and the other group is "Media", or
  "Items" once the field holds modules. `options.finder.folder` records the word.
- `icon` (default the folder icon): the folder type's `icon`, shown in the menus (Open, the folders listed by
  "Move to…"). The tile keeps the folder drawing, the root crumb the folder icon.
- `validation`: object rules set on the `finderFolder` type of every level; the rule receives the folder
  (`{title, slug, items}`). A folder that breaks one shows the rule's message on its tile (see Validation
  under Behaviours), so word it for the editor: "A slide holds at most 2 items".

The stored `_type` stays `finderFolder` whatever the word: the vocabulary changes labels, never data. Test ids
never follow it either.

### Views: `views`

```ts
defineFinderField({name: 'modules', of: [hero, text], media: [{type: 'image'}], views: ['list', 'tiles']})
```

- `tiles`: the grid of tiles. `list`: one row per item, in the same order and under the same group headings:
  its picture (Sanity's preview of the member, small), its name, its second line (a module's prepared
  subtitle, a folder's content) and, at the end, what it is (the type's title, or the folder word).
- `strip`: the same tiles on one horizontal line, which scrolls sideways, on its own when a tile is carried to its
  edge. Folders and media keep their order but show no group heading.
- The first view of `views` opens first. With several views the toolbar shows a toggle, and the editor's choice is
  kept in localStorage under `finder:view:<field path>` (`finder:view:modules`, `finder:view:section.gallery`;
  the keys of array items on the way are left out, so every item of a list shares the choice). A stored view
  the field no longer allows is ignored. With one view there is no toggle.
- A row is a tile laid out in a line: it selects, drags, takes drops, opens, renames and shows its menus the
  same way, and carries the same test hooks. What differs:
  - the whole row takes the pointer, so the empty canvas (its menu, a marquee) is the strip under the last
    row and the margin around the list;
  - dropped files take the place the pointer is at: the top half of a row is the place before it, its bottom
    half the place after it; a folder row takes them in its middle, and its top and bottom quarters are
    places too;
  - a drag reorders up and down, and the middle of a folder row takes the drop (its top and bottom quarters
    reorder);
  - the arrow keys go up and down: Left and Up select the row above, Alt+Left and Alt+Up move the row up;
  - "Move earlier" and "Move later" show up and down arrows;
  - the zoom does not apply: rows keep one size and the footer shows no zoom button.

`options.finder.views` records the allowed views.

### Rename: `rename`

```ts
defineFinderField({
  name: 'modules',
  of: [hero, text, testimonial, contact],
  media: [{type: 'image'}],
  rename: {
    heroModule: 'internalName',
    contactModule: false,
    testimonialModule: {
      read: ({author, role}) => [author, role].filter(Boolean).join(' / '),
      write: (name) => {
        const [author, role] = name.split('/').map((part) => part.trim())
        return role === undefined ? {author} : {author, role: role || undefined}
      },
    },
  },
})
```

What Rename edits (F2, the menu, a double click on the name of a selected tile), by member type name. A type
the prop leaves out keeps its default:

- a media renames its asset document;
- a module renames the field its preview title names, when `preview.select.title` is one plain field name
  (`'heading'`, not `'author.name'` or `'image.asset.url'`) of a plain `string` field the editor may type
  in: not a `text`, a `date`, a `url` or an `email`, not a string with `options.list`, not a field declared
  `readOnly` or `hidden` (a function counts as declared). Name such a field in `rename` when it should
  rename. A type without a `preview` gets Sanity's guess (a field named `title`, `name`, `label`,
  `heading`..., else its first string field), so most modules rename with no line of config;
- any other module has Rename off.

| Value          |                                                                                        |
| -------------- | -------------------------------------------------------------------------------------- |
| a field name   | That field of the member, set to the typed name. A field stored as a string, else off. |
|                | A `text` keeps its lines: Shift+Enter starts one, Enter commits.                       |
| `FinderRename` | A custom rename, below.                                                                |
| `false`        | Off.                                                                                   |

Off means: the menu shows Rename disabled, with "Rename is off for Contact" as its tooltip, and F2 and a
double click on the name do nothing. A folder always renames its title and slug: `finderFolder` is not read
here. `options.finder.rename` records the prop as given.

```ts
type FinderRename = {
  read: (member: FinderMember) => string
  write: (
    name: string,
    context: {member: FinderMember; client: SanityClient},
  ) => Record<string, unknown> | void | Promise<Record<string, unknown> | void>
}
```

- `read` gives the text the name field opens with: the raw value, not the prepared title. A field name is
  the same contract, `{read: (member) => member[field], write: (name) => ({[field]: name})}`. A name field
  that opens empty (an untitled module) shows the name its tile had as a placeholder.
- `write` receives the typed name, trimmed; it is not called for an empty name or for the one `read` gave.
- What `write` returns is set on the member, field by field, and a field returned `undefined` is unset (in
  the example a name typed without " / " leaves the stored role alone, and "Ada /" clears it). The
  patch goes through the Finder's own write path: relative to the member's key path, computed on the value as
  it is when it is sent, and dropped when the member is gone by then.
- `write` may instead store the name anywhere and return nothing (the document a reference of the member
  points to, an asset): `client` is the Studio's client, and a promise is awaited.
- A `write` that throws or rejects shows a toast, "Could not rename" the item, with the error's message.

The tile shows the typed name at once, until the prepared title follows.

### `arrangement`

- `foldersFirst`, `mediaFirst`: the grid shows two labelled groups in that order (folders, then every other
  member: modules sit with the media), each starting on its own row.
  A tile reorders inside its own kind only: a drag, a menu move or Alt+arrow past the boundary stops at the
  group's edge. A new folder, an upload and an added module go to the end of their group; files dropped
  among the folders go to the nearest edge of the media group. A selection that holds both kinds does not
  drag, and says why.
- `mixed`: folders and media share one free order. A new folder, an upload and an added module go to the end.

The arrangement is a display and insertion rule, never a data constraint. A grouped arrangement sorts by kind
with a stable sort and never rewrites the stored order because it is displayed. A reorder writes only the items
that moved, among the items of their own kind. Data saved under one arrangement reads correctly under any
other, so changing the option needs no migration.

## Plugin: `finder(options?)`

```ts
type FinderPluginOptions = {
  useUpload?: (field: ArraySchemaType) => FinderUpload
  accept?: string
  renderPreview?: (member: FinderMember) => ReactNode
}

type FinderUpload = (
  file: File,
  onProgress: (percent: number) => void,
) => Promise<{_type: string; [field: string]: unknown}>
```

| Option          |                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------ |
| `useUpload`     | A hook, called with the field's schema type (`of`, `options`). The project's upload pipeline.    |
| `accept`        | `accept` of the Upload file picker, the same for every Finder field.                             |
| `renderPreview` | What the preview dialog shows for a member that is not a Sanity image; nothing: its own preview. |

`FinderUpload` resolves with the member to insert: its `_type` and its fields, no `_key`. A rejection shows a
toast, "Not added:" and the file's name, with the error message, and inserts nothing: the same words for a
file refused before anything was sent and for an upload that failed on its way.

The hook receives the field so the pipeline can refuse, before a single byte leaves, a file no media member
of the field can hold (the members `field.options.finder.media` names, else all of `field.of`): an upload
that is refused late may already be billed. As a second guard the plugin never stores a resolved member that
is not one of the field's media.

Without `useUpload`, the Finder uploads images to Sanity (`client.assets.upload('image', file)`) as the field's
image member, and refuses any other file. Without `renderPreview`, or when it returns nothing, the dialog shows
the member's own Sanity preview.

### An upload pipeline

`useUpload` is where a project plugs its own service. This one adds a video type next to the images:

```tsx
import type {FinderUpload} from '@brun-network/sanity-plugin-finder'

function useUpload(): FinderUpload {
  const client = useClient({apiVersion: '2025-02-19'})
  return async (file, onProgress) => {
    if (file.type.startsWith('video/')) return {_type: 'myVideo', url: await sendVideo(file, onProgress)}
    const asset = await client.assets.upload('image', file, {filename: file.name})
    return {_type: 'image', asset: {_type: 'reference', _ref: asset._id}}
  }
}

finder({useUpload, accept: 'image/*,video/*'})
```

## Data shape

One ordered array per level. The field's value is the root level.

```ts
type Level<M extends FinderMember> = Array<M | FinderFolder<M>>

type FinderMember = {_key: string; _type: string; [field: string]: unknown}

type FinderFolder<M extends FinderMember = FinderMember> = {
  _type: 'finderFolder' // FINDER_FOLDER_TYPE
  _key: string
  title: string
  slug: {_type: 'slug'; current: string} // kebab-case of the title, unique among siblings
  items: Level<M> // no folder at the deepest level
}
```

- The schema is unrolled to `maxDepth`: no recursive named type, each field has its own members and depth.
- Positions are never stored: order is array order.
- Every patch is relative to the field's own path, on key paths (`[{_key}, 'items', {_key}]`), so the field
  works at any depth of any document and several Finders live on one form.
- A media's name is not in the field: it is its asset's (`originalFilename`, or `filename` on a
  `mux.videoAsset`), found through the first `asset._ref` of the member.

```groq
gallery[]{
  _type == "finderFolder" => {title, "slug": slug.current, items[]{...}},
  _type != "finderFolder" => {...}
}
```

One `items[]{...}` projection per folder level the field allows (`maxDepth`).

## Behaviours

- **Levels.** One level at a time. The crumbs show the path: the root is a folder icon named after the field
  (Sanity already prints the field's title), each folder its title, shortened with an ellipsis when the bar is
  narrow. The open level is local state of the input, not the URL. If an open folder is deleted elsewhere, the deepest level left stays open.
- **Toolbar.** Crumbs, the view toggle (a field with several views: "View as tiles", "View as list", "View as a horizontal strip"), Upload, Add
  (a field with modules), New folder (off at `maxDepth`), and a menu with the same actions as right-click. It
  stays in view while a long level scrolls: at the top of the pane, or under the pane's own header where
  that one scrolls with the form (a phone). Below Sanity's small breakpoint Upload, Add and New folder keep
  their icon only: a circled plus for Add, a folder holding a plus for New folder.
- **Footer.** The level's count and the size of the media under it, or the count and size of the selection;
  in the tiles, Zoom out and Zoom in. The scale is kept in localStorage `finder:zoom`, shared by every Finder
  of the page, and multiplies every tile length; text keeps its size. The list has no zoom.
- **Tiles.** A member shows through Sanity's own preview of its type. A media's name, its size and the image
  of the preview dialog come from its asset document. A fresh upload keeps its file's name until that document
  is read. A module's name and second line are the title and subtitle its preview prepares; its tile
  enlarges the icon or the emoji of that preview, a row keeps it small.
- **Empty level.** It names what fills it: files ("Drop files here"), Add in a field with modules, and the
  New folder button until `maxDepth`: "Drop files here, or use Add or New section.", "Use Add.".
- **Open.** A double click, a double tap or Enter opens a folder, previews a media (Space too), or opens the
  form of a module (the Edit dialog). In the preview
  dialog the arrow keys and the footer buttons step through the level's media; Escape closes it.
- **Select.** Click, Cmd-click, Shift-click, a marquee from the empty canvas, Cmd+A, the arrow keys. Escape
  clears, unless it closes a menu.
- **Reorder.** Drag a tile, the others reflow live (Motion's layout springs; nothing slides with reduced
  motion). A press held 150 ms lifts the tile. A selection drags as a group, fanned behind the grabbed tile.
  Carried to the top or bottom edge of the pane, a tile scrolls it. Also: Alt+arrow, and Move earlier and
  Move later in the menus.
- **Move.** Drop on the middle of a folder tile or on a crumb: the target takes the accent colour and the
  carried tile shrinks. A folder's edges still reorder. Also: "Move to…" in the menus lists every level above
  and every folder of the level. A refused move (a folder into itself, or a subtree that would pass
  `maxDepth`) draws the target in the critical colour, is disabled in the menu, and a drop shows a toast with
  the reason. A moved item goes to the end of its group in the destination; a key or a folder slug that
  clashes there is renamed.
- **Undo.** A move, a delete and a duplicate show a toast with Undo, and Cmd+Z undoes them too. One step,
  refused when the field is no longer what the change left (another edit came in between).
- **Rename.** F2, the menu, or a double click on the name of a selected tile. Enter or a blur commits, Escape
  cancels. A folder gets its slug from the title. A media renames its asset document; the field holds the
  name without its extension. A module renames the field its preview title names, and shows the typed name
  at once. The field's `rename` prop changes what each member type renames, or turns it off (see Rename).
- **Edit.** The menu of a media or a module opens the member's own Sanity form in a dialog, at any depth: its
  asset and every field its type declares (alt text, caption, hotspot...), with their validation.
  A member deleted elsewhere while its dialog is open closes it.
- **Add.** The Add button, or "Add" in the level's menus, lists the field's module types (see
  `options.insertMenu`): the picked one is created with its initial value (Sanity's own resolution), at the
  end of the open level (the end of its group in a grouped arrangement), selected, with its form open in the
  Edit dialog. "Insert after" in a tile's menus (a media, a module, a folder) does the same right after that
  tile; after a folder of a grouped arrangement, at the nearest edge of the other group. An initial value
  that fails to resolve shows a toast and inserts nothing.
- **Duplicate.** In the menus. The copies of the selection land right after its last
  tile, in the order shown, selected; in a grouped arrangement each kind lands after the last selected tile
  of its own kind. A copy gets a fresh `_key`, and so does every member down its folder levels (a copied
  folder comes with all it holds); the keys inside a member (the blocks of a text, the items of a nested
  array) are local to it and stay. A copied folder keeps its title and takes a slug free among its siblings
  (`intro`, then `intro-2`).
- **Copy and paste.** Cmd+C copies the selection (members and whole folders, in the order shown) to the
  system clipboard in Sanity's own format, through Sanity's `useCopyPaste`. Cmd+V pastes into the open
  level, right after the last selected tile (each kind after its own in a grouped arrangement), else at the
  end of the level. It works across levels, fields and documents. Sanity transfers the values: new keys,
  assets and references checked against the target types. The Finder then moves the pasted list to its
  place and frees the folder slugs that clash there; pastes asked in a row are each placed, in that order.
  With no tile selected Cmd+C is left to Sanity's pane, which copies what the form focused last, if
  anything.
- **A paste is all or nothing.** Before anything is written the Finder reads the clipboard and checks every
  `_type` in it, down the folders: a type the field does not declare refuses the whole paste with a toast
  ("This field takes no heroModule"), a folder that would pass `maxDepth` with the words of a refused move
  ("This slide holds media only", "Folders nest 2 levels deep at most"), and plain text or an empty
  clipboard with "Nothing to paste here". A copied field (Sanity's "Copy field") is no list of items: it is
  handed to Sanity's own paste on the Finder's field, which it replaces, as on any array.
- **New folder.** Created as `untitled folder` with its name field open. Left unnamed and empty, it is removed.
- **Delete.** Backspace, Delete or the menu. Media and empty folders go at once; a folder with content asks
  first. The files stay in the dataset.
- **Upload.** The Upload button, or files dropped on the canvas, a folder tile or a crumb. Files held over a
  folder open it. At most 4 files upload at a time. Each file is a tile with its progress (`Preparing...`, `Uploading 42%`, `Processing...`);
  the member is inserted when its upload resolves, so a failed, refused or abandoned upload leaves nothing in
  the document. A file whose folder is deleted while it uploads lands in the deepest level of its path that
  still exists.
- **Drop at a place.** Files dropped among the tiles land where the pointer is, in the order they came:
  before a tile from its first half, after it from its second (left and right in the tiles, top and bottom
  in the list), and between two tiles from the gap. Their upload tiles show there at once. The place is kept
  as the tile the files go before, and each next file lands right after the one before it, so a drop stays
  together when that tile is deleted meanwhile; if it is gone before any file landed, they go to the end.
  In a grouped arrangement the files stay in the media group. Files dropped on a module or a media are placed
  beside it, never into it. The Upload button, a folder, a crumb, and the canvas around the tiles put the
  files at the end.
- **Menus.** Right-click, the "..." button of each tile and the toolbar menu give the same actions: Open (a
  folder, a media), Rename, Edit (a media, a module), Duplicate, Copy, Insert after (a field with modules),
  Move to…, Move earlier, Move later, Delete; Upload, Add (a field with modules), New folder and Paste on
  the level. Paste in the toolbar menu lands after the selection; from a right-click on the canvas, at the
  end.
- **Validation.** A tile or a row whose item breaks a rule shows Sanity's status icon in its tone (error,
  warning, info): on the top left corner of a tile's own picture, before the type of a row. Its tooltip lists the messages, and the
  tile's accessible description says them ("Error: A slide holds at most 2 items"). A marker found on a field
  of the item is named by that field's title ("Heading: Required"). A folder shows its own markers, then one
  line per tone counting the invalid items it holds, at any depth, in the field's words ("1 item inside has
  an error", "1 section, 2 items inside have errors"), so a closed folder is marked. The markers are read
  from the form state Sanity gives the input, fields outside the selected group included; no rule is run by
  the Finder. A broken rule never blocks a Finder action (a third image still moves into a slide limited to
  2): only Sanity's Publish does.
- **Read only.** Nothing can be changed, folders and previews still open. Add is off, and the menus offer
  neither "Add" nor "Insert after". Copy still copies; Duplicate and Paste are off.
- **Writes.** Every patch is computed on the value as it is when it is sent, never on the one a render held.
  An arrow move is shown at once and written 300 ms after the last press, and always before any other change.

## Keyboard

The tiles are one tab stop (a `listbox` whose active tile carries the focus ring). The toolbar and the footer
buttons follow in the tab order.

| Key                              |                                                                        |
| -------------------------------- | ---------------------------------------------------------------------- |
| Arrow keys                       | Select the next tile that way; with nothing selected, the first tile.  |
| Home, End                        | Select the first, the last tile.                                       |
| Alt+arrow                        | Move the selected tiles one place (left, right) or one row (up, down). |
| Arrow keys in the list           | Up and Left: the row above; Down and Right: the row below. Alt moves.  |
| Enter                            | Open the selected folder or module, or preview the selected media.     |
| Space                            | Preview the selected media.                                            |
| F2                               | Rename the selected tile.                                              |
| Backspace, Delete                | Delete the selection.                                                  |
| Cmd+A (Ctrl+A)                   | Select every tile of the level.                                        |
| Cmd+C (Ctrl+C)                   | Copy the selection.                                                    |
| Cmd+V (Ctrl+V)                   | Paste after the selection, else at the end of the level.               |
| Cmd+Z (Ctrl+Z)                   | Undo the last move, delete or duplicate.                               |
| Escape                           | Close the open menu or dialog, else clear the selection.              |
| Enter, Escape in a name field    | Commit, cancel the rename.                                             |
| Left, Right, Escape in a preview | Step through the level's media, close.                                 |

Plain arrows select because that is what they do in the macOS Finder and in every list. The move sits on Alt,
the modifier editors use to move a line: Cmd+arrow is taken by the browser's history on macOS and by the
Finder's own "open" and "enclosing folder". Duplicate has no key for the same reason: Cmd+D is the browser's
bookmark.

Cmd+C and Cmd+V are taken in a native `keydown` listener on the Finder's root. Sanity's document pane
listens to them natively too, on its own root, and copies or pastes at the path the form focused last,
which is not the Finder's selection: only a listener below it runs first (React's `onKeyDown` runs after
both). In a text field of the Finder (a name being typed) the keys are left alone, and so are they in
everything the Finder draws outside its root (the search of an Add menu, a member's form). A Cmd+C with no
tile selected, and both keys while a menu or a dialog is over the Finder, are not stopped either: they reach
Sanity's pane as on any other field.

## Touch

A touch screen cannot drag a tile (a press that moves scrolls the page), so every action has a tap path.

| Gesture                  |                                                                                          |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| Tap                      | Select the tile.                                                                         |
| Double tap               | Open the folder or the module's form, or preview the media (a second tap within 400 ms). |
| Tap "..." on a tile      | Its menu: Open, Rename, Edit, Duplicate, Copy, Insert after, the moves, Delete.          |
| Tap Duplicate in a menu  | A copy right after the tile. Works on every touch browser.                               |
| Tap Add                  | The field's module types: a tap adds one at the end of the level.                        |
| Tap a view button        | Switch between the tiles and the list (a field with two views).                          |
| Tap "..." in the toolbar | Upload, Add, New folder, and the actions of the selection.                               |
| Tap Undo in the toast    | Take back the move, the delete or the duplicate.                                         |

The "..." button of a tile is always visible there and answers in a 44 px square. The name field and the
search field of an Add menu are 16 px on a coarse pointer, so iOS does not zoom into them, and that search
field takes the focus only when it is tapped: the keyboard does not cover the list. An empty level says
"Use Upload" instead of "Drop files here".

Duplicate never touches the clipboard, so it is the way to copy on a phone. Copy and Paste in the menus need
the browser's clipboard, and are not tried on a real phone: WebKit (Safari, every iOS browser) does not take
Sanity's own clipboard type, so Sanity falls back to a copy carried in the clipboard's HTML, which the Finder
reads too; a paste reads the clipboard twice (the Finder's check, then Sanity's transfer), which a browser
that asks before each read may refuse or ask twice. No test covers it: Playwright's WebKit grants no
clipboard permission. Treat Copy and Paste as desktop features until they are tried on an iPhone.

## Test hooks

Stable across versions, for the end-to-end tests of a Studio:

| `data-testid`                                       | Element                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| `finder`                                            | The root (`role="group"`, named after the field).                              |
| `finder-crumb`                                      | A crumb; the open one has `aria-current="page"`, the root an `aria-label`.     |
| `finder-upload`, `finder-new-folder`, `finder-menu` | Toolbar buttons.                                                               |
| `finder-add`                                        | The toolbar Add button (a field with modules); its menu lists the types.       |
| `finder-add-search`                                 | The search field of an Add menu.                                               |
| `finder-view-tiles`, `finder-view-list`, `finder-view-strip` | The view toggle (a field with several views); `aria-pressed` says which shows.     |
| `finder-type`                                       | The last cell of a list row: the type's title, or the folder word.             |
| `finder-folder`, `finder-media`, `finder-module`    | A tile or a row (`role="option"`, `data-key`, `aria-label`, `aria-selected`).  |
| `finder-uploading`                                  | The tile of a file on its way.                                                 |
| `finder-tile-menu`                                  | The "..." button of a tile.                                                    |
| `finder-validation`                                 | The status icon of a tile or a row; `data-tone` is `error`, `warning`, `info`. |
| `finder-rename`                                     | The rename field.                                                              |
| `finder-zoom-in`, `finder-zoom-out`, `finder-count` | Footer.                                                                        |
| `finder-preview`, `finder-edit`                     | The preview dialog, the Edit dialog.                    |
| `finder-confirm-delete`, `finder-undo`              | The Delete button of the confirm dialog, the Undo button of the toast.         |

The grid is one `role="listbox"` named after the field, with `aria-activedescendant` on the tile the keyboard
acts from. In a grouped arrangement its tiles sit in two `role="group"` named `Folders` and `Media` (the field's
own words: `Slides`, `Items`); in `mixed` they are direct options. An option's accessible name stays its
item's name; its validation messages are its accessible description (`toHaveAccessibleDescription`), empty
when it has none. Sanity UI keeps a tooltip mounted and hidden, so a spec hovers `finder-validation` before
it reads a message as visible text.

In a menu, "Move to…", "Add" and "Insert after" are a `button` (Sanity UI's `MenuGroup`), every other entry
a `menuitem` (Duplicate, Copy and Paste too). Rename is a disabled `menuitem` on an item whose rename is off, and a hover shows why as
visible text ("Rename is off for Contact"). In an Add menu each type is a `menuitem` named by its title, and
each declared group a `role="group"` named by its title. Sanity UI keeps a closed menu mounted and hidden, so
a spec scopes `finder-add-search` to the open menu (`getByRole('menu').getByTestId(...)`). An empty level has
no listbox: its canvas takes the focus.

The list keeps the same listbox, options and hooks: `[data-name]` is the row's name and `[data-drop]` the
folder row's icon, so a helper written for the tiles works on the rows. The view is read from the toggle's
`aria-pressed`, the choice from localStorage `finder:view:<field path>`.

A spec that drops files at a place dispatches `dragover` and `drop` with `clientX` and `clientY`. Without
them the pointer is outside the tiles, so the files go to the end, and a folder takes them whole.

## Limits

- Copy and paste go through `useCopyPaste`, which `sanity` exports as `@beta` and `@hidden`: check it on
  every upgrade (`components/use-clipboard.ts` is the only file that calls it). Its clipboard reader is not
  exported, so the Finder reads the same two formats itself (`clipboardPayload`). The fallback if `onPaste`
  changes shape: insert the checked payload ourselves with `rekey` and `addMembers`, losing Sanity's checks
  of assets and references.
- Sanity's paste appends, through the document's own patch channel, and does not say what it wrote: the
  pasted list shows at the end of the level for an instant, then moves after the selection. The Finder takes
  as pasted the last keys the level gained once Sanity took the paste, as many as the clipboard held at
  most, its own uploads left out. A collaborator's insert that lands at the end of the level in the same
  instant as a paste Sanity trimmed can still be moved with it. A paste that does not show within 2
  seconds stays where Sanity put it.
- A paste is not undoable by the Finder's Undo (Sanity's history still holds it), and the pasted tiles are
  not selected.
- Sanity may still drop part of a list the Finder let through (an asset whose file type the target image
  refuses, a reference its filter refuses), with its own warning toast.
- A refused paste names the type by its schema name (`heroModule`): the target field does not know its title.
- Paste is always enabled: knowing what the clipboard holds means reading it, which the browser guards.
  Copy shows no confirmation.
- A copy of a copied folder takes the slug of its source and a number more (`intro-2`, then `intro-2-2`).
- A validation tooltip opens on hover: a touch screen shows the icon and its tone, and reads the messages
  only where the browser turns a tap into a hover, in the item's form (Edit) or in Sanity's own validation
  list. A screen reader gets them as the tile's description.
- A module tile is named by its type until its preview is prepared (one render later, more for a reference).
- A module tile enlarges its preview through the font size Sanity's icons and an emoji scale with (`em`):
  a custom preview sized in pixels stays small. Check it on every upgrade.
- A module has no preview dialog: it opens its form.
- A module cannot rename an asset it holds by option: the Finder reads the assets of its media only. A
  custom rename covers it.
- A rename of a member is not undoable by the Finder's Undo. A rename that leaves the prepared title as it
  was (a field the title does not show) keeps the typed name on the tile for 2 seconds.
- A reason for a disabled Rename shows on hover only: a touch screen sees the entry greyed out.
- An Add menu is always a list: `insertMenu.views` (the grid, its preview images) is not read, and a group is
  a titled part of the list, not a tab.
- The search field of an Add menu loses the focus to an entry the pointer rests on, and a submenu ("Add",
  "Insert after") gives it to its own button or first entry: a click in the field takes it back (Sanity UI's
  menu). A type without an icon shows its title unaligned, as in Sanity's own menu.
- The view is kept per field path, not per document type: two types with a field at the same path share the
  choice. In the list, a media row has no second line.
- A row's picture is Sanity's `media` preview, which pads itself 8px: the row bleeds its box by as much to
  fill its square. Check it on every upgrade.
- The folder word takes an "s" in the plural: a word with another plural reads wrong.
- The footer's size leaves out the assets a module holds.
- The form sees the Finder as one field: it can focus it, but a collaborator's presence is not shown tile by
  tile.
- Shift+arrow does not extend the selection, and the context-menu key opens the level's menu, not the
  selection's: the toolbar menu holds the selection's actions for the keyboard.
- `accept` is one value for every Finder field: the picker of an images-only field still offers videos, which
  are then refused.
- Nothing marks the place held files will take: the canvas is tinted whole until the drop. In the tiles a
  folder's drawing takes dropped files whole (the gap beside it is the place between two folders); only a
  folder row of the list has edges.
- A place among tiles still uploading is the next settled tile's.
- Dropping files onto a module to fill it (a carousel) is not built: they land beside it.
- The footer's size counts Sanity assets only: a `mux.videoAsset` document carries no size.
- Undo is one step, and a reorder is not undoable.
- Duplicate has no keyboard shortcut.
- A reorder or a move rewrites the moved members (unset, then insert): an edit made to one of them elsewhere
  in the same instant can be lost, as with Sanity's own array input.
- A failed asset listener is not retried until the level's assets change.
- Long names are cut at the end with an ellipsis, on one line.
- A module's title and subtitle come from `useDocumentPreviewStore().observeForPreview` and the Edit dialog from `ArrayOfObjectsItem` and `ObjectInput`: `sanity` exports the three as `@beta`. The validation markers are read from the form's `members`.
- A file dropped on the Finder never goes through the input component of a plugin's type: add the item, then give it the file in its form, or plug `useUpload`.
