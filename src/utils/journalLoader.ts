import type { JournalIndexEntry, ResolvedJournalEntry } from '../types/journal'

declare const __BUILD_STAMP__: string

const BUILD_STAMP = typeof __BUILD_STAMP__ !== 'undefined' ? __BUILD_STAMP__ : 'dev'
const INDEX_CACHE_KEY = 'fxin-journal-index-v2'
const ENTRY_CACHE_PREFIX = 'fxin-journal-entry-v2:'

// Successful refreshes in this tab take precedence on history navigation.
// On the initial hydration, the embedded HTML always wins over localStorage.
let refreshedIndex: JournalIndexEntry[] | undefined
const refreshedEntries = new Map<string, ResolvedJournalEntry>()

export interface PrerenderedJournalData {
  slug: string
  entry: ResolvedJournalEntry
  index: JournalIndexEntry[]
}

declare global {
  interface Window {
    __PRERENDERED_JOURNAL__?: PrerenderedJournalData
  }
}

// One slot per resource, regardless of the number of deployments.
function readCache(key: string): unknown {
  if (typeof window === 'undefined') return
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return
    const cached = JSON.parse(raw)
    if (cached?.build === BUILD_STAMP) return cached.data
  } catch {
    // Storage access itself can throw, including in a sandboxed frame.
  }
}

function writeCache(key: string, data: unknown) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify({ build: BUILD_STAMP, data }))
    window.localStorage.removeItem(key.replace('-v2', '-v1'))
    if (key === INDEX_CACHE_KEY) window.localStorage.removeItem('fxin-journal-entries-v1')
  } catch {
    // Storage is optional. The current tab can still use its in-memory copy.
  }
}

function validListing(value: unknown): value is JournalIndexEntry {
  if (!value || typeof value !== 'object') return false
  const item = value as JournalIndexEntry
  return typeof item.slug === 'string' && /^[a-z0-9-]+$/.test(item.slug) &&
    typeof item.title === 'string' && !!item.title.trim() &&
    (typeof item.day === 'string' || typeof item.day === 'number') &&
    typeof item.summary === 'string' &&
    (item.displayTitle === undefined || typeof item.displayTitle === 'string') &&
    (item.publishedAt === undefined || typeof item.publishedAt === 'string')
}

function validIndex(data: unknown): data is JournalIndexEntry[] {
  return Array.isArray(data) && data.length > 0 && data.every(validListing)
}

function validEntry(value: unknown, slug: string): value is ResolvedJournalEntry {
  if (!validListing(value) || value.slug !== slug) return false
  const item = value as ResolvedJournalEntry
  return typeof item.content === 'string' && !!item.content.trim() &&
    Array.isArray(item.tags) && item.tags.every(tag => typeof tag === 'string') &&
    (item.images === undefined ||
      (Array.isArray(item.images) && item.images.every(src => typeof src === 'string')))
}

export class PageFetchError extends Error {
  readonly status: number

  constructor(path: string, status: number) {
    super(`Fetch ${path} failed: ${status}`)
    this.status = status
  }
}

// The build query invalidates intermediary caches. Revalidate even within a build.
export async function fetchPageJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.throwIfAborted()
  signal?.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, 10000)
  try {
    const response = await fetch(`${path}?v=${BUILD_STAMP}`, {
      cache: 'no-cache',
      signal: controller.signal,
    })
    if (!response.ok) throw new PageFetchError(path, response.status)
    const data: unknown = await response.json()
    controller.signal.throwIfAborted()
    return data
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
}

export function getCachedJournalIndex(initial?: JournalIndexEntry[]): JournalIndexEntry[] {
  if (refreshedIndex) return refreshedIndex
  if (validIndex(initial)) return initial
  const cached = readCache(INDEX_CACHE_KEY)
  return validIndex(cached) ? cached : []
}

export async function fetchLatestJournalIndex(signal?: AbortSignal): Promise<JournalIndexEntry[]> {
  const data = await fetchPageJson('/data/journal-index.json', signal)
  signal?.throwIfAborted()
  if (!validIndex(data)) throw new Error('journal-index payload empty or invalid')
  refreshedIndex = data
  writeCache(INDEX_CACHE_KEY, data)
  return data
}

export function getCachedJournalEntry(rawSlug: string, initial?: ResolvedJournalEntry): ResolvedJournalEntry | null {
  const slug = rawSlug.toLowerCase()
  const entry = refreshedEntries.get(slug) ?? initial ?? readCache(ENTRY_CACHE_PREFIX + slug)
  return validEntry(entry, slug) ? entry : null
}

export function getPrerenderedJournalData(
  rawSlug: string, prerenderData?: PrerenderedJournalData,
): PrerenderedJournalData | null {
  const slug = rawSlug.toLowerCase()
  const data = prerenderData ?? (typeof window !== 'undefined' ? window.__PRERENDERED_JOURNAL__ : undefined)
  return data?.slug === slug && validEntry(data.entry, slug) ? data : null
}

export async function fetchJournalEntryBySlug(rawSlug: string, signal?: AbortSignal): Promise<ResolvedJournalEntry> {
  const slug = rawSlug.toLowerCase()
  if (!slug) throw new Error('slug is required')
  const data = await fetchPageJson(`/data/journal/${encodeURIComponent(slug)}.json`, signal).catch(error => {
    if (!signal?.aborted && error instanceof PageFetchError && error.status === 404) {
      refreshedEntries.delete(slug)
      try {
        window.localStorage.removeItem(ENTRY_CACHE_PREFIX + slug)
      } catch {
        // Storage may be blocked.
      }
    }
    throw error
  })
  signal?.throwIfAborted()
  if (!validEntry(data, slug)) throw new Error(`journal entry ${slug} payload invalid`)
  refreshedEntries.set(slug, data)
  writeCache(ENTRY_CACHE_PREFIX + slug, data)
  return data
}
