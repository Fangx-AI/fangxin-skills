import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = p => readFileSync('dist/' + p, 'utf8')
const home = read('index.html')
assert.match(home, /一人公司实践者与 AI 工具创作者/)
const schemas = [...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]))
assert.ok(schemas.some(s => s['@graph']?.some(n => n['@type'] === 'Person' && n['@id'] === 'https://fxin.cc/#person')))
const missing = read('404.html')
assert.match(missing, /这个页面好像不存在/)
assert.match(missing, /name="robots" content="noindex"/)
assert.doesNotMatch(missing, /<script/)
assert.match(read('about/index.html'), /<!--email_off--><a href="mailto:953995271@qq.com">953995271@qq.com<\/a><!--\/email_off-->/)
assert.match(read('llms.txt'), /# 方鑫三个金/)
assert.doesNotMatch(read('llms.txt'), /<html/)
for (const id of ['geo-doctor', 'douyin-account-diagnosis', 'douyin-get']) assert.ok(read('skills/index.html').includes('/skills/' + id))
const entries = JSON.parse(readFileSync('public/data/journal-entries.json', 'utf8'))
for (const entry of entries) {
  const detail = JSON.parse(read('data/journal/' + entry.slug + '.json'))
  assert.equal(detail.content, entry.content, entry.slug + ': body must stay unchanged')
  const html = read('journal/' + entry.slug + '/index.html')
  assert.match(html, /https:\/\/fxin.cc\/#person/)
  for (const [heading, level] of Object.entries(detail.headings || {})) {
    const escaped = heading.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;')
    assert.ok(html.includes('<h' + level + '>' + escaped + '</h' + level + '>'), entry.slug + ': missing heading ' + heading)
  }
}
console.log('GEO output checks passed: 404, identity, email, skills and unchanged article bodies')
