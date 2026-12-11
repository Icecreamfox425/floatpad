'use strict';
/**
 * 趋势采集：七个源，统一字段 + 跨源去重
 * 每个条目：{ id, source, sourceLabel, title, summary, url, extra, ts }
 */
const crypto = require('crypto');
const axios = require('axios');
const cheerio = require('cheerio');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const SOURCES = {
  github: { label: 'GitHub', home: 'https://github.com/trending' },
  hackernews: { label: 'Hacker News', home: 'https://news.ycombinator.com/' },
  arxiv: { label: 'arXiv', home: 'https://arxiv.org/' },
  juejin: { label: '掘金', home: 'https://juejin.cn/' },
  csdn: { label: 'CSDN', home: 'https://blog.csdn.net/nav/ai' },
  infoq: { label: 'InfoQ', home: 'https://www.infoq.cn/topic/AI' },
  reddit: { label: 'Reddit', home: 'https://www.reddit.com/r/MachineLearning/' },
};

const DEFAULT_ENABLED = ['github', 'hackernews', 'arxiv', 'juejin'];

function hash(s) {
  return crypto.createHash('md5').update(s).digest('hex').slice(0, 12);
}

/** 标题归一化：去标点、空白、大小写，用于判重 */
function normTitle(t) {
  return String(t || '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[·,，。.、:：;；!！?？'"“”‘’()（）\[\]【】<>《》\-—_/\\|]/g, '');
}

function stripUrl(u) {
  try {
    const x = new URL(u);
    return (x.host + x.pathname).replace(/\/+$/, '');
  } catch (_) {
    return String(u || '');
  }
}

function makeItem(source, title, url, extra = {}, summary = '') {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  if (!t || !url) return null;
  return {
    id: hash(source + '|' + t),
    source,
    sourceLabel: SOURCES[source] ? SOURCES[source].label : source,
    title: t,
    summary: String(summary || '').replace(/\s+/g, ' ').trim().slice(0, 240),
    url,
    extra,
    ts: Date.now(),
  };
}

class Collector {
  constructor(opts = {}) {
    this.timeout = opts.timeout || 12000;
    this.ua = opts.ua || UA;
  }

  async get(url, cfg = {}) {
    const opts = {
      timeout: this.timeout,
      headers: { 'User-Agent': this.ua, ...(cfg.headers || {}) },
      ...cfg,
    };
    try {
      return await axios.get(url, opts);
    } catch (e) {
      // 5xx / 网络抖动重试一次，GitHub Trending 偶发 502
      const status = e.response && e.response.status;
      if (!e.response || status >= 500) {
        await new Promise((r) => setTimeout(r, 900));
        return axios.get(url, opts);
      }
      throw e;
    }
  }

  /** GitHub Trending 网页版：结构解析拿“今日热门” */
  async fetchGithubTrending() {
    const r = await this.get('https://github.com/trending');
    const $ = cheerio.load(r.data);
    const out = [];
    $('article.Box-row').slice(0, 10).each((i, el) => {
      const name = $(el).find('h2 a').text().replace(/\s+/g, '');
      const href = $(el).find('h2 a').attr('href') || '';
      const desc = $(el).find('p').text().trim();
      const lang = $(el).find('[itemprop="programmingLanguage"]').text().trim();
      const stars = $(el).find('a[href$="/stargazers"]').text().trim();
      const it = makeItem('github', name, 'https://github.com' + href, { lang, stars }, desc);
      if (it) out.push(it);
    });
    return out;
  }

  /** 兜底：网页被限流/代理拦下时，用官方搜索 API 取近 7 天高星新库 */
  async fetchGithubApi() {
    const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
    const r = await this.get(
      `https://api.github.com/search/repositories?q=created:>${since}+stars:>50&sort=stars&order=desc&per_page=10`,
      { headers: { Accept: 'application/vnd.github+json' } },
    );
    const rows = (r.data && r.data.items) || [];
    return rows
      .map((it) => makeItem(
        'github',
        it.full_name,
        it.html_url,
        { lang: it.language || '', stars: it.stargazers_count ? String(it.stargazers_count) : '' },
        it.description || '',
      ))
      .filter(Boolean);
  }

  async fetchGithub() {
    let out = [];
    try {
      out = await this.fetchGithubTrending();
    } catch (_) {
      out = [];
    }
    if (!out.length) out = await this.fetchGithubApi();
    return out;
  }

  async fetchHackerNews() {
    const r = await this.get('https://hacker-news.firebaseio.com/v0/topstories.json');
    const ids = (r.data || []).slice(0, 12);
    const rows = await Promise.allSettled(
      ids.map((id) => this.get(`https://hacker-news.firebaseio.com/v0/item/${id}.json`))
    );
    const out = [];
    rows.forEach((row) => {
      if (row.status !== 'fulfilled') return;
      const d = row.value.data || {};
      if (!d.title || d.dead || d.deleted) return;
      const it = makeItem(
        'hackernews',
        d.title,
        d.url || `https://news.ycombinator.com/item?id=${d.id}`,
        { score: d.score, comments: d.descendants }
      );
      if (it) out.push(it);
    });
    return out;
  }

  async fetchArxiv() {
    const q = encodeURIComponent('cat:cs.AI OR cat:cs.LG OR cat:cs.CL');
    const r = await this.get(
      `https://export.arxiv.org/api/query?search_query=${q}&start=0&max_results=10&sortBy=submittedDate&sortOrder=descending`
    );
    const $ = cheerio.load(r.data, { xmlMode: true });
    const out = [];
    $('entry').each((i, el) => {
      const title = $(el).find('title').text().replace(/\s+/g, ' ').trim();
      const url = $(el).find('id').text().trim();
      const summary = $(el).find('summary').text().replace(/\s+/g, ' ').trim();
      const authors = $(el).find('author name').map((j, a) => $(a).text()).get().slice(0, 4).join(', ');
      const it = makeItem('arxiv', title, url, { authors }, summary);
      if (it) out.push(it);
    });
    return out;
  }

  async fetchJuejin() {
    const r = await axios.post(
      'https://api.juejin.cn/recommend_api/v1/article/recommend_all_feed',
      { id_type: 2, sort_type: 200, cursor: '0', limit: 20 },
      { timeout: this.timeout, headers: { 'User-Agent': this.ua, 'Content-Type': 'application/json' } }
    );
    const out = [];
    const list = (r.data && r.data.data) || [];
    list.forEach((row) => {
      const info = row && row.item_info && row.item_info.article_info;
      if (!info || !info.article_id) return;
      const it = makeItem(
        'juejin',
        info.title,
        `https://juejin.cn/post/${info.article_id}`,
        { likes: info.digg_count, views: info.view_count },
        info.brief_content
      );
      if (it) out.push(it);
    });
    return out;
  }

  async fetchCsdn() {
    const r = await this.get('https://blog.csdn.net/nav/ai');
    const $ = cheerio.load(r.data);
    const out = [];
    $('.blog-list-box, .article-item, .community-item').slice(0, 10).each((i, el) => {
      const title = $(el).find('h3, .title, .blog-title').first().text().trim();
      let href = $(el).find('a').first().attr('href') || '';
      if (href.startsWith('//')) href = 'https:' + href;
      if (!href.startsWith('http')) return;
      const it = makeItem('csdn', title, href);
      if (it) out.push(it);
    });
    return out;
  }

  async fetchInfoq() {
    const r = await this.get('https://www.infoq.cn/topic/AI');
    const $ = cheerio.load(r.data);
    const out = [];
    $('.article-list-item, .topic-article, .list-item').slice(0, 10).each((i, el) => {
      const title = $(el).find('h3, .title, .com-article-title').first().text().trim();
      let href = $(el).find('a').first().attr('href') || '';
      if (href.startsWith('/')) href = 'https://www.infoq.cn' + href;
      if (!href.startsWith('http')) return;
      const it = makeItem('infoq', title, href);
      if (it) out.push(it);
    });
    return out;
  }

  async fetchReddit() {
    const r = await this.get('https://www.reddit.com/r/MachineLearning/hot.json?limit=15', {
      headers: { 'User-Agent': 'windows:floatpad:2.0 (by /u/Icecreamfox425)' },
    });
    const children = (r.data && r.data.data && r.data.data.children) || [];
    const out = [];
    children
      .filter((p) => p.data && p.data.score > 30)
      .slice(0, 10)
      .forEach((p) => {
        const it = makeItem(
          'reddit',
          p.data.title,
          'https://www.reddit.com' + p.data.permalink,
          { score: p.data.score, comments: p.data.num_comments }
        );
        if (it) out.push(it);
      });
    return out;
  }

  /** 跨源去重：同 URL 或同标题只留先到的，并把来源合并成数组 */
  dedupe(items) {
    const seenUrl = new Map();
    const seenTitle = new Map();
    const out = [];
    for (const it of items) {
      const u = stripUrl(it.url);
      const t = normTitle(it.title);
      const hit = seenUrl.get(u) || (t.length > 8 ? seenTitle.get(t) : null);
      if (hit) {
        if (!hit.moreSources.includes(it.sourceLabel)) hit.moreSources.push(it.sourceLabel);
        continue;
      }
      it.moreSources = [it.sourceLabel];
      seenUrl.set(u, it);
      if (t.length > 8) seenTitle.set(t, it);
      out.push(it);
    }
    return out;
  }

  /** 采集指定来源；未传则用默认集合 */
  async fetchAll(enabled) {
    const list = Array.isArray(enabled) && enabled.length ? enabled : DEFAULT_ENABLED;
    const map = {
      github: () => this.fetchGithub(),
      hackernews: () => this.fetchHackerNews(),
      arxiv: () => this.fetchArxiv(),
      juejin: () => this.fetchJuejin(),
      csdn: () => this.fetchCsdn(),
      infoq: () => this.fetchInfoq(),
      reddit: () => this.fetchReddit(),
    };
    const names = list.filter((n) => map[n]);
    const results = await Promise.allSettled(names.map((n) => map[n]()));
    const all = [];
    const failed = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') all.push(...r.value);
      else failed.push({ source: names[i], error: String((r.reason && r.reason.message) || r.reason) });
    });
    return { items: this.dedupe(all), failed, sources: names };
  }
}

module.exports = { Collector, SOURCES, DEFAULT_ENABLED, normTitle };
