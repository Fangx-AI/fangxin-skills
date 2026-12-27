import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { resolveJournalEntries, findJournalIndexBySlug } from '../src/utils/journal.ts'
import { buildReadme, sortJournalEntries } from './generate-github-docs.mjs'
import { validateJournal } from './journal-data.mjs'

const article = (day, extra = {}) => ({ day, title: '示例', content: '示例正文', summary: '', tags: [], ...extra })
const collision = ['a', 'a', 'a-2'].map((slug, i) => article(i + 1, { slug }))
const master = 'public/data/journal-entries.json'

function fixture(t, entries) {
  const parent = path.resolve('output')
  mkdirSync(parent, { recursive: true })
  const cwd = mkdtempSync(path.join(parent, 'journal-test-'))
  t.after(() => {
    assert.equal(path.dirname(cwd), parent)
    rmSync(cwd, { recursive: true, force: true })
  })
  const file = name => path.join(cwd, name)
  const read = name => readFileSync(file(name), 'utf8')
  const write = (name, value) => {
    mkdirSync(path.dirname(file(name)), { recursive: true })
    writeFileSync(file(name), value)
  }
  // Run real CLIs against a disposable tree, including scripts rooted at import.meta.url.
  cpSync('scripts', file('scripts'), { recursive: true, filter: p => !path.extname(p) || p.endsWith('.mjs') })
  cpSync('src/utils', file('src/utils'), { recursive: true })
  for (const name of ['package.json', 'add_article.cjs']) cpSync(name, file(name))
  write(master, JSON.stringify(entries))
  write('README.md', '# 标题\n\n## 最近更新\n\n## 全部文章\n\n---\n\n尾注\n')
  function run(...args) {
    const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 30000 })
    assert.ifError(result.error)
    return result
  }
  return { file, read, write, run }
}

test('duplicate days and colliding paths are rejected before suffixes can overwrite articles', () => {
  for (const entries of [
    collision, [article(5), article(5, { slug: 'another' })],
    [article('W2'), article('w2')], [article(5), article(6, { slug: 'DAY-5' })],
    [article(5, { slug: 'a' }), article(6, { slug: 'A' })],
  ]) assert.throws(() => resolveJournalEntries(entries), /duplicate|重复|冲突|不匹配/i)
})

test('invalid metadata and broken image references fail validation', t => {
  const { run, write } = fixture(t, [])
  for (const invalid of [
    { day: undefined }, { day: null }, { day: 0 }, { day: -2 }, { day: 1.5 }, { day: 'W0' }, { day: 'nope' },
    { slug: '../bad' }, { slug: 'undefined' }, { slug: 'con' }, { slug: 'day-219' },
    { publishedAt: '2026-02-29' }, { publishedAt: '2024-04-31' }, { modifiedAt: '2024-13-01' },
    { content: '  ' }, { content: '[IMG:2]', images: [] }, { tags: [null] },
  ]) {
    write(master, JSON.stringify([article(3, invalid)]))
    assert.equal(run('scripts/validate-content.mjs').status, 1, JSON.stringify(invalid))
  }
})

test('failed generation leaves all previous outputs intact', t => {
  const { run, read, write } = fixture(t, collision)
  const paths = [master, 'README.md', 'public/sitemap.xml', 'public/data/journal-index.json',
    'public/data/journal/a-2.json', 'docs/2026/a-2.md']
  for (const name of paths.slice(2)) write(name, 'original')
  const before = paths.map(read)
  for (const script of ['build-journal-index', 'generate-sitemap', 'generate-github-docs', 'add-journal-slugs']) {
    const result = run('scripts/' + script + '.mjs', '--write')
    assert.equal(result.status, 1, script)
    assert.match(result.stderr, /duplicate|重复|冲突/i)
    assert.deepEqual(paths.map(read), before)
  }
})

test('one order and slug policy for weekly recaps, historical routes and custom slugs', () => {
  const entries = [article(6), article('w1'), article(219), article(9, { slug: 'custom' })]
  const resolved = resolveJournalEntries(entries)
  assert.deepEqual(resolved.map(e => e.slug), ['day-218', 'custom', 'week-1', 'day-6'])
  assert.deepEqual(sortJournalEntries(entries).map(e => e.day), [219, 9, 'W1', 6])
  assert.equal(findJournalIndexBySlug(resolved, 'DAY-219')?.day, 219)
  assert.equal(findJournalIndexBySlug(resolved, 'w1')?.day, 'W1')
  assert.throws(() => resolveJournalEntries([article(219, { slug: 'day-219' })]))
  assert.throws(() => resolveJournalEntries([article(218), article(219)]))
  assert.doesNotMatch(buildReadme(entries), /undefined\.md/)
  assert.match(buildReadme(entries), /周报 No\.1/)
  const tie = [article(7), article('w1')]
  assert.deepEqual(resolveJournalEntries(tie), resolveJournalEntries([...tie].reverse()))
})

test('stale layout anchors do not partially update the index or Markdown', t => {
  const { run, read, write } = fixture(t, [article(26), article(25)])
  const outputs = ['public/data/journal-index.json', 'public/data/journal/day-26.json', 'docs/2026/day-26.md']
  for (const name of outputs) write(name, 'original')
  for (const script of ['build-journal-index', 'generate-github-docs']) {
    const result = run('scripts/' + script + '.mjs')
    assert.equal(result.status, 1)
    assert.match(result.stderr, /stale/i)
    for (const name of outputs) assert.equal(read(name), 'original')
  }
})

test('index, sitemap and docs agree and repeated runs produce identical bytes', t => {
  const { run, read, file } = fixture(t, [
    article(5, { publishedAt: '2024-02-29' }), article('w1'), article(8, { modifiedAt: '2026-01-02' }),
  ])
  const build = () => {
    for (const script of ['build-journal-index', 'generate-sitemap', 'generate-github-docs']) {
      const result = run('scripts/' + script + '.mjs')
      assert.equal(result.status, 0, result.stderr)
    }
    return ['public/data/journal-index.json', 'public/sitemap.xml', 'README.md'].map(read)
  }
  const first = build()
  assert.deepEqual(build(), first)
  const [index, xml, readme] = first
  const slugs = JSON.parse(index).map(e => e.slug)
  assert.deepEqual(slugs, ['day-8', 'week-1', 'day-5'])
  assert.deepEqual([...xml.matchAll(/\/journal\/([^<]+)<\/loc>/g)].map(m => m[1]), slugs)
  assert.deepEqual([...xml.matchAll(/<lastmod>(.*?)<\/lastmod>/g)].map(m => m[1]), ['2026-01-02'])
  assert.doesNotMatch(readme, /undefined\.md/)
  for (const slug of slugs) assert.ok(existsSync(file('docs/2026/' + slug + '.md')))
})

function mockArticle(title, status = 200, body = '正文', script = '') {
  const html = `<h1 id="activity-name">${title}</h1><div id="js_content">${body}</div><script>${script}</script>`
  return 'globalThis.fetch = async () => new Response(' + JSON.stringify(html) + ', {status:' + status + '})'
}

for (const slug of ['3', 'w3']) {
  test('reserve legacy short route ' + slug, () => {
    assert.throws(() => resolveJournalEntries([article(3), article('W3'), article(221, { slug })]), /冲突/)
  })
}

for (const [title, day, body, script, publishedAt] of [
  ['一人公司周报 · No.3 | 本周回顾', 'W3'],
  ['Monday 3 PM | 会议笔记'],
  ['Day 3 | 另一个来源'],
  ['Day 220 | 正文', 220, '<div>first</div><script>skip()</script><p>last</p>'],
  ['Day 220 | 日期', 220, '正文', "var ct = '1780501566';", '2026-06-03'],
  ['Day 220 | 日期', 220, '正文', 'var object = 1780501566;'],
]) {
  test('import guard ' + title + (script || ''), t => {
    const daily = article(3, title.includes('另一个来源') ? { sourceUrl: 'https://example.org/old' } : {})
    const { run, read, write } = fixture(t, [daily, article('w3'), article(220)])
    const original = read(master)
    write('fetch.mjs', mockArticle(title, 200, body, script))
    const result = run('--import', './fetch.mjs', 'add_article.cjs', 'https://example.org/new')
    if (!day) {
      assert.equal(result.status, 1)
      assert.equal(read(master), original)
      return
    }
    assert.equal(result.status, 0, result.stderr)
    const entries = JSON.parse(read(master))
    assert.deepEqual(entries[0], daily)
    const entry = entries.find(e => e.day === day)
    assert.equal(entry.publishedAt, publishedAt)
    assert.equal(entry.content, body?.includes('first') ? 'first\nlast' : '正文')
    assert.equal(entry.sourceUrl, 'https://example.org/new')
  })
}

test('journal validation requires text alongside image markers', () => {
  const images = ['https://example.org/one.jpg', 'https://example.org/two.jpg']
  const validate = content => validateJournal([article(3, { content, images })])
  assert.throws(() => validate(' \n[IMG:0]\t[IMG:1] \n'), /content/)
  assert.doesNotThrow(() => validate('[IMG:0]\n正文\n[IMG:1]'))
})

for (const [name, status, body] of [
  ['partial response', 206, '<p>first</p>'],
  ['image-only body', 200, '<img data-src="https://example.org/one.jpg">&nbsp;<br>'],
]) {
  test('import preserves the original on ' + name, t => {
    const sourceUrl = 'https://example.org/3'
    const { run, read, write } = fixture(t, [article(3, { sourceUrl })])
    const original = read(master)
    write('fetch.mjs', mockArticle('Day 3 | 标题', status, body))
    const result = run('--import', './fetch.mjs', 'add_article.cjs', sourceUrl)
    assert.equal(result.status, 1, result.stderr)
    assert.equal(read(master), original)
  })
}

test('import preserves mixed image quotes and order', t => {
  const { run, read, write } = fixture(t, [])
  const body = [
    "first<img data-src='https://example.org/one.jpg?a=1&amp;b=2'>",
    'middle<img data-src="https://example.org/two.jpg">',
    "last<img data-src = 'https://example.org/three.jpg'>",
  ].join('')
  write('fetch.mjs', mockArticle('Day 3 | 标题', 200, body))
  const result = run('--import', './fetch.mjs', 'add_article.cjs', 'https://example.org/3')
  assert.equal(result.status, 0, result.stderr)
  const [entry] = JSON.parse(read(master))
  assert.deepEqual(entry.images, [
    'https://example.org/one.jpg?a=1&b=2', 'https://example.org/two.jpg', 'https://example.org/three.jpg',
  ])
  assert.equal(entry.content, 'first\n\n[IMG:0]\n\nmiddle\n\n[IMG:1]\n\nlast\n\n[IMG:2]')
})

test('failed imports have nonzero exits and never replace the source', t => {
  const { run, read, write } = fixture(t, [article(3)])
  const original = read(master)
  for (const mock of [
    mockArticle('Day 4', 503), mockArticle('无期号'), mockArticle(''), mockArticle('Day 25'),
    mockArticle('Day 3 | Day 4'), mockArticle('No.3 | 未知栏目'), mockArticle('Day 3', 200, '<div>未闭合'),
    mockArticle('Day 4') + '\nimport fs from "node:fs/promises"; import { syncBuiltinESMExports } from "node:module"; fs.rename=async()=>{throw Error("write failed")};syncBuiltinESMExports()',
    'globalThis.fetch = async () => { throw new Error("offline") }',
    'globalThis.fetch = async () => { throw new DOMException("timeout", "TimeoutError") }',
  ]) {
    write('fetch.mjs', mock)
    const result = run('--import', './fetch.mjs', 'add_article.cjs', 'https://example.org/article')
    assert.equal(result.status, 1, mock)
    assert.equal(read(master), original)
  }
})

test('new and updated imports use a timeout and retain stable paths', t => {
  const { run, read, write, file } = fixture(t, [article(3, { slug: 'permanent', publishedAt: '2026-01-01' })])
  for (const title of ['Day 3 | 标题', 'Day 4 | 新文章', '周报 No.2 | 新周报']) {
    write('fetch.mjs', mockArticle(title) + '\nconst respond=fetch; globalThis.fetch=(url, options)=>{if (!options.signal) throw Error("no timeout"); return respond()}')
    const result = run('--import', './fetch.mjs', 'add_article.cjs', 'https://example.org/article')
    assert.equal(result.status, 0, result.stderr)
  }
  const imported = JSON.parse(read(master))
  assert.deepEqual(imported.map(e => e.slug).sort(), ['day-4', 'permanent', 'week-2'])
  assert.equal(imported.find(e => e.day === 3).publishedAt, '2026-01-01')
  assert.deepEqual(readdirSync(file('public/data')), ['journal-entries.json'])
})
