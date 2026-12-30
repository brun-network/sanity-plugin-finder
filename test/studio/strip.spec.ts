import {expect, openStudio, test} from './fixtures.ts'
import {folder, media} from './helpers.ts'
import {createDraft, getDraft} from './sanity.ts'

test('a field in the strip view keeps one line, and a drag to its edge scrolls it', async ({page}) => {
  const items = [folder('f1', 'One'), ...Array.from({length: 11}, (_, index) => media(`m${index}`))]
  const id = await createDraft('finderLab', {title: 'strip', filmstrip: items})
  await openStudio(page, `/structure/finderLab;${id}`)
  const finder = page.getByTestId('finder').and(page.getByRole('group', {name: 'Filmstrip'}))
  await finder.scrollIntoViewIfNeeded()
  const tiles = finder.getByRole('option')
  await expect(tiles).toHaveCount(12)
  expect(await tiles.evaluateAll((all) => new Set(all.map((one) => (one as HTMLElement).offsetTop)).size)).toBe(1)
  const [from, frame] = [(await tiles.nth(1).boundingBox())!, (await finder.boundingBox())!]
  await page.mouse.move(from.x + from.width / 2, from.y + 45)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + 45, {steps: 3})
  await page.mouse.move(frame.x + frame.width - 6, from.y + 45, {steps: 15})
  await page.waitForTimeout(2000)
  await page.mouse.up()
  const stored = async () => ((await getDraft<{filmstrip: {_key: string}[]}>(id))?.filmstrip ?? []).map(({_key}) => _key)
  await expect.poll(async () => (await stored()).indexOf('m0')).toBeGreaterThan(8)
  expect((await stored())[0]).toBe('f1')
})
