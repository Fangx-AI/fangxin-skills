import { useEffect, useLayoutEffect } from 'react'
import { useLocation, useMatch } from 'react-router-dom'
import type { ResolvedJournalEntry } from '../types/journal'
import { getDisplayJournalTitle } from '../utils/journal'

// Keep the public origin baked into the prerendered page when navigating.
const origin = typeof document === 'undefined' ? 'https://fxin.cc' :
  new URL(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href || 'https://fxin.cc').origin

// Keep these in sync with the static page heads in prerender-pages.mjs.
const pages: Record<string, [string, string]> = {
  '/': ['方鑫三个金｜一人公司纪实、AI 工具与 GEO 实践', '方鑫的一人公司实践记录：AI 工具开发、内容创作与 GEO。阅读真实项目日志，了解 Image2.fun、Fangxin Cut 与公开 Skills。'],
  '/journal': ['日志 · 方鑫三个金', '一人公司创业的日常记录。没有美化、没有包装，把每一天的所做、所想、所踩的坑都写下来。'],
  '/skills': ['Skill · 方鑫三个金', '方鑫做过、正在使用和持续迭代的 Skill，把反复做的事写成可复用的能力。'],
  '/products': ['产品 · 方鑫三个金', '方鑫独立制作的产品与工具。'],
  '/about': ['联系 · 方鑫三个金', '与方鑫联系、交流或合作。'],
}

export function StaticPageMetadata() {
  const { pathname } = useLocation()
  if (useMatch('/journal/:slug')) return null
  const path = pathname.replace(/\/+$/, '') || '/'
  const [title, description] = pages[path] ?? ['页面未找到 · 方鑫三个金', '该页面不存在，请返回首页或日志目录。']
  return <PageMetadata title={title} description={description} path={path} />
}

function updateMeta(attr: 'name' | 'property', name: string, value?: string) {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${name}"]`)
  if (!value) return tag?.remove()
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute(attr, name)
    document.head.append(tag)
  }
  tag.content = value
}

export function PageMetadata({ title, description, path, entry }: {
  title: string
  description: string
  path: string
  entry?: ResolvedJournalEntry | null
}) {
  useLayoutEffect(() => {
    // Write the entire destination head before paint. Restoring a snapshot
    // on cleanup would resurrect the first prerendered article on navigation.
    const url = origin + path
    document.title = title
    updateMeta('name', 'description', description)
    updateMeta('name', 'twitter:title', title)
    updateMeta('name', 'twitter:description', description)
    updateMeta('property', 'og:title', title)
    updateMeta('property', 'og:description', description)
    updateMeta('property', 'og:url', url)
    updateMeta('property', 'og:type', entry ? 'article' : 'website')
    updateMeta('property', 'article:published_time', entry?.publishedAt)
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (!canonical) {
      canonical = document.createElement('link')
      canonical.rel = 'canonical'
      document.head.append(canonical)
    }
    canonical.href = url

    // Leave the Person/WebSite graph intact. Only the article is route-specific.
    for (const script of document.head.querySelectorAll('script[type="application/ld+json"]')) {
      if (/"@type"\s*:\s*"BlogPosting"/.test(script.textContent ?? '')) script.remove()
    }
    if (entry) {
      const post = document.createElement('script')
      post.type = 'application/ld+json'
      post.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: getDisplayJournalTitle(entry),
        description,
        datePublished: entry.publishedAt || undefined,
        mainEntityOfPage: url,
        author: { '@type': 'Person', '@id': origin + '/#person', name: '方鑫', url: origin + '/about' },
        image: entry.cover && URL.canParse(entry.cover, origin) ? new URL(entry.cover, origin).href : undefined,
        inLanguage: 'zh-CN',
      })
      document.head.append(post)
    }
  }, [title, description, path, entry])

  // Home, About and Products restore their old title during passive cleanup.
  useEffect(() => {
    document.title = title
  }, [title])
  return null
}
