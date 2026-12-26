import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import test from 'node:test'
import { deploy, preflight, sshArgs } from './deploy.mjs'
import { readConfig, validateDeploy } from './deploy-config.mjs'
import { checkSite } from './post-deploy-check.mjs'

const temporary = t => {
  const dir = mkdtempSync(join(tmpdir(), 'site-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function write(path, body) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body)
}

function fixture(root, version) {
  const entry = { slug: 'day-72', content: '这篇文章 ' + version }
  const article = `<article><div class="prose-zh"><p>${entry.content}</p></div></article><script>window.__PRERENDERED_JOURNAL__=${JSON.stringify({ slug: entry.slug, entry })}</script>`
  const directory = '<a href="/journal/day-72">Day 72</a>'
  for (const route of ['/', '/journal', '/journal/day-72', '/skills', '/about', '/products']) {
    write(join(root, route, 'index.html'), `<!DOCTYPE html><html>
      <head><link rel="canonical" href="https://fxin.cc${route}"><meta property="og:url" content="https://fxin.cc${route}">
      <link href="/assets/styles.css"><script src="/assets/${version}.js"></script></head>
      <body data-prerendered="true">${route === '/journal' ? directory : route === '/journal/day-72' ? article : ''}</body></html>`)
  }
  write(join(root, '404.html'), 'missing')
  write(join(root, 'assets', version + '.js'), 'console.log(1)')
  write(join(root, 'assets/styles.css'), 'body {}')
  write(join(root, 'images/hero-photo.webp'), 'RIFF1234WEBPVP8 ')
  write(join(root, 'images/hero-photo.jpg'), Buffer.from([255, 216, 255, 224]))
  write(join(root, 'robots.txt'), 'Sitemap: https://fxin.cc/sitemap.xml')
  write(join(root, 'sitemap.xml'), '<urlset><url><loc>https://fxin.cc/journal/day-72</loc></url></urlset>')
  write(join(root, 'llms.txt'), '# 方鑫三个金')
  write(join(root, 'data/journal-index.json'), '[{"slug":"day-72"}]')
  write(join(root, 'data/journal/day-72.json'), JSON.stringify(entry))
  write(join(root, 'data/skills.json'), '[{"id":"example","name":"Example"}]')
}

const mime = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.txt': 'text/plain',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.xml': 'application/xml',
}
async function serve(t, root) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    let file = join(root, path, extname(path) ? '' : 'index.html')
    if (!existsSync(file)) file = join(root, 'index.html') // simulate a misleading SPA fallback
    res.setHeader('content-type', mime[extname(file)])
    res.end(readFileSync(file))
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  return 'http://127.0.0.1:' + server.address().port
}

test('shell, .env.local and .env precedence, strict target and timeout checks', t => {
  const root = temporary(t)
  write(join(root, '.env'), 'CHECK_TIMEOUT_MS=1200\nDEPLOY_REMOTE=fallback\n')
  write(join(root, '.env.local'), 'CHECK_TIMEOUT_MS=2000\nCHECK_BASE_URL="https://site.test/"\nDEPLOY_REMOTE_DIR=/srv/site/\n')
  const config = readConfig(root, { DEPLOY_REMOTE: 'author@server' })
  assert.equal(config.base, 'https://site.test')
  assert.equal(config.target, '/srv/site')
  assert.equal(config.timeout, 2000)
  assert.equal(config.remote, 'author@server')
  assert.throws(() => readConfig(root, { CHECK_TIMEOUT_MS: 'NaN' }))
  assert.throws(() => readConfig(root, { CHECK_BASE_URL: 'file:///temp' }))
  for (const remote of ['', '-option', 'host name', 'x\ny', 'bad&host']) {
    assert.throws(() => validateDeploy({ ...config, remote }))
  }
  for (const target of ['', '/', '/srv', '/srv/../prod', '/srv/a b', '/srv/site;bad', '/srv/x\ny']) {
    assert.throws(() => validateDeploy({ ...config, target }))
  }
  const args = sshArgs(config, 'probe', 0, '0'.repeat(64))
  assert.deepEqual(args.slice(-3, -1), ['--', 'author@server'])
  assert.ok(!args.at(-1).includes('sudo '))
})

test('preflight rejects missing pages, unpublished files and absent bundles', t => {
  const root = temporary(t)
  fixture(root, 'new')
  preflight(root)
  for (const path of ['assets/styles.css', 'journal/day-72/index.html', 'skills/index.html', 'llms.txt']) {
    const file = join(root, path)
    const original = readFileSync(file)
    rmSync(file)
    assert.throws(() => preflight(root), /Missing/)
    write(file, original)
  }
  write(join(root, '.env.local'), 'should not be shipped')
  assert.throws(() => preflight(root), /Unexpected/)
})

test('HTTP checks distinguish a real release from status-200 fallback pages and stale assets', async t => {
  const root = temporary(t)
  fixture(root, 'new')
  const config = { base: await serve(t, root), timeout: 5000 }
  await checkSite(config, '/assets/new.js')
  await assert.rejects(checkSite(config, '/assets/old.js'), /new JS bundle/)
  for (const path of ['assets/new.js', 'journal/day-72/index.html', 'skills/index.html', 'llms.txt', 'data/journal-index.json']) {
    const file = join(root, path)
    const original = readFileSync(file)
    rmSync(file)
    await assert.rejects(checkSite(config), /unexpected Content-Type|incorrect page metadata/)
    write(file, original)
  }
})

test('HTTP checks and preflight reject inconsistent journal releases', async t => {
  const root = temporary(t)
  fixture(root, 'new')
  const config = { base: await serve(t, root), timeout: 5000 }
  const article = 'journal/day-72/index.html'
  const data = 'data/journal/day-72.json'
  for (const [name, file, change] of [
    ['blank text', data, () => '{"slug":"day-72","content":"  "}'],
    ['changed data', data, s => s.replace('new', 'old')],
    ['changed visible text', article, s => s.replace('这篇文章 new', 'wrong')],
    ['empty article', article, s => s.replace(/<article>.*<\/article>/, '')],
    ['wrong payload slug', article, s => s.replace('"day-72"', '"day-71"')],
    ['wrong embedded content', article, s => s.replace('"这篇文章 new"', '"wrong"')],
    ['wrong link', 'journal/index.html', s => s.replace('href="/journal/day-72"', 'href="/journal/invalid"')],
    ['empty index', 'data/journal-index.json', () => '[]'],
    ['duplicate slug', 'data/journal-index.json', () => '[{"slug":"day-72"},{"slug":"day-72"}]'],
    ['extra sitemap entry', 'sitemap.xml', s => s.replace('</urlset>', '<url><loc>https://fxin.cc/journal/extra</loc></url></urlset>')],
  ]) await t.test(name, async () => {
    const path = join(root, file)
    const original = readFileSync(path, 'utf8')
    const changed = change(original)
    assert.notEqual(changed, original)
    write(path, changed)
    try {
      await assert.rejects(checkSite(config))
      assert.throws(() => preflight(root))
    } finally {
      write(path, original)
    }
  })
})

test('HTTP checks verify hero signatures, skills and the release digest even with identical JS', async t => {
  const root = temporary(t)
  fixture(root, 'new')
  const config = { base: await serve(t, root), timeout: 5000 }
  const { createHash } = await import('node:crypto')
  const hash = createHash('sha256')
  for (const file of ['data/journal-index.json', 'data/skills.json', 'sitemap.xml', 'data/journal/day-72.json']) {
    hash.update(readFileSync(join(root, file)))
  }
  const check = (digest) => checkSite(config, '/assets/new.js', digest)
  const digest = hash.digest('hex')
  await check(digest)
  await t.test('same JS but a different article release', async () => {
    const path = join(root, 'data/journal/day-72.json')
    const page = join(root, 'journal/day-72/index.html')
    for (const file of [path, page]) {
      write(file, readFileSync(file, 'utf8').replaceAll('这篇文章 new', '这篇文章 old'))
    }
    await check()
    await assert.rejects(check(digest), /digest/)
    fixture(root, 'new')
  })
  await t.test('stale data', async () => {
    write(join(root, 'data/skills.json'), '[{"name":"Old"}]')
    await assert.rejects(check(digest), /digest/)
  })
  for (const file of ['images/hero-photo.webp', 'images/hero-photo.jpg', 'data/skills.json']) {
    await t.test(file, async () => {
      fixture(root, 'new')
      write(join(root, file), file.endsWith('.json') ? '[{}]' : '<html>fallback</html>')
      await assert.rejects(check(), /hero-photo|skill/)
    })
  }
})

test('transport failure cannot leave a fixed archive behind', async t => {
  const root = temporary(t)
  fixture(root, 'new')
  await assert.rejects(deploy('deploy', { remote: 'example', target: '/srv/site', dist: root }, {
    launch: () => { throw new Error('offline') },
  }), /offline/)
  assert.ok(!existsSync(join(root, 'dist-deploy.tar.gz')))
})

// Execute the very same quoted remote command locally, never contact SSH.
const launch = (program, args, opts) => {
  assert.equal(program, 'ssh')
  return spawn('/bin/sh', ['-c', args.at(-1)], { ...opts, stdio: ['pipe', 'pipe', 'pipe'] })
}

test('Linux: filesystem probe, verified switch, manual rollback, automatic restore and lock', {
  skip: process.platform !== 'linux' && 'Requires Linux renameat2; also runs in CI',
}, async t => {
  const root = temporary(t)
  const target = join(root, 'live')
  const dist = join(root, 'dist')
  fixture(target, 'old')
  fixture(dist, 'new')
  const config = { target, dist, remote: 'example', base: await serve(t, target), timeout: 5000 }
  const current = () => readFileSync(join(target, 'index.html'), 'utf8')
  await deploy('probe', config, { launch })
  assert.match(current(), /old\.js/)
  await deploy('deploy', config, { launch })
  assert.match(current(), /new\.js/)
  assert.ok(!existsSync(join(target, 'assets/old.js')))
  const store = join(root, '.live.releases')
  await assert.rejects(deploy('rollback', config, {
    launch, verify: async () => { throw new Error('reject rollback') },
  }), /reject rollback/)
  assert.match(current(), /new\.js/)
  // A broken live bundle must not prevent switching to an intact backup.
  rmSync(join(target, 'assets/new.js'))
  await deploy('rollback', config, { launch })
  assert.match(current(), /old\.js/)
  await assert.rejects(deploy('rollback', config, { launch }), /not confirmed/)
  assert.match(current(), /old\.js/)
  const before = readdirSync(store).sort()
  await assert.rejects(deploy('deploy', config, {
    launch,
    verify: async () => {
      assert.match(current(), /new\.js/)
      await assert.rejects(deploy('rollback', config, { launch }), /not confirmed/)
      throw new Error('bad health')
    },
  }), /bad health/)
  assert.match(current(), /old\.js/)
  assert.deepEqual(readdirSync(store).sort(), before)
  if (process.getuid() !== 0) {
    chmodSync(root, 0o555)
    try {
      await assert.rejects(deploy('probe', config, { launch }), /not confirmed/)
    } finally {
      chmodSync(root, 0o700)
    }
    assert.match(current(), /old\.js/)
  }
})

test('Linux: an interrupt immediately after exchange never discards the old site', {
  skip: process.platform !== 'linux' && 'Requires Linux renameat2',
}, t => {
  for (const failRestore of [false, true]) {
    const root = temporary(t)
    fixture(join(root, 'live'), 'old')
    fixture(join(root, 'dist'), 'new')
    const result = spawnSync('python3', ['-B', '-c', String.raw`
from pathlib import Path
import shutil, sys
from scripts import release_site as release
root = Path(sys.argv[1])
site, store = root / 'live', root / 'store'
store.mkdir()
original = release.exchange
def interrupt(left, right):
    if release.entry_script(left) == '/assets/old.js':
        original(left, right)
        raise KeyboardInterrupt('after exchange')
    if sys.argv[2] == 'true':
        raise OSError('restoration interrupted')
    original(left, right)
release.exchange = interrupt
release.receive = lambda *args: shutil.copytree(root / 'dist', args[-1], dirs_exist_ok=True)
try:
    release.switch('deploy', site, store, 1, 'unused')
except (KeyboardInterrupt, OSError):
    pass
else:
    raise AssertionError('interrupt did not occur')
if sys.argv[2] == 'true':
    assert any(release.entry_script(p) == '/assets/old.js' for p in store.glob('release-*')), 'lost backup'
else:
    assert release.entry_script(site) == '/assets/old.js', 'failed to restore'
    assert not list(store.glob('release-*')), 'leaked unpublished staging directory'
`, root, String(failRestore)], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
  }
})

test('Linux: truncated uploads and loss of the confirmation channel leave the live site intact', {
  skip: process.platform !== 'linux' && 'Requires Linux renameat2',
}, async t => {
  const root = temporary(t)
  const target = join(root, 'live')
  const dist = join(root, 'dist')
  fixture(target, 'old')
  fixture(dist, 'new')
  const config = { target, dist, remote: 'example', timeout: 5000 }
  const current = () => readFileSync(join(target, 'index.html'), 'utf8')
  for (const size of [4, 16]) {
    const remote = launch('ssh', sshArgs(config, 'deploy', size, '0'.repeat(64)), {})
    const closed = once(remote, 'close')
    remote.stdin.end('test')
    assert.notEqual((await closed)[0], 0)
    assert.match(current(), /old\.js/)
  }
  let child
  await assert.rejects(deploy('deploy', config, {
    launch: (...args) => (child = launch(...args)),
    verify: async () => {
      assert.match(current(), /new\.js/)
      // Disappear without either COMMIT or ABORT, as on an SSH disconnect.
      const closed = once(child, 'close')
      child.stdin.end()
      await closed
      throw new Error('disconnected')
    },
  }), /disconnected/)
  assert.match(current(), /old\.js/)
  assert.deepEqual(readdirSync(join(root, '.live.releases')), ['lock'])
})
