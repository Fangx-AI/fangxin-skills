import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const script = fileURLToPath(new URL('../skills/douyin-account-diagnosis/scripts/slice_douyin_data.mjs', import.meta.url))

async function diagnose(t, rows) {
  const dir = await mkdtemp(join(tmpdir(), 'douyin-id-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const csv = join(dir, 'input.csv')
  await writeFile(csv, ['日期,视频ID,视频链接,点赞,评论,收藏,转发',
    ...rows.map(([id, url]) => ['2026-01-01', id, url, 10, 3, 2, 1].join(','))
  ].join('\r\n'))
  const { stdout } = await promisify(execFile)(process.execPath, [script, csv, '--json'])
  return JSON.parse(stdout).recentWindow.items.map(row => row.id)
}

test('Excel-rounded IDs use exact Douyin links before deduplication', async t => {
  const a = '7345678901234567891'
  const b = '7345678901234567892'
  const rows = [
    ['7.34568E+18', 'https://www.douyin.com/video/' + a + '?source=share'],
    ['7.34568E+18', 'https://www.douyin.com/video/' + b],
    ['7.34568e18', 'https://www.iesdouyin.com/share/video/' + b + '/'],
    ['7345678901234560000', 'https://www.douyin.com/video/' + a],
    [a, '']
  ]
  assert.deepEqual(await diagnose(t, rows), [a, b])
})

test('a literal ID ending in zeros cannot be replaced by an unrelated link', async t => {
  const id = '7000000000000001000'
  const other = '7345678901234567891'
  const url = 'https://www.douyin.com/video/' + other
  assert.deepEqual(await diagnose(t, [[id, url], [other, url]]), [id, other])
})

test('unrecoverable rounded IDs stay unassigned and never merge', async t => {
  const urls = ['', '', 'https://example.org/video/7345678901234567891',
    'https://douyin.com/video/734567890123456789123456',
    'https://douyin.com/video/7345678901234567891abc',
    'https://douyin.com/user/demo?next=/video/7345678901234567891']
  assert.deepEqual(await diagnose(t, urls.map(url => ['7.34568E+18', url])), urls.map(() => ''))
})
