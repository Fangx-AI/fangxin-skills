#!/usr/bin/env node
/**
 * 抖音账号作品数据与逐字稿确定性切片脚本（零外部依赖，Node.js >= 18）
 * 用法：
 *   node slice_douyin_data.mjs <目录|JSON文件|CSV文件> [--days 30] [--recent-count 20] [--transcripts <逐字稿目录>] [--json]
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

const SELF_DISCLOSURE_RE =
  /(我自己|我之前|我曾经|我现在|我最近|我个人|我这边|我们团队|我们公司|我们做|我们卖|我们收|我们接|我们帮|我开过|我做过|我卖过|我赚了|我收了|我接过|我带过|我陪跑|我上线|我开发|我的课|我的产品|我的客户|我的团队|我的服务|以我自己)/;

const THIRD_PARTY_RE =
  /(公开报道|新闻|数据统计|闲鱼|面见了|他们是|他拍抖音|做产品的人|大部分人|很多人|很多老板|很多团队|行业里|市场上|某博主|别人|同行)/;

const CTA_RE =
  /(评论区|评论\s*[/／]|私信|主页|置顶|小黄车|橱窗|左下角|链接|领取|加微|粉丝群|进群|预约|直播间|团购|报名|下单|点击下方|戳下方|看简介|找我)/;

function parseArgs(argv) {
  const args = { input: "", days: 30, recentCount: 20, transcriptsDir: "", asJson: false };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--days" && argv[i + 1]) {
      args.days = Math.max(1, Number.parseInt(argv[++i], 10) || 30);
    } else if (token === "--recent-count" && argv[i + 1]) {
      args.recentCount = Math.max(3, Number.parseInt(argv[++i], 10) || 20);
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
    "用法：node slice_douyin_data.mjs <数据目录|JSON|CSV> [--days 30] [--recent-count 20] [--transcripts <逐字稿目录>] [--json]"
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
  // Calendar inputs without an explicit offset use the report's UTC+8 timezone.
  const parts = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/i.exec(str);
  if (!parts) return null;
  const [, year, month, day, hour = "12", minute = "00", second = "00", fraction = "", offset = "+08:00"] = parts;
  const date = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  const midnight = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date || +hour > 23) return null;
  const parsed = Date.parse(`${date}T${hour.padStart(2, "0")}:${minute}:${second}${fraction}${offset}`);
  return Number.isNaN(parsed) ? null : Math.floor(parsed / 1000);
}

// Always format in Asia/Shanghai (UTC+8)
function formatDate(ts) {
  if (!ts) return "unknown";
  const d = new Date((ts + 8 * 3600) * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const metricNames = {
  digg: ["点赞", "点赞量", "点赞数", "digg", "likes", "digg_count", "like_count"],
  comment: ["评论", "评论量", "评论数", "comment", "comments", "comment_count"],
  share: ["转发", "转发量", "转发数", "分享", "分享量", "分享数", "share", "shares", "share_count"],
  collect: ["收藏", "收藏量", "收藏数", "collect", "collects", "collect_count", "favorite_count"]
};

function readMetrics(raw, index) {
  const values = {};
  const missing = [];
  for (const [key, names] of Object.entries(metricNames)) {
    const hit = names.find(name => raw[name] != null && String(raw[name]).trim() !== "");
    if (!hit) {
      missing.push(names[0]);
      continue;
    }
    const str = String(raw[hit]).trim();
    const match = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?([万w])?$/i.exec(str);
    const n = match && Number((match[1] + (match[2] || "")).replaceAll(",", ""));
    const value = match?.[3] ? Math.round(n * 10000) : n;
    if (!Number.isSafeInteger(value) || value < 0 || typeof raw[hit] === "object") {
      throw new Error(`第 ${index + 1} 条记录的「${hit}」数值无效，请检查原始数据。`);
    }
    values[key] = value;
  }
  if (missing.length) throw new Error(`第 ${index + 1} 条记录缺少互动字段或值：${missing.join("、")}。请检查表头和空值；缺失不能按 0 计。`);
  return values;
}

function parseJsonPreservingLongIds(rawContent) {
  // Quote 15-22 digit integer IDs before JSON.parse so JS Number precision never truncates aweme_id
  const safeContent = rawContent.replace(/^\uFEFF/, "").replace(
    /("(?:id|aweme_id|video_id|作品ID|视频ID)"\s*:\s*)(\d{15,22})(?=\s*[,}\]])/g,
    '$1"$2"'
  );
  return JSON.parse(safeContent);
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
  if (inQuotes) throw new Error("CSV 存在未闭合的引号。");
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.replace(/^\uFEFF/, "").trim());
  if (new Set(headers).size !== headers.length) throw new Error("CSV 表头重复，请先合并同名列。");
  return rows.slice(1).map((r, index) => {
    if (r.length !== headers.length) throw new Error(`第 ${index + 1} 条记录列数与表头不符。`);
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
  // A new metadata-only export may coexist with older transcripts.
  const meta = "all-videos.json";
  const full = "all-videos-with-text.json";
  const mtime = (name) => fs.statSync(path.join(inputPath, name), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  const candidates = [
    ...(mtime(meta) > mtime(full) ? [meta, full] : [full, meta]),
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

function extractIdFromUrl(url) {
  if (!url) return "";
  let link;
  try {
    link = new URL(url);
  } catch {
    return "";
  }
  if (!["http:", "https:"].includes(link.protocol) || link.username || link.password || link.port ||
      !/^(?:(?:www|m)\.)?(?:douyin|iesdouyin)\.com$/.test(link.hostname)) return "";
  const match = /^\/(?:share\/)?(?:video|note)\/(\d{15,22})\/?$/.exec(link.pathname);
  return match?.[1] || "";
}

function normalizeRecord(raw, transcriptMap, index) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`第 ${index + 1} 条记录格式错误。`);
  let id = String(raw.id ?? raw.aweme_id ?? raw.video_id ?? raw["作品ID"] ?? raw["视频ID"] ?? "").trim();
  const url = String(raw.url ?? raw["链接"] ?? raw["视频链接"] ?? "").trim();
  const urlId = extractIdFromUrl(url);
  // Excel can display multiple distinct posts with the same rounded ID.
  // Without an exact link, leave the ID empty so these rows cannot be joined.
  const scientific = /^[+-]?(?:\d+\.?\d*|\.\d+)e[+-]?\d+$/i.test(id);
  // Excel can also keep the first 15 digits and zero the rest in a decimal cell.
  const zeroFilled = urlId.length > 15 && id === urlId.slice(0, 15).padEnd(urlId.length, "0");
  if (!id || scientific || zeroFilled) {
    id = urlId;
  }
  const title = String(raw.title ?? raw["标题"] ?? "").trim();
  // douyin-get exports the full caption in this CSV column. Match the JSON
  // title without losing hashtags in the description used for analysis.
  const combined = String(raw["标题 / 发布文案"] ?? raw["标题/发布文案"] ?? "").trim();
  const desc = String(raw.desc ?? raw["文案"] ?? raw["描述"] ?? (combined || title)).trim();
  const text = combined || desc;
  const derivedTitle = text.replace(/#[^\s#]+/g, "").trim() || text || "(无标题)";
  const caption = String(raw.caption ?? raw["话题"] ?? "").trim();
  const ts = parseTimestamp(
    raw.create_time ?? raw.publish_time ?? raw.date ?? raw["发布时间"] ?? raw["发布日期"] ?? raw["日期"]
  );
  const { digg, comment, share, collect } = readMetrics(raw, index);
  if (!ts || !Number.isFinite(new Date(ts * 1000).getTime())) {
    throw new Error(`第 ${index + 1} 条记录缺少有效发布时间，请检查日期列。`);
  }
  let rawText = String(
    raw._text ?? raw.transcript ?? raw.text ?? raw["逐字稿"] ?? raw["口播文案"] ?? raw["口播逐字稿"] ?? ""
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
    title: title || Array.from(derivedTitle).slice(0, combined ? 120 : 40).join(""),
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

function detectMonthlyInflections(monthly) {
  const valid = monthly.filter((m) => m.month !== "unknown" && m.n >= 3);
  const alerts = [];
  for (let i = 1; i < valid.length; i++) {
    const prev = valid[i - 1];
    const curr = valid[i];
    if (prev.medianDigg >= 40 && curr.medianDigg <= prev.medianDigg * 0.45) {
      const dropPct = Math.round((1 - curr.medianDigg / prev.medianDigg) * 100);
      alerts.push(
        `${curr.month} 中位赞断崖下滑 ${dropPct}%（${prev.month} ${prev.medianDigg} → ${curr.month} ${curr.medianDigg}，n=${curr.n}）`
      );
    }
  }
  return alerts;
}

function extractCommercialSnippets(videos) {
  const selfHits = [];
  const thirdPartyHits = [];
  for (const v of videos) {
    if (!v.hasTranscript) continue;
    const sentences = v.cleanText
      .split(/[。！？\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 8);
    const selfMatched = [];
    const thirdMatched = [];
    for (const s of sentences) {
      const cues = COMMERCIAL_CUES.filter((c) => s.includes(c));
      const strongHit =
        cues.length >= 2 ||
        (cues.length === 1 && /元|万|收费|付费|客单|成交|小黄车|橱窗|私信|加微|团队|两人|销售|商单/.test(s));
      if (!strongHit) continue;
      if (SELF_DISCLOSURE_RE.test(s) && !THIRD_PARTY_RE.test(s)) {
        selfMatched.push(s.slice(0, 120));
      } else {
        thirdMatched.push(s.slice(0, 120));
      }
    }
    if (selfMatched.length > 0) {
      selfHits.push({
        date: v.date,
        title: v.title,
        digg: v.digg,
        collect: v.collect,
        comment: v.comment,
        score: selfMatched.length,
        samples: selfMatched.slice(0, 2)
      });
    }
    if (thirdMatched.length > 0) {
      thirdPartyHits.push({
        date: v.date,
        title: v.title,
        digg: v.digg,
        collect: v.collect,
        comment: v.comment,
        score: thirdMatched.length,
        samples: thirdMatched.slice(0, 2)
      });
    }
  }
  selfHits.sort((a, b) => b.score - a.score || b.digg - a.digg);
  thirdPartyHits.sort((a, b) => b.score - a.score || b.digg - a.digg);
  return {
    self: selfHits.slice(0, 10),
    thirdParty: thirdPartyHits.slice(0, 8)
  };
}

function auditCtaCoverage(videos, recentItems) {
  let descCtaCount = 0;
  let tailCtaCount = 0;
  let anyCtaCount = 0;
  const ctaSamples = [];
  const noCtaRecentTails = [];

  for (const v of videos) {
    const descHit = CTA_RE.test(v.desc);
    const sentences = v.hasTranscript
      ? v.cleanText
          .split(/[。！？\n]+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 4)
      : [];
    const tailText = sentences.slice(-2).join("。");
    const tailHit = tailText ? CTA_RE.test(tailText) : false;
    if (descHit) descCtaCount++;
    if (tailHit) tailCtaCount++;
    if (descHit || tailHit) {
      anyCtaCount++;
      if (ctaSamples.length < 6) {
        ctaSamples.push({
          date: v.date,
          title: v.title,
          where: descHit && tailHit ? "文案+结尾" : descHit ? "文案" : "口播结尾",
          snippet: (descHit ? v.desc : tailText).slice(0, 90)
        });
      }
    }
  }

  for (const v of recentItems) {
    if (!v.hasTranscript) continue;
    const descHit = CTA_RE.test(v.desc);
    const sentences = v.cleanText
      .split(/[。！？\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 4);
    const tailText = sentences.slice(-2).join("。");
    const tailHit = tailText ? CTA_RE.test(tailText) : false;
    if (!descHit && !tailHit && tailText && noCtaRecentTails.length < 4) {
      noCtaRecentTails.push({
        date: v.date,
        title: v.title,
        tail: tailText.slice(-90)
      });
    }
  }

  return {
    total: videos.length,
    descCtaCount,
    tailCtaCount,
    anyCtaCount,
    ctaSamples,
    noCtaRecentTails
  };
}

function buildTagShift(recentItems, earlierItems, tagStatsMap) {
  if (!recentItems.length || !earlierItems.length) return [];
  const recentCounts = new Map();
  const earlierCounts = new Map();
  for (const v of recentItems) {
    for (const t of v.tags) recentCounts.set(t, (recentCounts.get(t) || 0) + 1);
  }
  for (const v of earlierItems) {
    for (const t of v.tags) earlierCounts.set(t, (earlierCounts.get(t) || 0) + 1);
  }
  const allTags = new Set([...recentCounts.keys(), ...earlierCounts.keys()]);
  const shifts = [];
  for (const tag of allTags) {
    const stat = tagStatsMap.get(tag);
    if (!stat || stat.n < 3) continue;
    const rc = recentCounts.get(tag) || 0;
    const ec = earlierCounts.get(tag) || 0;
    const recentShare = rc / recentItems.length;
    const earlierShare = ec / earlierItems.length;
    const delta = recentShare - earlierShare;
    if (Math.abs(delta) >= 0.08) {
      shifts.push({
        tag,
        recentCount: rc,
        recentShare,
        earlierCount: ec,
        earlierShare,
        delta,
        medianDigg: stat.medianDigg
      });
    }
  }
  shifts.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return shifts.slice(0, 10);
}

function buildReport(videos, days, recentCount) {
  const datedDesc = [...videos].sort((a, b) => (b.create_time || 0) - (a.create_time || 0));
  const datedValid = videos.filter((v) => v.create_time !== null).sort((a, b) => a.create_time - b.create_time);
  const minDate = datedValid.length ? datedValid[0].date : "unknown";
  const maxDate = datedValid.length ? datedValid[datedValid.length - 1].date : "unknown";
  const latestTs = datedValid.length ? datedValid[datedValid.length - 1].create_time : null;
  const cutoffTs = latestTs !== null
    ? Date.parse(`${maxDate}T00:00:00+08:00`) / 1000 - (days - 1) * 86400
    : null;

  const recentByDays = cutoffTs !== null ? videos.filter((v) => v.create_time !== null && v.create_time >= cutoffTs) : [];
  const effectiveRecentCount = Math.min(recentCount, videos.length);
  const recentByCount = datedDesc.slice(0, effectiveRecentCount);
  const earlierByCount = datedDesc.slice(effectiveRecentCount);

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

  const overall = summarizeGroup(videos);

  // Monthly breakdown
  const monthMap = new Map();
  for (const v of videos) {
    if (!monthMap.has(v.month)) monthMap.set(v.month, []);
    monthMap.get(v.month).push(v);
  }
  const monthly = [...monthMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, items]) => ({ month, ...summarizeGroup(items) }));
  const monthlyInflections = detectMonthlyInflections(monthly);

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

  const validTagSet = new Set(tagStats.filter((t) => !t.smallSample).map((t) => t.tag));
  const tagStatsMap = new Map(tagStats.map((t) => [t.tag, t]));
  const uncoveredCount = videos.filter((v) => !v.tags.some((t) => validTagSet.has(t))).length;
  const uncoveredRate = videos.length ? uncoveredCount / videos.length : 0;

  const validTags = tagStats.filter((t) => !t.smallSample);
  const topTags = validTags.slice(0, 12);
  const bottomTags = [...validTags]
    .sort((a, b) => a.medianDigg - b.medianDigg || b.n - a.n)
    .slice(0, 8);
  const smallSampleTopTags = tagStats.filter((t) => t.smallSample).slice(0, 5);
  const tagShift = buildTagShift(recentByCount, earlierByCount, tagStatsMap);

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
  const lowDiggHighComment = [...videos]
    .filter((v) => v.digg >= 10 && v.digg < overall.medianDigg && v.comment / v.digg >= 0.15)
    .sort((a, b) => b.comment / b.digg - a.comment / a.digg)
    .slice(0, 8);

  return {
    meta: {
      totalVideos: videos.length,
      dateRange: `${minDate} ~ ${maxDate}`,
      transcriptCount,
      transcriptRate,
      confidence,
      windowDays: days,
      recentCount: effectiveRecentCount,
      uncoveredCount,
      uncoveredRate
    },
    overall,
    recentWindow: { ...summarizeGroup(recentByDays), items: recentByDays.sort((a, b) => (b.create_time || 0) - (a.create_time || 0)) },
    recentCountWindow: { ...summarizeGroup(recentByCount), items: recentByCount },
    earlierCountWindow: summarizeGroup(earlierByCount),
    monthly,
    monthlyInflections,
    topTags,
    bottomTags,
    smallSampleTopTags,
    tagShift,
    topDigg,
    topCollectRatio,
    topCommentRatio,
    topShareRatio,
    lowDiggHighComment,
    commercialSnippets: extractCommercialSnippets(videos),
    ctaAudit: auditCtaCoverage(videos, recentByCount)
  };
}

function renderMarkdown(report) {
  const {
    meta,
    overall,
    recentWindow,
    recentCountWindow,
    earlierCountWindow,
    monthly,
    monthlyInflections,
    topTags,
    bottomTags,
    smallSampleTopTags,
    tagShift,
    commercialSnippets,
    ctaAudit
  } = report;
  const lines = [];
  lines.push("# 抖音账号确定性切片基线");
  lines.push("");
  lines.push(`- 作品总数：**${meta.totalVideos}** 条（时间范围：${meta.dateRange}，东八区日期）`);
  lines.push(`- 逐字稿覆盖：**${meta.transcriptCount}/${meta.totalVideos}**（${pct(meta.transcriptCount, meta.totalVideos)}）`);
  lines.push(`- 诊断置信度：**${meta.confidence}**`);
  lines.push(
    `- 无有效标签（n>=3）覆盖占比：**${meta.uncoveredCount}/${meta.totalVideos}**（${pct(meta.uncoveredCount, meta.totalVideos)}）${meta.uncoveredRate > 0.25 ? " ⚠️ 超过 25%，第 1 层须结合标题与逐字稿做语义重聚类" : ""}`
  );
  lines.push("");
  lines.push("## 1. 整体与双时间窗对比（防止低频期漏掉转向窗口）");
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
    `| 最近 ${meta.recentCount} 条 | ${recentCountWindow.n} | ${recentCountWindow.avgDigg} | ${recentCountWindow.medianDigg} | ${recentCountWindow.medianCollect} | ${(recentCountWindow.collectRatio * 100).toFixed(1)}% | ${(recentCountWindow.commentRatio * 100).toFixed(1)}% | ${(recentCountWindow.shareRatio * 100).toFixed(1)}% |`
  );
  lines.push(
    `| 更早历史（剔除近 ${meta.recentCount} 条） | ${earlierCountWindow.n} | ${earlierCountWindow.avgDigg} | ${earlierCountWindow.medianDigg} | ${earlierCountWindow.medianCollect} | ${(earlierCountWindow.collectRatio * 100).toFixed(1)}% | ${(earlierCountWindow.commentRatio * 100).toFixed(1)}% | ${(earlierCountWindow.shareRatio * 100).toFixed(1)}% |`
  );
  lines.push("");
  lines.push("## 2. 月度趋势与拐点预警");
  lines.push("");
  lines.push("| 月份 | 条数 | 均赞 | 中位赞 | 藏赞比 | 评赞比 |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const m of monthly) {
    lines.push(
      `| ${m.month} | ${m.n} | ${m.avgDigg} | ${m.medianDigg} | ${(m.collectRatio * 100).toFixed(1)}% | ${(m.commentRatio * 100).toFixed(1)}% |`
    );
  }
  if (monthlyInflections.length > 0) {
    lines.push("");
    lines.push("**月度中位赞显著断崖拐点**：");
    for (const alert of monthlyInflections) {
      lines.push(`- ${alert}`);
    }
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
  if (tagShift.length > 0) {
    lines.push("");
    lines.push(`### 近期选题位移（最近 ${meta.recentCount} 条 vs 更早历史，变化 >= 8pp）`);
    lines.push("");
    lines.push("| 标签 | 近期占比 | 更早占比 | 占比变化 | 全量中位赞 |");
    lines.push("| --- | ---: | ---: | ---: | ---: |");
    for (const s of tagShift) {
      const sign = s.delta >= 0 ? "+" : "";
      lines.push(
        `| #${s.tag} | ${(s.recentShare * 100).toFixed(1)}% (${s.recentCount}) | ${(s.earlierShare * 100).toFixed(1)}% (${s.earlierCount}) | ${sign}${(s.delta * 100).toFixed(1)}pp | ${s.medianDigg} |`
      );
    }
  }
  if (smallSampleTopTags.length > 0) {
    lines.push("");
    lines.push("### 孤例/小样本标签提醒（n < 3，不参与稳定底盘排名）");
    for (const t of smallSampleTopTags) {
      lines.push(`- #${t.tag}（n=${t.n}，中位赞 ${t.medianDigg}，代表作：${t.bestTitle.slice(0, 26)}）`);
    }
  }
  lines.push("");
  lines.push(`## 4. 最近 ${meta.recentCount} 条作品明细`);
  lines.push("");
  if (recentCountWindow.items.length === 0) {
    lines.push("- 无作品记录。");
  } else {
    for (const v of recentCountWindow.items) {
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
  lines.push("### 转赞比最高（赞 >= 30，社交货币/破圈拉新信号）");
  for (const v of report.topShareRatio) {
    lines.push(`- ${v.date} ｜ 转赞比 ${pct(v.share, v.digg)}（赞 ${v.digg} / 转 ${v.share}）｜ ${v.title}`);
  }
  if (report.lowDiggHighComment.length > 0) {
    lines.push("");
    lines.push(`### 低赞高评赞比异常池（赞 10~${overall.medianDigg - 1} 且评赞比 >= 15%，缺评论原文时标「待核实：求购或争议」）`);
    for (const v of report.lowDiggHighComment) {
      lines.push(`- ${v.date} ｜ 赞 ${v.digg} / 评 ${v.comment}（评赞比 ${pct(v.comment, v.digg)}）/ 藏 ${v.collect} ｜ ${v.title}`);
    }
  }
  lines.push("");
  lines.push("## 6. 逐字稿商业与供给线索摘录（区分作者自述 vs 他人/行业提及）");
  lines.push("");
  lines.push("### 6.1 第一人称作者自述线索（优先作为第 2 层真实变现与供给证据）");
  if (commercialSnippets.self.length === 0) {
    lines.push("- 未检测到明确第一人称商业自述（可能缺少逐字稿，或作者很少在口播中披露自身业务）。");
  } else {
    for (const h of commercialSnippets.self) {
      lines.push(`- **${h.date}｜${h.title}**（赞 ${h.digg} / 藏 ${h.collect} / 评 ${h.comment}）`);
      for (const s of h.samples) {
        lines.push(`  - 「${s}」`);
      }
    }
  }
  lines.push("");
  lines.push("### 6.2 他人案例 / 行业观点提及（仅反映关注方向，禁止直接当成作者本人团队或成交记录）");
  if (commercialSnippets.thirdParty.length === 0) {
    lines.push("- 无明显行业/他人商业提及。");
  } else {
    for (const h of commercialSnippets.thirdParty) {
      lines.push(`- **${h.date}｜${h.title}**（赞 ${h.digg} / 藏 ${h.collect} / 评 ${h.comment}）`);
      for (const s of h.samples) {
        lines.push(`  - 「${s}」`);
      }
    }
  }
  lines.push("");
  lines.push("## 7. 转化承接（CTA）覆盖率与尾句抽样");
  lines.push("");
  lines.push(
    `- CTA 关键词命中（需核对原文）：**${ctaAudit.anyCtaCount}/${ctaAudit.total}**（${pct(ctaAudit.anyCtaCount, ctaAudit.total)}；其中文案命中 ${ctaAudit.descCtaCount} 条，口播结尾命中 ${ctaAudit.tailCtaCount} 条）`
  );
  if (ctaAudit.ctaSamples.length > 0) {
    lines.push("- 疑似 CTA 样本：");
    for (const c of ctaAudit.ctaSamples) {
      lines.push(`  - ${c.date}｜${c.title}（${c.where}）：「${c.snippet}」`);
    }
  }
  if (ctaAudit.noCtaRecentTails.length > 0) {
    lines.push("- 近期无显式 CTA 的口播尾句抽样（用于判断是否“讲完就走”）：");
    for (const t of ctaAudit.noCtaRecentTails) {
      lines.push(`  - ${t.date}｜${t.title}：「...${t.tail}」`);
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
    const parsed = parseJsonPreservingLongIds(rawContent);
    if (parsed?.complete === false) throw new Error("本次导出不完整，请重新获取全量数据。");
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
  const seen = new Map();
  const videos = [];
  records.forEach((raw, i) => {
    const video = normalizeRecord(raw, transcriptMap, i);
    if (video.id && seen.has(video.id)) {
      const first = seen.get(video.id);
      if (JSON.stringify(first.video) !== JSON.stringify(video)) {
        throw new Error(`作品 ID ${video.id} 在第 ${first.row}、${i + 1} 条记录中数据冲突，请仅保留同一份快照。`);
      }
      return;
    }
    if (video.id) seen.set(video.id, { video, row: i + 1 });
    videos.push(video);
  });
  if (records.length !== videos.length) console.error(`已合并 ${records.length - videos.length} 条同 ID 重复记录。`);
  const report = buildReport(videos, args.days, args.recentCount);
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
