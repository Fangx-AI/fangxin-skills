import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { readConfig } from './deploy-config.mjs'

export function homeAssets(html) {
  return [...new Set(Array.from(html.matchAll(/(?:src|href)="(\/(?!\/)[^"?#]+\.(?:js|css|svg|png|webp|jpe?g|ico|woff2?|json|mp4))(?:\?[^"]*)?"/gi), m => m[1]))]
}

function markup(html) {
  return html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
}

export function verifyJournal(index, sitemap, journalHtml) {
  if (!Array.isArray(index) || !index.length || index.some(row =>
    typeof row?.slug !== 'string' || !/^[\w-]+$/.test(row.slug))) throw new Error('Invalid journal index')
  const slugs = new Set(index.map(row => row.slug))
  if (slugs.size !== index.length) throw new Error('Duplicate journal slug')
  const locations = [...sitemap.matchAll(/<loc>\s*https:\/\/fxin\.cc\/journal\/([^<]*)<\/loc>/g)]
  const links = [...markup(journalHtml).matchAll(/<a\b[^>]*\shref="\/journal\/([^"]*)"/g)]
  for (const [name, matches] of [['sitemap', locations], ['directory', links]]) {
    const found = new Set(matches.map(match => match[1]))
    if (matches.length !== slugs.size || found.size !== slugs.size || matches.some(match => !slugs.has(match[1]))) {
      throw new Error('Journal index and ' + name + ' do not match')
    }
  }
}

export function verifyArticle(slug, html, data) {
  if (data?.slug !== slug || typeof data.content !== 'string' || !data.content.trim()) {
    throw new Error(slug + ': missing or incorrect article')
  }
  const scripts = [...html.matchAll(/<script>window\.__PRERENDERED_JOURNAL__=([\s\S]*?)<\/script>/g)]
  const embedded = scripts.length === 1 && JSON.parse(scripts[0][1])
  if (embedded?.slug !== slug || embedded.entry?.slug !== slug || embedded.entry.content !== data.content) {
    throw new Error(slug + ': incorrect embedded article')
  }
  const article = markup(html).match(/<article\b[^>]*>([\s\S]*?)<\/article>/)?.[1]
  const body = article?.match(/<div class="prose-zh">([\s\S]*?)<\/div>/)?.[1]
  // EntryBody renders each line as a heading or paragraph and image markers as figures.
  const entities = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" }
  const visible = body?.replace(/<[^>]+>/g, '').replace(/&(?:amp|lt|gt|quot|#x27);/g, entity => entities[entity])
  const expected = data.content.replace(/\[IMG:\d+\]|\r?\n/g, '')
  if (!visible?.trim() || visible.replace(/\s/g, '') !== expected.replace(/\s/g, '')) {
    throw new Error(slug + ': missing or incorrect rendered article')
  }
}

export async function checkSite({ base, timeout }, expectedScript, expectedDigest) {
  const stamp = Date.now()
  const request = async (path, type, binary = false) => {
    const url = new URL(path, base)
    if (url.origin !== base) throw new Error('Only same-origin assets can be checked')
    url.searchParams.set('check', String(stamp))
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout), cache: 'no-store' })
    const finalUrl = new URL(response.url)
    if (response.status !== 200 || finalUrl.origin !== base ||
        (finalUrl.pathname !== path && finalUrl.pathname !== path + '/')) {
      throw new Error(`${path}: unexpected status or redirect (${response.status})`)
    }
    const mime = response.headers.get('content-type') ?? ''
    if (!type.test(mime)) throw new Error(`${path}: unexpected Content-Type ${mime}`)
    const body = await response.arrayBuffer()
    if (!body.byteLength) throw new Error(`${path}: empty response`)
    return binary ? new Uint8Array(body) : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(body)
  }
  const page = async path => {
    const html = await request(path, /text\/html/i)
    const canonical = 'https://fxin.cc' + path
    if (!html.includes(`rel="canonical" href="${canonical}"`) ||
        !html.includes(`property="og:url" content="${canonical}"`) ||
        !html.includes('data-prerendered="true"')) throw new Error(`${path}: incorrect page metadata or fallback HTML`)
    if (expectedScript && !html.includes(`src="${expectedScript}"`)) {
      throw new Error(`${path}: expected the new JS bundle ${expectedScript}`)
    }
    return html
  }

  const home = await page('/')
  const assets = homeAssets(home).filter(path => /\.(js|css)$/.test(path))
  if (!assets.some(path => path.endsWith('.js')) || !assets.some(path => path.endsWith('.css'))) {
    throw new Error('Home page is missing its application bundle or stylesheet')
  }
  await Promise.all(assets.map(async path => {
    const data = await request(path, path.endsWith('.js') ? /(?:java|ecma)script/i : /text\/css/i)
    if (/^\s*</.test(data)) throw new Error(`${path}: HTML returned instead of an asset`)
  }))

  const [indexText, robots, sitemap, llms, skillsText, journalHtml, webp, jpg] = await Promise.all([
    request('/data/journal-index.json', /application\/json/i),
    request('/robots.txt', /text\/plain/i),
    request('/sitemap.xml', /(?:text|application)\/xml/i),
    request('/llms.txt', /text\/plain/i),
    request('/data/skills.json', /application\/json/i),
    page('/journal'),
    request('/images/hero-photo.webp', /image\/webp/i, true),
    request('/images/hero-photo.jpg', /image\/jpeg/i, true),
    ...['/products', '/skills', '/about'].map(page),
  ])
  if (String.fromCharCode(...webp.slice(0, 4)) !== 'RIFF' || String.fromCharCode(...webp.slice(8, 12)) !== 'WEBP') {
    throw new Error('Invalid hero-photo.webp signature')
  }
  if (jpg[0] !== 255 || jpg[1] !== 216 || jpg[2] !== 255) throw new Error('Invalid hero-photo.jpg signature')
  const index = JSON.parse(indexText)
  const skills = JSON.parse(skillsText)
  if (!llms.includes('# 方鑫三个金') || !Array.isArray(skills) || !skills.length ||
      skills.some(skill => typeof skill?.name !== 'string' || !skill.name.trim())) throw new Error('Missing site or skill information')
  if (!/Sitemap:\s*https:\/\/fxin\.cc\/sitemap\.xml\s*$/im.test(robots)) throw new Error('Missing sitemap directive')
  verifyJournal(index, sitemap, journalHtml)
  const hash = expectedDigest === undefined ? null : createHash('sha256').update(indexText).update(skillsText).update(sitemap)
  const articles = []
  for (const slug of new Set([index[0].slug, 'day-72'])) {
    const [html, data] = await Promise.all([
      page('/journal/' + slug),
      request('/data/journal/' + slug + '.json', /application\/json/i),
    ])
    hash?.update(data)
    articles.push({ slug, html, data })
  }
  if (hash && hash.digest('hex') !== expectedDigest) throw new Error('Release digest mismatch')
  for (const { slug, html, data } of articles) verifyArticle(slug, html, JSON.parse(data))
  console.log(`Site checks passed for ${base} (${index.length} sitemap articles, ${assets.length} scripts/styles)`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkSite(readConfig()).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
