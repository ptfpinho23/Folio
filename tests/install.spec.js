import { test, expect, chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const live = process.env.FOLIO_PWA_URL
const options = {
  channel: 'chromium',
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: process.env.FOLIO_BROWSER_MAP ? ['--host-resolver-rules=' + process.env.FOLIO_BROWSER_MAP] : [],
  viewport: { width: 385, height: 750 },
  hasTouch: true,
  isMobile: true,
}

test('Folio installs from a secure origin and caches only public UI files', async () => {
  const context = await chromium.launchPersistentContext('', options)
  const page = context.pages()[0]
  let server,
    dir,
    url = live
  try {
    if (!url) {
      dir = mkdtempSync(join(tmpdir(), 'folio-pwa-'))
      server = spawn(process.execPath, ['network/server.mjs'], {
        env: { ...process.env, FORCE_COLOR: undefined, FOLIO_HOST: '127.0.0.1', FOLIO_DATA: dir, PORT: '0' },
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      const [line] = await once(server.stdout, 'data')
      url = 'http://127.0.0.1:' + String(line).match(/127\.0\.0\.1 (\d+)/)[1]
    }
    const cdp = await context.newCDPSession(page)
    await cdp.send('Page.enable')
    await page.goto(url)
    await expect(page.getByText('Install Folio', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => window.isSecureContext)).toBe(true)
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated')
    const manifest = await cdp.send('Page.getAppManifest')
    expect(manifest.errors).toEqual([])
    expect(JSON.parse(manifest.data)).toMatchObject({ name: 'Folio', display: 'standalone', start_url: '/' })
    const icons = await page.evaluate(async () => {
      const app = await (await fetch('/manifest.webmanifest')).json()
      return Promise.all(
        app.icons.map(async (icon) => {
          const img = new Image()
          img.src = icon.src
          await img.decode()
          return [img.naturalWidth, img.naturalHeight, icon.purpose]
        }),
      )
    })
    expect(icons).toEqual([
      [192, 192, 'any'],
      [512, 512, 'any'],
      [512, 512, 'maskable'],
    ])
    expect((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors).toEqual([])
    const cached = await page.evaluate(async () => {
      const [name] = await caches.keys()
      return (await (await caches.open(name)).keys()).map((req) => new URL(req.url).pathname).sort()
    })
    expect(cached).toEqual(['/', '/icon-180.png', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest'])
    await context.setOffline(true)
    await cdp.send('Network.overrideNetworkState', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    })
    await page.reload()
    await expect(page.getByText(/You’re offline/)).toBeVisible()
    expect(
      await page.evaluate(async () => {
        try {
          await fetch('/api/workspace')
          return false
        } catch {
          return true
        }
      }),
    ).toBe(true)
    await context.setOffline(false)
    await cdp.send('Network.overrideNetworkState', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    })
    await expect(page.getByText('Open Folio', { exact: true })).toBeEnabled()
  } finally {
    await context.close()
    if (server) server.kill()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})
