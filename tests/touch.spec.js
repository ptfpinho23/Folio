import { test, expect } from '@playwright/test'

test.use({
  viewport: { width: 385, height: 750 },
  hasTouch: true,
  isMobile: true,
  userAgent:
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36',
})
test('formatting follows touch selection and keyboard', async ({ page }) => {
  await page.goto(new URL('../Folio.html', import.meta.url).href)
  await page.getByTitle('Open sidebar').tap()
  await page.getByText('New page', { exact: true }).tap()
  await page.getByLabel('Page title').press('Enter')
  const editor = page.locator('.tiptap')
  await page.keyboard.type('Fhhh and more')
  // The Android browser reports a selected word, then a handle drag.
  // Neither change has a mouseup or keyup event.
  await editor.evaluate((el) => {
    const text = el.querySelector('p').firstChild
    getSelection().setBaseAndExtent(text, 0, text, 4)
  })
  await expect(page.locator('.format')).toBeVisible()
  await page.setViewportSize({ width: 385, height: 382 })
  await expect(page.locator('.format')).toBeInViewport({ ratio: 1 })
  await editor.evaluate((el) => {
    const text = el.querySelector('p').firstChild
    getSelection().setBaseAndExtent(text, 8, text, 0)
  })
  await expect.poll(() => page.evaluate(() => getSelection().toString())).toBe('Fhhh and')
  await page.getByTitle('Text color and highlight').tap()
  await expect(page.locator('.format')).toBeInViewport({ ratio: 1 })
  await page.getByTitle('Red text color').tap()
  await expect(editor.locator('span[style]')).toHaveText('Fhhh and')
  await page.getByTitle('Bold', { exact: true }).tap()
  await expect(editor.locator('strong')).toHaveText('Fhhh and')
  await editor.evaluate((el) => getSelection().collapse(el.querySelector('p'), 0))
  await expect(page.locator('.format')).toHaveCount(0)
})

test('single taps format just the tapped word and scrolling keeps the menu reachable', async ({ page }) => {
  await page.goto(new URL('../Folio.html', import.meta.url).href)
  const paragraph = page.locator('.tiptap > p').nth(1)
  await paragraph.tap({ position: { x: 28, y: 14 } })
  await expect(page.locator('.format')).toBeVisible()
  await page.locator('main').evaluate((el) => (el.scrollTop += 110))
  await expect(page.locator('.format')).toBeInViewport({ ratio: 1 })
  await page.getByTitle('Italic', { exact: true }).tap()
  await expect(paragraph.locator('em')).toHaveText('slow')
  await page.getByTitle('Text color and highlight').tap()
  await page.getByTitle('Green background color').tap()
  await expect(paragraph.locator('mark').filter({ hasText: 'slow' })).toHaveCSS(
    'background-color',
    'rgb(211, 239, 222)',
  )
})
