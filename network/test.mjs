import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { chromium } from 'playwright'

const local = fileURLToPath(new URL('../.folio/', import.meta.url))
const script = fileURLToPath(new URL('./stdio.mjs', import.meta.url))
async function call(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args })
  assert.ok(!result.isError, result.content[0].text)
  return JSON.parse(result.content[0].text)
}
test('Browser and both MCP transports share one workspace', { timeout: 30000 }, async (t) => {
  const live = process.env.FOLIO_CHECK_URL
  const folder = live ? local : mkdtempSync(join(tmpdir(), 'folio-test-'))
  let url = live
  if (!live) {
    const service = spawn(process.execPath, [fileURLToPath(new URL('./server.mjs', import.meta.url))], {
      env: { ...process.env, FOLIO_DATA: folder, PORT: '0', FOLIO_HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    t.after(() => {
      service.kill()
      rmSync(folder, { recursive: true, force: true })
    })
    const [line] = await once(service.stdout, 'data')
    url = 'http://127.0.0.1:' + String(line).match(/127\.0\.0\.1 (\d+)/)[1]
  }
  const secret = readFileSync(join(folder, 'access-key.txt'), 'utf8').trim()
  const headers = { authorization: 'Bearer ' + secret }
  const endpoint = new URL('/api/workspace', url)
  assert.equal((await fetch(endpoint)).status, 401)
  const speech = new URL('/api/transcribe', url)
  assert.equal((await fetch(speech, { method: 'POST' })).status, 401)
  if (!live && process.env.WHISPER_MODEL && process.env.WHISPER_CLI) {
    const pcm = { ...headers, 'content-type': 'application/octet-stream' }
    assert.equal((await fetch(speech, { method: 'POST', headers, body: 'invalid' })).status, 415)
    assert.equal(
      (await fetch(speech, { method: 'POST', headers: pcm, body: new Uint8Array(32000) })).status,
      422,
    )
    assert.equal(
      (await fetch(speech, { method: 'POST', headers: { ...pcm, 'X-Folio-Language': 'unknown' } })).status,
      400,
    )
  }
  assert.equal((await fetch(new URL('/mcp', url), { method: 'POST' })).status, 401)
  assert.equal(
    (await fetch(endpoint, { headers: { ...headers, origin: 'https://example.com' } })).status,
    403,
  )
  const http = new Client({ name: 'folio-test', version: '1' })
  const stdio = new Client({ name: 'folio-local-test', version: '1' })
  t.after(async () => {
    await Promise.all([http.close(), stdio.close()])
  })
  await http.connect(new StreamableHTTPClientTransport(new URL('/mcp', url), { requestInit: { headers } }))
  const localTransport = { command: process.execPath, args: [script], env: { FOLIO_DATA: folder } }
  const { command, args, env } =
    live && process.env.FOLIO_STDIO_HOST
      ? {
          command: 'ssh',
          args: [
            '-T',
            '-o',
            'BatchMode=yes',
            '-o',
            'StrictHostKeyChecking=yes',
            process.env.FOLIO_STDIO_HOST,
            'cd ~/folio && docker compose exec -T folio node network/stdio.mjs',
          ],
        }
      : localTransport
  await stdio.connect(new StdioClientTransport({ command, args, env: env || undefined }))
  for (const client of [http, stdio]) {
    const tools = await client.listTools()
    assert.equal(tools.tools.length, 6)
  }
  const pages = await call(http, 'list_pages')
  assert.deepEqual(pages, await call(stdio, 'list_pages'))
  const first = await call(http, 'read_page', { id: pages.pages[0].id })
  assert.ok(typeof first.markdown === 'string')
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH })
  t.after(() => browser.close())
  const p = await browser.newPage()
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  p.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text().slice(0, 200))
  })
  p.setDefaultTimeout(5000)
  await p.goto(url)
  await p.getByLabel('Access key').fill(secret)
  await p.getByText('Open Folio', { exact: true }).click()
  await p.locator('.tiptap').waitFor()
  await p.getByText('Saved to server', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  for (const button of [p.getByTitle('Writing help'), p.getByText('Settings', { exact: true })]) {
    await button.click()
    const connection = p.getByRole('region', { name: 'MCP connection' })
    assert.equal(await connection.locator('.mcp-url code').textContent(), new URL('/mcp', url).href)
    await connection.locator('summary').click()
    await connection.getByText('Test connection', { exact: true }).click()
    await connection.getByText('Connected · 6 tools available').waitFor()
    await p.getByTitle('Close', { exact: true }).click()
  }
  await p.goto(url + '/#mcp')
  await p.getByRole('dialog', { name: 'Settings' }).waitFor()
  await p.getByTitle('Close', { exact: true }).click()
  if (live) return // Live checks are read-only.
  await p.getByText('New page', { exact: true }).click()
  await p.getByLabel('Page title').fill('Browser test')
  await p.keyboard.press('Enter')
  await p.keyboard.type('Shared content')
  await p.getByText('Saved to server', { exact: true }).waitFor()
  const { pages: matches } = await call(http, 'search_pages', { query: 'shared content' })
  assert.equal(matches.length, 1)
  const draft = await call(stdio, 'read_page', { id: matches[0].id })
  const snap = await (await fetch(endpoint, { headers })).json()
  await call(stdio, 'append_page', { id: draft.id, version: draft.version, markdown: '## From MCP' })
  await p.locator('.tiptap h2').getByText('From MCP').waitFor()
  const stale = await http.callTool({
    name: 'update_page',
    arguments: { id: draft.id, version: draft.version, title: 'Unwanted' },
  })
  assert.equal(stale.isError, true)
  assert.equal((await fetch(endpoint, { method: 'PUT', headers, body: JSON.stringify(snap) })).status, 409)
  const child = await call(http, 'create_page', {
    parent: draft.id,
    title: 'Child from MCP',
    markdown: '**Hello** Browser test',
  })
  const ranked = await call(http, 'search_pages', { query: 'BROWSER-test' })
  assert.deepEqual(
    ranked.pages.map((page) => page.id),
    [draft.id, child.id],
  )
  await p.locator('.child').getByText('Child from MCP').click()
  await p.locator('.tiptap strong').getByText('Hello').waitFor()
  await call(stdio, 'update_page', { id: child.id, version: child.version, title: 'Renamed' })
  assert.equal((await call(http, 'read_page', { id: child.id })).title, 'Renamed')
  assert.deepEqual(errors, [])
})
