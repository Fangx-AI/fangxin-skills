#!/usr/bin/env node
/**
 * 抖音账号作品数据与逐字稿确定性切片脚本（零外部依赖，Node.js >= 18）
 * 用法：
 *   node slice_douyin_data.mjs <目录|JSON文件|CSV文件> [--days 30] [--transcripts <逐字稿目录>] [--json]
 */

import fs from "node:fs";
import path from "node:path";

const COMMERCIAL_CUES = [
  "变现", "赚钱", "收费", "付费", "报价", "客单", "成交", "营收", "月营", "月入",
  "课程", "训练营", "社群", "咨询", "陪跑", "代运营", "交付", "方案", "服务",
  "客户", "老板", "企业", "B端", "C端", "团队", "两人", "一个人", "销售", "获客",
  "小黄车", "橱窗", "带货", "挂车", "佣金", "商单", "星图", "广告",
  "评论区", "主页", "置顶", "私信", "链接", "资料", "工具包", "加微", "粉丝群"
];

function parseArgs(argv) {
  const args = { input: "", days: 30, transcriptsDir: "", asJson: false };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--days" && argv[i + 1]) {
      args.days = Math.max(1, Number.parseInt(argv[++i], 10) || 30);
    } else if (token === "--transcripts" && argv[i + 1]) {
      args.transcriptsDir = argv[++i];
    } else if (token === "--json") {
      args.asJson = true;
    } else if (token === "-h" || token === "--help") {
      printUsage();
      process.exit(0);
    } else if (!token.startsWith("-") && !args.input) {
      args.input = token;
    }
  }
  return args;
}

function printUsage() {
  console.log(
    "用法：node slice_douyin_data.mjs <数据目录|JSON|CSV> [--days 30] [--transcripts <逐字稿目录>] [--json]"
  );
}

function cleanTranscript(raw) {
  if (!raw || typeof raw !== "string") return "";
  const lines = raw.split(/\r?\n/);
  const cleaned = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^https?:\/\/\S+$/i.test(trimmed)) continue;
    if (/^(画面显示|画面中|画面里|图片显示|视频画面)/.test(trimmed)) continue;
    cleaned.push(trimmed);
  }
  return cleaned.join("\n");
}

function parseTimestamp(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  }
  const str = String(value).trim();
  if (/^\d{10,13}$/.test(str)) {
    const num = Number(str);
    return num > 1e12 ? Math.floor(num / 1000) : num;
  }
  const parsed = Date.parse(str.replace(/\//g, "-"));
  return Number.isNaN(parsed) ? null : Math.floor(parsed / 1000);
}

function formatDate(ts) {
  if (!ts) return "unknown";
  const d = new Date(ts * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function toNum(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const s = v.trim().replace(/,/g, "");
    if (/^[\d.]+万$/i.test(s) || /^[\d.]+w$/i.test(s)) {
      return Math.round(Number.parseFloat(s) * 10000);
    }
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function parseCsv(content) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell);
      if (row.some((item) => item.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((item) => item.trim() !== "")) rows.push(row);
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.replace(/^\uFEFF/, "").trim());
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] ?? "";
    });
    return obj;
  });
}

function loadTranscriptMap(dirPath) {
  const map = new Map();
  if (!dirPath || !fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    return map;
  }
  for (const name of fs.readdirSync(dirPath)) {
    const full = path.join(dirPath, name);
    if (!fs.statSync(full).isFile()) continue;
    const ext = path.extname(name).toLowerCase();
    if (ext !== ".md" && ext !== ".txt") continue;
    const idMatch = name.match(/(\d{15,22})/);
    if (!idMatch) continue;
    try {
      const content = fs.readFileSync(full, "utf8");
      map.set(idMatch[1], content);
    } catch {
      // ignore unreadable single transcript
    }
  }
  return map;
}

function resolveInputFiles(inputPath, explicitTranscriptsDir) {
  if (!fs.existsSync(inputPath)) {
    throw new Error(`输入路径不存在：${inputPath}`);
  }
  const stat = fs.statSync(inputPath);
  if (stat.isFile()) {
    return { dataFile: inputPath, transcriptsDir: explicitTranscriptsDir || "" };
  }
  const candidates = [
    "all-videos-with-text.json",
    "all-videos.json",
    "videos.json",
    "videos.csv"
  ];
  let dataFile = "";
  for (const name of candidates) {
    const p = path.join(inputPath, name);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      dataFile = p;
      break;
    }
  }
  if (!dataFile) {
    const fallback = fs
      .readdirSync(inputPath)
      .find((f) => /\.(json|csv)$/i.test(f) && !f.startsWith("page"));
    if (fallback) dataFile = path.join(inputPath, fallback);
  }
  if (!dataFile) {
    throw new Error(`目录下未找到可解析的作品 JSON 或 CSV 文件：${inputPath}`);
  }
  const defaultTDir = path.join(inputPath, "transcripts");
  const transcriptsDir =
    explicitTranscriptsDir ||
    (fs.existsSync(defaultTDir) && fs.statSync(defaultTDir).isDirectory() ? defaultTDir : "");
  return { dataFile, transcriptsDir };
}

function extractHashtags(text) {
  if (!text) return [];
  const matches = text.match(/#([^\s#]+)/g) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase().trim()).filter(Boolean))];
}

function normalizeRecord(raw, transcriptMap) {
  const id = String(raw.id ?? raw.aweme_id ?? raw.video_id ?? raw["作品ID"] ?? "").trim();
  const title = String(raw.title ?? raw["标题"] ?? "").trim();
  const desc = String(raw.desc ?? raw["文案"] ?? raw["描述"] ?? title).trim();
  const caption = String(raw.caption ?? raw["话题"] ?? "").trim();
  const ts = parseTimestamp(
    raw.create_time ?? raw.publish_time ?? raw.date ?? raw["发布时间"] ?? raw["日期"]
  );
  const digg = toNum(raw.digg ?? raw.likes ?? raw.digg_count ?? raw["点赞"]);
  const comment = toNum(raw.comment ?? raw.comments ?? raw.comment_count ?? raw["评论"]);
  const share = toNum(raw.share ?? raw.shares ?? raw.share_count ?? raw["转发"] ?? raw["分享"]);
  const collect = toNum(raw.collect ?? raw.collects ?? raw.collect_count ?? raw["收藏"]);
  let rawText = String(
    raw._text ?? raw.transcript ?? raw.text ?? raw["逐字稿"] ?? raw["口播文案"] ?? ""
  );
  if (!rawText.trim() && id && transcriptMap.has(id)) {
    rawText = transcriptMap.get(id);
  }
  const cleanText = cleanTranscript(rawText);
  const tags = extractHashtags(`${caption} ${desc}`);
  return {
    id,
    create_time: ts,
    date: formatDate(ts),
    month: ts ? formatDate(ts).slice(0, 7) : "unknown",
    title: title || (desc ? desc.replace(/#[^\s#]+/g, "").trim().slice(0, 40) : "(无标题)"),
    desc,
    tags,
    digg,
    comment,
    share,
    collect,
    cleanText,
    hasTranscript: cleanText.length >= 20
  };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function avg(values) {
  if (!values.length) return 0;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

function pct(num, den) {
  if (!den) return "0.0%";
  return `${((num / den) * 100).toFixed(1)}%`;
}

function summarizeGroup(items) {
  const diggs = items.map((v) => v.digg);
  const collects = items.map((v) => v.collect);
  const comments = items.map((v) => v.comment);
  const shares = items.map((v) => v.share);
  const totalDigg = diggs.reduce((a, b) => a + b, 0);
  const totalCollect = collects.reduce((a, b) => a + b, 0);
  const totalComment = comments.reduce((a, b) => a + b, 0);
  const totalShare = shares.reduce((a, b) => a + b, 0);
  return {
    n: items.length,
    totalDigg,
    avgDigg: avg(diggs),
    medianDigg: median(diggs),
    avgCollect: avg(collects),
    medianCollect: median(collects),
    collectRatio: totalDigg ? totalCollect / totalDigg : 0,
    commentRatio: totalDigg ? totalComment / totalDigg : 0,
    shareRatio: totalDigg ? totalShare / totalDigg : 0
  };
}

function extractCommercialSnippets(videos) {
  const hits = [];
  for (const v of videos) {
    if (!v.hasTranscript) continue;
    const sentences = v.cleanText
      .split(/[。！？\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 8);
    const matched = [];
    for (const s of sentences) {
      const cues = COMMERCIAL_CUES.filter((c) => s.includes(c));
      if (cues.length >= 2 || (cues.length === 1 && /元|万|收费|付费|客单|成交|小黄车|橱窗|私信|加微|团队|两人|销售|商单/.test(s))) {
        matched.push({ sentence: s.slice(0, 120), cues });
      }
    }
    if (matched.length > 0) {
      hits.push({
        date: v.date,
        title: v.title,
        digg: v.digg,
        collect: v.collect,
        comment: v.comment,
        score: matched.length,
        samples: matched.slice(0, 2).map((m) => m.sentence)
      });
    }
  }
  hits.sort((a, b) => b.score - a.score || b.digg - a.digg);
  return hits.slice(0, 15);
}

function buildReport(videos, days) {
  const dated = videos.filter((v) => v.create_time !== null).sort((a, b) => a.create_time - b.create_time);
  const minDate = dated.length ? dated[0].date : "unknown";
  const maxDate = dated.length ? dated[dated.length - 1].date : "unknown";
  const latestTs = dated.length ? dated[dated.length - 1].create_time : null;
  const cutoffTs = latestTs ? latestTs - days * 86400 : null;

  const recent = cutoffTs ? videos.filter((v) => v.create_time !== null && v.create_time >= cutoffTs) : [];
  const history = cutoffTs ? videos.filter((v) => v.create_time === null || v.create_time < cutoffTs) : videos;

  const transcriptCount = videos.filter((v) => v.hasTranscript).length;
  const transcriptRate = videos.length ? transcriptCount / videos.length : 0;
  let confidence = "高置信度（数据 + 逐字稿双验证）";
  if (videos.length < 20) {
    confidence = "样本不足（< 20 条，仅作样本观察，不下稳定底盘结论）";
  } else if (transcriptCount === 0) {
    confidence = "低置信度（无逐字稿，仅限第 1 层切片，禁止下供给与成交断言）";
  } else if (transcriptRate < 0.5) {
    confidence = "中置信度（逐字稿覆盖率低于 50%）";
  }

  // Monthly breakdown
  const monthMap = new Map();
  for (const v of videos) {
    if (!monthMap.has(v.month)) monthMap.set(v.month, []);
    monthMap.get(v.month).push(v);
  }
  const monthly = [...monthMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, items]) => ({ month, ...summarizeGroup(items) }));

  // Hashtag breakdown
  const tagMap = new Map();
  for (const v of videos) {
    for (const tag of v.tags) {
      if (!tagMap.has(tag)) tagMap.set(tag, []);
      tagMap.get(tag).push(v);
    }
  }
  const tagStats = [...tagMap.entries()]
    .map(([tag, items]) => ({
      tag,
      ...summarizeGroup(items),
      smallSample: items.length < 3,
      bestTitle: [...items].sort((a, b) => b.digg - a.digg)[0]?.title || ""
    }))
    .sort((a, b) => {
      if (a.smallSample !== b.smallSample) return a.smallSample ? 1 : -1;
      return b.medianDigg - a.medianDigg || b.n - a.n;
    });

  const validTags = tagStats.filter((t) => !t.smallSample);
  const topTags = validTags.slice(0, 12);
  const bottomTags = [...validTags]
    .sort((a, b) => a.medianDigg - b.medianDigg || b.n - a.n)
    .slice(0, 8);
  const smallSampleTopTags = tagStats.filter((t) => t.smallSample).slice(0, 5);

  const topDigg = [...videos].sort((a, b) => b.digg - a.digg).slice(0, 10);
  const topCollectRatio = [...videos]
    .filter((v) => v.digg >= 30)
    .sort((a, b) => b.collect / b.digg - a.collect / a.digg)
    .slice(0, 8);
  const topCommentRatio = [...videos]
    .filter((v) => v.digg >= 20)
    .sort((a, b) => b.comment / b.digg - a.comment / a.digg)
    .slice(0, 8);
  const topShareRatio = [...videos]
    .filter((v) => v.digg >= 30)
    .sort((a, b) => b.share / b.digg - a.share / a.digg)
    .slice(0, 8);

  return {
    meta: {
      totalVideos: videos.length,
      dateRange: `${minDate} ~ ${maxDate}`,
      transcriptCount,
      transcriptRate,
      confidence,
      windowDays: days
    },
    overall: summarizeGroup(videos),
    recentWindow: { ...summarizeGroup(recent), items: recent.sort((a, b) => (b.create_time || 0) - (a.create_time || 0)) },
    historyWindow: summarizeGroup(history),
    monthly,
    topTags,
    bottomTags,
    smallSampleTopTags,
    topDigg,
    topCollectRatio,
    topCommentRatio,
    topShareRatio,
    commercialSnippets: extractCommercialSnippets(videos)
  };
}

function renderMarkdown(report) {
  const { meta, overall, recentWindow, historyWindow, monthly, topTags, bottomTags, smallSampleTopTags } = report;
  const lines = [];
  lines.push("# 抖音账号确定性切片基线");
  lines.push("");
  lines.push(`- 作品总数：**${meta.totalVideos}** 条（时间范围：${meta.dateRange}）`);
  lines.push(`- 逐字稿覆盖：**${meta.transcriptCount}/${meta.totalVideos}**（${pct(meta.transcriptCount, meta.totalVideos)}）`);
  lines.push(`- 诊断置信度：**${meta.confidence}**`);
  lines.push("");
  lines.push("## 1. 整体与时间窗对比（以最新作品日期回溯）");
  lines.push("");
  lines.push("| 窗口 | 条数 | 均赞 | 中位赞 | 中位藏 | 藏赞比 | 评赞比 | 转赞比 |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  lines.push(
    `| 全量历史 | ${overall.n} | ${overall.avgDigg} | ${overall.medianDigg} | ${overall.medianCollect} | ${(overall.collectRatio * 100).toFixed(1)}% | ${(overall.commentRatio * 100).toFixed(1)}% | ${(overall.shareRatio * 100).toFixed(1)}% |`
  );
  lines.push(
    `| 近 ${meta.windowDays} 天 | ${recentWindow.n} | ${recentWindow.avgDigg} | ${recentWindow.medianDigg} | ${recentWindow.medianCollect} | ${(recentWindow.collectRatio * 100).toFixed(1)}% | ${(recentWindow.commentRatio * 100).toFixed(1)}% | ${(recentWindow.shareRatio * 100).toFixed(1)}% |`
  );
  lines.push(
    `| 更早历史 | ${historyWindow.n} | ${historyWindow.avgDigg} | ${historyWindow.medianDigg} | ${historyWindow.medianCollect} | ${(historyWindow.collectRatio * 100).toFixed(1)}% | ${(historyWindow.commentRatio * 100).toFixed(1)}% | ${(historyWindow.shareRatio * 100).toFixed(1)}% |`
  );
  lines.push("");
  lines.push("## 2. 月度趋势");
  lines.push("");
  lines.push("| 月份 | 条数 | 均赞 | 中位赞 | 藏赞比 | 评赞比 |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const m of monthly) {
    lines.push(
      `| ${m.month} | ${m.n} | ${m.avgDigg} | ${m.medianDigg} | ${(m.collectRatio * 100).toFixed(1)}% | ${(m.commentRatio * 100).toFixed(1)}% |`
    );
  }
  lines.push("");
  lines.push("## 3. 高频话题标签切片（有效样本 n >= 3，孤例单独隔离）");
  lines.push("");
  lines.push("### 高表现有效标签（真底盘候选，按中位赞降序）");
  lines.push("");
  lines.push("| 标签 | 条数 | 均赞 | 中位赞 | 藏赞比 | 评赞比 | 代表作 |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const t of topTags) {
    lines.push(
      `| #${t.tag} | ${t.n} | ${t.avgDigg} | ${t.medianDigg} | ${(t.collectRatio * 100).toFixed(1)}% | ${(t.commentRatio * 100).toFixed(1)}% | ${t.bestTitle.slice(0, 26)} |`
    );
  }
  lines.push("");
  lines.push("### 低表现有效标签（失血点候选，按中位赞升序）");
  lines.push("");
  lines.push("| 标签 | 条数 | 均赞 | 中位赞 | 藏赞比 | 评赞比 | 代表作 |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const t of bottomTags) {
    lines.push(
      `| #${t.tag} | ${t.n} | ${t.avgDigg} | ${t.medianDigg} | ${(t.collectRatio * 100).toFixed(1)}% | ${(t.commentRatio * 100).toFixed(1)}% | ${t.bestTitle.slice(0, 26)} |`
    );
  }
  if (smallSampleTopTags.length > 0) {
    lines.push("");
    lines.push("### 孤例/小样本标签提醒（n < 3，不参与稳定底盘排名）");
    for (const t of smallSampleTopTags) {
      lines.push(`- #${t.tag}（n=${t.n}，中位赞 ${t.medianDigg}，代表作：${t.bestTitle.slice(0, 26)}）`);
    }
  }
  lines.push("");
  lines.push(`## 4. 近 ${meta.windowDays} 天作品明细`);
  lines.push("");
  if (recentWindow.items.length === 0) {
    lines.push("- 近窗口无作品。");
  } else {
    for (const v of recentWindow.items.slice(0, 15)) {
      lines.push(`- ${v.date} ｜ 赞 ${v.digg} / 藏 ${v.collect} / 评 ${v.comment} / 转 ${v.share} ｜ ${v.title}`);
    }
  }
  lines.push("");
  lines.push("## 5. 头部与高意图代表作");
  lines.push("");
  lines.push("### 点赞 Top 10");
  for (const v of report.topDigg) {
    lines.push(`- ${v.date} ｜ 赞 ${v.digg} / 藏 ${v.collect} (${pct(v.collect, v.digg)}) / 评 ${v.comment} (${pct(v.comment, v.digg)}) / 转 ${v.share} ｜ ${v.title}`);
  }
  lines.push("");
  lines.push("### 藏赞比最高（赞 >= 30，干货留存信号）");
  for (const v of report.topCollectRatio) {
    lines.push(`- ${v.date} ｜ 藏赞比 ${pct(v.collect, v.digg)}（赞 ${v.digg} / 藏 ${v.collect}）｜ ${v.title}`);
  }
  lines.push("");
  lines.push("### 评赞比最高（赞 >= 20，讨论/求购意向信号）");
  for (const v of report.topCommentRatio) {
    lines.push(`- ${v.date} ｜ 评赞比 ${pct(v.comment, v.digg)}（赞 ${v.digg} / 评 ${v.comment}）｜ ${v.title}`);
  }
  lines.push("");
  lines.push("## 6. 逐字稿商业与供给线索摘录（供第 2 层逆向画像）");
  lines.push("");
  if (report.commercialSnippets.length === 0) {
    lines.push("- 未在逐字稿中检测到明显商业/供给线索（可能缺少逐字稿或内容完全未提商业承接）。");
  } else {
    for (const h of report.commercialSnippets) {
      lines.push(`- **${h.date}｜${h.title}**（赞 ${h.digg} / 藏 ${h.collect} / 评 ${h.comment}）`);
      for (const s of h.samples) {
        lines.push(`  - 「${s}」`);
      }
    }
  }
  return lines.join("\n");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input) {
    printUsage();
    process.exit(1);
  }
  const { dataFile, transcriptsDir } = resolveInputFiles(args.input, args.transcriptsDir);
  const rawContent = fs.readFileSync(dataFile, "utf8");
  let records = [];
  if (dataFile.toLowerCase().endsWith(".csv")) {
    records = parseCsv(rawContent);
  } else {
    const parsed = JSON.parse(rawContent);
    if (Array.isArray(parsed)) {
      records = parsed;
    } else if (Array.isArray(parsed.videos)) {
      records = parsed.videos;
    } else if (Array.isArray(parsed.items)) {
      records = parsed.items;
    } else {
      throw new Error("JSON 顶层需为作品数组，或包含 videos / items 数组字段。");
    }
  }
  if (!records.length) {
    throw new Error(`未从文件解析到任何作品记录：${dataFile}`);
  }
  const transcriptMap = loadTranscriptMap(transcriptsDir);
  const videos = records.map((r) => normalizeRecord(r, transcriptMap));
  const report = buildReport(videos, args.days);
  if (args.asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(renderMarkdown(report));
  }
}

try {
  main();
} catch (err) {
  console.error(`ERROR：${err.message}`);
  process.exit(1);
}
