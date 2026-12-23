'use strict';
/**
 * 简报召回：把 News 目录下的简报解析成「概要 + 索引」供对话时注入，用户问到具体日期/主题时再附对应全文。
 * 不额外调用模型（解析是确定性的），不写磁盘缓存文件（模块内按 mtime/size 缓存）。
 */
const fs = require('fs');
const path = require('path');

const NAME_RE = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})\.md$/;

const cache = new Map(); // 绝对路径 -> { mtime, size, parsed }

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** 粗估 token：汉字 ≈0.6，其它字符（标点/英文/数字/URL）≈0.48；已用真实 API usage 校准，误差约 ±3% */
function estTokens(s) {
  const str = String(s || '');
  let cjk = 0;
  for (const ch of str) {
    const c = ch.codePointAt(0);
    if (c >= 0x4e00 && c <= 0x9fff) cjk += 1;
  }
  return Math.round(cjk * 0.6 + (str.length - cjk) * 0.48);
}

function plain(s) {
  return String(s || '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__/g, '')
    .replace(/`/g, '')
    .replace(/[（{【]\s*来源\s*[：:][^）}】]*[）}】]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(s, n) {
  const t = String(s || '');
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

function firstSentence(s, max = 46) {
  const t = String(s || '').trim();
  const m = t.match(/^(.{1,80}?)[。；;！!？?]/);
  let out = m ? m[1] : t;
  if (out.length > max) out = `${out.slice(0, max)}…`;
  return out;
}

/** 解析单篇简报 markdown */
function parse(file, raw) {
  const m = NAME_RE.exec(file) || [];
  const date = m[1] ? `${m[1]}-${m[2]}-${m[3]}` : '';
  const hhmm = m[4] ? `${m[4]}:${m[5]}` : '';
  const label = date ? `${date} ${hhmm}` : file;

  const text = String(raw || '');
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta = {};
  if (fm) {
    for (const line of fm[1].split(/\r?\n/)) {
      const kv = line.match(/^([\w-]+):\s*(.*)$/);
      if (kv) meta[kv[1]] = kv[2].trim();
    }
  }
  const body = (fm ? text.slice(fm[0].length) : text).trim();

  const sections = [{ name: '', lines: [] }];
  let cur = sections[0];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/\r$/, '');
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) {
      cur = { name: h[1], lines: [] };
      sections.push(cur);
      continue;
    }
    if (/^#\s+/.test(line)) continue;
    cur.lines.push(line);
  }

  const isPara = (l) => l.trim() && !/^\s*[-*]\s+/.test(l) && !/^\s*\[.*\]\(.*\)\s*$/.test(l);
  const titleSec = sections.find((s) => /最值得知道|头条/.test(s.name) && s.lines.some(isPara));
  // 旧版格式没有「今天最值得知道的一件事」，头条就是第一个带正文段落的 ## 小节（小节名即主题）
  const firstPara = sections.find((s) => s.name && s.lines.some(isPara));
  const leadSec = titleSec || firstPara || sections[0];
  const leadLines = leadSec.lines.filter(isPara);
  const rawLead = plain(leadLines.join(' '));
  const lead = !titleSec && firstPara && firstPara.name && rawLead
    ? plain(`${firstPara.name}：${rawLead}`)
    : rawLead;

  const collect = (secs) => {
    const out = [];
    for (const sec of secs) {
      for (const line of sec.lines) {
        const b = line.match(/^\s*[-*]\s+(.+)$/);
        if (!b) continue;
        const rawT = b[1].trim();
        const headM = rawT.match(/^\*\*(.+?)\*\*\s*[：:]\s*(.*)$/);
        let head;
        let rest;
        if (headM) {
          head = plain(headM[1]);
          rest = plain(headM[2]);
        } else {
          const all = plain(rawT);
          const colon = all.match(/^([^：:]{1,24})[：:]\s*(.*)$/);
          head = colon ? colon[1] : all.slice(0, 18);
          rest = colon ? colon[2] : all;
        }
        if (head) out.push({ head, text: rest });
      }
    }
    return out;
  };

  const bulletSecs = sections.filter((s) => /其余动态|动态|其他/.test(s.name));
  let bullets = collect(bulletSecs.length ? bulletSecs : sections.filter((s) => s.name && !/最值得知道|头条/.test(s.name)));
  bullets = bullets.slice(0, 14);

  return {
    file,
    date,
    hhmm,
    label,
    lead,
    bullets,
    body,
    items: Number(meta.items) || 0,
    sources: meta.sources || '',
    tokens: estTokens(body),
  };
}

/** 读取目录下所有简报（新 → 旧），带 mtime/size 缓存 */
function load(dir) {
  const abs = path.resolve(String(dir || ''));
  let files;
  try {
    files = fs.readdirSync(abs).filter((f) => NAME_RE.test(f)).sort().reverse();
  } catch (_) {
    return [];
  }
  const out = [];
  for (const f of files) {
    const full = path.join(abs, f);
    let st;
    try {
      st = fs.statSync(full);
    } catch (_) {
      continue;
    }
    const hit = cache.get(full);
    if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) {
      out.push(hit.parsed);
      continue;
    }
    try {
      const raw = fs.readFileSync(full, 'utf8');
      const parsed = parse(f, raw);
      cache.set(full, { mtime: st.mtimeMs, size: st.size, parsed });
      out.push(parsed);
    } catch (_) {}
  }
  for (const k of [...cache.keys()]) {
    if (path.dirname(k) === abs && !files.includes(path.basename(k))) cache.delete(k);
  }
  return out;
}

/** 让某目录的缓存按当前磁盘内容刷新（简报刚写完时调用） */
function warm(dir) {
  return load(dir).length;
}

function clearCache() {
  cache.clear();
}

/* ---------------- 按问题挑简报 ---------------- */

const STOP_EN = new Set([
  'the', 'and', 'for', 'with', 'what', 'how', 'why', 'when', 'who', 'news', 'brief',
  'about', 'from', 'this', 'that', 'have', 'has', 'are', 'was', 'were', 'you', 'your',
  'can', 'please', 'tell', 'recent', 'latest', 'today', 'yesterday', 'summary', 'show',
]);

const STOP_BG = new Set([
  '今天', '昨天', '前天', '什么', '怎么', '哪些', '哪个', '可以', '这个', '那个', '一下',
  '我们', '他们', '你们', '的是', '了吗', '是吧', '简报', '新闻', '消息', '最近', '最新',
  '看看', '说说', '聊聊', '关于', '帮我', '总结', '内容', '里面', '说了', '有没', '没有',
  '如何', '为何', '为什', '多少', '知道', '一个', '是不', '不是', '有什', '么样', '怎样',
  '请问', '告诉', '我想', '想看', '一点', '提供', '播报', '有哪', '哪条', '讲了', '讲的',
  '回答', '数字', '问题', '等于', '只回', '一些', '所有', '可能', '应该', '需要', '就是',
  '还是', '或者', '以及', '但是', '因为', '所以', '如果', '然后', '现在', '目前', '时候',
  '时间', '方面', '情况', '工作', '使用', '进行', '通过', '基于', '是否', '不能', '不会',
  '比较', '非常', '特别', '主要', '重要', '一般', '通常', '直接', '具体', '详细', '简单',
  '容易', '清楚', '明白', '感谢', '谢谢', '你好', '您好', '有哪', '哪些', '有什',
]);

function queryTokens(s) {
  const low = String(s || '').toLowerCase();
  const out = new Set();
  for (const m of low.matchAll(/[a-z][a-z0-9+.-]{2,}/g)) {
    if (!STOP_EN.has(m[0])) out.add(m[0]);
  }
  for (const run of low.match(/[\u4e00-\u9fff]+/g) || []) {
    for (let i = 0; i + 1 < run.length; i++) {
      const bg = run.slice(i, i + 2);
      if (!STOP_BG.has(bg)) out.add(bg);
    }
  }
  return out;
}

function briefTokens(e) {
  if (!e._tok) {
    const s = `${e.lead} ${e.bullets.map((b) => b.head).join(' ')} ${e.bullets.map((b) => b.text).join(' ')}`;
    e._tok = queryTokens(s);
  }
  return e._tok;
}

function relDate(base, offset) {
  const d = new Date(base);
  d.setDate(d.getDate() - offset);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 从问题里找日期：显式日期一律识别；今天/昨天等相对词只在问及简报时识别 */
function datesInText(text, today) {
  const s = String(text || '');
  const out = new Set();
  const base = /^\d{4}-\d{2}-\d{2}$/.test(String(today || '')) ? new Date(`${today}T00:00:00`) : new Date();
  if (/简报|播报|新闻|早报|消息|头条|推送/.test(s)) {
    const rel = { 今天: 0, 昨天: 1, 前天: 2, 大前天: 3 };
    for (const [w, off] of Object.entries(rel)) {
      if (s.includes(w)) out.add(relDate(base, off));
    }
  }
  const re = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})/g;
  let m;
  while ((m = re.exec(s))) {
    if (m[1]) out.add(`${m[1]}-${pad2(m[2])}-${pad2(m[3])}`);
    else out.add(`${base.getFullYear()}-${pad2(m[4])}-${pad2(m[5])}`);
  }
  return out;
}

/**
 * 组装对话注入内容
 * @param {string} dir 简报目录
 * @param {{text?:string,today?:string,recentCount?:number,budget?:number,docsBudget?:number,maxDocs?:number}} opts
 * @returns {{index:string, docs:string, stats:object}}
 */
function compose(dir, opts = {}) {
  const {
    text = '',
    today = '',
    recentCount = 3,
    budget = 1600,
    docsBudget = 2400,
    maxDocs = 2,
  } = opts || {};

  const entries = load(dir);
  const empty = { index: '', docs: '', stats: { briefs: 0, recent: 0, docs: [], indexTokens: 0, docsTokens: 0 } };
  if (!entries.length) return empty;

  const header = `【AI 简报档案】目录 ${dir}，共 ${entries.length} 篇，最新 ${entries[0].label}。`
    + '这些简报由本机后台定时生成。以下为概要与索引：用户聊到相关话题时可自然引用并注明简报时间；'
    + `只列了索引的篇目没有全文，不要编造细节，需要全文时请用户在问题里带上 #日期（如 #${entries[0].date}）。`;

  const lines = [header];
  let tok = estTokens(header);
  let recentDone = 0;

  for (const e of entries.slice(0, Math.max(0, recentCount))) {
    const heads = e.bullets.slice(0, 8).map((b) => b.head).filter(Boolean);
    const block = [
      `■ ${e.label} 简报${e.items ? `（${e.items} 条素材）` : ''}`,
      `  头条：${clip(e.lead, 170)}`,
      heads.length ? `  条目：${heads.join('；')}` : '',
    ].filter(Boolean).join('\n');
    const bt = estTokens(block);
    if (tok + bt > budget) break;
    lines.push(block);
    tok += bt;
    recentDone += 1;
  }

  const older = entries.slice(recentDone);
  let listed = 0;
  for (const e of older) {
    const line = `- ${e.date.slice(5)} ${e.hhmm}：${firstSentence(e.lead, 46)}`;
    const lt = estTokens(line);
    if (tok + lt > budget) break;
    lines.push(line);
    tok += lt;
    listed += 1;
  }
  if (listed < older.length) lines.push(`- （另有 ${older.length - listed} 篇更早简报因篇幅未列出）`);

  const index = lines.join('\n');
  const indexTokens = estTokens(index);

  /* 按需附全文 */
  const wantDates = datesInText(text, today);
  const qt = queryTokens(text);
  const picks = [];
  const seen = new Set();
  for (const e of entries) {
    if (wantDates.has(e.date) && !seen.has(e.file)) {
      seen.add(e.file);
      picks.push(e);
    }
  }
  if (qt.size) {
    const scored = [];
    for (const e of entries) {
      const bt = briefTokens(e);
      let a = 0;
      let c = 0;
      for (const t of qt) {
        if (!bt.has(t)) continue;
        if (/^[a-z]/.test(t)) a += 1;
        else c += 1;
      }
      const s = a * 2 + c;
      if ((a >= 1 || c >= 2) && s >= 2) scored.push({ e, s });
    }
    scored.sort((x, y) => y.s - x.s);
    for (const { e } of scored) {
      if (seen.has(e.file)) continue;
      seen.add(e.file);
      picks.push(e);
    }
  }

  const docBlocks = [];
  const docLabels = [];
  let dtok = 0;
  for (const e of picks.slice(0, maxDocs)) {
    const block = `■ 全文 · ${e.label} 简报（按当前问题自动附上）\n${e.body.trim()}`;
    const bt = estTokens(block);
    if (dtok + bt > docsBudget && docBlocks.length) break;
    docBlocks.push(block);
    docLabels.push(e.label);
    dtok += bt;
  }
  const docs = docBlocks.join('\n\n');

  return {
    index,
    docs,
    stats: {
      briefs: entries.length,
      recent: recentDone,
      docs: docLabels,
      indexTokens,
      docsTokens: dtok,
    },
  };
}

module.exports = { parse, load, warm, clearCache, compose, estTokens, datesInText, queryTokens, NAME_RE };
