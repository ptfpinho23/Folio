import { useEffect, useState, type ReactNode } from 'react'
import { androidRequest, androidSession } from './android'
import { Logo } from './icons'
import { Install } from './install'
import { parseWorkspace, type Workspace } from './workspace'

export const network = !!document.querySelector('meta[name=folio-storage][content=network]')
const sessionKey = 'folio.session'
type Snapshot = { workspace: Workspace; version: number }
let access = ''
let remembered = false

function clearSession() {
  remembered = false
  androidRequest('lock')
  try {
    sessionStorage.removeItem(sessionKey)
  } catch {}
}
export const sessionAccess = () => access
let changingToken = false
export async function changeAccessToken(token: string) {
  if (changingToken) throw Error('A token change is already in progress.')
  changingToken = true
  try {
    const response = await fetch('/api/access-token', {
      method: 'PUT',
      headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    })
    if (response.status === 401) throw Error('Your access token has expired. Sign in again.')
    if (!response.ok) throw Error('Could not save the token. Check your server and try again.')
    if (!(await response.json()).updated) throw Error('Could not confirm the change.')
    access = token
    if (remembered) remembered = androidRequest('save', token) === 'ok'
    try {
      sessionStorage.setItem(sessionKey, access)
    } catch {}
  } finally {
    changingToken = false
  }
}
function request(options: RequestInit = {}) {
  return fetch('/api/workspace', {
    ...options,
    headers: { Authorization: 'Bearer ' + access, ...options.headers },
    signal: AbortSignal.timeout(10000),
  })
}

export function Unlock({ children }: { children: (initial: Snapshot) => ReactNode }) {
  const [snapshot, open] = useState<Snapshot>()
  const [key, setKey] = useState('')
  const [keep, setKeep] = useState(false)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const [offline, setOffline] = useState(!navigator.onLine)
  useEffect(() => {
    function changed() {
      setOffline(!navigator.onLine)
    }
    window.addEventListener('offline', changed)
    window.addEventListener('online', changed)
    return () => {
      window.removeEventListener('offline', changed)
      window.removeEventListener('online', changed)
    }
  }, [])
  async function connect(token: string, persist: boolean) {
    wait(true)
    access = token.trim()
    try {
      const response = await request()
      if (response.status === 401) {
        clearSession()
        warn('Check your access key and try again.')
        return
      }
      if (!response.ok) throw Error()
      const data = await response.json()
      const workspace = parseWorkspace(JSON.stringify(data.workspace))
      // Only a valid sign-in can replace the default server.
      const saved = androidRequest('save', persist ? access : '')
      remembered = persist && saved === 'ok'
      setKey('')
      try {
        sessionStorage.setItem(sessionKey, access)
        const view = JSON.parse(sessionStorage.getItem('folio.view') || '{}')
        Object.assign(
          workspace,
          parseWorkspace(JSON.stringify({ ...workspace, ...view, pages: workspace.pages })),
        )
      } catch {}
      open({ workspace, version: data.version })
    } catch {
      warn('Unable to reach Folio. Check your network and try again.')
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    const saved = androidRequest('restore')
    let stored = ''
    try {
      stored = sessionStorage.getItem(sessionKey) || ''
    } catch {}
    if (saved) setKeep(true)
    if (saved || stored) void connect(saved || stored, !!saved)
  }, [])
  if (snapshot) return children(snapshot)
  return (
    <div className="unlock">
      <form
        onSubmit={(ev) => {
          ev.preventDefault()
          void connect(key, keep)
        }}
      >
        <div className="brand">
          <Logo />
          Folio
        </div>
        <h2>Open your workspace</h2>
        {offline ? (
          <p role="status">You’re offline. Reconnect to your network to open shared notes.</p>
        ) : (
          <p>Enter the access key from your Folio server.</p>
        )}
        <input
          type="password"
          autoComplete="current-password"
          aria-label="Access key"
          placeholder="Access key"
          required
          value={key}
          onChange={(ev) => setKey(ev.target.value)}
        />
        {androidSession && (
          <label className="remember-session">
            <input
              type="checkbox"
              checked={keep}
              disabled={busy}
              onChange={(ev) => setKeep(ev.target.checked)}
            />
            Keep me signed in on this device
          </label>
        )}
        {error && (
          <p role="alert" className="danger">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy || offline}>
          {busy ? 'Connecting…' : 'Open Folio'}
        </button>
        <Install />
      </form>
    </div>
  )
}

export function lock() {
  clearSession()
  location.reload()
}

// One outstanding write at a time. Keep only the newest queued edit and
// ignore reads that raced with local input or a completed save.
export function sync(
  initial: Snapshot,
  receive: (ws: Workspace) => void,
  status: (s: string) => void,
  warn: (msg: string) => void,
) {
  let version = initial.version
  let pages = JSON.stringify(initial.workspace.pages)
  let pending: Workspace | undefined
  let writing = false,
    reading = false,
    blocked = false,
    disposed = false
  let timer = 0
  function expired() {
    clearSession()
    blocked = true
    warn('Access token changed. Back up any unsaved edits, then reload and sign in again.')
  }
  async function flush() {
    if (!pending || writing || blocked || changingToken) return
    writing = true
    const workspace = pending
    const currentToken = access
    try {
      const response = await request({
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version, workspace }),
      })
      if (response.status === 401) {
        if (currentToken === access && !changingToken) expired()
        return
      }
      if (response.status === 409) {
        blocked = true
        warn('Another device saved changes. Download your edits before reloading.')
        return
      }
      if (!response.ok) {
        blocked = true
        warn('Unable to save. Download your edits and check the server before reloading.')
        return
      }
      version = (await response.json()).version
      if (workspace === pending) {
        pending = undefined
        status('Saved to server')
      }
      warn('')
    } catch {
      warn('Server unavailable. Retrying. Back up your edits before closing.')
    } finally {
      writing = false
    }
  }
  async function poll() {
    if (blocked || disposed || reading || writing || changingToken) return
    if (pending) return flush()
    const before = version
    const currentToken = access
    reading = true
    try {
      const res = await request({ headers: { 'If-None-Match': '"' + version + '"' } })
      if (currentToken !== access || changingToken || disposed) return
      if (res.status === 401) return expired()
      if (!res.ok && res.status !== 304) throw Error()
      const snapshot = res.status === 304 ? null : await res.json()
      if (disposed || pending || version !== before) return
      status('Saved to server')
      if (snapshot) {
        const ws = parseWorkspace(JSON.stringify(snapshot.workspace))
        version = snapshot.version
        pages = JSON.stringify(ws.pages)
        receive(ws)
      }
    } catch {
      if (!pending) status('Disconnected')
    } finally {
      reading = false
    }
  }
  function beforeUnload(ev: BeforeUnloadEvent) {
    if (pending) {
      ev.preventDefault()
      ev.returnValue = true
    }
  }
  const interval = window.setInterval(poll, 1800)
  window.addEventListener('beforeunload', beforeUnload)
  window.addEventListener('blur', flush)
  return {
    save(ws: Workspace) {
      const next = JSON.stringify(ws.pages)
      if (next === pages) return
      pages = next
      pending = ws
      status('Saving…')
      clearTimeout(timer)
      timer = window.setTimeout(flush, 150)
    },
    close() {
      disposed = true
      clearInterval(interval)
      clearTimeout(timer)
      window.removeEventListener('beforeunload', beforeUnload)
      window.removeEventListener('blur', flush)
    },
  }
}
