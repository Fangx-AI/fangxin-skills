import { validateJournal, validateUrlValue } from './journal-data.mjs'
import { access, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = process.cwd()
const journalPath = resolve(root, 'public/data/journal-entries.json')
const resourcesPath = resolve(root, 'public/data/resources.json')
const repostsPath = resolve(root, 'public/data/reposts.json')
const skillsPath = resolve(root, 'public/data/skills.json')

function assert(condition, message) {
  if (!condition) {
    throw new Error(message)
  }
}

async function readJson(path) {
  const raw = await readFile(path, 'utf8')
  return JSON.parse(raw)
}

async function readOptionalJson(path) {
  try {
    await access(path)
  } catch {
    return null
  }
  return readJson(path)
}

function validateResources(resources) {
  assert(Array.isArray(resources), 'resources.json 必须是数组')
  assert(resources.length > 0, 'resources.json 不能为空')

  for (const [index, resource] of resources.entries()) {
    const prefix = `resources[${index}]`
    assert(resource && typeof resource === 'object', `${prefix} 必须是对象`)
    assert(typeof resource.id === 'number', `${prefix}.id 必须是数字`)
    assert(typeof resource.category === 'string' && resource.category.trim().length > 0, `${prefix}.category 必填`)
    assert(typeof resource.title === 'string' && resource.title.trim().length > 0, `${prefix}.title 必填`)
    assert(typeof resource.description === 'string', `${prefix}.description 必须是字符串`)
    assert(typeof resource.content === 'string', `${prefix}.content 必须是字符串`)
    assert(Array.isArray(resource.links), `${prefix}.links 必须是数组`)
    if (resource.image) {
      assert(typeof resource.image === 'string', `${prefix}.image 必须是字符串`)
      validateUrlValue(resource.image, `${prefix}.image`)
    }

    for (const [linkIndex, link] of resource.links.entries()) {
      const linkPrefix = `${prefix}.links[${linkIndex}]`
      assert(link && typeof link === 'object', `${linkPrefix} 必须是对象`)
      assert(typeof link.label === 'string' && link.label.trim().length > 0, `${linkPrefix}.label 必填`)
      assert(typeof link.url === 'string', `${linkPrefix}.url 必须是字符串`)
      validateUrlValue(link.url, `${linkPrefix}.url`)
      assert(link.type === 'download' || link.type === 'link', `${linkPrefix}.type 只能是 download 或 link`)
    }
  }
}

function validateReposts(reposts) {
  assert(Array.isArray(reposts), 'reposts.json 必须是数组')

  const ids = new Set()
  for (const [index, repost] of reposts.entries()) {
    const prefix = `reposts[${index}]`
    assert(repost && typeof repost === 'object', `${prefix} 必须是对象`)
    assert(typeof repost.id === 'string' && repost.id.trim().length > 0, `${prefix}.id 必填`)
    assert(!ids.has(repost.id), `${prefix}.id 不能重复`)
    ids.add(repost.id)
    assert(/^[a-z0-9-]+$/i.test(repost.id), `${prefix}.id 只能包含字母、数字和连字符`)
    assert(typeof repost.title === 'string' && repost.title.trim().length > 0, `${prefix}.title 必填`)
    assert(typeof repost.url === 'string', `${prefix}.url 必须是字符串`)
    validateUrlValue(repost.url, `${prefix}.url`)

    if (repost.source !== undefined) assert(typeof repost.source === 'string', `${prefix}.source 必须是字符串`)
    if (repost.author !== undefined) assert(typeof repost.author === 'string', `${prefix}.author 必须是字符串`)
    if (repost.note !== undefined) assert(typeof repost.note === 'string', `${prefix}.note 必须是字符串`)
    if (repost.publishedAt !== undefined) {
      assert(typeof repost.publishedAt === 'string', `${prefix}.publishedAt 必须是字符串`)
      assert(!Number.isNaN(new Date(repost.publishedAt).getTime()), `${prefix}.publishedAt 不是合法日期`)
    }
    if (repost.tags !== undefined) {
      assert(Array.isArray(repost.tags), `${prefix}.tags 必须是数组`)
      for (const [tagIndex, tag] of repost.tags.entries()) {
        assert(typeof tag === 'string' && tag.trim().length > 0, `${prefix}.tags[${tagIndex}] 必须是非空字符串`)
      }
    }
  }
}

function validateSkills(skills) {
  assert(Array.isArray(skills), 'skills.json 必须是数组')
  assert(skills.length > 0, 'skills.json 不能为空')

  const ids = new Set()
  const statuses = new Set(['public', 'personal', 'experiment', 'unavailable'])
  for (const [index, skill] of skills.entries()) {
    const prefix = `skills[${index}]`
    assert(skill && typeof skill === 'object', `${prefix} 必须是对象`)
    assert(typeof skill.id === 'string' && /^[a-z0-9-]+$/i.test(skill.id), `${prefix}.id 格式不正确`)
    assert(!ids.has(skill.id), `${prefix}.id 不能重复`)
    ids.add(skill.id)
    assert(typeof skill.name === 'string' && skill.name.trim().length > 0, `${prefix}.name 必填`)
    assert(typeof skill.description === 'string' && skill.description.trim().length > 0, `${prefix}.description 必填`)
    assert(typeof skill.category === 'string' && skill.category.trim().length > 0, `${prefix}.category 必填`)
    assert(statuses.has(skill.status), `${prefix}.status 必须是 public、personal、experiment 或 unavailable`)
    if (skill.status === 'unavailable') assert(!skill.url, prefix + ' 暂不可用时不应提供链接')
    if (skill.url !== undefined) {
      assert(typeof skill.url === 'string', `${prefix}.url 必须是字符串`)
      validateUrlValue(skill.url, `${prefix}.url`)
    }
    if (skill.status === 'public') {
      assert(typeof skill.url === 'string' && skill.url.length > 0, `${prefix} 公开 Skill 必须提供 url`)
    }
  }
}

async function main() {
  const [journalEntries, resources, reposts, skills] = await Promise.all([
    readJson(journalPath),
    readOptionalJson(resourcesPath),
    readOptionalJson(repostsPath),
    readOptionalJson(skillsPath),
  ])

  validateJournal(journalEntries)
  if (resources) validateResources(resources)
  if (reposts) validateReposts(reposts)
  if (skills) validateSkills(skills)

  const resourceText = resources ? `，${resources.length} 个历史资源` : ''
  const repostText = reposts ? `，${reposts.length} 条转载` : ''
  const skillText = skills ? `，${skills.length} 个 Skill` : ''
  console.log(`内容校验通过：${journalEntries.length} 篇实录${resourceText}${repostText}${skillText}。`)
}

main().catch((error) => {
  console.error(`内容校验失败：${error.message}`)
  process.exitCode = 1
})
