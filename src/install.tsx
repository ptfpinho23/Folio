import { useState, useSyncExternalStore } from 'react'
import { Download, ExternalLink } from 'lucide-react'

interface InstallEvent extends Event {
  prompt(): Promise<unknown>
}

const shared = !!document.querySelector('meta[name=folio-storage][content=network]')
const secureOrigin = document.querySelector<HTMLMetaElement>('meta[name=folio-install-origin]')?.content
const nativeApp = /FolioAndroid\/|FolioDesktop\//.test(navigator.userAgent)
const installed = matchMedia('(display-mode: standalone)')
let mode: 'installed' | 'ready' | 'manual' =
  installed.matches || (navigator as Navigator & { standalone?: boolean }).standalone ? 'installed' : 'manual'
let deferred: InstallEvent | null = null
const listeners = new Set<() => void>()
function subscribe(callback: () => void) {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}
function update(next: typeof mode, event: InstallEvent | null = null) {
  deferred = event
  mode = next
  listeners.forEach((callback) => callback())
}

if (shared && !nativeApp && window.isSecureContext) {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .catch((error) => console.error('Folio service worker', error))
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    if (mode !== 'installed') update('ready', event as InstallEvent)
  })
  window.addEventListener('appinstalled', () => update('installed'))
  installed.addEventListener('change', () => {
    if (installed.matches) update('installed')
  })
}

export function Install() {
  const state = useSyncExternalStore(subscribe, () => mode)
  const [help, setHelp] = useState(false)
  if (!shared || nativeApp || state === 'installed') return null
  if (!window.isSecureContext && !secureOrigin) return null
  const ios =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  async function install() {
    if (!deferred) {
      setHelp(!help)
      return
    }
    const prompt = deferred
    update('manual')
    try {
      await prompt.prompt()
    } catch {
      setHelp(true)
    }
  }
  return (
    <section className="install">
      {window.isSecureContext ? (
        <>
          <button type="button" onClick={install}>
            <Download size={17} />
            Install Folio
          </button>
          {help && (
            <p role="status">
              {ios
                ? 'In Safari, tap Share, then Add to Home Screen. Turn on Open as Web App if shown.'
                : 'Open your browser menu and choose Install app or Add to Home screen, then Install.'}
            </p>
          )}
        </>
      ) : (
        <>
          <a href={secureOrigin}>
            <ExternalLink size={16} />
            Open HTTPS to install Folio
          </a>
          <p>Connect to Tailscale first. Use your existing access key.</p>
        </>
      )}
    </section>
  )
}
