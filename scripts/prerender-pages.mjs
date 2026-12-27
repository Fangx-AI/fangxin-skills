import { getDisplayJournalTitle, JOURNAL_ALIASES } from '../src/utils/journal.ts'
import { notFoundPage, sitePages } from '../src/utils/sitePages.ts'
import { readJournalEntries } from './journal-data.mjs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const index = JSON.parse(await readFile(path.join(root, 'public/data/journal-index.json'), 'utf8'))
const skills = JSON.parse(await readFile(path.join(root, 'public/data/skills.json'), 'utf8'))
const template = await readFile(path.join(dist, 'index.html'), 'utf8')
const origin = (process.env.SITE_URL || 'https://fxin.cc').replace(/\/+$/, '')

// Reject missing, stale or colliding entries before replacing dist/index.html.
// Derive paths only from the validated master, never from an unchecked index.
const source = readJournalEntries(path.join(root, 'public/data/journal-entries.json'))
if (source.length !== index.length) throw new Error('Journal index does not match source length')
const details = new Map()
for (const [i, entry] of source.entries()) {
  const { slug, day } = entry
  if (index[i]?.slug !== slug || index[i]?.day !== day) throw new Error(`Missing or out-of-order journal entry: ${slug}`)
  const detail = JSON.parse(await readFile(path.join(root, 'public/data/journal', `${slug}.json`), 'utf8'))
  if (detail.slug !== slug || detail.day !== day || detail.content !== entry.content) {
    throw new Error(`Journal detail does not match source: ${slug}`)
  }
  details.set(slug, detail)
}
for (const [alias, target] of Object.entries(JOURNAL_ALIASES)) {
  if (details.has(alias) || !details.has(target)) throw new Error(`Invalid journal alias: ${alias} → ${target}`)
}

async function writeRoute(route, html) {
  const output = path.join(dist, route.slice(1))
  await mkdir(output, { recursive: true })
  await writeFile(path.join(output, 'index.html'), html)
  if (route !== '/') await writeFile(`${output}.html`, html)
}

function escapeAttribute(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function safeJson(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

function withPageHead(html, metadata) {
  const { title, description, url, publishedAt, entry } = metadata
  const replacements = new Set(['description', 'twitter:title', 'twitter:description'])
  const properties = new Set(['og:title', 'og:description', 'og:url', 'og:type'])
  const cleaned = html
    .replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeAttribute(title)}</title>`)
    .replace(/<meta\b[^>]*>/gi, (tag) => {
      const name = tag.match(/\bname="([^"]+)"/i)?.[1]
      const property = tag.match(/\bproperty="([^"]+)"/i)?.[1]
      return replacements.has(name) || properties.has(property) ? '' : tag
    })
    .replace(/<link\b[^>]*>/gi, (tag) => /\brel="canonical"/i.test(tag) ? '' : tag)

  const meta = [
    `<meta name="description" content="${escapeAttribute(description)}" />`,
    `<link rel="canonical" href="${escapeAttribute(url)}" />`,
    `<meta property="og:title" content="${escapeAttribute(title)}" />`,
    `<meta property="og:description" content="${escapeAttribute(description)}" />`,
    `<meta property="og:type" content="${entry ? 'article' : 'website'}" />`,
    `<meta property="og:url" content="${escapeAttribute(url)}" />`,
    `<meta name="twitter:title" content="${escapeAttribute(title)}" />`,
    `<meta name="twitter:description" content="${escapeAttribute(description)}" />`,
  ]
  meta.push(`<script type="application/ld+json">${safeJson({
    '@context': 'https://schema.org', '@graph': [
      { '@type': 'Person', '@id': origin + '/#person', name: '方鑫', alternateName: '方鑫三个金', url: origin + '/', sameAs: ['https://github.com/Fangx-AI'], email: 'mailto:953995271@qq.com' },
      { '@type': 'WebSite', '@id': origin + '/#website', name: '方鑫三个金', url: origin + '/', inLanguage: 'zh-CN', publisher: { '@id': origin + '/#person' } }
    ]
  })}</script>`)
  if (publishedAt) {
    meta.push(`<meta property="article:published_time" content="${escapeAttribute(publishedAt)}" />`)
  }
  if (entry) {
    meta.push(`<script type="application/ld+json">${safeJson({
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: getDisplayJournalTitle(entry),
      description,
      datePublished: publishedAt || undefined,
      mainEntityOfPage: url,
      author: { '@type': 'Person', '@id': origin + '/#person', name: '方鑫', url: origin + '/about' },
      image: entry.cover ? new URL(entry.cover, origin).href : undefined,
      inLanguage: 'zh-CN',
    })}</script>`)
  }
  return cleaned.replace('</head>', () => `    ${meta.join('\n    ')}\n  </head>`)
}

const vite = await createServer({
  configFile: path.join(root, 'vite.config.ts'),
  server: { middlewareMode: true, ws: false, watch: null },
  ssr: { noExternal: ['lucide-react'] },
  appType: 'custom',
  logLevel: 'error',
})

try {
  const { AppRoutes } = await vite.ssrLoadModule('/src/App.tsx')
  async function renderPage(route, metadata, data = {}) {
    let markup = renderToString(createElement(StaticRouter, { location: route },
      createElement(AppRoutes, data)))
    markup = markup.replace(/<a\b[^>]*href="mailto:953995271@qq.com"[^>]*>[\s\S]*?<\/a>/g, match => '<!--email_off-->' + match + '<!--/email_off-->')
    if (!markup.includes('<h1')) throw new Error(`Page did not render a heading: ${route}`)
    const payload = [
      data.prerenderData && `window.__PRERENDERED_JOURNAL__=${safeJson(data.prerenderData)}`,
      data.siteData && `window.__PRERENDERED_SITE_DATA__=${safeJson(data.siteData)}`,
    ].filter(Boolean).join(';')
    const html = withPageHead(template, metadata).replace('<div id="root"></div>', () =>
      `<div id="root" data-prerendered="true">${markup}</div>${payload ? `<script>${payload}</script>` : ''}`)
    if (!html.includes('data-prerendered="true"')) throw new Error('Built HTML root marker not found')
    await writeRoute(route, html)
    return html
  }

  const siteData = { '/journal': { journalIndex: index }, '/skills': { skills } }
  for (const page of sitePages) {
    const html = await renderPage(page.route, {
      title: page.title,
      description: page.description,
      url: `${origin}${page.route}`,
    }, { siteData: siteData[page.route] })
    if (page.route === '/journal') {
      for (const { slug } of index) {
        if (!html.includes(`href="/journal/${slug}"`)) throw new Error(`Missing journal link: ${slug}`)
      }
    }
    if (page.route === '/skills' && !html.includes('skill-row')) throw new Error('Skill list was not rendered')
  }
  for (const [position, item] of index.entries()) {
    const { slug } = item
    const entry = details.get(slug)
    const adjacentIndex = index.slice(Math.max(0, position - 1), position + 2)
    const prerenderData = { slug, entry, index: adjacentIndex }
    const url = `${origin}/journal/${slug}`
    const title = `${getDisplayJournalTitle(entry)} · 日志 · 方鑫三个金`
    const description = entry.summary || '一人公司日志详情页'
    const html = await renderPage(`/journal/${slug}`,
      { title, description, url, publishedAt: entry.publishedAt, entry },
      { prerenderData })
    if (!html.includes('prose-zh')) {
      throw new Error(`Journal page did not render article content: ${slug}`)
    }
  }
  for (const [alias, target] of Object.entries(JOURNAL_ALIASES)) {
    const route = `/journal/${target}`
    await writeRoute(`/journal/${alias}`, `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>文章已迁移</title>
<link rel="canonical" href="${escapeAttribute(origin + route)}">
<script>location.replace(${safeJson(route)} + location.search + location.hash)</script>
<noscript><meta http-equiv="refresh" content="0;url=${route}"></noscript>
</head><body><a href="${route}">继续阅读</a></body></html>
`)
  }
  const notFound = await renderPage('/404', { ...notFoundPage, url: origin + '/404' })
  await writeRoute('/404', notFound.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '').replace('</head>', '<meta name="robots" content="noindex" /></head>'))
  console.log(`Prerendered ${staticPages.length} site pages and ${index.length} journal articles into dist/`)
} finally {
  await vite.close()
}
