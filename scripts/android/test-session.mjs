// Connect an emulator's debug APK to a throwaway HTTPS workspace. No live notes or keys.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { starter } from '../../src/workspace.ts'

const key = randomBytes(24).toString('hex')
const html = readFileSync('Folio.html', 'utf8').replace(
  '<head>',
  '<head><meta name="folio-storage" content="network">',
)
const workspace = starter()
workspace.pages.find((p) => p.id === workspace.active).title = 'Shared test note'
const server = createServer(
  { cert: readFileSync(process.env.TEST_CERT), key: readFileSync(process.env.TEST_KEY) },
  (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(html)
    if (req.url === '/api/workspace' && req.headers.authorization === 'Bearer ' + key)
      return res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ version: 1, workspace }))
    res.writeHead(401).end()
  },
)
const pkg = 'io.github.ptfpinho23.folio'
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim()
const origin = 'https://localhost:9443'
const local = 'https://appassets.androidplatform.net'
async function launch() {
  adb('shell', 'am', 'force-stop', pkg)
  adb('shell', 'am', 'start', '-W', '-n', pkg + '/.MainActivity')
  const pid = adb('shell', 'pidof', pkg)
  adb('forward', 'tcp:9222', 'localabstract:webview_devtools_remote_' + pid)
}
async function evaluate(url, expression) {
  const pages = await (await fetch('http://127.0.0.1:9222/json/list')).json()
  const page = pages.find((p) => p.url.startsWith(url + '/'))
  if (!page) return false
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('WebView timed out')), 4000)
      ws.onopen = () =>
        ws.send(
          JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }),
        )
      ws.onerror = () => {
        clearTimeout(timer)
        resolve(false)
      }
      ws.onmessage = (e) => {
        const reply = JSON.parse(e.data)
        if (reply.id !== 1) return
        clearTimeout(timer)
        if (reply.result?.exceptionDetails) reject(Error('WebView evaluation failed'))
        else resolve(reply.result?.result?.value)
      }
    })
  } finally {
    ws.close()
  }
}
async function waitFor(url, expression, label) {
  for (let n = 0; n < 40; n++) {
    await sleep(500)
    try {
      if (await evaluate(url, expression)) {
        console.log(label)
        return
      }
    } catch (e) {
      if (e.name !== 'TypeError') throw e
    }
  }
  throw Error('Timed out waiting for ' + label)
}
function fill(selector, value) {
  return `{const el=document.querySelector('${selector}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}))}`
}
try {
  server.listen(9443, '127.0.0.1')
  adb('reverse', 'tcp:9443', 'tcp:9443')
  await launch()
  const editor = "document.querySelector('.tiptap')!==null"
  const shared = "document.querySelector('[aria-label=\"Page title\"]')?.value==='Shared test note'"
  const login = "!!document.querySelector('.remember-session input')"
  await waitFor(local, editor, 'Offline notes opened')
  await evaluate(local, "document.querySelector('.saved').click()")
  await waitFor(local, "!!document.querySelector('.server-link input')", 'Shared settings')
  await evaluate(
    local,
    fill('.server-link input', origin) + ";document.querySelector('.server-link button').click()",
  )
  await waitFor(origin, login, 'Sign-in loaded')
  await evaluate(
    origin,
    fill('.unlock input[type=password]', key) +
      ";document.querySelector('.remember-session input').click();document.querySelector('.unlock .primary').click()",
  )
  await waitFor(origin, shared, 'Signed in to test workspace')
  await sleep(800)
  if (adb('shell', 'run-as', pkg, 'cat', 'shared_prefs/workspace.xml').includes(key))
    throw Error('Plaintext credential')
  await launch()
  await waitFor(origin, shared, 'Cold start restored the server and encrypted sign-in')
  await evaluate(origin, "document.querySelector('.saved').click()")
  await waitFor(
    origin,
    "!!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Lock workspace')",
    'Lock control',
  )
  await evaluate(
    origin,
    "Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Lock workspace').click()",
  )
  await waitFor(origin, login, 'Locked')
  await launch()
  await waitFor(origin, login, 'Server remembered after locking')
  adb('shell', 'input', 'keyevent', 'BACK')
  await waitFor(local, editor, 'Returned to offline notes')
  await evaluate(local, "document.querySelector('.saved').click()")
  await waitFor(local, "!!document.querySelector('.saved-server')", 'Startup setting')
  await evaluate(local, "document.querySelector('.saved-server + div button').click()")
  await sleep(900)
  await launch()
  await waitFor(local, editor, 'Local startup after forgetting')
  if (await evaluate(origin, login)) throw Error('Server still opening after forgetting')
} finally {
  server.close()
  adb('reverse', '--remove', 'tcp:9443')
}
