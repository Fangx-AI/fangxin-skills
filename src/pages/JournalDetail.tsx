import { createElement, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { JournalIndexEntry, ResolvedJournalEntry } from '../types/journal'
import { PageMetadata } from '../components/PageMetadata'
import { getDisplayJournalTitle } from '../utils/journal'
import { getJournalMetaLine } from '../utils/journalDates'
import {
  fetchJournalEntryBySlug,
  fetchLatestJournalIndex,
  getCachedJournalEntry,
  getCachedJournalIndex,
  getPrerenderedJournalData,
  PageFetchError,
  type PrerenderedJournalData,
} from '../utils/journalLoader'

function EntryBody({ entry }: { entry: ResolvedJournalEntry }) {
  if (!entry.content) {
    return (
      <p style={{ color: 'var(--color-text-3)' }}>内容即将更新,敬请期待。</p>
    )
  }
  return (
    <>
      {entry.content.split(/(\[IMG:\d+\]|\r?\n)/).map((part, i) => {
        const imgMatch = part.match(/^\[IMG:(\d+)\]$/)
        if (imgMatch && entry.images) {
          const imgIdx = parseInt(imgMatch[1], 10)
          const src = entry.images[imgIdx]
          if (!src) return null
          return (
            <figure key={i} className="my-8 -mx-2 sm:-mx-4">
              <img
                src={src}
                alt={`${entry.title} 配图 ${imgIdx + 1}`}
                className="w-full h-auto block"
                loading="lazy"
                referrerPolicy="no-referrer"
                style={{ borderRadius: '2px' }}
              />
            </figure>
          )
        }
        if (!part.trim()) return null
        const level = entry.headings?.[part.trim()]
        if (level && level >= 2 && level <= 6) return createElement('h' + level, { key: i }, part.trim())
        return (
          <p key={i} className="whitespace-pre-line">
            {part}
          </p>
        )
      })}
    </>
  )
}

export function JournalDetail({
  prerenderData,
}: {
  prerenderData?: PrerenderedJournalData
} = {}) {
  const { slug: rawSlug = '' } = useParams()
  const slug = rawSlug.toLowerCase()
  const initial = getPrerenderedJournalData(slug, prerenderData)
  return <Article key={slug} slug={slug} initial={initial} />
}

// A new slug gets a new state tree in the same render, before any effects run.
function Article({ slug, initial }: { slug: string; initial: PrerenderedJournalData | null }) {
  const [index, setIndex] = useState<JournalIndexEntry[]>(() => getCachedJournalIndex(initial?.index))
  const [entry, setEntry] = useState(() => getCachedJournalEntry(slug, initial?.entry))
  const [failure, setFailure] = useState<'missing' | 'unavailable' | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    fetchLatestJournalIndex(signal)
      .then((fresh) => {
        if (!signal.aborted && fresh.some(item => item.slug === slug)) setIndex(fresh)
      })
      .catch(() => {
        // Keep any existing navigation if only the index refresh failed.
      })

    fetchJournalEntryBySlug(slug, signal)
      .then((fresh) => {
        if (!signal.aborted) setEntry(fresh)
      })
      .catch((error: unknown) => {
        if (signal.aborted) return
        const missing = error instanceof PageFetchError && error.status === 404
        // A JSON 404 invalidates the browser cache. Matching HTML remains readable.
        if (missing) setEntry(initial?.entry ?? null)
        setFailure(missing ? 'missing' : 'unavailable')
      })
    return () => controller.abort()
  }, [slug, attempt, initial])

  const missing = !entry && failure === 'missing'
  const title = entry ? getDisplayJournalTitle(entry) : failure ? '加载失败' : '加载中'
  const currentIndexPos = index.findIndex(item => item.slug === slug)
  // Index is sorted newest -> oldest. So `prev` (newer) lives at index-1, `next` (older) at index+1.
  const newerEntry = currentIndexPos > 0 ? index[currentIndexPos - 1] : null
  const olderEntry =
    currentIndexPos >= 0 && currentIndexPos < index.length - 1 ? index[currentIndexPos + 1] : null

  return (
    <article className="reading-column py-10 sm:py-14 md:py-16">
      <PageMetadata
        path={`/journal/${encodeURIComponent(slug)}`}
        title={missing ? '日志未找到 · 方鑫三个金' : `${title} · 日志 · 方鑫三个金`}
        description={missing ? '未找到对应日志。' : entry?.summary || '一人公司日志详情页'}
        entry={entry}
      />
      <Link
        to="/journal"
        className="inline-block text-xs mb-8 sm:mb-10"
        style={{ color: 'var(--color-text-3)' }}
      >
        ← 返回日志列表
      </Link>

      {!entry && !failure ? (
        <div aria-busy="true" aria-live="polite">
          <div className="skeleton-line" style={{ width: '5rem', height: '0.7rem' }} />
          <div className="skeleton-line" style={{ width: '70%', height: '1.6rem', marginTop: '0.5rem' }} />
          <div style={{ marginTop: '2rem' }}>
            <div className="skeleton-line" style={{ width: '100%' }} />
            <div className="skeleton-line" style={{ width: '95%' }} />
            <div className="skeleton-line" style={{ width: '90%' }} />
          </div>
        </div>
      ) : !entry ? (
        <div className="text-center py-10">
          <p role="alert" className="text-sm mb-4" style={{ color: 'var(--color-text-2)' }}>
            {missing ? '未找到对应日志。' : '日志详情加载失败，请检查网络后重试。'}
          </p>
          <button
            type="button"
            onClick={() => { setFailure(null); setAttempt(value => value + 1) }}
            className="text-sm underline underline-offset-4"
            style={{ color: 'var(--color-text)' }}
          >
            重新加载
          </button>
        </div>
      ) : (
        <>
          <header>
            <span
              className="block text-xs mb-3"
              style={{ color: 'var(--color-text-3)', letterSpacing: '0.1em' }}
            >
              {getJournalMetaLine(entry)}
            </span>
            <h1
              className="m-0 mb-4 sm:mb-5 font-semibold leading-tight"
              style={{
                color: 'var(--color-text)',
                fontSize: 'clamp(1.5rem, 4vw, 2rem)',
              }}
            >
              {getDisplayJournalTitle(entry)}
            </h1>
            {entry.summary && (
              <p
                className="m-0 text-base sm:text-lg leading-relaxed"
                style={{ color: 'var(--color-text-2)' }}
              >
                {entry.summary}
              </p>
            )}
            {entry.tags.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 mt-5 text-xs" style={{ color: 'var(--color-text-3)' }}>
                {entry.tags.map((tag) => (
                  <span key={tag}>#{tag}</span>
                ))}
              </div>
            )}
          </header>

          <hr
            className="my-8 sm:my-10 border-0"
            style={{ borderTop: '1px solid var(--color-divider)' }}
          />

          <div className="prose-zh">
            <EntryBody entry={entry} />
          </div>

          {(newerEntry || olderEntry) && (
            <nav
              className="mt-14 sm:mt-16 pt-8 grid gap-3 sm:grid-cols-2"
              style={{ borderTop: '1px solid var(--color-divider)' }}
            >
              {newerEntry ? (
                <Link
                  to={`/journal/${newerEntry.slug}`}
                  className="block group"
                >
                  <span className="block text-xs mb-1" style={{ color: 'var(--color-text-3)' }}>← 更新一篇</span>
                  <span
                    className="block text-sm leading-snug group-hover:underline underline-offset-4"
                    style={{ color: 'var(--color-text)' }}
                  >
                    {newerEntry.displayTitle ?? getDisplayJournalTitle(newerEntry)}
                  </span>
                </Link>
              ) : (
                <span />
              )}
              {olderEntry && (
                <Link
                  to={`/journal/${olderEntry.slug}`}
                  className="block group sm:text-right"
                >
                  <span className="block text-xs mb-1" style={{ color: 'var(--color-text-3)' }}>更早一篇 →</span>
                  <span
                    className="block text-sm leading-snug group-hover:underline underline-offset-4"
                    style={{ color: 'var(--color-text)' }}
                  >
                    {olderEntry.displayTitle ?? getDisplayJournalTitle(olderEntry)}
                  </span>
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </article>
  )
}
