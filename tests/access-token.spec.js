import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'

test('change the shared access token, revoke stale clients and persist across restarts', async ({
  browser,
}) => {
  test.setTimeout(30000)
  const dir = mkdtempSync(join(tmpdir(), 'folio-token-'))
  const keyFile = join(dir, 'access-key.txt')
  let server, url
  async function start() {
    server = spawn(process.execPath, ['network/server.mjs'], {
      env: { ...process.env, FORCE_COLOR: undefined, FOLIO_HOST: '127.0.0.1', FOLIO_DATA: dir, PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const [line] = await once(server.stdout, 'data')
    url = 'http://127.0.0.1:' + String(line).match(/127\.0\.0\.1 (\d+)/)[1]
  }
  async function stop() {
    if (server?.exitCode === null && !server.killed) {
      server.kill()
      await once(server, 'exit')
    }
  }
  const headers = (token) => ({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' })
  const read = (token) => fetch(url + '/api/workspace', { headers: headers(token) })
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: true,
    colorScheme: 'dark',
  })
  try {
    await start()
    const old = readFileSync(keyFile, 'utf8').trim()
    const next = randomBytes(24).toString('base64url')
    const before = await (await read(old)).json()
    const change = (token, h) =>
      fetch(url + '/api/access-token', { method: 'PUT', headers: h, body: JSON.stringify({ token }) })
    expect((await change(next, {})).status).toBe(401)
    expect((await change(next, { ...headers(old), Origin: 'https://example.com' })).status).toBe(403)
    for (const bad of [old, 'short', next + ' ', next + '\n', next + ' '.repeat(4000), next.repeat(9), null])
      expect((await change(bad, headers(old))).status).toBe(400)

    const login = async (page) => {
      await page.goto(url)
      await page.getByLabel('Access key').fill(old)
      await page.getByText('Open Folio', { exact: true }).tap()
      await page.locator('.tiptap').waitFor()
    }
    const p = await context.newPage()
    p.setDefaultTimeout(4500)
    const other = await context.newPage()
    await login(other)
    await p.bringToFront()
    await login(p)
    await p.getByTitle('Open sidebar').tap()
    await p.getByText('Settings', { exact: true }).tap()
    const startEdit = p.getByRole('button', { name: 'Change access token' })
    await startEdit.tap()
    const panel = p.getByRole('region', { name: 'Access token' })
    const input = panel.getByLabel('New access token')
    const confirm = panel.getByLabel('Confirm access token')
    const save = panel.getByText('Save token')
    await panel.getByText('Generate', { exact: true }).tap()
    expect((await input.inputValue()).length).toBeGreaterThanOrEqual(24)
    expect(await input.inputValue()).toEqual(await confirm.inputValue())
    await panel.getByText('Cancel').tap()
    expect((await read(old)).status).toBe(200)
    await startEdit.tap()
    await expect(input).toHaveValue('')
    await expect(input).toHaveAttribute('type', 'password')
    await input.fill('too-short')
    await save.tap()
    await expect(panel.getByRole('alert')).toContainText('24')
    await input.fill(next)
    await save.tap()
    await expect(panel.getByRole('alert')).toContainText('match')
    await confirm.fill(next)
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await save.tap()
    await expect(panel.getByRole('status')).toContainText('Token updated')
    expect((await read(old)).status).toBe(401)
    expect((await change(old, headers(old))).status).toBe(401)
    for (const path of ['/mcp', '/api/transcribe'])
      expect((await fetch(url + path, { method: 'POST', headers: headers(old) })).status).toBe(401)
    expect(await (await read(next)).json()).toEqual(before)
    expect(readFileSync(keyFile, 'utf8').trim()).toBe(next)
    expect(statSync(keyFile).mode & 0o777).toBe(0o600)
    const connection = p.getByRole('region', { name: 'MCP connection' })
    await connection.locator('summary').tap()
    await connection.getByText('Test connection').tap()
    await expect(connection.getByRole('status')).toContainText('6 tools')
    await p.reload()
    await expect(p.locator('.tiptap')).toBeVisible()
    await expect(other.locator('.warning')).toContainText('Access token changed', { timeout: 5000 })
    await other.bringToFront()
    await other.reload()
    await expect(other.getByLabel('Access key')).toBeVisible()
    await p.bringToFront()
    await p.getByTitle('Open sidebar').tap()
    await p.getByText('New page', { exact: true }).tap()
    await p.getByLabel('Page title').fill('After rotation')
    await p.waitForFunction(() => document.querySelector('.saved').textContent === 'Saved to server')
    await context.close()
    await stop()
    await start()
    expect((await read(old)).status).toBe(401)
    expect((await (await read(next)).json()).workspace.pages.some((p) => p.title === 'After rotation')).toBe(
      true,
    )
  } finally {
    await context.close()
    await stop()
    rmSync(dir, { recursive: true, force: true })
  }
})
