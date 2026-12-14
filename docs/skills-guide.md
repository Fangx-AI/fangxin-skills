# 安装和排查

## 只体验，不安装

下载仓库或解压轻量包，打开根目录的终端。用 `node -v` 和 `python --version` 检查环境。建议 Node.js 22、Python 3.11。只有抖音导出需要 Python。先试[模拟作品诊断](../examples/README.md#douyin)，无需账号、API Key 或语音模型。

## 给助手安装

在希望使用技能的项目文件夹里执行。下面任选一条，分别对应 Codex、Claude Code 和从本机目录安装。最后一条需在已解压的轻量包或仓库根目录运行，适合希望全局使用这四个技能的 Codex 用户。

```bash
npx -y skills add Fangx-AI/fangxin-skills --skill geo-doctor -a codex
npx -y skills add Fangx-AI/fangxin-skills --skill geo-doctor -a claude-code
npx -y skills add ./skills --skill "*" -a codex -g
```

安装到当前项目后用 `npx -y skills list` 检查。全局安装则用 `npx -y skills list -g`。如当前会话没有刷新，打开项目新会话，明确说出技能名。来自本地目录的技能需要保留源文件，更新时请用新版目录重新安装。

## 只需要其中一个

| 任务 | 安装参数 | 运行前先准备 |
| --- | --- | --- |
| 官网体检 | `--skill geo-doctor` | Node.js 18+，有权检查的网站 |
| 文章写作 | `--skill geo-article-writer` | 品牌事实和问题，脚本质检用 Node.js |
| 作品导出 | `--skill douyin-get` | Python 3.10+，真实抓取需 DTK V4 接口 |
| 账号诊断 | `--skill douyin-account-diagnosis` | Node.js，JSON 或 CSV，逐字稿可选 |

## 遇到问题

- 找不到 `npx` 时先安装 Node.js 和 npm，再开一个终端。Windows 如果限制 PowerShell 脚本，可以直接使用 `npx.cmd`。
- 只要作品列表时先用 `--check-env --mode meta`。[DTK 配置示例](../skills/douyin-get/references/setup-guide.md)使用 8080 端口，脚本默认 80，请确认命令里的地址一致。
- 分享短链无法解析，改用浏览器里的完整作品地址或作品编号。分页中断会返回 3，已获取的数据单独存入 `partial/`。当前目录中可能留有上次的完整导出，请等重试成功再做诊断。
- 转写返回 4，先看依赖和媒体地址，再用同一输出目录重试。不同账号使用不同目录。打开 CSV 时把作品 ID 列按文本导入，避免长数字丢失精度。
- 官网报告显示未检测，先核对是否用了 `--no-probe`。本地测试、模拟 User-Agent 和真实搜索收录是三种不同证据。
- [免费报错入口](https://github.com/Fangx-AI/fangxin-skills/issues/new/choose)。附系统版本、工具、技能名、脱敏命令及报错。请勿上传 Cookie、真实逐字稿或客户资料。

## 轻量包

在 GitHub 的 Actions 页面打开成功的 CI 运行，登录后可下载名为 fangxin-skills 的构建产物，解压到看到 skills 文件夹为止。也可以在完整 Git 仓库运行 `python scripts/package_skills.py` 可在 `output/` 生成 ZIP。只打包四个技能、案例、安装说明、变更记录和许可，无网站程序、纪实图库或模型。安装 npx 工具和真实抓取仍可能需要联网。
