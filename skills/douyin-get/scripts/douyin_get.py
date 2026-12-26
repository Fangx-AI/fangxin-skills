#!/usr/bin/env python3
"""
douyin-get: 0 API 费，串联本地 Douyin_TikTok_Download_API (DTK) + FunASR ONNX
一键获取抖音博主全量作品数据表与离线带标点口播逐字稿（转完即删临时视频，支持断点续传）。

用法：
  python douyin_get.py --demo --out demo-export
  python douyin_get.py --check-env [--dtk-url http://127.0.0.1:80] [--model-dir ./funasr-onnx]
  python douyin_get.py "<抖音主页/视频链接或分享文案或sec_uid>" [--mode meta|top|all] [--top 10] [--out ./export]
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

TZ_CN = dt.timezone(dt.timedelta(hours=8))
DEFAULT_DTK_URL = os.environ.get("DTK_BASE_URL", "http://127.0.0.1:80").rstrip("/")
EMPTY_SPEECH = "（无有效口播语音）"


def find_default_model_dir() -> str:
    env_dir = os.environ.get("FUNASR_MODEL_DIR", "").strip()
    if env_dir:
        return env_dir
    candidates = [
        Path.cwd() / "funasr-onnx",
        Path.home() / "funasr-onnx",
        Path.home() / ".cache" / "funasr-onnx",
    ]
    for p in candidates:
        if (p / "asr").is_dir():
            return str(p)
    return str(Path.home() / "funasr-onnx")


def http_get_json(url: str, timeout: int = 30) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "douyin-get/1.0 (+https://github.com/Fangx-AI/fangxin-skills)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
    return json.loads(raw)


def download_file(url: str, dest: Path, timeout: int = 120) -> None:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            ),
            "Referer": "https://www.douyin.com/",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp, open(dest, "wb") as f:
        shutil.copyfileobj(resp, f)


def check_env(dtk_url: str, model_dir: str, mode: str = "top") -> int:
    print("=== douyin-get 环境自检 ===")
    ok_all = True

    # 1. DTK
    try:
        paths = http_get_json(f"{dtk_url}/openapi.json", timeout=5)["paths"]
        required = ("/fetch_user_post_videos", "/fetch_one_video", "/get_sec_user_id")
        dtk_ok = all(f"/api/douyin/web{route}" in paths for route in required)
    except (OSError, ValueError, KeyError, TypeError):
        dtk_ok = False
    print(f"[{'OK' if dtk_ok else 'MISSING'}] 本地 DTK 服务及 V4 接口")
    if not dtk_ok:
        print("  -> 请检查 DTK 地址、/openapi.json 和 V4 接口，参见 references/setup-guide.md。")
        ok_all = False
    if mode == "meta":
        return 0 if ok_all else 1

    # 2. FFmpeg
    ffmpeg_path = shutil.which("ffmpeg")
    print(f"[{'OK' if ffmpeg_path else 'MISSING'}] FFmpeg：{ffmpeg_path or '未找到（转逐字稿需要，仅导数据表可忽略）'}")
    if not ffmpeg_path:
        ok_all = False

    # 3. funasr-onnx Python package
    try:
        import funasr_onnx  # noqa: F401
        pkg_ok = True
    except Exception:
        pkg_ok = False
    print(f"[{'OK' if pkg_ok else 'MISSING'}] Python 包 funasr-onnx：{'已安装' if pkg_ok else '未安装（pip install funasr-onnx onnxruntime）'}")
    if not pkg_ok:
        ok_all = False

    # 4. ONNX models
    mroot = Path(model_dir)

    def has_model(folder: str) -> bool:
        return any((mroot / folder).glob("*.onnx"))

    asr_ok = has_model("asr")
    vad_ok = has_model("vad")
    punc_ok = has_model("punc")
    models_ok = asr_ok and vad_ok and punc_ok
    print(
        f"[{'OK' if models_ok else 'MISSING'}] FunASR ONNX 模型目录：{mroot} "
        f"(asr={'OK' if asr_ok else '缺'}, vad={'OK' if vad_ok else '缺'}, punc={'OK' if punc_ok else '缺'})"
    )
    if not models_ok:
        ok_all = False
        print("  -> 请参考 references/setup-guide.md 下载 asr/vad/punc 模型，或用 --model-dir / FUNASR_MODEL_DIR 指定路径。")

    return 0 if ok_all else 1


def classify_url(url: str) -> tuple[str, str]:
    parsed = urllib.parse.urlsplit(url)
    host = parsed.hostname or ""
    if (parsed.scheme not in {"http", "https"} or parsed.username is not None
            or parsed.port not in (None, 80, 443)
            or host not in {"douyin.com", "www.douyin.com", "v.douyin.com",
                            "m.douyin.com", "www.iesdouyin.com", "iesdouyin.com"}):
        raise ValueError("请提供抖音作品或主页链接。")
    if host == "v.douyin.com":
        return "short_url", url
    match = re.search(r"/(?:video|note)/(\d{15,22})(?:/|$)", parsed.path)
    if match:
        return "video_id", match.group(1)
    query = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
    if "modal_id" in query:
        values = query["modal_id"]
        if len(values) == 1 and re.fullmatch(r"[0-9]{15,22}", values[0]):
            return "video_id", values[0]
        raise ValueError("作品编号无效，请提供完整的作品链接。")
    if re.search(r"/user/[^/]+", parsed.path):
        return "profile_url", url
    raise ValueError("无法区分作品和主页，请复制完整的作品或主页链接。")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def expand_short_url(url: str) -> tuple[str, str]:
    # Validate each destination before following another short link.
    opener = urllib.request.build_opener(NoRedirect)
    for _ in range(4):
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with opener.open(req, timeout=10):
                break
        except urllib.error.HTTPError as exc:
            with exc:
                location = exc.headers.get("Location")
                if exc.code not in {301, 302, 303, 307, 308} or not location:
                    break
                url = urllib.parse.urljoin(url, location)
        kind, value = classify_url(url)
        if kind != "short_url":
            return kind, value
    raise ValueError("无法解析分享短链，请提供完整链接。未尝试抓取账号。")


def extract_target(raw_input: str) -> tuple[str, str]:
    text = raw_input.strip()
    # Douyin share URLs are ASCII, often immediately followed by Chinese copy.
    url_match = re.search(r"https?://[!-~]+", text)
    if url_match:
        url = url_match.group(0).rstrip("，。！？,;!)]\"'")
        kind, value = classify_url(url)
        return expand_short_url(value) if kind == "short_url" else (kind, value)
    if re.fullmatch(r"MS4w[\w-]+", text):
        return "sec_uid", text
    if re.fullmatch(r"\d{15,22}", text):
        return "video_id", text
    raise ValueError("请提供有效的抖音作品、主页链接或 ID。")


def format_date_cn(ts: int) -> str:
    return dt.datetime.fromtimestamp(ts, tz=TZ_CN).strftime("%Y-%m-%d")


def extract_hashtags(text: str) -> str:
    tags = re.findall(r"#[^\s#]+", text or "")
    seen: list[str] = []
    for t in tags:
        if t not in seen:
            seen.append(t)
    return " ".join(seen)


def sanitize_filename(name: str) -> str:
    cleaned = re.sub(r'[\\/:*?"<>|\r\n]+', "_", (name or "").strip())
    return cleaned[:40] or "douyin_creator"


def pick_media_url(item: dict[str, Any]) -> str:
    video = item.get("video") or {}
    for key in ("play_addr", "download_addr", "play_addr_h264"):
        block = video.get(key) or {}
        urls = block.get("url_list") or []
        if urls:
            return str(urls[0])
    # An attached music track is not the original spoken audio.
    return ""


class InvalidPost(ValueError):
    """An invalid post prevents publishing a complete snapshot."""


class InvalidMetric(InvalidPost):
    """A missing counter must never be exported as a measured zero."""


def read_counter(item, stats, key, aweme_id):
    field = key + "_count"
    for source, name in ((stats, field), (item, key), (item, field)):
        value = source.get(name)
        if value is None or (isinstance(value, str) and not value.strip()):
            continue
        if type(value) is int and value >= 0:
            return value
        if isinstance(value, str) and re.fullmatch(r"[0-9]+", value.strip()):
            return int(value)
        raise InvalidMetric(f"作品 {aweme_id} 的 {field} 数值无效")
    raise InvalidMetric(f"作品 {aweme_id} 缺少 {field}")


def normalize_aweme(item: dict[str, Any]) -> dict[str, Any]:
    aweme_id = str(item.get("aweme_id") or item.get("id") or "").strip()
    stats = item.get("statistics") or {}
    desc = str(item.get("desc") or "").strip()
    title = re.sub(r"#[^\s#]+", "", desc).strip() or desc or "(无标题)"
    # DTK provides Unix seconds. Do not coerce fractions, booleans or milliseconds.
    create_time = item.get("create_time")
    if isinstance(create_time, str) and re.fullmatch(r"[1-9][0-9]{9}", create_time.strip()):
        create_time = int(create_time)
    if type(create_time) is not int or not 10**9 <= create_time < 10**10:
        raise InvalidPost(f"作品 {aweme_id} 的 create_time 缺失或无效，需要 10 位秒级时间戳")
    author_name = str((item.get("author") or {}).get("nickname") or "").strip()
    return {
        "id": aweme_id,
        "create_time": create_time,
        "date": format_date_cn(create_time),
        "author": author_name,
        "title": title[:120],
        "desc": desc,
        "caption": extract_hashtags(desc),
        "digg": read_counter(item, stats, "digg", aweme_id),
        "collect": read_counter(item, stats, "collect", aweme_id),
        "comment": read_counter(item, stats, "comment", aweme_id),
        "share": read_counter(item, stats, "share", aweme_id),
        "url": f"https://www.douyin.com/video/{aweme_id}" if aweme_id else "",
        "_media_url": pick_media_url(item),
        "_text": "",
    }


def resolve_sec_uid(dtk_url: str, url_or_uid: str) -> str:
    if url_or_uid.startswith("MS4w"):
        return url_or_uid
    m = re.search(r"/user/(MS4w[0-9A-Za-z_-]+)", url_or_uid)
    if m:
        return m.group(1)
    q = urllib.parse.urlencode({"url": url_or_uid})
    res = http_get_json(f"{dtk_url}/api/douyin/web/get_sec_user_id?{q}")
    sec_uid = res.get("data") if isinstance(res.get("data"), str) else (res.get("data") or {}).get("sec_user_id")
    if not sec_uid:
        raise RuntimeError("无法从链接解析账号。")
    return str(sec_uid)


class IncompleteExport(RuntimeError):
    def __init__(self, reason: str, records: list[dict[str, Any]]):
        super().__init__(reason)
        self.records = records


def fetch_all_user_posts(dtk_url: str, sec_uid: str, max_pages: int = 80) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    cursor = "0"
    visited = {cursor}
    for page in range(1, max_pages + 1):
        q = urllib.parse.urlencode({"sec_user_id": sec_uid, "max_cursor": cursor, "count": 20})
        try:
            res = http_get_json(f"{dtk_url}/api/douyin/web/fetch_user_post_videos?{q}")
            data = res.get("data") or {}
            items = data.get("aweme_list")
            if res.get("code", 200) != 200 or data.get("status_code", 0) != 0:
                raise IncompleteExport(f"第 {page} 页接口错误，请检查服务状态或授权", records)
            more = data.get("has_more")
            if not isinstance(items, list) or (not items and more not in (0, "0")):
                raise IncompleteExport(f"第 {page} 页数据缺失", records)
            for item in items:
                rec = normalize_aweme(item)
                if not rec["id"].isdigit():
                    raise IncompleteExport(f"第 {page} 页作品 ID 缺失", records)
                if rec["id"] not in seen_ids:
                    seen_ids.add(rec["id"])
                    records.append(rec)
            print(f"  已拉取第 {page} 页，累计 {len(records)} 条作品...")
            if more in (0, "0"):
                return records
            cursor = str(data.get("max_cursor") or 0)
            if more not in (1, "1") or not cursor.isdigit() or cursor in visited:
                raise IncompleteExport(f"第 {page} 页未确认结束或游标异常", records)
            visited.add(cursor)
        except InvalidPost as exc:
            raise IncompleteExport(f"第 {page} 页{exc}", records) from exc
        except (AttributeError, OSError, ValueError, TypeError, OverflowError) as exc:
            raise IncompleteExport(f"第 {page} 页请求或解析失败（{type(exc).__name__}）", records) from exc
        if page < max_pages:
            time.sleep(0.4)
    raise IncompleteExport(f"已达到 {max_pages} 页上限，仍有更多作品", records)


def fetch_single_video(dtk_url: str, video_id: str) -> dict[str, Any]:
    q = urllib.parse.urlencode({"aweme_id": video_id})
    res = http_get_json(f"{dtk_url}/api/douyin/web/fetch_one_video?{q}")
    detail = (res.get("data") or {}).get("aweme_detail") or res.get("data") or {}
    rec = normalize_aweme(detail)
    if rec["id"] != video_id:
        raise RuntimeError("返回的作品 ID 和请求不一致。")
    return rec


class LocalFunASR:
    def __init__(self, model_dir: str) -> None:
        from funasr_onnx import CT_Transformer, Fsmn_vad, Paraformer

        root = Path(model_dir)
        if not (root / "asr").is_dir():
            raise RuntimeError(f"FunASR 模型目录缺少 asr 子目录：{root}")
        self.asr = Paraformer(str(root / "asr"), batch_size=1, quantize=True)
        self.vad = Fsmn_vad(str(root / "vad"), quantize=True) if (root / "vad").is_dir() else None
        self.punc = CT_Transformer(str(root / "punc"), quantize=True) if (root / "punc").is_dir() else None

    def transcribe_wav(self, wav_path: Path) -> str:
        text_parts: list[str] = []
        if self.vad is not None:
            segments = self.vad(str(wav_path))
            seg_list = segments[0] if segments and isinstance(segments[0], list) else []
            if not seg_list:
                return ""
            res = self.asr([str(wav_path)])
        else:
            res = self.asr([str(wav_path)])
        for item in res or []:
            preds = item.get("preds") if isinstance(item, dict) else item
            if isinstance(preds, (list, tuple)) and preds:
                text_parts.append(str(preds[0]))
            elif isinstance(preds, str):
                text_parts.append(preds)
        raw_text = "".join(text_parts).strip()
        if not raw_text:
            return ""
        if self.punc is not None:
            try:
                punc_res = self.punc(raw_text)
                if isinstance(punc_res, (list, tuple)) and punc_res:
                    return str(punc_res[0]).strip()
                if isinstance(punc_res, str):
                    return punc_res.strip()
            except Exception:
                return raw_text
        return raw_text


def extract_wav(media_path: Path, wav_path: Path) -> None:
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(media_path),
        "-vn", "-ac", "1", "-ar", "16000", "-f", "wav", str(wav_path),
    ]
    subprocess.run(cmd, check=True)


def transcribe_records(
    records: list[dict[str, Any]],
    out_dir: Path,
    dtk_url: str,
    model_dir: str,
) -> tuple[int, int, int]:
    t_dir = out_dir / "transcripts"
    t_dir.mkdir(parents=True, exist_ok=True)
    asr_engine: LocalFunASR | None = None
    done_count = 0
    empty_count = 0
    failed_count = 0

    for idx, rec in enumerate(records, start=1):
        vid = rec["id"]
        cache_file = t_dir / f"{vid}.txt"
        if cache_file.is_file():
            cached = cache_file.read_text(encoding="utf-8").strip()
            if cached:
                rec["_text"] = cached
                if cached == EMPTY_SPEECH:
                    empty_count += 1
                    print(f"  [{idx}/{len(records)}] 命中断点缓存（无有效口播）：{rec['title'][:28]}")
                else:
                    done_count += 1
                    print(f"  [{idx}/{len(records)}] 命中断点缓存：{rec['title'][:28]}")
                continue

        if asr_engine is None:
            print("正在加载本地 FunASR ONNX 模型...")
            asr_engine = LocalFunASR(model_dir)

        media_url = rec.get("_media_url") or ""
        if not media_url and rec["url"]:
            try:
                refreshed = fetch_single_video(dtk_url, vid)
                media_url = refreshed.get("_media_url") or ""
            except Exception:
                media_url = ""

        if not media_url:
            rec["_text"] = ""
            failed_count += 1
            print(f"  [{idx}/{len(records)}] 无可下载媒体流，跳过：{rec['title'][:28]}")
            continue

        with tempfile.TemporaryDirectory(prefix="douyin_get_") as tmp:
            tmp_dir = Path(tmp)
            media_path = tmp_dir / f"{vid}.mp4"
            wav_path = tmp_dir / f"{vid}.wav"
            try:
                download_file(media_url, media_path)
                extract_wav(media_path, wav_path)
                text = asr_engine.transcribe_wav(wav_path)
                result_text = text if text else EMPTY_SPEECH
                pending = cache_file.with_suffix(".tmp")
                pending.write_text(result_text, encoding="utf-8")
                pending.replace(cache_file)
                rec["_text"] = result_text
                if text:
                    done_count += 1
                    print(f"  [{idx}/{len(records)}] 转写完成（{len(text)} 字）：{rec['title'][:28]}")
                else:
                    empty_count += 1
                    print(f"  [{idx}/{len(records)}] 无有效口播语音：{rec['title'][:28]}")
            except Exception as exc:
                rec["_text"] = ""
                failed_count += 1
                print(f"  [{idx}/{len(records)}] 转写失败（已清理临时文件）：{rec['title'][:24]} -> {exc}")
            # TemporaryDirectory 退出时自动删除所有临时视频与 wav 文件

    return done_count, empty_count, failed_count


def export_artifacts(
    all_records: list[dict[str, Any]],
    transcribed_records: list[dict[str, Any]],
    out_dir: Path,
    label: str,
    mode: str,
    top_n: int,
) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []

    sorted_all = sorted(all_records, key=lambda r: r["digg"], reverse=True)
    clean_all = [{k: v for k, v in r.items() if k != "_media_url"} for r in sorted_all]

    p_full_json = out_dir / "all-videos-with-text.json"
    if mode == "meta" and p_full_json.is_file():
        # Reserve a unique directory so repeated runs cannot overwrite older snapshots.
        archive = out_dir / "archive"
        archive.mkdir(exist_ok=True)
        snapshot = Path(tempfile.mkdtemp(prefix="snapshot-", dir=archive)) / p_full_json.name
        p_full_json.rename(snapshot)
        print(f"上次含逐字稿的 JSON 已归档到 {snapshot}")

    # 1. all-videos.json (直连 douyin-account-diagnosis)
    p_json = out_dir / "all-videos.json"
    p_json.write_text(
        json.dumps([{k: v for k, v in r.items() if k != "_text"} for r in clean_all], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    written.append(p_json)

    # 2. 全部作品数据 CSV & MD
    p_csv = out_dir / f"{label}_全部{len(clean_all)}条作品数据.csv"
    with open(p_csv, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["排名", "发布日期", "视频ID", "标题/发布文案", "点赞量", "收藏量", "评论量", "转发量", "视频链接"])
        for rank, r in enumerate(clean_all, start=1):
            writer.writerow([rank, r["date"], r["id"], r["desc"] or r["title"], r["digg"], r["collect"], r["comment"], r["share"], r["url"]])
    written.append(p_csv)

    p_md = out_dir / f"{label}_全部{len(clean_all)}条作品数据.md"
    md_lines = [
        f"# {label} — 全部 {len(clean_all)} 条作品数据（按点赞量降序）",
        "",
        "| 排名 | 发布日期 | 点赞 | 收藏 | 评论 | 转发 | 标题 / 发布文案 | 链接 |",
        "| :---: | --- | ---: | ---: | ---: | ---: | --- | --- |",
    ]
    for rank, r in enumerate(clean_all, start=1):
        safe_desc = (r["desc"] or r["title"]).replace("|", "\\|").replace("\n", " ")
        link = f"[打开]({r['url']})" if r["url"] else "模拟"
        md_lines.append(
            f"| {rank} | {r['date']} | {r['digg']} | {r['collect']} | {r['comment']} | {r['share']} | {safe_desc} | {link} |"
        )
    p_md.write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    written.append(p_md)

    # 3. 含逐字稿产物（mode != meta）
    if mode != "meta" and transcribed_records:
        p_full_json.write_text(json.dumps(clean_all, ensure_ascii=False, indent=2), encoding="utf-8")
        written.append(p_full_json)

        tag = f"Top{len(transcribed_records)}" if mode == "top" else f"全部{len(transcribed_records)}条"
        p_tcsv = out_dir / f"{label}_{tag}_含完整口播逐字稿.csv"
        with open(p_tcsv, "w", encoding="utf-8-sig", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(["排名", "发布日期", "视频ID", "标题/发布文案", "点赞量", "收藏量", "评论量", "转发量", "视频链接", "口播逐字稿"])
            for rank, r in enumerate(transcribed_records, start=1):
                writer.writerow([rank, r["date"], r["id"], r["desc"] or r["title"], r["digg"], r["collect"], r["comment"], r["share"], r["url"], r["_text"]])
        written.append(p_tcsv)

        p_tmd = out_dir / f"{label}_{tag}_含完整口播逐字稿.md"
        tmd_lines = [
            f"# {label} — {tag} 作品与完整口播逐字稿",
            "",
            "> 数据来源：本地 DTK + FunASR ONNX 离线语音转文字（已自动清理临时视频文件，仅保留纯文字）。",
            "",
        ]
        for rank, r in enumerate(transcribed_records, start=1):
            tmd_lines.extend([
                f"## {rank}. {r['desc'] or r['title']}",
                "",
                f"- **发布日期**：{r['date']} ｜ **点赞**：{r['digg']} ｜ **收藏**：{r['collect']} ｜ **评论**：{r['comment']} ｜ **转发**：{r['share']}",
                f"- **视频链接**：{r['url']}",
                "",
                "### 口播逐字稿",
                "",
                r["_text"] or "（转写失败，请重试）",
                "",
                "---",
                "",
            ])
        p_tmd.write_text("\n".join(tmd_lines), encoding="utf-8")
        written.append(p_tmd)

    return written


def main() -> int:
    parser = argparse.ArgumentParser(description="douyin-get：0 API 费离线获取抖音作品数据与口播逐字稿")
    parser.add_argument("target", nargs="?", default="", help="抖音主页/视频链接、分享文案、sec_uid 或视频 ID")
    parser.add_argument("--mode", choices=["meta", "top", "all"], default="top", help="meta=仅数据表；top=全量表+TopN逐字稿；all=全量表+全量逐字稿")
    parser.add_argument("--top", type=int, default=10, help="mode=top 时按点赞降序转写条数（默认 10）")
    parser.add_argument("--out", default="", help="输出目录（默认自动按博主名创建）")
    parser.add_argument("--dtk-url", default=DEFAULT_DTK_URL, help="本地 DTK 服务地址（默认 http://127.0.0.1:80）")
    parser.add_argument("--model-dir", default=find_default_model_dir(), help="FunASR ONNX 模型目录（含 asr/vad/punc）")
    parser.add_argument("--demo", action="store_true", help="用 24 条模拟数据演示导出，不联网、不转写")
    parser.add_argument("--check-env", action="store_true", help="仅运行环境自检")
    args = parser.parse_args()

    dtk_url = args.dtk_url.rstrip("/")
    if args.mode == "top" and args.top < 1:
        parser.error("--top 需要正整数")
    if args.demo:
        if args.target or args.check_env:
            parser.error("--demo 不能与真实目标或 --check-env 同时使用")
        folder = Path(args.out or "demo-export")
        if folder.exists() and (not folder.is_dir() or any(folder.iterdir())):
            parser.error("演示需要一个新的或空的输出目录，以免覆盖已有数据")
        sample = Path(__file__).resolve().parents[1] / "examples" / "posts.json"
        records = [normalize_aweme(row) for row in json.loads(sample.read_text(encoding="utf-8"))]
        for rec in records:
            rec["url"] = ""
        export_artifacts(records, [], folder, "模拟账号", "meta", 0)
        print(f"已导出 {len(records)} 条模拟作品到 {folder}，未联网、未转写。")
        return 0
    if args.check_env:
        return check_env(dtk_url, args.model_dir, args.mode)

    if not args.target:
        parser.print_help()
        return 1

    try:
        kind, val = extract_target(args.target)
        if kind == "video_id":
            print("识别为单条作品。")
            records = [fetch_single_video(dtk_url, val)]
            label = sanitize_filename(records[0]["author"] or records[0]["id"])
            mode = "all" if args.mode != "meta" else "meta"
        else:
            print("正在解析博主主页...")
            sec_uid = resolve_sec_uid(dtk_url, val)
            print("开始分页拉取公开作品...")
            records = fetch_all_user_posts(dtk_url, sec_uid)
            if not records:
                print("ERROR：未拉取到任何公开作品（可能为主页私密、Cookie 失效或触发限流）。", file=sys.stderr)
                return 2
            label = sanitize_filename(records[0]["author"] or sec_uid[:12])
            mode = args.mode
    except IncompleteExport as exc:
        print(f"ERROR：{exc}。本次数据不完整，不用于全量诊断。", file=sys.stderr)
        if exc.records:
            base = Path(args.out) if args.out else Path.cwd() / f"{sanitize_filename(exc.records[0]['author'] or sec_uid[:12])}-export"
            partial = base / "partial" / f"partial-{time.time_ns()}.json"
            partial.parent.mkdir(parents=True, exist_ok=True)
            rows = [{k: v for k, v in r.items() if not k.startswith("_")} for r in exc.records]
            partial.write_text(json.dumps({"complete": False, "items": rows}, ensure_ascii=False), encoding="utf-8")
            print(f"已单独保留 {len(rows)} 条记录：{partial}。之前的完整导出未更新。", file=sys.stderr)
        return 3
    except ValueError as exc:
        print(f"ERROR：{exc}", file=sys.stderr)
        return 2
    except Exception as exc:
        print(f"ERROR：请求失败（{type(exc).__name__}），短链请改用完整链接。", file=sys.stderr)
        print("提示：请先运行 `python scripts/douyin_get.py --check-env` 排查本地 DTK 服务状态。", file=sys.stderr)
        return 2

    out_dir = Path(args.out) if args.out else Path.cwd() / f"{label}-export"
    sorted_records = sorted(records, key=lambda r: r["digg"], reverse=True)

    transcribed_target: list[dict[str, Any]] = []
    if mode == "top":
        transcribed_target = sorted_records[: max(1, args.top)]
    elif mode == "all":
        transcribed_target = sorted_records

    done_count, empty_count, failed_count = (0, 0, 0)
    if transcribed_target:
        print(f"开始离线转写 {len(transcribed_target)} 条视频（转完即删临时文件）...")
        try:
            done_count, empty_count, failed_count = transcribe_records(transcribed_target, out_dir, dtk_url, args.model_dir)
        except (ImportError, OSError, RuntimeError, ValueError) as exc:
            print(f"ERROR：转写未完成（{type(exc).__name__}），请检查模型与依赖，或改用 --mode meta。", file=sys.stderr)
            return 4

    try:
        written = export_artifacts(records, transcribed_target, out_dir, label, mode, args.top)
    except OSError as exc:
        print(f"ERROR：归档或写入导出文件失败，请检查输出目录。{exc}", file=sys.stderr)
        return 2
    print("\n=== douyin-get 完成 ===")
    print(f"- 作品总数：{len(records)} 条")
    if transcribed_target:
        print(f"- 转写结果：成功 {done_count} 条 / 无有效口播 {empty_count} 条 / 失败 {failed_count} 条（临时视频已全部自动清理）")
    print(f"- 输出目录：{out_dir.resolve()}")
    for p in written:
        print(f"  - {p.name}")
    if failed_count:
        print("存在转写失败，重跑可重试失败项。", file=sys.stderr)
        return 4
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
