import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { EditorContent, useEditor, Node, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TextStyle, Color } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Placeholder from '@tiptap/extension-placeholder'
import { Markdown } from '@tiptap/markdown'
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  Link2,
  ChevronDown,
  TextQuote,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  SquareCheck,
  Minus,
  CalendarDays,
  FilePlus2,
  Text,
  SquareCode,
  Eraser,
  Unlink,
  ArrowUpRight,
  type LucideIcon,
} from 'lucide-react'
import { Popover, type Anchor } from './popover'
import { today, dateLabel } from './workspace'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { resolveDate } from './dates'

function dateMention(editor: Editor) {
  const { empty, $from, from } = editor.state.selection
  if (
    !empty ||
    !$from.parent.isTextblock ||
    editor.isActive('codeBlock') ||
    editor.isActive('code') ||
    editor.isActive('link')
  )
    return null
  const parent = $from.parent
  const offset = $from.parentOffset
  if (/[\p{L}\p{N}_-]/u.test(parent.textBetween(offset, Math.min(offset + 1, parent.content.size), '', ' ')))
    return null
  const prefix = parent.textBetween(Math.max(0, offset - 64), offset, '', '\ufffc')
  const match = prefix.match(/(?:^|[\s([{])(@[\p{L}0-9 -]{1,40}?)([\s.,;:!?)}\]]?)$/u)
  if (!match) return null
  const start = resolveDate(match[1].slice(1))
  if (!start) return null
  const to = from - match[2].length
  return { start, from: to - match[1].length, to, delimited: !!match[2] }
}

function insertMention(editor: Editor, mention: NonNullable<ReturnType<typeof dateMention>>) {
  const { state, view } = editor
  const tag = state.schema.nodes.dateTag.create({ start: mention.start })
  view.dispatch(closeHistory(state.tr).replaceWith(mention.from, mention.to, tag).scrollIntoView())
}

const DateTag = Node.create({
  name: 'dateTag',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      start: { default: '', parseHTML: (el) => el.dataset.date },
      end: { default: '', parseHTML: (el) => el.dataset.end || '' },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-date]' }]
  },
  renderHTML({ node }) {
    const { start, end } = node.attrs
    return [
      'span',
      { 'data-date': start, 'data-end': end, role: 'button', title: 'Change date' },
      dateLabel(start, end),
    ]
  },
  renderText: ({ node }) => dateLabel(node.attrs.start, node.attrs.end),
  renderMarkdown: (node) => dateLabel(node.attrs?.start, node.attrs?.end),
})

const commands: [string, LucideIcon, string][] = [
  ['Page', FilePlus2, 'Create a child page'],
  ['Divider', Minus, 'Insert a horizontal line'],
  ['Date', CalendarDays, 'Insert today or choose a date'],
  ['To-do list', SquareCheck, '[]'],
  ['Heading 1', Heading1, '#'],
  ['Heading 2', Heading2, '##'],
  ['Heading 3', Heading3, '###'],
  ['Bulleted list', List, '-'],
  ['Numbered list', ListOrdered, '1.'],
  ['Quote', TextQuote, '>'],
  ['Code block', SquareCode, '```'],
  ['Text', Text, 'Plain paragraph'],
]

function block(editor: Editor, name: string) {
  const chain = editor.chain().focus().clearNodes()
  switch (name) {
    case 'Heading 1':
      return chain.setHeading({ level: 1 }).run()
    case 'Heading 2':
      return chain.setHeading({ level: 2 }).run()
    case 'Heading 3':
      return chain.setHeading({ level: 3 }).run()
    case 'To-do list':
      return chain.toggleTaskList().run()
    case 'Bulleted list':
      return chain.toggleBulletList().run()
    case 'Numbered list':
      return chain.toggleOrderedList().run()
    case 'Quote':
      return chain.setBlockquote().run()
    case 'Code block':
      return chain.setCodeBlock().run()
    default:
      return chain.setParagraph().run()
  }
}
function currentBlock(e: Editor) {
  for (const level of [1, 2, 3]) if (e.isActive('heading', { level })) return 'Heading ' + level
  return e.isActive('taskList')
    ? 'To-do list'
    : e.isActive('bulletList')
      ? 'Bulleted list'
      : e.isActive('orderedList')
        ? 'Numbered list'
        : e.isActive('blockquote')
          ? 'Quote'
          : e.isActive('codeBlock')
            ? 'Code block'
            : 'Text'
}

const colors = [
  ['Default', '#282925', '#ffffff'],
  ['Gray', '#797a77', '#e8e9e7'],
  ['Brown', '#935633', '#efded1'],
  ['Orange', '#cb6b1b', '#ffe2c1'],
  ['Yellow', '#ab8100', '#fff0ad'],
  ['Green', '#268060', '#d3efde'],
  ['Blue', '#2772bd', '#d7ebff'],
  ['Purple', '#8054c4', '#eae0ff'],
  ['Pink', '#bd4986', '#fbdaef'],
  ['Red', '#cd3f39', '#fbe1de'],
]
const touchToolbar = () => matchMedia('(pointer: coarse), (max-width: 760px)').matches
type Format = { anchor: Anchor; word?: { from: number; to: number }; range?: { from: number; to: number } }
function Toolbar({ editor: e, format, close }: { editor: Editor; format: Format; close: () => void }) {
  const [panel, set] = useState('')
  const [link, setLink] = useState(e.getAttributes('link').href || '')
  const [invalid, setInvalid] = useState(false)
  const [, refresh] = useState(0)
  function restoreSelection() {
    const target = format.range || format.word
    const { from, to } = e.state.selection
    if (target && (from !== target.from || to !== target.to)) e.commands.setTextSelection(target)
  }
  function apply(action: () => void) {
    restoreSelection()
    action()
    set('')
    refresh((n) => n + 1)
  }
  const styles: [string, string, LucideIcon, () => void][] = [
    ['Bold', 'bold', Bold, () => e.chain().focus().toggleBold().run()],
    ['Italic', 'italic', Italic, () => e.chain().focus().toggleItalic().run()],
    ['Underline', 'underline', Underline, () => e.chain().focus().toggleUnderline().run()],
    ['Strikethrough', 'strike', Strikethrough, () => e.chain().focus().toggleStrike().run()],
    ['Inline code', 'code', Code, () => e.chain().focus().toggleCode().run()],
  ]
  function submit() {
    let href = link.trim()
    if (!href) return
    if (!/^[a-z]+:/i.test(href)) href = 'https://' + href
    if (!/^(https?:\/\/|mailto:)/i.test(href) || !URL.canParse(href)) {
      setInvalid(true)
      return
    }
    apply(() => e.chain().focus().extendMarkRange('link').setLink({ href }).run())
    close()
  }
  return (
    <Popover
      anchor={format.anchor}
      close={close}
      above
      align="center"
      className="format"
      dock={touchToolbar()}
    >
      <div
        onPointerDown={(ev) => {
          if ((ev.target as Element).closest('button')) ev.preventDefault()
        }}
        onMouseDown={(ev) => {
          if (!(ev.target instanceof HTMLInputElement)) ev.preventDefault()
        }}
      >
        <div className="tools">
          <button title="Turn into" onClick={() => set(panel === 'block' ? '' : 'block')}>
            {currentBlock(e)} <ChevronDown size={13} />
          </button>
          <i />
          {styles.map(([name, mark, Icon, action]) => (
            <button
              key={mark}
              title={name}
              className={e.isActive(mark) ? 'on' : ''}
              onClick={() => apply(action)}
            >
              <Icon size={16} />
            </button>
          ))}
          <i />
          <button
            title="Link"
            className={e.isActive('link') ? 'on' : ''}
            onClick={() => set(panel === 'link' ? '' : 'link')}
          >
            <Link2 size={16} />
          </button>
          <button
            title="Text color and highlight"
            aria-label="Text color and highlight"
            className={panel === 'color' ? 'on' : ''}
            onClick={() => set(panel === 'color' ? '' : 'color')}
          >
            <b style={{ borderColor: e.getAttributes('textStyle').color || '#388467' }}>A</b>
            <ChevronDown size={12} />
          </button>
          <button
            title="Clear formatting"
            onClick={() => apply(() => e.chain().focus().unsetAllMarks().run())}
          >
            <Eraser size={16} />
          </button>
        </div>
        {panel === 'color' && (
          <div className="palette">
            {['Text color', 'Background color'].map((title, i) => (
              <div key={title}>
                <div className="caption">{title}</div>
                <div className={i ? 'swatches highlights' : 'swatches ink'}>
                  {colors.map(([name, fg, bg], n) => (
                    <button
                      key={name}
                      title={name + ' ' + title.toLowerCase()}
                      data-color={i ? bg : undefined}
                      style={{ color: i ? '#383935' : n ? fg : 'inherit', background: i ? bg : '' }}
                      onClick={() =>
                        apply(() => {
                          const ch = e.chain().focus()
                          if (i) (n ? ch.setHighlight({ color: bg }) : ch.unsetHighlight()).run()
                          else (n ? ch.setColor(fg) : ch.unsetColor()).run()
                        })
                      }
                    >
                      A
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
        {panel === 'block' && (
          <div className="block-options">
            {commands.slice(3).map(([name, Icon]) => (
              <button
                key={name}
                onClick={() => {
                  restoreSelection()
                  block(e, name)
                  close()
                }}
              >
                <Icon size={16} />
                {name}
              </button>
            ))}
          </div>
        )}
        {panel === 'link' && (
          <form
            className="link-form"
            onSubmit={(ev) => {
              ev.preventDefault()
              submit()
            }}
          >
            <input
              placeholder="Paste or type a URL"
              aria-label="Link URL"
              value={link}
              autoFocus
              onChange={(ev) => {
                setLink(ev.target.value)
                setInvalid(false)
              }}
            />
            <button className="primary">Apply</button>
            {e.isActive('link') && (
              <>
                <a
                  href={e.getAttributes('link').href}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open link"
                >
                  <ArrowUpRight size={17} />
                </a>
                <button
                  type="button"
                  title="Remove link"
                  onClick={() => {
                    apply(() => e.chain().focus().extendMarkRange('link').unsetLink().run())
                    close()
                  }}
                >
                  <Unlink size={16} />
                </button>
              </>
            )}
            {invalid && <small>Enter a valid website or email link.</small>}
          </form>
        )}
      </div>
    </Popover>
  )
}

type DateEdit = { pos: number; start: string; end: string; anchor: Anchor }
function DatePicker({ date, editor, close }: { date: DateEdit; editor: Editor; close: () => void }) {
  const [start, change] = useState(date.start)
  const [end, until] = useState(date.end)
  return (
    <Popover className="datepop" anchor={date.anchor} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const { state, view } = editor
          if (state.doc.nodeAt(date.pos)?.type.name === 'dateTag')
            view.dispatch(state.tr.setNodeMarkup(date.pos, undefined, { start, end }))
          close()
          editor.commands.focus()
        }}
      >
        <label>
          Date
          <input type="date" required value={start} onChange={(e) => change(e.target.value)} />
        </label>
        <label>
          End date (optional)
          <input type="date" min={start} value={end} onChange={(e) => until(e.target.value)} />
        </label>
        <div>
          <button
            type="button"
            onClick={() => {
              change(today())
              until('')
            }}
          >
            Today
          </button>
          <button className="primary">Done</button>
        </div>
      </form>
    </Popover>
  )
}
type Slash = { from: number; to: number; anchor: Anchor; matches: typeof commands; index: number }
function commandState(e: Editor): Slash | null {
  const { empty, $from, from } = e.state.selection
  if (!empty || !$from.parent.isTextblock || e.isActive('codeBlock') || e.isActive('code')) return null
  const prefix = $from.parent.textBetween(0, $from.parentOffset, '', '\ufffc')
  const found = prefix.match(/(?:^|\s)(\/[\w-]*(?: [\w-]+)?)$/)
  if (!found) return null
  const term = found[1].slice(1).toLowerCase().replace(/[- ]/g, '')
  const matches = commands.filter(([name]) => name.toLowerCase().replace(/[- ]/g, '').includes(term))
  if (!matches.length) return null
  return { from: from - found[1].length, to: from, anchor: e.view.coordsAtPos(from), matches, index: 0 }
}

export function NoteEditor({
  html,
  save,
  child,
  ready,
}: {
  html: string
  save: (html: string) => void
  child: () => void
  ready: (e: Editor) => void
}) {
  const [slash, showSlash] = useState<Slash | null>(null)
  const [date, showDate] = useState<DateEdit | null>(null)
  const [format, showFormat] = useState<Format | null>(null)
  const keyHandler = useRef<(ev: KeyboardEvent) => boolean>(() => false)
  const mentionTimer = useRef<number>(undefined)
  function scheduleMention(editor: Editor) {
    clearTimeout(mentionTimer.current)
    if (editor.view.composing) return
    const mention = dateMention(editor)
    if (!mention) return
    const { doc, selection } = editor.state
    // Allow time to finish longer words. A separator commits the date immediately.
    function commit() {
      if (
        editor.isDestroyed ||
        editor.view.composing ||
        editor.state.doc !== doc ||
        !selection.eq(editor.state.selection)
      )
        return
      insertMention(editor, mention!)
    }
    if (mention.delimited) queueMicrotask(commit)
    else mentionTimer.current = window.setTimeout(commit, 400)
  }
  const e: Editor = useEditor({
    content: html,
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      TaskItem.configure({ nested: true }),
      TaskList,
      DateTag,
      Markdown,
      Placeholder.configure({ placeholder: "Type '/' for commands", showOnlyWhenEditable: true }),
    ],
    editorProps: {
      attributes: { 'aria-label': 'Page content', role: 'textbox', 'aria-multiline': 'true' },
      handleKeyDown: (_, ev) => keyHandler.current(ev),
      handleDOMEvents: {
        compositionend: () => {
          window.setTimeout(() => {
            if (!e.isDestroyed) scheduleMention(e)
          }, 30)
          return false
        },
      },
      handlePaste: (_, event) => {
        const clipboard = event.clipboardData
        if (
          !clipboard ||
          clipboard.types.includes('text/html') ||
          e.isActive('codeBlock') ||
          e.isActive('code')
        )
          return false
        const text = clipboard.getData('text/plain')
        if (!/^(?:#{1,3} |[-*+] |[0-9]+\. |>|```|---$)|\*\*[^*]+\*\*/m.test(text)) return false
        return e.commands.insertContent(text, { contentType: 'markdown' })
      },
    },
    onUpdate({ editor, transaction }) {
      if (!isHistoryTransaction(transaction) && !transaction.getMeta('paste')) scheduleMention(editor)
      save(editor.getHTML())
      showSlash(commandState(editor))
    },
  })
  useEffect(() => {
    ready(e)
  }, [e])
  useEffect(() => {
    // Long presses and selection-handle drags can change the DOM selection
    // without producing mouseup, keyup or even a new pointer event.
    let frame = 0
    function changed() {
      if (!touchToolbar()) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (e.isDestroyed || document.activeElement?.closest('.format')) return
        selection(false)
      })
    }
    document.addEventListener('selectionchange', changed)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', changed)
    }
  }, [e])
  useEffect(() => {
    if (slash) document.querySelector('.slash .chosen')?.scrollIntoView({ block: 'nearest' })
  }, [slash?.index])
  // A slash command can open a different page. Discard its trigger text
  // before navigation so the parent is saved without the command.
  function run(name: string) {
    if (!slash) return
    showSlash(null)
    e.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run()
    if (name === 'Page') child()
    else if (name === 'Divider') e.chain().focus().setHorizontalRule().run()
    else if (name === 'Date') {
      e.chain()
        .focus()
        .insertContent([
          { type: 'dateTag', attrs: { start: today() } },
          { type: 'text', text: ' ' },
        ])
        .run()
      const pos = e.state.selection.from - 2
      showDate({ pos, start: today(), end: '', anchor: e.view.coordsAtPos(pos) })
    } else block(e, name)
  }
  function selection(click: boolean) {
    // On Android the view state can lag behind the browser's selection.
    const sel = window.getSelection()
    if (!sel?.rangeCount || !e.view.dom.contains(sel.anchorNode) || !e.view.dom.contains(sel.focusNode)) {
      showFormat(null)
      return
    }
    const range = sel.getRangeAt(0)
    const from = e.view.posAtDOM(range.startContainer, range.startOffset)
    const to = e.view.posAtDOM(range.endContainer, range.endOffset)
    if (from < 0 || to < from || to > e.state.doc.content.size) return
    if (from !== to && e.state.doc.textBetween(from, to).trim()) {
      showSlash(null)
      showDate(null)
      showFormat({ anchor: range.getBoundingClientRect(), range: { from, to } })
    } else if (click && sel.isCollapsed) {
      const $from = e.state.doc.resolve(from)
      if (!$from.parent.isTextblock) return
      const str = $from.parent.textBetween(0, $from.parent.content.size, '', ' ')
      const cursor = $from.parentOffset
      const left = str.slice(0, cursor).match(/[\p{L}\p{M}\p{N}'’-]+$/u)?.[0] || ''
      const right = str.slice(cursor).match(/^[\p{L}\p{M}\p{N}'’-]+/u)?.[0] || ''
      if (left || right)
        showFormat({
          anchor: e.view.coordsAtPos(from),
          word: { from: from - left.length, to: from + right.length },
        })
    } else {
      showFormat((current) => (current?.range ? null : current))
    }
  }
  keyHandler.current = (ev) => {
    showFormat(null)
    showDate(null)
    if (!ev.isComposing && (ev.key === 'Enter' || ev.key === 'Tab')) {
      const mention = dateMention(e)
      if (mention) {
        insertMention(e, mention)
        return true
      }
    }
    if (!slash) return false
    if (ev.key === 'Enter' || ev.key === 'Tab') {
      run(slash.matches[slash.index][0])
      return true
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const len = slash.matches.length
      showSlash({ ...slash, index: (slash.index + (ev.key === 'ArrowDown' ? 1 : -1) + len) % len })
      return true
    }
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) showSlash(null)
    return false
  }
  function mouseUp(ev: MouseEvent) {
    const target = ev.target as HTMLElement
    if (target.closest('label,input')) return
    const badge = target.closest<HTMLElement>('[data-date]')
    if (badge) {
      showDate({
        pos: e.view.posAtDOM(badge, 0),
        anchor: badge.getBoundingClientRect(),
        start: badge.dataset.date!,
        end: badge.dataset.end || '',
      })
      return
    }
    const range = document.createRange()
    range.selectNodeContents(target)
    const clickedText = Array.from(range.getClientRects()).some(
      (r) => ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom,
    )
    requestAnimationFrame(() => {
      if (!e.isDestroyed && e.isFocused) selection(clickedText)
    })
  }
  return (
    <>
      <EditorContent
        editor={e}
        onMouseUp={mouseUp}
        onKeyUp={(ev) => {
          if (ev.key === 'Shift' || (ev.key === 'a' && (ev.ctrlKey || ev.metaKey))) selection(false)
        }}
      />
      {slash && (
        <Popover anchor={slash.anchor} className="slash" close={() => showSlash(null)}>
          <div className="caption">Insert</div>
          {slash.matches.map(([name, Icon, hint], i) => (
            <button
              key={name}
              className={slash.index === i ? 'chosen' : ''}
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => run(name)}
            >
              <Icon size={18} />
              <span>{name}</span>
              <small>{hint}</small>
            </button>
          ))}
        </Popover>
      )}
      {format && <Toolbar editor={e} format={format} close={() => showFormat(null)} />}
      {date && <DatePicker editor={e} date={date} close={() => showDate(null)} />}
    </>
  )
}
