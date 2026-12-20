import { test, expect } from '@playwright/test'

const app = new URL('../Folio.html', import.meta.url).href
test('Folio follows the device, saves local overrides and leaves note data unchanged', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto(app)
  await page.locator('.tiptap').waitFor()
  const notes = () => page.evaluate(() => localStorage.getItem('folio.workspace.v1'))
  const original = await notes()
  const theme = async (scheme) => {
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme)
    await expect(page.locator('html')).toHaveCSS('color-scheme', scheme)
    await expect(page.locator('meta[name=theme-color]')).toHaveAttribute(
      'content',
      scheme === 'dark' ? '#191c1b' : '#f8f8f6',
    )
  }
  await theme('dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await theme('light')
  await page.getByText('Settings', { exact: true }).click()
  const device = page.getByRole('button', { name: 'Follow device' })
  await expect(device).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await theme('dark')
  await page.reload()
  await theme('dark')
  await page.getByText('Settings', { exact: true }).click()
  await page.getByRole('button', { name: 'Light', exact: true }).click()
  await page.emulateMedia({ colorScheme: 'dark' })
  await theme('light')
  await device.click()
  await theme('dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await theme('light')
  expect(await notes()).toBe(original)
})
