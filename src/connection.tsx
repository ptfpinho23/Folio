import { useState } from 'react'
import { Cable, Copy } from 'lucide-react'
import { network, sessionAccess } from './shared'

const origin = network ? location.origin : import.meta.env.VITE_FOLIO_LAN_URL || 'http://127.0.0.1:3000'
const endpoint = new URL('/mcp', origin).href

export async function copyText(value: string) {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(value)
      return
    } catch {}
  }
  // HTTP LAN pages often lack the async clipboard API.
  const input = document.createElement('textarea')
  input.readOnly = true
  input.value = value
  input.style.cssText = 'position:fixed;inset:0;opacity:0;pointer-events:none'
  const previous = document.activeElement
  document.body.appendChild(input)
  try {
    input.focus({ preventScroll: true })
    input.select()
    input.setSelectionRange(0, value.length)
    if (!document.execCommand('copy')) throw Error()
  } finally {
    input.remove()
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
  }
}

export function Connection() {
  const [notice, setNotice] = useState('')
  const [checking, check] = useState(false)
  async function copy(value: string, label: string) {
    try {
      await copyText(value)
      setNotice(label + ' copied')
    } catch {
      setNotice('Clipboard blocked. Select the URL or use your Folio sign-in key.')
    }
  }
  async function testConnection() {
    check(true)
    setNotice('Checking connection…')
    try {
      async function rpc(method: string, id: number, params: object) {
        const res = await fetch(endpoint, {
          method: 'POST',
          signal: AbortSignal.timeout(6000),
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: 'Bearer ' + sessionAccess(),
          },
          body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        })
        if (!res.ok) throw Error()
        return (await res.json()).result
      }
      const server = await rpc('initialize', 1, {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'folio-settings', version: '1.0' },
      })
      if (server?.serverInfo?.name !== 'folio') throw Error()
      const { tools } = await rpc('tools/list', 2, {})
      setNotice('Connected · ' + tools.length + ' tools available')
    } catch {
      setNotice('Connection failed. Check your network and sign in again.')
    } finally {
      check(false)
    }
  }
  return (
    <section className="connection" aria-label="MCP connection">
      <h3>
        <Cable size={17} />
        MCP connection
      </h3>
      <div className="mcp-url">
        <code>{endpoint}</code>
        <button title="Copy MCP URL" aria-label="Copy MCP URL" onClick={() => copy(endpoint, 'MCP URL')}>
          <Copy size={16} />
        </button>
      </div>
      <p>
        Choose <strong>Streamable HTTP</strong> and use your Folio access key as the bearer token.
      </p>
      {network ? (
        <details>
          <summary>Authentication and connection test</summary>
          <p>
            For a custom header, set <code>Authorization</code> to <code>Bearer &lt;key&gt;</code>. The key
            grants read and write access. Only use it on your trusted LAN.
          </p>
          <div className="mcp-actions">
            <button onClick={() => copy(sessionAccess(), 'Token')}>Copy token</button>
            <button onClick={() => copy('Bearer ' + sessionAccess(), 'Header value')}>
              Copy header value
            </button>
            <button disabled={checking} onClick={testConnection}>
              Test connection
            </button>
          </div>
        </details>
      ) : (
        <p>
          Standalone notes stay in this browser. <a href={origin + '/#mcp'}>Open the shared workspace</a> to
          connect MCP.
        </p>
      )}
      {notice && <div role="status">{notice}</div>}
    </section>
  )
}
