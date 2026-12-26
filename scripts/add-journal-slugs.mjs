import { readFile } from 'node:fs/promises'
import { validateJournal, writeAtomic } from './journal-data.mjs'
import { resolveJournalIdentity } from '../src/utils/journal.ts'

const shouldWrite = process.argv.includes('--write')
const filePath = 'public/data/journal-entries.json'

async function main() {
  const entries = JSON.parse(await readFile(filePath, 'utf8'))
  validateJournal(entries)
  // Preserve the source order when filling in missing permalinks.
  const withSlugs = entries.map(entry => ({ ...entry, ...resolveJournalIdentity(entry) }))
  const addedCount = withSlugs.reduce((count, entry, index) => {
    return entries[index]?.slug ? count : count + 1
  }, 0)

  if (!shouldWrite) {
    console.log(`预览模式：共 ${entries.length} 条，新增 slug ${addedCount} 条。`)
    console.log('示例（前 5 条）：')
    withSlugs.slice(0, 5).forEach((entry, index) => {
      console.log(`${index + 1}. day=${entry.day} slug=${entry.slug}`)
    })
    console.log('如需写入，请执行：npm run content:add-slugs -- --write')
    return
  }

  await writeAtomic(filePath, JSON.stringify(withSlugs))
  console.log(`写入完成：${entries.length} 条记录，补充 slug ${addedCount} 条。`)
}

main().catch((error) => {
  console.error(`执行失败：${error.message}`)
  process.exitCode = 1
})
