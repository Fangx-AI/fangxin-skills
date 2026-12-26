"""Offline DTK fixtures. No platform access, cookies, models or downloads."""
import contextlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/douyin-get/scripts"))
import douyin_get as dg

SLICE = ROOT / "skills/douyin-account-diagnosis/scripts/slice_douyin_data.mjs"
VIDEO = "7000000000000000001"
SHORT = "https://v.douyin.com/sample/"
ITEM = {"aweme_id": VIDEO, "desc": "演示数据", "create_time": 1735750800,
        "statistics": {"digg_count": 42, "share_count": 3, "collect_count": 9, "comment_count": 7}}


def page(items, more=0, cursor=0):
    return {"data": {"aweme_list": items, "has_more": more, "max_cursor": cursor}}


class ExportTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.out = Path(temp.name)
        for name in ("http_get_json", "LocalFunASR", "download_file", "extract_wav"):
            ctx = patch.object(dg, name)
            setattr(self, name, ctx.start())
            self.addCleanup(ctx.stop)
        sleep = patch.object(dg.time, "sleep")
        sleep.start()
        self.addCleanup(sleep.stop)

    def test_counter_presence_from_response_to_diagnosis(self):
        for stats in ({}, {**ITEM["statistics"], "collect_count": None},
                      {**ITEM["statistics"], "share_count": -1},
                      {**ITEM["statistics"], "digg_count": False}):
            bad = {**ITEM, "aweme_id": "7000000000000000002", "statistics": stats}
            self.http_get_json.return_value = page([ITEM, bad])
            with self.assertRaisesRegex(dg.IncompleteExport, bad["aweme_id"]) as failure:
                dg.fetch_all_user_posts("http://localhost", "sample")
            self.assertEqual(len(failure.exception.records), 1)
            self.assertFalse((self.out / "all-videos.json").exists())
        zero = {**ITEM, "statistics": {**ITEM["statistics"], "digg_count": 0}, "digg": 345}
        alias = {**ITEM, "aweme_id": "7000000000000000002", "statistics": {}, "digg": "900",
                 "comment": 0, "share": 0, "collect": "0"}
        self.http_get_json.return_value = page([zero, alias])
        records = dg.fetch_all_user_posts("http://localhost", "sample")
        dg.export_artifacts(records, [], self.out, "demo", "meta", 0)
        for path in [self.out / "all-videos.json", next(self.out.glob("*.csv"))]:
            self.assertEqual(json.loads(self.diagnose(path).stdout)["overall"]["avgDigg"], 450)

    def cli(self, *args):
        with patch.object(sys, "argv", ["cli", "--out", str(self.out), *args]):
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                return dg.main()

    def diagnose(self, source):
        return subprocess.run(["node", str(SLICE), str(source), "--json"],
                              capture_output=True, encoding="utf8", timeout=15)

    def test_short_links(self):
        for dest, expected in [(f"https://www.douyin.com/video/{VIDEO}?x=y", "video_id"),
                               ("https://www.iesdouyin.com/share/user/MS4wDemo/", "profile_url")]:
            with patch.object(dg.urllib.request, "build_opener") as opener:
                opener.return_value.open.side_effect = HTTPError(
                    SHORT, 302, "", {"Location": dest}, io.BytesIO())
                self.assertEqual(dg.extract_target("分享 " + SHORT)[0], expected)
        with patch.object(dg.urllib.request, "build_opener") as opener:
            opener.return_value.open.side_effect = HTTPError(
                SHORT, 302, "", {"Location": "https://example.org/"}, io.BytesIO())
            self.assertEqual(self.cli(SHORT), 2)
            self.http_get_json.assert_not_called()

    def test_modal_is_not_a_profile(self):
        url = f"https://www.douyin.com/user/MS4wDemo?modal_id={VIDEO}"
        self.assertEqual(dg.extract_target(url), ("video_id", VIDEO))
        with self.assertRaises(ValueError):
            dg.extract_target(url + "invalid")

    def test_share_text_without_spaces(self):
        for path in (f"video/{VIDEO}", f"note/{VIDEO}", f"user/MS4wDemo?modal_id={VIDEO}"):
            with self.subTest(path=path):
                self.assertEqual(dg.extract_target(f"看https://www.douyin.com/{path}太实用了"),
                                 ("video_id", VIDEO))
        with patch.object(dg, "expand_short_url", return_value=("video_id", VIDEO)) as expand:
            dg.extract_target(f"分享{SHORT}复制链接")
            expand.assert_called_once_with(SHORT)
        for path in (f"video/{VIDEO}abc", f"video/{VIDEO}1234"):
            with self.assertRaises(ValueError):
                dg.extract_target(f"https://www.douyin.com/{path}看这里")

    def test_invalid_create_time_preserves_last_complete_export(self):
        old = self.out / "all-videos.json"
        full = self.out / "all-videos-with-text.json"
        old.write_bytes(b'[{"id":"old"}]')
        full.write_bytes(b'[{"id":"old","_text":"keep"}]')
        for value in (None, 0, "0", -1, True, 1735750800.5, "bad", 1735750800000, 10**50):
            with self.subTest(value=value):
                bad = {**ITEM, "create_time": value}
                self.http_get_json.return_value = page([{**ITEM, "aweme_id": "7000000000000000002"}, bad])
                self.assertEqual(self.cli("MS4wDemo", "--mode", "meta"), 3)
                self.http_get_json.return_value = {"data": bad}
                self.assertEqual(self.cli(VIDEO, "--mode", "meta"), 2)
                self.assertEqual(old.read_bytes(), b'[{"id":"old"}]')
                self.assertEqual(full.read_bytes(), b'[{"id":"old","_text":"keep"}]')
        self.assertFalse(list(self.out.glob("*.csv")))
        self.assertEqual(dg.normalize_aweme({**ITEM, "create_time": "1735750800"})["date"], "2025-01-02")

    def test_meta_archives_prior_text_snapshots_without_overwriting(self):
        full = self.out / "all-videos-with-text.json"
        self.http_get_json.return_value = page([ITEM])
        snapshots = [b'[{"id":"old","_text":"first"}]', b'[{"id":"old","_text":"second"}]']
        for snapshot in snapshots:
            full.write_bytes(snapshot)
            self.assertEqual(self.cli("MS4wDemo", "--mode", "meta"), 0)
            self.assertFalse(full.exists())
        self.assertCountEqual([p.read_bytes() for p in (self.out / "archive").rglob("*.json")], snapshots)
        self.assertEqual(json.loads(self.diagnose(self.out).stdout)["topDigg"][0]["id"], VIDEO)

    def test_demo_refuses_nonempty_directory(self):
        old = self.out / "all-videos.json"
        old.write_text("[]")
        with self.assertRaises(SystemExit) as error:
            self.cli("--demo")
        self.assertEqual(error.exception.code, 2)
        self.assertEqual(old.read_text(), "[]")

    def test_meta_uses_only_dtk(self):
        self.http_get_json.return_value = {"paths": {"/api/douyin/web/" + name: {}
            for name in ["fetch_user_post_videos", "fetch_one_video", "get_sec_user_id"]}}
        self.assertEqual(self.cli("--check-env", "--mode", "meta"), 0)
        self.http_get_json.return_value = {"paths": {}}
        self.assertEqual(self.cli("--check-env", "--mode", "meta"), 1)

    def test_incomplete_never_replaces_complete_export(self):
        old = self.out / "all-videos.json"
        old.write_text("[]")
        for last in [page([], 1), page([ITEM], 1, "7"), TimeoutError(), {"code": 429}]:
            self.http_get_json.side_effect = [page([ITEM], 1, 7), last]
            self.assertEqual(self.cli("MS4wDemo"), 3)
            self.assertEqual(old.read_text(), "[]")
        partial = next((self.out / "partial").glob("*.json"))
        self.assertNotIn("_media_url", partial.read_text(encoding="utf8"))
        result = self.diagnose(partial)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("不完整", result.stderr)
        self.http_get_json.side_effect = [page([ITEM], 1, 7)]
        with self.assertRaises(dg.IncompleteExport):
            dg.fetch_all_user_posts("dummy", "MS4wDemo", max_pages=1)

    def test_metadata_roundtrip(self):
        self.http_get_json.side_effect = [page([ITEM], 1, 8), page([ITEM], "0")]
        self.assertEqual(self.cli("MS4wDemo", "--mode", "meta"), 0)
        self.LocalFunASR.assert_not_called()
        for path in [self.out, next(self.out.glob("*.csv"))]:
            result = self.diagnose(path)
            self.assertEqual(result.returncode, 0, result.stderr)
            report = json.loads(result.stdout)
            self.assertEqual(report["meta"]["totalVideos"], 1)
            row = report["recentWindow"]["items"][0]
            self.assertEqual(row["id"], VIDEO)
            self.assertEqual([row[k] for k in ("digg", "share", "collect", "comment")], [42, 3, 9, 7])
            self.assertEqual(row["date"], "2025-01-02")

    def test_transient_failure_retries_and_success_is_cached(self):
        self.http_get_json.side_effect = [{"data": ITEM}, TimeoutError()]
        self.assertEqual(self.cli(VIDEO), 4)
        cache = self.out / "transcripts" / f"{VIDEO}.txt"
        self.assertFalse(cache.exists())
        self.http_get_json.side_effect = None
        self.http_get_json.return_value = {"data": {**ITEM, "video": {"play_addr": {"url_list": ["mock"]}}}}
        self.LocalFunASR.return_value.transcribe_wav.return_value = "一段用于验证转写结果进入下游账号诊断的虚构口播内容。"
        for _ in range(2):
            self.assertEqual(self.cli(VIDEO), 0)
        self.download_file.assert_called_once()
        self.assertFalse(self.download_file.call_args.args[1].parent.exists())
        self.assertEqual(json.loads(self.diagnose(self.out).stdout)["meta"]["transcriptCount"], 1)

    def test_empty_speech_placeholder_hits_cache(self):
        cache_dir = self.out / "transcripts"
        cache_dir.mkdir()
        cache = cache_dir / f"{VIDEO}.txt"
        cache.write_text("（无有效口播语音）", encoding="utf8")
        self.http_get_json.return_value = {"data": {**ITEM, "video": {"play_addr": {"url_list": ["mock"]}}}}
        buf = io.StringIO()
        with patch.object(sys, "argv", ["cli", "--out", str(self.out), VIDEO]):
            with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(dg.main(), 0)
        self.download_file.assert_not_called()
        self.LocalFunASR.assert_not_called()
        self.assertIn("成功 0 条 / 无有效口播 1 条 / 失败 0 条", buf.getvalue())
        self.assertEqual(cache.read_text(encoding="utf8"), "（无有效口播语音）")

    def test_cache_write_failure_counts_once_as_failure(self):
        self.http_get_json.return_value = {"data": {**ITEM, "video": {"play_addr": {"url_list": ["mock"]}}}}
        self.LocalFunASR.return_value.transcribe_wav.return_value = "一段用于验证转写结果进入下游账号诊断的虚构口播内容。"
        original = Path.write_text

        def boom(path, *args, **kwargs):
            if path.suffix == ".tmp" and path.parent.name == "transcripts":
                raise OSError("disk full")
            return original(path, *args, **kwargs)

        buf = io.StringIO()
        with patch.object(Path, "write_text", boom), patch.object(sys, "argv", ["cli", "--out", str(self.out), VIDEO]):
            with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(dg.main(), 4)
        text = buf.getvalue()
        self.assertIn("成功 0 条 / 无有效口播 0 条 / 失败 1 条", text)
        self.assertNotIn("成功 1 条", text)
        self.assertFalse((self.out / "transcripts" / f"{VIDEO}.txt").exists())


if __name__ == "__main__":
    unittest.main()
