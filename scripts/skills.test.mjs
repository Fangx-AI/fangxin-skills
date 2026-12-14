import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'

const exec = promisify(execFile)
const node = (...args) => exec(process.execPath, args, { timeout: 30000 })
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
  const { stdout } = await node('skills/geo-doctor/scripts/inspect-site.mjs', 'http://127.0.0.1:' + server.address().port, '--no-probe', '--html', html)
  const audit = JSON.parse(stdout)
  assert.equal(audit.pages[0].status, 200)
  assert.ok(audit.pages[0].noindex)
  assert.ok(audit.robots.found)
  assert.deepEqual(audit.uaProbes, [])
  assert.match(await read(html), /noindex 标记/)
})

test('writer accepts sample and rejects a banned term', async () => {
  const args = ['skills/geo-article-writer/scripts/lint_geo_batch.mjs', 'examples/geo/一条视频拿到3800个赞，下一条该拍什么.md', '--brand', 'FangXin Skills', '--category', '抖音账号诊断', '--check-filename', '--brand-card', 'examples/geo/brief.md', '--json']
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
  const { stdout } = await node('skills/douyin-account-diagnosis/scripts/slice_douyin_data.mjs', out)
  assert.match(stdout, /#剪辑 \| 8 \| 287 \| 289/)
  assert.match(stdout, /#拍摄 \| 8 \| 520 \| 52/)
  assert.equal(stdout.trim(), (await read('examples/douyin/report.md')).trim())
  const output = await readdir(out)
  const table = output.find(f => f.endsWith('.md'))
  assert.equal((await read(join(out, table))).replaceAll('\r', ''), (await read('examples/douyin/posts.md')).replaceAll('\r', ''))
  const csv = output.find(f => f.endsWith('.csv'))
  assert.equal((await read(join(out, csv))).replaceAll('\r',''), (await read('examples/douyin/posts.csv')).replaceAll('\r',''))
})
