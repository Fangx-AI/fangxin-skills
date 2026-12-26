import type { JournalEntry, JournalIndexEntry, ResolvedJournalEntry } from '../types/journal'

// Natural issue route → existing permalink. Both paths are reserved for that issue.
export const JOURNAL_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'day-219': 'day-218',
})
const historicalTargets = new Set(Object.values(JOURNAL_ALIASES))

export function normalizeJournalDay(day: unknown): number | string {
  if (typeof day === 'number' && Number.isSafeInteger(day) && day > 0) return day
  if (typeof day === 'string' && /^w[1-9]\d*$/i.test(day) && Number.isSafeInteger(Number(day.slice(1)) * 7)) {
    return day.toUpperCase()
  }
  throw new Error('day 必须是正整数或 W 加正整数')
}

export function journalSortRank({ day }: Pick<JournalEntry, 'day'>) {
  return typeof day === 'number' ? day : Number(day.slice(1)) * 7
}

export function resolveJournalIdentity(entry: Pick<JournalEntry, 'day' | 'slug'>) {
  const day = normalizeJournalDay(entry.day)
  const natural = typeof day === 'number' ? `day-${day}` : `week-${day.slice(1)}`
  const permanent = JOURNAL_ALIASES[natural]
  const raw = entry.slug === undefined ? permanent ?? natural : entry.slug
  if (typeof raw !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(raw) ||
      /^(undefined|null|con|prn|aux|nul|com\d|lpt\d)$/i.test(raw)) {
    throw new Error(`${natural}: slug 无效`)
  }
  const slug = raw.toLowerCase()
  const mismatchedIssue = /^(day|week)-\d+$/.test(slug) && slug !== natural
  const mismatchedShortcut = /^w?[1-9]\d*$/.test(slug) && slug !== String(day).toLowerCase()
  if (permanent ? slug !== permanent : historicalTargets.has(slug) || mismatchedIssue || mismatchedShortcut) {
    throw new Error(`${natural}: slug ${slug} 与期号不匹配或与历史地址冲突`)
  }
  return { day, slug }
}

export function resolveJournalEntries(entries: JournalEntry[]): ResolvedJournalEntry[] {
  const days = new Set<number | string>()
  const slugs = new Set<string>()
  return entries.map((entry, i) => {
    const { day, slug } = resolveJournalIdentity(entry)
    if (days.has(day)) throw new Error(`journal[${i}]: day ${day} 重复`)
    if (slugs.has(slug)) throw new Error(`journal[${i}]: slug ${slug} 重复`)
    days.add(day)
    slugs.add(slug)
    return { ...entry, day, slug }
  }).sort((a, b) => journalSortRank(b) - journalSortRank(a) ||
    Number(typeof b.day === 'string') - Number(typeof a.day === 'string'))
}

function findBySlug<T extends Pick<ResolvedJournalEntry, 'day' | 'slug'>>(entries: T[], slug: string) {
  const key = slug.trim().toLowerCase()
  const canonical = Object.hasOwn(JOURNAL_ALIASES, key) ? JOURNAL_ALIASES[key] : key
  return entries.find(entry => entry.slug === canonical) ??
    entries.find(entry => String(entry.day).toLowerCase() === key) ?? null
}

export function findJournalEntryBySlug(entries: ResolvedJournalEntry[], slug: string) {
  return findBySlug(entries, slug)
}

export function findJournalIndexBySlug(entries: JournalIndexEntry[], slug: string) {
  return findBySlug(entries, slug)
}

/**
 * Strip WeChat-style boilerplate ("方鑫一人公司纪实 Day 87 | XXX") from a
 * journal title so the listing only shows the substantive subtitle.
 *
 * Strategy: split the title on `|`, drop any segment that is pure boilerplate
 * (author-prefix + column-name + optional day/no marker, OR a standalone
 * "Day NN" / "No.NN" segment), rejoin the rest with " | ".
 *
 * Returns "" when the entire title was boilerplate — caller can decide whether
 * to fall back to the summary, the day number, or the raw title.
 */
const BOILERPLATE_FULL = /^(方鑫|独舟).{0,8}(纪实|创业日志|创业周报|日报)(\s*[·\s]\s*(Day|No\.?)\s*[·\s]?\s*\d+)?$/i
const BOILERPLATE_DAY_ONLY = /^(Day|No\.?)\s*[·\s]?\s*\d+$/i

function isBoilerplateSegment(segment: string): boolean {
  const trimmed = segment.trim()
  if (!trimmed) return true
  if (BOILERPLATE_FULL.test(trimmed)) return true
  if (BOILERPLATE_DAY_ONLY.test(trimmed)) return true
  return false
}

export function cleanJournalTitle(rawTitle: string): string {
  if (!rawTitle) return ''
  const segments = rawTitle.split('|').map((s) => s.trim()).filter(Boolean)
  const kept = segments.filter((s) => !isBoilerplateSegment(s))
  return kept.join(' | ')
}

/**
 * Strip the WeChat article opener boilerplate from a summary, e.g.:
 *   "你正在阅读的是《方鑫一人公司创业日志 day46》, 今天我..."
 * becomes:
 *   "今天我..."
 */
const SUMMARY_OPENER = /^你正在阅读的是《[^》]*》[，,。\s]*/
const SUMMARY_GREETING = /^(各位.{0,4}股东.{0,8}|大家好.{0,8}|首先[，,]\s*给.{0,12}汇报[^，,]*[，,]\s*)/

function cleanJournalSummary(rawSummary: string): string {
  let s = rawSummary.trim()
  // Strip 1-2 leading boilerplate sentences if present.
  for (let i = 0; i < 2; i++) {
    const before = s
    s = s.replace(SUMMARY_OPENER, '').trim()
    s = s.replace(SUMMARY_GREETING, '').trim()
    if (s === before) break
  }
  return s
}

function clipToFirstSentence(text: string, maxChars = 40): string {
  const firstStop = text.search(/[。！？\n]/)
  const cut = firstStop > 0 ? text.slice(0, firstStop) : text
  return cut.length > maxChars ? cut.slice(0, maxChars) + '…' : cut
}

/**
 * The user-facing title for a journal entry: cleaned title with sensible
 * fallbacks when the original was 100% boilerplate.
 *   1. Cleaned title (preferred)
 *   2. Cleaned summary first sentence (~40 chars)
 *   3. Cleaned content first sentence (~40 chars) — handles entries where both
 *      title and summary are the WeChat boilerplate
 *   4. Original raw title (last resort — never show empty)
 */
export function getDisplayJournalTitle(entry: {
  title: string
  summary?: string
  content?: string
}): string {
  const cleaned = cleanJournalTitle(entry.title)
  if (cleaned) return cleaned

  const summary = entry.summary ? cleanJournalSummary(entry.summary) : ''
  if (summary) return clipToFirstSentence(summary)

  const content = entry.content ? cleanJournalSummary(entry.content) : ''
  if (content) return clipToFirstSentence(content)

  return entry.title
}
