# 独立技能仓库同步与验证

在 fangxin-skills 的 skills/ 目录维护 douyin-account-diagnosis、geo-doctor 和 geo-article-writer。将三个同名独立仓库放在 fangxin-skills 旁边，各自切到干净的工作分支。使用 Python 3.9+ 和 Node.js 22+。

1. 在主仓库暂存新增的技能文件，运行 `npm run test:skills` 和 `python scripts/sync-skills.py`。后者默认只列出差异，差异存在时退出码非零。
2. 确认差异后运行 `python scripts/sync-skills.py --write`。仅同步已跟踪的技能文件，独立版独有文件、许可冲突需要人工处理。脚本不提交、不推送。
3. 在三个独立仓库检查 `git status`、`git diff` 并暂存确认过的文件。再次检查差异，然后用同一组样本验证独立版。在 PowerShell 中执行

```powershell
$env:SKILLS_MIRROR_ROOT = (Resolve-Path ..).Path
node --test scripts/skills.test.mjs
Remove-Item Env:SKILLS_MIRROR_ROOT
```

其他父目录可用 `--root 路径` 指定，并同步设置测试环境变量。发布记录应包括主仓库提交、对应独立仓库提交和测试结果。抖音样本见 `examples/douyin`，网站测试使用本机临时 HTTP 服务。
