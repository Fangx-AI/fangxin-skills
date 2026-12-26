#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { readConfig, validateDeploy } from './deploy-config.mjs'
import { checkSite, homeAssets, verifyArticle, verifyJournal } from './post-deploy-check.mjs'

export function preflight(root) {
  root = resolve(root)
  const check = directory => {
    if (lstatSync(directory).isSymbolicLink()) throw new Error('Links are not allowed in dist')
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || (!entry.isFile() && !entry.isDirectory())) {
        throw new Error('Unexpected file in dist: ' + entry.name)
      }
      if (entry.isDirectory()) check(join(directory, entry.name))
    }
  }
  check(root)
  const html = readFileSync(join(root, 'index.html'), 'utf8')
  const refs = homeAssets(html)
  if (!refs.some(p => p.startsWith('/assets/') && p.endsWith('.js')) ||
      !refs.some(p => p.endsWith('.css'))) throw new Error('Missing application bundle or styles')
  const index = JSON.parse(readFileSync(join(root, 'data/journal-index.json'), 'utf8'))
  if (!Array.isArray(index) || !index.length) throw new Error('Missing articles')
  for (const row of index) {
    if (!/^[a-z0-9-]+$/.test(row.slug)) throw new Error('Invalid journal slug')
    refs.push('/journal/' + row.slug + '/index.html', '/data/journal/' + row.slug + '.json')
  }
  for (const ref of refs.concat(['/skills/index.html', '/journal/index.html', '/products/index.html', '/about/index.html',
    '/sitemap.xml', '/robots.txt', '/llms.txt', '/404.html', '/data/skills.json', '/images/hero-photo.webp', '/images/hero-photo.jpg'])) {
    const file = resolve(root, '.' + ref)
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile() || !statSync(file).size) {
      throw new Error('Missing or invalid file: ' + ref)
    }
  }
  const read = name => readFileSync(join(root, name), 'utf8')
  verifyJournal(index, read('sitemap.xml'), read('journal/index.html'))
  for (const { slug } of index) {
    verifyArticle(slug, read('journal/' + slug + '/index.html'), JSON.parse(read('data/journal/' + slug + '.json')))
  }
}

async function archive(root, file) {
  preflight(root)
  execFileSync('tar', ['-czf', file, '-C', resolve(root), '.'], { windowsHide: true })
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(file)) digest.update(chunk)
  return [statSync(file).size, digest.digest('hex')]
}

// OpenSSH parses the remote command with a login shell even with shell:false.
// Only constant source code, validated paths and locally computed numbers/hashes enter it.
export function sshArgs(config, action, size, checksum) {
  validateDeploy(config)
  if (!['probe', 'deploy', 'rollback'].includes(action)) throw new Error('Invalid deployment action')
  if (!Number.isSafeInteger(size) || size < 0 || !/^[a-f0-9]{64}$/.test(checksum)) throw new Error('Invalid package metadata')
  const source = readFileSync(new URL('./release_site.py', import.meta.url), 'utf8')
  const quoted = "'" + source.replaceAll("'", "'\\''") + "'"
  const command = `python3 -I -c ${quoted} ${action} ${config.target} ${size} ${checksum}`
  return ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=15',
    '-o', 'ServerAliveCountMax=3', '--', config.remote, command]
}

export async function deploy(action, config = readConfig(), { launch = spawn, verify = checkSite } = {}) {
  validateDeploy(config)
  const temp = mkdtempSync(join(tmpdir(), 'fxin-release-'))
  const file = join(temp, 'dist.tar.gz')
  try {
    const [size, checksum] = action === 'deploy' ? await archive(config.dist, file) : [0, '0'.repeat(64)]
    const args = sshArgs(config, action, size, checksum)
    const remote = launch('ssh', args, {
      windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'], timeout: 600000,
    })
    const lines = createInterface({ input: remote.stdout })
    let error, ready = false, done = false
    const closed = new Promise(resolve => {
      remote.once('error', reason => { error = reason })
      remote.stdin.on('error', reason => { error ??= reason })
      remote.once('close', code => resolve(code))
    })
    const input = size ? createReadStream(file) : null
    input?.on('error', reason => { error = reason; remote.stdin.destroy() })
    input?.pipe(remote.stdin, { end: false })
    try {
      for await (const line of lines) {
        if (action === 'probe' && line === 'READY_FOR_DEPLOY') {
          done = true
          remote.stdin.end()
        } else if (!ready && /^READY \/assets\/[\w.-]+\.js [0-9a-f]{64}$/.test(line) && action !== 'probe') {
          ready = true
          try {
            const [, script, digest] = line.split(' ')
            await verify(config, script, digest)
            remote.stdin.end('COMMIT\n')
          } catch (reason) {
            error = reason
            remote.stdin.end('ABORT\n')
          }
        } else if (ready && line === 'COMMITTED') {
          done = true
        } else if (line.startsWith('READY ')) {
          error = new Error('Invalid release confirmation data')
          remote.stdin.end('ABORT\n')
        }
      }
    } finally {
      input?.destroy()
      remote.stdin.end()
    }
    const code = await closed
    if (error || code !== 0 || !done) {
      throw new Error(`Release not confirmed. Check the remote result before retrying. ${error?.message ?? 'ssh exit ' + code}`)
    }
    console.log(action === 'probe' ? 'Remote filesystem probe passed' : 'Release confirmed')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  deploy(process.argv[2] ?? 'deploy').catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
