import assert from 'node:assert/strict'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'

const entries = JSON.parse(readFileSync('public/data/journal-entries.json', 'utf8'))
const latest = Math.max(...entries.map(({ day }) => day).filter(Number.isInteger))
assert.ok(latest > 0, 'Missing numbered journal entries')
const skills = readdirSync('skills', { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
const catalog = JSON.parse(readFileSync('public/data/skills.json', 'utf8'))
const editor = catalog.find(item => item.url === 'https://github.com/Fangx-AI/fangxin-cut-skill')
assert.equal(editor?.id, 'whiteboard-viz', 'Match the editing repository’s published skill name')
for (const skill of skills) {
  const content = readFileSync(`skills/${skill}/SKILL.md`, 'utf8')
  assert.ok(content.split(/\r?\n/).includes('name: ' + skill), `Check skill name: ${skill}`)
}
const summaries = {
  'README.md': `已收录 ${entries.length} 篇，最新第 ${latest} 期`,
  'README.en.md': `${entries.length} entries, latest issue No. ${latest}`,
}
const marker = /<!-- journal-count -->.*?<!-- \/journal-count -->/g
const changes = []
for (const [file, summary] of Object.entries(summaries)) {
  const original = readFileSync(file, 'utf8')
  const commands = original.match(/npx [^\n`|]+/g) ?? []
  const cut = commands.filter(cmd => cmd.includes('Fangx-AI/fangxin-cut-skill'))
  assert.equal(cut.length, 1, `${file}: expected a single Fangxin Cut installation command`)
  assert.match(cut[0], /--skill whiteboard-viz(?:\s|$)/, `${file}: use the published SKILL.md name`)
  const listed = commands.flatMap(cmd => cmd.match(/Fangx-AI\/fangxin-skills --skill (\S+)/)?.[1] ?? [])
  assert.deepEqual(new Set(listed), new Set(skills), `${file}: check individual install commands`)
  assert.equal(original.match(marker)?.length, 1, `${file}: expected one journal count marker`)
  const updated = original.replace(marker, `<!-- journal-count -->${summary}<!-- /journal-count -->`)
  if (updated !== original) changes.push([file, updated])
}
if (process.argv.includes('--write')) {
  for (const [file, updated] of changes) writeFileSync(file, updated)
} else {
  assert.ok(!changes.length, 'Stale journal counts. Run npm run docs:github')
}
console.log(`Verified both README files, ${skills.length} bundled skills and ${entries.length} journal entries through No. ${latest}`)
