'use strict';
/**
 * 简报生成：选材 → 生成 → 去 AI 味润色 → 落盘
 * 输出目录由配置决定（默认 E:\News），文件名 YYYY-MM-DD_HHmm.md
 */
const fs = require('fs');
const path = require('path');
const api = require('../api');
const { BRIEF_SYSTEM, HUMANIZE_SYSTEM, buildBriefUser } = require('./humanize');

const NAME_RE = /^\d{4}-\d{2}-\d{2}_\d{4}\.md$/;

function pad(n) {
  return String(n).padStart(2, '0');
}

function stamp(d = new Date()) {
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}${pad(d.getMinutes())}`,
    label: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`,
    iso: d.toISOString(),
  };
}

function stripFence(s) {
  let t = String(s || '').trim();
  t = t.replace(/^```(?:markdown|md)?\s*\n/i, '').replace(/\n```\s*$/i, '');
  return t.trim();
}

/** 多来源轮转取前 n 条，避免某个源霸屏 */
function pick(items, max) {
  const buckets = new Map();
  for (const it of items || []) {
    const k = it.source || 'other';
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(it);
  }
  const out = [];
  let round = 0;
  while (out.length < max && round < 50) {
    let added = 0;
    for (const arr of buckets.values()) {
      if (arr[round]) {
        out.push(arr[round]);
        added += 1;
      }
      if (out.length >= max) break;
    }
    if (!added) break;
    round += 1;
  }
  return out;
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** 目录里最新的简报时间戳（ms），没有则 0 */
function lastBuiltAt(dir) {
  try {
    const files = fs.readdirSync(dir).filter((f) => NAME_RE.test(f));
    if (!files.length) return 0;
    return Math.max(...files.map((f) => fs.statSync(path.join(dir, f)).mtimeMs));
  } catch (_) {
    return 0;
  }
}

function shouldBuild(dir, minGapHours) {
  const last = lastBuiltAt(dir);
  if (!last) return true;
  return Date.now() - last >= Math.max(0, minGapHours) * 3600 * 1000;
}

function list(dir, limit = 40) {
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => NAME_RE.test(f))
      .sort()
      .reverse()
      .slice(0, limit)
      .map((f) => {
        const full = path.join(dir, f);
        const st = fs.statSync(full);
        let title = '';
        try {
          const head = fs.readFileSync(full, 'utf8').slice(0, 600);
          const m = head.match(/^#\s+(.+)$/m);
          title = m ? m[1].trim() : '';
        } catch (_) {}
        return { file: f, name: f.replace(/\.md$/, ''), title, size: st.size, mtime: st.mtimeMs };
      });
  } catch (_) {
    return [];
  }
}

/** 只允许读目录内的合法文件名，防路径穿越 */
function read(dir, file) {
  const base = path.basename(String(file || ''));
  if (!NAME_RE.test(base)) throw new Error('文件名不合法');
  return fs.readFileSync(path.join(dir, base), 'utf8');
}

/**
 * @param {object} opts
 * @param {Array} opts.items        采集到的素材
 * @param {object} opts.conf          api 配置 { baseUrl,key,model }
 * @param {string} opts.outDir        输出目录
 * @param {number} [opts.maxItems]
 * @param {boolean} [opts.humanize]
 * @param {AbortSignal} [opts.signal]
 * @param {(step:string)=>void} [opts.onStep]
 */
async function build(opts) {
  const { items, conf, outDir, maxItems = 20, humanize = true, signal, onStep } = opts || {};
  if (!conf || !conf.baseUrl || !conf.model) throw new Error('未配置 API 地址或模型');
  if (!items || !items.length) throw new Error('没有可用的采集素材');

  const picked = pick(items, maxItems);
  const t = stamp();
  const step = (s) => { if (typeof onStep === 'function') onStep(s); };

  step('brief');
  const r1 = await api.chat(
    { ...conf, temperature: 0.5, stream: false },
    [
      { role: 'system', content: BRIEF_SYSTEM },
      { role: 'user', content: buildBriefUser(t.label, picked) },
    ],
    () => {},
    signal
  );
  let body = stripFence(r1.text);
  if (!body) throw new Error('模型返回了空内容');

  if (humanize) {
    step('humanize');
    try {
      const r2 = await api.chat(
        { ...conf, temperature: 0.3, stream: false },
        [
          { role: 'system', content: HUMANIZE_SYSTEM },
          { role: 'user', content: body },
        ],
        () => {},
        signal
      );
      const cleaned = stripFence(r2.text);
      // 润色结果太短（模型跑偏）就保留第一版
      if (cleaned && cleaned.length > body.length * 0.55) body = cleaned;
    } catch (e) {
      if (signal && signal.aborted) throw e;
      // 润色失败不影响出稿
      step('humanize-failed');
    }
  }

  body = body.replace(/\{日期\}/g, t.date);
  if (!/^#\s/m.test(body)) body = `# ${t.date} AI 简报\n\n${body}`;

  const sources = [...new Set(picked.map((it) => it.sourceLabel))];
  const front = [
    '---',
    `date: ${t.iso}`,
    `items: ${picked.length}`,
    `sources: ${sources.join('、')}`,
    `model: ${conf.model}`,
    `humanized: ${humanize ? 'true' : 'false'}`,
    '---',
    '',
  ].join('\n');

  ensureDir(outDir);
  const file = path.join(outDir, `${t.date}_${t.time}.md`);
  fs.writeFileSync(file, front + body.trim() + '\n', 'utf8');

  return {
    file,
    name: `${t.date}_${t.time}`,
    items: picked.length,
    sources,
    humanized: !!humanize,
    chars: body.length,
  };
}

module.exports = { build, list, read, shouldBuild, lastBuiltAt, pick, stamp, NAME_RE };
