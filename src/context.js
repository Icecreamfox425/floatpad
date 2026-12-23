'use strict';
/**
 * 上下文装配：#日期 标记解析 + 提示词拼装
 * 默认只检索「当天」，出现 #日期 时额外检索该日期
 */

const CN_OFFSET = { 今天: 0, 昨天: 1, 前天: 2, 大前天: 3 };

const DATE_RE = /#\s*(?:(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})|(今天|昨天|前天|大前天))/g;

function pad(n) { return String(n).padStart(2, '0'); }

/** @returns {{clean:string, dates:string[], hadMarker:boolean}} */
function extractDates(text, now = new Date()) {
  const src = String(text || '');
  const found = new Set();
  DATE_RE.lastIndex = 0;
  let m;
  while ((m = DATE_RE.exec(src)) !== null) {
    if (m[1]) found.add(`${m[1]}-${pad(m[2])}-${pad(m[3])}`);
    else if (m[4]) found.add(`${now.getFullYear()}-${pad(m[4])}-${pad(m[5])}`);
    else if (m[6]) {
      const d = new Date(now);
      d.setDate(d.getDate() - CN_OFFSET[m[6]]);
      found.add(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    }
  }
  const clean = src.replace(DATE_RE, '').replace(/[ \t]{2,}/g, ' ').replace(/^\s+|\s+$/g, '');
  return { clean: clean || src.trim(), dates: [...found], hadMarker: found.size > 0 };
}

const SYS_HEAD = [
  '你是 FloatPad，一个常驻屏幕右边缘的极简对话助理。回答要短、准、可执行，默认不超过 120 字，除非用户明确要求展开。',
  '若提供了聊天记录作为参考，请优先依据参考内容回答；没有相关记录时不要编造。',
].join('\n');

/**
 * @param {(date:string)=>Array} readDay  读取某天记录
 * @param {string} today  今天日期键
 * @param {{text:string, images?:string[], extraDates?:string[], budget?:number}} payload
 */
function buildMessages(readDay, today, payload) {
  const {
    text, images = [], extraDates = [], budget = 6000,
    news = '', newsDocs = '',
  } = payload || {};
  const dates = [today, ...extraDates.filter((d) => d && d !== today)];
  const blocks = [];

  for (const d of dates) {
    const recs = (readDay(d) || []).filter((r) => r.text || (r.images && r.images.length));
    if (!recs.length) continue;
    const lines = recs.map((r) => `${r.role === 'user' ? '我' : '助手'}：${r.text || '[图片]'}`);
    let joined = lines.join('\n');
    if (joined.length > budget) joined = '…' + joined.slice(joined.length - budget);
    blocks.push(`【${d === today ? '今天 ' : ''}${d} 的聊天记录】\n${joined}`);
  }

  const sys = [
    SYS_HEAD,
    news ? `\n${news}` : '',
    extraDates.length
      ? `本轮额外检索了这些日期的记录：${extraDates.join('、')}`
      : '本轮只检索了今天的记录。',
    blocks.length ? `\n可用参考记录：\n${blocks.join('\n\n')}` : '\n今天暂无历史记录。',
    newsDocs ? `\n${newsDocs}` : '',
  ].filter((s) => s !== '').join('\n');

  const content = images.length
    ? [{ type: 'text', text }, ...images.slice(0, 6).map((u) => ({ type: 'image_url', image_url: { url: u } }))]
    : text;

  return [
    { role: 'system', content: sys },
    { role: 'user', content },
  ];
}

module.exports = { extractDates, buildMessages, SYS_HEAD };
