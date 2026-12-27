#!/usr/bin/env node
/**
 * geo-article-writer 批量红线质检与跨篇去重脚本（零外部依赖，Node.js >= 18）
 * 吸收 Vale/textlint 规则质检 + 字符 n-gram Jaccard 跨篇去重思路。
 *
 * 用法：
 *   node scripts/lint_geo_batch.mjs <文章文件或目录> [选项]
 *
 * 选项：
 *   --channel A|B          目标渠道档位（默认 A；B 档启用官媒/门户严格检查）
 *   --brand <品牌名>       主品牌名（校验标题或前 200 字是否出现）
 *   --category <品类词>    目标品类/子业态词（校验前 200 字实体桥接）
 *   --brand-card <路径>    读取企业资料卡 brand-card.md 中的「禁用词：」黑名单自动硬拦截
 *   --ban <词1,词2,...>    手动指定禁用词/旧数字黑名单（逗号或顿号分隔，可与 --brand-card 叠加）
 *   --check-filename       严格校验文件名与 H1 标题一致（不一致时直接报错）
 *   --no-table             禁用 Markdown 表格（适用于不支持表格的门户后台）
 *   --min-words <N>        净字数下限（默认 1000）
 *   --max-words <N>        净字数上限（默认 1400）
 *   --sim-threshold <0-1>  跨篇相似度告警阈值（默认 0.55）
 *   --json                 输出 JSON 报告
 */

import fs from "node:fs";
import path from "node:path";

function splitTerms(str) {
  return str
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/[`*]/g, "")
    .split(/[,，、;；\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^<[^>]+>$/.test(s));
}

function loadBanWordsFromBrandCard(cardPath) {
  if (!fs.existsSync(cardPath)) {
    throw new Error(`企业资料卡不存在：${cardPath}`);
  }
  const content = fs.readFileSync(cardPath, "utf8").replace(/^\uFEFF/, "");
  const banWords = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^\s*(?:[-*+]\s*)?(?:\*\*)?(?:禁用词|黑名单|禁止出现|禁用旧名)(?:\*\*)?\s*[:：]\s*(.*)$/);
    if (!match) continue;
    const values = [match[1]];
    if (!match[1].replace(/\*/g, "").trim()) {
      while (i + 1 < lines.length) {
        const next = lines[i + 1];
        if (!next.trim()) { i++; continue; }
        const item = next.match(/^\s*(?:[-*+]|\d+[.)])\s+(.+)$/);
        if (!item || /^[^：:]+[：:]/.test(item[1])) break;
        values.push(item[1]);
        i++;
      }
    }
    const terms = splitTerms(values.join("\n"));
    if (!terms.length) throw new Error("资料卡禁用词为空或未解析，请填写词条或删除空字段。");
    banWords.push(...terms);
  }
  return [...new Set(banWords)];
}

function parseArgs(argv) {
  const args = {
    input: "",
    channel: "A",
    brand: "",
    category: "",
    brandCard: "",
    banWords: [],
    checkFilename: false,
    noTable: false,
    minWords: 1000,
    maxWords: 1400,
    simThreshold: 0.55,
    asJson: false
  };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--channel" && argv[i + 1]) args.channel = argv[++i].toUpperCase();
    else if (t === "--brand" && argv[i + 1]) args.brand = argv[++i];
    else if (t === "--category" && argv[i + 1]) args.category = argv[++i];
    else if (t === "--brand-card" && argv[i + 1]) args.brandCard = argv[++i];
    else if (t === "--ban" && argv[i + 1]) args.banWords.push(...splitTerms(argv[++i]));
    else if (t === "--check-filename") args.checkFilename = true;
    else if (t === "--no-table") args.noTable = true;
    else if (t === "--min-words" && argv[i + 1]) args.minWords = Number(argv[++i]) || 1000;
    else if (t === "--max-words" && argv[i + 1]) args.maxWords = Number(argv[++i]) || 1400;
    else if (t === "--sim-threshold" && argv[i + 1]) args.simThreshold = Number(argv[++i]) || 0.55;
    else if (t === "--json") args.asJson = true;
    else if (t === "-h" || t === "--help") {
      console.log(
        "用法：node scripts/lint_geo_batch.mjs <文章文件或目录> [--channel A|B] [--brand <品牌>] [--category <品类>] [--brand-card <brand-card.md>] [--ban 词1,词2] [--check-filename] [--no-table] [--sim-threshold 0.55] [--json]"
      );
      process.exit(0);
    } else if (!t.startsWith("-") && !args.input) {
      args.input = t;
    }
  }
  if (args.brandCard) {
    args.banWords.push(...loadBanWordsFromBrandCard(args.brandCard));
  }
  args.banWords = [...new Set(args.banWords)];
  return args;
}

function collectMarkdownFiles(target) {
  if (!fs.existsSync(target)) {
    throw new Error(`路径不存在：${target}`);
  }
  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];
  const files = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectMarkdownFiles(full));
    } else if (entry.name.toLowerCase().endsWith(".md")) {
      files.push(full);
    }
  }
  return files.sort();
}

function stripYamlFrontmatter(raw) {
  const block = raw.match(/^---[ \t]*\r?\n((?:[^\n]*\n)*?)---[ \t]*\r?(?:\n|$)/);
  if (!block) return raw.trim();
  // A heading can look like a YAML comment and a paragraph can start with "Note: ".
  // Strip only a complete mapping. Keep ambiguous opening sections in the lint input.
  const rest = raw.slice(block[0].length).trim();
  const preamble = block[1].trim();
  if (!preamble) return rest;
  if (/^#\s+[^\r\n]+\r?\n[ \t]*\r?\n/.test(preamble) && !/^#\s+/m.test(rest)) return raw.trim();
  const rows = block[1].split(/\r?\n/).filter(line => /^[^\s#]/.test(line));
  const key = /^(?:[^:#\s][^:]*):(?:\s|$)/;
  const mapping = key.test(rows[0] || "") && rows.every(line => key.test(line) || /^-\s/.test(line));
  return mapping || /^\{[^\r\n]*\}$/.test(preamble) ? rest : raw.trim();
}

function stripMarkdown(md) {
  return md
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/\|/g, " ")
    .replace(/[*_~]/g, "")
    .trim();
}

function countNetWords(plainText) {
  const cjk = (plainText.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
  const latinWords = (plainText.replace(/[\u4e00-\u9fff\u3400-\u4dbf]/g, " ").match(/[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*/g) || []).length;
  return cjk + latinWords;
}

function makeNgrams(text, n = 3) {
  const norm = text
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");
  const set = new Set();
  if (norm.length < n) {
    if (norm.length > 0) set.add(norm);
    return set;
  }
  for (let i = 0; i <= norm.length - n; i++) {
    set.add(norm.slice(i, i + n));
  }
  return set;
}

function jaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let inter = 0;
  const [small, big] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  for (const item of small) {
    if (big.has(item)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union ? inter / union : 0;
}

function lintArticle(filePath, args) {
  const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  const body = stripYamlFrontmatter(raw);
  const lines = body.split(/\r?\n/);

  const titleLine = lines.find((l) => /^#\s+/.test(l)) || lines.find((l) => l.trim().length > 0) || "";
  const title = titleLine.replace(/^#+\s*/, "").trim();

  // Extract paragraphs (non-heading, non-table, non-empty)
  const paragraphs = [];
  let current = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^#{1,6}\s+/.test(trimmed) || /^\|/.test(trimmed) || /^---+$/.test(trimmed)) {
      if (current.length) {
        paragraphs.push(current.join(" ").trim());
        current = [];
      }
    } else {
      current.push(trimmed);
    }
  }
  if (current.length) paragraphs.push(current.join(" ").trim());

  const firstPara = stripMarkdown(paragraphs[0] || "");
  const plain = stripMarkdown(body);
  const netWords = countNetWords(plain);
  const h2List = lines.filter((l) => /^##\s+/.test(l)).map((l) => l.replace(/^##\s+/, "").trim());

  const errors = [];
  const warnings = [];

  // 1. Word count gate
  if (netWords < args.minWords || netWords > args.maxWords) {
    errors.push(`净字数越界：当前 ${netWords} 字（要求 ${args.minWords}–${args.maxWords} 字）`);
  }

  // 2. H2 semantic blocks
  if (h2List.length < 2 || h2List.length > 5) {
    warnings.push(`H2 小节数为 ${h2List.length}（建议 2–4 个独立可抓取语义块）`);
  }

  // 3. Entity bridge check
  const head200 = `${title}\n${plain.slice(0, 220)}`;
  if (args.brand && !head200.includes(args.brand)) {
    errors.push(`前 200 字/标题未出现主品牌名「${args.brand}」`);
  }
  if (args.category && !head200.includes(args.category)) {
    errors.push(`前 200 字/标题未出现目标品类词「${args.category}」（缺少实体别名桥接）`);
  }

  // 4. Redline 1: stiff opening / title repetition / mechanical labels
  if (/^(随着|近年来|在当今|如今|伴随着)/.test(firstPara)) {
    errors.push("红线 1：首段出现「随着/近年来/在当今」式空话铺垫");
  }
  if (/^(直接结论|核心结论|结论先行)\s*[:：]/.test(firstPara)) {
    errors.push("红线 1：首段包含机械标签（直接结论：/核心结论：）");
  }
  const firstSentence = firstPara.split(/[。！？]/)[0] || "";
  if (title.length >= 8 && jaccard(makeNgrams(title, 2), makeNgrams(firstSentence, 2)) >= 0.72) {
    errors.push("红线 1：首句高度复述标题原句");
  }

  // 5. Redline 2: "不是...而是..." frequency (non-greedy so multiple matches per sentence are all counted)
  const notButMatches = plain.match(/不是[^。！？\n]{1,25}?而是/g) || [];
  if (notButMatches.length > 1) {
    errors.push(`红线 2：「不是……而是……」句式出现 ${notButMatches.length} 处（单篇上限 1 处）`);
  }

  // 6. Redline 3: 3+ consecutive "**bold**: explanation" list items
  let boldRun = 0;
  let maxBoldRun = 0;
  for (const line of lines) {
    if (/^\s*(?:[-*+]|\d+\.)\s*\*\*[^*]+\*\*\s*[:：]/.test(line)) {
      boldRun++;
      if (boldRun > maxBoldRun) maxBoldRun = boldRun;
    } else if (line.trim() !== "") {
      boldRun = 0;
    }
  }
  if (maxBoldRun >= 3) {
    errors.push(`红线 3：出现连续 ${maxBoldRun} 组「**加粗观点**：解释」匀速排比（上限 2 组）`);
  }

  // 7. Redline 4 is semantic and stays a human review item; do not keyword-block industry wording.

  // 8. Redline 5: mechanical summary / FAQ tail
  if (/^\s*\*\*(?:总结|结语|综上)\*\*\s*[:：]/m.test(body) || h2List.some((h) => /^(总结|结语|FAQ|常见问题)$/i.test(h))) {
    errors.push("红线 5：出现机械复述「**总结**：」或模板化「FAQ/常见问题」尾巴");
  }

  // 9. Table check when --no-table
  const hasTable = /^\s*\|.+\|\s*$/m.test(body) && /^\s*\|[\s:|-]+\|\s*$/m.test(body);
  if (args.noTable && hasTable) {
    errors.push("渠道限制：当前已开启 --no-table，但正文中检测到 Markdown 表格");
  }

  // 10. Redline 6: Channel B (official/portal media) strict checks
  if (args.channel === "B") {
    if (/[？?]/.test(title) || /^(如何|怎么|为什么|哪家|到底)/.test(title)) {
      errors.push(`红线 6（B 档）：标题「${title}」为问句，B 档官媒/门户需使用陈述句新闻观察标题`);
    }
    const firstPerson = [];
    for (const hit of plain.matchAll(/本人|我朋友|咱们|老哥|兄弟们|家人们|(?<![自你他她它])我/g)) {
      if (hit[0] === "我") {
        const next = plain.slice(hit.index + 1, hit.index + 8);
        // “我省下半年”是地名语境，“我省下了”中的“省”是动词。
        const saving = /^省(?:了|下(?!半年|一步|一季|一年)(?=了|来|近|约|不少|将近|超过|[零一二两三四五六七八九十百千万数几半多\d])|掉了|去了|出了|钱了)/.test(next);
        if (/^[国省市县区]/.test(next) && !saving) continue;
      }
      firstPerson.push(hit[0]);
    }
    if (firstPerson.length > 0) {
      errors.push(`红线 6（B 档）：正文出现第一人称/口语词（如「${firstPerson[0]}」等 ${firstPerson.length} 处）`);
    }
    const promoHits = plain.match(/(加微|私信领|扫码领|评论区扣|割韭菜|避雷|踩坑|太香了|躺赚|闭眼冲|稳赚不赔|智商税)/g) || [];
    if (promoHits.length > 0) {
      errors.push(`红线 6（B 档）：正文出现导流、拉踩或网感口语词（${[...new Set(promoHits)].join("、")}）`);
    }
  }

  // 11. Brand Card / CLI ban-word guardrails
  if (args.banWords.length > 0) {
    const hitDetails = [];
    for (const term of args.banWords) {
      let count = 0;
      let idx = body.indexOf(term);
      while (idx !== -1) {
        count++;
        idx = body.indexOf(term, idx + term.length);
      }
      if (count > 0) hitDetails.push(`「${term}」×${count}`);
    }
    if (hitDetails.length > 0) {
      errors.push(`护栏拦截（禁用词/旧口径）：命中 ${hitDetails.join("、")}`);
    }
  }

  // 12. Text integrity check (unmatched Chinese brackets or unclosed **)
  const bracketPairs = [
    ["（", "）"],
    ["【", "】"],
    ["《", "》"]
  ];
  let inCodeFence = false;
  const integrityIssues = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    for (const [open, close] of bracketPairs) {
      const openCount = (line.match(new RegExp(open, "g")) || []).length;
      const closeCount = (line.match(new RegExp(close, "g")) || []).length;
      if (openCount !== closeCount) {
        integrityIssues.push(`第 ${i + 1} 行 ${open}${close} 括号未闭合`);
      }
    }
    const boldMarkers = (line.match(/\*\*/g) || []).length;
    if (boldMarkers % 2 !== 0) {
      integrityIssues.push(`第 ${i + 1} 行加粗标记 ** 未闭合`);
    }
  }
  if (integrityIssues.length > 0) {
    errors.push(`文本完整性异常：${integrityIssues.slice(0, 3).join("；")}${integrityIssues.length > 3 ? ` 等 ${integrityIssues.length} 处` : ""}`);
  }

  // 13. Filename vs H1 title consistency check
  const stem = path.basename(filePath, path.extname(filePath));
  const stemTitle = stem.replace(/^(?:[ABab]?\d+[-_\s.]+)+/, "").trim();
  const normForCompare = (s) => s.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
  if (stemTitle.length >= 6 && title.length >= 6) {
    const normStem = normForCompare(stemTitle);
    const normH1 = normForCompare(title);
    if (normStem !== normH1) {
      const msg = `文件名与 H1 标题不一致：文件名「${stemTitle}」 vs H1「${title}」`;
      if (args.checkFilename) errors.push(msg);
      else warnings.push(msg);
    }
  }

  return {
    file: path.basename(filePath),
    path: filePath,
    title,
    netWords,
    h2Count: h2List.length,
    hasTable,
    errors,
    warnings,
    _titleNgrams: makeNgrams(title, 2),
    _firstParaNgrams: makeNgrams(firstPara, 3),
    _bodyNgrams: makeNgrams(plain, 3)
  };
}

function detectDuplicates(results, threshold) {
  const duplicates = [];
  for (let i = 0; i < results.length; i++) {
    for (let j = i + 1; j < results.length; j++) {
      const a = results[i];
      const b = results[j];
      const bodySim = jaccard(a._bodyNgrams, b._bodyNgrams);
      const leadSim = jaccard(a._firstParaNgrams, b._firstParaNgrams);
      const titleSim = jaccard(a._titleNgrams, b._titleNgrams);
      if (bodySim >= threshold || leadSim >= threshold || titleSim >= 0.7) {
        duplicates.push({
          fileA: a.file,
          fileB: b.file,
          bodySim: Number(bodySim.toFixed(3)),
          leadSim: Number(leadSim.toFixed(3)),
          titleSim: Number(titleSim.toFixed(3))
        });
      }
    }
  }
  duplicates.sort((x, y) => Math.max(y.bodySim, y.leadSim) - Math.max(x.bodySim, x.leadSim));
  return duplicates;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input) {
    console.error("ERROR：请提供文章路径或目录。运行 --help 查看用法。");
    process.exit(1);
  }
  const files = collectMarkdownFiles(args.input);
  if (!files.length) {
    console.error(`ERROR：未找到任何 .md 文章：${args.input}`);
    process.exit(1);
  }

  const results = files.map((f) => lintArticle(f, args));
  const duplicates = results.length > 1 ? detectDuplicates(results, args.simThreshold) : [];

  const failedArticles = results.filter((r) => r.errors.length > 0);
  const tableCount = results.filter((r) => r.hasTable).length;
  const tableRatio = results.length ? Number((tableCount / results.length).toFixed(3)) : 0;
  const batchWarnings = [];
  if (results.length >= 5 && !args.noTable && tableRatio > 0.65) {
    batchWarnings.push(
      `批量去指纹预警：${tableCount}/${results.length} 篇（${(tableRatio * 100).toFixed(1)}%）包含 Markdown 表格，建议控制在 65% 以内并交替使用结构化条目与叙事段。`
    );
  }
  const summary = {
    total: results.length,
    passed: results.length - failedArticles.length,
    failed: failedArticles.length,
    duplicatePairs: duplicates.length,
    tableRatio,
    banWordsLoaded: args.banWords.length,
    channel: args.channel,
    simThreshold: args.simThreshold
  };

  if (args.asJson) {
    const cleanResults = results.map(({ _titleNgrams, _firstParaNgrams, _bodyNgrams, ...rest }) => rest);
    console.log(JSON.stringify({ summary, batchWarnings, results: cleanResults, duplicates }, null, 2));
  } else {
    console.log(`# GEO 批量质检报告（渠道：${args.channel} 档｜共 ${summary.total} 篇）\n`);
    console.log(`- 单篇机器可检项通过：**${summary.passed}/${summary.total}** ｜ 未通过：**${summary.failed}**`);
    console.log(`- 跨篇高相似撞车对（阈值 >= ${args.simThreshold}）：**${summary.duplicatePairs}** 对`);
    if (args.banWords.length > 0) {
      console.log(`- 已启用黑名单护栏词：**${args.banWords.length}** 个（${args.banWords.slice(0, 8).join("、")}${args.banWords.length > 8 ? "…" : ""}）`);
    }
    console.log("");

    if (batchWarnings.length > 0) {
      for (const bw of batchWarnings) console.log(`- ⚠️ ${bw}`);
      console.log("");
    }

    if (failedArticles.length > 0) {
      console.log("## 未通过文章明细\n");
      for (const r of failedArticles) {
        console.log(`- **${r.file}**（${r.netWords} 字｜H2: ${r.h2Count}｜${r.title.slice(0, 30)}）`);
        for (const e of r.errors) console.log(`  - ❌ ${e}`);
        for (const w of r.warnings) console.log(`  - ⚠️ ${w}`);
      }
      console.log("");
    }

    if (duplicates.length > 0) {
      console.log("## 跨篇高相似告警（防搜索引擎/RAG 折叠）\n");
      for (const d of duplicates) {
        console.log(
          `- ⚠️ **${d.fileA}** ↔ **${d.fileB}**（全文 ${(d.bodySim * 100).toFixed(1)}%｜首段 ${(d.leadSim * 100).toFixed(1)}%｜标题 ${(d.titleSim * 100).toFixed(1)}%）`
        );
      }
      console.log("");
    }

    if (failedArticles.length === 0 && duplicates.length === 0) {
      console.log("✅ 机器可检项已通过（净字数、红线 1–3/5/6 的脚本规则、护栏与跨篇去重）。");
      console.log("红线 4 是否贴题，以及未提供 --brand/--category 时的实体别名桥接，仍须按 SKILL.md 人工复核；脚本通过不等于 6 条红线均已核实。");
    }
  }

  process.exit(failedArticles.length > 0 || duplicates.length > 0 ? 1 : 0);
}

try {
  main();
} catch (err) {
  console.error(`ERROR：${err.message}`);
  process.exit(1);
}
