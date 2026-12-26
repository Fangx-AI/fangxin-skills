import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export function python() {
  const candidates = process.env.PYTHON ? [process.env.PYTHON] : ['python3.11', 'python3', 'python']
  for (const file of candidates) {
    const probe = spawnSync(file, ['-c', 'import sys; sys.exit(sys.version_info < (3, 11))'], {
      stdio: 'ignore', windowsHide: true, timeout: 10000,
    })
    if (probe.status === 0) return file
  }
  throw new Error('Python 3.11+ is required. Set PYTHON to the interpreter path.')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = spawnSync(python(), ['-B', ...process.argv.slice(2)], {
    env: { ...process.env, PYTHONUTF8: '1' },
    stdio: 'inherit', windowsHide: true,
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
