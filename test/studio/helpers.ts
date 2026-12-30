import type {Locator, Page} from '@playwright/test'

import {expect, openStudio} from './fixtures.ts'
import {createDraft, getDocument, getDraft, mutate, pngFile} from './sanity.ts'

export type Item = {
  _key: string
  _type: string
  caption?: string
  title?: string
  body?: string
  heading?: string
  author?: string
  role?: string
  slug?: {current?: string}
  items?: Item[]
  slides?: {_key: string; _type: string; caption?: string}[]
  asset?: {_ref: string}
}
type Draft = {
  _rev: string
  gallery?: Item[]
  section?: {gallery?: Item[]}
  mediaFirstGallery?: Item[]
  imagesOnly?: Item[]
  modules?: Item[]
  slides?: Item[]
  notes?: Item[]
  films?: Item[]
}

export const folder = (key: string, title: string, items: Item[] = []): Item => ({
  _type: 'finderFolder',
  _key: key,
  title,
  slug: {current: title.toLowerCase()},
  items,
})
/** An image member without an asset: enough wherever no name, size or picture matters. */
export const media = (key: string): Item => ({_type: 'image', _key: key})

const withSlugType = (items: Item[]): unknown[] =>
  items.map((item) =>
    item.slug ? {...item, slug: {_type: 'slug', ...item.slug}, items: withSlugType(item.items ?? [])} : item,
  )

/** Creates a lab draft with these fields and opens it once the form stopped moving its focus. */
export async function openLab(
  page: Page,
  fields: {
    gallery?: Item[]
    section?: Item[]
    mediaFirstGallery?: Item[]
    imagesOnly?: Item[]
    modules?: Item[]
    slides?: Item[]
    notes?: Item[]
    films?: Item[]
  } = {},
) {
  const id = await createDraft('finderLab', {
    title: 'e2e finder',
    ...(fields.gallery && {gallery: withSlugType(fields.gallery)}),
    ...(fields.section && {section: {gallery: withSlugType(fields.section)}}),
    ...(fields.mediaFirstGallery && {mediaFirstGallery: withSlugType(fields.mediaFirstGallery)}),
    ...(fields.imagesOnly && {imagesOnly: withSlugType(fields.imagesOnly)}),
    ...(fields.modules && {modules: withSlugType(fields.modules)}),
    ...(fields.slides && {slides: withSlugType(fields.slides)}),
    ...(fields.films && {films: withSlugType(fields.films)}),
    ...(fields.notes && {notes: withSlugType(fields.notes)}),
  })
  await openStudio(page, `/structure/finderLab;${id}`)
  // A slow CI machine takes more than 10 seconds to load the Studio with a long list.
  await expect(finderOf(page)).toBeVisible({timeout: 30_000})
  // The form focuses its first field about half a second after opening.
  await page.waitForTimeout(1500)
  return id
}

export type Field =
  | 'Gallery'
  | 'Section gallery'
  | 'Media first gallery'
  | 'Images only'
  | 'Modules'
  | 'Slides'
  | 'Notes'
  | 'Films'

export const finderOf = (page: Page, name: Field = 'Gallery') =>
  page.getByTestId('finder').and(page.getByRole('group', {name, exact: true}))

export const tile = (finder: Locator, key: string) => finder.locator(`[role="option"][data-key="${key}"]`)
export const nameOf = (tileLocator: Locator) => tileLocator.locator('[data-name]')
export const iconOf = (tileLocator: Locator) => tileLocator.locator('[data-drop]')
export const shownKeys = (finder: Locator) =>
  finder
    .getByRole('option')
    .evaluateAll((options) => options.map((option) => (option as HTMLElement).dataset.key))
export const crumbs = (finder: Locator) => finder.getByTestId('finder-crumb')
/** The path the crumbs show: the root crumb is an icon named after the field, the others carry their text. */
export const crumbNames = (finder: Locator) =>
  crumbs(finder).evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent),
  )

export const draftOf = (id: string) => getDraft<Draft>(id)

const fieldOf = (draft: Draft | null, field: Field) =>
  ({
    'Gallery': draft?.gallery,
    'Section gallery': draft?.section?.gallery,
    'Media first gallery': draft?.mediaFirstGallery,
    'Images only': draft?.imagesOnly,
    'Modules': draft?.modules,
    'Slides': draft?.slides,
    'Notes': draft?.notes,
    'Films': draft?.films,
  })[field] ?? []

/** The stored members of a level (folder keys from the field's root). */
export async function storedAt(id: string, level: string[] = [], field: Field = 'Gallery') {
  let items = fieldOf(await draftOf(id), field)
  for (const key of level) items = items.find((item) => item._key === key)?.items ?? []
  return items
}
export const storedKeys = async (id: string, level: string[] = [], field: Field = 'Gallery') =>
  (await storedAt(id, level, field)).map((item) => item._key)

/** A change made elsewhere to the test's own draft: Sanity patch fields on paths from the document root. */
export const patchDraft = (id: string, patch: Record<string, unknown>) =>
  mutate([{patch: {id: `drafts.${id}`, ...patch}}])

export const assetName = async (ref: string) =>
  (await getDocument<{originalFilename?: string}>(ref))?.originalFilename ?? null
export const assetSize = async (ref: string) => (await getDocument<{size: number}>(ref))!.size

export type FilePayload = ReturnType<typeof pngFile>

/** Sends files through the Upload button's file chooser. */
export async function uploadByButton(page: Page, finder: Locator, files: FilePayload[]) {
  const chooser = page.waitForEvent('filechooser')
  await finder.getByTestId('finder-upload').click()
  await (await chooser).setFiles(files)
}

/**
 * A desktop file drag: the DataTransfer is built in the page, then dragover and drop are dispatched on
 * `target`, with the pointer at `at` when the place of the drop matters.
 */
export async function dropFiles(
  page: Page,
  target: Locator,
  files: FilePayload[],
  at?: {x: number; y: number},
) {
  const dataTransfer = await page.evaluateHandle(
    (payload) => {
      const transfer = new DataTransfer()
      for (const file of payload)
        transfer.items.add(new File([new Uint8Array(file.bytes)], file.name, {type: file.mimeType}))
      return transfer
    },
    files.map((file) => ({name: file.name, mimeType: file.mimeType, bytes: [...file.buffer]})),
  )
  const pointer = at && {clientX: at.x, clientY: at.y}
  await target.dispatchEvent('dragover', {dataTransfer, ...pointer})
  await target.dispatchEvent('drop', {dataTransfer, ...pointer})
}

/** A point of a tile or a row, as fractions of its slot: `(0.5, 0.2)` is the top of a row. */
export async function pointIn(tileLocator: Locator, x: number, y: number) {
  await tileLocator.scrollIntoViewIfNeeded()
  const box = (await tileLocator.boundingBox())!
  return {x: box.x + box.width * x, y: box.y + box.height * y}
}

const centerOf = async (locator: Locator) => {
  await locator.scrollIntoViewIfNeeded()
  const box = (await locator.boundingBox())!
  return {x: box.x + box.width / 2, y: box.y + box.height / 2}
}

/** Where a tile is grabbed: its name, which takes the pointer whatever the tile shows. */
export const grabPoint = (tileLocator: Locator) => centerOf(nameOf(tileLocator))
/** The middle of a folder's icon: a drop there moves into it. */
export const intoPoint = (tileLocator: Locator) => centerOf(iconOf(tileLocator))
/** The left tenth of a tile's slot, at its icon's height: a drop there reorders before it. */
export async function beforePoint(tileLocator: Locator) {
  await tileLocator.scrollIntoViewIfNeeded()
  const box = (await tileLocator.boundingBox())!
  return {x: box.x + box.width * 0.1, y: box.y + 50}
}

/** A mouse drag in small steps, so the grid's live reorder sees every slot on the way. */
export async function dragTo(
  page: Page,
  grab: () => Promise<{x: number; y: number}>,
  to: () => Promise<{x: number; y: number}>,
) {
  // Both ends on screen before the press: a scroll during the drag would shift every point.
  await to()
  const from = await grab()
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 8, from.y + 4, {steps: 4})
  const target = await to()
  await page.mouse.move(target.x, target.y, {steps: 25})
  await page.waitForTimeout(300)
  await page.mouse.up()
}
