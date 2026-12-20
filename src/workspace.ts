export type Page = {
  id: string
  parent: string | null
  title: string
  icon: string
  html: string
  favorite: boolean
  cover: boolean
  deleted: boolean
}
export type Workspace = {
  pages: Page[]
  active: string
  expanded: string[]
  font: 'sans' | 'serif' | 'mono'
  wide: boolean
}
export const key = 'folio.workspace.v1'
export const label = (p: Page) => p.title.trim() || 'Untitled'
export const makePage = (parent: string | null): Page => ({
  // randomUUID is unavailable on plain HTTP LAN addresses.
  id:
    crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''),
  parent,
  title: '',
  icon: 'page',
  html: '',
  favorite: false,
  cover: false,
  deleted: false,
})

function example(
  id: string,
  title: string,
  icon: string,
  html: string,
  parent: string | null = null,
  favorite = false,
): Page {
  return { ...makePage(parent), id, title, icon, html, favorite, cover: id === 'kyoto' }
}

const trip = `<p><span data-date="2027-04-06" data-end="2027-04-12"></span></p>
<p>A slow week in Kyoto. Quiet temples, good coffee, and <mark data-color="#fbe1de" style="background-color:#fbe1de">cherry blossoms</mark> along the Philosopher’s Path.</p>
<hr>
<h2>Before the trip</h2>
<ul data-type="taskList">
<li data-type="taskItem" data-checked="true"><p>Book flights to Osaka</p></li>
<li data-type="taskItem" data-checked="true"><p>Reserve a ryokan in Higashiyama</p></li>
<li data-type="taskItem" data-checked="false"><p>Get a prepaid IC card for the trains</p></li>
<li data-type="taskItem" data-checked="false"><p>Download offline maps</p></li>
</ul>
<h2>Places to visit</h2>
<ul>
<li><p><strong>Fushimi Inari</strong> — Walk through the torii gates at sunrise.</p></li>
<li><p><strong>Arashiyama</strong> — Bamboo grove and a stroll along the river.</p></li>
<li><p><strong>Nishiki Market</strong> — Try fresh mochi and pick up some tea.</p></li>
</ul><p></p>`

export function starter(): Workspace {
  return {
    active: 'kyoto',
    expanded: ['travel'],
    font: 'sans',
    wide: false,
    pages: [
      example(
        'travel',
        'Travel journal',
        'globe',
        '<p>Trip plans, places to stay, and notes from the road.</p>',
      ),
      example('kyoto', 'Kyoto, Japan', 'gate', trip, 'travel'),
      example(
        'lisbon',
        'Lisbon, Portugal',
        'tram',
        '<h2>A day in Alfama</h2><p>Start at the flea market and wander downhill to the river. Stop for a pastel de nata on the way.</p>',
        'travel',
      ),
      example(
        'alps',
        'The Dolomites',
        'mountains',
        '<h2>Hikes to try</h2><ul><li><p>Tre Cime di Lavaredo</p></li><li><p>Lago di Sorapis</p></li></ul>',
        'travel',
      ),
      example('personal', 'Personal', 'sprout', '<p>A home for weekly plans and small reminders.</p>'),
      example(
        'weekly',
        'Weekly planner',
        'calendar',
        '<h2>This week</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Plan meals for the week</p></li><li data-type="taskItem" data-checked="false"><p>Pick up library books</p></li></ul>',
        'personal',
        true,
      ),
      example(
        'quick',
        'Quick notes',
        'bolt',
        '<p>Try the new coffee place near the station.</p><p></p>',
        'personal',
        true,
      ),
      example(
        'reading',
        'Reading list',
        'book',
        '<h2>Up next</h2><ul><li><p>The Living Mountain — Nan Shepherd</p></li><li><p>Invisible Cities — Italo Calvino</p></li></ul>',
      ),
      example('work', 'Projects', 'folder', '<p>Plans and ideas in progress.</p>'),
      example(
        'portfolio',
        'Portfolio',
        'work',
        '<p>Choose three recent projects and write a short case study for each.</p>',
        'work',
      ),
      example(
        'ideas',
        'Ideas',
        'bulb',
        '<ul><li><p>Make a zine with photos from the trip.</p></li><li><p>Start a neighborhood book swap.</p></li></ul>',
      ),
    ],
  }
}

export function ancestors(pages: Page[], page: Page) {
  const path: Page[] = []
  let id = page.parent
  while (id) {
    const p = pages.find((item) => item.id === id)
    if (!p || path.includes(p)) throw Error('Invalid parent')
    path.unshift(p)
    id = p.parent
  }
  return path
}
export const visible = (pages: Page[]) =>
  pages.filter((p) => !p.deleted && !ancestors(pages, p).some((a) => a.deleted))
export function parseWorkspace(raw: string): Workspace {
  const w = JSON.parse(raw) as Workspace
  if (
    !Array.isArray(w?.pages) ||
    !Array.isArray(w.expanded) ||
    !['sans', 'serif', 'mono'].includes(w.font) ||
    typeof w.wide !== 'boolean' ||
    w.pages.some(
      (p) =>
        !p.id ||
        ![p.id, p.title, p.icon, p.html].every((x) => typeof x === 'string') ||
        !(p.parent === null || typeof p.parent === 'string') ||
        ![p.deleted, p.favorite, p.cover].every((v) => typeof v === 'boolean'),
    ) ||
    new Set(w.pages.map((p) => p.id)).size !== w.pages.length
  )
    throw Error('Invalid workspace')
  w.pages.forEach((p) => ancestors(w.pages, p))
  if (!visible(w.pages).some((p) => p.id === w.active)) throw Error('Missing active page')
  return w
}
export function download(name: string, data: string, type: string) {
  if (navigator.userAgent.includes('FolioAndroid/')) {
    window.prompt('folio-export', JSON.stringify({ name, data, type }))
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export function today() {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function dateLabel(start: string, end?: string) {
  const date = (iso: string) => new Date(iso + 'T12:00:00')
  const long = (iso: string) =>
    date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  if (!end || start === end) return long(start)
  if (start.slice(0, 7) === end.slice(0, 7))
    return (
      date(start).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) +
      ' – ' +
      date(end).getDate() +
      ', ' +
      date(end).getFullYear()
    )
  return long(start) + ' – ' + long(end)
}
