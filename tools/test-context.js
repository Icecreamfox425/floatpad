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

/* ---------- 简报：引用编号 → 链接 ---------- */
const { attachLinks } = require('../src/news/brief');
const PICKS = [
  { sourceLabel: 'Hacker News', url: 'https://news.ycombinator.com/item?id=1', title: 'GitLab prompt injection', summary: '' },
  { sourceLabel: 'GitHub', url: 'https://github.com/NousResearch/hermes-agent', title: 'hermes-agent', summary: 'agent that grows with usage' },
  { sourceLabel: 'arXiv', url: 'https://arxiv.org/abs/2612.16666', title: 'Let the Weak Judge', summary: 'weak judge e-commerce relevance' },
];

console.log('attachLinks');
t('列表条目的编号变成缩进链接行', () => {
  const out = attachLinks('- **hermes-agent**：开源 agent（来源：GitHub〔2〕）\n- 下一条', PICKS);
  const lines = out.split('\n');
  assert.strictEqual(lines[0], '- **hermes-agent**：开源 agent（来源：GitHub）', '编号应从正文剥掉');
  assert.strictEqual(lines[1], '  [原文 ↗](https://github.com/NousResearch/hermes-agent)', '链接应在条目下一行且缩进两格');
  assert.strictEqual(lines[2], '- 下一条', '没有编号的条目保持原样');
});
t('段落下的链接单独成行', () => {
  const out = attachLinks('正文一段（来源：Hacker News〔1〕）\n\n## 下一节', PICKS);
  assert.strictEqual(out, '正文一段（来源：Hacker News）\n\n[原文 ↗](https://news.ycombinator.com/item?id=1)\n\n## 下一节');
});
t('缺编号时按正文兜底匹配', () => {
  const out = attachLinks('- **Let the Weak Judge**：弱判别信号（来源：arXiv）', PICKS);
  assert.ok(out.includes('[原文 ↗](https://arxiv.org/abs/2612.16666)'), '应匹配到最像的一条素材');
});
t('编号越界不外泄标记也不乱配', () => {
  const out = attachLinks('- 一条既无来源也无编号的总结', PICKS);
  assert.strictEqual(out, '- 一条既无来源也无编号的总结');
  const bad = attachLinks('- 超范围（来源：GitHub〔99〕）', PICKS);
  assert.ok(!bad.includes('〔'), '不该留下标记');
  assert.ok(!bad.includes('[原文'), '越界编号不应配到别的素材');
});

/* ---------- 简报召回：概要 / 索引 / 按需全文 ---------- */
const fs = require('fs');
const os = require('os');
const path = require('path');
const recall = require('../src/news/recall');

const NEWS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-news-'));
const brief1 = [
  '---', 'date: 2026-12-21T01:00:00.000Z', 'items: 20', 'sources: GitHub、Hacker News', 'model: deepseek-flash', 'humanized: true', '---',
  '# 2026-12-21 AI 简报', '',
  '## 今天最值得知道的一件事',
  'Anthropic 发布新一代模型。这是 12-21 的独有头条。', '',
  '[原文 ↗](https://example.com/a)', '',
  '## 其余动态',
  '- **Rattle 项目**：一个会被提及的独有词。', '  [原文 ↗](https://example.com/b)',
  '- **普通条目**：没有特别关键词。', '',
].join('\n');
const brief2 = [
  '---', 'date: 2026-12-23T00:36:00.000Z', 'items: 20', 'sources: GitHub', 'model: deepseek-flash', '---',
  '# 2026-12-23 AI 简报', '',
  '## Mistral 发布 Discovery', '官方标题是把前沿 AI 交到科学家手里。旧版格式没有小标题。', '',
  '## 其余动态',
  '- **Google GNM**：参数化人体模型。',
].join('\n');
const brief3 = [
  '---', 'date: 2026-12-23T06:36:00.000Z', 'items: 20', 'sources: GitHub、arXiv', 'model: deepseek-flash', '---',
  '# 2026-12-23 AI 简报', '',
  '## 今天最值得知道的一件事',
  'NVIDIA 开源 NOCA 计算机操作 agent。它的亮点是隔离环境执行。', '',
  '## 其余动态',
  '- **Mistral Discovery**：科研工作流。',
  '- **OpenRouter**：可验证零留存。',
].join('\n');
fs.writeFileSync(path.join(NEWS_DIR, '2026-12-21_0900.md'), brief1, 'utf8');
fs.writeFileSync(path.join(NEWS_DIR, '2026-12-23_0836.md'), brief2, 'utf8');
fs.writeFileSync(path.join(NEWS_DIR, '2026-12-23_1436.md'), brief3, 'utf8');
const TODAY3 = '2026-12-23';

console.log('recall');
t('解析新旧两种格式的概要与条目名', () => {
  const es = recall.load(NEWS_DIR);
  assert.strictEqual(es.length, 3);
  assert.strictEqual(es[0].label, '2026-12-23 14:36', '按时间倒序');
  assert.ok(es[0].lead.includes('NVIDIA 开源 NOCA'));
  assert.deepStrictEqual(es[0].bullets.map((b) => b.head), ['Mistral Discovery', 'OpenRouter']);
  assert.ok(es[1].lead.includes('Mistral 发布 Discovery'), '旧版格式首段应作为头条');
  assert.strictEqual(es[1].bullets[0].head, 'Google GNM');
  assert.ok(!es[0].lead.includes('[原文'), '概要里不应带链接标记');
});
t('默认只注入概要 + 索引，不附全文', () => {
  const r = recall.compose(NEWS_DIR, { text: '今天有什么值得看的', today: TODAY3 });
  assert.ok(r.index.includes('2026-12-23 14:36 简报'));
  assert.ok(r.index.includes('头条：NVIDIA 开源 NOCA'));
  assert.ok(r.index.includes('条目：Mistral Discovery；OpenRouter'));
  assert.ok(r.index.includes('2026-12-23 08:36 简报'), 'recentCount=3 时三篇都是概要');
  const narrow = recall.compose(NEWS_DIR, { text: 'x', today: TODAY3, recentCount: 1 });
  assert.ok(narrow.index.includes('- 12-21 09:00：Anthropic 发布新一代模型'), '较早篇目压成一行索引');
  assert.ok(narrow.index.includes('- 12-23 08:36：Mistral 发布 Discovery'), '旧版格式索引带主题名');
  assert.strictEqual(r.docs, '', '无关问题不应附全文');
  assert.deepStrictEqual(r.stats.docs, []);
  assert.strictEqual(r.stats.recent, 3);
});
t('问及日期时附对应简报全文（同一天多篇都带上）', () => {
  const r = recall.compose(NEWS_DIR, { text: '12-23 的简报说了啥', today: TODAY3 });
  assert.strictEqual(r.stats.docs.length, 2);
  assert.ok(r.docs.includes('## Mistral 发布 Discovery'));
  assert.ok(r.docs.includes('NVIDIA 开源 NOCA'));
  assert.ok(!r.docs.includes('Rattle 项目'), '没问到的日期不应附上');
});
t('#日期 精确命中单篇', () => {
  const r = recall.compose(NEWS_DIR, { text: '#2026-12-21 那天说了什么', today: TODAY3 });
  assert.deepStrictEqual(r.stats.docs, ['2026-12-21 09:00']);
  assert.ok(r.docs.includes('Rattle 项目'));
});
t('相对词只在问及简报时触发', () => {
  const a = recall.compose(NEWS_DIR, { text: '今天的简报说了什么', today: TODAY3 });
  assert.ok(a.stats.docs.length >= 1, '今天的简报应附上');
  const b = recall.compose(NEWS_DIR, { text: '昨天我们聊了什么', today: TODAY3 });
  assert.strictEqual(b.docs, '', '普通聊天里的“昨天”不该触发简报召回');
});
t('按关键词命中相关简报并附全文', () => {
  const r = recall.compose(NEWS_DIR, { text: 'NOCA 那个开源项目具体是什么', today: TODAY3 });
  assert.deepStrictEqual(r.stats.docs, ['2026-12-23 14:36']);
  assert.ok(r.docs.includes('隔离环境执行'));
});
t('预算不足时截断索引并注明未列出篇数', () => {
  const r = recall.compose(NEWS_DIR, { text: 'x', today: TODAY3, budget: 100, recentCount: 0 });
  assert.ok(r.index.includes('未列出'), '应提示有未列出的篇目');
  assert.ok(r.stats.indexTokens < 400, '应被预算截断');
});
t('buildMessages 注入简报索引与按需全文', () => {
  const r = recall.compose(NEWS_DIR, { text: '#2026-12-21 说了什么', today: TODAY3 });
  const [sys] = buildMessages(readDay, TODAY, { text: 'x', news: r.index, newsDocs: r.docs });
  assert.ok(sys.content.includes('【AI 简报档案】'));
  assert.ok(sys.content.includes('Rattle 项目'));
  assert.ok(sys.content.includes('全文 · 2026-12-21 09:00'));
  assert.ok(sys.content.indexOf('【AI 简报档案】') < sys.content.indexOf('的聊天记录'), '简报块放在聊天记录之前，前缀稳定利缓存');
});
fs.rmSync(NEWS_DIR, { recursive: true, force: true });

console.log(`\n${pass} passed`);
