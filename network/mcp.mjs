import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { marked } from 'marked'
import sanitizeHtml from 'sanitize-html'
import TurndownService from 'turndown'
import { makePage, visible, label, dateLabel } from '../src/workspace.ts'
import { read, write, Conflict } from './store.mjs'

const converter = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-',
})
converter.addRule('date', {
  filter: (node) => node.hasAttribute('data-date'),
  replacement: (_, node) => dateLabel(node.getAttribute('data-date'), node.getAttribute('data-end')),
})
converter.addRule('todo', {
  filter: (node) => node.nodeName === 'LI' && node.getAttribute('data-type') === 'taskItem',
  replacement: (text, node) =>
    '- [' + (node.getAttribute('data-checked') === 'true' ? 'x' : ' ') + '] ' + text.trim() + '\n',
})
function render(text) {
  return sanitizeHtml(marked.parse(text, { async: false }), {
    allowedTags: [
      'p',
      'br',
      'hr',
      'ul',
      'ol',
      'li',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'blockquote',
      'strong',
      'em',
      'del',
      's',
      'code',
      'pre',
      'a',
      'u',
      'mark',
    ],
    allowedAttributes: { a: ['href'], ol: ['start'] },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowProtocolRelative: false,
  })
}
function summary(page) {
  return { id: page.id, title: label(page), parent: page.parent }
}
const id = z.string().min(1)
const title = z.string().trim().min(1).max(500)
const markdown = z.string().max(250000)
const version = z
  .number()
  .int()
  .positive()
  .describe('Workspace version returned by read_page. Re-read if it changed.')
export function createMcp() {
  const server = new McpServer({ name: 'folio', version: '1.0.0' })
  function tool(name, description, inputSchema, run, readOnlyHint = true) {
    server.registerTool(
      name,
      {
        description,
        inputSchema,
        annotations: { readOnlyHint, destructiveHint: name === 'update_page', openWorldHint: false },
      },
      (args) => {
        const snapshot = read()
        const pages = visible(snapshot.workspace.pages)
        const find = (key) => {
          const page = pages.find((p) => p.id === key)
          if (!page) throw Error('Page unavailable')
          return page
        }
        if (args.version !== undefined && args.version !== snapshot.version)
          throw new Conflict('Notes changed. Read the page again before editing it.')
        const result = run(args, pages, find, snapshot.workspace)
        const data = { version: readOnlyHint ? snapshot.version : write(snapshot), ...result }
        return { content: [{ type: 'text', text: JSON.stringify(data) }] }
      },
    )
  }
  tool(
    'list_pages',
    'List Folio pages and their parent IDs. Omit parent to list all pages.',
    { parent: id.nullable().optional() },
    ({ parent }, pages) => ({
      pages: pages.filter((p) => parent === undefined || p.parent === parent).map(summary),
    }),
  )
  tool(
    'search_pages',
    'Find pages by title or body text.',
    { query: z.string().trim().min(1) },
    ({ query }, pages) => ({
      pages: pages
        .filter((p) =>
          (p.title + ' ' + converter.turndown(p.html)).toLowerCase().includes(query.toLowerCase()),
        )
        .map(summary),
    }),
  )
  tool(
    'read_page',
    'Read a page as Markdown, its children and current version.',
    { id },
    ({ id }, pages, find) => {
      const page = find(id)
      return {
        ...summary(page),
        markdown: converter.turndown(page.html),
        children: pages.filter((p) => p.parent === id).map(summary),
      }
    },
  )
  tool(
    'create_page',
    'Create a top-level page or child page from Markdown.',
    { title, markdown: markdown.default(''), parent: id.nullable().default(null) },
    ({ parent, title, markdown }, pages, find, ws) => {
      if (parent) find(parent)
      const page = { ...makePage(parent), title, html: render(markdown) }
      ws.pages.push(page)
      return summary(page)
    },
    false,
  )
  tool(
    'append_page',
    'Append Markdown to a page while preserving existing rich formatting.',
    { id, version, markdown: markdown.min(1) },
    ({ id, markdown }, pages, find) => {
      const page = find(id)
      page.html += render(markdown)
      return summary(page)
    },
    false,
  )
  tool(
    'update_page',
    'Rename a page or replace its entire content. Omit markdown to preserve existing formatting.',
    { id, version, title: title.optional(), markdown: markdown.optional() },
    ({ id, title, markdown }, pages, find) => {
      const page = find(id)
      if (title === undefined && markdown === undefined) throw Error('Supply title or markdown.')
      if (title !== undefined) page.title = title
      if (markdown !== undefined) page.html = render(markdown)
      return summary(page)
    },
    false,
  )
  return server
}
