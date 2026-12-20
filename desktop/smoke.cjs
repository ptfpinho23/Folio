const { _electron } = require('playwright')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
async function run() {
  const profile = mkdtempSync(path.join(tmpdir(), 'folio-test-'))
  const executable = process.argv[2]
  const electron = await _electron.launch({
    executablePath: executable ? path.resolve(executable) : require('electron'),
    args: ['--user-data-dir=' + profile, ...(executable ? [] : [__dirname])],
    timeout: 30000,
  })
  try {
    const page = await electron.firstWindow({ timeout: 30000 })
    page.setDefaultTimeout(7500)
    await page.getByText('New page', { exact: true }).click()
    await page.getByLabel('Page title').fill('Desktop note')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Check @tomorrow')
    await page.locator('.tiptap [data-date]').waitFor()
    await page.reload()
    await page.locator('.tiptap [data-date]').waitFor()
    assert.equal(await page.getByLabel('Page title').inputValue(), 'Desktop note')
    await page.getByText('Settings', { exact: true }).click()
    await page.getByLabel('Folio server URL').waitFor()
    assert.equal(await page.evaluate(() => typeof window.require), 'undefined')
    console.log('Offline desktop editing, date tags, storage and server settings passed.')
  } finally {
    await electron.close()
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
