import { readJournalEntries, writeAtomic } from './journal-data.mjs'
import { resolve } from 'node:path'

const siteUrl = (process.env.SITE_URL || 'https://fxin.cc').replace(/\/+$/, '')
const entriesPath = resolve(process.cwd(), 'public/data/journal-entries.json')
const outputPath = resolve(process.cwd(), 'public/sitemap.xml')

function escapeXml(value) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function buildUrl(path, priority, changefreq) {
  return {
    loc: `${siteUrl}${path}`,
    priority,
    changefreq,
  }
}

async function main() {
  const entries = readJournalEntries(entriesPath)
  const staticUrls = [
    buildUrl('/', '1.0', 'daily'),
    buildUrl('/journal', '0.9', 'daily'),
    buildUrl('/skills', '0.8', 'weekly'),
    buildUrl('/products', '0.8', 'monthly'),
    buildUrl('/about', '0.6', 'monthly'),
  ]

  // A publication date alone says nothing about the latest revision.
  const journalUrls = entries.map(entry => ({
    ...buildUrl(`/journal/${entry.slug}`, '0.7', 'weekly'),
    lastmod: entry.modifiedAt,
  }))
  const allUrls = [...staticUrls, ...journalUrls]

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${allUrls
  .map(
    (item) => `  <url>
    <loc>${escapeXml(item.loc)}</loc>${item.lastmod ? `\n    <lastmod>${item.lastmod}</lastmod>` : ''}
    <changefreq>${item.changefreq}</changefreq>
    <priority>${item.priority}</priority>
  </url>`,
  )
  .join('\n')}
</urlset>
`

  await writeAtomic(outputPath, xml)
  console.log(`sitemap 生成完成：${allUrls.length} 条 URL -> public/sitemap.xml`)
}

main().catch((error) => {
  console.error(`sitemap 生成失败：${error.message}`)
  process.exitCode = 1
})
