# douyin-get 首次环境配置指南

`douyin-get` 本身不重新造爬虫和语音识别轮子，而是将以下两个成熟开源项目编排成一键工作流（0 云端 API 费用、纯本地离线转写）：

1. **[Evil0ctal/Douyin_TikTok_Download_API](https://github.com/Evil0ctal/Douyin_TikTok_Download_API)**（本地 DTK 数据接口）
2. **[modelscope/FunASR](https://github.com/modelscope/FunASR)**（本地 ONNX 离线语音识别 + 标点恢复）

---

## 1. 启动本地 DTK 服务（必需）

准备 Python 3.10+。命令对应 [DTK V4.1.2 的接口与目录](https://github.com/Evil0ctal/Douyin_TikTok_Download_API/tree/V4.1.2)。V5 的安装方式和接口有变化。已部署兼容服务可直接自检。请在独立虚拟环境使用，服务仅监听本机，遵循上游许可与平台规则。

```bash
git clone --depth 1 --branch V4.1.2 https://github.com/Evil0ctal/Douyin_TikTok_Download_API.git
cd Douyin_TikTok_Download_API
pip install -r requirements.txt
# 保持这个终端运行
python -m uvicorn app.main:app --host 127.0.0.1 --port 8080
```

另开终端，进入已安装的 `douyin-get` 目录。上面的示例用了 8080，脚本默认端口为 80，请给后续每条命令加 `--dtk-url http://127.0.0.1:8080` 或设置环境变量 `DTK_BASE_URL`。

只想导出表格的用户到这里就可以试用，跳过第 2、3 步。自检读取服务的 `/openapi.json` 核对接口，实际授权与数据可用性还需通过本人账号验证。

```bash
python scripts/douyin_get.py --check-env --mode meta --dtk-url http://127.0.0.1:8080
python scripts/douyin_get.py "<自己的抖音主页完整链接>" --mode meta --dtk-url http://127.0.0.1:8080 --out ./my-export
```

- 如需配置抖音 Cookie，请严格按上游 DTK 官方文档在本地配置文件中填写，**切勿将 Cookie 提交到任何公开仓库**。

## 2. 安装 Python 依赖与 FFmpeg（转逐字稿时必需）

```bash
pip install requests funasr-onnx onnxruntime
```

安装 FFmpeg（用于从视频提取 16kHz 单声道音轨）：
- **Windows**：`winget install Gyan.FFmpeg`
- **macOS**：`brew install ffmpeg`
- **Linux (Ubuntu/Debian)**：`sudo apt install -y ffmpeg`

## 3. 下载 FunASR 离线 ONNX 模型（一次性，约 300MB）

将以下 3 个 ModelScope 官方量化模型放到同一个本地目录（例如 `~/funasr-onnx/`），目录结构如下：

```text
funasr-onnx/
├── asr/   # iic/speech_paraformer-large_asr_nat-zh-cn-16k-common-vocab8404-onnx
├── vad/   # iic/speech_fsmn_vad_zh-cn-16k-common-onnx
└── punc/  # iic/punc_ct-transformer_cn-en-common-vocab471067-large-onnx
```

可使用 `modelscope` 一键拉取：

```bash
pip install modelscope
python -c "
from modelscope import snapshot_download
snapshot_download('iic/speech_paraformer-large_asr_nat-zh-cn-16k-common-vocab8404-onnx', local_dir='./funasr-onnx/asr')
snapshot_download('iic/speech_fsmn_vad_zh-cn-16k-common-onnx', local_dir='./funasr-onnx/vad')
snapshot_download('iic/punc_ct-transformer_cn-en-common-vocab471067-large-onnx', local_dir='./funasr-onnx/punc')
"
```

设置环境变量或在运行时传入 `--model-dir`：

```bash
export FUNASR_MODEL_DIR="$HOME/funasr-onnx"
```

## 4. 一键环境自检

```bash
python scripts/douyin_get.py --check-env --dtk-url http://127.0.0.1:8080 --model-dir ./funasr-onnx
```

看到 `DTK 服务`、`FFmpeg` 与 `FunASR 模型` 均为 `OK` 后即可开始批量提取。
