import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'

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
  await exec(process.env.PYTHON || 'python', ['skills/douyin-get/scripts/douyin_get.py', '--demo', '--out', out])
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
