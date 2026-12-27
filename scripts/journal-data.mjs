import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { resolveJournalEntries } from '../src/utils/journal.ts'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function isPrivateIpv4(hostname) {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return false
  const [a, b] = hostname.split('.').map(Number)
  if (a === 10) return true
  if (a === 127) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 169 && b === 254) return true
  return false
}

function isBlockedHost(hostname) {
  const lower = hostname.toLowerCase()
  return (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    isPrivateIpv4(lower)
  )
}

export function validateUrlValue(value, fieldName) {
  if (value.startsWith('/')) {
    assert(!value.startsWith('//') && !value.includes('\\') && !value.split('/').includes('..'), `${fieldName} 路径不合法`)
    return
  }

  let parsed
  try {
    parsed = new URL(value)
  } catch {
    throw new Error(`${fieldName} 不是合法 URL`)
  }

  assert(parsed.protocol === 'http:' || parsed.protocol === 'https:', `${fieldName} 只能使用 http/https`)
  assert(!isBlockedHost(parsed.hostname), `${fieldName} 不能使用 localhost 或内网地址`)
}

export function validateJournal(entries) {
  assert(Array.isArray(entries), 'journal-entries.json 必须是数组')
  assert(entries.length > 0, 'journal-entries.json 不能为空')

  for (const [index, entry] of entries.entries()) {
    const prefix = `journal[${index}]`
    assert(entry && typeof entry === 'object', `${prefix} 必须是对象`)
    assert(typeof entry.title === 'string' && entry.title.trim().length > 0, `${prefix}.title 必填`)
    assert(typeof entry.summary === 'string', `${prefix}.summary 必须是字符串`)
    assert(typeof entry.content === 'string' && entry.content.replace(/\[IMG:\d+\]/g, '').trim(),
      `${prefix}.content 必须包含图片占位符以外的正文`)
    assert(Array.isArray(entry.tags), `${prefix}.tags 必须是数组`)
    assert(entry.tags.every(tag => typeof tag === 'string' && tag.trim()), `${prefix}.tags 只能包含非空字符串`)
    for (const field of ['publishedAt', 'modifiedAt']) {
      const date = entry[field]
      if (date === undefined) continue
      assert(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && !date.startsWith('0000') &&
        !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date,
        `${prefix}.${field} 不是合法日期 (YYYY-MM-DD)`)
    }
    if (entry.modifiedAt && entry.publishedAt) {
      assert(entry.modifiedAt >= entry.publishedAt, `${prefix}.modifiedAt 早于发表日期`)
    }
    for (const field of ['sourceUrl', 'source_url']) {
      if (entry[field] !== undefined) {
        assert(typeof entry[field] === 'string' && /^https?:\/\//i.test(entry[field]), `${prefix}.${field} 不是 HTTP 地址`)
        validateUrlValue(entry[field], `${prefix}.${field}`)
      }
    }
    if (entry.cover !== undefined && entry.cover !== '') {
      assert(typeof entry.cover === 'string', `${prefix}.cover 必须是字符串`)
      validateUrlValue(entry.cover, `${prefix}.cover`)
    }
    if (entry.images !== undefined) {
      assert(Array.isArray(entry.images), `${prefix}.images 必须是数组`)
      for (const [imgIndex, imageUrl] of entry.images.entries()) {
        assert(typeof imageUrl === 'string', `${prefix}.images[${imgIndex}] 必须是字符串`)
        validateUrlValue(imageUrl, `${prefix}.images[${imgIndex}]`)
      }
    }
    for (const [, image] of entry.content.matchAll(/\[IMG:(\d+)\]/g)) {
      assert(entry.images?.[image], `${prefix} 缺少图片 IMG:${image}`)
    }
  }
  return resolveJournalEntries(entries)
}

export function readJournalEntries(source = 'public/data/journal-entries.json') {
  return validateJournal(JSON.parse(readFileSync(source, 'utf8')))
}

export async function writeAtomic(target, content) {
  const data = Buffer.from(content)
  try {
    if ((await readFile(target)).equals(data)) return
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const temp = `${target}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, data, { flag: 'wx' })
    await rename(temp, target)
  } catch (error) {
    await unlink(temp).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    throw error
  }
}
