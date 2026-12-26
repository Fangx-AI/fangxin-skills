# douyin-get 回归验证用例

用于在每次修改脚本或流程后确认核心能力与边界保护不退化。

## 用例 1：环境自检（`--check-env`）

- **操作**：运行 `python scripts/douyin_get.py --check-env`。
- **通过标准**：清晰报告 DTK 服务连通性、FFmpeg 可用性、FunASR ONNX 模型（`asr` / `vad` / `punc`）就绪状态；缺项时返回非零退出码或明确缺失指引，不抛出未捕获 traceback。

## 用例 2：无本地 DTK 时的优雅降级

- **操作**：指向未启动端口 `--dtk-url http://127.0.0.1:19999` 拉取任意主页链接。
- **通过标准**：立即给出清晰中文提示，指引启动本地 DTK 服务或查看 `references/setup-guide.md`，不伪造空结果或静默卡死。

## 用例 3：下游数据契约互通（直连 `douyin-account-diagnosis`）

- **操作**：将 `douyin_get.py` 输出的 `all-videos-with-text.json` 与 `全部作品数据.csv` 分别交给 `douyin-account-diagnosis/scripts/slice_douyin_data.mjs` 解析。
- **通过标准**：
  1. 19 位 `id` 保持字符串不截断；
  2. 互动指标（赞/藏/评/转）、东八区日期与 `_text` 逐字稿字段 100% 识别，无 0 值或失配。

## 用例 4：端到端 Top N 提取与临时文件零残留

- **操作**：在本地 DTK 服务在线时，对任意公开抖音博主运行 `--mode top --top 3`。
- **通过标准**：
  1. 输出 `all-videos.json`、`all-videos-with-text.json`、CSV 与 Markdown 汇总；
  2. `transcripts/` 存在断点缓存文件，二次重跑自动跳过已转写条目；「（无有效口播语音）」占位同样命中缓存，不重复下载；
  3. 临时视频/音频目录在任务结束后为空（零残留）；成功、无有效口播、失败计数互斥，缓存写盘失败记入失败并可重试。
