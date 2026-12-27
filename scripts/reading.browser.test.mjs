// Exercise the production HTML/JS, including failures that only occur during hydration.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { chromium } from 'playwright-core'
import { getDisplayJournalTitle } from '../src/utils/journal.ts'

const root = resolve(process.env.READING_DIST || 'dist')
const origin = 'http://journal.test'
const browser = await chromium.launch({ headless: true })
after(() => browser.close())
const detail = slug => JSON.parse(readFileSync(join(root, 'data/journal', slug + '.json'), 'utf8'))
const a = detail('day-229')
const b = detail('day-228')
const entryPath = item => '/data/journal/' + item.slug + '.json'
const url = item => '/journal/' + item.slug
const canonical = path => (process.env.SITE_URL || 'https://fxin.cc').replace(/\/+$/, '') + path

async function reader(t, intercept = () => {}, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 844 } })
  const errors = []
  page.setDefaultTimeout(30000)
  page.on('pageerror', error => errors.push(error.message))
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [], 'hydration or runtime error')
  })
  // Serve only this build; no real article images or third-party sites are contacted.
  await page.route('**/*', async route => {
    const { origin: requested, pathname } = new URL(route.request().url())
    if (origin !== requested) return route.abort()
    const replacement = await intercept(pathname)
    if (replacement) return route.fulfill(replacement)
    const path = resolve(root, '.' + decodeURIComponent(pathname))
    if (!path.startsWith(root + sep) && path !== root) return route.abort()
    const file = existsSync(join(path, 'index.html')) ? join(path, 'index.html') : path
    if (!existsSync(file)) return route.fulfill({ status: 404, body: 'Missing page' })
    return route.fulfill({ path: file })
  })
  return page
}
const settled = page => page.evaluate(() => new Promise(done =>
  requestAnimationFrame(() => requestAnimationFrame(() => done()))))
async function visit(page, path, request) {
  // Error handling uses the HTTP status alone. An intercepted, bodyless 404
  // can leave finished() pending indefinitely. Keep every wait under Playwright's timeout.
  const response = page.waitForResponse(async r => {
    if (new URL(r.url()).pathname !== request) return false
    if (r.ok()) await r.finished()
    return true
  })
  await page.goto(origin + path, { waitUntil: 'domcontentloaded' })
  await response
  await settled(page)
}
async function assertHead(page, item, ready) {
  const link = canonical(url(item))
  const displayTitle = getDisplayJournalTitle(item)
  if (ready) {
    await page.waitForFunction(expected => (
      document.querySelector('article h1')?.textContent?.replace(/\s/g, '') === expected.replace(/\s/g, '')
    ), displayTitle)
    await settled(page)
  }
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), link)
  assert.equal(await page.locator('meta[property="og:url"]').getAttribute('content'), link)
  const title = await page.title()
  const description = await page.locator('meta[name=description]').getAttribute('content')
  const schema = await page.locator('script[type="application/ld+json"]').allTextContents()
  const posts = schema.map(text => JSON.parse(text)).filter(obj => obj['@type'] === 'BlogPosting')
  assert.equal(posts.length, ready ? 1 : 0)
  if (ready) {
    assert.equal(title, displayTitle + ' · 日志 · 方鑫三个金')
    // The typography helper can insert spacing around Latin words after paint.
    assert.equal((await page.locator('article h1').textContent()).replace(/\s/g, ''), displayTitle.replace(/\s/g, ''))
    assert.equal(posts[0].headline, displayTitle)
    assert.equal(posts[0].mainEntityOfPage, link)
    assert.equal(description, item.summary)
  } else {
    assert.ok(!title.includes(a.title))
    assert.notEqual(description, a.summary)
    assert.equal(await page.locator('article .prose-zh').count(), 0)
  }
  for (const name of ['meta[property="og:title"]', 'meta[name="twitter:title"]']) {
    assert.equal(await page.locator(name).getAttribute('content'), title)
  }
}

test('slow navigation drops the old text, cache, canonical and article schema before the next response', async t => {
  let release
  const pending = new Promise(resolve => { release = resolve })
  const page = await reader(t, path => path === entryPath(b) ? pending : undefined)
  t.after(() => release())
  await page.addInitScript(stale => localStorage.setItem('fxin-journal-entry-v1:' + stale.slug, JSON.stringify(stale)),
    { ...b, title: 'Old version', content: 'Stale text must not flash' })
  await visit(page, url(a), entryPath(a))
  await assertHead(page, a, true)
  const loading = page.waitForRequest(req => new URL(req.url()).pathname === entryPath(b))
  await page.locator('article nav a[href="' + url(b) + '"]').click()
  await loading
  await settled(page)
  await assertHead(page, b, false)
  release()
  await page.locator('article h1').waitFor()
  await assertHead(page, b, true)
  await page.goBack()
  await page.waitForURL(origin + url(a))
  await page.locator('article h1').waitFor()
  await assertHead(page, a, true)
})

test('returning while a request is pending leaves the correct article on screen', async t => {
  let release
  const pending = new Promise(resolve => { release = resolve })
  const page = await reader(t, path => path === entryPath(b) ? pending : undefined)
  t.after(() => release())
  await visit(page, url(a), entryPath(a))
  const loading = page.waitForRequest(req => new URL(req.url()).pathname === entryPath(b))
  await page.locator('article nav a[href="' + url(b) + '"]').click()
  await loading
  await page.goBack()
  release()
  await page.waitForURL(origin + url(a))
  await page.locator('article h1').waitFor()
  await settled(page)
  await assertHead(page, a, true)
})

test('a failed refresh preserves pre-rendered article, list and skills on mobile', async t => {
  const page = await reader(t, path => path.startsWith('/data/') ? { status: 503, body: 'Unavailable' } : undefined, 390)
  await visit(page, url(a), entryPath(a))
  await assertHead(page, a, true)
  await visit(page, '/journal', '/data/journal-index.json')
  assert.ok(await page.locator('a[href="' + url(a) + '"]').count())
  await visit(page, '/skills', '/data/skills.json')
  const skills = JSON.parse(readFileSync(join(root, 'data/skills.json'), 'utf8'))
  assert.equal(await page.locator('.skill-row').count(), skills.length)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
})

test('a response for a different slug cannot replace the rendered article', async t => {
  const page = await reader(t, path => path === entryPath(a) ? { json: b } : undefined)
  await visit(page, url(a), entryPath(a))
  await assertHead(page, a, true)
})

test('without a cached article, failure is recoverable from the new URL', async t => {
  let fail = true
  const page = await reader(t, path => path === entryPath(b) && fail ? { status: 503, body: 'Unavailable' } : undefined)
  await visit(page, url(a), entryPath(a))
  await page.locator('article nav a[href="' + url(b) + '"]').click()
  await page.getByRole('alert').waitFor()
  await assertHead(page, b, false)
  fail = false
  await page.getByRole('button', { name: '重新加载' }).click()
  await page.locator('article h1').waitFor()
  await assertHead(page, b, true)
})

test('old issues use the visible heading after hydration, even when the raw title only has a number', async t => {
  const page = await reader(t)
  for (const slug of ['day-94', 'day-200']) {
    const entry = detail(slug)
    assert.notEqual(getDisplayJournalTitle(entry), entry.title)
    await visit(page, url(entry), entryPath(entry))
    await assertHead(page, entry, true)
  }
})

test('mobile navigation keeps current products, contact links and page titles in sync', async t => {
  const page = await reader(t, undefined, 390)
  await page.goto(origin + '/')
  for (const [path, label] of [['/products', '产品'], ['/about', '联系'], ['/', '方鑫三个金']]) {
    await page.getByRole('button', { name: '打开菜单' }).click()
    await page.locator('#mobile-nav a[href="' + path + '"]').click()
    await page.waitForURL(origin + path)
    await settled(page)
    const expected = readFileSync(join(root, path, 'index.html'), 'utf8').match(/<title>([^<]+)<\/title>/)[1]
    assert.ok(expected.startsWith(label))
    assert.equal(await page.title(), expected)
    assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'), expected)
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), canonical(path))
    assert.equal(await page.locator('#mobile-nav').count(), 0)
    assert.equal(await page.locator('a[href*="xiaobot.net"]').count(), 0)
    assert.doesNotMatch(await page.locator('body').innerText(), /小报童|AIGC\s*财富自由之路/)
    if (path !== '/') assert.ok(await page.locator('main a[href="https://image2.fun"]').count())
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  }
})

test('the historical issue alias works for a direct visit and client navigation', async t => {
  const page = await reader(t)
  const original = detail('day-218')
  await page.goto(origin + '/journal/day-219?from=direct#note')
  await page.waitForURL(origin + url(original) + '?from=direct#note')
  await page.locator('article h1').waitFor()
  await assertHead(page, original, true)
  await visit(page, url(a), entryPath(a))
  await page.evaluate(() => {
    history.pushState(null, '', '/journal/day-219?from=archive#note')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await page.waitForURL(origin + url(original) + '?from=archive#note')
  await page.locator('article h1').waitFor()
  await assertHead(page, original, true)
})

test('a confirmed 404 clears browser cache, but a missing JSON file cannot hide matching HTML', async t => {
  let missing = false
  const page = await reader(t, path => missing && path.startsWith('/data/journal/') ? { status: 404 } : undefined)
  await visit(page, url(a), entryPath(a))
  await page.locator('article nav a[href="' + url(b) + '"]').click()
  await page.locator('article h1').waitFor()
  await assertHead(page, b, true)
  missing = true
  await page.goBack()
  await page.waitForURL(origin + url(a))
  await assertHead(page, a, true)
  await page.locator('article nav a[href="' + url(b) + '"]').click()
  await page.getByText('未找到对应日志。', { exact: true }).waitFor()
  await assertHead(page, b, false)
  assert.equal(await page.evaluate(slug => localStorage.getItem('fxin-journal-entry-v2:' + slug), b.slug), null)
  await visit(page, url(b), entryPath(b))
  await assertHead(page, b, true)
})
