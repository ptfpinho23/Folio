import { test, expect } from '@playwright/test'
import { resolveDate } from '../src/dates.ts'

test('relative dates use local calendar days and clamp short months', () => {
  const wed = new Date(2028, 1, 23, 23, 50)
  for (const [input, date] of Object.entries({
    today: '2028-02-23',
    tomorrow: '2028-02-24',
    'next Wednesday': '2028-03-01',
    'this Monday': '2028-02-21',
    'last friday': '2028-02-18',
    'next Thu': '2028-02-24',
    'next week': '2028-03-01',
    'in 2 weeks': '2028-03-08',
    amanhã: '2028-02-24',
    'próxima quarta-feira': '2028-03-01',
    '2028-02-29': '2028-02-29',
    '2027-02-29': null,
    tomorrowish: null,
    user: null,
  }))
    expect(resolveDate(input, wed), input).toBe(date)
  expect(resolveDate('next month', new Date(2028, 0, 31))).toBe('2028-02-29')
  expect(resolveDate('next year', new Date(2028, 1, 29))).toBe('2029-02-28')
  expect(resolveDate('tomorrow', new Date(2026, 11, 31))).toBe('2027-01-01')
})

test('typing date mentions inserts editable date tags, keeps punctuation and supports undo', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 20, 12))
  await page.goto(new URL('../Folio.html', import.meta.url).href)
  await page.getByText('New page', { exact: true }).click()
  await page.getByLabel('Page title').press('Enter')
  const tags = page.locator('.tiptap [data-date]')
  await page.keyboard.type('Follow up @tomorrow')
  await expect(tags).toHaveAttribute('data-date', '2026-12-21')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.locator('.tiptap')).toHaveText('Follow up @tomorrow')
  await page.waitForTimeout(500)
  await expect(tags).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await page.keyboard.type(', meet @next wednesday at 10. ')
  await expect(tags.nth(1)).toHaveAttribute('data-date', '2026-12-23')
  await expect(page.locator('.tiptap')).toHaveText(
    'Follow up December 21, 2026, meet December 23, 2026 at 10.',
  )
  await page.keyboard.insertText('@in 2 weeks')
  await page.keyboard.press('Enter')
  await expect(tags.nth(2)).toHaveAttribute('data-date', '2027-01-03')
  await page.keyboard.type(' me@tomorrow.com @tomorrowish @unknown ')
  await page.keyboard.press('ControlOrMeta+e')
  await page.keyboard.type('@today ')
  await expect(tags).toHaveCount(3)
  await page.reload()
  await tags.nth(1).click()
  await expect(page.locator('.datepop input').first()).toHaveValue('2026-12-23')
  await page.locator('.datepop input').first().fill('2026-12-30')
  await page.getByText('Done', { exact: true }).click()
  await expect(tags.nth(1)).toHaveAttribute('data-date', '2026-12-30')
})
