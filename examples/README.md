# 四个技能，三次试用

[抖音导出与诊断](#douyin) · [官网体检](#doctor) · [GEO 写作](#writer) · [安装与排查](../docs/skills-guide.md)

以下命令在仓库或轻量包解压后的根目录执行。前两个抖音技能可以整套离线跑通。

<a id="douyin"></a>

## 一条爆款能代表整个选题吗？

**模拟账号，共 24 条作品。** [原始样本](../skills/douyin-get/examples/posts.json)只包含虚构的日期、互动数据和作品标题。下面的导出表和报告由仓库脚本实际生成。

```bash
python skills/douyin-get/scripts/douyin_get.py --demo --out demo-export
node skills/douyin-account-diagnosis/scripts/slice_douyin_data.mjs demo-export
```

第一条用 Python 3.10+ 写出 CSV、Markdown 和 JSON。演示不会访问抖音，也不会下载模型。重跑时请换一个空目录。第二条用 Node.js 读取导出目录，打印[完整报告](douyin/report.md)。如果只想试第二步，也可以直接把 `demo-export` 换成 `examples/douyin/posts.csv`。

[打开导出的 CSV](douyin/posts.csv) · [看全部 24 条作品](douyin/posts.md) · [看账号诊断报告](douyin/report.md)

| 选题 | 作品数 | 均赞 | 中位赞 |
| --- | ---: | ---: | ---: |
| 拍摄 | 8 | 520 | 52 |
| 剪辑 | 8 | 287 | 289 |
| 选题 | 8 | 102 | 100 |

只按均赞排序会把拍摄排第一。但拍摄类 8 条作品里，有 7 条只有 44～61 赞。若想找表现稳定的方向，可以先复盘剪辑类，再研究那条 3,800 赞的例外。未提供逐字稿和成交数据，不能据此判断收入。

换成自己的数据，可以直接给助手一份表，或按[配置指南](../skills/douyin-get/references/setup-guide.md)导出。给助手的任务可以这样写：

> 用 douyin-account-diagnosis 读取这份导出。先报作品数、日期范围和逐字稿覆盖率。按话题列出中位赞和平均赞，找出最容易被单条高赞带偏的方向。把能证实的结论和仍需补充的材料分开。

<a id="doctor"></a>

## 官网原文能读到哪些信息？

下图来自本仓库构建的 fxin.cc **本地副本**。脚本读取首页、联系、技能和产品 4 页，4 页都有 JSON-LD。报告提示抽查范围内没有识别到文章发布日期或修改时间。应先判断页面是否有时效性，不能由此推断整站文章都缺日期。

![官网体检报告，成功读取四个本地页面，跳过搜索爬虫模拟](geo/report.png)

检查自己有权测试的网站时，把下面的示例地址换成自己的域名。需要联网。打开 `geo-report.html` 查看结果，`snapshot.json` 留作核对原始数据。

```bash
node skills/geo-doctor/scripts/inspect-site.mjs https://example.com --max-pages 4 --no-probe --out snapshot.json --html geo-report.html
```

如需复现上图，在完整仓库中执行 `npm ci`、`npm run build`、`node scripts/demo-geo.mjs`。结果写到 `output/`。端口和耗时会变化。本地副本跳过了爬虫模拟，不能验证线上访问、收录或推荐。

<a id="writer"></a>

## 从资料卡写到一篇可以核对的文章

[看资料卡](geo/brief.md) → [读完整样稿](geo/一条视频拿到3800个赞，下一条该拍什么.md) → [看规则检查结果](geo/check.json)

把资料卡给助手，请它写一篇回答「出过一条爆款，怎么选下一条」的实操文章。只使用上面模拟报告里的数字，明确数据来源，写清读者可以照着做的步骤。

```bash
node skills/geo-article-writer/scripts/lint_geo_batch.mjs "examples/geo/一条视频拿到3800个赞，下一条该拍什么.md" --brand "FangXin Skills" --category 抖音账号诊断 --brand-card examples/geo/brief.md --check-filename --json
```

样稿按脚本统计为 1,023 字，匹配 3 个小标题，通过了检查。可追加 `--ban 小房间拍摄` 重跑，观察同一篇文章因命中禁用词被拦截。脚本检查格式和词句，事实仍须逐项核对，引用效果需发布后另行观察。

[向项目反馈问题](https://github.com/Fangx-AI/fangxin-skills/issues/new/choose) · [了解方鑫实战答疑群](https://github.com/Fangx-AI/fangxin-skills#fangxin实战答疑群)
