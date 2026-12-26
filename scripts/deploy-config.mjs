import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

// Never apply arbitrary file entries to process.env or to the SSH child.
export function readConfig(dir = process.cwd(), env = process.env) {
  const values = {}
  for (const file of ['.env', '.env.local']) {
    const path = join(dir, file)
    if (existsSync(path)) Object.assign(values, parseEnv(readFileSync(path, 'utf8')))
  }
  const get = (name, fallback) => env[name] ?? values[name] ?? fallback
  const base = new URL(get('CHECK_BASE_URL', 'https://fxin.cc'))
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password ||
      base.search || base.hash || base.pathname !== '/') {
    throw new Error('CHECK_BASE_URL must be an HTTP(S) origin')
  }
  const timeout = Number(get('CHECK_TIMEOUT_MS', 12000))
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 60000) {
    throw new Error('CHECK_TIMEOUT_MS must be an integer from 1 to 60000')
  }
  return {
    base: base.origin, timeout,
    remote: get('DEPLOY_REMOTE', ''),
    target: get('DEPLOY_REMOTE_DIR', '').replace(/\/+$/, ''),
    dist: get('DEPLOY_LOCAL_DIST', 'dist'),
  }
}

export function validateDeploy({ remote, target }) {
  if (!/^(?:[a-zA-Z0-9_][\w.-]*@)?[a-zA-Z0-9][\w.-]*$/.test(remote)) {
    throw new Error('Expected DEPLOY_REMOTE to be a host or user@host (use an SSH alias for custom ports)')
  }
  // This argument also goes through the remote login shell. No whitespace,
  // shell syntax, relative paths, dot segments, or top-level destinations.
  if (!/^\/(?:[\w-][\w.-]*\/)+[\w-][\w.-]*$/.test(target)) {
    throw new Error('Expected DEPLOY_REMOTE_DIR to be an absolute site directory such as /srv/www/site')
  }
}
