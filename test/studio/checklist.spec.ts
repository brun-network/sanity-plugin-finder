import {expect, test} from './fixtures.ts'
import {
  assetName,
  dragTo,
  dropFiles,
  finderOf,
  folder,
  grabPoint,
  intoPoint,
  media,
  nameOf,
  openLab,
  pointIn,
  shownKeys,
  storedAt,
  storedKeys,
  tile,
  uploadByButton,
} from './helpers.ts'
import {pngFile, RUN_PREFIX} from './sanity.ts'

const text = (key: string, title: string) => ({
  _type: 'textModule',
  _key: key,
  title,
})

test('an image dropped between two images lands between them', async ({page}) => {
  const id = await openLab(page, {
    gallery: [folder('f1', 'Alpha'), media('m1'), media('m2'), media('m3')],
  })
  const finder = finderOf(page)
  const file = pngFile('checklist-between')
  await dropFiles(page, tile(finder, 'm2'), [file], await pointIn(tile(finder, 'm2'), 0.1, 0.5))
  await expect.poll(() => storedKeys(id)).toHaveLength(5)
  const stored = await storedAt(id)
  expect([0, 1, 3, 4].map((index) => stored[index]!._key)).toEqual(['f1', 'm1', 'm2', 'm3'])
  expect(await assetName(stored[2]!.asset!._ref)).toBe(file.name)
})

test('a renamed image keeps its name after a reload', async ({page}) => {
  const id = await openLab(page, {gallery: []})
  const finder = finderOf(page)
  await uploadByButton(page, finder, [pngFile('checklist-rename')])
  await expect.poll(() => storedKeys(id)).toHaveLength(1)
  await expect(finder.getByTestId('finder-uploading')).toHaveCount(0)
  const [added] = await storedAt(id)
  await nameOf(tile(finder, added!._key)).click()
  await page.keyboard.press('F2')
  await finder.getByTestId('finder-rename').fill(`${RUN_PREFIX}kept`)
  await finder.getByTestId('finder-rename').press('Enter')
  await expect.poll(() => assetName(added!.asset!._ref)).toBe(`${RUN_PREFIX}kept.png`)
  await page.reload()
  await expect(tile(finderOf(page), added!._key)).toHaveAccessibleName(`${RUN_PREFIX}kept.png`)
})

test('Undo puts a deleted image back at its place', async ({page}) => {
  const id = await openLab(page, {
    gallery: [media('m1'), media('m2'), media('m3')],
  })
  const finder = finderOf(page)
  for (const undo of [
    () => page.keyboard.press('ControlOrMeta+z'),
    () => page.getByTestId('finder-undo').click(),
  ]) {
    await nameOf(tile(finder, 'm2')).click()
    await page.keyboard.press('Backspace')
    await expect.poll(() => storedKeys(id)).toEqual(['m1', 'm3'])
    await undo()
    await expect.poll(() => storedKeys(id)).toEqual(['m1', 'm2', 'm3'])
    await expect.poll(() => shownKeys(finder)).toEqual(['m1', 'm2', 'm3'])
  }
})

test('images copied in a field paste into a field of images only', async ({page}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const id = await openLab(page, {
    gallery: [media('m1'), media('m2')],
    imagesOnly: [media('x1'), media('x2')],
  })
  await nameOf(tile(finderOf(page), 'm1')).click()
  await nameOf(tile(finderOf(page), 'm2')).click({
    modifiers: ['ControlOrMeta'],
  })
  await page.keyboard.press('ControlOrMeta+c')
  await nameOf(tile(finderOf(page, 'Images only'), 'x1')).click()
  await page.keyboard.press('ControlOrMeta+v')
  await expect
    .poll(async () =>
      (await storedKeys(id, [], 'Images only')).map((key) => (/^x\d$/.test(key) ? key : 'new')),
    )
    .toEqual(['x1', 'new', 'new', 'x2'])
  expect(await storedKeys(id)).toEqual(['m1', 'm2'])
})

test('F2 on a Hero without a heading fills it, and its marker goes', async ({page}) => {
  const id = await openLab(page, {
    modules: [{_type: 'heroModule', _key: 'h1'}],
  })
  const hero = tile(finderOf(page, 'Modules'), 'h1')
  await expect(hero.getByTestId('finder-validation')).toBeVisible()
  await nameOf(hero).click()
  await page.keyboard.press('F2')
  await page.getByTestId('finder-rename').fill('Welcome')
  await page.getByTestId('finder-rename').press('Enter')
  await expect.poll(async () => (await storedAt(id, [], 'Modules'))[0]?.heading).toBe('Welcome')
  await expect(hero.getByTestId('finder-validation')).toHaveCount(0)
  await expect(hero).toHaveAccessibleDescription('')
})

test('a module dragged onto a section moves into it in the tiles too', async ({page}) => {
  const id = await openLab(page, {
    modules: [folder('s1', 'Intro'), text('t1', 'One'), text('t2', 'Two')],
  })
  const finder = finderOf(page, 'Modules')
  await finder.getByTestId('finder-view-tiles').click()
  await dragTo(
    page,
    () => grabPoint(tile(finder, 't2')),
    () => intoPoint(tile(finder, 's1')),
  )
  await expect.poll(() => storedKeys(id, [], 'Modules')).toEqual(['s1', 't1'])
  expect(await storedKeys(id, ['s1'], 'Modules')).toEqual(['t2'])
})

test('a change typed just before Escape is kept', async ({page}) => {
  const id = await openLab(page, {modules: [text('t1', 'About us')]})
  await nameOf(tile(finderOf(page, 'Modules'), 't1')).dblclick()
  await page.getByTestId('finder-edit').getByLabel('Title').fill('Our story')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('finder-edit')).toHaveCount(0)
  await expect.poll(async () => (await storedAt(id, [], 'Modules'))[0]?.title).toBe('Our story')
})

test('on a phone the search of Add takes the focus on a tap only, and the page keeps its scale @mobile', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'touch only')
  await openLab(page, {modules: [text('t1', 'One')]})
  await finderOf(page, 'Modules').getByTestId('finder-add').tap()
  const search = page.getByRole('menu').getByTestId('finder-add-search')
  await expect(search).toBeVisible()
  await expect(search).not.toBeFocused()
  await search.tap()
  await expect(search).toBeFocused()
  expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1)
})

test('on a phone a tap on the alert of an item shows its message @mobile', async ({page, isMobile}) => {
  test.skip(!isMobile, 'touch only')
  await openLab(page, {modules: [{_type: 'heroModule', _key: 'h1'}]})
  const hero = tile(finderOf(page, 'Modules'), 'h1')
  await hero.getByTestId('finder-validation').tap()
  const message = page.getByText('Heading: Required', {exact: true})
  await expect(message).toBeVisible()
  await nameOf(hero).tap()
  await expect(message).toBeHidden()
  await expect(hero).toHaveAttribute('aria-selected', 'true')
})
