'use strict';
/**
 * 配置与聊天记录持久化
 * 全部落在 app.getPath('userData') 下：
 *   config.json
 *   records/YYYY-MM-DD.json
 */
const fs = require('fs');
const path = require('path');

let ROOT = '';
let REC_DIR = '';
let CONFIG_PATH = '';

function init(userData) {
  ROOT = userData;
  REC_DIR = path.join(ROOT, 'records');
  CONFIG_PATH = path.join(ROOT, 'config.json');
  fs.mkdirSync(REC_DIR, { recursive: true });
}

const DEFAULTS = {
  accent: '#5ad2ff',
  borderStyle: 'smooth', // smooth | square
  api: { baseUrl: '', key: '', model: '', stream: true, temperature: 0.7 },
  autoStart: true,
  size: { w: 8, h: 16 }, // 屏宽/8 = 长，屏高/16 = 宽
  dock: { edge: 'right', ratio: 0.4 }, // 停靠边 + 沿屏高度位置（0=顶 1=底）
  contextChars: 6000,
  trend: {
    enabled: true,
    intervalMin: 30,
    sources: {
      github: true, hackernews: true, arxiv: true,
      juejin: true, csdn: false, infoq: false, reddit: false,
    },
  },
  news: {
    auto: true,
    outDir: '', // 首次生成简报时由用户选择，之后可在简报面板或设置里更改
    maxItems: 20,
    minGapHours: 6,
    humanize: true,
    recall: true, // 对话时带上简报概要与索引
  },
};

let cfg = null;

function readConfig() {
  if (cfg) return cfg;
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (_) {}
  cfg = merge(structuredClone(DEFAULTS), raw);
  return cfg;
}

function merge(base, patch) {
  for (const k of Object.keys(patch || {})) {
    if (patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k]) && base[k] && typeof base[k] === 'object') {
      merge(base[k], patch[k]);
    } else if (patch[k] !== undefined) {
      base[k] = patch[k];
    }
  }
  return base;
}

function saveConfig(patch) {
  const next = merge(readConfig(), patch || {});
  cfg = next;
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  } catch (e) {
    console.error('saveConfig failed', e);
  }
  return next;
}

/* ---------------- records ---------------- */

function pad(n) { return String(n).padStart(2, '0'); }

function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function nowISO() { return new Date().toISOString(); }

function recFile(key) { return path.join(REC_DIR, `${key}.json`); }

function readDay(key) {
  try {
    const arr = JSON.parse(fs.readFileSync(recFile(key), 'utf8'));
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

function writeDay(key, arr) {
  try {
    fs.writeFileSync(recFile(key), JSON.stringify(arr, null, 1), 'utf8');
  } catch (e) {
    console.error('writeDay failed', e);
  }
  return arr;
}

let seq = 0;
function appendRecord(rec) {
  const key = rec.date || dateKey();
  const arr = readDay(key);
  const item = {
    id: `${Date.now()}-${(seq++).toString(36)}`,
    date: key,
    role: rec.role === 'assistant' ? 'assistant' : 'user',
    text: String(rec.text || ''),
    images: Array.isArray(rec.images) ? rec.images.slice(0, 8) : [],
    ts: rec.ts || nowISO(),
    model: rec.model || '',
  };
  arr.push(item);
  writeDay(key, arr);
  return item;
}

function updateRecord(key, id, patch) {
  const arr = readDay(key);
  const i = arr.findIndex((r) => r.id === id);
  if (i < 0) return null;
  arr[i] = Object.assign(arr[i], patch);
  writeDay(key, arr);
  return arr[i];
}

function listDays() {
  let files = [];
  try {
    files = fs.readdirSync(REC_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f));
  } catch (_) {}
  return files
    .map((f) => f.replace('.json', ''))
    .sort((a, b) => (a < b ? 1 : -1));
}

function listAll() {
  return listDays().map((date) => {
    const records = readDay(date);
    return { date, count: records.length, records };
  });
}

function listIndex() {
  return listDays().map((date) => {
    const records = readDay(date);
    return {
      date,
      count: records.length,
      first: records.length ? records[0].ts : '',
      last: records.length ? records[records.length - 1].ts : '',
      preview: records.filter((r) => r.role === 'user' && r.text).slice(0, 1).map((r) => r.text.slice(0, 40))[0] || '',
    };
  });
}

/* ---------------- trend cache ---------------- */

function trendFile() { return path.join(ROOT, 'trend.json'); }

function readTrend() {
  try {
    return JSON.parse(fs.readFileSync(trendFile(), 'utf8'));
  } catch (_) {
    return null;
  }
}

function writeTrend(data) {
  try {
    fs.writeFileSync(trendFile(), JSON.stringify(data), 'utf8');
  } catch (e) {
    console.error('writeTrend failed', e);
  }
  return data;
}

module.exports = {
  init, readConfig, saveConfig, DEFAULTS,
  dateKey, nowISO, readDay, writeDay, appendRecord, updateRecord, listAll, listIndex,
  readTrend, writeTrend,
};
