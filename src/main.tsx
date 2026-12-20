import { useMemo, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { createRoot } from 'react-dom/client'
import type { Editor } from '@tiptap/react'
import {
  ChevronRight,
  ChevronDown,
  PanelLeft,
  Search,
  Plus,
  Star,
  Trash2,
  Settings,
  CloudCheck,
  Ellipsis,
  X,
  Check,
  ArrowUpRight,
  ImagePlus,
  FilePenLine,
  Download,
  Copy,
  FolderInput,
  CornerUpLeft,
  FilePlus2,
  SquarePen,
  ImageOff,
  TriangleAlert,
} from 'lucide-react'
import { Logo, PageIcon, choices } from './icons'
import { normalizeSearch, searchIndex, searchPages } from './search'
import { NoteEditor } from './editor'
import { Popover, type Anchor } from './popover'
import {
  key,
  starter,
  parseWorkspace,
  ancestors,
  visible,
  label,
  makePage,
  download,
  today,
  type Page,
  type Workspace,
} from './workspace'
import cover from './kyoto.png'
import './style.css'
import { Connection } from './connection'
import { ServerLink } from './server-link'
import { AccessToken } from './access-token'
import { Install } from './install'
import { Appearance } from './appearance'
import { Dictation } from './dictation'
import { network, sync, Unlock, lock } from './shared'

type Modal = 'search' | 'settings' | 'trash' | 'help' | 'move' | 'clear' | 'import'
type MenuKind = 'page' | 'icon'
let initial: Workspace = starter()
let saved: string | null = null
let storageError = ''
if (!network)
  try {
    saved = localStorage.getItem(key)
    initial = saved ? parseWorkspace(saved) : starter()
  } catch {
    initial = starter()
    storageError = 'Unable to read local data. Saving paused. Back up your work before closing.'
  }

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return text
  return text.split(/([\p{L}\p{M}\p{N}+#&]+)/u).map((part, i) => {
    const word = normalizeSearch(part)
    return terms.some((term) => word.includes(term)) ? <mark key={i}>{part}</mark> : part
  })
}

function App({ remote }: { remote?: { workspace: Workspace; version: number } }) {
  const [ws, update] = useState(remote?.workspace || initial)
  const [saveStatus, status] = useState(network ? 'Saved to server' : 'Saved locally')
  const shared = useRef<ReturnType<typeof sync> | null>(null)
  const latest = useRef(ws)
  latest.current = ws
  const [warning, warn] = useState(storageError)
  const [collapsed, collapse] = useState(false)
  const [mobile, drawer] = useState(false)
  const [dialog, openDialog] = useState<Modal | null>(null)
  useEffect(() => {
    function showConnection() {
      if (location.hash !== '#mcp') return
      openDialog('settings')
      if (network) history.replaceState(null, '', location.pathname)
    }
    showConnection()
    window.addEventListener('hashchange', showConnection)
    return () => window.removeEventListener('hashchange', showConnection)
  }, [])
  const [query, search] = useState('')
  const [resultIndex, choose] = useState(0)
  const [target, setTarget] = useState('')
  const [menu, pop] = useState<{ type: MenuKind; anchor: Anchor; page: Page } | null>(null)
  const [message, tell] = useState('')
  const [generation, resetEditor] = useState(0)
  const [pending, prepare] = useState<Workspace | null>(null)
  const bodyRef = useRef<Editor | null>(null)
  const titleRef = useRef<HTMLTextAreaElement>(null)
  const area = useRef<HTMLElement>(null)
  const focus = useRef(false)
  const file = useRef<HTMLInputElement>(null)
  const timer = useRef<number>(undefined)
  const pages = visible(ws.pages)
  const page = pages.find((p) => p.id === ws.active)!
  const path = ancestors(pages, page)
  const favorites = pages.filter((p) => p.favorite)
  const deleted = ws.pages.filter((p) => p.deleted)
  const moving = pages.find((p) => p.id === target)
  function toast(msg: string) {
    clearTimeout(timer.current)
    tell(msg)
    timer.current = window.setTimeout(() => tell(''), 2800)
  }
  useLayoutEffect(() => {
    if (!remote) return
    shared.current = sync(
      remote,
      (next) => {
        const current = latest.current
        const active = visible(next.pages).find((p) => p.id === current.active)
        if (active?.html !== current.pages.find((p) => p.id === current.active)?.html)
          resetEditor((g) => g + 1)
        update({ ...current, pages: next.pages, active: active?.id || next.active })
      },
      status,
      warn,
    )
    return () => shared.current?.close()
  }, [remote])
  useLayoutEffect(() => {
    if (shared.current) {
      shared.current.save(ws)
      try {
        sessionStorage.setItem(
          'folio.view',
          JSON.stringify({ active: ws.active, expanded: ws.expanded, wide: ws.wide, font: ws.font }),
        )
      } catch {}
      return
    }
    // Compare with the last saved snapshot before overwriting another tab's edits.
    if (storageError) return
    try {
      if (localStorage.getItem(key) !== saved) {
        warn('Notes changed in another tab. Saving paused. Export a backup before reloading.')
        return
      }
      const next = JSON.stringify(ws)
      localStorage.setItem(key, next)
      saved = next
      warn('')
    } catch {
      warn('Browser storage unavailable or full. Download a backup before closing.')
    }
  }, [ws])
  useEffect(() => {
    if (network) return
    function storage(ev: StorageEvent) {
      if (ev.key === key || !ev.key)
        warn('Notes changed in another tab. Saving paused. Back up this tab before reloading.')
    }
    window.addEventListener('storage', storage)
    return () => window.removeEventListener('storage', storage)
  }, [])
  useLayoutEffect(() => {
    document.title = label(page) + ' – Folio'
    const el = titleRef.current!
    function size() {
      el.style.height = 'auto'
      el.style.height = el.scrollHeight + 'px'
    }
    size()
    window.addEventListener('resize', size)
    return () => window.removeEventListener('resize', size)
  }, [page.title, ws.wide, collapsed, ws.font])
  useLayoutEffect(() => {
    area.current!.scrollTop = 0
    if (focus.current) {
      titleRef.current?.select()
      focus.current = false
    }
  }, [page.id, generation])
  function modal(which: Modal | null) {
    pop(null)
    search('')
    choose(0)
    openDialog(which)
  }
  function change(id: string, patch: Partial<Page>) {
    update((w) => ({ ...w, pages: w.pages.map((p) => (p.id === id ? { ...p, ...patch } : p)) }))
  }
  function go(p: Page, edit = false, add = false) {
    modal(null)
    drawer(false)
    focus.current = edit
    if (page.id === p.id && edit) {
      titleRef.current?.select()
      focus.current = false
    }
    update((w) => ({
      ...w,
      active: p.id,
      pages: add ? [...w.pages, p] : w.pages,
      expanded: Array.from(new Set([...w.expanded, ...ancestors(w.pages, p).map((a) => a.id)])),
    }))
  }
  function create(parent: string | null = null) {
    go(makePage(parent), true, true)
  }
  function trash(p: Page) {
    pop(null)
    const all = ws.pages.map((a) => (a.id === p.id ? { ...a, deleted: true } : a))
    const live = visible(all)
    let next = live.find((a) => a.id === page.id) || live.find((a) => a.id === p.parent) || live[0]
    if (!next) {
      next = makePage(null)
      all.push(next)
    }
    update({ ...ws, pages: all, active: next.id })
    toast('Moved to Trash')
  }
  function restore(p: Page) {
    const ids = [p, ...ancestors(ws.pages, p)].map((a) => a.id)
    update({ ...ws, pages: ws.pages.map((a) => (ids.includes(a.id) ? { ...a, deleted: false } : a)) })
    go(p)
    toast('Page restored')
  }
  function backup() {
    download('Folio-' + today() + '.json', JSON.stringify(ws, null, 2), 'application/json')
  }
  function showMenu(ev: MouseEvent, p: Page, type: MenuKind = 'page') {
    pop({ page: p, type, anchor: ev.currentTarget.getBoundingClientRect() })
  }
  function row(p: Page, depth = 0, favorite = false): React.ReactNode {
    const children = pages.filter((a) => a.parent === p.id)
    const expanded = ws.expanded.includes(p.id)
    return (
      <div key={p.id} className="branch">
        <div
          className={'row ' + (p.id === page.id ? 'selected' : '')}
          style={{ paddingLeft: favorite ? 12 : 7 + depth * 18 }}
          onContextMenu={(e) => {
            e.preventDefault()
            showMenu(e, p)
          }}
        >
          {!favorite &&
            (children.length ? (
              <button
                className="expand"
                aria-label={(expanded ? 'Collapse ' : 'Expand ') + label(p)}
                aria-expanded={expanded}
                onClick={() =>
                  update({
                    ...ws,
                    expanded: expanded ? ws.expanded.filter((id) => id !== p.id) : [...ws.expanded, p.id],
                  })
                }
              >
                {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
            ) : (
              <span className="expand" />
            ))}
          <button className="name" title={label(p)} onClick={() => go(p)}>
            <PageIcon name={p.icon} size={19} />
            <span>{label(p)}</span>
          </button>
          <div className="actions">
            <button title={'Options for ' + label(p)} onClick={(ev) => showMenu(ev, p)}>
              <Ellipsis size={15} />
            </button>
            <button title={'Add child page to ' + label(p)} onClick={() => create(p.id)}>
              <Plus size={16} />
            </button>
          </div>
        </div>
        {!favorite && expanded && children.map((c) => row(c, depth + 1))}
      </div>
    )
  }
  const searching = dialog === 'search' || dialog === 'move'
  const index = useMemo(() => (searching ? searchIndex(visible(ws.pages)) : []), [searching, ws.pages])
  const found = useMemo(() => {
    const results = searchPages(index, query)
    return dialog === 'move'
      ? results.filter(
          ({ page: p }) => p.id !== target && !ancestors(ws.pages, p).some((a) => a.id === target),
        )
      : results
  }, [index, query, dialog, target, ws.pages])
  const terms = normalizeSearch(query).split(' ').filter(Boolean)
  function pick(p: Page | null) {
    if (dialog === 'move' && moving) {
      change(target, { parent: p?.id || null })
      if (p)
        update((w) => ({
          ...w,
          expanded: Array.from(new Set([...w.expanded, ...ancestors(pages, p).map((a) => a.id), p.id])),
        }))
      toast('Page moved')
      modal(null)
    } else if (p) go(p)
  }
  useEffect(() => {
    function shortcut(ev: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return
      if (ev.key === 'Escape') {
        modal(null)
        drawer(false)
      }
      if (ev.ctrlKey || ev.metaKey) {
        if (ev.key.toLowerCase() === 'k') {
          ev.preventDefault()
          modal('search')
        }
        if (ev.key.toLowerCase() === 'n' && ev.altKey) {
          ev.preventDefault()
          create()
        }
        if (ev.key === '\\') {
          ev.preventDefault()
          collapse(!collapsed)
        }
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  useEffect(() => {
    document.querySelector('.results .chosen')?.scrollIntoView({ block: 'nearest' })
  }, [resultIndex, query])
  const m = menu?.page
  const titles = {
    settings: 'Settings',
    trash: 'Trash',
    search: 'Search',
    help: 'Folio help',
    move: 'Move page to…',
    clear: 'Empty trash?',
    import: 'Restore backup?',
  }
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  return (
    <div className={'workspace ' + (collapsed ? 'collapsed ' : '') + (mobile ? 'mobile-open' : '')}>
      {mobile && <div className="scrim" onClick={() => drawer(false)} />}
      <aside>
        <div className="brand">
          <Logo />
          Folio
          <button
            className="icon"
            title="Collapse sidebar"
            onClick={() => {
              drawer(false)
              if (innerWidth > 760) collapse(true)
            }}
          >
            <PanelLeft size={18} />
          </button>
        </div>
        <nav>
          <button onClick={() => modal('search')}>
            <Search />
            Search<kbd>{mac ? '⌘ K' : 'Ctrl K'}</kbd>
          </button>
          <button onClick={() => create()}>
            <SquarePen />
            New page
          </button>
        </nav>
        <div className="tree">
          {!!favorites.length && (
            <section>
              <div className="section-title">Favorites</div>
              {favorites.map((p) => row(p, 0, true))}
            </section>
          )}
          <section>
            <div className="section-title">
              Pages
              <button title="Add page" onClick={() => create()}>
                <Plus size={16} />
              </button>
            </div>
            {pages.filter((p) => !p.parent).map((p) => row(p))}
          </section>
        </div>
        <nav className="bottom">
          <button onClick={() => modal('trash')}>
            <Trash2 />
            Trash
          </button>
          <button onClick={() => modal('settings')}>
            <Settings />
            Settings
          </button>
        </nav>
      </aside>
      <div className="desk">
        <header>
          <button
            title="Open sidebar"
            className="icon open-side"
            onClick={() => (innerWidth <= 760 ? drawer(true) : collapse(false))}
          >
            <PanelLeft size={18} />
          </button>
          <div className="crumbs">
            {path.map((p) => (
              <div key={p.id}>
                <button onClick={() => go(p)}>
                  <PageIcon name={p.icon} size={17} />
                  <span>{label(p)}</span>
                </button>
                <span className="sep">/</span>
              </div>
            ))}
            <button onClick={() => titleRef.current?.select()}>
              <PageIcon name={page.icon} size={17} />
              <span>{label(page)}</span>
            </button>
          </div>
          <div className="right">
            <button title="Storage and backup" className="saved" onClick={() => modal('settings')}>
              {warning ? <TriangleAlert size={16} /> : <CloudCheck size={17} />}
              <span>{warning ? 'Unsaved' : saveStatus}</span>
            </button>
            <i />
            <Dictation key={page.id} body={bodyRef} />
            <button
              className="icon"
              title={page.favorite ? 'Remove from favorites' : 'Add to favorites'}
              onClick={() => change(page.id, { favorite: !page.favorite })}
            >
              <Star
                size={19}
                fill={page.favorite ? '#f7c95b' : 'none'}
                color={page.favorite ? '#dca330' : 'currentColor'}
              />
            </button>
            <button className="icon" title="Page options" onClick={(ev) => showMenu(ev, page)}>
              <Ellipsis size={22} />
            </button>
          </div>
        </header>
        {warning && (
          <div className="warning">
            {warning}
            <button onClick={backup}>Download backup</button>
          </div>
        )}
        <main ref={area}>
          <article className={ws.font + (ws.wide ? ' wide' : '')}>
            <div className={'hero ' + (page.cover ? 'covered' : '')}>
              {page.cover && (
                <div className="art">
                  <img src={cover} alt="Cherry blossoms and a pagoda above Kyoto" />
                </div>
              )}
              <button
                title="Change page icon"
                className="page-icon"
                onClick={(ev) => showMenu(ev, page, 'icon')}
              >
                <PageIcon name={page.icon} size={47} />
              </button>
              <button className="cover-action" onClick={() => change(page.id, { cover: !page.cover })}>
                {page.cover ? (
                  <>
                    <ImageOff />
                    Remove cover
                  </>
                ) : (
                  <>
                    <ImagePlus />
                    Add cover
                  </>
                )}
              </button>
            </div>
            <textarea
              className="title"
              ref={titleRef}
              rows={1}
              placeholder="Untitled"
              aria-label="Page title"
              value={page.title}
              onChange={(ev) => change(page.id, { title: ev.target.value.replace(/[\n\r]/g, ' ') })}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' || (ev.key === 'Tab' && !ev.shiftKey)) {
                  ev.preventDefault()
                  bodyRef.current?.commands.setTextSelection(1)
                  bodyRef.current?.view.focus()
                }
              }}
            />
            <NoteEditor
              key={page.id + '-' + generation}
              html={page.html}
              save={(html) => change(page.id, { html })}
              ready={(e) => (bodyRef.current = e)}
              child={() => create(page.id)}
            />
            {pages
              .filter((p) => p.parent === page.id)
              .map((p) => (
                <button className="child" key={p.id} onClick={() => go(p)}>
                  <PageIcon name={p.icon} />
                  <span>{label(p)}</span>
                  <ArrowUpRight size={15} />
                </button>
              ))}
            <div className="tail" onClick={() => bodyRef.current?.commands.focus('end')} />
          </article>
        </main>
        <button className="help" title="Writing help" onClick={() => modal('help')}>
          ?
        </button>
      </div>
      {menu && m && (
        <Popover
          anchor={menu.anchor}
          close={() => pop(null)}
          align={menu.type === 'icon' ? 'start' : 'end'}
          className={menu.type === 'icon' ? 'icons' : 'menu'}
        >
          {menu.type === 'icon' ? (
            <>
              <div className="caption">Page icon</div>
              <div>
                {choices.map((name) => (
                  <button
                    key={name}
                    title={name}
                    onClick={() => {
                      change(m.id, { icon: name })
                      pop(null)
                    }}
                  >
                    <PageIcon name={name} size={23} />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <button onClick={() => go(m, true)}>
                <FilePenLine />
                Rename
              </button>
              <button onClick={() => create(m.id)}>
                <FilePlus2 />
                Add child page
              </button>
              <button
                onClick={() => {
                  change(m.id, { favorite: !m.favorite })
                  pop(null)
                }}
              >
                <Star />
                {m.favorite ? 'Remove from favorites' : 'Add to favorites'}
              </button>
              <button
                onClick={() => {
                  setTarget(m.id)
                  modal('move')
                }}
              >
                <FolderInput />
                Move to…
              </button>
              <button
                onClick={() =>
                  go(
                    { ...m, title: label(m) + ' (copy)', id: makePage(null).id, favorite: false },
                    false,
                    true,
                  )
                }
                title="Copy this page without its children"
              >
                <Copy />
                Duplicate page
              </button>
              {m.id === page.id && (
                <>
                  <hr />
                  <button
                    onClick={() => {
                      change(m.id, { cover: !m.cover })
                      pop(null)
                    }}
                  >
                    {m.cover ? <ImageOff /> : <ImagePlus />}
                    {m.cover ? 'Remove cover' : 'Add cover'}
                  </button>
                  <button
                    onClick={() => {
                      download(
                        label(m) + '.md',
                        '# ' + label(m) + '\n\n' + bodyRef.current!.getMarkdown(),
                        'text/markdown',
                      )
                      pop(null)
                    }}
                  >
                    <Download />
                    Export Markdown
                  </button>
                </>
              )}
              <hr />
              <button className="danger" onClick={() => trash(m)}>
                <Trash2 />
                Move to Trash
              </button>
            </>
          )}
        </Popover>
      )}
      {dialog && (
        <div
          className="backdrop"
          onMouseDown={(ev) => {
            if (ev.target === ev.currentTarget) modal(null)
          }}
        >
          <div className="modal" role="dialog" aria-modal aria-label={titles[dialog]}>
            <div className="modal-title">
              {titles[dialog]}
              <button className="icon" title="Close" onClick={() => modal(null)}>
                <X size={19} />
              </button>
            </div>
            {(dialog === 'help' || dialog === 'settings') && (
              <>
                {dialog === 'settings' && <Appearance />}
                {network && dialog === 'settings' && (
                  <AccessToken ready={!warning && saveStatus === 'Saved to server'} />
                )}
                <Install />
                {network || import.meta.env.VITE_FOLIO_LAN_URL ? <Connection /> : <ServerLink />}
              </>
            )}
            {(dialog === 'search' || dialog === 'move') && (
              <>
                <div className="search">
                  <Search size={18} />
                  <input
                    autoFocus
                    placeholder={dialog === 'move' ? 'Find a parent page' : 'Search titles and notes'}
                    value={query}
                    onChange={(ev) => {
                      search(ev.target.value)
                      choose(0)
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' && !ev.nativeEvent.isComposing && found[resultIndex])
                        pick(found[resultIndex].page)
                      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
                        ev.preventDefault()
                        choose(
                          (resultIndex + (ev.key === 'ArrowDown' ? 1 : -1) + found.length) %
                            (found.length || 1),
                        )
                      }
                    }}
                  />
                </div>
                <div className="results">
                  {dialog === 'move' && (
                    <button onClick={() => pick(null)}>
                      <PanelLeft size={18} />
                      Top level
                    </button>
                  )}
                  {found.map(({ page: p, path, excerpt }, i) => (
                    <button
                      className={'search-hit' + (i === resultIndex ? ' chosen' : '')}
                      key={p.id}
                      onClick={() => pick(p)}
                    >
                      <PageIcon name={p.icon} />
                      <span className="hit-copy">
                        <strong>
                          <Highlight text={label(p)} terms={terms} />
                        </strong>
                        {path && <small>{path}</small>}
                        {excerpt && (
                          <small className="excerpt">
                            <Highlight text={excerpt} terms={terms} />
                          </small>
                        )}
                      </span>
                    </button>
                  ))}
                  {!found.length && <p>No matching pages</p>}
                </div>
              </>
            )}
            {dialog === 'trash' && (
              <>
                {!deleted.length ? (
                  <p>Trash is empty.</p>
                ) : (
                  <>
                    <div className="results">
                      {deleted.map((p) => (
                        <button key={p.id} onClick={() => restore(p)}>
                          <PageIcon name={p.icon} />
                          <span>{label(p)}</span>
                          <small>Restore</small>
                          <CornerUpLeft size={15} />
                        </button>
                      ))}
                    </div>
                    <button className="danger plain" onClick={() => modal('clear')}>
                      Empty trash
                    </button>
                  </>
                )}
              </>
            )}
            {dialog === 'clear' && (
              <>
                <p>All pages in Trash and their child pages will be permanently deleted.</p>
                <div className="controls">
                  <button onClick={() => modal('trash')}>Cancel</button>
                  <button
                    className="primary red"
                    onClick={() => {
                      update({ ...ws, pages })
                      modal(null)
                    }}
                  >
                    Delete permanently
                  </button>
                </div>
              </>
            )}
            {dialog === 'settings' && (
              <>
                <h3>Editor font</h3>
                <div className="fonts">
                  {(['sans', 'serif', 'mono'] as const).map((font, i) => (
                    <button
                      key={font}
                      className={font + (ws.font === font ? ' active' : '')}
                      onClick={() => update({ ...ws, font })}
                    >
                      {['Default', 'Serif', 'Mono'][i]}
                    </button>
                  ))}
                </div>
                <button className="option" onClick={() => update({ ...ws, wide: !ws.wide })}>
                  Full width{' '}
                  <span className={ws.wide ? 'tick checked' : 'tick'}>{ws.wide && <Check size={14} />}</span>
                </button>
                <hr />
                {network ? (
                  <>
                    <h3>Network workspace</h3>
                    <p>
                      This server shares notes with connected devices and MCP clients. Download a backup
                      before replacing shared notes.
                    </p>
                    <button className="plain" disabled={!!warning || saveStatus === 'Saving…'} onClick={lock}>
                      Lock workspace
                    </button>
                  </>
                ) : (
                  <>
                    <h3>Local storage</h3>
                    <p>
                      Notes are saved in this browser on this device. Download a backup before clearing site
                      data, moving the HTML file, or switching browsers.
                    </p>
                  </>
                )}
                <div className="controls">
                  <button onClick={() => file.current?.click()}>Restore backup</button>
                  <button className="primary" onClick={backup}>
                    <Download size={16} />
                    Download backup
                  </button>
                </div>
                <input
                  type="file"
                  accept=".json"
                  ref={file}
                  hidden
                  onChange={async (ev) => {
                    const data = ev.target.files?.[0]
                    if (!data) return
                    ev.target.value = ''
                    try {
                      prepare(parseWorkspace(await data.text()))
                      modal('import')
                    } catch {
                      toast('Unable to read this Folio backup.')
                    }
                  }}
                />
              </>
            )}
            {dialog === 'import' && pending && (
              <>
                <p>
                  Replace your current notes with {pending.pages.length} pages from this backup? Download your
                  existing notes first if you want to keep them.
                </p>
                <div className="controls">
                  <button onClick={backup}>Download current notes</button>
                  <button
                    className="primary"
                    onClick={() => {
                      if (!network)
                        try {
                          saved = localStorage.getItem(key)
                          storageError = ''
                        } catch {}
                      update(pending)
                      resetEditor((g) => g + 1)
                      modal(null)
                    }}
                  >
                    Replace notes
                  </button>
                </div>
              </>
            )}
            {dialog === 'help' && (
              <>
                <h3>Writing in Folio</h3>
                <p>
                  For dictation, place the cursor in your note and tap the microphone. Tap Stop, review the
                  text and choose Insert. Use the secure address for microphone access.
                </p>
                <p>
                  Tap a word or select text to format it. Choose the underlined A to change text or background
                  color.
                </p>
                <p>
                  Type / in your note and use the arrow keys and Enter to choose a command. Click any date to
                  edit it.
                </p>
                <div className="guide">
                  {[
                    ['/page', 'Create a child page'],
                    ['/divider', 'Insert a divider'],
                    ['/date', 'Insert a date'],
                    ['@tomorrow', 'Insert tomorrow’s date'],
                    ['@next Wednesday', 'Next matching weekday'],
                    ['@in 2 weeks', 'Count from today'],
                    ['#  ##  ###', 'Headings, followed by space'],
                    ['-  1.  []', 'Lists, followed by space'],
                    ['**bold**  *italic*', 'Emphasis'],
                    ['>', 'Quote, followed by space'],
                    [mac ? '⌘ K' : 'Ctrl K', 'Search pages'],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <code>{k}</code>
                      {v}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  network ? <Unlock>{(remote) => <App remote={remote} />}</Unlock> : <App />,
)
