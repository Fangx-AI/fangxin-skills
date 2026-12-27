const { readFile } = require('node:fs/promises');

const ARTICLE_URL = process.argv[2];
const ARTICLE_DAY = process.argv[3];
const ARTICLE_DAY_LABEL = process.argv[4];

if (!ARTICLE_URL) {
  console.error('Usage: node add_article.cjs <url> [day_number] [day_label]');
  process.exit(1);
}

function extractContentWithImages(html) {
  // Ignore raw script text and comments before balancing nested article containers.
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const divs = /<\/?div\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  let start = 0, depth = 0, rawHtml = '';
  for (const { 0: tag, index } of markup.matchAll(divs)) {
    if (/\sid\s*=\s*(["'])js_content\1/i.test(tag)) {
      if (start) throw new Error('Multiple article bodies');
      start = index + tag.length;
      depth = 1;
    } else if (depth) {
      depth += tag.startsWith('</') ? -1 : 1;
      if (!depth) rawHtml = markup.slice(start, index);
    }
  }
  const images = [];
  const imageTags = /<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  let processed = rawHtml.replace(imageTags, tag => {
    const attributes = tag.matchAll(/\s([^\s=/>]+)\s*=\s*(["'])(.*?)\2/gs);
    const src = [...attributes].find(([, name]) => name.toLowerCase() === 'data-src')?.[3];
    if (!src) return '';
    const url = src.replace(/&amp;/g, '&');
    const idx = images.length;
    images.push(url);
    return `\n\n[IMG:${idx}]\n\n`;
  });
  processed = processed
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<\/section>/gi, '\n')
    .replace(/<\/div\s*>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: processed, images };
}

function extractTitle(html) {
  const m = html.match(/<h1[^>]*class="rich_media_title"[^>]*>([\s\S]*?)<\/h1>/);
  if (m) return m[1].replace(/<[^>]+>/g, '').trim();
  const mActivity = html.match(/id="activity-name"[^>]*>([\s\S]*?)<\/h1>/);
  if (mActivity) return mActivity[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
  const mMsgTitleSingle = html.match(/var\s+msg_title\s*=\s*'([^']*)'/);
  if (mMsgTitleSingle) return mMsgTitleSingle[1].replace(/&nbsp;/g, ' ').trim();
  const mOg = html.match(/og:title[^>]*content="([^"]*)"/);
  if (mOg) return mOg[1].replace(/&nbsp;/g, ' ').trim();
  const m2 = html.match(/<title>(.*?)<\/title>/);
  if (m2) return m2[1].trim();
  return '';
}

function extractCover(html) {
  const m = html.match(/var\s+msg_cdn_url\s*=\s*"([^"]+)"/);
  if (m) return m[1];
  const m2 = html.match(/twitter:image[^>]*content="([^"]+)"/);
  if (m2) return m2[1];
  return '';
}

function timestampToChinaDate(timestampSeconds) {
  const timestamp = Number(timestampSeconds);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
  return new Date((timestamp + 8 * 60 * 60) * 1000).toISOString().slice(0, 10);
}

function extractPublishedAt(html) {
  const publishTime = html.match(/\bvar\s+publish_time\s*=\s*(["'])(.*?)\1/)?.[2];
  if (publishTime && /^\d{4}-\d{2}-\d{2}/.test(publishTime)) return publishTime.slice(0, 10);

  const timestamp = html.match(/(?:^|[;>{\n]|\bvar\s+)\s*ct\s*=\s*(["']?)(\d{10})\1(?=\s*[,;<]|\s*$)/m)?.[2];
  return timestamp ? timestampToChinaDate(timestamp) : '';
}

function extractShortTitle(title) {
  let t = title
    .replace(/^(一人公司|独舟一人公司|方鑫一人公司)(创业日志|创业周报|日报|周报)?\s*(No\.?|Day)?\s*\d+\s*[|｜:：·\u00B7\s-]*/i, '')
    .replace(/^(一人公司|独舟一人公司|方鑫一人公司)(创业日志|创业周报)?\s*[·\u00B7\s]*[Dd]ay\s*\d+\s*[|\uff5c:：]?\s*/i, '')
    .replace(/^(开发日志)[Dd]ay\s*\d+\s*[——|\uff5c:：]+\s*/i, '')
    .trim();
  if (!t || t === title) {
    t = title.replace(/^.*?(?:[Dd]ay|No\.?)\s*\d+\s*[|\uff5c｜:：·\u00B7]\s*/i, '').trim();
  }
  if (!t) t = title;
  return t;
}

function extractSummary(text, maxLen = 80) {
  if (!text) return '';
  const clean = text.replace(/\[IMG:\d+\]/g, '').trim();
  const lines = clean.split('\n').filter(l => l.trim().length > 10);
  if (lines.length > 0) {
    let s = lines[0].trim();
    if (s.length > maxLen) s = s.substring(0, maxLen) + '…';
    return s;
  }
  return '';
}

function autoTag(title, content) {
  const tags = [];
  const text = (title || '') + ' ' + (content || '').substring(0, 500);
  if (/DeskFlow/i.test(text)) tags.push('DeskFlow');
  if (/AI/i.test(text) && tags.length < 3) tags.push('AI');
  if (/自媒体|视频|口播|抖音|小红书/.test(text) && tags.length < 3) tags.push('自媒体');
  if (/服务器|部署|上线/.test(text) && tags.length < 3) tags.push('技术');
  if (/思考|感悟|心态|方向|孤独|成长/.test(text) && tags.length < 3) tags.push('思考');
  if (/工具|效率|自动化/.test(text) && tags.length < 3) tags.push('工具');
  if (/学习|读书/.test(text) && tags.length < 3) tags.push('学习');
  if (/开发|编程|代码/.test(text) && tags.length < 3) tags.push('开发');
  if (/周报/.test(title)) tags.push('周报');
  if (tags.length === 0) tags.push('日志');
  return tags.slice(0, 3);
}

async function main() {
  const { normalizeJournalDay, resolveJournalIdentity } = await import('./src/utils/journal.ts');
  const { validateJournal, writeAtomic } = await import('./scripts/journal-data.mjs');
  const { buildBodyBlocks } = await import('./scripts/journal-markdown-format.mjs');
  const url = new URL(ARTICLE_URL);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Expected an HTTP(S) URL');
  const parseDay = value => normalizeJournalDay(/^\d+$/.test(value) ? Number(value) : value);
  const requestedDay = ARTICLE_DAY_LABEL !== undefined ? parseDay(ARTICLE_DAY_LABEL)
    : ARTICLE_DAY !== undefined ? parseDay(ARTICLE_DAY) : undefined;
  const resp = await fetch(ARTICLE_URL, {
    signal: AbortSignal.timeout(15000),
    headers: {
      'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.49 NetType/WIFI Language/zh_CN',
      'Accept': 'text/html,application/xhtml+xml',
    }
  });
  if (resp.status !== 200) throw new Error(`HTTP ${resp.status} while fetching article`);
  const html = await resp.text();

  const fullTitle = extractTitle(html);
  const { text, images } = extractContentWithImages(html);
  const cover = extractCover(html);
  const publishedAt = extractPublishedAt(html);

  if (!text || !fullTitle) throw new Error('Failed to extract article title or body');
  const issues = [...fullTitle.matchAll(/(?<![a-z0-9_])(Day|No\.?)\s*(\d+)(?![a-z0-9_]|\.\d)/gi)];
  if (issues.length > 1) throw new Error('Ambiguous article issue');
  const [issue] = issues;
  const prefix = issue ? fullTitle.slice(0, issue.index) : '';
  const weekly = /周报[\s·|｜:：—-]*$/.test(prefix);
  if (issue && (/周报/.test(prefix) && !weekly || weekly && /^day$/i.test(issue[1]))) {
    throw new Error('Ambiguous weekly issue');
  }
  if (issue && /^no/i.test(issue[1]) && !weekly && !/(?:日报|纪实|日志|一人公司)[\s·|｜:：—-]*$/.test(prefix)) {
    throw new Error('Ambiguous issue number');
  }
  const inferredDay = issue ? parseDay((weekly ? 'W' : '') + issue[2]) : undefined;
  if (requestedDay !== undefined && inferredDay !== undefined && requestedDay !== inferredDay) {
    throw new Error('Requested issue conflicts with the article title');
  }
  const day = normalizeJournalDay(requestedDay ?? inferredDay);
  const jsonPath = 'public/data/journal-entries.json';
  const original = await readFile(jsonPath, 'utf8');
  const entries = JSON.parse(original);
  if (!Array.isArray(entries) || entries.length) validateJournal(entries);
  const existingIdx = entries.findIndex(e => normalizeJournalDay(e.day) === day);
  const existing = entries[existingIdx];
  for (const source of [existing?.sourceUrl, existing?.source_url]) {
    if (source && new URL(source).href !== url.href) throw new Error('Existing issue has a different source URL');
  }
  const entry = {
    ...existing,
    ...resolveJournalIdentity({ day, slug: existing?.slug }),
    sourceUrl: url.href,
    title: extractShortTitle(fullTitle),
    summary: extractSummary(text),
    content: text,
    tags: autoTag(fullTitle, text),
  };
  if (cover) entry.cover = cover;
  if (images.length > 0) entry.images = images;
  if (publishedAt) entry.publishedAt = publishedAt;

  if (existing) entries[existingIdx] = entry;
  else entries.unshift(entry);
  validateJournal(entries);
  buildBodyBlocks(entry); // Refuse stale manual layout anchors before touching the master.
  if (await readFile(jsonPath, 'utf8') !== original) throw new Error('Journal changed during import');
  await writeAtomic(jsonPath, JSON.stringify(entries));
  console.log(`Saved ${entry.slug} to ${jsonPath} (${entries.length} entries)`);
}

main().catch(error => {
  console.error('Article import failed:', error.message);
  process.exitCode = 1;
});
