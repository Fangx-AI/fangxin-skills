# 项目交接手册

本文档面向接手本项目的技术维护者。目标是让新维护者能够独立理解项目结构、更新内容、修改前端、完成发布，并能在常见故障发生时快速定位问题。

## 1. 项目一句话说明

这是 `fxin.cc` 的一人公司纪实公开档案站。

项目不是传统后端博客，也不是纯 Markdown 静态站。它的核心形态是：

1. 以 `public/data/journal-entries.json` 作为日志内容主数据源。
2. 通过脚本生成日志列表索引、单篇详情 JSON、GitHub Markdown、README 和 sitemap。
3. 前端使用 Vite + React + TypeScript 渲染页面。
4. 正式站由 Cloudflare Pages 托管。另有一套可选的 Linux 静态站部署工具。

维护时要优先保护两件事：

- 内容资产的完整性：历史日志不要被误删、误改或改写语气。
- 生成链路的一致性：源数据、详情 JSON、README、Markdown 文档和 sitemap 不要漂移。

## 2. 当前线上形态和核心页面

线上域名：

- `https://fxin.cc`

核心页面：

- `/`：首页，个人叙述和站点入口。
- `/journal`：日志列表页。
- `/journal/:slug`：日志详情页，例如 `/journal/day-103`。
- `/products`：产品页。
- `/skills`：技能列表和安装入口。
- `/about`：联系页。

当前公开网站已经隐藏历史资源页。旧文档里可能还会出现 `/resources`、弹窗预览、资源卡片等描述，这些属于历史遗留，不代表当前前端形态。

## 3. 技术栈和运行环境

主要技术：

- Vite
- React 19
- TypeScript
- React Router
- Tailwind CSS v4
- lucide-react
- sharp
- Node.js 脚本

推荐运行环境：

- Node.js 22
- npm

完整校验另需 Python 3.11+ 和 Chromium 无头浏览器，安装步骤见第 10 节。

首次安装：

```bash
npm ci
```

本地开发：

```bash
npm run dev
```

生产构建：

```bash
npm run build
```

本地预览生产构建：

```bash
npm run preview
```

## 4. 目录结构

高频维护目录：

```text
.
├── src/
│   ├── App.tsx
│   ├── main.tsx
│   ├── index.css
│   ├── pages/
│   ├── components/
│   ├── utils/
│   ├── types/
│   └── rum.ts
├── public/
│   ├── data/
│   │   ├── journal-entries.json
│   │   ├── journal-index.json
│   │   └── journal/
│   ├── images/
│   ├── js/
│   ├── robots.txt
│   └── sitemap.xml
├── docs/
│   ├── 2026/
│   ├── assets/
│   └── *.md
├── scripts/
├── .github/
├── package.json
├── vite.config.ts
└── index.html
```

关键目录说明：

- `src/`：React 前端源码。
- `src/pages/`：页面组件。
- `src/components/`：站点级组件。
- `src/utils/`：日志 slug、标题清洗、数据加载等工具函数。
- `public/data/journal-entries.json`：日志主数据源，最重要。
- `public/data/journal-index.json`：生成物，日志列表页使用。
- `public/data/journal/*.json`：生成物，日志详情页懒加载使用。
- `docs/2026/*.md`：生成物，用于 GitHub 阅读和公开档案。
- `docs/assets/`：GitHub Markdown 中引用的本地图片资源。
- `scripts/`：内容生成、校验、部署、SEO 等自动化脚本。
- `.github/`：CI、Issue 模板、PR 模板。

## 5. 数据模型和内容生成链路

### 5.1 主数据源

日志主数据源是：

```text
public/data/journal-entries.json
```

每篇日志对象大致结构：

```json
{
  "day": 103,
  "slug": "day-103",
  "title": "方鑫一人公司日报 No.103 | 微信读书 Skill | AI 中转站 100 问与系统学习",
  "summary": "一句话摘要",
  "content": "正文内容，可包含 [IMG:0]",
  "tags": ["AI", "工具", "学习"],
  "cover": "/images/og-cover.png",
  "images": ["/images/hero-photo.jpg"]
}
```

字段约定详见：

```text
docs/content-schema.md
```

维护原则：

- `slug` 一旦发布，不要随意修改。外部链接、sitemap、搜索收录都依赖它。
- `day` 可以是数字，也可以是周报标识，例如 `W10`。
- `content` 中的 `[IMG:N]` 会在前端渲染时替换为 `images[N]`。
- `tags` 必须是数组。
- 图片 URL 允许 `http/https` 或站内相对路径，不允许 localhost、内网地址、本机路径。

### 5.2 生成物

以下文件由脚本生成，不应该手工长期维护：

```text
public/data/journal-index.json
public/data/journal/*.json
docs/2026/*.md
docs/assets/*
README.md
public/sitemap.xml
```

可以临时查看或排查它们，但正式修改应回到源数据或生成脚本。

### 5.3 生成链路

源数据到网站运行数据：

```text
public/data/journal-entries.json
  └── npm run build:journal-index
      ├── public/data/journal-index.json
      └── public/data/journal/<slug>.json
```

源数据到 GitHub 文档：

```text
public/data/journal-entries.json
  └── npm run docs:github
      ├── docs/2026/<slug>.md
      ├── docs/assets/<slug>/image-N.*
      ├── README.md
      └── README.en.md（仅篇数与最新期号）
```

源数据到搜索引擎 sitemap：

```text
public/data/journal-entries.json
  └── npm run sitemap:generate
      └── public/sitemap.xml
```

生产构建前的 `prebuild` 会自动执行：

```bash
npm run build:journal-index
npm run sitemap:generate
```

图片优化在 Vite 打包后针对 `dist/` 执行。`npm run build` 会更新部分生成物。构建后要检查 git diff，确认生成结果符合预期。

## 6. 常用开发命令

安装依赖：

```bash
npm ci
```

启动开发服务器：

```bash
npm run dev
```

内容结构校验：

```bash
npm run validate:content
```

生成日志索引和详情 JSON：

```bash
npm run build:journal-index
```

生成 GitHub Markdown 和 README：

```bash
npm run docs:github
```

测试 GitHub 文档生成逻辑：

```bash
npm run test:github-docs
```

生成 sitemap：

```bash
npm run sitemap:generate
```

优化 `public/images` 下的图片：

```bash
npm run optimize:images
```

检查外链：

```bash
npm run check:links
```

严格模式检查外链，失败时退出非零：

```bash
npm run check:links -- --strict
```

Lint：

```bash
npm run lint
```

类型检查：

```bash
npm run typecheck
```

完整发布前检查：

```bash
npm run check:release
```

远端探测、正式发布、独立 HTTP 检查和回退见第 9 节。

## 7. 新增或修改日志的标准流程

### 7.1 修改已有日志

1. 修改 `public/data/journal-entries.json` 中对应条目。
2. 保持 `slug` 不变。
3. 执行：

```bash
npm run validate:content
npm run build:journal-index
npm run sitemap:generate
```

4. 如果需要同步 GitHub Markdown 和 README，执行：

```bash
npm run docs:github
```

5. 执行完整检查：

```bash
npm run check:release
```

6. 查看 git diff，确认只出现预期变更。

### 7.2 新增日志

推荐先生成模板：

```bash
npm run content:tool -- journal-template --day 104
```

然后把模板条目加入 `public/data/journal-entries.json` 顶部。

新增条目时要注意：

- `day` 与 `slug` 不要和已有条目冲突。
- 生成器按期号倒序排列，周报按周数乘以 7 参与排序，同位时周报在前。第 219 期保留已发布的 `day-218` 地址，`day-219` 会跳转并保留查询参数和锚点。
- `summary` 不要留空。
- `content` 不要留空。
- 图片占位符 `[IMG:0]`、`[IMG:1]` 必须能在 `images` 数组中找到对应 URL。
- 发布前要跑 `npm run check:release`。

### 7.3 从微信文章导入

导入命令如下。

```bash
npm run content:article -- <url> [day_number] [day_label]
```

底层脚本是：

```text
add_article.cjs
```

这个脚本会抓取微信文章 HTML，提取标题、正文、封面、图片，并写入 `public/data/journal-entries.json`。

注意：

- 微信页面可能会反爬或结构变化，导入失败并不罕见。
- 导入后必须人工检查正文、图片顺序、标题清洗、摘要、标签。
- 仅接受 HTTP 200。收到部分响应、只有图片占位符而没有正文、无法确认期号或来源冲突时，脚本退出并保留主档。成功导入后运行内容校验和各生成命令，复核主档及生成物差异。

## 8. 前端页面与关键代码说明

### 8.1 应用入口

入口文件：

```text
src/main.tsx
```

职责：

- 引入全局 CSS。
- 初始化 RUM。
- 使用 React `StrictMode` 挂载应用。

路由入口：

```text
src/App.tsx
```

职责：

- 配置 BrowserRouter。
- 定义 `/`、`/journal`、`/journal/:slug`、`/products`、`/skills`、`/about`、404 和历史链接的跳转。

### 8.2 布局与导航

```text
src/components/SiteLayout.tsx
src/components/SiteNav.tsx
src/components/SiteFooter.tsx
```

要点：

- `SiteLayout` 在路由切换时滚动到页面顶部。
- `SiteLayout` 会调用 `pangu`，自动处理中英文/数字间距。
- `SiteNav` 负责桌面导航和移动端菜单。
- `SiteFooter` 维护底部外链和版权年份。

`pangu` 脚本从 `index.html` 中加载：

```html
<script defer src="/js/pangu.min.js"></script>
```

### 8.3 页面组件

```text
src/pages/Home.tsx
src/pages/Journal.tsx
src/pages/JournalDetail.tsx
src/pages/Skills.tsx
src/pages/Products.tsx
src/pages/About.tsx
```

页面职责：

- `Home.tsx`：首页个人叙述、主视觉图片、站点入口。
- `Journal.tsx`：日志列表，从 `journal-index.json` 拉取轻量数据。
- `JournalDetail.tsx`：日志详情，从 `public/data/journal/<slug>.json` 拉取单篇数据。
- `Skills.tsx`：从 `public/data/skills.json` 获取技能列表，请求失败时保留已有预渲染列表。
- `Products.tsx`：产品展示。
- `About.tsx`：联系信息。

### 8.4 日志工具函数

```text
src/utils/journal.ts
```

职责：

- slug 生成和兼容匹配。
- 日志标题清洗。
- 列表页展示标题生成。

```text
src/utils/journalLoader.ts
```

职责：

- 拉取日志索引。
- 拉取单篇日志详情。
- localStorage 缓存。
- 使用 `__BUILD_STAMP__` 给 JSON URL 添加版本参数，避免 CDN 或浏览器缓存导致更新不生效。

`__BUILD_STAMP__` 在 `vite.config.ts` 中定义：

```ts
const BUILD_STAMP = Date.now().toString(36)
```

这意味着每次构建都会生成新的数据请求 URL，例如：

```text
/data/journal-index.json?v=<build-stamp>
/data/journal/day-103.json?v=<build-stamp>
```

### 8.5 全局样式

```text
src/index.css
```

特点：

- 使用 Tailwind v4。
- 自定义浅色、文字、分割线、字体变量。
- 整体设计是极简、长文阅读优先。
- 中文正文主要使用宋体/衬线字体栈。
- UI 小字、导航、按钮使用 sans 字体栈。

修改样式时要保守，不要把页面改成卡片化、SaaS 化或强装饰风。

## 9. 构建、发布和部署流程

### fxin.cc 正式站

正式站通过 Cloudflare Pages 连接 GitHub。更新 `main` 就会触发生产构建，GitHub Actions 和 Pages 各自运行。推送前先完成本地检查并确认发布范围。不要再为同一版执行 SSH 部署。

1. 记录当前生产部署和待发布提交。推送后在该提交的检查列表里分别查看 `CI` 和 `Cloudflare Pages`。
2. 打开 Pages 回执中的部署地址和 [正式站](https://fxin.cc/)，比对两者实际引用的入口脚本及本次变更。构建会写入版本戳，本地与云端单独构建的脚本名可能不同。
3. 执行 `npm run check:postdeploy`，再检查本次涉及的页面、旧入口及移动端。五分钟后不加查询参数重访首页和一篇实录。
4. 如需恢复，先核对上一个成功的生产部署及其内容，在 Pages 中回退到该版本并重做公网验证。同步处理主分支上的问题，避免下次推送再次引入。

以下 9.2 至 9.4 节只用于另行配置的 Linux 自托管环境，相关回退命令仅在该环境生效。

### 9.1 构建与配置

`npm run build` 先按第 5.3 节生成索引和 sitemap，随后依次执行 TypeScript 构建、Vite 打包、`node scripts/optimize-images.mjs --dist`、页面预渲染和 `npm run test:geo`。只发布 `dist/` 中的静态文件，勿提交该目录。

从项目根目录运行命令。参照 [.env.example](../.env.example) 设置本地变量，勿提交真实配置。`scripts/deploy-config.mjs` 按进程环境、`.env.local`、`.env`、默认值的顺序取值，空字符串也会覆盖低优先级的值。

| 变量 | 用途 |
| --- | --- |
| `DEPLOY_REMOTE` | 探测、发布和回退必填。填主机名、SSH 别名或 `user@host`。自定义端口放在 SSH 配置里。 |
| `DEPLOY_REMOTE_DIR` | 上述三项必填。填现有站点的物理绝对路径，如 `/srv/www/site`。至少两级，不能含空格、点段或符号链接。 |
| `DEPLOY_LOCAL_DIST` | 默认 `dist`。只改变打包来源，构建仍写入 `dist/`。改用其他目录时先确认它就是本次已验证的产物。 |
| `CHECK_BASE_URL` | 默认 `https://fxin.cc`。只接受 HTTP(S) 源地址，不能带凭据、子路径、查询或片段。必须指向此次操作的站点，尤其注意测试环境。 |
| `CHECK_TIMEOUT_MS` | 每次 HTTP 请求的超时，整数 1–60000 毫秒，默认 12000。 |
| `VITE_RUM_ENDPOINT` | 前端构建时的可选公开监控地址，留空关闭。不要写密钥。 |

### 9.2 自托管服务器首次使用及权限变化

1. 本机先满足第 10 节的依赖，另备支持 `-czf` 的 `tar` 和 OpenSSH 客户端。核验主机指纹并配置非交互登录，脚本使用 `BatchMode=yes`。远端登录 shell 须允许执行 `python3 -I`。
2. 远端需 Linux、Python 3 标准库（含 `ctypes`、`fcntl`、`tarfile`）、文件锁和支持 `renameat2(RENAME_EXCHANGE)` 的 libc、内核及文件系统。站点与备份目录须可在同一文件系统交换，站点不能是挂载点。静态服务器须能读取新目录，按路由提供预渲染页面，并正确返回资源类型。
3. 目标须已有可读的 `index.html`、首页引用的 `/assets/*.js`、`journal/index.html`、`data/journal-index.json` 和 `sitemap.xml`。空目录须先另行初始化。只放可替换的静态文件，交换后站内额外文件也会随旧目录移走。
4. 部署账号须能遍历路径、读写和交换站点目录，且对**站点父目录有写入和执行权限**。使用专用父目录。以 `/srv/www/site` 为例，脚本会在旁边建立私有目录 `/srv/www/.site.releases`，须归部署账号所有，权限 `0700`。预留压缩包、展开目录和历史版本的空间。
5. 旧 sudo 白名单无法提供这些目录权限。新脚本不调用 sudo、scp、远端 tar 或 Nginx 重载。取得远端操作授权后，先运行 `npm run deploy:probe`。探测会创建或使用私有目录和锁，在其中交换两个临时目录，不切换站点。失败就停下，请管理员核对上述条件后重新探测，不要改用提权覆盖。通过只说明探测项正常，实际站点交换和 HTTP 仍待验证。

### 9.3 自托管发布与确认

正式发布需另获授权。确认目标和回退方案后运行 `npm run deploy`。

1. 命令先执行 `npm run check:release`。`scripts/deploy.mjs` 再检查待打包目录、首页资源、各篇详情页和数据等，拒绝隐藏条目、链接及特殊文件。只使用干净的构建目录。
2. 本机生成临时压缩包，通过 SSH 输入流传输。`scripts/release_site.py` 持独占锁，在独立目录校验长度、SHA-256 和归档内容。压缩包最多 1 GiB，展开文件合计最多 2 GiB。锁冲突、传输错误或切换前校验失败时，现网目录保持原样。
3. 记录 `Backup location`。远端原子交换候选目录与站点，旧站留在该路径，**此时访客已可能看到新版本**。本机收到 `READY` 后执行 HTTP 检查，核对入口 JS 和候选目录的 SHA-256 摘要。摘要按顺序覆盖文章索引、技能列表、站点地图、索引首篇和 `day-72` 的详情 JSON，重复的文章只计一次。检查通过才发送 `COMMIT`，远端更新 `previous` 并返回 `COMMITTED`。以客户端显示 `Release confirmed` 且退出码为 0 为准。
4. 单独执行 `npm run check:postdeploy` 只发 HTTP 请求，无需 SSH。它检查同源响应、状态、类型、非空内容、预渲染元数据、首页脚本和样式、主图、技能数据、robots、llms、索引与 sitemap，并抽查索引首篇和 `day-72` 的页面及 JSON。即使更换检查地址，canonical、og:url 和站点地图中的正式域名仍应为 `https://fxin.cc`。单独检查没有预期入口 JS，不能据此认定指定版本已发布。

### 9.4 自托管失败、断连和回退

- **切换后校验失败**时客户端发送 `ABORT`。远端在 180 秒内未收到 `COMMIT`、读到断连或提交前更新指针失败时，会尝试换回原目录。`RESTORED` 表示交换已撤销，仍需复核站点。
- **断连或出现 `Release not confirmed`** 时先停止重试。提交回执可能丢失，也可能恢复失败。等远端进程退出、锁释放，核对站点和打印的备份路径下的 `index.html`、入口 JS、变更内容及 `previous` 指向，再复查对外 HTTP。若无法确认，保留现场和旧目录，由管理员核实后恢复，禁止直接解压覆盖、删除备份或盲目回退。
- **已确认需要回退**时，先核对私有目录中 `previous` 的首行目录名和第二行设备号、inode，确认备份是期望版本。即使现站丢了入口 JS，仍可从完好备份回退。获授权后执行 `npm run rollback`。它不重新构建，持锁交换这两个目录并执行同样的在线校验。失败会尝试换回。成功后删除 `previous`，刚撤下的版本留在原备份位置。再次回退会被拒绝。指针指向的目录身份发生变化时也会拒绝操作。
- **旧备份**不会自动轮换。首次成功发布前可能没有 `previous`。旧流程的备份及更早的 `release-*` 不会自动成为回退目标。定期检查空间，确认没有操作在进行并核实保留策略后，再由管理员归档或清理无关版本，保留当前可回退版本及所有待排查目录。

## 10. 本地校验和 CI

使用 Node.js 22、npm 和 Python 3.11+。技能测试可用进程环境变量 `PYTHON` 指定解释器路径。安装依赖后还需安装匹配的 Chromium 无头浏览器，`npm ci` 单独不会完成这一步。

```bash
npm ci
npx playwright-core install --only-shell chromium
npm run check:release
```

- `check:release` 依次运行 `test:skills`、`validate:content`、`test:github-docs`、`lint`、`typecheck`、`build`、`test:journal`、`test:browser` 和 `test:deploy`。无需生产配置，不发起实际部署。检查后用 `git status --short` 和 `git diff` 核对生成物。
- 单跑 `npm run test:browser` 前先执行 `npm run build`。浏览器默认读取本地 `dist/`，`READING_DIST` 可在进程环境中另行指定。它验证预渲染页面加载脚本后的阅读行为，不验证线上网络和缓存。
- `npm run test:deploy` 在本机用临时数据测试，Linux 还会执行目录交换、回退和锁测试，其他系统跳过该用例。它不连接目标服务器。
- [GitHub Actions](../.github/workflows/ci.yml) 在 push 和 pull request 时使用 Ubuntu、Node.js 22 和 Python 3.11。运行 `npm ci` 后，用 `npx playwright-core install --with-deps --only-shell chromium` 安装浏览器和系统依赖，再运行 `npm run check:release`。随后检查 `git diff --exit-code HEAD` 及未忽略的未跟踪文件，最后用 `python scripts/package_skills.py` 打包并上传 `output/fangxin-skills.zip` 作为 CI 产物。CI 不探测服务器，也不发布网站。

人工验收见[发布检查清单](release-checklist.md)、[移动端回归清单](mobile-regression-checklist.md)和[搜索引擎提交清单](seo-submit-checklist.md)。

## 11. SEO、缓存和静态资源策略

### 11.1 SEO 基础

基础 SEO 文件：

```text
index.html
public/robots.txt
public/sitemap.xml
```

`robots.txt` 声明：

```text
Sitemap: https://fxin.cc/sitemap.xml
```

`public/sitemap.xml` 由脚本生成：

```bash
npm run sitemap:generate
```

生成逻辑读取 `public/data/journal-entries.json`，为首页、列表页、产品页、联系页和每篇日志详情页生成 URL。

### 11.2 详情页 meta

`JournalDetail.tsx` 会在客户端设置：

- `document.title`
- `meta[name="description"]`
- `meta[name="twitter:title"]`
- `meta[name="twitter:description"]`
- `meta[property="og:title"]`
- `meta[property="og:description"]`
- `meta[property="og:url"]`
- `link[rel="canonical"]`

这是客户端动态 meta。对普通分享和现代搜索引擎一般够用，但如果后续非常重视搜索收录，可以考虑静态预渲染或 SSG。

### 11.3 缓存策略

本项目针对日志 JSON 做了多层防缓存处理：

- fetch 使用 `cache: 'no-cache'`。
- URL 带构建时间戳 `?v=<BUILD_STAMP>`。
- localStorage 保存最近成功数据，网络失败时能兜底展示旧数据。

如果线上新增日志后用户看不到，优先检查：

1. 是否重新运行了 `npm run build:journal-index`。
2. `public/data/journal-index.json` 是否包含新日志。
3. `public/data/journal/<slug>.json` 是否存在。
4. 是否执行了新构建，让 `BUILD_STAMP` 更新。
5. CDN 或服务器是否真的部署了新 `dist/`。

## 12. 常见问题排查

### 12.1 `/journal` 列表没有新文章

检查：

```bash
npm run build:journal-index
```

确认：

- `public/data/journal-index.json` 有新文章。
- `public/data/journal/<slug>.json` 有新文章详情。
- 新构建已经部署。

### 12.2 `/journal/:slug` 刷新后 404

核对 `dist/journal/<slug>/index.html` 是否存在，并确认静态服务器优先返回对应预渲染页面。把所有路径都指向首页会让状态码看似正常，却丢失详情页元数据。

### 12.3 日志正文图片不显示

检查：

- `content` 中是否有 `[IMG:N]`。
- `images[N]` 是否存在。
- 图片 URL 是否可访问。
- 是否被远端图床限制 referrer。
- 如果是站内图片，路径是否以 `/` 开头且文件存在于 `public/`。

可以用：

```bash
npm run check:links
```

排查外部图片和资源链接。

### 12.4 README 或 `docs/2026` 内容和网站不一致

通常是没有重新运行：

```bash
npm run docs:github
```

注意 README 和 `docs/2026/*.md` 是生成物，不要只改它们而不改源 JSON。

### 12.5 sitemap 没有新文章

运行：

```bash
npm run sitemap:generate
```

确认 `public/sitemap.xml` 包含新 URL。

### 12.6 构建后 git diff 很多

常见原因：

- `npm run build` 触发 `prebuild`，更新了索引或 sitemap。
- `npm run docs:github` 更新了 README、Markdown 或图片。
- 生成脚本下载了新的 `docs/assets` 图片。

处理方式：

1. 不要直接回滚用户或他人改动。
2. 先确认这些生成物是否符合本次变更。
3. 只提交和本次任务有关的生成结果。

### 12.7 `npm run lint` 出现 React hooks warning

当前已知可能出现 `react-hooks/set-state-in-effect` warning。项目在 `eslint.config.js` 中把该规则降级为 warning：

```js
'react-hooks/set-state-in-effect': 'warn'
```

该警告本身不会阻断 lint，仍须逐项核对第 10 节的其他检查。

### 12.8 部署失败

本地检查失败按第 10 节定位。正式站先查看本次提交在 Cloudflare Pages 的构建记录和实际返回的入口脚本，再按第 9 节核对。自托管站点未确认切换结果时，按第 9.4 节处理。

## 13. 已知历史遗留和注意事项

### 13.1 历史资源页

`.gitignore` 中隐藏了旧资源页相关文件，例如：

```text
public/data/resources.json
src/pages/Resources.tsx
```

当前公开网站不维护资源页。旧文档或检查清单中的资源页条目属于历史遗留。

### 13.2 旧抓取和导入文件

仓库根目录可能存在本地历史脚本或被 `.gitignore` 排除的临时文件，例如：

```text
articles.xlsx
journal_entries.txt
crawl_*.cjs
test_fetch*.cjs
output/
temp-downloads/
```

这些不是当前主链路的一部分。公开仓库或交接时不要依赖它们作为正式流程。

### 13.3 历史入口与页面信息

保留 `/reposts` 到 `/skills` 的跳转，以及 `public/data/reposts.json` 中的历史资料。停运产品应撤下产品页、联系页、全站页脚及 `public/llms.txt` 的推广入口，确认素材没有被历史文章引用后再移除。

静态页面标题和说明统一在 `src/utils/sitePages.ts` 维护。文章标题由 `getDisplayJournalTitle` 从原始记录生成。遇到只含期号的旧标题，应同时核对正文标题、浏览器标签和结构化数据里的 `headline`。

### 13.4 文案和历史记录原则

这是公开纪实项目，不是普通营销站。修改历史内容时要遵守：

- 可以修错别字、标点、格式、失效链接。
- 不要把历史文章改写成事后复盘。
- 不要删除当时的判断、犹豫或错误，除非涉及隐私、安全或法律风险。
- 不要随意改变作者语气。

详见：

```text
CONTRIBUTING.md
```

## 14. 账号、权限、服务器信息交接清单

以下信息不要写入仓库，应通过安全渠道交接。

### 14.1 GitHub

- 仓库地址。
- 管理员权限。
- Actions 是否启用。
- Issues / Pull Requests / Discussions 是否开放。
- 默认分支保护规则。

### 14.2 域名和 DNS

- `fxin.cc` 域名注册商账号。
- DNS 服务商账号。
- A / CNAME 记录说明。
- 是否接入 CDN。
- CDN 缓存刷新方式。

### 14.3 发布权限

- Cloudflare Pages 项目、生产分支、正式域名及回退权限。

如使用自托管环境，还需交接以下信息。

- SSH 主机、端口、用户名。
- SSH key 交接方式。
- `DEPLOY_REMOTE` 对应值。
- `DEPLOY_REMOTE_DIR` 对应值。
- Nginx 配置路径。
- 站点根目录路径。
- 日志路径。
- 回滚方式。

### 14.4 HTTPS

- 证书来源。
- 是否使用 certbot。
- 证书自动续期状态。
- 证书到期提醒方式。

### 14.5 监控

- `VITE_RUM_ENDPOINT` 是否启用。
- 阿里云 RUM 或其他监控账号。
- 告警接收人。

### 14.6 外部产品和链接

- Image2.fun 管理权限。
- 邮箱账号。
- 微信/公众号/抖音等内容平台账号。

## 15. 新维护者上手路线

建议新维护者按这个顺序接手：

1. 克隆仓库，安装依赖：

```bash
npm ci
```

2. 跑基础检查：

```bash
npm run validate:content
npm run lint
npm run typecheck
```

3. 启动本地开发：

```bash
npm run dev
```

4. 在浏览器检查核心页面：

```text
/
/journal
/journal/day-103
/products
/about
```

5. 读这几个文件：

```text
README.md
CONTRIBUTING.md
docs/content-schema.md
docs/release-checklist.md
src/App.tsx
src/pages/Journal.tsx
src/pages/JournalDetail.tsx
src/utils/journalLoader.ts
scripts/build-journal-index.mjs
scripts/deploy.mjs
```

6. 按第 10 节安装浏览器后，执行完整本地检查：

```bash
npm run check:release
```

7. 查看构建后的 git diff，理解哪些文件会被脚本更新。

8. 按第 9 节确认发布目标和现有站点，只在使用自托管环境时探测服务器权限。

9. 第一次正式发布前，让原维护者旁路观察一次。

## 16. 推荐维护原则

这个项目的代码量不大，但内容链路长。维护时最重要的是稳。

推荐原则：

- 小改动、小提交、小发布。
- 先改源数据，再跑生成脚本。
- 发布前始终跑 `npm run check:release`。
- 发布后按清单复查站点，保留发布确认和备份位置。
- 改脚本时同步更新本交接手册。
- 遇到线上缓存问题，优先确认构建时间戳、生成物和部署目录。
- 遇到内容问题，优先回到 `public/data/journal-entries.json`。

如果只能记住一句话：

> `journal-entries.json` 是源头，其他大多数内容文件都是它长出来的枝叶。
