import type {Locator, Page} from '@playwright/test'

import {expect, openStudio, test} from './fixtures.ts'
import {mutate, query} from './sanity.ts'

type Stored = {_id: string; orderRank?: string; orderFolder?: {_ref: string}; title?: string; client?: string}

const COLORS = ['tomato', 'steelblue', 'seagreen', 'orchid', 'goldenrod']
const TYPES = '_type in ["project", "finder.folder"]'
const folderDoc = (id: string, title: string, rank: string, parent?: string) => ({
  _id: id,
  _type: 'finder.folder',
  documentType: 'project',
  title,
  slug: {_type: 'slug', current: title.toLowerCase()},
  orderRank: rank,
  ...(parent && {parent: {_type: 'reference', _ref: parent, _weak: true}}),
})

// Every list shows every project: these specs share them, so they run one after the other.
test.describe.configure({mode: 'default'})

test.beforeEach(async () => {
  const old = await query<string[]>(`*[${TYPES}]._id`)
  await mutate(old.map((id) => ({delete: {id}})))
  await mutate([
    ...COLORS.map((color, index) => ({
      create: {
        _id: `p${index}`,
        _type: 'project',
        title: `Project ${index}`,
        client: `Client ${index}`,
        color,
        orderRank: `0|i0000${index}:`,
      },
    })),
    {
      create: {
        _id: 'drafts.p1',
        _type: 'project',
        title: 'Project 1',
        client: 'Client 1',
        color: 'steelblue',
        orderRank: '0|i00001:',
      },
    },
    {create: folderDoc('web', 'Web', '0|i00002:')},
  ])
})

const listOf = (page: Page) => page.getByTestId('finder-list')
const cell = (list: Locator, name: string) => list.getByRole('option', {name, exact: true})
const names = (list: Locator) =>
  list.getByRole('option').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))
const stored = async (id: string) => (await query<Stored[]>('*[_id == $id]', {id}))[0]

async function open(page: Page, id = 'finder-project', first = 'Web') {
  await openStudio(page, `/structure/${id}`)
  const list = listOf(page)
  await expect(cell(list, first)).toBeVisible({timeout: 30_000})
  await expect(cell(list, 'Project 4')).toBeVisible()
  return list
}

/** Carries an item to the middle of another element. */
async function carry(page: Page, from: Locator, to: Locator) {
  const [a, b] = [(await from.boundingBox())!, (await to.boundingBox())!]
  const [x, y] = [a.x + a.width / 2, a.y + Math.min(a.height / 2, 45)]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 12, y + 4, {steps: 3})
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 45), {steps: 15})
  await page.waitForTimeout(150)
  await page.mouse.up()
}

test('a drag reorders with one write, on the draft and the published document', async ({page}) => {
  const list = await open(page)
  await carry(page, cell(list, 'Project 1'), cell(list, 'Project 3'))
  await expect
    .poll(() => names(list))
    .toEqual(['Web', 'Project 0', 'Project 2', 'Project 3', 'Project 1', 'Project 4'])
  await expect.poll(async () => (await stored('p1'))?.orderRank).not.toBe('0|i00001:')
  const ranks = await query<Record<string, string>[]>(`*[${TYPES}]{_id, orderRank}`)
  const rankOf = Object.fromEntries(ranks.map(({_id, orderRank}) => [_id, orderRank]))
  expect(rankOf['drafts.p1']).toBe(rankOf.p1)
  expect(rankOf.p1! > '0|i00003:' && rankOf.p1! < '0|i00004:').toBe(true)
  expect([rankOf.p0, rankOf.p2, rankOf.p3, rankOf.web]).toEqual([
    '0|i00000:',
    '0|i00002:',
    '0|i00003:',
    '0|i00002:',
  ])
})

test('into a folder, back by the crumb, and undone with the keyboard', async ({page}) => {
  const list = await open(page)
  await carry(page, cell(list, 'Project 1'), cell(list, 'Web'))
  await expect(cell(list, 'Project 1')).toHaveCount(0)
  await expect.poll(async () => (await stored('p1'))?.orderFolder?._ref).toBe('web')
  expect((await stored('drafts.p1'))?.orderFolder?._ref).toBe('web')
  await cell(list, 'Web').locator('svg').first().dblclick()
  await expect.poll(() => names(list)).toEqual(['Project 1'])
  await carry(page, cell(list, 'Project 1'), list.getByTestId('finder-crumb').first())
  await expect.poll(async () => (await stored('p1'))?.orderFolder).toBeUndefined()
  await expect(list).toContainText('Web is empty')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => names(list)).toEqual(['Project 1'])
  await expect.poll(async () => (await stored('p1'))?.orderFolder?._ref).toBe('web')
})

test('a document created in a folder lands in it, with the initial values of its type, and stays there once published', async ({
  page,
}) => {
  const list = await open(page)
  await cell(list, 'Web').locator('svg').first().dblclick()
  await list.getByTestId('finder-new-document').click()
  const title = page.getByTestId('field-title').getByRole('textbox')
  await expect(title).toBeEditable({timeout: 20_000})
  await title.fill('Made in Web')
  await expect(cell(list, 'Made in Web')).toBeVisible()
  const made = async () => (await query<Stored[]>('*[title == "Made in Web"]'))[0]
  await expect.poll(async () => (await made())?.orderFolder?._ref).toBe('web')
  expect((await made())!.client).toBe('New client')
  expect((await made())!.orderRank! > '0|i00004:').toBe(true)
  await page.getByRole('button', {name: 'Publish', exact: true}).click()
  await expect.poll(async () => (await made())?._id.startsWith('drafts.')).toBe(false)
  expect((await made())!.orderFolder?._ref).toBe('web')
  await expect(cell(list, 'Made in Web')).toBeVisible()
})

test('a new folder is named, filled with a selection, and deleted without its documents', async ({page}) => {
  const list = await open(page)
  await cell(list, 'Project 2').locator('[data-name]').click()
  await cell(list, 'Project 3')
    .locator('[data-name]')
    .click({modifiers: ['ControlOrMeta']})
  await cell(list, 'Project 3').locator('[data-name]').click({button: 'right'})
  await page.getByRole('menuitem', {name: 'New folder with 2 items'}).click()
  await list.getByTestId('finder-rename').fill('Print')
  await page.keyboard.press('Enter')
  await expect.poll(() => names(list)).toEqual(['Web', 'Print', 'Project 0', 'Project 1', 'Project 4'])
  await expect
    .poll(() => query('*[orderFolder->slug.current == "print"] | order(orderRank).title'))
    .toEqual(['Project 2', 'Project 3'])
  await cell(list, 'Print').locator('svg').first().click({button: 'right'})
  await page.getByRole('menuitem', {name: 'Delete folder, keep its content'}).click()
  await expect
    .poll(async () => (await names(list)).toSorted())
    .toEqual(['Project 0', 'Project 1', 'Project 2', 'Project 3', 'Project 4', 'Web'])
  await expect.poll(() => query('count(*[defined(orderFolder)])')).toBe(0)
})

test('a click opens the document, whose link shows its folder', async ({page}) => {
  await mutate([{patch: {id: 'p4', set: {orderFolder: {_type: 'reference', _ref: 'web', _weak: true}}}}])
  await openStudio(page, '/structure/finder-project;p4')
  const list = listOf(page)
  await expect(cell(list, 'Project 4')).toHaveAttribute('aria-selected', 'true', {timeout: 30_000})
  expect(await names(list)).toEqual(['Project 4'])
  await list.getByTestId('finder-crumb').first().click()
  await cell(list, 'Project 0').locator('[data-name]').click()
  await expect(page).toHaveURL(/finder-project;p0/)
  await expect(page.getByTestId('field-title').getByRole('textbox')).toHaveValue('Project 0')
})

test('the strip: custom items and folders, one line, ordered by drag and by keyboard', async ({page}) => {
  const list = await open(page, 'cards')
  await expect(list.getByTestId('card').first()).toHaveText('Project 0 for Client 0')
  await expect(list.getByTestId('shelf')).toHaveText('Web (0)')
  const tops = await list
    .getByRole('option')
    .evaluateAll((all) => new Set(all.map((one) => one.getBoundingClientRect().top)).size)
  expect(tops).toBe(1)
  await carry(page, cell(list, 'Project 1'), cell(list, 'Project 0'))
  await expect.poll(async () => (await names(list)).slice(0, 2)).toEqual(['Project 1', 'Project 0'])
  await list.getByRole('listbox').focus()
  await page.keyboard.press('Home')
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(async () => (await names(list)).slice(0, 2)).toEqual(['Project 0', 'Project 1'])
})

test('views, a list without folders, and its filter', async ({page}) => {
  await mutate([
    {patch: {id: 'p3', set: {client: 'Hidden', orderFolder: {_type: 'reference', _ref: 'web', _weak: true}}}},
  ])
  const list = await open(page, 'plain', 'Project 0')
  expect(await names(list)).toEqual(['Project 0', 'Project 1', 'Project 2', 'Project 4'])
  await expect(list.getByTestId('finder-new-folder')).toHaveCount(0)
  await list.getByTestId('finder-view-list').click()
  await carry(page, cell(list, 'Project 4'), cell(list, 'Project 0'))
  await expect.poll(() => names(list)).toEqual(['Project 4', 'Project 0', 'Project 1', 'Project 2'])
})

test('a refused write is taken back and said', async ({page}) => {
  const list = await open(page)
  await page.route(/\/data\/mutate\//, (route) =>
    route.fulfill({status: 403, json: {error: {description: 'Insufficient permissions'}}}),
  )
  await carry(page, cell(list, 'Project 4'), cell(list, 'Project 0'))
  await expect(page.getByText('The new order was not saved')).toBeVisible()
  await expect
    .poll(() => names(list))
    .toEqual(['Web', 'Project 0', 'Project 1', 'Project 2', 'Project 3', 'Project 4'])
})

test('a change made elsewhere shows, and no menu offers a folder', async ({page}) => {
  const list = await open(page)
  await mutate([{patch: {id: 'p0', set: {orderRank: '0|z00000:'}}}])
  await expect.poll(async () => (await names(list)).at(-1)).toBe('Project 0')
  await page.getByTestId('new-document-button').click()
  await expect(page.getByText('Finder lab', {exact: true}).last()).toBeVisible()
  await expect(page.getByTestId('create-new-finder.folder')).toHaveCount(0)
  await expect(page.getByText('In a folder')).toHaveCount(0)
})
