// Serve the built site's text pages only, with fxin.cc links pointing at loopback.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'

const out = resolve(process.argv[2] || 'output')
await readFile('dist/index.html')
const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0]
  if (!/^\/(?:[\w-]+\/)*[\w-]*(?:\.(?:txt|xml))?$/.test(path)) return res.writeHead(404).end()
  const suffix = path.includes('.') ? '' : '/index.html'
  try {
    const body = await readFile('dist' + path + suffix, 'utf8')
    res.setHeader('Content-Type', (suffix ? 'text/html' : path.endsWith('xml') ? 'application/xml' : 'text/plain') + '; charset=utf-8')
    res.end(body.replaceAll('https://fxin.cc', origin))
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
try {
  const { stderr } = await promisify(execFile)(process.execPath, [
    'skills/geo-doctor/scripts/inspect-site.mjs', origin, '--max-pages', '4', '--no-probe',
    '--out', resolve(out, 'snapshot.json'), '--html', resolve(out, 'geo-report.html'),
  ], { timeout: 30000 })
  console.log(stderr)
} finally {
  server.close()
}
