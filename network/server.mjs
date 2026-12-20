import { createServer } from 'node:http'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isIPv4 } from 'node:net'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { speechEnabled, transcribe } from './transcribe.mjs'
import { createMcp } from './mcp.mjs'
import { Conflict, directory, read, write, version } from './store.mjs'

const keyPath = join(directory, 'access-key.txt')
if (!existsSync(keyPath))
  writeFileSync(keyPath, randomBytes(24).toString('base64url') + '\n', { flag: 'wx', mode: 0o600 })
function loadToken() {
  const token = readFileSync(keyPath, 'utf8').trim()
  if (token.length < 24) throw Error('Invalid access key')
  return Buffer.from('Bearer ' + token)
}
let expected = loadToken()
function replaceToken(token) {
  const next = Buffer.from('Bearer ' + token)
  const temp = keyPath + '.' + randomBytes(12).toString('hex')
  try {
    writeFileSync(temp, token + '\n', { flag: 'wx', mode: 0o600, flush: true })
    renameSync(temp, keyPath)
    expected = next
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}
const port = Number(process.env.PORT || 3000)
const bind = process.env.FOLIO_HOST || '0.0.0.0'
const lanHost = process.env.FOLIO_HOSTNAME?.toLowerCase()
const secure = process.env.FOLIO_HTTPS_ORIGIN ? new URL(process.env.FOLIO_HTTPS_ORIGIN) : null
if (secure && secure.protocol !== 'https:') throw Error('Expected HTTPS for the install origin')
const html = readFileSync(new URL('../Folio.html', import.meta.url), 'utf8')
  .replace(
    '<head>',
    `<head>
    <meta name="folio-storage" content="network">
    <meta name="folio-speech" content="${speechEnabled ? 'enabled' : 'disabled'}">
    <meta name="folio-install-origin" content="${secure?.origin || ''}">
    <meta name="apple-mobile-web-app-capable" content="yes">
    <meta name="mobile-web-app-capable" content="yes">
    <meta name="apple-mobile-web-app-title" content="Folio">
    <link rel="manifest" href="/manifest.webmanifest">
    <link rel="apple-touch-icon" href="/icon-180.png">`,
  )
  .replace('name="theme-color" content="#f8f8f6"', 'name="theme-color" content="#215e4b"')

const publicFiles = new Map([['/', { type: 'text/html; charset=utf-8', data: Buffer.from(html) }]])
const revision = createHash('sha256').update(html)
for (const name of ['manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']) {
  const data = readFileSync(new URL('./pwa/' + name, import.meta.url))
  revision.update(data)
  publicFiles.set('/' + name, {
    data,
    type: name.endsWith('.png') ? 'image/png' : 'application/manifest+json',
  })
}
const worker = readFileSync(new URL('./pwa/sw.js', import.meta.url), 'utf8')
publicFiles.set('/sw.js', {
  data: Buffer.from(worker.replace('__REVISION__', revision.update(worker).digest('hex').slice(0, 16))),
  type: 'text/javascript; charset=utf-8',
})
function privateAddress(ip) {
  return ip === 'localhost' || (isIPv4(ip) && /^(127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))
}
function allowedOrigin(req) {
  const host = (req.headers.host || '').toLowerCase()
  const [name] = host.split(':')
  const https = secure && host === secure.host
  const localName = lanHost && (name === lanHost || name === lanHost + '.local')
  if (!https && (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(host) || !(privateAddress(name) || localName))) return false
  return !req.headers.origin || req.headers.origin === (https ? secure.origin : 'http://' + host)
}
async function requestBody(req, limit = 11000000) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    if ((size += chunk.length) > limit) throw Error('Too large')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', 'microphone=(self)')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src 'self' data:; manifest-src 'self'; worker-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  const send = (code, data) =>
    res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
  if (!privateAddress(req.socket.remoteAddress) || !allowedOrigin(req))
    return send(403, { error: 'Origin denied' })
  const asset = publicFiles.get(req.url.split('?')[0])
  if (asset && (req.method === 'GET' || req.method === 'HEAD')) {
    return res
      .writeHead(200, {
        'Content-Type': asset.type,
        'Content-Length': asset.data.length,
        'Cache-Control': 'no-cache',
      })
      .end(req.method === 'HEAD' ? undefined : asset.data)
  }
  const auth = Buffer.from(req.headers.authorization || '')
  const authorized = expected
  function denied() {
    res.setHeader('WWW-Authenticate', 'Bearer')
    return send(401, { error: 'Access key required' })
  }
  if (authorized.length !== auth.length || !timingSafeEqual(auth, authorized)) return denied()
  try {
    if (req.url === '/api/access-token') {
      if (req.method !== 'PUT') return send(405, { error: 'Use PUT' })
      if (req.headers['content-type']?.split(';')[0] !== 'application/json')
        return send(415, { error: 'Expected JSON' })
      const { token } = await requestBody(req, 2048)
      // Another authenticated request can rotate the key while this body is arriving.
      if (authorized !== expected) return denied()
      if (typeof token !== 'string' || token.length > 256 || !/^[a-zA-Z0-9._~+\/-]{24,}={0,2}$/.test(token))
        return send(400, { error: 'Invalid token format' })
      if (auth.equals(Buffer.from('Bearer ' + token))) return send(400, { error: 'Choose a different token' })
      try {
        replaceToken(token)
      } catch {
        return send(500, { error: 'Could not save the access token' })
      }
      return send(200, { updated: true })
    }
    if (req.url === '/api/transcribe') return await transcribe(req, res, send)
    if (req.url === '/api/workspace') {
      if (req.method === 'GET') {
        if (req.headers['if-none-match'] === `"${version()}"`) return res.writeHead(304).end()
        return send(200, read())
      }
      if (req.method === 'PUT') {
        const body = await requestBody(req)
        if (authorized !== expected) return denied()
        return send(200, { version: write(body) })
      }
      return send(405, { error: 'Use GET or PUT' })
    }
    if (req.url !== '/mcp') return send(404, { error: 'Unknown path' })
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      return send(405, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Use POST' } })
    }
    const body = await requestBody(req)
    if (authorized !== expected) return denied()
    const mcp = createMcp()
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    res.once('close', () => void mcp.close())
    await mcp.connect(transport)
    await transport.handleRequest(req, res, body)
  } catch (err) {
    if (!res.headersSent)
      send(err instanceof Conflict ? 409 : 400, {
        error: err instanceof Conflict ? err.message : 'Request could not be saved or processed',
      })
  }
})
server.listen(port, bind, () =>
  console.log(
    'Folio HTTP and /mcp listening on',
    server.address().address,
    server.address().port,
    '— key file',
    keyPath,
  ),
)
