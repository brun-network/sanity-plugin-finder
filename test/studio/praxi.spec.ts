import {expect, test} from './fixtures.ts'
import {finderOf, folder, media, nameOf, openLab, storedAt, storedKeys, tile} from './helpers.ts'

// The Finder knows nothing of praxi: Sanity's own preview and form do the work, as for any type of a plugin.
test('a video of sanity-plugin-praxi is added from the Finder, with its own importer', async ({page}) => {
  const id = await openLab(page, {films: [media('m1')]})
  const finder = finderOf(page, 'Films')
  await expect(finder.getByTestId('finder-upload')).toBeVisible()
  await finder.getByTestId('finder-add').click()
  await page.getByRole('menuitem', {name: 'Video'}).click()
  const form = page.getByTestId('finder-edit')
  await expect(form).toBeVisible()
  await expect(form.locator('input[type="file"]')).toHaveCount(1)
  await expect.poll(async () => (await storedAt(id, [], 'Films')).map((item) => item._type)).toEqual(['image', 'praxi.video'])
})

test('a video of sanity-plugin-praxi shows its file name, moves into a folder and opens its player', async ({page}) => {
  const video = {_type: 'praxi.video', _key: 'v1', duration: 12, source: {filename: 'Waves.mov'}}
  const id = await openLab(page, {films: [folder('f1', 'Sea'), video]})
  const finder = finderOf(page, 'Films')
  await expect(tile(finder, 'v1')).toHaveAccessibleName('Waves.mov')
  await nameOf(tile(finder, 'v1')).dblclick()
  await expect(page.getByTestId('finder-edit')).toBeVisible()
  await page.keyboard.press('Escape')
  await nameOf(tile(finder, 'v1')).click({button: 'right'})
  await page.getByRole('button', {name: 'Move to…'}).hover()
  await page.getByRole('menuitem', {name: 'Sea'}).click()
  await expect.poll(() => storedKeys(id, ['f1'], 'Films')).toEqual(['v1'])
})
