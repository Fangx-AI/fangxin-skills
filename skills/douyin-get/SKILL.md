---
name: douyin-get
description: 0 API 费，通过本地开源 Douyin_TikTok_Download_API（DTK）与阿里 FunASR ONNX 离线语音转文字，一键批量获取抖音博主全量作品数据表（CSV/MD/JSON）与带标点口播逐字稿，转完自动清理临时视频。用户要求提取抖音博主全部文案、把抖音视频转文字、导出博主作品数据表、扒对标账号口播逐字稿，或粘贴抖音主页/视频分享链接要求获取文案时使用；不用于账号商业诊断（可衔接 douyin-account-diagnosis）、单条视频改开头或绕过平台登录风控。
---

# douyin-get：抖音数据与口播逐字稿离线获取

**0 API 费，把一个抖音博主的全部作品数据与口播视频，一键变成可搜索、可分析的表格和纯文字逐字稿**（转完自动删临时视频，不占硬盘）。

上游基于两大成熟开源项目做轻量编排：
- 数据与媒体流：[Evil0ctal/Douyin_TikTok_Download_API](https://github.com/Evil0ctal/Douyin_TikTok_Download_API)（本地 DTK 服务）
- 离线语音转文字：[modelscope/FunASR](https://github.com/modelscope/FunASR)（本地 ONNX 模型：VAD + ASR + 标点恢复）

## 离线试用

明确要求演示时，在技能目录运行 `python scripts/douyin_get.py --demo --out demo-export`。仅使用 24 条虚构样本，输出目录须为空，跳过环境自检和网络访问。演示仅覆盖导出与后续诊断，不能据此认定平台抓取或语音模型可用。

## 核心不变量

1. **先自检环境，再拉取数据。** 执行任何提取前先运行 `--check-env` 确认本地 DTK 服务、FFmpeg 与 FunASR 模型状态；缺哪项直接按 [references/setup-guide.md](references/setup-guide.md) 给出最小安装命令，不盲跑报错。
2. **即转即删，断点续传。** 每条视频转写完成后立即删除临时音视频文件（即使单条失败也清理），并将单条逐字稿落盘缓存；「（无有效口播语音）」也算已完成缓存，重跑直接命中，不再重复下载转写。成功、无有效口播、失败三类计数互斥；缓存写盘失败记为失败，可重跑重试。
3. **19 位作品 ID 严格保真。** 全部 `aweme_id` 一律以字符串保存，防止下游 JSON 解析截断。
4. **合规边界。** 绝不内置、索要外泄或提交个人 Cookie；不提供绕过平台风控的对抗代码；仅用于个人学习、内容复盘与合规研究。
5. **标准契约直连下游。** 输出目录同时包含人类可读的 `.md/.csv` 与机器标准的 `all-videos-with-text.json`，可直接无缝交给账号诊断 Skill 做后续商业与流量复盘。

## 三种常用模式

收到用户的抖音主页链接、分享文案、`sec_uid` 或单条视频链接后，按需求选择模式（未说明时默认模式 B：全量数据表 + 点赞 Top 10 口播逐字稿）：

| 模式 | 适用需求 | 命令示例 |
| --- | --- | --- |
| **A. 仅拉数据表（最快）** | 只要博主全部作品标题、日期、赞/藏/评/转表格 | `python scripts/douyin_get.py "<链接或sec_uid>" --mode meta --out "<输出目录>"` |
| **B. 全量数据 + Top N 逐字稿（默认推荐）** | 快速吃透对标博主最爆的 10～30 条口播文案 | `python scripts/douyin_get.py "<链接或sec_uid>" --mode top --top 10 --out "<输出目录>"` |
| **C. 全量数据 + 全量逐字稿** | 完整归档或准备喂给账号诊断做全量复盘 | `python scripts/douyin_get.py "<链接或sec_uid>" --mode all --out "<输出目录>"` |

- **单条视频转文字**：传入完整作品链接、作品 ID 或能解析到作品的短链，脚本进入单条模式，输出带标点口播逐字稿并清理临时视频。

## 执行流程

### 第 1 步：识别输入与环境自检

1. 短链无法确认目的地时停止，请用户给出完整作品或主页链接，不猜测账号。从用户粘贴的任意文本中提取抖音主页 URL、短链（`v.douyin.com`）、单条视频 URL 或 `sec_uid`。
2. 运行环境自检：
   ```bash
   python scripts/douyin_get.py --check-env
   ```
   - 若仅执行 `--mode meta`（只拉作品表），请用 `--check-env --mode meta` 检查 DTK V4 接口，不强制要求 FFmpeg 和 FunASR；
   - 若执行 `--mode top` / `--mode all` / 单条转文字，需同时就绪 DTK 服务 + FFmpeg + FunASR ONNX 模型目录（通过 `--dtk-url` / `DTK_BASE_URL` 与 `--model-dir` / `FUNASR_MODEL_DIR` 指定）。
   - 环境缺项时，读取 [references/setup-guide.md](references/setup-guide.md)，给出对应缺失项的一步配置命令并停止等待用户就绪。

### 第 2 步：运行编排脚本提取与离线转写

运行 `scripts/douyin_get.py`，默认在用户指定目录（或当前工作区下的 `<博主名或ID>-export/`）生成完整产物：

- `all-videos.json`：全量作品标准 JSON（字符串 `id`、时间戳、互动数据）
- `<博主>_全部N条作品数据.csv` & `.md`：按点赞降序排列，方便 Excel / 飞书 / 阅读
- `transcripts/<id>.txt`：单条逐字稿断点缓存（重跑自动跳过）
- `<博主>_TopN_含完整口播逐字稿.md` & `.csv`（全量模式则为 `全部_含完整口播逐字稿`）
- `all-videos-with-text.json`：含 `_text` 逐字稿的完整 JSON（可直接交给下游诊断工具）

### 第 3 步：交付摘要与下游衔接

完成后向用户汇报：
1. 导出目录路径与生成的文件清单；
2. 抓取作品总数、成功转写条数、失败、无有效口播各自的条数（如纯图文或纯音乐 BGM），并确认临时视频已全部清理；
3. 若用户提取的是自己或对标账号的 20 条以上作品与逐字稿，末尾顺手提示一句：如需基于这份数据做**真底盘、失血点与商业变现诊断**，可直接把该输出目录交给 `douyin-account-diagnosis`。

## 停止与降级边界

- 退出码 2 表示输入、服务或数据不可用。退出码 3 表示分页不完整，只在 `partial/` 保存本次已取得的记录，不能把旧文件作为新结果交付。退出码 4 表示转写失败，说明缺失项并用相同输出目录重试。
- `--mode meta` 仅生成基础表和 `all-videos.json`。复用输出目录时，旧的 `all-videos-with-text.json` 会移入 `archive/` 下的独立子目录，逐字稿缓存保留。每个账号使用独立目录。
- `create_time` 需要 10 位秒级时间戳。作品时间缺失或格式错误时停止导出，保留上次完整结果。只有成功抓取全部可见页面才能称为本次完整导出。

- DTK 接口返回空列表、主页为私密账号或触发限流时，立即停止并如实报告接口返回状态，保留已拉取的分片数据，不伪造任何作品或逐字稿。
- 某条视频无音频流或语音识别结果为空时，记录为「（无有效口播语音）」并继续处理下一条，不中断整批任务。该占位写入 `transcripts/<id>.txt` 后，再次运行视为缓存命中。
