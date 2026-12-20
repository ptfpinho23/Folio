import { useState, useEffect } from 'react'
import { androidRequest, androidSession } from './android'
import { Cloud, ArrowUpRight } from 'lucide-react'

const serverKey = 'folio.server'
export function savedServer() {
  try {
    return localStorage.getItem(serverKey) || ''
  } catch {
    return ''
  }
}
export function ServerLink() {
  const [url, setUrl] = useState(savedServer)
  const [error, warn] = useState(false)
  const [saved, setSaved] = useState('')
  useEffect(() => {
    if (!androidSession) return
    function refresh() {
      if (document.hidden) return
      const current = androidRequest('server').replace(/\/$/, '')
      setSaved(current)
      if (current) setUrl(current)
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [])
  function forget() {
    if (androidRequest('forget') !== 'ok') return
    try {
      localStorage.removeItem(serverKey)
    } catch {}
    setUrl('')
    setSaved('')
    warn(false)
  }
  return (
    <section className="connection" aria-label="Shared workspace">
      <h3>
        <Cloud size={17} />
        Shared workspace
      </h3>
      <p>
        Connect to a Folio server for synced notes, dictation and MCP. Notes on this device stay separate.
      </p>
      <form
        className="server-link"
        onSubmit={(ev) => {
          ev.preventDefault()
          try {
            const address = new URL(url.trim())
            if (
              address.protocol !== 'https:' ||
              address.username ||
              address.password ||
              address.search ||
              address.pathname !== '/'
            )
              throw Error()
            try {
              if (!androidSession) localStorage.setItem(serverKey, address.origin)
            } catch {}
            location.assign(address.origin + '/#folio-connect')
          } catch {
            warn(true)
          }
        }}
      >
        <input
          type="url"
          aria-label="Folio server URL"
          autoComplete="url"
          placeholder="https://your-server"
          required
          value={url}
          onChange={(ev) => {
            setUrl(ev.target.value)
            warn(false)
          }}
        />
        <button className="primary" type="submit">
          Connect
          <ArrowUpRight size={15} />
        </button>
      </form>
      {androidSession &&
        (saved ? (
          <>
            <p className="saved-server">Opens on launch · {saved}</p>
            <div className="mcp-actions">
              <button onClick={forget}>Forget server</button>
            </div>
          </>
        ) : (
          <p>After you sign in, Folio will open that server on launch. Use Back to return to local notes.</p>
        ))}
      {error && <p role="alert">Use the HTTPS address of your Folio server without a path or credentials.</p>}
    </section>
  )
}
