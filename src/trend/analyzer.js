'use strict';
/**
 * 关键词抽取
 * 原实现按空格切词，中文标题会整句变成一个"词"，等于没有分词。
 * 这里改成：英文 token + 中文 2~3 字 n-gram，各自按文档去重后再跨文档计分。
 */

const EN_STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'had', 'was', 'were',
  'are', 'but', 'not', 'you', 'your', 'can', 'will', 'would', 'could', 'should', 'may',
  'might', 'must', 'shall', 'about', 'into', 'over', 'under', 'than', 'then', 'them',
  'they', 'their', 'there', 'here', 'when', 'where', 'what', 'which', 'who', 'why', 'how',
  'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'only',
  'own', 'same', 'too', 'very', 'just', 'now', 'via', 'using', 'used', 'use', 'new',
  'based', 'like', 'make', 'made', 'get', 'gets', 'out', 'off', 'its', 'it', 'is', 'be',
  'been', 'being', 'do', 'does', 'did', 'as', 'at', 'by', 'in', 'of', 'on', 'or', 'to',
  'we', 'our', 'us', 'me', 'my', 'he', 'she', 'his', 'her', 'one', 'two', 'also', 'how',
  'every', 'each', 'other', 'another', 'many', 'much', 'some', 'any', 'all', 'more',
  'most', 'less', 'least', 'first', 'second', 'next', 'last', 'still', 'even', 'back',
  'said', 'says', 'say', 'going', 'goes', 'went', 'here', 'now', 'today', 'week', 'year',
]);

/** 中文虚词/代词字符：n-gram 里出现就丢弃，避免"的了在"这类碎片 */
const ZH_STOP = new Set('的了在和是有与及等就都也很把被让给对从向于为以其之而且并或者这那哪什么么怎我你他她它们吗呢吧啊呀哦很更最都还又再只'.split(''));

/** 高频但不承载主题的二字/三字词，直接拉黑 */
const ZH_BLOCK = new Set([
  '一个', '一些', '一种', '一次', '一直', '一样', '大家', '我们', '你们', '他们', '它们',
  '自己', '别人', '这个', '那个', '这些', '那些', '这样', '那样', '这种', '那种',
  '什么', '怎么', '怎样', '为何', '如何', '因此', '所以', '但是', '不过', '而且', '并且',
  '如果', '虽然', '因为', '由于', '然后', '之后', '之前', '现在', '今天', '昨天', '明天',
  '时候', '已经', '还是', '就是', '没有', '不是', '可以', '可能', '应该', '需要', '必须',
  '使用', '进行', '实现', '支持', '提供', '包括', '通过', '以及', '同时', '非常', '比较',
  '目前', '其中', '主要', '相关', '方面', '问题', '方法', '方式', '内容', '情况', '工作',
  '开始', '结束', '完成', '出现', '发现', '认为', '表示', '介绍', '分享', '推荐',
  '第一', '第二', '第三', '最后', '更多', '最新', '全新', '全面', '重要', '简单',
]);

/** AI 领域术语：命中即加权，即使只出现一次也保留 */
const AI_TERMS = [
  '人工智能', '大模型', '大语言模型', '机器学习', '深度学习', '神经网络', '强化学习',
  '多模态', '生成式', '智能体', '推理', '微调', '开源', '算力', '芯片', '算法', '数据集',
  '计算机视觉', '自然语言处理', '扩散模型', '上下文', '提示词', '向量', '检索增强',
  'transformer', 'llm', 'llms', 'gpt', 'gpt-4', 'gpt-5', 'claude', 'gemini', 'llama',
  'qwen', 'deepseek', 'diffusion', 'rag', 'agent', 'agents', 'embedding', 'inference',
  'fine-tuning', 'multimodal', 'openai', 'anthropic', 'nvidia', 'cuda', 'moe',
];

const AI_SET = new Set(AI_TERMS);

function isCjk(ch) {
  return ch >= '\u4e00' && ch <= '\u9fa5';
}

/** 从一段文本里取候选词（同一文档内已去重） */
function candidates(text) {
  const s = String(text || '');
  const out = new Set();

  // 英文 token
  const en = s.toLowerCase().match(/[a-z][a-z0-9.+#-]{2,}/g) || [];
  en.forEach((w) => {
    const t = w.replace(/[.+#-]+$/, '');
    if (t.length >= 3 && !EN_STOP.has(t)) out.add(t);
  });

  // 中文 2~3 字 n-gram
  const runs = s.match(/[\u4e00-\u9fa5]+/g) || [];
  for (const run of runs) {
    if (run.length < 2) continue;
    for (let n = 2; n <= 3; n++) {
      for (let i = 0; i + n <= run.length; i++) {
        const g = run.slice(i, i + n);
        if ([...g].some((ch) => ZH_STOP.has(ch))) continue;
        if (ZH_BLOCK.has(g)) continue;
        out.add(g);
      }
    }
  }
  return [...out];
}

/**
 * @param {Array} items 采集条目
 * @param {number} limit
 * @returns {Array<{keyword:string,count:number,sources:string[],score:number}>}
 */
function extractKeywords(items, limit = 12) {
  const stats = new Map();

  for (const it of items || []) {
    const text = [it.title, it.summary, it.extra && it.extra.lang].filter(Boolean).join(' ');
    const uniq = candidates(text);
    for (const term of uniq) {
      let row = stats.get(term);
      if (!row) {
        row = { keyword: term, count: 0, sources: new Set(), docs: 0 };
        stats.set(term, row);
      }
      row.count += 1;
      row.docs += 1;
      row.sources.add(it.sourceLabel || it.source || 'unknown');
    }
  }

  const rows = [];
  for (const row of stats.values()) {
    const ai = AI_SET.has(row.keyword);
    // 只出现一次且不是术语的，基本是噪声
    if (row.count < 2 && !ai) continue;
    // 2 字碎片容易撞车，要求至少 2 个文档或命中术语
    let score = row.count * 10;
    if (ai) score *= 1.6;
    if (row.sources.size > 1) score *= 1 + row.sources.size * 0.2;
    rows.push({
      keyword: row.keyword,
      count: row.count,
      sources: [...row.sources],
      score: Math.round(score),
    });
  }

  rows.sort((a, b) => b.score - a.score || b.count - a.count || a.keyword.localeCompare(b.keyword));

  // 子串折叠：commit 里同时有"程序员/程序/序员"时只留最长的那个
  const terms = rows.map((r) => r.keyword);
  const folded = rows.filter((r) => {
    if (r.keyword.length >= 3) return true;
    return !terms.some((t) => t.length > r.keyword.length && t.includes(r.keyword));
  });

  return folded.slice(0, limit);
}

/** 汇总：总量、来源分布、关键词、一句话摘要 */
function buildReport(items, limit = 12) {
  const list = items || [];
  const bySource = {};
  list.forEach((it) => {
    const k = it.sourceLabel || it.source || 'unknown';
    bySource[k] = (bySource[k] || 0) + 1;
  });
  const keywords = extractKeywords(list, limit);
  const top = keywords.slice(0, 3).map((k) => k.keyword);
  return {
    total: list.length,
    bySource,
    keywords,
    topTrend: keywords[0] || null,
    summary: top.length ? `当前热词：${top.join('、')}` : '暂无足够数据',
    generatedAt: Date.now(),
  };
}

module.exports = { extractKeywords, buildReport, AI_TERMS };
