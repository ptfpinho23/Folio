import { useState } from 'react'
import { Eye, EyeOff, KeyRound, RefreshCw, Copy } from 'lucide-react'
import { changeAccessToken, sessionAccess } from './shared'
import { copyText } from './connection'

export function AccessToken({ ready }: { ready: boolean }) {
  const [editing, edit] = useState(false)
  const [token, setToken] = useState('')
  const [confirm, setConfirm] = useState('')
  const [visible, show] = useState(false)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const [notice, notify] = useState('')
  function reset() {
    edit(false)
    setToken('')
    setConfirm('')
    show(false)
    warn('')
    notify('')
  }
  function generate() {
    const value = Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
    setToken(value)
    setConfirm(value)
    warn('')
    notify('Generated a new token. Copy it somewhere safe before saving.')
  }
  async function copy() {
    try {
      await copyText(token)
      notify('New token copied.')
    } catch {
      show(true)
      notify('Select the new token and copy it manually.')
    }
  }
  async function save() {
    if (!ready || busy) return
    warn('')
    notify('')
    if (token.length > 256 || !/^[a-zA-Z0-9._~+\/-]{24,}={0,2}$/.test(token))
      return warn('Use 24–256 letters, digits or . _ ~ + / - without spaces. Only use = at the end.')
    if (token !== confirm) return warn('The tokens don’t match.')
    if (token === sessionAccess()) return warn('Choose a different token.')
    wait(true)
    try {
      await changeAccessToken(token)
      reset()
      notify(
        'Token updated. This tab stays signed in. Use the new token on other devices and in HTTP MCP clients.',
      )
    } catch (err) {
      warn(
        err instanceof Error && err.name === 'Error'
          ? err.message
          : 'Could not confirm the change. Keep the new token and check your connection.',
      )
    } finally {
      wait(false)
    }
  }
  return (
    <section className="token-settings" aria-label="Access token">
      <div className="token-heading">
        <h3>
          <KeyRound size={16} />
          Access token
        </h3>
        {!editing && (
          <button
            className="plain"
            aria-label="Change access token"
            onClick={() => {
              notify('')
              edit(true)
            }}
          >
            Change
          </button>
        )}
      </div>
      {editing && (
        <form
          onSubmit={(ev) => {
            ev.preventDefault()
            void save()
          }}
          onChange={() => {
            warn('')
            notify('')
          }}
        >
          <p>
            Saving replaces the shared sign-in key and HTTP MCP token immediately. Other tabs and devices will
            need the new token.
          </p>
          {!window.isSecureContext && (
            <p className="token-warning">
              This connection uses HTTP. Use the HTTPS app or a trusted network.
            </p>
          )}
          <label htmlFor="new-token">New access token</label>
          <div className="token-field">
            <input
              id="new-token"
              type={visible ? 'text' : 'password'}
              placeholder="24–256 characters"
              autoComplete="new-password"
              spellCheck={false}
              autoCapitalize="none"
              disabled={busy}
              value={token}
              onChange={(ev) => setToken(ev.target.value)}
            />
            <button
              type="button"
              className="icon"
              aria-label={visible ? 'Hide tokens' : 'Show tokens'}
              onClick={() => show(!visible)}
            >
              {visible ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          <label htmlFor="confirm-token">Confirm access token</label>
          <div className="token-field">
            <input
              id="confirm-token"
              type={visible ? 'text' : 'password'}
              autoComplete="new-password"
              autoCapitalize="none"
              spellCheck={false}
              disabled={busy}
              value={confirm}
              onChange={(ev) => setConfirm(ev.target.value)}
            />
          </div>
          <div className="mcp-actions">
            <button type="button" onClick={generate} disabled={busy}>
              <RefreshCw size={14} />
              Generate
            </button>
            <button type="button" disabled={!token} onClick={copy}>
              <Copy size={14} />
              Copy new token
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {!ready && <p>Wait for your notes to finish syncing before changing the token.</p>}
          <div className="controls">
            <button type="button" disabled={busy} onClick={reset}>
              Cancel
            </button>
            <button className="primary" disabled={!ready || busy}>
              {busy ? 'Saving…' : 'Save token'}
            </button>
          </div>
        </form>
      )}
      {!editing && notice && <p role="status">{notice}</p>}
    </section>
  )
}
