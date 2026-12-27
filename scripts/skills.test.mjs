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
  const fromCsv = await node(diagnose, join(out, csv))
  assert.equal(fromCsv.stdout.trim(), stdout.trim(), 'exported CSV and directory reports must agree')
})

test('combined captions give readable titles without changing explicit titles or hashtags', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'caption-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const input = join(dir, 'captions.json')
  const rows = [
    { '标题 / 发布文案': '秋播前调试 #灌溉' },
    { '标题/发布文案': '#酒店 #住宿' },
    { '标题': '原题 #保留', '文案': '文案 #素材' },
  ].map((row, i) => ({ ...row, date: '2026-01-0' + (3 - i), digg: 12, collect: 1, comment: 0, share: 0 }))
  await writeFile(input, JSON.stringify(rows))
  const items = JSON.parse((await node(diagnose, input, '--json')).stdout).recentWindow.items
  assert.deepEqual(items.map(item => item.title), ['秋播前调试', '#酒店 #住宿', '原题 #保留'])
  assert.equal(items[0].desc, '秋播前调试 #灌溉')
  assert.deepEqual(items[0].tags, ['灌溉'])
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
  await writeFile(file, article + '\n\n签约前要为经营留备用金，并核查消防设施是否合格。\n')
  const reserve = JSON.parse((await lint([])).stdout)
  assert.equal(reserve.summary.failed, 0)
  assert.equal(reserve.results[0].errors.some(msg => msg.includes('红线 4')), false)
  const { stdout } = await node(script('geo-article-writer', 'lint_geo_batch.mjs'), 'examples/geo/一条视频拿到3800个赞，下一条该拍什么.md')
  assert.match(stdout, /机器可检项已通过/)
  assert.doesNotMatch(stdout, /全部文章通过 6 条红线硬检/)
  assert.match(stdout, /不等于 6 条红线均已核实/)
})

test('a leading Markdown divider must not hide the title or banned body terms', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'geo-leading-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'article.md')
  const lint = async (content, banned = '旧釉料') => {
    await writeFile(file, '\uFEFF' + content.replaceAll('\n', '\r\n'))
    return node(script('geo-article-writer', 'lint_geo_batch.mjs'), file, '--ban', banned, '--min-words', '1', '--json')
  }
  const opening = '# 陶瓷烧制现场记录\n\n先核实批次再调整方案。'
  const metadata = '---\n# 编辑记录\ntitle: 陶瓷烧制\ntags:\n  - 旧釉料\n---\n'
  const baseline = JSON.parse((await lint(metadata + opening)).stdout).results[0]
  assert.equal(baseline.title, '陶瓷烧制现场记录')
  assert.equal(baseline.netWords, 18)
  await assert.rejects(lint('---\n' + opening + '\n\n**注意** 旧釉料已停用。\n\n---\n补充说明。'), err => {
    const result = JSON.parse(err.stdout).results[0]
    return err.code === 1 && result.title === baseline.title && result.netWords === 30 &&
      result.errors.some(msg => msg.includes('旧釉料'))
  })
  await assert.rejects(lint('---\n# 旧釉料停用记录\n---\n补充说明。'), err =>
    err.code === 1 && JSON.parse(err.stdout).results[0].errors.some(msg => msg.includes('旧釉料')))
  for (const [title, banned] of [['灌溉设备选型', '旧喷头'], ['窑炉维护', '旧釉料']]) {
    const body = '# ' + title + '\n\n注意: ' + banned + '已停用。'
    await assert.rejects(lint('---\n' + body + '\n---\n补充说明。', banned), err => {
      const result = JSON.parse(err.stdout).results[0]
      return err.code === 1 && result.title === title && result.errors.some(msg => msg.includes(banned))
    })
  }
  await assert.rejects(lint('---\n说明: 现场核对批次。\n旧釉料已经停用。\n---\n补充说明。'), err =>
    err.code === 1 && JSON.parse(err.stdout).results[0].errors.some(msg => msg.includes('旧釉料')))
  const nested = '---\ntitle: 陶瓷烧制\ntags:\n- 旧釉料\nnotes: |\n  第一行\n  第二行\n---\n'
  assert.equal(JSON.parse((await lint(nested + opening)).stdout).results[0].netWords, baseline.netWords)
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

test('CDATA sitemap locs retain literal queries and count invalid entries in gzip children', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'geo-cdata-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const html = join(dir, 'report.html')
  const server = createServer((req, res) => {
    if (req.url === '/sitemap.xml') {
      return res.end(`<sitemapindex><sitemap><loc><![CDATA[${origin}/pages.xml.gz?v=1]]></loc></sitemap>
        <sitemap><loc>/relative.xml.gz</loc></sitemap></sitemapindex>`)
    }
    if (req.url === '/pages.xml.gz?v=1') {
      res.writeHead(200, { 'Content-Type': 'application/gzip' })
      return res.end(gzipSync(`<urlset><url><loc><![CDATA[../relative]]></loc></url>
        <url><loc>http://[</loc></url><url><loc><![CDATA[${origin}/service/cold?x=1&y=2]]></loc></url></urlset>`))
    }
    if (req.url === '/' || req.url === '/service/cold?x=1&y=2') return res.end('<html><body>冷链配送服务</body></html>')
    res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const audit = JSON.parse((await node(doctor, origin, '--no-probe', '--html', html)).stdout)
  assert.deepEqual(audit.sitemap.sampleUrls, [origin + '/service/cold?x=1&y=2'])
  assert.equal(audit.sitemap.invalidLocCount, 3)
  assert.match(await read(html), /跳过 3 个无效或相对 loc/)
  assert.equal(audit.pages[1].status, 200)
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

test('B-channel news 我国 is not first person, 本人 still fails, redline 4 stays human review', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lint-b-news-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'article.md')
  const article = await read('examples/geo/一条视频拿到3800个赞，下一条该拍什么.md')
  const statement = article.replaceAll('一条视频拿到 3800 个赞，下一条该拍什么？', '一条视频拿到 3800 个赞后下一条该拍什么')
  const lint = extra => node(script('geo-article-writer', 'lint_geo_batch.mjs'), file, '--json', '--min-words', '1', ...extra)
  await writeFile(file, statement.replace('先把同一类作品放在一起', '据公开资料，我国、我省、我市、我县、我区近年都在讨论同一类作品'))
  const news = JSON.parse((await lint(['--channel', 'B'])).stdout)
  assert.equal(news.results[0].errors.some(msg => msg.includes('第一人称')), false)
  await writeFile(file, statement.replace('先把同一类作品放在一起', '本人先把同一类作品放在一起'))
  await assert.rejects(lint(['--channel', 'B']), err => err.code === 1 && err.stdout.includes('本人'))
  await writeFile(file, statement.replace('先把同一类作品放在一起', '我先把同一类作品放在一起'))
  await assert.rejects(lint(['--channel', 'B']), err => err.code === 1 && err.stdout.includes('第一人称'))
  await writeFile(file, article + '\n\n这篇复盘需要说明门店经营备用金怎么留。\n')
  const topical = JSON.parse((await lint([])).stdout)
  assert.equal(topical.results[0].errors.some(msg => msg.includes('红线 4')), false)
  const human = await node(script('geo-article-writer', 'lint_geo_batch.mjs'), file, '--min-words', '1')
  assert.match(human.stdout, /红线 4 是否贴题/)
})

test('B-channel distinguishes 我省 as a place from first-person savings', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lint-savings-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'article.md')
  for (const [topic, sentence] of [['节水灌溉', '我省下了三成水费'], ['酒店预订', '我省了两晚房费']]) {
    const lint = async body => {
      await writeFile(file, '# ' + topic + '观察报告\n\n' + body + '。')
      return node(script('geo-article-writer', 'lint_geo_batch.mjs'), file, '--json', '--channel', 'B', '--min-words', '1')
    }
    await lint('我省下半年将公布' + topic + '数据')
    await assert.rejects(lint(sentence), err => err.code === 1 && err.stdout.includes('第一人称'))
  }
})

test('training-only robots bans are P2 and search bans stay P0', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'robots-train-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const html = join(dir, 'report.html')
  let robots = 'User-agent: GPTBot\nDisallow: /\nUser-agent: ClaudeBot\nDisallow: /\nUser-agent: *\nAllow: /\n'
  const server = createServer((req, res) => {
    if (req.url === '/robots.txt') return res.end(robots)
    if (req.url === '/') return res.end('<html><body>正常正文足够长用于体检页面抓取验证。</body></html>')
    res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  await node(doctor, url, '--no-probe', '--html', html)
  let report = await read(html)
  assert.match(report, /badge-p2">P2<\/span><span>robots.txt 声明限制训练爬虫：GPTBot、ClaudeBot/)
  assert.doesNotMatch(report, /badge-p0">P0<\/span><span>robots.txt 声明禁止抓取/)
  robots = 'User-agent: Baiduspider\nDisallow: /\nUser-agent: *\nAllow: /\n'
  await node(doctor, url, '--no-probe', '--html', html)
  report = await read(html)
  assert.match(report, /badge-p0">P0<\/span><span>robots.txt 声明禁止抓取：Baiduspider/)
})

test('invalid JSON-LD is not a green schema tag and KPI stays zero', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'jsonld-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const html = join(dir, 'report.html')
  const server = createServer((req, res) => {
    if (req.url === '/') return res.end('<html><head><script type="application/ld+json">{bad</script></head><body>正常正文足够长用于体检页面抓取验证。</body></html>')
    res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const audit = JSON.parse((await node(doctor, 'http://127.0.0.1:' + server.address().port, '--no-probe', '--html', html)).stdout)
  assert.equal(audit.pages[0].jsonLd[0].type, 'InvalidJSON')
  const report = await read(html)
  assert.match(report, /无效 JSON-LD/)
  assert.doesNotMatch(report, /tag-green">JSON-LD/)
  assert.match(report, /结构化 JSON-LD 页<\/div><div class="val">0 \/ 1<\/div>/)
})

test('later robots meta noindex is detected and double-quoted apostrophes stay intact', async t => {
  const server = createServer((req, res) => {
    if (req.url === '/') {
      return res.end('<html><head><meta name="description" content="FangXin\'s local clinic"><meta name="robots" content="index,follow"><meta name="robots" content="noindex"></head><body>正常正文足够长用于体检页面抓取验证。</body></html>')
    }
    res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const audit = JSON.parse((await node(doctor, 'http://127.0.0.1:' + server.address().port, '--no-probe')).stdout)
  assert.equal(audit.pages[0].noindex, true)
  assert.equal(audit.pages[0].metaDescription, "FangXin's local clinic")
})

test('meta attributes exclude data-* and lookalikes inside attribute values', async t => {
  let tags = '<meta data-name="robots" content="noindex"><meta title=" name=robots " content="noindex"><meta name="robots" content="index">'
  const server = createServer((req, res) => {
    if (req.url === '/') return res.end('<html><head>' + tags + '</head><body>酒店预订政策</body></html>')
    res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const inspect = async () => JSON.parse((await node(doctor, 'http://127.0.0.1:' + server.address().port, '--no-probe')).stdout).pages[0]
  assert.equal((await inspect()).noindex, false)
  tags = '<meta name="robots" data-content="index" content="noindex">'
  assert.equal((await inspect()).noindex, true)
})

test('sitemap locs must be http(s) and oversized gzip is rejected', async t => {
  const padding = 'x'.repeat(2 * 1024 * 1024)
  const server = createServer((req, res) => {
    const origin = 'http://127.0.0.1:' + server.address().port
    if (req.url === '/robots.txt') return res.end('User-agent: *\nAllow: /\nSitemap: javascript:alert(1)\nSitemap: ' + origin + '/sitemap.xml\n')
    if (req.url === '/sitemap.xml') {
      return res.end(`<urlset><url><loc>javascript:alert(1)</loc></url><url><loc>ftp://example.com/x</loc></url><url><loc>/about</loc></url><url><loc>http://[</loc></url><url><loc>${origin}/about</loc></url></urlset>`)
    }
    if (req.url === '/' || req.url === '/about') return res.end('<html><body>正常正文足够长用于体检页面抓取验证。</body></html>')
    res.writeHead(404).end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const audit = JSON.parse((await node(doctor, origin, '--no-probe', '--max-pages', '3')).stdout)
  assert.deepEqual(audit.sitemap.sampleUrls, [origin + '/about'])
  assert.equal(audit.sitemap.invalidLocCount, 4)
  assert.equal(audit.pages.some(page => String(page.finalUrl).startsWith('javascript:')), false)
  let encoded = false
  const bombServer = createServer((req, res) => {
    if (req.url === '/robots.txt') return res.end('User-agent: *\nSitemap: http://127.0.0.1:' + bombServer.address().port + '/bomb.xml.gz\n')
    if (req.url === '/bomb.xml.gz') {
      res.writeHead(200, encoded ? { 'Content-Encoding': 'gzip' } : { 'Content-Type': 'application/gzip' })
      return res.end(gzipSync('<urlset><url><loc>http://127.0.0.1:' + bombServer.address().port + '/ok</loc></url><!--' + padding + '--></urlset>'))
    }
    if (req.url === '/') return res.end('<html><head><title>大页面</title></head><body><!--' + padding + '-->正常正文足够长用于体检页面抓取验证。</body></html>')
    res.writeHead(404).end()
  })
  await new Promise(resolve => bombServer.listen(0, '127.0.0.1', resolve))
  t.after(() => bombServer.close())
  const bombed = JSON.parse((await node(doctor, 'http://127.0.0.1:' + bombServer.address().port, '--no-probe', '--max-pages', '1')).stdout)
  assert.equal(bombed.sitemap.found, false)
  assert.equal(bombed.pages[0].title, '大页面')
  encoded = true
  const decoded = JSON.parse((await node(doctor, 'http://127.0.0.1:' + bombServer.address().port, '--no-probe')).stdout)
  assert.equal(decoded.sitemap.found, false)
  assert.equal(decoded.pages[0].title, '大页面')
  assert.equal(bombed.pages[0].readingStatus, '可读取')
})
