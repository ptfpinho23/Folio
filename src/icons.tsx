import {
  BookOpen,
  BriefcaseBusiness,
  CalendarDays,
  Coffee,
  Globe,
  FileText,
  Folder,
  Heart,
  Lightbulb,
  Map,
  MountainSnow,
  NotebookPen,
  Plane,
  Sprout,
  Star,
  TramFront,
  Utensils,
  Zap,
  type LucideIcon,
} from 'lucide-react'

const icons: Record<string, [LucideIcon, string, string]> = {
  page: [FileText, '#949590', '#fff'],
  globe: [Globe, '#368775', '#d1eee2'],
  notes: [NotebookPen, '#bd843a', '#ffedb9'],
  calendar: [CalendarDays, '#567eb5', '#daeaff'],
  mountains: [MountainSnow, '#5686a3', '#d5eaf5'],
  tram: [TramFront, '#c18233', '#ffdd8f'],
  book: [BookOpen, '#8a6cbc', '#ede1ff'],
  bulb: [Lightbulb, '#c69123', '#ffe29a'],
  work: [BriefcaseBusiness, '#986d52', '#efd4b9'],
  sprout: [Sprout, '#539859', '#c3e6bc'],
  bolt: [Zap, '#e1a32b', '#ffd761'],
  folder: [Folder, '#c89c46', '#ffe3a1'],
  food: [Utensils, '#ae7167', '#ffcfba'],
  map: [Map, '#598581', '#bbe1d0'],
  coffee: [Coffee, '#9b6b42', '#e7c2a8'],
  heart: [Heart, '#dd727f', '#ffc1c8'],
  plane: [Plane, '#46789c', '#c3e2f5'],
  star: [Star, '#df9f28', '#ffdd7d'],
}
export const choices = ['gate', ...Object.keys(icons)]
export function PageIcon({ name, size = 18 }: { name: string; size?: number }) {
  if (name === 'gate')
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path d="M11 12h6l-2 30H8zm20 0h6l3 30h-7z" fill="#db472d" />
        <path d="M7.5 38h8v5h-8zm25 0h8v5h-8z" fill="#383735" />
        <path d="M4 19h40v4H4zM6 9h36v5H6z" fill="#ed5836" />
        <path fill="#b33420" d="M21 13h6v7h-6z" />
        <path d="M2 4Q24 9.5 46 4l-3.5 6Q24 14 5.5 10Z" fill="#343331" />
      </svg>
    )
  const [Shape, stroke, fill] = Object.hasOwn(icons, name) ? icons[name] : icons.page
  return <Shape size={size} color={stroke} fill={fill} strokeWidth={size > 30 ? 1.5 : 1.85} />
}

export function Logo() {
  return (
    <svg width="30" height="32" viewBox="0 0 30 32" aria-hidden="true">
      <path d="M3 8Q3 6 5 6L23 2Q25 1.6 25 4L25 22Q25 24 23 24.5L5 29Q3 29.5 3 27Z" fill="#24604e" />
      <path d="M7 10L27 5V24L7 29Z" fill="#fff" stroke="#f8f8f6" strokeWidth="2" />
      <path d="M7 11Q7 9 9 8.6L26 4.5Q28 4 28 6V12L14 15.5V18.5L25 16V22L14 24.5V29L7 31Z" fill="#40816a" />
      <path d="M7 12L14 15.5V29L7 31Z" fill="#215e4b" />
    </svg>
  )
}
