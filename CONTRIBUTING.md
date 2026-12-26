# Contributing

仓库包含 FangXin Skills、个人站点和《一人公司纪实》的公开档案。欢迎用最小可复现的例子说明问题。

## 技能反馈

- 安装或运行问题请用[技能问题模板](https://github.com/Fangx-AI/fangxin-skills/issues/new?template=skill-bug.yml)，优先使用[离线样本](examples/README.md)。
- 修复时附能复现问题的测试。请勿提交真实账号、Cookie、客户数据或转写缓存。新增依赖请说明用途。
- 只改技能可先用 Node.js 22.18+ 和 Python 3.11+ 运行 `npm run test:skills`，不需抖音登录或模型。若解释器不在 PATH 中，可将 `PYTHON` 设为可执行文件的完整路径。只改首页请先查看[归档生成规则](docs/github-reading-layout.md)并检查两种语言的链接。

## 可以提交什么

- 技能脚本修复、文档勘误和脱敏示例
- 错别字、标点、断句、格式问题
- 失效链接、图片加载异常
- 日志标题、摘要、标签的明显错误
- 网站前端 bug
- README 阅读路径建议

## 不接受什么

- 广告、推广、外链交换
- 资源站投稿
- 改写作者原文立场或语气
- 删除历史记录中的真实时间上下文
- 与现有技能、站点或纪实无关的大型功能

## 提交前检查

首次安装时在仓库根目录执行以下命令。浏览器仅用于测试本地构建的页面，不读取日常浏览器的账号和缓存。

```bash
npm ci
npx playwright-core install --only-shell chromium
```

每次提交前使用和 CI 相同的发布检查。浏览器测试覆盖慢网切文、刷新失败、缓存、错误响应和历史链接。Linux 额外在临时目录中做真实目录切换和回滚，其他系统会显示该项跳过。检查不会推送或发布站点。

```bash
npm run check:release
```

如改动了纪实，先运行 `npm run docs:github`，按[更新说明](docs/github-reading-layout.md)核对生成内容。检查后请用 `git status --short` 核对新增和修改的文件。CI 会拒绝构建后仍有差异或出现未跟踪文件的提交。

## 内容修改原则

- 可以修正明显错误。
- 可以补充失效链接的新地址。
- 不要把历史文章改写成事后复盘。
- 不要删除当时的判断、犹豫或错误，除非涉及隐私、安全或法律风险。

## Issue 建议

提交 Issue 时请尽量包含：

- 问题页面链接
- 具体段落或截图
- 预期修改方式

如果是代码 bug，请同时说明浏览器、设备和复现步骤。
