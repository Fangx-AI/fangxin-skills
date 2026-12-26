#!/usr/bin/env node
/**
 * Builds a lightweight journal index + per-entry detail bundles from the
 * master `public/data/journal-entries.json` file.
 *
 * Why this exists:
 *   The master file is the single source of truth, but it grows ~4KB per new
 *   entry. After 1 year of daily journaling it is ~1.5MB; after 3 years it
 *   would be ~4.4MB and the journal list page would have to download every
 *   word of every post just to render a list of titles.
 *
 * Output:
 *   public/data/journal-index.json
 *     - Array of { day, title, summary, slug, tags, cover } — never grows
 *       past ~50KB even with 1000+ entries.
 *   public/data/journal/<slug>.json
 *     - Full entry payload, fetched lazily when the user opens a detail page
 *       or the in-list modal.
 *
 * Run as part of `npm run check:release`. Idempotent — safe to run repeatedly.
 */

import { readJournalEntries, writeAtomic } from './journal-data.mjs'
import { getDisplayJournalTitle } from '../src/utils/journal.ts'
import { buildBodyBlocks } from './journal-markdown-format.mjs'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT = path.resolve(__dirname, '..')
const DATA_DIR = path.join(ROOT, 'public', 'data')
const SOURCE = path.join(DATA_DIR, 'journal-entries.json')
const INDEX_OUT = path.join(DATA_DIR, 'journal-index.json')
const ENTRY_OUT_DIR = path.join(DATA_DIR, 'journal')

async function clearStaleDetailFiles(currentSlugs) {
  let existing
  try {
    existing = await fs.readdir(ENTRY_OUT_DIR)
  } catch (err) {
    if (err.code === 'ENOENT') return 0
    throw err
  }
  const allowed = new Set(currentSlugs.map((slug) => `${slug}.json`))
  let removed = 0
  for (const name of existing) {
    if (!name.endsWith('.json')) continue
    if (allowed.has(name)) continue
    await fs.unlink(path.join(ENTRY_OUT_DIR, name))
    removed += 1
  }
  return removed
}

function summariseSize(bytes) {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / 1024 / 1024).toFixed(2)}MB`
}

async function build() {
  const startedAt = Date.now()
  const resolved = readJournalEntries(SOURCE)
  const sourceBytes = (await fs.stat(SOURCE)).size

  // Build index payload (lightweight metadata only).
  const indexPayload = resolved.map((entry) => ({
    day: entry.day,
    title: entry.title,
    displayTitle: getDisplayJournalTitle(entry),
    summary: entry.summary,
    slug: entry.slug,
    tags: Array.isArray(entry.tags) ? entry.tags : [],
    cover: entry.cover ?? '',
    ...(entry.publishedAt ? { publishedAt: entry.publishedAt } : {}),
  }))

  // Validate every reviewed layout before replacing even the first file.
  const details = resolved.map(entry => {
    const payload = {
      day: entry.day,
      title: entry.title,
      summary: entry.summary,
      content: entry.content ?? '',
      headings: Object.fromEntries(buildBodyBlocks(entry).filter(b => b.kind === 'heading').map(b => [b.lines[0], b.level])),
      tags: Array.isArray(entry.tags) ? entry.tags : [],
      cover: entry.cover ?? '',
      images: Array.isArray(entry.images) ? entry.images : [],
      slug: entry.slug,
      ...(entry.publishedAt ? { publishedAt: entry.publishedAt } : {}),
    }
    return { slug: entry.slug, json: JSON.stringify(payload) }
  })
  await fs.mkdir(ENTRY_OUT_DIR, { recursive: true })
  let detailBytes = 0
  for (const { slug, json } of details) {
    detailBytes += Buffer.byteLength(json)
    await writeAtomic(path.join(ENTRY_OUT_DIR, `${slug}.json`), json)
  }
  await writeAtomic(INDEX_OUT, JSON.stringify(indexPayload))
  const removed = await clearStaleDetailFiles(resolved.map((e) => e.slug))

  const indexBytes = (await fs.stat(INDEX_OUT)).size
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(2)

  console.log('Journal index built:')
  console.log(`  source: ${path.relative(ROOT, SOURCE)} (${summariseSize(sourceBytes)}, ${resolved.length} entries)`)
  console.log(`  index:  ${path.relative(ROOT, INDEX_OUT)} (${summariseSize(indexBytes)})`)
  console.log(`  details: ${resolved.length} files in ${path.relative(ROOT, ENTRY_OUT_DIR)} (${summariseSize(detailBytes)} total)`)
  if (removed > 0) {
    console.log(`  removed ${removed} stale detail file(s)`)
  }
  console.log(`  elapsed: ${elapsed}s`)
}

build().catch((err) => {
  console.error('build-journal-index failed:', err.message)
  process.exit(1)
})
