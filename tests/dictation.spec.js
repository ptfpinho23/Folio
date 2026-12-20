import { test, expect, chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const audio = process.env.FOLIO_TEST_AUDIO
const live = process.env.FOLIO_SPEECH_URL
test('microphone capture, cancel, transcription and insertion at the cursor', async () => {
  test.setTimeout(52000)
  test.skip(!audio, 'Set FOLIO_TEST_AUDIO to the whisper.cpp sample for the speech integration test.')
  const dir = live ? '.folio' : mkdtempSync(join(tmpdir(), 'folio-speech-'))
  let server,
    browser,
    url = live
  try {
    if (!live) {
      server = spawn(process.execPath, ['network/server.mjs'], {
        env: { ...process.env, FORCE_COLOR: undefined, FOLIO_HOST: '127.0.0.1', FOLIO_DATA: dir, PORT: '0' },
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      const [line] = await once(server.stdout, 'data')
      url = 'http://127.0.0.1:' + String(line).match(/127\.0\.0\.1 (\d+)/)[1]
    }
    const token = readFileSync(join(dir, 'access-key.txt'), 'utf8').trim()
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--use-file-for-fake-audio-capture=' + audio,
        ...(process.env.FOLIO_BROWSER_MAP ? ['--host-resolver-rules=' + process.env.FOLIO_BROWSER_MAP] : []),
      ],
    })
    const page = await browser.newPage({
      viewport: { width: 385, height: 750 },
      hasTouch: true,
      isMobile: true,
      colorScheme: 'dark',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(() => {
      const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      navigator.mediaDevices.getUserMedia = async (options) => {
        window.folioTestStream = await capture(options)
        return window.folioTestStream
      }
    })
    let uploads = 0
    page.on('request', (req) => {
      if (req.url().endsWith('/api/transcribe')) uploads++
    })
    await page.goto(url)
    await page.getByLabel('Access key').fill(token)
    await page.getByText('Open Folio', { exact: true }).tap()
    await page.locator('.tiptap').waitFor()
    if (!live) {
      await page.getByTitle('Open sidebar').tap()
      await page.getByText('New page', { exact: true }).tap()
      await page.getByLabel('Page title').press('Enter')
      await page.keyboard.type('Before after')
    }
    const mic = page.getByRole('button', { name: 'Dictate', exact: true })
    const stop = page.getByRole('button', { name: 'Stop', exact: true })
    await mic.tap()
    await expect(stop).toBeVisible()
    await page.getByText('Cancel', { exact: true }).tap()
    expect(await page.evaluate(() => window.folioTestStream.active)).toBe(false)
    expect(uploads).toBe(0)
    if (!live) {
      const caret = await page.locator('.tiptap p').evaluate((el) => {
        const pos = document.createRange()
        pos.setStart(el.firstChild, 6)
        pos.collapse(true)
        const r = pos.getBoundingClientRect()
        return [r.left, r.top + r.height / 2]
      })
      await page.touchscreen.tap(...caret)
      await expect.poll(() => page.evaluate(() => getSelection().anchorOffset)).toBe(6)
    }
    await mic.tap()
    await expect(stop).toBeVisible()
    await page.getByLabel('Spoken language').selectOption('en')
    await page.waitForTimeout(7000)
    await stop.tap()
    expect(await page.evaluate(() => window.folioTestStream.active)).toBe(false)
    const draft = page.getByLabel('Transcript', { exact: true })
    await expect(draft).toBeVisible({ timeout: 22000 })
    expect(await draft.inputValue()).toMatch(/country|americans/i)
    expect(uploads).toBe(1)
    if (live) {
      await page.getByText('Cancel', { exact: true }).tap()
    } else {
      await draft.fill('some <b>literal</b> speech')
      await page.getByText('Insert', { exact: true }).tap()
      await expect(page.locator('.tiptap')).toHaveText('Before some <b>literal</b> speech after')
      await expect(page.locator('.tiptap strong')).toHaveCount(0)
      await page.waitForFunction(() => document.querySelector('.saved').textContent === 'Saved to server')
      await page.reload()
      await expect(page.locator('.tiptap')).toHaveText('Before some <b>literal</b> speech after')
      await page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = () =>
          Promise.reject(new DOMException('Denied', 'NotAllowedError'))
      })
      await mic.tap()
      await expect(page.getByRole('alert')).toContainText('blocked')
      await page.keyboard.press('Escape')
      await expect(page.locator('dialog')).not.toBeVisible()
    }
    expect(errors).toEqual([])
  } finally {
    await browser?.close()
    if (server) server.kill()
    if (!live) rmSync(dir, { recursive: true, force: true })
  }
})
