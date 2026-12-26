import { JOURNAL_ALIASES } from '../src/utils/journal.ts'
import { readJournalEntries } from './journal-data.mjs'
import { verifyArticle } from './post-deploy-check.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = p => readFileSync('dist/' + p, 'utf8')
const origin = (process.env.SITE_URL || 'https://fxin.cc').replace(/\/+$/, '')
const home = read('index.html')
assert.match(home, /一人公司实践者与 AI 工具创作者/)
const schemas = [...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]))
assert.ok(schemas.some(s => s['@graph']?.some(n => n['@type'] === 'Person' && n['@id'] === origin + '/#person')))
const missing = read('404.html')
assert.equal(read('404/index.html'), missing, 'Both 404 documents must be static and noindex')
assert.ok(read('skills/index.html').includes('github.com/Fangx-AI/fangxin-cut-skill'))
assert.doesNotMatch(home + read('skills/index.html'), /Cut Director|Fangx-AI\/cut-director/)
assert.match(missing, /这个页面好像不存在/)
assert.match(missing, /name="robots" content="noindex"/)
assert.doesNotMatch(missing, /<script/)
assert.match(read('about/index.html'), /<!--email_off--><a href="mailto:953995271@qq.com">953995271@qq.com<\/a><!--\/email_off-->/)
assert.match(read('llms.txt'), /# 方鑫三个金/)
assert.doesNotMatch(read('llms.txt'), /<html/)
for (const id of ['geo-doctor', 'douyin-account-diagnosis', 'douyin-get']) assert.ok(read('skills/index.html').includes('/skills/' + id))
const entries = readJournalEntries()
const journal = read('journal/index.html')
const sitemap = read('sitemap.xml')
const mapped = [...sitemap.matchAll(/<loc>[^<]+\/journal\/([^<]+)<\/loc>/g)].map(m => m[1])
assert.deepEqual(mapped, entries.map(e => e.slug), 'Sitemap must list all canonical articles in index order')
for (const [alias, slug] of Object.entries(JOURNAL_ALIASES)) {
  for (const suffix of ['/index.html', '.html']) {
    const redirect = read('journal/' + alias + suffix)
    assert.ok(redirect.includes(`http-equiv="refresh" content="0;url=/journal/${slug}"`))
    assert.ok(redirect.includes(`rel="canonical" href="${origin}/journal/${slug}"`))
    assert.ok(redirect.includes(`href="/journal/${slug}"`))
  }
}
for (const entry of entries) {
  assert.ok(journal.includes(`href="/journal/${entry.slug}"`), entry.slug + ': missing link')
  const detail = JSON.parse(read('data/journal/' + entry.slug + '.json'))
  assert.deepEqual(detail.images, entry.images ?? [])
  assert.equal(detail.day, entry.day)
  assert.equal(detail.content, entry.content, entry.slug + ': body must stay unchanged')
  const html = read('journal/' + entry.slug + '/index.html')
  assert.equal(read('journal/' + entry.slug + '.html'), html, entry.slug + ': route variants differ')
  verifyArticle(entry.slug, html, detail)
  assert.ok(html.includes(origin + '/#person'))
  for (const [heading, level] of Object.entries(detail.headings || {})) {
    const escaped = heading.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;')
    assert.ok(html.includes('<h' + level + '>' + escaped + '</h' + level + '>'), entry.slug + ': missing heading ' + heading)
  }
}
console.log('GEO output checks passed: 404, identity, email, skills and unchanged article bodies')
