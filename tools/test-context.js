'use strict';
/** 上下文规则单测：node tools/test-context.js */
const assert = require('assert');
const { extractDates, buildMessages } = require('../src/context');

const NOW = new Date('2026-12-05T10:00:00');
const TODAY = '2026-12-05';

const FIXTURE = {
  '2026-12-05': [
    { role: 'user', text: '今天的问题 A', ts: '2026-12-05T09:00:00Z' },
    { role: 'assistant', text: '今天的回答 A', ts: '2026-12-05T09:00:05Z' },
  ],
  '2026-12-04': [
    { role: 'user', text: '昨天的老问题 B', ts: '2026-12-04T09:00:00Z' },
    { role: 'assistant', text: '昨天的老回答 B', ts: '2026-12-04T09:00:05Z' },
  ],
};
const readDay = (d) => FIXTURE[d] || [];

let pass = 0;
const t = (name, fn) => {
  try { fn(); pass++; console.log('  ✓', name); }
  catch (e) { console.log('  ✗', name, '\n     ', e.message); process.exitCode = 1; }
};

console.log('extractDates');
t('无标记时只算今天', () => {
  const r = extractDates('我们昨天聊了什么', NOW);
  assert.strictEqual(r.hadMarker, false);
  assert.deepStrictEqual(r.dates, []);
  assert.strictEqual(r.clean, '我们昨天聊了什么');
});
t('#昨天 → 2026-12-04', () => {
  const r = extractDates('#昨天 我们聊了什么', NOW);
  assert.deepStrictEqual(r.dates, ['2026-12-04']);
  assert.strictEqual(r.clean, '我们聊了什么');
});
t('#2026-12-01 精确日期', () => {
  const r = extractDates('#2026-12-01 总结一下', NOW);
  assert.deepStrictEqual(r.dates, ['2026-12-01']);
  assert.strictEqual(r.clean, '总结一下');
});
t('#12-03 省略年份', () => {
  const r = extractDates('#12-03 那天说了啥', NOW);
  assert.deepStrictEqual(r.dates, ['2026-12-03']);
});
t('多个日期标记', () => {
  const r = extractDates('#昨天 和 #2026-11-30 的对比', NOW);
  assert.deepStrictEqual(r.dates.sort(), ['2026-11-30', '2026-12-04'].sort());
});
t('标记在句中也能识别', () => {
  const r = extractDates('帮我回忆 #前天 的内容', NOW);
  assert.deepStrictEqual(r.dates, ['2026-12-03']);
  assert.strictEqual(r.clean, '帮我回忆  的内容'.replace(/\s+/g, ' ').trim());
});

console.log('buildMessages');
t('默认只带当天记录', () => {
  const [sys, user] = buildMessages(readDay, TODAY, { text: '继续', extraDates: [] });
  assert.strictEqual(user.content, '继续');
  assert.ok(sys.content.includes('今天的问题 A'), '应包含今天的记录');
  assert.ok(!sys.content.includes('昨天的老问题 B'), '不应包含昨天记录');
  assert.ok(sys.content.includes('本轮只检索了今天的记录。'));
});
t('#日期 时额外带该日记录', () => {
  const [sys] = buildMessages(readDay, TODAY, { text: '昨天说了啥', extraDates: ['2026-12-04'] });
  assert.ok(sys.content.includes('昨天的老问题 B'), '应包含昨天记录');
  assert.ok(sys.content.includes('今天的问题 A'), '仍应包含今天记录');
  assert.ok(sys.content.includes('额外检索了这些日期'));
});
t('额外日期去重（重复今天不再加块）', () => {
  const [sys] = buildMessages(readDay, TODAY, { text: 'x', extraDates: [TODAY] });
  const hits = sys.content.split('2026-12-05 的聊天记录').length - 1;
  assert.strictEqual(hits, 1, '今天记录块只出现一次');
});
t('带图片时 content 变为多模态数组', () => {
  const [, user] = buildMessages(readDay, TODAY, { text: '看图', images: ['data:image/png;base64,AAAA'] });
  assert.ok(Array.isArray(user.content));
  assert.strictEqual(user.content[0].type, 'text');
  assert.strictEqual(user.content[1].type, 'image_url');
  assert.strictEqual(user.content[1].image_url.url, 'data:image/png;base64,AAAA');
});
t('记录超预算时从尾部截断', () => {
  const many = { '2026-12-05': [{ role: 'user', text: 'A'.repeat(500) }, { role: 'assistant', text: 'B'.repeat(500) }] };
  const [sys] = buildMessages((d) => many[d] || [], TODAY, { text: 'x', budget: 100 });
  assert.ok(sys.content.length < 900, '应被截断');
  assert.ok(sys.content.includes('…'), '应有省略号');
});

console.log(`\n${pass} passed`);
