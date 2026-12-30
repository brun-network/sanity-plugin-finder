import type {Locator, Page, Request} from '@playwright/test'

import {RUN_PREFIX} from './sanity.ts'
import {
  assetName,
  assetSize,
  beforePoint,
  crumbNames,
  crumbs,
  draftOf,
  dragTo,
  dropFiles,
  finderOf,
  folder,
  grabPoint,
  iconOf,
  intoPoint,
  media,
  nameOf,
  openLab,
  patchDraft,
  pointIn,
  shownKeys,
  storedAt,
  storedKeys,
  tile,
  uploadByButton,
} from './helpers.ts'
import {expect, openStudio, test} from './fixtures.ts'
import {createDraft, mutate, pngFile} from './sanity.ts'

const menu = (page: Page) => page.getByRole('menu')
const item = (page: Page, name: string | RegExp) => page.getByRole('menuitem', {name})
/** Every entry of the open menu, in order: its items and the "Move to…" group, which Sanity UI draws as a button. */
const entries = (page: Page) => menu(page).getByRole('menuitem').or(menu(page).getByRole('button'))
const moveTo = (page: Page) => page.getByRole('button', {name: 'Move to…'})
const renameField = (finder: Locator) => finder.getByTestId('finder-rename')
const count = (finder: Locator) => finder.getByTestId('finder-count')

/** Holds the asset request of the file `name` until `release` is called: its upload stays on its way. */
async function holdUpload(page: Page, name: string) {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(/\/assets\/images\//, async (route) => {
    if (decodeURIComponent(route.request().url()).includes(name)) await held
    await route.continue()
  })
  return {release}
}

const assetNames = async (items: {asset?: {_ref: string}}[]) =>
  Promise.all(items.map((member) => assetName(member.asset!._ref)))

/** Uploads PNGs through the Upload button of the open level and waits until they are stored there. */
async function uploadAndWait(page: Page, finder: Locator, id: string, names: string[], level: string[] = []) {
  const before = await storedKeys(id, level)
  const files = names.map((name) => pngFile(name))
  await uploadByButton(page, finder, files)
  await expect.poll(async () => (await storedKeys(id, level)).length).toBe(before.length + files.length)
  await expect(finder.getByTestId('finder-uploading')).toHaveCount(0)
  const added = (await storedAt(id, level)).filter((member) => !before.includes(member._key))
  for (const [index, file] of files.entries())
    await expect(tile(finder, added[index]!._key)).toHaveAccessibleName(file.name)
  // A tile keeps its file's name until its asset is read: the footer's size only comes from the assets.
  const sizes = await Promise.all(added.map((member) => assetSize(member.asset!._ref)))
  await expect(count(finder)).toContainText(` / ${sizes.reduce((sum, size) => sum + size, 0)} B`)
  return {files, added}
}

test.describe('upload', () => {
  test('one PNG from the Upload button shows its progress tile, then lands at the end of the media group', async ({
    page,
  }) => {
    const id = await openLab(page, {gallery: [media('m1'), folder('f1', 'Alpha')]})
    const finder = finderOf(page)
    const file = pngFile('finder-one')
    await uploadByButton(page, finder, [file])
    const uploading = finder.getByTestId('finder-uploading')
    await expect(uploading).toHaveCount(1)
    await expect(uploading).toContainText(file.name)
    await expect(uploading).toContainText(/Preparing\.\.\.|Uploading \d+%|Processing\.\.\./)
    await expect.poll(() => storedKeys(id)).toHaveLength(3)
    await expect(uploading).toHaveCount(0)
    // Stored mixed: the end of the media group is right after the last media, before the folder.
    const stored = await storedAt(id)
    expect([stored[0]!._key, stored[2]!._key]).toEqual(['m1', 'f1'])
    expect(await assetName(stored[1]!.asset!._ref)).toBe(file.name)
    expect(await shownKeys(finder)).toEqual(['f1', 'm1', stored[1]!._key])
  })

  test('three PNGs uploaded into an open folder land there, in the order they were picked', async ({
    page,
  }) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha', [media('m1')])]})
    const finder = finderOf(page)
    await iconOf(tile(finder, 'f1')).dblclick()
    await expect(crumbs(finder).last()).toHaveText('Alpha')
    const files = ['finder-a', 'finder-b', 'finder-c'].map((name) => pngFile(name))
    await uploadByButton(page, finder, files)
    await expect(finder.getByTestId('finder-uploading')).toHaveCount(3)
    await expect.poll(async () => (await storedKeys(id, ['f1'])).length).toBe(4)
    const stored = await storedAt(id, ['f1'])
    expect(stored[0]!._key).toBe('m1')
    expect(await assetNames(stored.slice(1))).toEqual(files.map((file) => file.name))
    expect(await storedKeys(id)).toEqual(['f1'])
  })

  test('an upload goes to the end of the media group in mediaFirst, and to the end in mixed', async ({
    page,
  }) => {
    const id = await openLab(page, {
      mediaFirstGallery: [media('m1'), folder('f1', 'Alpha')],
      section: [media('m1'), folder('f1', 'Alpha')],
    })
    const mediaFirst = finderOf(page, 'Media first gallery')
    await uploadByButton(page, mediaFirst, [pngFile('finder-media-first')])
    await expect.poll(() => storedKeys(id, [], 'Media first gallery')).toHaveLength(3)
    const first = await storedKeys(id, [], 'Media first gallery')
    expect([first[0], first[2]]).toEqual(['m1', 'f1'])

    const mixed = finderOf(page, 'Section gallery')
    await uploadByButton(page, mixed, [pngFile('finder-mixed')])
    await expect.poll(() => storedKeys(id, [], 'Section gallery')).toHaveLength(3)
    expect((await storedKeys(id, [], 'Section gallery')).slice(0, 2)).toEqual(['m1', 'f1'])
  })

  test('files dropped on the pane upload into the open level', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha')]})
    const finder = finderOf(page)
    const file = pngFile('finder-pane-drop')
    await dropFiles(page, finder.getByRole('listbox'), [file])
    await expect.poll(() => storedKeys(id)).toHaveLength(2)
    const stored = await storedAt(id)
    expect(await assetName(stored[1]!.asset!._ref)).toBe(file.name)
  })

  test('files dropped on a folder tile upload inside that folder', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha'), media('m1')]})
    const finder = finderOf(page)
    const files = [pngFile('finder-folder-drop-a'), pngFile('finder-folder-drop-b')]
    await dropFiles(page, nameOf(tile(finder, 'f1')), files)
    await expect.poll(async () => (await storedKeys(id, ['f1'])).length).toBe(2)
    expect(await assetNames(await storedAt(id, ['f1']))).toEqual(files.map((file) => file.name))
    expect(await storedKeys(id)).toEqual(['f1', 'm1'])
  })

  test('12 files dropped on the pane upload 4 at a time and land in drop order', async ({page}) => {
    test.setTimeout(120_000)
    const id = await openLab(page, {gallery: []})
    const finder = finderOf(page)
    let inFlight = 0
    let peak = 0
    const isUpload = (request: Request) =>
      request.method() === 'POST' && request.url().includes('/assets/images/')
    page.on('request', (request) => {
      if (isUpload(request)) peak = Math.max(peak, ++inFlight)
    })
    for (const event of ['requestfinished', 'requestfailed'] as const) {
      page.on(event, (request) => {
        if (isUpload(request)) inFlight--
      })
    }
    const files = Array.from({length: 12}, (_, index) => pngFile(`finder-many-${index}`))
    await dropFiles(page, finder.getByText('Nothing here yet'), files)
    await expect.poll(async () => (await storedKeys(id)).length, {timeout: 90_000}).toBe(12)
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThanOrEqual(4)
    await expect(page.getByText(/^Not added/)).toHaveCount(0)
    expect(await assetNames(await storedAt(id))).toEqual(files.map((file) => file.name))
  })
})

test('a video sent to a field of images only is refused before anything is uploaded', async ({page}) => {
  const id = await openLab(page)
  const finder = finderOf(page, 'Images only')
  // Everything that could create an asset is cut and counted: an upload takes room in the dataset.
  const sent: string[] = []
  await page.route(/\/assets\/(images|files)\//, (route) => {
    sent.push(route.request().url())
    return route.abort()
  })
  const refusals = page.getByText('This field only takes images')
  const picked = {name: `${RUN_PREFIX}finder-picked.mp4`, mimeType: 'video/mp4', buffer: Buffer.from('x')}
  await uploadByButton(page, finder, [picked])
  await expect(page.getByText(`Not added: ${picked.name}`)).toBeVisible()
  await expect(refusals).toHaveCount(1)
  const dropped = {name: `${RUN_PREFIX}finder-dropped.mp4`, mimeType: 'video/mp4', buffer: Buffer.from('x')}
  await dropFiles(page, finder.getByText('Nothing here yet'), [dropped])
  await expect(page.getByText(`Not added: ${dropped.name}`)).toBeVisible()
  await expect(refusals).toHaveCount(2)
  await expect(finder.getByTestId('finder-uploading')).toHaveCount(0)
  await page.waitForTimeout(1500)
  expect(sent).toEqual([])
  expect(await storedKeys(id, [], 'Images only')).toEqual([])
})

test('a fresh upload shows its file name, and its asset is read at once', async ({page}) => {
  const id = await openLab(page)
  const finder = finderOf(page)
  let total = 0
  // A query answered before the new asset is readable used to leave most assets unread for good.
  for (let round = 0; round < 4; round++) {
    const file = pngFile(`finder-fresh-${round}`)
    await uploadByButton(page, finder, [file])
    await expect.poll(async () => (await storedKeys(id)).length).toBe(round + 1)
    // The upload tile carries the file name too: only the settled media tile counts.
    await expect(finder.getByTestId('finder-uploading')).toHaveCount(0)
    const added = (await storedAt(id)).at(-1)!
    await expect(tile(finder, added._key)).toHaveAccessibleName(file.name, {timeout: 8000})
    // The name could still be the file's own: the size and Rename only come with the asset document.
    total += await assetSize(added.asset!._ref)
    await expect(count(finder)).toHaveText(`${round ? `${round + 1} items` : '1 item'} / ${total} B`, {
      timeout: 8000,
    })
    await nameOf(tile(finder, added._key)).click({button: 'right'})
    await expect(item(page, 'Rename')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
  }
})

test.describe('new folder', () => {
  test('New folder creates "untitled folder" with its name open; Enter stores the title and its slug', async ({
    page,
  }) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha'), media('m1')]})
    const finder = finderOf(page)
    await finder.getByTestId('finder-new-folder').click()
    await expect(renameField(finder)).toBeFocused()
    await expect(renameField(finder)).toHaveValue('untitled folder')
    await expect.poll(async () => (await storedAt(id))[1]?.title).toBe('untitled folder')
    await renameField(finder).fill('Client Délivery 01')
    await renameField(finder).press('Enter')
    await expect(renameField(finder)).toHaveCount(0)
    await expect.poll(async () => (await storedAt(id))[1]?.slug?.current).toBe('client-delivery-01')
    const stored = await storedAt(id)
    expect(stored.map((member) => member._key)).toEqual(['f1', stored[1]!._key, 'm1'])
    expect(stored[1]).toMatchObject({_type: 'finderFolder', title: 'Client Délivery 01', items: []})
    await expect(tile(finder, stored[1]!._key)).toHaveAccessibleName('Client Délivery 01')
  })

  test('a new folder left unnamed with Escape is removed', async ({page}) => {
    const id = await openLab(page, {gallery: [media('m1')]})
    const finder = finderOf(page)
    await finder.getByTestId('finder-new-folder').click()
    await expect(renameField(finder)).toBeFocused()
    await expect.poll(() => storedKeys(id)).toHaveLength(2)
    await renameField(finder).press('Escape')
    await expect(finder.getByTestId('finder-folder')).toHaveCount(0)
    await expect.poll(() => storedKeys(id)).toEqual(['m1'])
  })

  test('a new folder goes to the end of the folder group in mediaFirst, and to the end in mixed', async ({
    page,
  }) => {
    const id = await openLab(page, {
      mediaFirstGallery: [media('m1'), folder('f1', 'Alpha')],
      section: [media('m1'), folder('f1', 'Alpha')],
    })
    for (const field of ['Media first gallery', 'Section gallery'] as const) {
      const finder = finderOf(page, field)
      await finder.getByTestId('finder-new-folder').click()
      await renameField(finder).fill('Beta')
      await renameField(finder).press('Enter')
      await expect.poll(() => storedKeys(id, [], field)).toHaveLength(3)
      expect((await storedKeys(id, [], field)).slice(0, 2)).toEqual(['m1', 'f1'])
    }
  })

  test('an empty level says how to fill it: drop files, and New folder until maxDepth', async ({page}) => {
    await openLab(page, {section: [folder('s', 'Solo')]})
    await expect(finderOf(page).getByText('Drop files here, or use New folder.')).toBeVisible()
    const section = finderOf(page, 'Section gallery')
    await iconOf(tile(section, 's')).dblclick()
    await expect(section.getByText('Solo is empty')).toBeVisible()
    await expect(section.getByText('Drop files here.', {exact: true})).toBeVisible()
  })

  test('New folder is off at maxDepth, in the toolbar and the menus', async ({page}) => {
    await openLab(page, {
      gallery: [folder('a', 'One', [folder('b', 'Two', [folder('c', 'Three')])])],
      section: [folder('s', 'Solo')],
    })
    const finder = finderOf(page)
    const newFolder = finder.getByTestId('finder-new-folder')
    for (const [key, enabled] of [
      ['a', true],
      ['b', true],
      ['c', false],
    ] as const) {
      await iconOf(tile(finder, key)).dblclick()
      if (enabled) await expect(newFolder).toBeEnabled()
      else await expect(newFolder).toBeDisabled()
    }
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'One', 'Two', 'Three'])
    await finder.getByTestId('finder-menu').click()
    await expect(item(page, 'New folder')).toBeDisabled()
    await page.keyboard.press('Escape')

    const section = finderOf(page, 'Section gallery')
    await expect(section.getByTestId('finder-new-folder')).toBeEnabled()
    await iconOf(tile(section, 's')).dblclick()
    await expect.poll(() => crumbNames(section)).toEqual(['Section gallery', 'Solo'])
    await expect(section.getByTestId('finder-new-folder')).toBeDisabled()
  })
})

test.describe('navigation', () => {
  test('a double click opens a folder, the crumbs show the path and a crumb goes back', async ({page}) => {
    await openLab(page, {gallery: [folder('a', 'One', [folder('b', 'Two', [media('m1')])])]})
    const finder = finderOf(page)
    await iconOf(tile(finder, 'a')).dblclick()
    await iconOf(tile(finder, 'b')).dblclick()
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'One', 'Two'])
    await expect(crumbs(finder).last()).toHaveAttribute('aria-current', 'page')
    expect(await shownKeys(finder)).toEqual(['m1'])
    await crumbs(finder).nth(1).click()
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'One'])
    expect(await shownKeys(finder)).toEqual(['b'])
    await crumbs(finder).first().click()
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery'])
  })

  test('the root crumb is a folder icon named after the field, which Sanity labels once', async ({page}) => {
    await openLab(page, {gallery: [folder('a', 'One')]})
    const finder = finderOf(page)
    const root = crumbs(finder).first()
    await expect(root).toHaveAccessibleName('Gallery')
    await expect(root).toHaveText('')
    await expect(page.getByTestId('field-gallery').getByText('Gallery', {exact: true})).toHaveCount(1)
    await iconOf(tile(finder, 'a')).dblclick()
    await expect(crumbs(finder)).toHaveText(['', 'One'])
  })

  test('the form can focus the Finder: a link to the field lands on its tiles', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('a', 'One'), media('m1')]})
    const finder = finderOf(page)
    await expect(finder).toHaveAttribute('id', /.+/)
    await nameOf(tile(finder, 'm1')).click()
    await expect(finder.getByRole('listbox')).toBeFocused()
    // A link to the field makes the form focus it: the focus goes on to the tiles, where the keyboard answers.
    await page.goto(`/structure/finderLab;${id}%2Cpath%3Dgallery`)
    await expect(finder).toBeVisible()
    await page.waitForTimeout(1500)
    await expect(finder.getByRole('listbox')).toBeFocused()
    await page.keyboard.press('End')
    await expect(tile(finder, 'm1')).toHaveAttribute('aria-selected', 'true')
  })

  test('Enter opens the selected folder', async ({page}) => {
    await openLab(page, {gallery: [folder('a', 'One', [media('m1')])]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'a')).click()
    await page.keyboard.press('Enter')
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'One'])
  })

  test('the keyboard still answers after every way of changing level', async ({page}) => {
    await openLab(page, {gallery: [folder('a', 'One', [media('m1'), media('m2')]), media('m3'), media('m4')]})
    const finder = finderOf(page)
    await iconOf(tile(finder, 'a')).dblclick()
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'One'])
    await page.keyboard.press('ControlOrMeta+a')
    await expect(count(finder)).toContainText('2 of 2 selected')
    await crumbs(finder).first().click()
    await page.keyboard.press('ControlOrMeta+a')
    await expect(count(finder)).toContainText('3 of 3 selected')
    await page.keyboard.press('Escape')
    await nameOf(tile(finder, 'a')).click()
    await page.keyboard.press('Enter')
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'One'])
    await page.keyboard.press('ControlOrMeta+a')
    await expect(count(finder)).toContainText('2 of 2 selected')
  })
})

test.describe('rename', () => {
  test('F2 renames a folder and its slug; Escape cancels and an empty name changes nothing', async ({
    page,
  }) => {
    const id = await openLab(page, {gallery: [folder('a', 'One'), folder('b', 'Two')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'a')).click()
    await page.keyboard.press('F2')
    await expect(renameField(finder)).toHaveValue('One')
    await renameField(finder).fill('Two')
    await renameField(finder).press('Enter')
    await expect.poll(async () => (await storedAt(id))[0]?.title).toBe('Two')
    // The slug stays unique among the siblings.
    expect((await storedAt(id))[0]?.slug?.current).toBe('two-2')

    await page.keyboard.press('F2')
    await renameField(finder).fill('Cancelled')
    await renameField(finder).press('Escape')
    await expect(renameField(finder)).toHaveCount(0)
    await page.keyboard.press('F2')
    await renameField(finder).fill('')
    await renameField(finder).press('Enter')
    await expect(renameField(finder)).toHaveCount(0)
    await page.waitForTimeout(1000)
    expect(await storedAt(id)).toMatchObject([
      {_key: 'a', title: 'Two', slug: {current: 'two-2'}},
      {_key: 'b'},
    ])
    await expect(tile(finder, 'a')).toHaveAccessibleName('Two')
  })

  test('the menu Rename and a double click on the name of a selected folder open its name field', async ({
    page,
  }) => {
    const id = await openLab(page, {gallery: [folder('a', 'One')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'a')).click({button: 'right'})
    await item(page, 'Rename').click()
    await renameField(finder).fill('From menu')
    await renameField(finder).press('Enter')
    await expect.poll(async () => (await storedAt(id))[0]?.slug?.current).toBe('from-menu')

    await nameOf(tile(finder, 'a')).click()
    await nameOf(tile(finder, 'a')).dblclick()
    await expect(renameField(finder)).toBeFocused()
    await renameField(finder).fill('From name')
    await renameField(finder).press('Enter')
    await expect.poll(async () => (await storedAt(id))[0]?.title).toBe('From name')
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery'])
  })

  test('renaming a media renames its asset, extension kept; Escape and an empty name change nothing', async ({
    page,
  }) => {
    const id = await openLab(page)
    const finder = finderOf(page)
    const {files, added} = await uploadAndWait(page, finder, id, ['finder-rename-media'])
    const key = added[0]!._key
    const ref = added[0]!.asset!._ref

    await nameOf(tile(finder, key)).click()
    await page.keyboard.press('F2')
    await expect(renameField(finder)).toHaveValue(files[0]!.name.replace(/\.png$/, ''))
    await renameField(finder).fill(`${RUN_PREFIX}renamed`)
    await renameField(finder).press('Enter')
    await expect.poll(() => assetName(ref)).toBe(`${RUN_PREFIX}renamed.png`)
    await expect(tile(finder, key)).toHaveAccessibleName(`${RUN_PREFIX}renamed.png`)

    await page.keyboard.press('F2')
    await renameField(finder).fill(`${RUN_PREFIX}cancelled`)
    await renameField(finder).press('Escape')
    await page.keyboard.press('F2')
    await renameField(finder).fill('')
    await renameField(finder).press('Enter')
    await page.waitForTimeout(1500)
    expect(await assetName(ref)).toBe(`${RUN_PREFIX}renamed.png`)

    await nameOf(tile(finder, key)).dblclick()
    await renameField(finder).fill(`${RUN_PREFIX}again.png`)
    await renameField(finder).press('Enter')
    await expect.poll(() => assetName(ref)).toBe(`${RUN_PREFIX}again.png`)
  })

  test('F2 on a Hero renames it: the typed name shows at once and its heading field is stored', async ({
    page,
  }) => {
    const id = await openLab(page, {
      modules: [
        {_type: 'heroModule', _key: 'h1', heading: 'Welcome'},
        {_type: 'carouselModule', _key: 'c1'},
      ],
    })
    const finder = finderOf(page, 'Modules')
    const stored = async (index: number) => (await storedAt(id, [], 'Modules'))[index]
    await nameOf(tile(finder, 'h1')).click()
    await page.keyboard.press('F2')
    await expect(renameField(finder)).toHaveValue('Welcome')
    await renameField(finder).fill('Hello')
    await renameField(finder).press('Enter')
    await expect(tile(finder, 'h1')).toHaveAccessibleName('Hello')
    await expect.poll(() => stored(0)).toMatchObject({_key: 'h1', _type: 'heroModule', heading: 'Hello'})

    await page.keyboard.press('F2')
    await renameField(finder).fill('Cancelled')
    await renameField(finder).press('Escape')
    await page.keyboard.press('F2')
    await renameField(finder).fill('')
    await renameField(finder).press('Enter')
    await expect(renameField(finder)).toHaveCount(0)
    await expect(tile(finder, 'h1')).toHaveAccessibleName('Hello')

    // A module without a title yet: the field opens empty, from a double click on the name of the selected row.
    await nameOf(tile(finder, 'c1')).click()
    await nameOf(tile(finder, 'c1')).dblclick()
    await expect(renameField(finder)).toHaveValue('')
    // The empty field shows the name the row had.
    await expect(renameField(finder)).toHaveAttribute('placeholder', 'Carousel')
    await renameField(finder).fill('Best of the year')
    await renameField(finder).press('Enter')
    await expect(tile(finder, 'c1')).toHaveAccessibleName('Best of the year')
    await expect.poll(() => stored(1)).toMatchObject({_key: 'c1', title: 'Best of the year'})
    expect((await stored(0))?.heading).toBe('Hello')
  })

  test('a custom rename writes what its function returns: a Testimonial typed "name / role" stores both fields', async ({
    page,
  }) => {
    const id = await openLab(page, {
      modules: [{_type: 'testimonialModule', _key: 'q1', author: 'Ada Lovelace', role: 'Analyst'}],
    })
    const finder = finderOf(page, 'Modules')
    const stored = async () => (await storedAt(id, [], 'Modules'))[0]
    await expect(tile(finder, 'q1')).toHaveAccessibleName('Ada Lovelace / Analyst')
    await nameOf(tile(finder, 'q1')).click()
    await page.keyboard.press('F2')
    await expect(renameField(finder)).toHaveValue('Ada Lovelace / Analyst')
    await renameField(finder).fill('Grace Hopper / Rear admiral')
    await renameField(finder).press('Enter')
    await expect(tile(finder, 'q1')).toHaveAccessibleName('Grace Hopper / Rear admiral')
    await expect.poll(stored).toMatchObject({author: 'Grace Hopper', role: 'Rear admiral'})

    // A name typed without " / " renames the author and keeps the stored role.
    await page.keyboard.press('F2')
    await renameField(finder).fill('Grace B. Hopper')
    await renameField(finder).press('Enter')
    await expect(tile(finder, 'q1')).toHaveAccessibleName('Grace B. Hopper / Rear admiral')
    await expect.poll(stored).toMatchObject({author: 'Grace B. Hopper', role: 'Rear admiral'})

    // Nothing after the " / ": the function returns the role undefined, and the field is unset.
    await page.keyboard.press('F2')
    await renameField(finder).fill('Grace Hopper /')
    await renameField(finder).press('Enter')
    await expect(tile(finder, 'q1')).toHaveAccessibleName('Grace Hopper')
    await expect.poll(async () => (await stored())?.role).toBeUndefined()
    expect((await stored())?.author).toBe('Grace Hopper')
  })

  test('Rename is off for a Contact: its menu entry is disabled and says why, F2 and its name do nothing', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [{_type: 'contactModule', _key: 'k1', title: 'Say hello'}]})
    const finder = finderOf(page, 'Modules')
    await nameOf(tile(finder, 'k1')).click({button: 'right'})
    await expect(item(page, 'Rename')).toBeDisabled()
    await item(page, 'Rename').hover()
    await expect(page.getByText('Rename is off for Contact')).toBeVisible()
    await page.keyboard.press('Escape')

    await nameOf(tile(finder, 'k1')).click()
    await page.keyboard.press('F2')
    await expect(renameField(finder)).toHaveCount(0)
    // The row still has the keyboard: Enter opens its form.
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', {name: 'Edit Say hello'})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('finder-edit')).toHaveCount(0)
    await nameOf(tile(finder, 'k1')).dblclick()
    await page.waitForTimeout(500)
    await expect(renameField(finder)).toHaveCount(0)
    await expect(page.getByTestId('finder-edit')).toHaveCount(0)
    expect((await storedAt(id, [], 'Modules'))[0]).toMatchObject({_key: 'k1', title: 'Say hello'})
  })

  test('a rename that targets a text keeps its lines: Shift+Enter starts one, Enter stores them', async ({
    page,
  }) => {
    const id = await openLab(page, {
      notes: [{_type: 'textModule', _key: 't1', title: 'Note', body: 'Line one\nLine two'}],
    })
    const finder = finderOf(page, 'Notes')
    const body = async () => (await storedAt(id, [], 'Notes'))[0]?.body
    await nameOf(tile(finder, 't1')).click()
    await page.keyboard.press('F2')
    await expect(renameField(finder)).toHaveValue('Line one\nLine two')
    await renameField(finder).fill('First\nSecond')
    await expect(renameField(finder)).toHaveValue('First\nSecond')
    await renameField(finder).press('Enter')
    await expect.poll(body).toBe('First\nSecond')
    expect((await storedAt(id, [], 'Notes'))[0]?.title).toBe('Note')

    await page.keyboard.press('F2')
    await renameField(finder).fill('One')
    await renameField(finder).press('Shift+Enter')
    await expect(renameField(finder)).toBeFocused()
    await page.keyboard.type('Two')
    await renameField(finder).press('Enter')
    await expect.poll(body).toBe('One\nTwo')
  })

  test('on a phone the row menu renames a module in the list @mobile', async ({page, isMobile}) => {
    test.skip(!isMobile, 'touch only')
    const id = await openLab(page, {modules: [{_type: 'textModule', _key: 't1', title: 'About us'}]})
    const finder = finderOf(page, 'Modules')
    await expect(finder.getByTestId('finder-view-list')).toHaveAttribute('aria-pressed', 'true')
    await tile(finder, 't1').getByTestId('finder-tile-menu').tap()
    await item(page, 'Rename').tap()
    await expect(renameField(finder)).toHaveValue('About us')
    await renameField(finder).fill('Our story')
    await renameField(finder).press('Enter')
    await expect(tile(finder, 't1')).toHaveAccessibleName('Our story')
    await expect.poll(async () => (await storedAt(id, [], 'Modules'))[0]?.title).toBe('Our story')
  })
})

test.describe('delete', () => {
  test('Backspace deletes an empty folder or a media at once, and Cmd+Z brings it back', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('a', 'One'), media('m1')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'a')).click()
    await page.keyboard.press('Backspace')
    await expect(page.getByTestId('finder-confirm-delete')).toHaveCount(0)
    await expect(tile(finder, 'a')).toHaveCount(0)
    await expect.poll(() => storedKeys(id)).toEqual(['m1'])
    await expect(page.getByText('1 item deleted')).toBeVisible()
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => storedKeys(id)).toEqual(['a', 'm1'])

    await nameOf(tile(finder, 'm1')).click()
    await page.keyboard.press('Delete')
    await expect(page.getByTestId('finder-confirm-delete')).toHaveCount(0)
    await expect.poll(() => storedKeys(id)).toEqual(['a'])
    await page.getByTestId('finder-undo').click()
    await expect.poll(() => storedKeys(id)).toEqual(['a', 'm1'])
  })

  test('deleting a folder with content asks first, with Delete focused, and can be undone', async ({
    page,
  }) => {
    const id = await openLab(page, {gallery: [folder('a', 'One', [media('m1')]), media('m2')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'a')).click({button: 'right'})
    await item(page, 'Delete folder').click()
    const confirm = page.getByTestId('finder-confirm-delete')
    await expect(confirm).toBeFocused()
    await expect(page.getByRole('dialog', {name: 'Delete One?'})).toBeVisible()
    expect(await storedKeys(id)).toEqual(['a', 'm2'])
    await page.keyboard.press('Enter')
    await expect.poll(() => storedKeys(id)).toEqual(['m2'])
    await page.getByTestId('finder-undo').click()
    await expect.poll(() => storedKeys(id)).toEqual(['a', 'm2'])
    expect(await storedKeys(id, ['a'])).toEqual(['m1'])
  })

  test('a multi-selection of media deletes at once as "Delete N items", and Undo brings it back', async ({
    page,
  }) => {
    const id = await openLab(page, {gallery: [media('m1'), media('m2'), media('m3')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'm1')).click()
    await nameOf(tile(finder, 'm3')).click({modifiers: ['ControlOrMeta']})
    await nameOf(tile(finder, 'm3')).click({button: 'right'})
    await item(page, 'Delete 2 items').click()
    await expect(page.getByTestId('finder-confirm-delete')).toHaveCount(0)
    await expect.poll(() => storedKeys(id)).toEqual(['m2'])
    await expect(finder.getByRole('option')).toHaveCount(1)
    await expect(page.getByText('2 items deleted')).toBeVisible()
    await page.getByTestId('finder-undo').click()
    await expect.poll(() => storedKeys(id)).toEqual(['m1', 'm2', 'm3'])
  })

  test('a selection that holds a folder with content asks before it goes', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('a', 'One', [media('x1')]), media('m1'), media('m2')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'm1')).click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('Backspace')
    await expect(page.getByRole('dialog', {name: 'Delete 3 items?'})).toBeVisible()
    await page.getByRole('button', {name: 'Cancel'}).click()
    await page.waitForTimeout(800)
    expect(await storedKeys(id)).toEqual(['a', 'm1', 'm2'])
  })
})

test.describe('select', () => {
  test('click, Cmd-click, Shift-click, Cmd+A and Escape drive the selection and the footer count', async ({
    page,
  }) => {
    await openLab(page, {gallery: [folder('a', 'One'), media('m1'), media('m2'), media('m3')]})
    const finder = finderOf(page)
    const selected = () =>
      finder
        .locator('[role="option"][aria-selected="true"]')
        .evaluateAll((options) => options.map((option) => (option as HTMLElement).dataset.key))
    await expect(count(finder)).toHaveText('1 folder, 3 items')
    await nameOf(tile(finder, 'm1')).click()
    expect(await selected()).toEqual(['m1'])
    await nameOf(tile(finder, 'm3')).click({modifiers: ['ControlOrMeta']})
    expect(await selected()).toEqual(['m1', 'm3'])
    await expect(count(finder)).toHaveText('2 of 4 selected')
    await nameOf(tile(finder, 'm3')).click({modifiers: ['ControlOrMeta']})
    expect(await selected()).toEqual(['m1'])
    await nameOf(tile(finder, 'a')).click()
    await nameOf(tile(finder, 'm2')).click({modifiers: ['Shift']})
    expect(await selected()).toEqual(['a', 'm1', 'm2'])
    await expect(count(finder)).toContainText('3 of 4 selected')
    await page.keyboard.press('Escape')
    expect(await selected()).toEqual([])
    await expect(count(finder)).toHaveText('1 folder, 3 items')
    await nameOf(tile(finder, 'm2')).click()
    await page.keyboard.press('ControlOrMeta+a')
    await expect(count(finder)).toContainText('4 of 4 selected')
  })

  test('a selected tile shows behind its icon, and the footer weighs the selection', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha')]})
    const finder = finderOf(page)
    const icon = iconOf(tile(finder, 'f1'))
    await expect(icon).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await nameOf(tile(finder, 'f1')).click()
    await expect(icon).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')

    const {added} = await uploadAndWait(page, finder, id, ['finder-size-1', 'finder-size-2', 'finder-size-3'])
    const sizes = await Promise.all(added.map((member) => assetSize(member.asset!._ref)))
    const total = sizes.reduce((sum, size) => sum + size, 0)
    expect(total).toBeLessThan(1000)
    await expect(count(finder)).toHaveText(`1 folder, 3 items / ${total} B`)
    await nameOf(tile(finder, added[0]!._key)).click()
    await nameOf(tile(finder, added[2]!._key)).click({modifiers: ['ControlOrMeta']})
    await expect(count(finder)).toHaveText(`2 of 4 selected / ${sizes[0]! + sizes[2]!} B`)
  })

  test('a marquee from the empty canvas selects the tiles it crosses', async ({page}) => {
    await openLab(page, {gallery: [media('m1'), media('m2'), media('m3')]})
    const finder = finderOf(page)
    const grid = finder.getByRole('listbox')
    await grid.scrollIntoViewIfNeeded()
    const box = (await grid.boundingBox())!
    const second = (await tile(finder, 'm2').boundingBox())!
    await page.mouse.move(box.x - 8, box.y - 8)
    await page.mouse.down()
    await page.mouse.move(second.x + second.width / 2, second.y + 40, {steps: 10})
    await page.mouse.up()
    await expect(count(finder)).toHaveText('2 of 3 selected')
    await expect(tile(finder, 'm1')).toHaveAttribute('aria-selected', 'true')
    await expect(tile(finder, 'm2')).toHaveAttribute('aria-selected', 'true')
    await expect(tile(finder, 'm3')).toHaveAttribute('aria-selected', 'false')
  })
})

test.describe('reorder', () => {
  test('in mixed, a drag puts a media before a folder and the stored order follows the display', async ({
    page,
  }) => {
    const id = await openLab(page, {section: [media('m1'), folder('f1', 'Alpha'), media('m2'), media('m3')]})
    const finder = finderOf(page, 'Section gallery')
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'm3')),
      () => beforePoint(tile(finder, 'f1')),
    )
    await expect.poll(() => storedKeys(id, [], 'Section gallery')).toEqual(['m1', 'm3', 'f1', 'm2'])
    expect(await shownKeys(finder)).toEqual(['m1', 'm3', 'f1', 'm2'])
  })

  test('in foldersFirst, a media dragged past the folders stops at the head of the media group', async ({
    page,
  }) => {
    const id = await openLab(page, {
      gallery: [folder('f1', 'Alpha'), folder('f2', 'Beta'), media('m1'), media('m2')],
    })
    const finder = finderOf(page)
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'm2')),
      () => beforePoint(tile(finder, 'f1')),
    )
    await expect.poll(() => storedKeys(id)).toEqual(['f1', 'f2', 'm2', 'm1'])
    expect(await shownKeys(finder)).toEqual(['f1', 'f2', 'm2', 'm1'])
  })

  test('in mediaFirst, a folder dragged past the media stops at the head of the folder group', async ({
    page,
  }) => {
    const id = await openLab(page, {
      mediaFirstGallery: [media('m1'), media('m2'), folder('f1', 'Alpha'), folder('f2', 'Beta')],
    })
    const finder = finderOf(page, 'Media first gallery')
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'f2')),
      () => beforePoint(tile(finder, 'm1')),
    )
    await expect.poll(() => storedKeys(id, [], 'Media first gallery')).toEqual(['m1', 'm2', 'f2', 'f1'])
    expect(await shownKeys(finder)).toEqual(['m1', 'm2', 'f2', 'f1'])
  })

  test('Alt+arrow keys move the selected tile inside its group, with one patch', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha'), media('m1'), media('m2'), media('m3')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'm1')).click()
    const before = (await draftOf(id))!._rev
    await page.keyboard.press('Alt+ArrowRight')
    await page.keyboard.press('Alt+ArrowRight')
    await expect(async () => expect(await shownKeys(finder)).toEqual(['f1', 'm2', 'm3', 'm1'])).toPass()
    await expect.poll(() => storedKeys(id)).toEqual(['f1', 'm2', 'm3', 'm1'])
    // The tile stays the selected one, and a move past the edge of its group writes nothing.
    await expect(tile(finder, 'm1')).toHaveAttribute('aria-selected', 'true')
    await nameOf(tile(finder, 'm2')).click()
    const rev = (await draftOf(id))!._rev
    expect(rev).not.toBe(before)
    await page.keyboard.press('Alt+ArrowLeft')
    await page.waitForTimeout(1000)
    expect((await draftOf(id))!._rev).toBe(rev)
    expect(await shownKeys(finder)).toEqual(['f1', 'm2', 'm3', 'm1'])
  })

  test('arrow keys, Home and End move the selection and never the tiles', async ({page}) => {
    const id = await openLab(page, {
      gallery: [folder('f1', 'Alpha'), folder('f2', 'Beta'), media('m1'), media('m2'), media('m3')],
    })
    const finder = finderOf(page)
    const grid = finder.getByRole('listbox')
    const selected = () =>
      finder
        .locator('[role="option"][aria-selected="true"]')
        .evaluateAll((options) => options.map((option) => (option as HTMLElement).dataset.key))
    const rev = (await draftOf(id))!._rev
    await expect(grid).toHaveAttribute('tabindex', '0')
    await expect(tile(finder, 'f1').getByTestId('finder-tile-menu')).toHaveAttribute('tabindex', '-1')
    // With nothing selected the first arrow takes the first tile.
    await grid.focus()
    await expect(grid).not.toHaveAttribute('aria-activedescendant')
    await page.keyboard.press('ArrowRight')
    expect(await selected()).toEqual(['f1'])
    await expect(grid).toHaveAttribute(
      'aria-activedescendant',
      (await tile(finder, 'f1').getAttribute('id'))!,
    )
    await page.keyboard.press('ArrowRight')
    expect(await selected()).toEqual(['f2'])
    await page.keyboard.press('ArrowRight')
    expect(await selected()).toEqual(['m1'])
    await page.keyboard.press('ArrowLeft')
    expect(await selected()).toEqual(['f2'])
    // Down goes to the nearest tile of the next row: the media start their own.
    await page.keyboard.press('ArrowDown')
    expect(await selected()).toEqual(['m2'])
    await page.keyboard.press('ArrowDown')
    expect(await selected()).toEqual(['m2'])
    await page.keyboard.press('ArrowUp')
    expect(await selected()).toEqual(['f2'])
    await page.keyboard.press('End')
    expect(await selected()).toEqual(['m3'])
    await page.keyboard.press('Home')
    expect(await selected()).toEqual(['f1'])
    await expect(tile(finder, 'f1')).toHaveCSS('outline-style', 'solid')
    await expect(tile(finder, 'f2')).toHaveCSS('outline-style', 'none')
    await page.keyboard.press('Enter')
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'Alpha'])
    expect((await draftOf(id))!._rev).toBe(rev)
    expect(await storedKeys(id)).toEqual(['f1', 'f2', 'm1', 'm2', 'm3'])
  })

  test('an arrow move still waiting for its patch is written before the next change', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('a', 'One'), folder('b', 'Two'), folder('c', 'Three')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'a')).click()
    await page.keyboard.press('Alt+ArrowRight')
    await finder.getByTestId('finder-new-folder').click()
    await renameField(finder).fill('Four')
    await renameField(finder).press('Enter')
    await expect.poll(() => storedKeys(id)).toHaveLength(4)
    expect((await storedKeys(id)).slice(0, 3)).toEqual(['b', 'a', 'c'])
    await expect.poll(async () => (await storedAt(id))[3]?.title).toBe('Four')

    // Opening a folder right after the arrow writes the order too.
    await nameOf(tile(finder, 'c')).click()
    await page.keyboard.press('Alt+ArrowLeft')
    await page.keyboard.press('Enter')
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'Three'])
    await expect.poll(async () => (await storedKeys(id)).slice(0, 3)).toEqual(['b', 'c', 'a'])
  })

  test('a carried tile deleted elsewhere during the drag leaves the others to drop', async ({page}) => {
    const id = await openLab(page, {section: [media('m1'), media('m2'), media('m3'), media('m4')]})
    const finder = finderOf(page, 'Section gallery')
    await nameOf(tile(finder, 'm1')).click()
    await nameOf(tile(finder, 'm2')).click({modifiers: ['ControlOrMeta']})
    await tile(finder, 'm4').scrollIntoViewIfNeeded()
    const from = await grabPoint(tile(finder, 'm1'))
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 8, from.y + 4, {steps: 4})
    await expect(finder.locator('[data-fan="m2"]')).toHaveCount(1)
    await patchDraft(id, {unset: ['section.gallery[_key=="m2"]']})
    await expect(finder.locator('[data-fan="m2"]')).toHaveCount(0)
    const target = await beforePoint(tile(finder, 'm4'))
    await page.mouse.move(target.x, target.y, {steps: 25})
    await page.waitForTimeout(300)
    await page.mouse.up()
    // Dropped on the slot of `m4`, the tile takes its place.
    await expect.poll(() => storedKeys(id, [], 'Section gallery')).toEqual(['m3', 'm4', 'm1'])
  })

  test('in a long level the header stays in view, and a tile carried to the edge scrolls the pane', async ({
    page,
  }) => {
    const keys = Array.from({length: 40}, (_, index) => `m${index}`)
    const id = await openLab(page, {section: keys.map((key) => media(key))})
    const finder = finderOf(page, 'Section gallery')
    await tile(finder, 'm39').scrollIntoViewIfNeeded()
    await expect(finder.getByTestId('finder-upload')).toBeInViewport()
    await expect(crumbs(finder).first()).toBeInViewport()

    await tile(finder, 'm0').scrollIntoViewIfNeeded()
    // What scrolls the form, found the way the Finder finds it.
    const pane = await finder.evaluateHandle((root) => {
      for (let parent = root.parentElement; parent; parent = parent.parentElement)
        if (
          /auto|scroll/.test(getComputedStyle(parent).overflowY) &&
          parent.scrollHeight > parent.clientHeight
        )
          return parent
      throw new Error('no scrolling pane')
    })
    const bottom = await pane.evaluate((element) => element.getBoundingClientRect().bottom)
    const scrolled = () => pane.evaluate((element) => element.scrollTop)
    const from = await grabPoint(tile(finder, 'm0'))
    const start = await scrolled()
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 8, from.y + 4, {steps: 4})
    await page.mouse.move(from.x + 8, bottom - 12, {steps: 20})
    await expect.poll(scrolled).toBeGreaterThan(start + 600)
    await page.mouse.up()
    // Further than any slot the pane showed before it scrolled.
    await expect
      .poll(async () => (await storedKeys(id, [], 'Section gallery')).indexOf('m0'))
      .toBeGreaterThan(19)
    expect((await storedKeys(id, [], 'Section gallery')).toSorted()).toEqual(keys.toSorted())
  })

  test('over a folder the carried tile shrinks and the folder shows as the target', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha'), media('m1'), media('m2')]})
    const finder = finderOf(page)
    const width = async () => (await tile(finder, 'm2').boundingBox())!.width
    const rest = await width()
    const into = await intoPoint(tile(finder, 'f1'))
    const from = await grabPoint(tile(finder, 'm2'))
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 8, from.y + 4, {steps: 4})
    await page.mouse.move(into.x, into.y, {steps: 25})
    await expect(tile(finder, 'f1').locator('[data-target]')).toHaveCount(1)
    await expect.poll(width).toBeLessThan(rest * 0.6)
    await page.mouse.up()
    await expect.poll(() => storedKeys(id, ['f1'])).toEqual(['m2'])
  })

  test('a selection of both kinds does not drag in a grouped level, and says why', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha'), folder('f2', 'Beta'), media('m1')]})
    const finder = finderOf(page)
    const rev = (await draftOf(id))!._rev
    await nameOf(tile(finder, 'f1')).click()
    await nameOf(tile(finder, 'm1')).click({modifiers: ['ControlOrMeta']})
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'm1')),
      () => intoPoint(tile(finder, 'f2')),
    )
    await expect(page.getByText('Select only folders or only media to move them').first()).toBeVisible()
    await page.waitForTimeout(800)
    expect((await draftOf(id))!._rev).toBe(rev)
  })

  test('a press the browser cancels leaves the tile at rest', async ({page}) => {
    await openLab(page, {gallery: [media('m1'), media('m2')]})
    const finder = finderOf(page)
    const width = async () => (await tile(finder, 'm1').boundingBox())!.width
    const rest = await width()
    const grab = await grabPoint(tile(finder, 'm1'))
    await page.mouse.move(grab.x, grab.y)
    await page.mouse.down()
    await expect.poll(width).toBeLessThan(rest - 4)
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel')))
    await expect.poll(width).toBeCloseTo(rest, 0)
    await page.mouse.up()
  })

  test('data stored mixed shows grouped by kind without any write on load', async ({page}) => {
    const mixed = [media('m1'), folder('f1', 'Alpha'), media('m2'), folder('f2', 'Beta')]
    const id = await openLab(page, {gallery: mixed, mediaFirstGallery: mixed, section: mixed})
    const rev = (await draftOf(id))!._rev
    await expect(finderOf(page).getByRole('group', {name: 'Folders'}).getByRole('option')).toHaveCount(2)
    expect(await shownKeys(finderOf(page))).toEqual(['f1', 'f2', 'm1', 'm2'])
    // Each group of a grouped level is labelled, in the order it shows; a free order has none.
    const labels = (field: Parameters<typeof finderOf>[1]) =>
      finderOf(page, field)
        .getByRole('listbox')
        .getByText(/^(Folders|Media)$/)
    await expect(labels('Gallery')).toHaveText(['Folders', 'Media'])
    await expect(labels('Media first gallery')).toHaveText(['Media', 'Folders'])
    await expect(labels('Section gallery')).toHaveCount(0)
    expect(await shownKeys(finderOf(page, 'Media first gallery'))).toEqual(['m1', 'm2', 'f1', 'f2'])
    expect(await shownKeys(finderOf(page, 'Section gallery'))).toEqual(['m1', 'f1', 'm2', 'f2'])
    await page.waitForTimeout(4000)
    expect((await draftOf(id))!._rev).toBe(rev)
    expect(await storedKeys(id)).toEqual(['m1', 'f1', 'm2', 'f2'])

    // A reorder of the media keeps the folders where they are stored.
    const finder = finderOf(page)
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'm2')),
      () => beforePoint(tile(finder, 'm1')),
    )
    await expect
      .poll(async () => (await storedKeys(id)).filter((key) => key.startsWith('m')))
      .toEqual(['m2', 'm1'])
    expect((await storedKeys(id)).filter((key) => key.startsWith('f'))).toEqual(['f1', 'f2'])
    expect(await shownKeys(finder)).toEqual(['f1', 'f2', 'm2', 'm1'])
  })
})

test.describe('move', () => {
  test('a media dropped on a folder tile moves into it', async ({page}) => {
    const id = await openLab(page, {
      gallery: [folder('f1', 'Alpha', [media('x1')]), media('m1'), media('m2')],
    })
    const finder = finderOf(page)
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'm2')),
      () => intoPoint(tile(finder, 'f1')),
    )
    await expect.poll(() => storedKeys(id)).toEqual(['f1', 'm1'])
    expect(await storedKeys(id, ['f1'])).toEqual(['x1', 'm2'])
    await expect(page.getByText('1 item moved to Alpha')).toBeVisible()
  })

  test('a media dropped on a crumb moves out to that level', async ({page}) => {
    const id = await openLab(page, {
      gallery: [folder('f1', 'Alpha', [media('x1'), media('x2')]), media('m1')],
    })
    const finder = finderOf(page)
    await iconOf(tile(finder, 'f1')).dblclick()
    const crumb = (await crumbs(finder).first().boundingBox())!
    const from = await grabPoint(tile(finder, 'x2'))
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 8, from.y + 4, {steps: 4})
    // On its way the tile crosses the header, which stays in view: it shows over the bar, never under it.
    await page.mouse.move(crumb.x + 160, crumb.y + crumb.height / 2, {steps: 25})
    await page.waitForTimeout(400)
    const name = (await nameOf(tile(finder, 'x2')).boundingBox())!
    const point = [name.x + name.width / 2, name.y + name.height / 2] as const
    expect(Math.abs(point[1] - (crumb.y + crumb.height / 2))).toBeLessThan(crumb.height)
    const top = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x!, y!)?.closest<HTMLElement>('[data-key]')?.dataset.key,
      point,
    )
    expect(top).toBe('x2')
    await page.mouse.move(crumb.x + crumb.width / 2, crumb.y + crumb.height / 2, {steps: 10})
    await page.waitForTimeout(300)
    await page.mouse.up()
    await expect.poll(() => storedKeys(id)).toEqual(['f1', 'm1', 'x2'])
    expect(await storedKeys(id, ['f1'])).toEqual(['x1'])
  })

  test('"Move to…" lists the levels above and the folders of the level, and moves there', async ({page}) => {
    const id = await openLab(page, {
      gallery: [
        folder('a', 'Deep', [folder('b', 'Deeper', [folder('c', 'Deepest')])]),
        folder('h', 'Host', [folder('i', 'Inner')]),
        media('m1'),
        media('m2'),
      ],
    })
    const finder = finderOf(page)
    // A folder is never offered itself, and one that would nest too deep is refused.
    await nameOf(tile(finder, 'a')).click({button: 'right'})
    await moveTo(page).click()
    await expect(menu(page).last().getByRole('menuitem')).toHaveText(['Host'])
    await expect(item(page, 'Host')).toBeDisabled()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)

    await nameOf(tile(finder, 'm1')).click({button: 'right'})
    await moveTo(page).click()
    await expect(menu(page).last().getByRole('menuitem')).toHaveText(['Deep', 'Host'])
    await item(page, 'Host').click()
    await expect.poll(() => storedKeys(id, ['h'])).toEqual(['i', 'm1'])
    await expect(page.getByText('1 item moved to Host')).toBeVisible()

    await iconOf(tile(finder, 'h')).dblclick()
    await nameOf(tile(finder, 'm1')).click({button: 'right'})
    await moveTo(page).click()
    await expect(menu(page).last().getByRole('menuitem')).toHaveText(['Gallery', 'Inner'])
    await item(page, 'Gallery').click()
    await expect.poll(() => storedKeys(id)).toEqual(['a', 'h', 'm2', 'm1'])
    expect(await storedKeys(id, ['h'])).toEqual(['i'])
  })

  test('the selection menu moves every selected item with "Move to…"', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha'), media('m1'), media('m2'), media('m3')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'm1')).click()
    await nameOf(tile(finder, 'm3')).click({modifiers: ['ControlOrMeta']})
    await nameOf(tile(finder, 'm3')).click({button: 'right'})
    await moveTo(page).click()
    await item(page, 'Alpha').click()
    await expect.poll(() => storedKeys(id, ['f1'])).toEqual(['m1', 'm3'])
    expect(await storedKeys(id)).toEqual(['f1', 'm2'])
    await page.getByTestId('finder-undo').click()
    await expect.poll(() => storedKeys(id)).toEqual(['f1', 'm1', 'm2', 'm3'])
  })

  test('"Move earlier" and "Move later" move a tile one place, and are off at the ends', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha'), media('m1'), media('m2'), media('m3')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'm1')).click({button: 'right'})
    await expect(item(page, 'Move earlier')).toBeDisabled()
    await item(page, 'Move later').click()
    await expect.poll(() => storedKeys(id)).toEqual(['f1', 'm2', 'm1', 'm3'])
    await nameOf(tile(finder, 'm3')).click({button: 'right'})
    await expect(item(page, 'Move later')).toBeDisabled()
    await item(page, 'Move earlier').click()
    await expect.poll(() => storedKeys(id)).toEqual(['f1', 'm2', 'm3', 'm1'])
    // The only folder of a grouped level has nowhere to go.
    await nameOf(tile(finder, 'f1')).click({button: 'right'})
    await expect(item(page, 'Move earlier')).toBeDisabled()
    await expect(item(page, 'Move later')).toBeDisabled()
  })

  test('Cmd+Z and the toast Undo restore a move', async ({page}) => {
    const original = [folder('f1', 'Alpha'), media('m1'), media('m2')]
    const id = await openLab(page, {gallery: original})
    const finder = finderOf(page)
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'm1')),
      () => intoPoint(tile(finder, 'f1')),
    )
    await expect.poll(() => storedKeys(id, ['f1'])).toEqual(['m1'])
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => storedKeys(id)).toEqual(['f1', 'm1', 'm2'])
    expect(await storedKeys(id, ['f1'])).toEqual([])

    await dragTo(
      page,
      () => grabPoint(tile(finder, 'm2')),
      () => intoPoint(tile(finder, 'f1')),
    )
    await expect.poll(() => storedKeys(id, ['f1'])).toEqual(['m2'])
    await page.getByTestId('finder-undo').click()
    await expect.poll(() => storedKeys(id)).toEqual(['f1', 'm1', 'm2'])
    expect(await storedKeys(id, ['f1'])).toEqual([])
  })

  test('Undo is refused once a member changed elsewhere, and nothing is restored', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha'), media('m1'), media('m2')]})
    const finder = finderOf(page)
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'm1')),
      () => intoPoint(tile(finder, 'f1')),
    )
    await expect.poll(() => storedKeys(id, ['f1'])).toEqual(['m1'])
    await patchDraft(id, {set: {'gallery[_key=="m2"].caption': 'e2e caption'}})
    // The Studio hears of the change through its listener, a moment after the write.
    await page.waitForTimeout(2500)
    await page.keyboard.press('ControlOrMeta+z')
    await expect(page.getByText("Can't undo: the content changed since")).toBeVisible()
    await page.waitForTimeout(1000)
    expect(await storedKeys(id, ['f1'])).toEqual(['m1'])
    expect(await storedAt(id)).toMatchObject([{_key: 'f1'}, {_key: 'm2', caption: 'e2e caption'}])
  })

  test('a folder that would pass maxDepth is refused with a reason, and nothing is written', async ({
    page,
  }) => {
    const id = await openLab(page, {
      gallery: [folder('a', 'Deep', [folder('b', 'Deeper', [folder('c', 'Deepest')])]), folder('h', 'Host')],
    })
    const finder = finderOf(page)
    const rev = (await draftOf(id))!._rev
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'a')),
      () => intoPoint(tile(finder, 'h')),
    )
    await expect(page.getByText('Folders nest 3 levels deep at most')).toBeVisible()
    await page.waitForTimeout(1000)
    expect((await draftOf(id))!._rev).toBe(rev)
  })

  test('a folder dropped on itself goes nowhere', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('a', 'One'), folder('b', 'Two')]})
    const finder = finderOf(page)
    const rev = (await draftOf(id))!._rev
    const start = await intoPoint(tile(finder, 'a'))
    await dragTo(
      page,
      async () => start,
      async () => ({x: start.x + 2, y: start.y + 2}),
    )
    await page.waitForTimeout(1000)
    expect((await draftOf(id))!._rev).toBe(rev)
    expect(await storedKeys(id)).toEqual(['a', 'b'])
  })
})

test('the nested Section gallery writes under section.gallery', async ({page}) => {
  const id = await openLab(page)
  const finder = finderOf(page, 'Section gallery')
  await finder.getByTestId('finder-new-folder').click()
  await renameField(finder).fill('Nested')
  await renameField(finder).press('Enter')
  await expect.poll(async () => (await draftOf(id))?.section?.gallery?.[0]?.slug?.current).toBe('nested')
  await uploadByButton(page, finder, [pngFile('finder-section')])
  await expect.poll(async () => (await draftOf(id))?.section?.gallery?.length).toBe(2)
  const draft = await draftOf(id)
  expect(draft?.section?.gallery?.[1]?._type).toBe('image')
  expect(draft?.gallery ?? []).toEqual([])
})

test('Edit opens the form of a member, at any depth: what is typed there is stored on the member', async ({
  page,
}) => {
  const id = await openLab(page, {
    imagesOnly: [media('m1'), folder('f1', 'Alpha', [media('x1')])],
    gallery: [{_type: 'video', _key: 'v1'}],
  })
  const finder = finderOf(page, 'Images only')
  const form = page.getByTestId('finder-edit')
  await nameOf(tile(finder, 'm1')).click({button: 'right'})
  await item(page, 'Edit').click()
  await expect(page.getByRole('dialog', {name: 'Edit Image'})).toBeVisible()
  await form.getByLabel('Caption').fill('At the root')
  await expect.poll(async () => (await storedAt(id, [], 'Images only'))[0]?.caption).toBe('At the root')
  // The arrow keys belong to the field being typed in, not to the tiles behind the dialog.
  await form.getByLabel('Caption').press('Home')
  await form.getByLabel('Caption').press('Backspace')
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)
  expect(await storedKeys(id, [], 'Images only')).toEqual(['m1', 'f1'])

  await iconOf(tile(finder, 'f1')).dblclick()
  await tile(finder, 'x1').getByTestId('finder-tile-menu').click()
  await item(page, 'Edit').click()
  await form.getByLabel('Caption').fill('In a folder')
  await expect.poll(async () => (await storedAt(id, ['f1'], 'Images only'))[0]?.caption).toBe('In a folder')
  await form.getByRole('button', {name: 'Close dialog'}).click()
  await expect(form).toHaveCount(0)
  expect((await storedAt(id, [], 'Images only'))[0]?.caption).toBe('At the root')

  // Any member type opens its own form, here a video that holds no asset; a folder has none to open.
  const gallery = finderOf(page)
  await nameOf(tile(gallery, 'v1')).click({button: 'right'})
  await item(page, 'Edit').click()
  await expect(form.getByText('Video').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)
  await nameOf(tile(finder, 'x1')).click({button: 'right'})
  await expect(item(page, 'Edit')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await crumbs(finder).first().click()
  await nameOf(tile(finder, 'f1')).click({button: 'right'})
  await expect(item(page, 'Open')).toBeVisible()
  await expect(item(page, 'Edit')).toHaveCount(0)
})

test('the preview opens on a media, steps with its buttons and the arrow keys, and Escape closes it', async ({
  page,
}) => {
  const id = await openLab(page, {gallery: [folder('f1', 'Alpha')]})
  const finder = finderOf(page)
  const {files, added} = await uploadAndWait(page, finder, id, ['finder-p1', 'finder-p2', 'finder-p3'])
  const preview = page.getByTestId('finder-preview')
  const counter = (text: string) => expect(preview).toContainText(text)

  await nameOf(tile(finder, added[0]!._key)).dblclick()
  await counter('1 / 3')
  await expect(preview).toContainText(files[0]!.name)
  await expect(preview.getByRole('img', {name: files[0]!.name})).toBeVisible()
  await expect(preview.getByRole('button', {name: 'Previous'})).toBeDisabled()
  await page.keyboard.press('ArrowRight')
  await counter('2 / 3')
  await page.keyboard.press('ArrowRight')
  await counter('3 / 3')
  await expect(preview).toContainText(files[2]!.name)
  await expect(preview.getByRole('button', {name: 'Next'})).toBeDisabled()
  await preview.getByRole('button', {name: 'Previous'}).click()
  await counter('2 / 3')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)

  await page.keyboard.press('Enter')
  await counter('1 / 3')
  await preview.getByRole('button', {name: 'Next'}).click()
  await counter('2 / 3')
  await expect(preview).toContainText(files[1]!.name)
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await page.keyboard.press(' ')
  await counter('1 / 3')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect.poll(() => crumbNames(finder)).toEqual(['Gallery'])
})

test('Escape still closes the preview after a footer button reached either end', async ({page}) => {
  const id = await openLab(page)
  const finder = finderOf(page)
  const {added} = await uploadAndWait(page, finder, id, ['finder-edge-1', 'finder-edge-2'])
  const preview = page.getByTestId('finder-preview')
  await nameOf(tile(finder, added[0]!._key)).dblclick()
  await preview.getByRole('button', {name: 'Next'}).click()
  await expect(preview).toContainText('2 / 2')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0, {timeout: 3000})

  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await expect(preview).toContainText('2 / 2')
  await preview.getByRole('button', {name: 'Previous'}).click()
  await expect(preview).toContainText('1 / 2')
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0, {timeout: 3000})
})

test('zoom changes the tile size in every Finder and is kept in localStorage across a reload', async ({
  page,
}) => {
  await openLab(page, {gallery: [folder('f1', 'Alpha')], section: [folder('s1', 'Solo')]})
  const finder = finderOf(page)
  const width = async () => (await iconOf(tile(finder, 'f1')).boundingBox())!.width
  const other = async () => (await iconOf(tile(finderOf(page, 'Section gallery'), 's1')).boundingBox())!.width
  const base = await width()
  expect(await other()).toBeCloseTo(base, 0)
  await finder.getByTestId('finder-zoom-in').click()
  await expect.poll(width).toBeGreaterThan(base)
  expect(await page.evaluate(() => localStorage.getItem('finder:zoom'))).toBe('1.25')
  const zoomed = await width()
  await expect.poll(other).toBeCloseTo(zoomed, 0)
  await page.reload()
  await expect(finderOf(page)).toBeVisible()
  await expect.poll(width).toBeCloseTo(zoomed, 0)
  await finder.getByTestId('finder-zoom-out').click()
  await finder.getByTestId('finder-zoom-out').click()
  await expect.poll(width).toBeLessThan(base)
  expect(await page.evaluate(() => localStorage.getItem('finder:zoom'))).toBe('0.875')
})

test.describe('menus', () => {
  const tileActions = [
    'Open',
    'Rename',
    'Duplicate',
    'Copy',
    'Move to…',
    'Move earlier',
    'Move later',
    'Delete folder',
  ]

  test('right-click on a tile and its "..." button offer Open, Rename, the moves and Delete', async ({
    page,
  }) => {
    await openLab(page, {gallery: [folder('f1', 'Alpha', [folder('g1', 'Inner')])]})
    const finder = finderOf(page)
    await iconOf(tile(finder, 'f1')).dblclick()
    await nameOf(tile(finder, 'g1')).click({button: 'right'})
    await expect(entries(page)).toHaveText(tileActions)
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await tile(finder, 'g1').getByTestId('finder-tile-menu').click()
    await expect(entries(page)).toHaveText(tileActions)
    await item(page, 'Open').click()
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'Alpha', 'Inner'])
  })

  test('Escape closes a menu and leaves the selection as it was', async ({page}) => {
    await openLab(page, {gallery: [folder('a', 'One'), media('m1')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'm1')).click()
    for (const open of [
      () => finder.getByTestId('finder-menu').click(),
      () => nameOf(tile(finder, 'm1')).click({button: 'right'}),
      () => tile(finder, 'm1').getByTestId('finder-tile-menu').click(),
    ]) {
      await open()
      await expect(menu(page)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu(page)).toHaveCount(0)
      await page.waitForTimeout(300)
      await expect(tile(finder, 'm1')).toHaveAttribute('aria-selected', 'true')
    }
    // With no menu open, Escape clears it.
    await finder.getByRole('listbox').focus()
    await page.keyboard.press('Escape')
    await expect(tile(finder, 'm1')).toHaveAttribute('aria-selected', 'false')
  })

  test('right-click on empty space and the toolbar menu offer Upload and New folder', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha')]})
    const finder = finderOf(page)
    const grid = finder.getByRole('listbox')
    const box = (await grid.boundingBox())!
    await page.mouse.click(box.x + box.width - 10, box.y + box.height - 10, {button: 'right'})
    await expect(entries(page)).toHaveText(['Upload', 'New folder', 'Paste'])
    await item(page, 'New folder').click()
    await expect(renameField(finder)).toBeFocused()
    await renameField(finder).fill('From canvas')
    await renameField(finder).press('Enter')
    await expect.poll(() => storedKeys(id)).toHaveLength(2)
    // The named folder stays selected: Escape clears it, so the menu holds the level's actions only.
    await page.keyboard.press('Escape')
    await finder.getByTestId('finder-menu').click()
    await expect(entries(page)).toHaveText(['Upload', 'New folder', 'Paste'])
    await page.keyboard.press('Escape')
    await nameOf(tile(finder, 'f1')).click()
    await finder.getByTestId('finder-menu').click()
    await expect(entries(page)).toHaveText([
      'Upload',
      'New folder',
      'Paste',
      'Open',
      'Rename',
      'Duplicate',
      'Copy',
      'Move to…',
      'Move earlier',
      'Move later',
      'Delete folder',
    ])
    const chooser = page.waitForEvent('filechooser')
    await item(page, 'Upload').click()
    await (await chooser).setFiles(pngFile('finder-menu-upload'))
    await expect.poll(() => storedKeys(id)).toHaveLength(3)
  })

  test('the "..." button of a tile on the bottom edge of the pane still opens its menu', async ({page}) => {
    await openLab(page, {modules: [folder('s1', 'Intro')]})
    const button = tile(finderOf(page, 'Modules'), 's1').getByTestId('finder-tile-menu')
    for (const past of [0, 8]) {
      const below = await button.evaluate((element, past) => {
        let pane = element.parentElement!
        while (
          !/auto|scroll/.test(getComputedStyle(pane).overflowY) ||
          pane.scrollHeight <= pane.clientHeight
        )
          pane = pane.parentElement!
        const top = element.getBoundingClientRect().bottom - pane.getBoundingClientRect().bottom - past
        pane.scrollBy({top, behavior: 'instant'})
        return element.getBoundingClientRect().bottom - pane.getBoundingClientRect().bottom
      }, past)
      expect(below).toBeCloseTo(past, 0)
      const box = (await button.boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + 4)
      await expect(item(page, 'Rename')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(menu(page)).toHaveCount(0)
    }
  })
})

test.describe('touch @mobile', () => {
  test.skip(({isMobile}) => !isMobile, 'touch only')

  test('the header sticks below the pane header once the form scrolls', async ({page}) => {
    await openLab(page, {gallery: Array.from({length: 12}, (_, i) => media(`m${i}`))})
    const finder = finderOf(page)
    const bar = finder.locator('[data-bar="header"]')
    await finder.evaluate((element) => element.scrollIntoView({block: 'start'}))
    await finder.evaluate((element) => {
      let node = element.parentElement
      while (node && !/auto|scroll/.test(getComputedStyle(node).overflowY)) node = node.parentElement
      node?.scrollBy(0, 300)
    })
    const paneHeader = page.getByTestId('pane-header')
    await expect
      .poll(async () => (await bar.boundingBox())!.y - (await paneHeader.boundingBox())!.y)
      .toBeGreaterThanOrEqual((await paneHeader.boundingBox())!.height - 1)
    const top = await bar.boundingBox()
    const atBar = await page.evaluate(
      ({x, y}) => document.elementFromPoint(x, y)?.closest('[data-bar]') !== null,
      {
        x: top!.x + top!.width / 2,
        y: top!.y + top!.height / 2,
      },
    )
    expect(atBar).toBe(true)
  })

  test('the tile "..." menu opens, renames and deletes a folder', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('a', 'One', [media('m1')]), folder('b', 'Two')]})
    const finder = finderOf(page)
    await tile(finder, 'b').getByTestId('finder-tile-menu').tap()
    await expect(entries(page)).toHaveText([
      'Open',
      'Rename',
      'Duplicate',
      'Copy',
      'Move to…',
      'Move earlier',
      'Move later',
      'Delete folder',
    ])
    await item(page, 'Rename').tap()
    await renameField(finder).fill('Renamed')
    await renameField(finder).press('Enter')
    await expect.poll(async () => (await storedAt(id))[1]?.slug?.current).toBe('renamed')

    await tile(finder, 'b').getByTestId('finder-tile-menu').tap()
    await item(page, 'Delete folder').tap()
    await expect.poll(() => storedKeys(id)).toEqual(['a'])

    await tile(finder, 'a').getByTestId('finder-tile-menu').tap()
    await item(page, 'Open').tap()
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'One'])
  })

  test('the tile menu moves a media into a folder, back with Undo, and one place later', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('a', 'One'), media('m1'), media('m2')]})
    const finder = finderOf(page)
    await tile(finder, 'm1').getByTestId('finder-tile-menu').tap()
    await moveTo(page).tap()
    await item(page, 'One').tap()
    await expect.poll(() => storedKeys(id, ['a'])).toEqual(['m1'])
    await page.getByTestId('finder-undo').tap()
    await expect.poll(() => storedKeys(id)).toEqual(['a', 'm1', 'm2'])
    expect(await storedKeys(id, ['a'])).toEqual([])

    await tile(finder, 'm1').getByTestId('finder-tile-menu').tap()
    await item(page, 'Move later').tap()
    await expect.poll(() => storedKeys(id)).toEqual(['a', 'm2', 'm1'])
  })

  test('the header fits a phone: icon buttons, and crumbs that shrink to an ellipsis', async ({page}) => {
    await openLab(page, {
      gallery: [
        folder('a', 'A rather long folder name', [
          folder('b', 'Another quite long folder name', [media('m1')]),
        ]),
      ],
    })
    const finder = finderOf(page)
    for (const key of ['a', 'b']) {
      await tile(finder, key).getByTestId('finder-tile-menu').tap()
      await item(page, 'Open').tap()
    }
    await expect(crumbs(finder)).toHaveCount(3)
    for (const [testId, name] of [
      ['finder-upload', 'Upload'],
      ['finder-new-folder', 'New folder'],
    ] as const) {
      await expect(finder.getByTestId(testId)).toHaveAccessibleName(name)
      await expect(finder.getByTestId(testId)).toHaveText('')
    }
    // Nothing overflows the bar and no button covers another.
    const boxes = await finder
      .getByTestId('finder-crumb')
      .or(finder.getByTestId('finder-upload'))
      .or(finder.getByTestId('finder-new-folder'))
      .or(finder.getByTestId('finder-menu'))
      .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON()))
    const bar = (await finder.boundingBox())!
    expect(boxes).toHaveLength(6)
    for (const [index, box] of boxes.entries()) {
      expect(box.left).toBeGreaterThanOrEqual(index ? boxes[index - 1].right : bar.x)
      expect(box.right).toBeLessThanOrEqual(bar.x + bar.width)
    }
    const last = crumbs(finder).last()
    expect(await last.evaluate((crumb) => crumb.scrollWidth <= crumb.clientWidth)).toBe(true)
    await expect(last).toHaveText('Another quite long folder name')
  })

  test('the tile "..." button answers a tap anywhere in a 44 px square', async ({page}) => {
    await openLab(page, {gallery: [folder('a', 'One'), folder('b', 'Two')]})
    const finder = finderOf(page)
    const box = (await tile(finder, 'b').getByTestId('finder-tile-menu').boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24.5)
    await page.touchscreen.tap(box.x + box.width / 2 - 20, box.y + box.height / 2 + 20)
    await expect(item(page, 'Delete folder')).toBeVisible()
    await expect(tile(finder, 'b')).toHaveAttribute('aria-selected', 'true')
  })

  test('an empty level names the Upload button, and the name field is 16 px so iOS does not zoom', async ({
    page,
  }) => {
    await openLab(page)
    const finder = finderOf(page)
    await expect(finder.getByText('Use Upload, or use New folder.')).toBeVisible()
    await expect(finderOf(page, 'Images only').getByText('Use Upload, or use New folder.')).toBeVisible()
    await finder.getByTestId('finder-new-folder').tap()
    await expect(renameField(finder)).toHaveCSS('font-size', '16px')
    await renameField(finder).fill('Named')
    await renameField(finder).press('Enter')
    await tile(finder, (await shownKeys(finder))[0]!)
      .getByTestId('finder-tile-menu')
      .tap()
    await item(page, 'Open').tap()
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery', 'Named'])
    await expect(finder.getByText('Named is empty')).toBeVisible()
  })

  test('a double tap on a folder opens it', async ({page}) => {
    await openLab(page, {gallery: [folder('a', 'One', [media('m1')])]})
    const finder = finderOf(page)
    await iconOf(tile(finder, 'a')).tap()
    await expect(tile(finder, 'a')).toHaveAttribute('aria-selected', 'true')
    await iconOf(tile(finder, 'a')).tap()
    await expect.poll(() => crumbNames(finder), {timeout: 5000}).toEqual(['Gallery', 'One'])
  })

  test('the Upload button uploads a PNG', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('a', 'One')]})
    const finder = finderOf(page)
    const file = pngFile('finder-mobile')
    await uploadByButton(page, finder, [file])
    await expect.poll(() => storedKeys(id)).toHaveLength(2)
    expect(await assetName((await storedAt(id))[1]!.asset!._ref)).toBe(file.name)
    await expect(finder.getByTestId('finder-media')).toHaveCount(1)
  })
})

test.describe('modules', () => {
  const text = (key: string, title: string, body?: string) => ({
    _type: 'textModule',
    _key: key,
    title,
    ...(body && {body}),
  })

  test('a module tile shows its prepared title, its subtitle and its type icon', async ({page}) => {
    await openLab(page, {
      modules: [text('t1', 'About us', 'Who we are'), {_type: 'testimonialModule', _key: 'q1'}, media('m1')],
    })
    const finder = finderOf(page, 'Modules')
    await expect(tile(finder, 't1')).toHaveAccessibleName('About us')
    await expect(tile(finder, 't1')).toHaveAttribute('data-testid', 'finder-module')
    await expect(tile(finder, 't1')).toContainText('Who we are')
    await expect(tile(finder, 't1').locator('svg[data-sanity-icon="block-content"]')).toBeVisible()
    // Without a prepared title, the type's title names the tile.
    await expect(tile(finder, 'q1')).toHaveAccessibleName('Testimonial')
    await expect(tile(finder, 'q1')).toContainText('💬')
    await expect(tile(finder, 'm1')).toHaveAttribute('data-testid', 'finder-media')
    await expect(count(finder)).toHaveText('3 items')
    await expect(finder.getByTestId('finder-upload')).toBeVisible()
  })

  test('"New section" creates "untitled section", and the menus and the footer say section @mobile', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [text('t1', 'About us')]})
    const finder = finderOf(page, 'Modules')
    await finder.getByRole('button', {name: 'New section'}).click()
    await expect(renameField(finder)).toHaveValue('untitled section')
    await expect.poll(async () => (await storedAt(id, [], 'Modules'))[1]?.title).toBe('untitled section')
    await renameField(finder).fill('Intro')
    await renameField(finder).press('Enter')
    await expect.poll(async () => (await storedAt(id, [], 'Modules'))[1]?.slug?.current).toBe('intro')
    const section = (await storedAt(id, [], 'Modules'))[1]!
    expect(section).toMatchObject({_type: 'finderFolder', title: 'Intro', items: []})
    await expect(count(finder)).toHaveText('1 section, 1 item')
    await tile(finder, section._key).getByTestId('finder-tile-menu').click()
    await expect(item(page, 'Delete section')).toBeVisible()
    await page.keyboard.press('Escape')
    await finder.getByTestId('finder-menu').click()
    await expect(item(page, 'New section')).toBeEnabled()
  })

  test('a double click or Enter on a module opens its form, and what is typed is stored', async ({page}) => {
    const id = await openLab(page, {modules: [text('t1', 'About us'), media('m1')]})
    const finder = finderOf(page, 'Modules')
    const form = page.getByTestId('finder-edit')
    await nameOf(tile(finder, 't1')).dblclick()
    await expect(page.getByRole('dialog', {name: 'Edit About us'})).toBeVisible()
    await expect(page.getByTestId('finder-preview')).toHaveCount(0)
    await form.getByLabel('Title').fill('Our story')
    await expect.poll(async () => (await storedAt(id, [], 'Modules'))[0]?.title).toBe('Our story')
    await page.keyboard.press('Escape')
    await expect(form).toHaveCount(0)
    await expect(tile(finder, 't1')).toHaveAccessibleName('Our story')

    await nameOf(tile(finder, 't1')).click()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog', {name: 'Edit Our story'})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(form).toHaveCount(0)
    await nameOf(tile(finder, 't1')).click({button: 'right'})
    await expect(entries(page)).toHaveText([
      'Rename',
      'Edit',
      'Duplicate',
      'Copy',
      'Insert after',
      'Move earlier',
      'Move later',
      'Delete',
    ])
  })

  test('an empty level of a field with modules says to use Add, and still does where no section may be made @mobile', async ({
    page,
    isMobile,
  }) => {
    await openLab(page, {notes: [], modules: [folder('s1', 'Intro')]})
    const modules = finderOf(page, 'Modules')
    const notes = finderOf(page, 'Notes')
    await expect(notes.getByText('Use Add or New folder.')).toBeVisible()
    await tile(modules, 's1').getByTestId('finder-tile-menu').click()
    await item(page, 'Open').click()
    await expect(modules.getByText('Intro is empty')).toBeVisible()
    await expect(
      modules.getByText(isMobile ? 'Use Upload, or use Add.' : 'Drop files here, or use Add.', {exact: true}),
    ).toBeVisible()
  })

  test('in the tiles a module shows its icon large, and its marker sits on its own picture, clear of the next "..." @mobile', async ({
    page,
  }) => {
    await openLab(page, {
      modules: [text('t1', 'About us'), {_type: 'heroModule', _key: 'h1'}],
    })
    const finder = finderOf(page, 'Modules')
    const box = async (locator: Locator) => (await locator.boundingBox())!
    const icon = tile(finder, 'h1').locator('svg[data-sanity-icon="rocket"]')
    // In the list the icon keeps the size of a row's picture.
    expect((await box(icon)).height).toBeLessThan(32)
    await finder.getByTestId('finder-view-tiles').click()
    await expect.poll(async () => (await box(icon)).height).toBeGreaterThanOrEqual(40)
    const marker = await box(tile(finder, 'h1').getByTestId('finder-validation'))
    const menuBefore = await box(tile(finder, 't1').getByTestId('finder-tile-menu'))
    const own = await box(tile(finder, 'h1'))
    expect(marker.y).toBeLessThan(menuBefore.y + menuBefore.height)
    expect(marker.x - (menuBefore.x + menuBefore.width)).toBeGreaterThanOrEqual(24)
    expect(marker.x + marker.width).toBeLessThan(own.x + own.width / 2)
  })

  test('the Slides field calls its folders slides, in its labels and its refusals', async ({page}) => {
    const id = await openLab(page, {slides: [folder('s1', 'One'), folder('s2', 'Two'), media('m1')]})
    await expect(
      finderOf(page, 'Modules').getByText('Drop files here, or use Add or New section.'),
    ).toBeVisible()
    const finder = finderOf(page, 'Slides')
    const newSlide = finder.getByTestId('finder-new-folder')
    await expect(newSlide).toHaveAccessibleName('New slide')
    await expect(newSlide).toHaveText('New slide')
    await expect(count(finder)).toHaveText('2 slides, 1 item')
    await nameOf(tile(finder, 's1')).click({button: 'right'})
    await expect(item(page, 'Delete slide')).toBeVisible()
    await page.keyboard.press('Escape')
    await newSlide.click()
    await expect(renameField(finder)).toHaveValue('untitled slide')
    await renameField(finder).press('Escape')
    await expect.poll(() => storedKeys(id, [], 'Slides')).toEqual(['s1', 's2', 'm1'])
    await dragTo(
      page,
      () => grabPoint(tile(finder, 's2')),
      () => intoPoint(tile(finder, 's1')),
    )
    await expect(page.getByText('This slide holds media only')).toBeVisible()
    await iconOf(tile(finder, 's1')).dblclick()
    await expect(finder.getByText('One is empty')).toBeVisible()
    await expect(newSlide).toBeDisabled()
  })
})

test.describe('add', () => {
  const text = (key: string, title: string) => ({_type: 'textModule', _key: key, title})
  const form = (page: Page) => page.getByTestId('finder-edit')
  const addGroup = (page: Page) => menu(page).getByRole('button', {name: 'Add', exact: true})
  const insertAfter = (page: Page) => menu(page).getByRole('button', {name: 'Insert after'})
  const search = (page: Page) => menu(page).getByTestId('finder-add-search')
  const typesAt = async (id: string, level: string[] = []) =>
    (await storedAt(id, level, 'Modules')).map((member) => member._type)

  test('Add lists the module types in their groups with their icons, and the picked one lands last with its form open', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [text('t1', 'About us'), media('m1')]})
    const finder = finderOf(page, 'Modules')
    await expect(finder.getByTestId('finder-add')).toHaveText('Add')
    await finder.getByTestId('finder-add').click()
    await expect(entries(page)).toHaveText(['Hero', 'Text', 'Carousel', 'Testimonial', 'Contact'])
    const group = (name: string) => menu(page).getByRole('group', {name}).getByRole('menuitem')
    await expect(group('Intro')).toHaveText(['Hero', 'Text'])
    await expect(group('Media')).toHaveText(['Carousel'])
    await expect(group('People')).toHaveText(['Testimonial', 'Contact'])
    await expect(item(page, 'Hero').locator('svg[data-sanity-icon="rocket"]')).toBeVisible()
    await expect(item(page, 'Contact').locator('svg[data-sanity-icon="envelope"]')).toBeVisible()

    await item(page, 'Carousel').click()
    await expect(page.getByRole('dialog', {name: 'Edit Carousel'})).toBeVisible()
    await expect.poll(() => typesAt(id)).toEqual(['textModule', 'image', 'carouselModule'])
    const added = (await storedAt(id, [], 'Modules'))[2]!
    await form(page).getByLabel('Title').fill('Our work')
    await expect.poll(async () => (await storedAt(id, [], 'Modules'))[2]?.title).toBe('Our work')
    await page.keyboard.press('Escape')
    await expect(form(page)).toHaveCount(0)
    await expect(tile(finder, added._key)).toHaveAccessibleName('Our work')
    await expect(tile(finder, added._key)).toHaveAttribute('aria-selected', 'true')
    expect(await shownKeys(finder)).toEqual(['t1', 'm1', added._key])
  })

  test('right-click on the canvas and the toolbar menu add through "Add", at the end of the level', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [text('t1', 'About us')]})
    const finder = finderOf(page, 'Modules')
    const grid = finder.getByRole('listbox')
    await grid.scrollIntoViewIfNeeded()
    const box = (await grid.boundingBox())!
    await page.mouse.click(box.x + box.width - 10, box.y + box.height - 10, {button: 'right'})
    await expect(entries(page)).toHaveText(['Upload', 'Add', 'New section', 'Paste'])
    await addGroup(page).click()
    await item(page, 'Hero').click()
    await expect(page.getByRole('dialog', {name: 'Edit Hero'})).toBeVisible()
    await expect(menu(page)).toHaveCount(0)
    await expect.poll(() => typesAt(id)).toEqual(['textModule', 'heroModule'])
    await page.keyboard.press('Escape')
    await expect(form(page)).toHaveCount(0)

    await page.keyboard.press('Escape')
    await finder.getByTestId('finder-menu').click()
    await expect(entries(page)).toHaveText(['Upload', 'Add', 'New section', 'Paste'])
    await addGroup(page).click()
    await item(page, 'Contact').click()
    await expect(page.getByRole('dialog', {name: 'Edit Contact'})).toBeVisible()
    await expect.poll(() => typesAt(id)).toEqual(['textModule', 'heroModule', 'contactModule'])
  })

  test('"Insert after" on a module or a section puts the new module right after that tile', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [text('t1', 'One'), folder('s1', 'Intro'), text('t2', 'Two')]})
    const finder = finderOf(page, 'Modules')
    await nameOf(tile(finder, 't1')).click({button: 'right'})
    await expect(entries(page)).toHaveText([
      'Rename',
      'Edit',
      'Duplicate',
      'Copy',
      'Insert after',
      'Move to…',
      'Move earlier',
      'Move later',
      'Delete',
    ])
    await insertAfter(page).click()
    await expect(menu(page).getByRole('group', {name: 'People'}).getByRole('menuitem')).toHaveText([
      'Testimonial',
      'Contact',
    ])
    await item(page, 'Contact').click()
    await expect(page.getByRole('dialog', {name: 'Edit Contact'})).toBeVisible()
    await expect
      .poll(() => typesAt(id))
      .toEqual(['textModule', 'contactModule', 'finderFolder', 'textModule'])
    await page.keyboard.press('Escape')
    await expect(form(page)).toHaveCount(0)

    await tile(finder, 's1').getByTestId('finder-tile-menu').click()
    await insertAfter(page).click()
    await item(page, 'Hero').click()
    await expect(page.getByRole('dialog', {name: 'Edit Hero'})).toBeVisible()
    await expect
      .poll(() => typesAt(id))
      .toEqual(['textModule', 'contactModule', 'finderFolder', 'heroModule', 'textModule'])
    expect(await shownKeys(finder)).toEqual(await storedKeys(id, [], 'Modules'))
  })

  test('the search field keeps the types it matches, Enter adds the first, and it opens empty again', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [text('t1', 'About us')]})
    const finder = finderOf(page, 'Modules')
    await finder.getByTestId('finder-add').click()
    await expect(search(page)).toBeFocused()
    await search(page).fill('te')
    await expect(entries(page)).toHaveText(['Text', 'Testimonial'])
    await search(page).fill('nothing')
    await expect(page.getByText('No items found')).toBeVisible()
    await expect(entries(page)).toHaveCount(0)
    await search(page).fill(' CONTA')
    await search(page).press('Enter')
    await expect(page.getByRole('dialog', {name: 'Edit Contact'})).toBeVisible()
    await expect(menu(page)).toHaveCount(0)
    await expect.poll(() => typesAt(id)).toEqual(['textModule', 'contactModule'])
    await page.keyboard.press('Escape')
    await expect(form(page)).toHaveCount(0)

    await finder.getByTestId('finder-add').click()
    await expect(search(page)).toBeFocused()
    await expect(search(page)).toHaveValue('')
    await expect(entries(page)).toHaveCount(5)
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)

    // In a submenu the left arrow moves the caret: it does not close the list being searched.
    await nameOf(tile(finder, 't1')).click({button: 'right'})
    await insertAfter(page).click()
    await search(page).click()
    await search(page).fill('her')
    await search(page).press('ArrowLeft')
    await expect(menu(page).getByRole('group', {name: 'Intro'}).getByRole('menuitem')).toHaveText(['Hero'])
    await search(page).press('Enter')
    await expect(page.getByRole('dialog', {name: 'Edit Hero'})).toBeVisible()
    await expect.poll(() => typesAt(id)).toEqual(['textModule', 'heroModule', 'contactModule'])
  })

  test('Add inside an open section writes into that section', async ({page}) => {
    const id = await openLab(page, {modules: [folder('s1', 'Intro'), text('t1', 'One')]})
    const finder = finderOf(page, 'Modules')
    await iconOf(tile(finder, 's1')).dblclick()
    await expect.poll(() => crumbNames(finder)).toEqual(['Modules', 'Intro'])
    await finder.getByTestId('finder-add').click()
    await item(page, 'Text').click()
    await expect(page.getByRole('dialog', {name: 'Edit Text'})).toBeVisible()
    await expect.poll(() => typesAt(id, ['s1'])).toEqual(['textModule'])
    await form(page).getByLabel('Title').fill('Welcome')
    await expect.poll(async () => (await storedAt(id, ['s1'], 'Modules'))[0]?.title).toBe('Welcome')
    await page.keyboard.press('Escape')
    await expect(finder.getByTestId('finder-module')).toHaveAccessibleName('Welcome')
    expect(await storedKeys(id, [], 'Modules')).toEqual(['s1', 't1'])
  })

  test('a field of media only has no Add: the Gallery keeps Upload and New folder', async ({page}) => {
    await openLab(page, {gallery: [media('m1')]})
    const finder = finderOf(page)
    await expect(finderOf(page, 'Modules').getByTestId('finder-add')).toBeVisible()
    await expect(finder.getByTestId('finder-upload')).toBeVisible()
    await expect(finder.getByTestId('finder-add')).toHaveCount(0)
    await finder.getByTestId('finder-menu').click()
    await expect(entries(page)).toHaveText(['Upload', 'New folder', 'Paste'])
    await page.keyboard.press('Escape')
    await nameOf(tile(finder, 'm1')).click({button: 'right'})
    await expect(item(page, 'Edit')).toBeVisible()
    await expect(insertAfter(page)).toHaveCount(0)
  })

  test('on a phone Add is an icon that adds a module, and a tile menu inserts after it @mobile', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'touch only')
    const id = await openLab(page, {modules: [text('t1', 'One')]})
    const finder = finderOf(page, 'Modules')
    const add = finder.getByTestId('finder-add')
    await expect(add).toHaveAccessibleName('Add')
    await expect(add).toHaveText('')
    // Two icon buttons side by side: Add is the plus, New section a folder.
    await expect(add.locator('svg[data-sanity-icon="add-circle"]')).toBeVisible()
    await expect(
      finder.getByTestId('finder-new-folder').locator('svg[data-sanity-icon="folder-add"]'),
    ).toBeVisible()
    await add.tap()
    // The search field waits for a tap (no keyboard over the list), at a size iOS does not zoom into.
    await expect(search(page)).toBeVisible()
    await expect(search(page)).not.toBeFocused()
    await expect(search(page)).toHaveCSS('font-size', '16px')
    await item(page, 'Carousel').tap()
    await expect(page.getByRole('dialog', {name: 'Edit Carousel'})).toBeVisible()
    await expect.poll(() => typesAt(id)).toEqual(['textModule', 'carouselModule'])
    await form(page).getByRole('button', {name: 'Close dialog'}).tap()
    await expect(form(page)).toHaveCount(0)

    await tile(finder, 't1').getByTestId('finder-tile-menu').tap()
    await insertAfter(page).tap()
    await item(page, 'Hero').tap()
    await expect(page.getByRole('dialog', {name: 'Edit Hero'})).toBeVisible()
    await expect.poll(() => typesAt(id)).toEqual(['textModule', 'heroModule', 'carouselModule'])
  })
})

test.describe('views', () => {
  const text = (key: string, title: string, body?: string) => ({
    _type: 'textModule',
    _key: key,
    title,
    ...(body && {body}),
  })
  const viewButton = (finder: Locator, view: 'tiles' | 'list') => finder.getByTestId(`finder-view-${view}`)
  const typeOf = (row: Locator) => row.getByTestId('finder-type')
  const boxOf = async (finder: Locator, key: string) => (await tile(finder, key).boundingBox())!

  test('Modules opens in the list: a row shows its picture, its title, its subtitle and its type', async ({
    page,
  }) => {
    await openLab(page, {
      modules: [
        text('t1', 'About us', 'Who we are'),
        folder('s1', 'Intro', [text('x1', 'Inside')]),
        media('m1'),
      ],
    })
    const finder = finderOf(page, 'Modules')
    await expect(viewButton(finder, 'list')).toHaveAttribute('aria-pressed', 'true')
    await expect(viewButton(finder, 'tiles')).toHaveAttribute('aria-pressed', 'false')
    expect(await shownKeys(finder)).toEqual(['t1', 's1', 'm1'])
    const row = tile(finder, 't1')
    await expect(row).toHaveAttribute('data-testid', 'finder-module')
    await expect(nameOf(row)).toHaveText('About us')
    await expect(row).toContainText('Who we are')
    await expect(typeOf(row)).toHaveText('Text')
    await expect(row.locator('svg[data-sanity-icon="block-content"]')).toBeVisible()
    await expect(tile(finder, 's1')).toHaveAttribute('data-testid', 'finder-folder')
    await expect(tile(finder, 's1')).toContainText('1 item')
    await expect(typeOf(tile(finder, 's1'))).toHaveText('Section')
    await expect(typeOf(tile(finder, 'm1'))).toHaveText('Image')
    // One row per item, on the whole width: the rows stack from the same left edge.
    const [first, second] = [await boxOf(finder, 't1'), await boxOf(finder, 's1')]
    expect(second.x).toBe(first.x)
    expect(second.y).toBeGreaterThanOrEqual(first.y + first.height)
    // The zoom is a tile size: the list has none.
    await expect(finder.getByTestId('finder-zoom-in')).toHaveCount(0)
    await expect(count(finder)).toHaveText('1 section, 2 items')
  })

  test('the toggle switches to the tiles, and the choice survives a reload', async ({page}) => {
    await openLab(page, {modules: [text('t1', 'One'), text('t2', 'Two')]})
    const finder = finderOf(page, 'Modules')
    const sideBySide = async () => (await boxOf(finder, 't2')).y === (await boxOf(finder, 't1')).y
    expect(await sideBySide()).toBe(false)
    await viewButton(finder, 'tiles').click()
    await expect(viewButton(finder, 'tiles')).toHaveAttribute('aria-pressed', 'true')
    await expect(viewButton(finder, 'list')).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(sideBySide).toBe(true)
    await expect(typeOf(tile(finder, 't1'))).toHaveCount(0)
    await expect(finder.getByTestId('finder-zoom-in')).toBeVisible()
    expect(await page.evaluate(() => localStorage.getItem('finder:view:modules'))).toBe('tiles')

    await page.reload()
    await expect(finder).toBeVisible()
    await expect(viewButton(finder, 'tiles')).toHaveAttribute('aria-pressed', 'true')
    expect(await sideBySide()).toBe(true)
    await viewButton(finder, 'list').click()
    await expect.poll(sideBySide).toBe(false)
    expect(await page.evaluate(() => localStorage.getItem('finder:view:modules'))).toBe('list')
  })

  test('a field with one view has no toggle, and a stored view it does not allow is ignored', async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem('finder:view:gallery', 'list'))
    await openLab(page, {gallery: [media('m1'), media('m2')], slides: [media('a1')]})
    const finder = finderOf(page)
    await expect(viewButton(finder, 'tiles')).toHaveCount(0)
    await expect(viewButton(finder, 'list')).toHaveCount(0)
    await expect(typeOf(tile(finder, 'm1'))).toHaveCount(0)
    expect((await boxOf(finder, 'm2')).y).toBe((await boxOf(finder, 'm1')).y)
    await expect(finder.getByTestId('finder-zoom-in')).toBeVisible()
    // Two views, tiles first: the Slides open in the tiles.
    await expect(viewButton(finderOf(page, 'Slides'), 'tiles')).toHaveAttribute('aria-pressed', 'true')
    await expect(viewButton(finderOf(page, 'Modules'), 'list')).toHaveAttribute('aria-pressed', 'true')
  })

  test('in the list the arrows select the row above or below, and Alt+arrow moves the row', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [text('t1', 'One'), text('t2', 'Two'), text('t3', 'Three')]})
    const finder = finderOf(page, 'Modules')
    await nameOf(tile(finder, 't1')).click()
    await page.keyboard.press('Alt+ArrowDown')
    await expect(async () => expect(await shownKeys(finder)).toEqual(['t2', 't1', 't3'])).toPass()
    await expect.poll(() => storedKeys(id, [], 'Modules')).toEqual(['t2', 't1', 't3'])
    await expect(tile(finder, 't1')).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowDown')
    await expect(tile(finder, 't3')).toHaveAttribute('aria-selected', 'true')
    await expect(tile(finder, 't1')).toHaveAttribute('aria-selected', 'false')
    await page.keyboard.press('Alt+ArrowUp')
    await page.keyboard.press('Alt+ArrowUp')
    await expect.poll(() => storedKeys(id, [], 'Modules')).toEqual(['t3', 't2', 't1'])
    expect(await shownKeys(finder)).toEqual(['t3', 't2', 't1'])
    await page.keyboard.press('ArrowUp')
    await expect(tile(finder, 't3')).toHaveAttribute('aria-selected', 'true')
  })

  test('a row dragged onto a section row moves into it', async ({page}) => {
    const id = await openLab(page, {modules: [folder('s1', 'Intro'), text('t1', 'One'), text('t2', 'Two')]})
    const finder = finderOf(page, 'Modules')
    await dragTo(
      page,
      () => grabPoint(tile(finder, 't2')),
      () => intoPoint(tile(finder, 's1')),
    )
    await expect.poll(() => storedKeys(id, [], 'Modules')).toEqual(['s1', 't1'])
    expect(await storedKeys(id, ['s1'], 'Modules')).toEqual(['t2'])
    await expect(page.getByText('1 item moved to Intro')).toBeVisible()
    await expect(tile(finder, 's1')).toContainText('1 item')
  })

  test('a row dragged to the top of another takes its place, past a section too', async ({page}) => {
    const id = await openLab(page, {modules: [text('t1', 'One'), folder('s1', 'Intro'), text('t2', 'Two')]})
    const finder = finderOf(page, 'Modules')
    const topOf = (key: string) => async () => {
      const box = await boxOf(finder, key)
      return {x: box.x + box.width / 2, y: box.y + 3}
    }
    await dragTo(page, () => grabPoint(tile(finder, 't2')), topOf('t1'))
    await expect.poll(() => storedKeys(id, [], 'Modules')).toEqual(['t2', 't1', 's1'])
    expect(await shownKeys(finder)).toEqual(['t2', 't1', 's1'])
    expect(await storedKeys(id, ['s1'], 'Modules')).toEqual([])
  })

  test('on a phone the toggle switches the view, and a row menu moves the row @mobile', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'touch only')
    const id = await openLab(page, {modules: [text('t1', 'One'), folder('s1', 'Intro')]})
    const finder = finderOf(page, 'Modules')
    const stacked = async () => (await boxOf(finder, 's1')).y > (await boxOf(finder, 't1')).y
    expect(await stacked()).toBe(true)
    await viewButton(finder, 'tiles').tap()
    await expect(viewButton(finder, 'tiles')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(stacked).toBe(false)
    await viewButton(finder, 'list').tap()
    await expect.poll(stacked).toBe(true)
    await expect(typeOf(tile(finder, 't1'))).toHaveText('Text')

    await tile(finder, 't1').getByTestId('finder-tile-menu').tap()
    await expect(entries(page)).toHaveText([
      'Rename',
      'Edit',
      'Duplicate',
      'Copy',
      'Insert after',
      'Move to…',
      'Move earlier',
      'Move later',
      'Delete',
    ])
    await item(page, 'Move later').tap()
    await expect.poll(() => storedKeys(id, [], 'Modules')).toEqual(['s1', 't1'])
    expect(await shownKeys(finder)).toEqual(['s1', 't1'])
  })
})

test.describe('validation', () => {
  const hero = (key: string) => ({_type: 'heroModule', _key: key})
  const text = (key: string, title: string) => ({_type: 'textModule', _key: key, title})
  const marker = (tileLocator: Locator) => tileLocator.getByTestId('finder-validation')
  const tooltip = (page: Page, message: string) => page.getByText(message, {exact: true})

  test('a slide of 3 images shows the error of its rule, and the third image still moves in', async ({
    page,
  }) => {
    const id = await openLab(page, {slides: [folder('s1', 'One', [media('a1'), media('a2')]), media('m1')]})
    const finder = finderOf(page, 'Slides')
    await expect(tile(finder, 's1')).toContainText('2 items')
    await expect(finder.getByTestId('finder-validation')).toHaveCount(0)
    await expect(tile(finder, 's1')).toHaveAccessibleDescription('')
    await dragTo(
      page,
      () => grabPoint(tile(finder, 'm1')),
      () => intoPoint(tile(finder, 's1')),
    )
    await expect.poll(() => storedKeys(id, ['s1'], 'Slides')).toEqual(['a1', 'a2', 'm1'])
    await expect(marker(tile(finder, 's1'))).toBeVisible()
    await expect(marker(tile(finder, 's1'))).toHaveAttribute('data-tone', 'error')
    await expect(tile(finder, 's1')).toHaveAccessibleName('One')
    await expect(tile(finder, 's1')).toHaveAccessibleDescription('Error: A slide holds at most 2 items')
    await marker(tile(finder, 's1')).hover()
    await expect(tooltip(page, 'A slide holds at most 2 items')).toBeVisible()
    // The rule is met again: the marker goes.
    await page.getByTestId('finder-undo').click()
    await expect.poll(() => storedKeys(id, ['s1'], 'Slides')).toEqual(['a1', 'a2'])
    await expect(finder.getByTestId('finder-validation')).toHaveCount(0)
  })

  test('a Hero without a heading marks its row, and the marker goes once the heading is typed in its form', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [hero('h1'), text('t1', 'About us')]})
    const finder = finderOf(page, 'Modules')
    await expect(marker(tile(finder, 'h1'))).toBeVisible()
    await expect(marker(tile(finder, 'h1'))).toHaveAttribute('data-tone', 'error')
    await expect(tile(finder, 'h1')).toHaveAccessibleName('Hero')
    await expect(tile(finder, 'h1')).toHaveAccessibleDescription('Error: Heading: Required')
    await expect(finder.getByTestId('finder-validation')).toHaveCount(1)
    await marker(tile(finder, 'h1')).hover()
    await expect(tooltip(page, 'Heading: Required')).toBeVisible()

    await nameOf(tile(finder, 'h1')).dblclick()
    await page.getByTestId('finder-edit').getByLabel('Heading').fill('Welcome')
    await expect.poll(async () => (await storedAt(id, [], 'Modules'))[0]).toMatchObject({heading: 'Welcome'})
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('finder-edit')).toHaveCount(0)
    await expect(tile(finder, 'h1')).toHaveAccessibleName('Welcome')
    await expect(finder.getByTestId('finder-validation')).toHaveCount(0)
    await expect(tile(finder, 'h1')).toHaveAccessibleDescription('')
  })

  test('a closed section holding an invalid Hero is marked, in the list and in the tiles', async ({page}) => {
    await openLab(page, {
      modules: [
        folder('s1', 'Intro', [hero('h1'), text('x1', 'Inside')]),
        folder('s2', 'Outro'),
        text('t1', 'One'),
      ],
    })
    const finder = finderOf(page, 'Modules')
    await expect(marker(tile(finder, 's1'))).toHaveAttribute('data-tone', 'error')
    await expect(tile(finder, 's1')).toHaveAccessibleDescription('Error: 1 item inside has an error')
    await expect(finder.getByTestId('finder-validation')).toHaveCount(1)
    await marker(tile(finder, 's1')).hover()
    await expect(tooltip(page, '1 item inside has an error')).toBeVisible()
    await finder.getByTestId('finder-view-tiles').click()
    await expect(marker(tile(finder, 's1'))).toBeVisible()
    await expect(finder.getByTestId('finder-validation')).toHaveCount(1)

    await iconOf(tile(finder, 's1')).dblclick()
    await expect.poll(() => crumbNames(finder)).toEqual(['Modules', 'Intro'])
    await expect(marker(tile(finder, 'h1'))).toHaveAttribute('data-tone', 'error')
    await expect(marker(tile(finder, 'x1'))).toHaveCount(0)
  })

  test('on a phone a third image still moves into a slide, and the marker reads as the description of its tile or row @mobile', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'touch only')
    const id = await openLab(page, {
      slides: [folder('s1', 'One', [media('a1'), media('a2')]), media('m1')],
      modules: [hero('h1')],
    })
    const slides = finderOf(page, 'Slides')
    const slide = tile(slides, 's1')
    await expect(slide).toContainText('2 items')
    await expect(marker(slide)).toHaveCount(0)
    await tile(slides, 'm1').getByTestId('finder-tile-menu').tap()
    await moveTo(page).tap()
    await item(page, 'One').tap()
    await expect.poll(() => storedKeys(id, ['s1'], 'Slides')).toEqual(['a1', 'a2', 'm1'])
    await expect(marker(slide)).toBeVisible()
    await expect(marker(slide)).toHaveAttribute('data-tone', 'error')
    await expect(slide).toHaveAccessibleDescription('Error: A slide holds at most 2 items')
    const row = tile(finderOf(page, 'Modules'), 'h1')
    await expect(marker(row)).toBeVisible()
    await expect(row).toHaveAccessibleDescription('Error: Heading: Required')
    // The marker leaves the "..." button its 44 px square.
    await row.getByTestId('finder-tile-menu').tap()
    await expect(item(page, 'Edit')).toBeVisible()
  })
})

test.describe('copy and paste', () => {
  const text = (key: string, title: string) => ({_type: 'textModule', _key: key, title})
  const allowClipboard = (page: Page) =>
    page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const copy = (page: Page) => page.keyboard.press('ControlOrMeta+c')
  const paste = (page: Page) => page.keyboard.press('ControlOrMeta+v')
  const selectedKeys = (finder: Locator) =>
    finder
      .locator('[role="option"][aria-selected="true"]')
      .evaluateAll((options) => options.map((option) => (option as HTMLElement).dataset.key))

  test('Duplicate puts a copy of a module right after it, selected, and Undo takes it back', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [text('t1', 'One'), text('t2', 'Two')]})
    const finder = finderOf(page, 'Modules')
    await nameOf(tile(finder, 't1')).click({button: 'right'})
    await item(page, 'Duplicate').click()
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(3)
    const [first, made, last] = await storedAt(id, [], 'Modules')
    expect([first!._key, last!._key]).toEqual(['t1', 't2'])
    expect(made).toMatchObject({_type: 'textModule', title: 'One'})
    expect(made!._key).toMatch(/^[0-9a-f]{12}$/)
    await expect(page.getByText('1 item duplicated')).toBeVisible()
    await expect.poll(() => selectedKeys(finder)).toEqual([made!._key])

    await page.getByTestId('finder-undo').click()
    await expect.poll(() => storedKeys(id, [], 'Modules')).toEqual(['t1', 't2'])

    // A selection goes together, after its last tile, and Cmd+Z takes it back too.
    await nameOf(tile(finder, 't1')).click()
    await nameOf(tile(finder, 't2')).click({modifiers: ['Shift']})
    await finder.getByTestId('finder-menu').click()
    await item(page, 'Duplicate').click()
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(4)
    const all = await storedAt(id, [], 'Modules')
    expect(all.map((member) => member.title)).toEqual(['One', 'Two', 'One', 'Two'])
    expect(new Set(all.map((member) => member._key)).size).toBe(4)
    await expect(page.getByText('2 items duplicated')).toBeVisible()
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => storedKeys(id, [], 'Modules')).toEqual(['t1', 't2'])
  })

  test('Duplicate copies a section with all it holds, under fresh keys and a slug of its own', async ({
    page,
  }) => {
    const id = await openLab(page, {
      modules: [folder('s1', 'Intro', [text('t1', 'One'), media('m1')]), text('t2', 'Two')],
    })
    const finder = finderOf(page, 'Modules')
    await tile(finder, 's1').getByTestId('finder-tile-menu').click()
    await item(page, 'Duplicate').click()
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(3)
    const [source, made, last] = await storedAt(id, [], 'Modules')
    expect([source!._key, last!._key]).toEqual(['s1', 't2'])
    expect(made).toMatchObject({_type: 'finderFolder', title: 'Intro', slug: {current: 'intro-2'}})
    expect(source!.slug?.current).toBe('intro')
    expect(made!.items!.map((member) => [member._type, member.title])).toEqual([
      ['textModule', 'One'],
      ['image', undefined],
    ])
    const keys = [made!._key, ...made!.items!.map((member) => member._key)]
    expect(keys.filter((key) => ['s1', 't1', 'm1'].includes(key))).toEqual([])
    expect(new Set(keys).size).toBe(3)
    await expect(tile(finder, made!._key)).toHaveAccessibleName('Intro')
    await expect(tile(finder, made!._key)).toContainText('2 items')
  })

  test('Cmd+C then Cmd+V on 3 selected images puts 3 copies right after the last one selected', async ({
    page,
  }) => {
    await allowClipboard(page)
    const id = await openLab(page)
    const finder = finderOf(page)
    const names = ['finder-copy-1', 'finder-copy-2', 'finder-copy-3', 'finder-copy-4']
    const {added} = await uploadAndWait(page, finder, id, names)
    await nameOf(tile(finder, added[0]!._key)).click()
    await nameOf(tile(finder, added[2]!._key)).click({modifiers: ['Shift']})
    await expect(count(finder)).toContainText('3 of 4 selected')
    await copy(page)
    await paste(page)
    await expect.poll(() => storedKeys(id)).toHaveLength(7)
    const refs = (items: {asset?: {_ref: string}}[]) => items.map((member) => member.asset?._ref)
    // The copies sit between the third image and the fourth, in the order of the selection.
    await expect
      .poll(async () => refs(await storedAt(id)))
      .toEqual(refs([added[0]!, added[1]!, added[2]!, added[0]!, added[1]!, added[2]!, added[3]!]))
    expect(new Set(await storedKeys(id)).size).toBe(7)
    expect((await storedKeys(id)).slice(0, 3)).toEqual(added.slice(0, 3).map((member) => member._key))
    expect(await shownKeys(finder)).toEqual(await storedKeys(id))
  })

  test('a copy made in the Gallery pastes into Slides, into an open slide and into another document', async ({
    page,
  }) => {
    await allowClipboard(page)
    const id = await openLab(page, {
      gallery: [folder('f1', 'Alpha', [media('a1')]), media('m1')],
      slides: [media('x1'), folder('s1', 'One'), media('x2')],
    })
    const gallery = finderOf(page)
    const slides = finderOf(page, 'Slides')
    await nameOf(tile(gallery, 'm1')).click()
    await copy(page)
    await nameOf(tile(slides, 'x1')).click()
    await paste(page)
    await expect.poll(() => storedKeys(id, [], 'Slides')).toHaveLength(4)
    await expect
      .poll(async () =>
        (await storedKeys(id, [], 'Slides')).map((key) => (/^(x|s)\d$/.test(key) ? key : 'new')),
      )
      .toEqual(['x1', 'new', 's1', 'x2'])
    expect(await storedKeys(id)).toEqual(['f1', 'm1'])

    // With nothing selected the copy goes to the end of the open level: here, inside a slide.
    await iconOf(tile(slides, 's1')).dblclick()
    await expect(slides.getByText('One is empty')).toBeVisible()
    await paste(page)
    await expect.poll(() => storedAt(id, ['s1'], 'Slides')).toHaveLength(1)
    expect((await storedAt(id, ['s1'], 'Slides'))[0]).toMatchObject({_type: 'image'})
    expect((await storedKeys(id, ['s1'], 'Slides'))[0]).not.toBe('m1')

    // A whole folder is copied with what it holds, and takes a slug that is free where it lands.
    await crumbs(slides).first().click()
    await nameOf(tile(gallery, 'f1')).click()
    await copy(page)
    await paste(page)
    await expect.poll(() => storedKeys(id)).toHaveLength(3)
    await expect.poll(async () => (await storedAt(id))[1]?.slug?.current).toBe('alpha-2')
    const pasted = (await storedAt(id))[1]!
    expect(pasted).toMatchObject({_type: 'finderFolder', title: 'Alpha'})
    expect(pasted.items).toHaveLength(1)
    expect([pasted._key, pasted.items![0]!._key].filter((key) => ['f1', 'a1'].includes(key))).toEqual([])

    // Another document takes the same copy.
    const other = await openLab(page, {gallery: [media('z1')]})
    await nameOf(tile(finderOf(page), 'z1')).click()
    await paste(page)
    // Appended by Sanity, then stored with the folders, which this field keeps first.
    await expect
      .poll(async () => (await storedAt(other)).map((member) => member._type))
      .toEqual(['finderFolder', 'image'])
    const [landed, kept] = await storedAt(other)
    expect(landed).toMatchObject({title: 'Alpha', slug: {current: 'alpha'}})
    expect(landed!.items).toHaveLength(1)
    expect(kept!._key).toBe('z1')
  })

  test('a paste the level cannot hold whole is refused with a toast, and nothing is written', async ({
    page,
  }) => {
    await allowClipboard(page)
    const id = await openLab(page, {
      gallery: [media('m1')],
      modules: [{_type: 'heroModule', _key: 'h1', heading: 'Hello'}, media('m2')],
      slides: [folder('s1', 'One'), folder('s2', 'Two')],
    })
    const {_rev: rev} = (await draftOf(id))!
    const gallery = finderOf(page)
    const modules = finderOf(page, 'Modules')
    const slides = finderOf(page, 'Slides')
    // A Hero and an image copied together: the Gallery takes images, and still refuses the pair.
    await nameOf(tile(modules, 'h1')).click()
    await nameOf(tile(modules, 'm2')).click({modifiers: ['Shift']})
    await copy(page)
    await nameOf(tile(gallery, 'm1')).click()
    await paste(page)
    await expect(page.getByText('This field takes no heroModule')).toBeVisible()

    // A slide never holds a slide: the same words as a refused move.
    await nameOf(tile(slides, 's1')).click()
    await copy(page)
    await iconOf(tile(slides, 's2')).dblclick()
    await expect(slides.getByText('Two is empty')).toBeVisible()
    await paste(page)
    await expect(page.getByText('This slide holds media only')).toBeVisible()

    await page.waitForTimeout(4000)
    expect((await draftOf(id))!._rev).toBe(rev)
    expect(await storedKeys(id)).toEqual(['m1'])
    expect(await storedKeys(id, ['s2'], 'Slides')).toEqual([])
  })

  test('Cmd+C copies the selected tile, not the member the form focused last', async ({page}) => {
    await allowClipboard(page)
    const image = (key: string, caption: string) => ({_type: 'image', _key: key, caption})
    const id = await openLab(page, {imagesOnly: [image('m1', 'First'), image('m2', 'Second')]})
    // A link to a member leaves the form's focus on it: there Sanity's own Cmd+C copies that member.
    await openStudio(page, `/structure/finderLab;${id},path=${encodeURIComponent('imagesOnly[_key=="m1"]')}`)
    const finder = finderOf(page, 'Images only')
    await expect(finder).toBeVisible()
    await page.waitForTimeout(1500)
    await nameOf(tile(finder, 'm2')).click()
    await copy(page)
    await paste(page)
    const captions = async () => (await storedAt(id, [], 'Images only')).map((member) => member.caption)
    await expect.poll(captions).toEqual(['First', 'Second', 'Second'])
    await page.waitForTimeout(2000)
    expect(await captions()).toEqual(['First', 'Second', 'Second'])
  })

  test('the menus copy a module and paste it after the selection, and a name field keeps its own copy and paste', async ({
    page,
  }) => {
    await allowClipboard(page)
    const id = await openLab(page, {modules: [text('t1', 'One'), text('t2', 'Two')]})
    const finder = finderOf(page, 'Modules')
    await nameOf(tile(finder, 't1')).click({button: 'right'})
    await item(page, 'Copy').click()
    await finder.getByTestId('finder-menu').click()
    await item(page, 'Paste').click()
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(3)
    await expect
      .poll(async () => (await storedAt(id, [], 'Modules')).map((member) => member.title))
      .toEqual(['One', 'One', 'Two'])
    expect((await storedKeys(id, [], 'Modules'))[0]).toBe('t1')

    // In the name field the keys belong to the text: no tile is copied, none is pasted.
    await nameOf(tile(finder, 't2')).click()
    await page.keyboard.press('F2')
    await renameField(finder).fill('Twice')
    await page.keyboard.press('ControlOrMeta+a')
    await copy(page)
    await page.keyboard.press('ArrowRight')
    await paste(page)
    await expect(renameField(finder)).toHaveValue('TwiceTwice')
    await renameField(finder).press('Enter')
    await expect.poll(async () => (await storedAt(id, [], 'Modules'))[2]?.title).toBe('TwiceTwice')
    expect(await storedKeys(id, [], 'Modules')).toHaveLength(3)
  })

  test('two quick pastes both land after the selection, and each pasted slide takes a slug of its own', async ({
    page,
  }) => {
    await allowClipboard(page)
    const id = await openLab(page, {slides: [folder('s1', 'One'), media('x1')]})
    const slides = finderOf(page, 'Slides')
    await nameOf(tile(slides, 's1')).click()
    await copy(page)
    await paste(page)
    await paste(page)
    await expect.poll(() => storedKeys(id, [], 'Slides')).toHaveLength(4)
    await expect
      .poll(async () => (await storedAt(id, [], 'Slides')).map((member) => member._type))
      .toEqual(['finderFolder', 'finderFolder', 'finderFolder', 'image'])
    await expect
      .poll(async () => (await storedAt(id, [], 'Slides')).map((member) => member.slug?.current).toSorted())
      .toEqual(['one', 'one-2', 'one-3', undefined])
    const stored = await storedKeys(id, [], 'Slides')
    expect([stored[0], stored[3]]).toEqual(['s1', 'x1'])
    expect(await shownKeys(slides)).toEqual(stored)
  })

  test('with no tile selected Cmd+C is left to Sanity, which copies the member the form focused', async ({
    page,
  }) => {
    await allowClipboard(page)
    const image = (key: string, caption: string) => ({_type: 'image', _key: key, caption})
    const id = await openLab(page, {imagesOnly: [image('m1', 'First'), image('m2', 'Second')]})
    await openStudio(page, `/structure/finderLab;${id},path=${encodeURIComponent('imagesOnly[_key=="m1"]')}`)
    const finder = finderOf(page, 'Images only')
    await expect(finder).toBeVisible()
    await page.waitForTimeout(1500)
    // Whatever an earlier copy left in the system clipboard is gone.
    await page.evaluate(() => navigator.clipboard.writeText('nothing'))
    await finder.getByRole('listbox').focus()
    await copy(page)
    // Sanity writes its copy a moment after the key: the paste waits for it, as a hand would.
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('First')
    await paste(page)
    const captions = async () => (await storedAt(id, [], 'Images only')).map((member) => member.caption)
    await expect.poll(captions).toEqual(['First', 'Second', 'First'])
  })

  test("a field copied with Sanity's Copy field replaces the Finder's field on Cmd+V, as on any array", async ({
    page,
  }) => {
    await allowClipboard(page)
    const image = (key: string, caption: string) => ({_type: 'image', _key: key, caption})
    const id = await openLab(page, {imagesOnly: [image('m1', 'First'), image('m2', 'Second')]})
    const finder = finderOf(page, 'Images only')
    const field = page.getByTestId('field-imagesOnly')
    await field.getByText('Images only', {exact: true}).first().hover()
    await field.getByRole('button', {name: 'Field actions'}).first().click()
    await item(page, 'Copy field').click()
    await nameOf(tile(finder, 'm2')).click()
    await page.keyboard.press('Backspace')
    const captions = async () => (await storedAt(id, [], 'Images only')).map((member) => member.caption)
    await expect.poll(captions).toEqual(['First'])
    await paste(page)
    await expect.poll(captions).toEqual(['First', 'Second'])
    await expect(page.getByText('Nothing to paste here')).toHaveCount(0)
  })

  test('a field of media only duplicates an image from its tile menu, and its menus hold Copy and Paste @mobile', async ({
    page,
  }) => {
    const id = await openLab(page, {gallery: [media('m1'), media('m2')]})
    const finder = finderOf(page)
    await tile(finder, 'm1').getByTestId('finder-tile-menu').click()
    await expect(item(page, 'Copy')).toBeVisible()
    await item(page, 'Duplicate').click()
    await expect.poll(() => storedKeys(id)).toHaveLength(3)
    const keys = await storedKeys(id)
    expect([keys[0], keys[2]]).toEqual(['m1', 'm2'])
    await expect(page.getByText('1 item duplicated')).toBeVisible()
    await page.getByTestId('finder-undo').click()
    await expect.poll(() => storedKeys(id)).toEqual(['m1', 'm2'])
    await finder.getByTestId('finder-menu').click()
    await expect(item(page, 'Paste')).toBeEnabled()
  })

  test('on a phone the tile menu duplicates a module @mobile', async ({page, isMobile}) => {
    test.skip(!isMobile, 'touch only')
    const id = await openLab(page, {modules: [text('t1', 'One'), text('t2', 'Two')]})
    const finder = finderOf(page, 'Modules')
    await tile(finder, 't1').getByTestId('finder-tile-menu').tap()
    await item(page, 'Duplicate').tap()
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(3)
    expect((await storedAt(id, [], 'Modules')).map((member) => member.title)).toEqual(['One', 'One', 'Two'])
    await expect(page.getByText('1 item duplicated')).toBeVisible()
    await page.getByTestId('finder-undo').tap()
    await expect.poll(() => storedKeys(id, [], 'Modules')).toEqual(['t1', 't2'])
  })
})

test.describe('media by default', () => {
  const text = (key: string, title: string) => ({_type: 'textModule', _key: key, title})
  const kinds = (finder: Locator) =>
    finder
      .getByRole('option')
      .evaluateAll((options) => options.map((option) => (option as HTMLElement).dataset.testid))

  test('PNGs dropped between two modules land between them, in the list and in the tiles', async ({page}) => {
    const id = await openLab(page, {modules: [text('t1', 'One'), text('t2', 'Two'), text('t3', 'Three')]})
    const finder = finderOf(page, 'Modules')
    // The list: the top half of the second row is the place between the first two.
    const one = pngFile('finder-between')
    await dropFiles(page, tile(finder, 't2'), [one], await pointIn(tile(finder, 't2'), 0.5, 0.2))
    // The file shows where it will land while it uploads.
    await expect
      .poll(() => kinds(finder))
      .toEqual(['finder-module', 'finder-uploading', 'finder-module', 'finder-module'])
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(4)
    const first = (await storedAt(id, [], 'Modules'))[1]!
    expect(await storedKeys(id, [], 'Modules')).toEqual(['t1', first._key, 't2', 't3'])
    expect(first._type).toBe('image')
    expect(await assetName(first.asset!._ref)).toBe(one.name)

    // The tiles: the right half of a tile is the place after it, and two files keep the order they came in.
    await finder.getByTestId('finder-view-tiles').click()
    await expect(finder.getByTestId('finder-uploading')).toHaveCount(0)
    const two = [pngFile('finder-after-a'), pngFile('finder-after-b')]
    await dropFiles(page, tile(finder, 't2'), two, await pointIn(tile(finder, 't2'), 0.8, 0.5))
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(6)
    const stored = await storedAt(id, [], 'Modules')
    expect(stored.map((member) => member._key)).toEqual([
      't1',
      first._key,
      't2',
      stored[3]!._key,
      stored[4]!._key,
      't3',
    ])
    expect(await assetNames(stored.slice(3, 5))).toEqual(two.map((file) => file.name))
  })

  test('in the list a PNG dropped on the edge of a section row lands beside it, on its middle inside it', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [folder('s1', 'Intro'), folder('s2', 'Outro')]})
    const finder = finderOf(page, 'Modules')
    const row = nameOf(tile(finder, 's1'))
    const beside = pngFile('finder-beside')
    await dropFiles(page, row, [beside], await pointIn(tile(finder, 's1'), 0.5, 0.9))
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(3)
    const stored = await storedAt(id, [], 'Modules')
    expect(stored.map((member) => member._key)).toEqual(['s1', stored[1]!._key, 's2'])
    expect(await assetName(stored[1]!.asset!._ref)).toBe(beside.name)

    const inside = pngFile('finder-inside')
    await dropFiles(page, row, [inside], await pointIn(tile(finder, 's1'), 0.5, 0.5))
    await expect.poll(() => storedKeys(id, ['s1'], 'Modules')).toHaveLength(1)
    expect(await assetNames(await storedAt(id, ['s1'], 'Modules'))).toEqual([inside.name])
    expect(await storedKeys(id, [], 'Modules')).toHaveLength(3)
  })

  test('two PNGs dropped before a module stay together when that module is deleted before the second lands', async ({
    page,
  }) => {
    const id = await openLab(page, {modules: [text('t1', 'One'), text('t2', 'Two'), text('t3', 'Three')]})
    const finder = finderOf(page, 'Modules')
    const [first, second] = [pngFile('finder-kept-a'), pngFile('finder-kept-b')]
    const hold = await holdUpload(page, second.name)
    await dropFiles(page, tile(finder, 't2'), [first, second], await pointIn(tile(finder, 't2'), 0.5, 0.2))
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(4)
    await patchDraft(id, {unset: ['modules[_key=="t2"]']})
    await expect(tile(finder, 't2')).toHaveCount(0)
    hold.release()
    await expect(finder.getByTestId('finder-uploading')).toHaveCount(0)
    await expect.poll(() => storedKeys(id, [], 'Modules')).toHaveLength(4)
    const stored = await storedAt(id, [], 'Modules')
    expect(stored.map((member) => member._key)).toEqual(['t1', stored[1]!._key, stored[2]!._key, 't3'])
    expect(await assetNames(stored.slice(1, 3))).toEqual([first.name, second.name])
  })

  test('Notes takes no media: it has no Upload, and a dropped PNG is refused before anything is sent', async ({
    page,
  }) => {
    const id = await openLab(page, {notes: [text('t1', 'One')]})
    const finder = finderOf(page, 'Notes')
    await expect(finder.getByTestId('finder-add')).toBeVisible()
    await expect(finder.getByTestId('finder-upload')).toHaveCount(0)
    await finder.getByTestId('finder-menu').click()
    await expect(item(page, 'New folder')).toBeVisible()
    await expect(item(page, 'Upload')).toHaveCount(0)
    await page.keyboard.press('Escape')
    // Everything that could create an asset is cut and counted.
    const sent: string[] = []
    await page.route(/\/assets\/(images|files)\//, (route) => {
      sent.push(route.request().url())
      return route.abort()
    })
    const file = pngFile('finder-notes')
    await dropFiles(page, tile(finder, 't1'), [file], await pointIn(tile(finder, 't1'), 0.5, 0.5))
    await expect(page.getByText(`Not added: ${file.name}`)).toBeVisible()
    await expect(page.getByText('This field takes no files')).toBeVisible()
    await expect(finder.getByTestId('finder-uploading')).toHaveCount(0)
    await page.waitForTimeout(1500)
    expect(sent).toEqual([])
    expect(await storedKeys(id, [], 'Notes')).toEqual(['t1'])
  })

  test('on a phone Notes has Add and no Upload, in its toolbar and in its menu @mobile', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'touch only')
    await openLab(page)
    const finder = finderOf(page, 'Notes')
    await expect(finder.getByText('Use Add or New folder.')).toBeVisible()
    await expect(finder.getByTestId('finder-add')).toBeVisible()
    await expect(finder.getByTestId('finder-upload')).toHaveCount(0)
    await finder.getByTestId('finder-menu').tap()
    await expect(item(page, 'New folder')).toBeVisible()
    await expect(item(page, 'Upload')).toHaveCount(0)
  })
})

test.describe('changes made elsewhere', () => {
  test('a member deleted elsewhere while its form is open closes the form, and the keys still answer', async ({
    page,
  }) => {
    const id = await openLab(page, {gallery: [media('m1'), media('m2')]})
    const finder = finderOf(page)
    await nameOf(tile(finder, 'm1')).click({button: 'right'})
    await item(page, 'Edit').click()
    await expect(page.getByTestId('finder-edit')).toBeVisible()
    await patchDraft(id, {unset: ['gallery[_key=="m1"]']})
    await expect(page.getByTestId('finder-edit')).toHaveCount(0)
    await expect(tile(finder, 'm1')).toHaveCount(0)
    await nameOf(tile(finder, 'm2')).click()
    await page.keyboard.press('Backspace')
    await expect.poll(() => storedKeys(id)).toEqual([])
  })

  test('a PNG whose folder is deleted while it uploads lands in the level above', async ({page}) => {
    const id = await openLab(page, {gallery: [folder('f1', 'Alpha'), media('m1')]})
    const finder = finderOf(page)
    const file = pngFile('finder-orphan')
    const hold = await holdUpload(page, file.name)
    await iconOf(tile(finder, 'f1')).dblclick()
    await uploadByButton(page, finder, [file])
    await expect(finder.getByTestId('finder-uploading')).toHaveCount(1)
    await patchDraft(id, {unset: ['gallery[_key=="f1"]']})
    await expect.poll(() => crumbNames(finder)).toEqual(['Gallery'])
    hold.release()
    await expect.poll(() => storedKeys(id)).toHaveLength(2)
    const stored = await storedAt(id)
    expect(stored[0]!._key).toBe('m1')
    expect(await assetName(stored[1]!.asset!._ref)).toBe(file.name)
    await expect(
      page.getByText(file.name, {exact: false}).and(page.getByText(/failed|Not added/)),
    ).toHaveCount(0)
  })
})

test('in a long level the header sticks at the very top of the pane, with no gap above it', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'on a phone the pane header is in the way: see the touch spec')
  const keys = Array.from({length: 40}, (_, index) => `m${index}`)
  await openLab(page, {section: keys.map((key) => media(key))})
  const finder = finderOf(page, 'Section gallery')
  await tile(finder, 'm39').scrollIntoViewIfNeeded()
  const gap = () =>
    finder.evaluate((root) => {
      let pane = root.parentElement
      while (pane && !/auto|scroll/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement
      const bar = root.querySelector('[data-bar="header"]')!
      return bar.getBoundingClientRect().top - pane!.getBoundingClientRect().top
    })
  await expect.poll(gap).toBeLessThan(2)
  expect(await gap()).toBeGreaterThanOrEqual(0)
})
