import { test, expect } from '@playwright/test'
import { searchIndex, searchPages } from '../src/search.ts'
import { key, makePage } from '../src/workspace.ts'

function note(id, title, html = '', parent = null) {
  return { ...makePage(parent), id, title, html }
}
const pages = [
  note('one', 'Weekly notes', '<p>Consider <b>op</b>en&nbsp;source software &amp; licensing.</p>'),
  note('two', 'Reading', '<p>Open-source </p>'.repeat(30)),
  note('three', 'Source material for open projects'),
  note('four', 'A guide to open source'),
  note('parent', 'Open source projects'),
  note('child', 'Open Source Development Tools', '', 'parent'),
]
const ids = (query, data = pages) => searchPages(searchIndex(data), query).map((hit) => hit.page.id)
test('exact title, title prefix with parent context, title phrase, all title words, then body', () => {
  const results = ids('  OPEN-source  ', [...pages, note('exact', 'Open source')])
  expect(results).toEqual(['exact', 'child', 'parent', 'four', 'three', 'two', 'one'])
  expect(ids('source OPEN')[0]).toBe('child')
  expect(ids('open source dev')).toEqual(['child'])
  expect(ids('open soruce')[0]).toBe('child')
  expect(ids('open unrelated')).toEqual([])
})
test('search handles accents, split words, separate terms, and excludes markup', () => {
  const data = [note('a', 'Café', '<p class="hidden">Brûlée</p><p>Ideas</p>'), ...pages]
  expect(ids('cafe brulee', data)).toEqual(['a'])
  expect(ids('ideas BRÛLÉE', data)).toEqual(['a'])
  expect(ids('hidden', data)).toEqual([])
  expect(searchPages(searchIndex(data), 'source software')[0].excerpt).toBe(
    'Consider open source software & licensing.',
  )
})
test('narrow search shows the nested title, path and snippets, skips trash and opens the top hit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const workspace = {
    pages: [...pages, { ...note('deleted', 'Open source'), deleted: true }],
    active: 'one',
    expanded: [],
    font: 'sans',
    wide: false,
  }
  await page.addInitScript(({ key, workspace }) => localStorage.setItem(key, JSON.stringify(workspace)), {
    key,
    workspace,
  })
  await page.goto(process.env.FOLIO_URL || new URL('../Folio.html', import.meta.url).href)
  await page.getByTitle('Open sidebar').click()
  await page.getByRole('button', { name: /Search/ }).click()
  const input = page.getByPlaceholder('Search titles and notes')
  await input.fill('open source')
  const rows = page.locator('.search-hit')
  await expect(rows).toHaveCount(6)
  await expect(rows.first().locator('strong')).toHaveText('Open Source Development Tools')
  await expect(rows.first().locator('small')).toHaveText('Open source projects')
  await expect(rows.last().locator('.excerpt mark')).toHaveText(['open', 'source'])
  expect(await rows.first().evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await input.press('ArrowDown')
  await expect(rows.nth(1)).toHaveClass(/chosen/)
  await input.press('ArrowUp')
  await input.press('Enter')
  await expect(page.getByLabel('Page title', { exact: true })).toHaveValue('Open Source Development Tools')
})
