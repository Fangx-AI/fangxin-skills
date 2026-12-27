// Offline regression checks. Run with node --test scripts/reading.test.mjs.
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter, Routes, Route } from 'react-router-dom'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
})
const originalFetch = globalThis.fetch
after(async () => {
  delete globalThis.window
  delete globalThis.__BUILD_STAMP__
  globalThis.fetch = originalFetch
  await vite.close()
})
const cache = new Map()
const a = { slug: 'day-1', day: 1, title: 'First post', summary: 'First', tags: [], content: 'Body A' }
const b = { ...a, slug: 'day-2', day: 2, title: 'Second post', summary: 'Second', content: 'Body B' }
let instance = 0
const loader = async (stamp) => {
  globalThis.__BUILD_STAMP__ = stamp
  return vite.ssrLoadModule('/src/utils/journalLoader.ts?instance=' + ++instance)
}
let journal
const { JournalDetail } = await vite.ssrLoadModule('/src/pages/JournalDetail.tsx')

beforeEach(async () => {
  journal = await loader('first')
  cache.clear()
  globalThis.window = {
    setTimeout, clearTimeout,
    localStorage: {
      getItem: (key) => cache.get(key) ?? null,
      setItem: (key, value) => cache.set(key, value),
      removeItem: (key) => cache.delete(key),
    },
  }
  globalThis.fetch = async (url) => Response.json(url.includes('index') ? [b, a] : a)
})

test('prerender data must belong to both the route and the embedded article', () => {
  const prerenderData = { slug: a.slug, entry: a, index: [b, a] }
  const render = (entry) => renderToString(createElement(StaticRouter,
    { location: '/journal/' + entry.slug }, createElement(Routes, null, createElement(Route, {
      path: '/journal/:slug', element: createElement(JournalDetail, { prerenderData }),
    }))))
  assert.match(render(a), /Body A/)
  assert.doesNotMatch(render(b), /Body A|First post/)
  globalThis.window.__PRERENDERED_JOURNAL__ = { ...prerenderData, slug: b.slug }
  assert.equal(journal.getPrerenderedJournalData(b.slug), null)
})

test('same build can read cached data, a new build cannot reuse it', async () => {
  await journal.fetchLatestJournalIndex()
  await journal.fetchJournalEntryBySlug(a.slug)
  const sameBuild = await loader('first')
  assert.equal(sameBuild.getCachedJournalEntry(a.slug)?.content, a.content)
  assert.equal(sameBuild.getCachedJournalIndex().length, 2)
  const nextBuild = await loader('second')
  assert.equal(nextBuild.getCachedJournalEntry(a.slug), null)
  assert.deepEqual(nextBuild.getCachedJournalIndex(), [])
})

test('mixed case route uses the canonical prerender, JSON path and cache', async () => {
  const entry = { ...a, day: 72, slug: 'day-72' }
  const prerenderData = { slug: entry.slug, entry, index: [entry] }
  const html = renderToString(createElement(StaticRouter, { location: '/journal/Day-72' },
    createElement(Routes, null, createElement(Route, {
      path: '/journal/:slug', element: createElement(JournalDetail, { prerenderData }),
    }))))
  assert.match(html, /Body A/)
  globalThis.fetch = async (url) => {
    assert.match(url, /^\/data\/journal\/day-72\.json\?v=/)
    return Response.json(entry)
  }
  assert.deepEqual(await journal.fetchJournalEntryBySlug('Day-72'), entry)
  assert.deepEqual(journal.getCachedJournalEntry('DAY-72'), entry)
})

test('404 is distinguishable from unavailable server and offline errors', async () => {
  for (const status of [404, 503]) {
    globalThis.fetch = async () => new Response(null, { status })
    await assert.rejects(journal.fetchJournalEntryBySlug(a.slug), { status })
  }
  globalThis.fetch = async () => { throw new TypeError('offline') }
  await assert.rejects(journal.fetchJournalEntryBySlug(a.slug), TypeError)
})

test('404 evicts both caches while an outage retains the last verified article', async () => {
  await journal.fetchJournalEntryBySlug(a.slug)
  for (const status of [503, 404]) {
    globalThis.fetch = async () => new Response(null, { status })
    await assert.rejects(journal.fetchJournalEntryBySlug(a.slug), { status })
    const reopened = await loader('first')
    for (const context of [journal, reopened]) {
      assert.deepEqual(context.getCachedJournalEntry(a.slug), status === 404 ? null : a)
      assert.deepEqual(context.getCachedJournalEntry(a.slug, a), a)
    }
  }
})

test('hydrate from matching HTML, then prefer a successful refresh on history return', async () => {
  await journal.fetchJournalEntryBySlug(a.slug)
  await journal.fetchLatestJournalIndex()
  const reload = await loader('first')
  const html = { ...a, content: 'prerendered' }
  assert.equal(reload.getCachedJournalEntry(a.slug, html).content, html.content)
  assert.deepEqual(reload.getCachedJournalIndex([a]), [a])
  await reload.fetchJournalEntryBySlug(a.slug)
  await reload.fetchLatestJournalIndex()
  assert.equal(reload.getCachedJournalEntry(a.slug, html).content, a.content)
  assert.deepEqual(reload.getCachedJournalIndex([a]), [b, a])
})

test('wrong slug, broken article and corrupt index cannot poison the cache', async () => {
  await journal.fetchLatestJournalIndex()
  await journal.fetchJournalEntryBySlug(a.slug)
  for (const data of [b, { ...a, tags: null }, { ...a, content: {} }, { ...a, content: '' }]) {
    globalThis.fetch = async () => Response.json(data)
    await assert.rejects(journal.fetchJournalEntryBySlug(a.slug))
  }
  globalThis.fetch = async () => Response.json([null])
  await assert.rejects(journal.fetchLatestJournalIndex())
  const reload = await loader('first')
  assert.deepEqual(reload.getCachedJournalIndex(), [b, a])
  assert.deepEqual(reload.getCachedJournalEntry(a.slug), a)
})

test('legacy and mismatched cache records are ignored on a cold visit', () => {
  cache.set('fxin-journal-entry-v1:' + a.slug, JSON.stringify(a))
  cache.set('fxin-journal-index-v1', JSON.stringify([b, a]))
  assert.equal(journal.getCachedJournalEntry(a.slug), null)
  assert.deepEqual(journal.getCachedJournalIndex(), [])
  cache.set('fxin-journal-entry-v2:' + a.slug, JSON.stringify({ build: 'first', data: b }))
  cache.set('fxin-journal-index-v2', JSON.stringify({ build: 'first', data: [null] }))
  assert.equal(journal.getCachedJournalEntry(a.slug), null)
  assert.deepEqual(journal.getCachedJournalIndex(), [])
})

test('blocked storage does not prevent fetching or reading the prerender', async () => {
  Object.defineProperty(globalThis.window, 'localStorage', { get() { throw Error('denied') } })
  globalThis.window.__PRERENDERED_JOURNAL__ = { slug: a.slug, entry: a, index: [a] }
  assert.deepEqual(journal.getPrerenderedJournalData(a.slug).entry, a)
  assert.equal(journal.getCachedJournalEntry(a.slug), null)
  assert.deepEqual(await journal.fetchJournalEntryBySlug(a.slug), a)
  assert.deepEqual(await journal.fetchLatestJournalIndex(), [b, a])
})

test('a cancelled request resolving late cannot overwrite the next visit', async () => {
  for (const isList of [false, true]) {
    const load = (signal) => isList
      ? journal.fetchLatestJournalIndex(signal)
      : journal.fetchJournalEntryBySlug(a.slug, signal)
    const pending = Promise.withResolvers()
    const controller = new AbortController()
    globalThis.fetch = () => pending.promise // simulate a transport ignoring abort
    const oldRequest = load(controller.signal).catch(() => {})
    controller.abort()
    globalThis.fetch = async () => Response.json(isList ? [b, a] : a)
    await load()
    pending.resolve(Response.json(isList ? [a] : { ...a, content: 'stale' }))
    await oldRequest
    if (isList) assert.deepEqual(journal.getCachedJournalIndex(), [b, a])
    else assert.equal(journal.getCachedJournalEntry(a.slug).content, a.content)
  }
})
