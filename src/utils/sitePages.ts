// Shared by the static renderer and the browser after a route change.
export const sitePages = [
  { route: '/', title: '方鑫三个金｜一人公司纪实、AI 工具与 GEO 实践', description: '方鑫的一人公司实践记录：AI 工具开发、内容创作与 GEO。阅读真实项目日志，了解 Image2.fun、Fangxin Cut 与公开 Skills。' },
  { route: '/journal', title: '日志 · 方鑫三个金', description: '一人公司创业的日常记录。没有美化、没有包装，把每一天的所做、所想、所踩的坑都写下来。' },
  { route: '/skills', title: 'Skill · 方鑫三个金', description: '方鑫做过、正在使用和持续迭代的 Skill，把反复做的事写成可复用的能力。' },
  { route: '/products', title: '产品 · 方鑫三个金', description: '方鑫独立制作的产品与工具。' },
  { route: '/about', title: '联系 · 方鑫三个金', description: '与方鑫联系、交流或合作。' },
] as const

export const notFoundPage = {
  title: '页面未找到 · 方鑫三个金',
  description: '该页面不存在，请返回首页或日志目录。',
}
