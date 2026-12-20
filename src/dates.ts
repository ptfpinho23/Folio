const weekdays = [
  ['sunday', 'sun', 'domingo'],
  ['monday', 'mon', 'segunda'],
  ['tuesday', 'tue', 'tues', 'terça', 'terca'],
  ['wednesday', 'wed', 'quarta'],
  ['thursday', 'thu', 'thurs', 'quinta'],
  ['friday', 'fri', 'sexta'],
  ['saturday', 'sat', 'sábado', 'sabado'],
]

function iso(d: Date) {
  return [
    String(d.getFullYear()).padStart(4, '0'),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}

// Calendar arithmetic at local noon avoids DST gaps and UTC date shifts.
export function resolveDate(input: string, now = new Date()): string | null {
  const phrase = input.toLowerCase().replace(/\s+/g, ' ')
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
  const days = (count: number) => {
    d.setDate(d.getDate() + count)
    return iso(d)
  }
  const months = (count: number) => {
    const day = d.getDate()
    d.setMonth(d.getMonth() + count + 1, 0)
    d.setDate(Math.min(day, d.getDate()))
    return iso(d)
  }
  if (/^\d{4}-\d\d-\d\d$/.test(phrase)) {
    const date = new Date(phrase + 'T12:00:00')
    return date.getFullYear() > 0 && iso(date) === phrase ? phrase : null
  }
  if (['today', 'hoje'].includes(phrase)) return days(0)
  if (['tomorrow', 'amanhã', 'amanha'].includes(phrase)) return days(1)
  if (['yesterday', 'ontem'].includes(phrase)) return days(-1)
  if (['day after tomorrow', 'depois de amanhã', 'depois de amanha'].includes(phrase)) return days(2)
  const weekday = phrase.match(/^(?:(next|last|this|pr[oó]xim[oa]) )?([a-zçá]+)(?:-feira)?$/u)
  if (weekday) {
    const index = weekdays.findIndex((names) => names.includes(weekday[2]))
    if (index >= 0) {
      const diff = (index - d.getDay() + 7) % 7
      if (weekday[1] === 'last') return days(diff - 7)
      if (weekday[1] === 'this') return days(((index + 6) % 7) - ((d.getDay() + 6) % 7))
      return days(diff || (weekday[1] ? 7 : 0))
    }
  }
  const span = phrase.match(/^(next|last|in [1-9]\d{0,2}) (day|week|month|year)s?$/)
  if (!span) return null
  const n = span[1] === 'last' ? -1 : span[1] === 'next' ? 1 : Number(span[1].slice(3))
  if (span[2] === 'month' || span[2] === 'year') return months(n * (span[2] === 'year' ? 12 : 1))
  return days(n * (span[2] === 'week' ? 7 : 1))
}
