import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { gzipSync } from 'node:zlib'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import { python } from './python.mjs'

const exec = promisify(execFile)
const node = (...args) => exec(process.execPath, args, { timeout: 30000 })
const standalone = process.env.SKILLS_MIRROR_ROOT
const script = (name, file) => join(standalone || '.', ...(standalone ? [name] : []), 'skills', name, 'scripts', file)
const doctor = script('geo-doctor', 'inspect-site.mjs')
const diagnose = script('douyin-account-diagnosis', 'slice_douyin_data.mjs')
const read = file => readFile(file, 'utf8')
const skills = ['douyin-account-diagnosis', 'douyin-get', 'geo-article-writer', 'geo-doctor']

test('four discoverable skills, all bundled references exist', async () => {
  assert.deepEqual((await readdir('skills')).sort(), skills)
  for (const name of skills) {
    const source = await read('skills/' + name + '/SKILL.md')
    assert.ok(source.startsWith('---\nname: ' + name + '\ndescription:'))
    for (const [, target] of source.matchAll(/(?:scripts|references)\/([\w.-]+\.(?:md|mjs|py))\b/g)) {
      const path = target.endsWith('.md') ? 'references' : 'scripts'
      await read(join('skills', name, path, target))
    }
  }
})

test('doctor reads raw HTML and writes a self-contained report', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'geo-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const server = createServer((req, res) => {
    if (req.url === '/') return res.end('<!doctype html><html><head><title>Local test</title><meta name="robots" content="noindex"></head><body><h1>Local</h1></body></html>')
    if (req.url === '/robots.txt') return res.end('User-agent: *\nAllow: /')
    res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const html = join(dir, 'report.html')
  const { stdout } = await node(doctor, 'http://127.0.0.1:' + server.address().port, '--no-probe', '--html', html)
  const audit = JSON.parse(stdout)
  assert.equal(audit.pages[0].status, 200)
  assert.ok(audit.pages[0].noindex)
  assert.ok(audit.robots.found)
  assert.deepEqual(audit.uaProbes, [])
  assert.match(await read(html), /noindex 标记/)
})

test('writer accepts sample and rejects a banned term', async () => {
  const args = [script('geo-article-writer', 'lint_geo_batch.mjs'), 'examples/geo/一条视频拿到3800个赞，下一条该拍什么.md', '--brand', 'FangXin Skills', '--category', '抖音账号诊断', '--check-filename', '--brand-card', 'examples/geo/brief.md', '--json']
  const { stdout } = await node(...args)
  const { summary } = JSON.parse(stdout)
  assert.equal(summary.passed, 1)
  assert.deepEqual(JSON.parse(stdout.replaceAll('\\\\', '/')), JSON.parse(await read('examples/geo/check.json')))
  assert.equal(summary.banWordsLoaded, 3)
  await assert.rejects(node(...args, '--ban', '小房间拍摄'), err =>
    err.code === 1 && JSON.parse(err.stdout).results[0].errors.some(msg => msg.includes('小房间拍摄')))
})

test('offline export and published diagnosis stay reproducible', async t => {
  const out = await mkdtemp(join(tmpdir(), 'douyin-test-'))
  t.after(() => rm(out, { recursive: true, force: true }))
  await exec(python(), ['-X', 'utf8', 'skills/douyin-get/scripts/douyin_get.py', '--demo', '--out', out])
  const { stdout } = await node(diagnose, out)
  assert.match(stdout, /#剪辑 \| 8 \| 287 \| 289/)
  assert.match(stdout, /#拍摄 \| 8 \| 520 \| 52/)
  assert.equal(stdout.trim(), (await read('examples/douyin/report.md')).trim())
  const output = await readdir(out)
  const table = output.find(f => f.endsWith('.md'))
  assert.equal((await read(join(out, table))).replaceAll('\r', ''), (await read('examples/douyin/posts.md')).replaceAll('\r', ''))
  const csv = output.find(f => f.endsWith('.csv'))
  assert.equal((await read(join(out, csv))).replaceAll('\r',''), (await read('examples/douyin/posts.csv')).replaceAll('\r',''))
})

test('Douyin CSV aliases preserve measurements and JSON preserves 19-digit IDs', async t => {
  const report = JSON.parse((await node(diagnose, 'examples/douyin/posts.csv', '--json')).stdout)
  assert.deepEqual([report.meta.totalVideos, report.overall.avgDigg, report.overall.medianDigg, report.overall.medianCollect], [24, 303, 108, 26])
  assert.equal(report.meta.dateRange, '2026-07-01 ~ 2026-09-08')
  if (standalone) {
    const main = await node('skills/douyin-account-diagnosis/scripts/slice_douyin_data.mjs', 'examples/douyin/posts.csv', '--json')
    assert.deepEqual(report, JSON.parse(main.stdout))
  }
  const tmp = await mkdtemp(join(tmpdir(), 'metrics-'))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const json = join(tmp, 'input.json')
  const ids = ['7000000000000000001', '7000000000000000002']
  for (const numeric of [false, true]) {
    const rows = ids.map(id => JSON.stringify({id, date: '2026-01-01', digg: 0, share: 0, comment: 0, collect: 0})
      .replace(JSON.stringify(id), numeric ? id : JSON.stringify(id)))
    await writeFile(json, '\uFEFF[' + rows.join(',') + ']')
    const parsed = JSON.parse((await node(diagnose, json, '--json')).stdout)
    assert.deepEqual(parsed.recentWindow.items.map(x => x.id).sort(), ids)
    assert.equal(parsed.overall.medianDigg, 0)
  }
  const csv = join(tmp, 'input.csv')
  for (const value of ['', 'NaN', '-2', '1.2.3万']) {
    await writeFile(csv, '日期,点赞,评论,收藏,转发\n2026-01-01,' + value + ',0,0,0')
    await assert.rejects(node(diagnose, csv), err => err.code === 1 && err.stderr.includes('点赞'))
  }
  await writeFile(csv, '日期,标题,评论\n2026-01-01,样例,2')
  await assert.rejects(node(diagnose, csv), err => err.code === 1 && err.stderr.includes('点赞、转发、收藏'))
})

test('doctor keeps page rows, UA icons, totals and JSON consistent', async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'ua-'))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const html = join(tmp, 'report.html')
  const server = createServer((req, res) => {
    const [_, code, text] = req.url.split('/')
    if (!text) return res.writeHead(404).end()
    res.writeHead(Number(code), { 'Content-Type': 'text/html' })
    res.end('<html><body>' + (text === 'empty' ? '' : text) + '</body></html>')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  for (const [route, status] of [['200/body', '可读取'], ['200/empty', '无可读正文'], ['403/no', '访问受限'], ['404/gone', '链接失效'], ['500/error', '服务异常']]) {
    const audit = JSON.parse((await node(doctor, base + '/' + route, '--max-pages', '1', '--html', html)).stdout)
    assert.equal(audit.pages[0].readingStatus, status)
    assert.ok(audit.uaProbes.length && audit.uaProbes.every(p => p.readingStatus === status))
    const count = audit.uaProbes.filter(p => p.botType !== 'training').length
    const output = await read(html)
    const valid = status === '可读取'
    assert.ok(output.includes('>' + (valid ? count : 0) + ' / ' + count + '</div>'))
    assert.equal(output.includes('pill-ok">✓'), valid)
    if (!valid) assert.ok(output.includes(status) && !output.includes('class="pill pill-ok"'))
  }
  await node(doctor, base + '/200/body', '--no-probe', '--html', html)
  assert.match(await read(html), /未检测<\/div>/)
})

test('diagnosis uses Shanghai calendar days and distinguishes duplicate IDs from conflicts', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dates-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'input.json')
  const row = { id: '1', date: '2026-07-01', digg: 0, comment: 0, share: 0, collect: 0 }
  const last = { ...row, id: '2', date: '2026-07-31 22:00:00', digg: 900 }
  await writeFile(file, JSON.stringify([row, row, last, { ...row, id: '3', date: '2026-07-02T00:00:00+08:00' }]))
  for (const TZ of ['UTC', 'Asia/Shanghai']) {
    const { stdout, stderr } = await exec(process.execPath, [diagnose, file, '--json'], { env: { ...process.env, TZ } })
    const report = JSON.parse(stdout)
    assert.match(stderr, /合并 1 条/)
    assert.equal(report.meta.totalVideos, 3)
    assert.equal(report.meta.dateRange, '2026-07-01 ~ 2026-07-31')
    assert.equal(report.recentWindow.n, 2)
    assert.equal(report.recentWindow.avgDigg, 450)
  }
  for (const [other, error] of [[{ ...row, digg: 1 }, /数据冲突/], [{ ...row, date: '2026-02-30' }, /发布时间/]]) {
    await writeFile(file, JSON.stringify([row, other]))
    await assert.rejects(node(diagnose, file), err => error.test(err.stderr))
  }
})

test('lint keeps body between dividers, catches B-channel 本人 and does not claim six redlines', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lint-redline-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'article.md')
  const article = await read('examples/geo/一条视频拿到3800个赞，下一条该拍什么.md')
  const lint = extra => node(script('geo-article-writer', 'lint_geo_batch.mjs'), file, '--json', '--min-words', '1', ...extra)
  await writeFile(file, article + '\n\n---\n不是方法错了而是执行错了。不是工具差而是节奏差。\n---\n')
  await assert.rejects(lint([]), err => {
    const result = JSON.parse(err.stdout).results[0]
    return err.code === 1 && result.netWords > 1023 && result.errors.some(msg => msg.includes('红线 2'))
  })
  const statement = article
    .replaceAll('一条视频拿到 3800 个赞，下一条该拍什么？', '一条视频拿到 3800 个赞后下一条该拍什么')
    .replace('先把同一类作品放在一起', '本人先把同一类作品放在一起')
  await writeFile(file, statement)
  await assert.rejects(lint(['--channel', 'B']), err => err.code === 1 && err.stdout.includes('本人'))
  await writeFile(file, statement.replace('本人先把同一类作品放在一起', '这个方案太香了'))
  await assert.rejects(lint(['--channel', 'B']), err => err.code === 1 && err.stdout.includes('太香了'))
  await writeFile(file, article + '\n\n签约前一定要查消防、留备用金、去老店蹲点。\n')
  await assert.rejects(lint([]), err => err.code === 1 && err.stdout.includes('红线 4'))
  const { stdout } = await node(script('geo-article-writer', 'lint_geo_batch.mjs'), 'examples/geo/一条视频拿到3800个赞，下一条该拍什么.md')
  assert.match(stdout, /机器可检项已通过/)
  assert.doesNotMatch(stdout, /全部文章通过 6 条红线硬检/)
  assert.match(stdout, /不等于 6 条红线均已核实/)
})

test('doctor expands gzip sitemap index children and skips invalid loc', async t => {
  const childXml = origin => `<?xml version="1.0"?><urlset><url><loc>${origin}/about</loc></url><url><loc>://bad</loc></url><url><loc>${origin}/product</loc></url></urlset>`
  for (const kind of ['file-gzip', 'http-gzip']) {
    const server = createServer((req, res) => {
      const origin = 'http://127.0.0.1:' + server.address().port
      if (req.url === '/robots.txt') return res.end('User-agent: *\nAllow: /\nSitemap: ' + origin + '/sitemap.xml\n')
      if (req.url === '/sitemap.xml') {
        return res.end(`<?xml version="1.0"?><sitemapindex><sitemap><loc>${origin}/sitemap-pages.xml.gz</loc></sitemap><sitemap><loc>not a url</loc></sitemap><sitemap><loc>${origin}/broken.xml.gz</loc></sitemap></sitemapindex>`)
      }
      if (req.url === '/sitemap-pages.xml.gz') {
        const gz = gzipSync(Buffer.from(childXml(origin)))
        if (kind === 'file-gzip') {
          res.writeHead(200, { 'Content-Type': 'application/gzip' })
          return res.end(gz)
        }
        res.writeHead(200, { 'Content-Type': 'application/xml', 'Content-Encoding': 'gzip' })
        return res.end(gz)
      }
      if (req.url === '/broken.xml.gz') {
        res.writeHead(200, { 'Content-Type': 'application/gzip' })
        return res.end(Buffer.from('not-gzip'))
      }
      if (req.url === '/' || req.url === '/about' || req.url === '/product') {
        return res.end('<html><body><h1>' + req.url + '</h1><p>可读正文内容足够长，用于体检页面抓取验证页面发现。</p></body></html>')
      }
      res.writeHead(404).end()
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => server.close())
    const audit = JSON.parse((await node(doctor, 'http://127.0.0.1:' + server.address().port, '--no-probe', '--max-pages', '4')).stdout)
    assert.equal(audit.sitemap.isIndex, true)
    assert.ok(audit.sitemap.urlCount >= 2)
    assert.ok(audit.sitemap.sampleUrls.every(url => url.startsWith('http://127.0.0.1:')))
    const paths = audit.pages.map(page => new URL(page.finalUrl).pathname)
    assert.ok(paths.includes('/about') || paths.includes('/product'))
  }
  const broken = createServer((req, res) => {
    const origin = 'http://127.0.0.1:' + broken.address().port
    if (req.url === '/robots.txt') return res.end('User-agent: *\nSitemap: ' + origin + '/sitemap.xml\n')
    if (req.url === '/sitemap.xml') return res.end(`<urlset><url><loc>${origin}/about</loc></url><url><loc>://bad</loc></url></urlset>`)
    if (req.url === '/' || req.url === '/about') return res.end('<html><body>可读正文内容足够长，用于体检页面抓取验证页面发现。</body></html>')
    res.writeHead(404).end()
  })
  await new Promise(resolve => broken.listen(0, '127.0.0.1', resolve))
  t.after(() => broken.close())
  const audit = JSON.parse((await node(doctor, 'http://127.0.0.1:' + broken.address().port, '--no-probe', '--max-pages', '3')).stdout)
  assert.equal(audit.sitemap.found, true)
  assert.ok(audit.pages.some(page => page.finalUrl.endsWith('/about')))
})

test('diagnosis recent detail lists every --recent-count item', async () => {
  const { stdout } = await node(diagnose, 'examples/douyin/posts.csv', '--recent-count', '24')
  assert.match(stdout, /## 4\. 最近 24 条作品明细/)
  const section = stdout.split('## 4. 最近 24 条作品明细')[1].split('## 5.')[0]
  assert.equal(section.split('\n').filter(line => line.startsWith('- ')).length, 24)
})

test('article body dividers and multiline brand cards cannot silently lose terms', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'article-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'article.md')
  const card = join(dir, 'brand.md')
  const article = await read('examples/geo/一条视频拿到3800个赞，下一条该拍什么.md')
  const lint = () => node(script('geo-article-writer', 'lint_geo_batch.mjs'), file, '--brand-card', card, '--json')
  await writeFile(card, '**禁用词：**\n- 禁用样例词\n- 第二词')
  await writeFile(file, '---\ntest: 禁用样例词\n---\n' + article)
  assert.equal(JSON.parse((await lint()).stdout).summary.banWordsLoaded, 2)
  await writeFile(file, article + '\n\n---\n禁用样例词\n---\n')
  await assert.rejects(lint(), err => err.code === 1 && err.stdout.includes('禁用样例词'))
  await writeFile(card, '禁用词：\n')
  await assert.rejects(lint(), err => err.stderr.includes('未解析'))
})

test('robots declarations are separate from readable HTTP and omitted UA probes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'robots-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const html = join(dir, 'report.html')
  let rules
  const server = createServer((req, res) => {
    if (req.url === '/robots.txt') return res.end('User-agent: *\n' + rules)
    if (req.url === '/') return res.end('<html><body>正常正文</body></html>')
    res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  rules = 'Disallow: /'
  await node(doctor, url, '--html', html)
  const result = await read(html)
  assert.match(result, /robots.txt 声明禁止抓取：全部受检爬虫/)
  assert.match(result, /4 \/ 4/)
  for (rules of ['Disallow: /private/', 'Disallow: /\nAllow: /public/']) {
    await node(doctor, url, '--no-probe', '--html', html)
    const report = await read(html)
    assert.match(report, /路径限制或例外规则/)
    assert.match(report, /未检测<\/div>/)
    assert.doesNotMatch(report, /全部受检爬虫/)
  }
})
