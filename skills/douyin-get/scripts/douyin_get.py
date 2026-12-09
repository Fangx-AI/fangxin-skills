#!/usr/bin/env python3
"""
douyin-get: 0 API 费，串联本地 Douyin_TikTok_Download_API (DTK) + FunASR ONNX
一键获取抖音博主全量作品数据表与离线带标点口播逐字稿（转完即删临时视频，支持断点续传）。

用法：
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
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

TZ_CN = dt.timezone(dt.timedelta(hours=8))
DEFAULT_DTK_URL = os.environ.get("DTK_BASE_URL", "http://127.0.0.1:80").rstrip("/")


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


def check_env(dtk_url: str, model_dir: str) -> int:
    print("=== douyin-get 环境自检 ===")
    ok_all = True

    # 1. DTK
    dtk_ok = False
    for probe in (f"{dtk_url}/docs", f"{dtk_url}/"):
        try:
            req = urllib.request.Request(probe, method="GET")
            with urllib.request.urlopen(req, timeout=5) as resp:
                if resp.status < 500:
                    dtk_ok = True
                    break
        except Exception:
            continue
    print(f"[{'OK' if dtk_ok else 'MISSING'}] 本地 DTK 服务：{dtk_url}")
    if not dtk_ok:
        ok_all = False
        print("  -> 请先启动 Douyin_TikTok_Download_API，或通过 --dtk-url / DTK_BASE_URL 指定端口。")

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
    asr_ok = (mroot / "asr").is_dir()
    vad_ok = (mroot / "vad").is_dir()
    punc_ok = (mroot / "punc").is_dir()
    models_ok = asr_ok and vad_ok and punc_ok
    print(
        f"[{'OK' if models_ok else 'MISSING'}] FunASR ONNX 模型目录：{mroot} "
        f"(asr={'OK' if asr_ok else '缺'}, vad={'OK' if vad_ok else '缺'}, punc={'OK' if punc_ok else '缺'})"
    )
    if not models_ok:
        ok_all = False
        print("  -> 请参考 references/setup-guide.md 下载 asr/vad/punc 模型，或用 --model-dir / FUNASR_MODEL_DIR 指定路径。")

    return 0 if ok_all else 1


def extract_target(raw_input: str) -> tuple[str, str]:
    """返回 (kind, value): kind in {'video_url', 'profile_url', 'sec_uid', 'video_id'}"""
    text = raw_input.strip()
    url_match = re.search(r"https?://[^\s]+", text)
    if url_match:
        url = url_match.group(0).rstrip("，。！？,;!)]\"'")
        if "/video/" in url or "/note/" in url:
            return ("video_url", url)
        return ("profile_url", url)
    if text.startswith("MS4w"):
        return ("sec_uid", text)
    if re.fullmatch(r"\d{15,22}", text):
        return ("video_id", text)
    return ("profile_url", text)


def format_date_cn(ts: int | None) -> str:
    if not ts:
        return "unknown"
    return dt.datetime.fromtimestamp(int(ts), tz=TZ_CN).strftime("%Y-%m-%d")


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
    music = item.get("music") or {}
    m_urls = (music.get("play_url") or {}).get("url_list") or []
    return str(m_urls[0]) if m_urls else ""


def normalize_aweme(item: dict[str, Any]) -> dict[str, Any]:
    aweme_id = str(item.get("aweme_id") or item.get("id") or "").strip()
    stats = item.get("statistics") or {}
    desc = str(item.get("desc") or "").strip()
    title = re.sub(r"#[^\s#]+", "", desc).strip() or desc or "(无标题)"
    create_time = int(item.get("create_time") or 0)
    author_name = str((item.get("author") or {}).get("nickname") or "").strip()
    return {
        "id": aweme_id,
        "create_time": create_time,
        "date": format_date_cn(create_time),
        "author": author_name,
        "title": title[:120],
        "desc": desc,
        "caption": extract_hashtags(desc),
        "digg": int(stats.get("digg_count") or item.get("digg") or 0),
        "collect": int(stats.get("collect_count") or item.get("collect") or 0),
        "comment": int(stats.get("comment_count") or item.get("comment") or 0),
        "share": int(stats.get("share_count") or item.get("share") or 0),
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
        raise RuntimeError(f"无法从链接解析 sec_uid（DTK 返回：{json.dumps(res, ensure_ascii=False)[:200]}）")
    return str(sec_uid)


def fetch_all_user_posts(dtk_url: str, sec_uid: str, max_pages: int = 80) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    cursor = 0
    for page in range(1, max_pages + 1):
        q = urllib.parse.urlencode({"sec_user_id": sec_uid, "max_cursor": cursor, "count": 20})
        res = http_get_json(f"{dtk_url}/api/douyin/web/fetch_user_post_videos?{q}")
        data = res.get("data") or {}
        aweme_list = data.get("aweme_list") or []
        if not aweme_list:
            break
        for item in aweme_list:
            rec = normalize_aweme(item)
            if rec["id"] and rec["id"] not in seen_ids:
                seen_ids.add(rec["id"])
                records.append(rec)
        has_more = data.get("has_more")
        next_cursor = data.get("max_cursor") or 0
        print(f"  已拉取第 {page} 页，累计 {len(records)} 条作品...")
        if not has_more or not next_cursor or next_cursor == cursor:
            break
        cursor = next_cursor
        time.sleep(0.4)
    return records


def fetch_single_video(dtk_url: str, target_kind: str, target_val: str) -> dict[str, Any]:
    if target_kind == "video_id":
        q = urllib.parse.urlencode({"aweme_id": target_val})
        res = http_get_json(f"{dtk_url}/api/douyin/web/fetch_one_video?{q}")
        detail = (res.get("data") or {}).get("aweme_detail") or res.get("data") or {}
    else:
        q = urllib.parse.urlencode({"url": target_val, "minimal": "false"})
        res = http_get_json(f"{dtk_url}/api/hybrid/video_data?{q}")
        detail = res.get("data") or {}
    rec = normalize_aweme(detail)
    if not rec["id"]:
        raise RuntimeError(f"未能解析单条视频数据（DTK 返回：{json.dumps(res, ensure_ascii=False)[:200]}）")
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
) -> tuple[int, int]:
    t_dir = out_dir / "transcripts"
    t_dir.mkdir(parents=True, exist_ok=True)
    asr_engine: LocalFunASR | None = None
    done_count = 0
    empty_count = 0

    for idx, rec in enumerate(records, start=1):
        vid = rec["id"]
        cache_file = t_dir / f"{vid}.txt"
        if cache_file.is_file():
            cached = cache_file.read_text(encoding="utf-8").strip()
            rec["_text"] = cached
            if cached and cached != "（无有效口播语音）":
                done_count += 1
            else:
                empty_count += 1
            print(f"  [{idx}/{len(records)}] 命中断点缓存：{rec['title'][:28]}")
            continue

        if asr_engine is None:
            print("正在加载本地 FunASR ONNX 模型...")
            asr_engine = LocalFunASR(model_dir)

        media_url = rec.get("_media_url") or ""
        if not media_url and rec["url"]:
            try:
                refreshed = fetch_single_video(dtk_url, "video_id", vid)
                media_url = refreshed.get("_media_url") or ""
            except Exception:
                media_url = ""

        if not media_url:
            rec["_text"] = "（无有效口播语音）"
            cache_file.write_text(rec["_text"], encoding="utf-8")
            empty_count += 1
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
                if text:
                    rec["_text"] = text
                    done_count += 1
                    print(f"  [{idx}/{len(records)}] 转写完成（{len(text)} 字）：{rec['title'][:28]}")
                else:
                    rec["_text"] = "（无有效口播语音）"
                    empty_count += 1
                    print(f"  [{idx}/{len(records)}] 无有效口播语音：{rec['title'][:28]}")
                cache_file.write_text(rec["_text"], encoding="utf-8")
            except Exception as exc:
                rec["_text"] = ""
                empty_count += 1
                print(f"  [{idx}/{len(records)}] 转写失败（已清理临时文件）：{rec['title'][:24]} -> {exc}")
            # TemporaryDirectory 退出时自动删除所有临时视频与 wav 文件

    return done_count, empty_count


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
        md_lines.append(
            f"| {rank} | {r['date']} | {r['digg']} | {r['collect']} | {r['comment']} | {r['share']} | {safe_desc} | [打开]({r['url']}) |"
        )
    p_md.write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    written.append(p_md)

    # 3. 含逐字稿产物（mode != meta）
    if transcribed_records:
        p_full_json = out_dir / "all-videos-with-text.json"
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
                r["_text"] or "（无有效口播语音）",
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
    parser.add_argument("--check-env", action="store_true", help="仅运行环境自检")
    args = parser.parse_args()

    dtk_url = args.dtk_url.rstrip("/")
    if args.check_env:
        return check_env(dtk_url, args.model_dir)

    if not args.target:
        parser.print_help()
        return 1

    kind, val = extract_target(args.target)
    try:
        if kind in ("video_url", "video_id"):
            print(f"识别为单条视频：{val}")
            records = [fetch_single_video(dtk_url, kind, val)]
            label = sanitize_filename(records[0]["author"] or records[0]["id"])
            mode = "all" if args.mode != "meta" else "meta"
        else:
            print(f"正在解析博主 sec_uid：{val}")
            sec_uid = resolve_sec_uid(dtk_url, val)
            print(f"开始分页拉取博主全量作品（sec_uid={sec_uid[:20]}...）")
            records = fetch_all_user_posts(dtk_url, sec_uid)
            if not records:
                print("ERROR：未拉取到任何公开作品（可能为主页私密、Cookie 失效或触发限流）。", file=sys.stderr)
                return 2
            label = sanitize_filename(records[0]["author"] or sec_uid[:12])
            mode = args.mode
    except Exception as exc:
        print(f"ERROR：调用本地 DTK 失败（{dtk_url}）：{exc}", file=sys.stderr)
        print("提示：请先运行 `python scripts/douyin_get.py --check-env` 排查本地 DTK 服务状态。", file=sys.stderr)
        return 2

    out_dir = Path(args.out) if args.out else Path.cwd() / f"{label}-export"
    sorted_records = sorted(records, key=lambda r: r["digg"], reverse=True)

    transcribed_target: list[dict[str, Any]] = []
    if mode == "top":
        transcribed_target = sorted_records[: max(1, args.top)]
    elif mode == "all":
        transcribed_target = sorted_records

    done_count, empty_count = (0, 0)
    if transcribed_target:
        print(f"开始离线转写 {len(transcribed_target)} 条视频（转完即删临时文件）...")
        done_count, empty_count = transcribe_records(transcribed_target, out_dir, dtk_url, args.model_dir)

    written = export_artifacts(records, transcribed_target, out_dir, label, mode, args.top)
    print("\n=== douyin-get 完成 ===")
    print(f"- 作品总数：{len(records)} 条")
    if transcribed_target:
        print(f"- 转写结果：成功 {done_count} 条 / 无有效口播或跳过 {empty_count} 条（临时视频已全部自动清理）")
    print(f"- 输出目录：{out_dir.resolve()}")
    for p in written:
        print(f"  - {p.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
