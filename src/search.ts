import { decodeHTML } from 'entities/decode'
import type { Page } from './workspace'

export function normalizeSearch(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}+#&]+/gu, ' ')
    .trim()
}

function bodyText(html: string) {
  // Retain word breaks between blocks, but allow a word to span inline formatting.
  return decodeHTML(
    html.replace(/<\/?(?:p|li|br|div|h[1-6]|hr|pre|blockquote)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim()
}

export function searchIndex(pages: Page[]) {
  const byId = new Map(pages.map((page) => [page.id, page]))
  return pages.map((page) => {
    const parents: string[] = []
    for (let p = page.parent && byId.get(page.parent); p; p = p.parent && byId.get(p.parent))
      parents.unshift(p.title || 'Untitled')
    const text = bodyText(page.html)
    const path = parents.join(' / ')
    return {
      page,
      path,
      text,
      title: normalizeSearch(page.title || 'Untitled'),
      body: normalizeSearch(text),
      context: normalizeSearch(path),
    }
  })
}

type Entry = ReturnType<typeof searchIndex>[number]
export type SearchHit = { page: Page; path: string; excerpt: string }

// Recover the original character offset, including accents and punctuation,
// for a match in the normalized text. Return plain text for safe rendering.
function excerpt(text: string, offset: number) {
  let index = 0,
    position = 0
  for (const word of text.matchAll(/[\p{L}\p{N}\p{M}+#&]+/gu)) {
    const length = normalizeSearch(word[0]).length
    if (position + length > offset) {
      index = word.index + offset - position
      break
    }
    position += length + 1
  }
  const start = index > 28 ? Math.max(index - 28, text.lastIndexOf(' ', index - 20) + 1) : 0
  const end = index + 95
  return (start ? '…' : '') + text.slice(start, end).trim() + (text.length > end ? '…' : '')
}

function nearWord(word: string, term: string) {
  if (term.length < 4 || Math.abs(term.length - word.length) > 1) return false
  let i = 0
  while (i < term.length && word[i] === term[i]) i++
  if (word.length !== term.length)
    return word.length > term.length
      ? word.slice(i + 1) === term.slice(i)
      : word.slice(i) === term.slice(i + 1)
  return (
    word.slice(i + 1) === term.slice(i + 1) ||
    (word[i] === term[i + 1] && word[i + 1] === term[i] && word.slice(i + 2) === term.slice(i + 2))
  )
}

export function searchPages(entries: Entry[], query: string): SearchHit[] {
  const phrase = normalizeSearch(query)
  if (!phrase) return query.trim() ? [] : entries.map(({ page, path }) => ({ page, path, excerpt: '' }))
  const terms = [...new Set(phrase.split(' '))]
  const matches = []
  for (const entry of entries) {
    const { title, body, context } = entry
    const inTitle = title.indexOf(phrase)
    const inBody = body.indexOf(phrase)
    const missing = terms.filter((t) => !title.includes(t))
    const across = missing.every((t) => body.includes(t))
    // Use separate tiers so a long note cannot outrank a matching title
    // just by repeating the search phrase many times.
    let tier = 0
    if (title === phrase) tier = 9
    else if (inTitle === 0) tier = 8
    else if (inTitle > 0 && title[inTitle - 1] === ' ') tier = 7
    else if (inTitle > 0) tier = 6
    else if (!missing.length) tier = 5
    else if (inBody >= 0) tier = 4
    else if (across && missing.length < terms.length) tier = 3
    else if (across) tier = 2
    else if (missing.length === 1 && title.split(' ').some((word) => nearWord(word, missing[0]))) tier = 1
    else continue

    const offset = inBody >= 0 ? inBody : body.indexOf(missing[0] || '')
    const parentMatch =
      context &&
      terms.every(
        (t) => context.includes(t) || (tier === 1 && context.split(' ').some((word) => nearWord(word, t))),
      )
    const repeated = inBody >= 0 && body.indexOf(phrase, inBody + phrase.length) >= 0
    const location = tier >= 5 ? Math.max(inTitle, 0) : offset
    const score =
      tier * 100 +
      (parentMatch ? 30 : 0) +
      (repeated ? 10 : 0) +
      (inBody >= 0 ? 5 : 0) +
      4 / (1 + Math.max(location, 0))
    matches.push({ entry, score, offset: tier >= 2 && tier <= 4 ? offset : -1 })
  }
  return matches
    .sort((a, b) => b.score - a.score || a.entry.title.length - b.entry.title.length)
    .map(({ entry, offset }) => ({
      page: entry.page,
      path: entry.path,
      excerpt: offset >= 0 ? excerpt(entry.text, offset) : '',
    }))
}
