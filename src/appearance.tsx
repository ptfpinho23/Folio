import { useSyncExternalStore } from 'react'
import { MonitorSmartphone, Sun, Moon } from 'lucide-react'

const storageKey = 'folio.appearance'
const system = matchMedia('(prefers-color-scheme: dark)')
const choices = [
  ['system', 'Follow device', MonitorSmartphone],
  ['light', 'Light', Sun],
  ['dark', 'Dark', Moon],
] as const
type Preference = (typeof choices)[number][0]

function parse(value?: string | null): Preference {
  return value === 'light' || value === 'dark' ? value : 'system'
}
let choice = parse(document.documentElement.dataset.appearance)
const listeners = new Set<() => void>()
function subscribe(callback: () => void) {
  listeners.add(callback)
  return () => {
    listeners.delete(callback)
  }
}
function apply(next: Preference) {
  choice = next
  const dark = choice === 'system' ? system.matches : choice === 'dark'
  document.documentElement.dataset.appearance = choice
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  const color = document.querySelector<HTMLMetaElement>('meta[name=theme-color]')
  if (color) color.content = dark ? '#191c1b' : '#f8f8f6'
  listeners.forEach((callback) => callback())
}
apply(choice)
system.addEventListener('change', () => {
  if (choice === 'system') apply(choice)
})
window.addEventListener('storage', (event) => {
  if (event.key === storageKey || !event.key) apply(parse(event.newValue))
})

export function Appearance() {
  const current = useSyncExternalStore(subscribe, () => choice)
  return (
    <section className="appearance">
      <h3>Appearance</h3>
      <div role="group" aria-label="Appearance" className="fonts">
        {choices.map(([value, name, Icon]) => (
          <button
            key={value}
            aria-pressed={current === value}
            className={current === value ? 'active' : ''}
            onClick={() => {
              apply(value)
              try {
                localStorage.setItem(storageKey, value)
              } catch {}
            }}
          >
            <Icon size={16} />
            {name}
          </button>
        ))}
      </div>
    </section>
  )
}
