/* FloatPad 渲染层 */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

const PANEL_H = { history: 372, settings: 590, chat: 496, trend: 520, news: 520 };
const PANEL_W = { settings: 320, trend: 380, news: 380 };
const PANEL_LABEL = { history: '浏览历史', settings: '设置', chat: '对话', trend: '趋势', news: '简报' };
const PANEL_TITLE = { history: '浏览历史', settings: '设置', chat: '对话', trend: 'AI 趋势', news: 'AI 简报' };

const ICON = {
  send: '<svg viewBox="0 0 24 24"><path d="M20 5v6.2a4 4 0 0 1-4 4H5.4"/><path d="M9.6 11.2 5.4 15.4l4.2 4.2"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.4"/><path d="M12 7.8V12l3 1.9"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2.9"/><path d="M12 3.6v2.2M12 18.2v2.2M4.6 12H6.8M17.2 12h2.2M6.7 6.7l1.6 1.6M15.7 15.7l1.6 1.6M17.3 6.7l-1.6 1.6M8.3 15.7l-1.6 1.6"/></svg>',
};

const S = {
  cfg: null, meta: null, today: '',
  mode: 'bar', panel: null,
  atts: [], shotSeq: 1,
  busy: false, busySet: new Set(),
  streams: new Map(),
  typingTimer: 0,
};

/* ---------------- 主题 ---------------- */
function applyTheme(cfg) {
  const c = cfg || S.cfg;
  if (!c) return;
  document.documentElement.style.setProperty('--accent', c.accent || '#5ad2ff');
  document.body.dataset.border = c.borderStyle === 'square' ? 'square' : 'smooth';
}

/* ---------------- 尺寸 ---------------- */
let pendingSync = 0;
let lastH = 0;
let lastW = 0;

function barHeight() {
  return Math.ceil($('#bar').getBoundingClientRect().height) + 26;
}

function panelWidth(name) {
  return PANEL_W[name] || (S.meta ? S.meta.W : 240);
}

function syncSize(force) {
  if (pendingSync) cancelAnimationFrame(pendingSync);
  pendingSync = requestAnimationFrame(() => {
    pendingSync = 0;
    const h = S.mode === 'panel' ? (PANEL_H[S.panel] || 400) : barHeight();
    const w = S.mode === 'panel' ? panelWidth(S.panel) : (S.meta ? S.meta.W : 240);
    if (!force && h === lastH && w === lastW) { reportAttach(); return; }
    lastH = h;
    lastW = w;
    fp.setSize(h, w);
    setTimeout(reportAttach, 40);
  });
}

let attachTimer = 0;
function reportAttach() {
  clearTimeout(attachTimer);
  attachTimer = setTimeout(() => {
    const f = S.mode === 'panel' ? $('#chatField') : $('#field');
    if (!f) return;
    const r = f.getBoundingClientRect();
    fp.state({ attachRect: { x: r.left, y: r.top, w: r.width, h: r.height } });
  }, 40);
}

/* ---------------- 输入框 ---------------- */
function autogrow(ta) {
  if (!ta) return;
  ta.style.height = 'auto';
  const max = 114;
  const h = Math.min(max, Math.max(20, ta.scrollHeight));
  ta.style.height = h + 'px';
  ta.style.overflowY = ta.scrollHeight > max + 1 ? 'auto' : 'hidden';
}

/* ---------------- 附件 ---------------- */
function renderChips() {
  const box = $('#chips');
  if (!box) return;
  box.innerHTML = '';
  S.atts.forEach((a) => {
    const d = document.createElement('span');
    d.className = 'chip';
    d.innerHTML = `<img src="${a.url}" alt=""><b>图${a.n}</b><span class="x">✕</span>`;
    d.querySelector('.x').onclick = (e) => {
      e.stopPropagation();
      S.atts = S.atts.filter((x) => x !== a);
      renderChips();
      syncSize(true);
    };
    box.appendChild(d);
  });
  syncSize(true);
}

function addAttachment(url) {
  const n = S.shotSeq++;
  S.atts.push({ n, url });
  renderChips();
  if (S.mode === 'panel') closePanel();
  else {
    const bar = $('#bar');
    bar.classList.add('bump');
    setTimeout(() => bar.classList.remove('bump'), 320);
  }
  toast(`已插入 图${n}`);
}

/* ---------------- toast ---------------- */
let toastTimer = 0;
function toast(text, kind) {
  const t = $('#toast');
  t.textContent = text;
  t.className = 'toast on' + (kind === 'err' ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast' + (kind === 'err' ? ' err' : ''); }, 2600);
}

/* ---------------- 面板 ---------------- */
async function openPanel(name, srcBtn) {
  if (S.mode === 'panel') return;
  S.mode = 'panel';
  S.panel = name;
  // 宽面板会把窗口整体挪位，Windows 可能因此丢一次焦点，先挡掉 blur
  fp.blurGuard();
  fp.state({ panelOpen: true, panelName: name });

  document.body.classList.remove('collapsed');
  document.body.classList.add('collapsing');

  // 1. 源按钮：做成飞行克隆
  let clone = null;
  if (srcBtn) {
    const r = srcBtn.getBoundingClientRect();
    clone = document.createElement('div');
    clone.className = 'flyclone';
    clone.innerHTML = srcBtn.innerHTML + `<span>${PANEL_LABEL[name] || ''}</span>`;
    clone.style.left = r.left + 'px';
    clone.style.top = r.top + 'px';
    clone.style.width = r.width + 'px';
    clone.style.height = r.height + 'px';
    document.body.appendChild(clone);
  }

  // 2. 收起长条 + 切面板
  document.body.classList.add('mode-panel');
  document.body.classList.add('revealed');
  buildPanel(name);
  const title = $('#ptitle');
  title.textContent = PANEL_TITLE[name] || '';
  await raf();

  // 3. 扩窗
  syncSize(true);
  await raf();

  // 4. 克隆飞到右上角
  if (clone) {
    const t = title.getBoundingClientRect();
    const tw = Math.max(t.width + 10, 58);
    clone.style.transition = [
      'left .44s cubic-bezier(.22,1,.36,1)',
      'top .44s cubic-bezier(.22,1,.36,1)',
      'width .44s cubic-bezier(.22,1,.36,1)',
      'height .44s cubic-bezier(.22,1,.36,1)',
      'border-radius .44s ease',
    ].join(',');
    requestAnimationFrame(() => {
      clone.style.left = Math.round(t.left - 4) + 'px';
      clone.style.top = Math.round(t.top + (t.height - 22) / 2) + 'px';
      clone.style.width = tw + 'px';
      clone.style.height = '22px';
      clone.style.borderRadius = '999px';
      clone.style.justifyContent = 'center';
      clone.classList.add('landed');
    });
    setTimeout(() => {
      title.classList.add('on');
      clone.remove();
    }, 430);
  } else {
    setTimeout(() => title.classList.add('on'), 140);
  }

  $('#btnBack').classList.add('on');
  setTimeout(() => {
    const b = $('.pbody');
    if (b) b.classList.add('on');
  }, 250);
  setTimeout(() => { document.body.classList.remove('collapsing'); }, 520);
}

async function closePanel(fast) {
  if (S.mode !== 'panel') return;
  const body = $('.pbody');
  if (body) body.classList.remove('on');
  $('#ptitle').classList.remove('on');
  $('#btnBack').classList.remove('on');
  document.body.classList.remove('revealed');
  S.mode = 'bar';
  S.panel = null;
  fp.state({ panelOpen: false, panelName: null });
  await sleep(fast ? 60 : 190);
  document.body.classList.remove('mode-panel');
  await raf();
  autogrow($('#ta'));
  syncSize(true);
  setTimeout(() => {
    const ta = $('#ta');
    if (ta && !document.body.classList.contains('collapsed')) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }, 120);
}

/* ---------------- 面板内容 ---------------- */
function buildPanel(name) {
  const body = $('#pbody');
  body.innerHTML = '';
  body.classList.remove('on');
  body.scrollTop = 0;
  if (name === 'history') buildHistory(body);
  else if (name === 'settings') buildSettings(body);
  else if (name === 'chat') buildChat(body);
  else if (name === 'trend') buildTrend(body);
  else if (name === 'news') buildNews(body);
}

const fmtTime = (iso) => {
  try {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch (_) { return ''; }
};

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const fmtAgo = (ts) => {
  if (!ts) return '尚未采集';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
};

/* ---------------- 趋势面板 ---------------- */
let trendFilter = 'all';

async function buildTrend(body) {
  const scroll = body.scrollTop;
  body.innerHTML = '';
  const data = (await fp.trendGet()) || {};
  const st = (await fp.trendStatus()) || {};
  const items = data.items || [];
  const keywords = (data.report && data.report.keywords) || [];

  const head = document.createElement('div');
  head.className = 'wp-head';
  head.innerHTML = `<span class="dot ${st.online ? 'on' : ''}"></span>`
    + `<span>${st.online ? '在线' : '离线'}</span>`
    + `<em>${esc(fmtAgo(data.at))}</em><span class="grow"></span>`;
  const btn = document.createElement('button');
  btn.className = 'wp-mini';
  btn.textContent = st.busy ? '采集中' : '刷新';
  btn.disabled = !!st.busy;
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = '采集中';
    const r = await fp.trendRefresh();
    if (!r.ok && r.error) toast(r.error, 'err');
    buildTrend($('#pbody'));
  };
  head.appendChild(btn);
  body.appendChild(head);

  if (!items.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = st.online ? '正在采集，稍等片刻…' : '当前离线，联网后会自动采集。';
    body.appendChild(e);
    const sk = document.createElement('div');
    sk.className = 'skel';
    sk.innerHTML = '<i></i><i></i><i></i>';
    body.appendChild(sk);
    return;
  }

  if (keywords.length) {
    // 柱长按“出现次数”归一，和右边的数字对得上（score 另有 AI 术语加权，会让人误以为标错）
    const top = keywords.slice(0, 6);
    const max = Math.max(...top.map((k) => k.count), 1);
    const box = document.createElement('div');
    box.className = 'tkw';
    top.forEach((k) => {
      const row = document.createElement('div');
      row.className = 'tkw-row';
      row.innerHTML = `<span class="tkw-name">${esc(k.keyword)}</span>`
        + `<span class="tkw-bar"><i style="width:${Math.max(8, Math.round((k.count / max) * 100))}%"></i></span>`
        + `<span class="tkw-n">${k.count}</span>`;
      box.appendChild(row);
    });
    body.appendChild(box);
  }

  const labels = [...new Set(items.map((i) => i.sourceLabel))];
  if (trendFilter !== 'all' && !labels.includes(trendFilter)) trendFilter = 'all';
  const chips = document.createElement('div');
  chips.className = 'chips-row';
  const chip = (label, val) => {
    const b = document.createElement('button');
    b.className = 'chip-src' + (trendFilter === val ? ' on' : '');
    b.textContent = label;
    b.onclick = () => { trendFilter = val; buildTrend($('#pbody')); };
    return b;
  };
  chips.appendChild(chip('全部', 'all'));
  labels.forEach((l) => chips.appendChild(chip(l, l)));
  body.appendChild(chips);

  const shown = items.filter((i) => trendFilter === 'all' || i.sourceLabel === trendFilter).slice(0, 50);
  const list = document.createElement('div');
  list.className = 'tlist';
  shown.forEach((it) => {
    const row = document.createElement('div');
    row.className = 'trow';
    const more = it.moreSources && it.moreSources.length > 1 ? `<span>+${it.moreSources.length - 1}</span>` : '';
    row.innerHTML = `<span class="mark"></span><div class="tbody">`
      + `<div class="tmeta"><b>${esc(it.sourceLabel)}</b>${more}<span>${esc(fmtAgo(it.ts))}</span></div>`
      + `<div class="ttitle">${esc(it.title)}</div></div>`;
    row.onclick = () => fp.openItem(it.url);
    list.appendChild(row);
  });
  body.appendChild(list);

  if (!shown.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = '这个来源暂时没有条目。';
    body.appendChild(e);
  }
  body.scrollTop = scroll;
}

/* ---------------- 简报面板 ---------------- */
const newsState = { busy: false, phase: '', error: '' };

async function buildNews(body) {
  const scroll = body.scrollTop;
  body.innerHTML = '';
  const res = (await fp.newsList()) || { dir: '', items: [] };
  const items = res.items || [];

  const head = document.createElement('div');
  head.className = 'wp-head';
  head.innerHTML = `<span class="dot ${items.length ? 'on' : ''}"></span>`
    + `<span>${items.length} 篇</span>`
    + `<em>${esc(items.length ? fmtAgo(items[0].mtime) : '还没生成过')}</em>`
    + '<span class="grow"></span>';
  body.appendChild(head);

  const note = document.createElement('div');
  note.className = 'note dir-note';
  note.innerHTML = `<span class="dir-path">${esc(res.dir || '尚未选择简报目录')}</span>`
    + `<span class="dir-edit" id="newsDirEdit" role="button" title="更改简报目录">${res.dir ? '更改' : '选择目录'}</span>`;
  note.querySelector('#newsDirEdit').onclick = async (e) => {
    e.stopPropagation();
    const r = await fp.newsPickDir();
    if (r && r.ok) {
      newsState.error = '';
      toast('简报目录已更新');
      buildNews($('#pbody'));
    }
  };
  body.appendChild(note);

  const act = document.createElement('div');
  act.className = 'news-act';
  const b1 = document.createElement('button');
  b1.className = (newsState.busy ? 'busy' : 'primary');
  b1.textContent = newsState.busy ? '取消生成' : '生成今天的简报';
  b1.onclick = async () => {
    if (newsState.busy) { await fp.newsCancel(); return; }
    newsState.busy = true;
    newsState.error = '';
    buildNews($('#pbody'));
    const r = await fp.newsBuild({});
    newsState.busy = false;
    if (!r.ok) {
      if (r.canceled) { buildNews($('#pbody')); return; }
      newsState.error = r.error || '生成失败';
      toast(newsState.error, 'err');
    }
    buildNews($('#pbody'));
  };
  act.appendChild(b1);
  const b2 = document.createElement('button');
  b2.textContent = '打开文件夹';
  b2.onclick = async () => {
    const ok = await fp.newsOpenDir();
    if (ok && S.mode === 'panel' && S.panel === 'news') buildNews($('#pbody'));
  };
  act.appendChild(b2);
  body.appendChild(act);

  if (newsState.busy) {
    const n = document.createElement('div');
    n.className = 'note';
    n.textContent = newsState.phase === 'humanize' ? '正在按 Humanizer-zh 规则去 AI 味…' : 'AI 正在整理采集到的素材…';
    body.appendChild(n);
    const sk = document.createElement('div');
    sk.className = 'skel';
    sk.innerHTML = '<i></i><i></i><i></i>';
    body.appendChild(sk);
  }
  if (newsState.error) {
    const n = document.createElement('div');
    n.className = 'note err';
    n.textContent = newsState.error;
    body.appendChild(n);
  }

  const list = document.createElement('div');
  list.className = 'tlist';
  items.forEach((it) => {
    const row = document.createElement('div');
    row.className = 'nrow';
    row.innerHTML = `<span class="mark"></span><div class="tbody">`
      + `<div class="ntitle">${esc(it.title || it.name)}</div>`
      + `<div class="nsub">${esc(it.name.replace('_', ' '))} · ${(it.size / 1024).toFixed(1)} KB</div></div>`;
    row.onclick = () => fp.readerOpen({ kind: 'news', file: it.file });
    list.appendChild(row);
  });
  body.appendChild(list);

  if (!items.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = '还没有简报。点上面「生成今天的简报」试试，或在设置里打开自动生成。';
    body.appendChild(e);
  }
  body.scrollTop = scroll;
}

async function buildHistory(body) {
  const recs = await fp.todayRecs();
  const head = document.createElement('div');
  head.className = 'sect-head';
  head.innerHTML = `<span class="gmark"></span>今天 <em>${S.today}</em> · ${recs.length} 条`;
  body.appendChild(head);

  if (!recs.length) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = '今天还没有对话。在长条里输入内容开始。';
    body.appendChild(e);
  } else {
    const list = document.createElement('div');
    list.className = 'hlist';
    recs.forEach((r) => list.appendChild(histRow(r)));
    body.appendChild(list);
    requestAnimationFrame(() => { body.scrollTop = body.scrollHeight; });
  }

  const more = document.createElement('button');
  more.className = 'more';
  more.innerHTML = '<span>浏览更多历史</span>';
  more.onclick = async () => {
    fp.blurGuard();
    const w = $('.hrow');
    more.style.pointerEvents = 'none';
    await fp.openHistory();
    setTimeout(() => { more.style.pointerEvents = ''; }, 800);
  };
  body.appendChild(more);
}

function histRow(r) {
  const d = document.createElement('div');
  d.className = 'hrow ' + r.role;
  const txt = r.text || (r.images && r.images.length ? `[图片 ×${r.images.length}]` : '');
  d.innerHTML = `<span class="mark"></span><div class="hbody"><div class="hmeta">${fmtTime(r.ts)} · ${r.role === 'user' ? '我' : '助手'}</div><div class="htext"></div></div>`;
  d.querySelector('.htext').textContent = txt;
  d.onclick = () => {
    const ring = document.createElement('span');
    ring.className = 'ring';
    d.appendChild(ring);
    setTimeout(() => ring.remove(), 620);
    d.classList.toggle('open');
  };
  return d;
}

function buildChat(body) {
  const list = document.createElement('div');
  list.className = 'chatlist';
  list.id = 'chatlist';
  body.appendChild(list);

  const bar = document.createElement('div');
  bar.className = 'chatbar';
  bar.innerHTML = `<div class="field" id="chatField">
      <textarea id="cta" rows="1" placeholder="继续对话…"></textarea>
      <button class="send" id="csend" title="发送">${ICON.send}</button>
    </div>`;
  body.appendChild(bar);

  const cta = $('#cta');
  cta.addEventListener('input', () => { autogrow(cta); });
  cta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendFromChat(); }
  });
  cta.addEventListener('focus', () => { markTyping(true); $('#chatField').classList.add('focus'); });
  cta.addEventListener('blur', () => { markTyping(false); $('#chatField').classList.remove('focus'); });
  $('#csend').onclick = () => (S.busy ? fp.cancelChat() : sendFromChat());
  requestAnimationFrame(() => cta.focus());
}

/* ---------------- 设置 ---------------- */
const SWATCHES = ['#5ad2ff', '#7c9cff', '#a78bfa', '#f472b6', '#fbbf24', '#4ade80', '#fb7185', '#e5e7eb'];

function buildSettings(body) {
  const api = S.cfg.api || {};

  /* 主题色 */
  const s1 = sec('主题色');
  const row = document.createElement('div');
  row.className = 'colorrow';
  row.innerHTML = `<input type="color" id="cp" value="${S.cfg.accent}"><input type="text" id="hex" maxlength="7" value="${S.cfg.accent}" spellcheck="false">`;
  const swWrap = document.createElement('div');
  swWrap.className = 'swatches';
  swWrap.id = 'sws';
  s1.appendChild(row);
  s1.appendChild(swWrap);
  const sws = swWrap;
  SWATCHES.forEach((c) => {
    const b = document.createElement('span');
    b.className = 'sw';
    b.style.background = c;
    b.style.color = c;
    b.title = c;
    b.onclick = () => setAccent(c);
    sws.appendChild(b);
  });
  body.appendChild(s1);

  /* 边框 */
  const s2 = sec('边框样式');
  const seg = document.createElement('div');
  seg.className = 'seg';
  seg.innerHTML = `<button data-b="square" class="${S.cfg.borderStyle === 'square' ? 'on' : ''}">标准矩形</button>
                   <button data-b="smooth" class="${S.cfg.borderStyle === 'smooth' ? 'on' : ''}">平滑矩形</button>`;
  seg.querySelectorAll('button').forEach((b) => {
    b.onclick = async () => {
      seg.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      await fp.setCfg({ borderStyle: b.dataset.b });
      S.cfg = await fp.getCfg();
      applyTheme();
    };
  });
  s2.appendChild(seg);
  body.appendChild(s2);

  /* API */
  const s3 = sec('API 接口（本地 / 云端）');
  const url = document.createElement('input');
  url.type = 'text'; url.id = 'apiUrl'; url.placeholder = '地址，如 https://api.deepseek.com/v1';
  url.value = api.baseUrl || '';
  const key = document.createElement('input');
  key.type = 'password'; key.id = 'apiKey'; key.placeholder = 'API Key（本地模型可留空）';
  key.value = api.key || '';
  const model = document.createElement('input');
  model.type = 'text'; model.id = 'apiModel'; model.placeholder = '模型名，如 deepseek-chat';
  model.value = api.model || '';
  const btns = document.createElement('div');
  btns.className = 'rowbtns';
  btns.innerHTML = `<button id="apiSave" class="primary">保存配置</button><button id="apiTest">测试链接</button>`;
  const status = document.createElement('div');
  status.className = 'status';
  status.id = 'apiStatus';
  [url, key, model, btns, status].forEach((n) => s3.appendChild(n));
  body.appendChild(s3);

  /* 趋势采集 */
  const trCfg = Object.assign({ enabled: true, intervalMin: 30, sources: {} }, S.cfg.trend || {});
  const s5 = sec('趋势采集');
  const trSw = document.createElement('label');
  trSw.className = 'switchrow';
  trSw.innerHTML = `<span>启用定时采集</span><input type="checkbox" id="trEnabled"><i></i>`;
  s5.appendChild(trSw);

  const chipWrap = document.createElement('div');
  chipWrap.className = 'chips-row';
  const SRCS = [
    ['github', 'GitHub'], ['hackernews', 'HN'], ['arxiv', 'arXiv'],
    ['juejin', '掘金'], ['csdn', 'CSDN'], ['infoq', 'InfoQ'], ['reddit', 'Reddit'],
  ];
  const srcState = Object.assign({}, trCfg.sources || {});
  SRCS.forEach(([key, label]) => {
    const b = document.createElement('button');
    b.className = 'chip-src' + (srcState[key] ? ' on' : '');
    b.textContent = label;
    b.onclick = async () => {
      srcState[key] = !srcState[key];
      b.classList.toggle('on', !!srcState[key]);
      await fp.setCfg({ trend: { sources: Object.assign({}, srcState) } });
      S.cfg = await fp.getCfg();
    };
    chipWrap.appendChild(b);
  });
  s5.appendChild(chipWrap);

  const ivRow = document.createElement('div');
  ivRow.className = 'colorrow';
  ivRow.innerHTML = `<span style="font-size:10px;color:var(--dim);flex:none">间隔（分钟）</span>`
    + `<input type="text" id="trInterval" value="${Number(trCfg.intervalMin) || 30}">`;
  s5.appendChild(ivRow);

  const trBtns = document.createElement('div');
  trBtns.className = 'rowbtns';
  trBtns.innerHTML = `<button id="trNow">立即采集</button>`;
  s5.appendChild(trBtns);
  body.appendChild(s5);

  /* 新闻简报 */
  const newsCfg = Object.assign(
    { auto: true, outDir: '', maxItems: 20, minGapHours: 6, humanize: true, recall: true },
    S.cfg.news || {}
  );
  const saveNews = async (patch) => {
    Object.assign(newsCfg, patch);
    await fp.setCfg({ news: Object.assign({}, newsCfg) });
    S.cfg = await fp.getCfg();
  };

  const s6 = sec('新闻简报');
  const newsSw = document.createElement('label');
  newsSw.className = 'switchrow';
  newsSw.innerHTML = `<span>联网后自动生成</span><input type="checkbox" id="newsAuto"><i></i>`;
  s6.appendChild(newsSw);

  const humanSw = document.createElement('label');
  humanSw.className = 'switchrow';
  humanSw.innerHTML = `<span>去 AI 味润色</span><input type="checkbox" id="newsHuman"><i></i>`;
  s6.appendChild(humanSw);

  const recallSw = document.createElement('label');
  recallSw.className = 'switchrow';
  recallSw.innerHTML = `<span>对话时带上简报</span><input type="checkbox" id="newsRecall"><i></i>`;
  s6.appendChild(recallSw);

  const dirRow = document.createElement('div');
  dirRow.className = 'colorrow';
  dirRow.innerHTML = `<span style="font-size:10px;color:var(--dim);flex:none">目录</span>`
    + `<input type="text" id="newsDir" value="${esc(newsCfg.outDir || '')}" placeholder="尚未选择">`
    + `<button type="button" class="mini" id="newsDirPick">选择</button>`;
  s6.appendChild(dirRow);

  const numRow = document.createElement('div');
  numRow.className = 'colorrow';
  numRow.innerHTML = `<span style="font-size:10px;color:var(--dim);flex:none">间隔(h)</span>`
    + `<input type="text" id="newsGap" value="${Number(newsCfg.minGapHours) || 6}" style="width:52px;flex:none">`
    + `<span style="font-size:10px;color:var(--dim);flex:none">素材</span>`
    + `<input type="text" id="newsMax" value="${Number(newsCfg.maxItems) || 20}" style="width:52px;flex:none">`;
  s6.appendChild(numRow);

  const newsBtns = document.createElement('div');
  newsBtns.className = 'rowbtns';
  newsBtns.innerHTML = `<button id="newsNow" class="primary">立即生成</button><button id="newsOpenBtn">打开目录</button>`;
  s6.appendChild(newsBtns);

  const newsStatus = document.createElement('div');
  newsStatus.className = 'status';
  newsStatus.id = 'newsStatus';
  s6.appendChild(newsStatus);
  body.appendChild(s6);

  /* 其他 */
  const s4 = sec('其他');
  const sw = document.createElement('label');
  sw.className = 'switchrow';
  sw.innerHTML = `<span>开机自启</span><input type="checkbox" id="autoStart"><i></i>`;
  s4.appendChild(sw);
  const btns2 = document.createElement('div');
  btns2.className = 'rowbtns';
  btns2.innerHTML = `<button id="openHist">全部历史页</button><button id="quitApp">退出程序</button>`;
  s4.appendChild(btns2);
  body.appendChild(s4);

  /* 交互 */
  const cp = row.querySelector('#cp');
  const hex = row.querySelector('#hex');
  cp.oninput = () => setAccent(cp.value, false);
  hex.onchange = () => { if (/^#?[0-9a-f]{6}$/i.test(hex.value.trim())) setAccent(normalizeHex(hex.value)); };

  const collect = () => ({ baseUrl: url.value.trim(), key: key.value.trim(), model: model.value.trim() });

  $('#apiTest').onclick = async () => {
    const b = $('#apiTest');
    const c = collect();
    if (!c.baseUrl) { status.className = 'status err'; status.textContent = '请先填写 API 地址'; return; }
    b.disabled = true;
    status.className = 'status';
    status.textContent = '测试中…';
    try {
      const r = await fp.testApi(c);
      status.className = 'status ' + (r.ok ? 'ok' : 'err');
      status.textContent = r.ok
        ? `✓ ${r.message}（${r.ms}ms）`
        : `✗ ${r.message}${r.detail ? '\n' + r.detail[0] : ''}`;
    } catch (e) {
      status.className = 'status err';
      status.textContent = '✗ ' + e.message;
    } finally {
      b.disabled = false;
    }
  };

  $('#apiSave').onclick = async () => {
    const c = collect();
    await fp.setCfg({ api: Object.assign({}, S.cfg.api, c) });
    S.cfg = await fp.getCfg();
    status.className = 'status ok';
    status.textContent = '✓ 已保存并生效';
    toast('API 配置已保存');
  };

  /* 趋势 / 简报设置 */
  const trEnabled = $('#trEnabled');
  if (trEnabled) {
    trEnabled.checked = trCfg.enabled !== false;
    trEnabled.onchange = async (e) => {
      await fp.setCfg({ trend: { enabled: e.target.checked } });
      S.cfg = await fp.getCfg();
    };
  }

  const trInterval = $('#trInterval');
  if (trInterval) {
    trInterval.onchange = async () => {
      const v = Math.max(5, Math.min(720, parseInt(trInterval.value, 10) || 30));
      trInterval.value = v;
      await fp.setCfg({ trend: { intervalMin: v } });
      S.cfg = await fp.getCfg();
      toast('采集间隔已保存');
    };
  }

  const trNow = $('#trNow');
  if (trNow) {
    trNow.onclick = async () => {
      trNow.disabled = true;
      trNow.textContent = '采集中…';
      const r = await fp.trendRefresh();
      trNow.disabled = false;
      trNow.textContent = '立即采集';
      toast(r.ok ? `采集完成，${r.count} 条` : (r.error || '采集失败'), r.ok ? '' : 'err');
    };
  }

  const newsAuto = $('#newsAuto');
  if (newsAuto) {
    newsAuto.checked = newsCfg.auto !== false;
    newsAuto.onchange = (e) => saveNews({ auto: e.target.checked });
  }

  const newsHuman = $('#newsHuman');
  if (newsHuman) {
    newsHuman.checked = newsCfg.humanize !== false;
    newsHuman.onchange = (e) => saveNews({ humanize: e.target.checked });
  }

  const newsRecall = $('#newsRecall');
  if (newsRecall) {
    newsRecall.checked = newsCfg.recall !== false;
    newsRecall.onchange = (e) => saveNews({ recall: e.target.checked });
  }

  const newsDir = $('#newsDir');
  if (newsDir) {
    newsDir.onchange = async (e) => {
      const v = e.target.value.trim();
      await saveNews({ outDir: v });
      toast(v ? '简报目录已保存' : '已清空，下次生成时会重新选择目录');
    };
  }

  const newsDirPick = $('#newsDirPick');
  if (newsDirPick) {
    newsDirPick.onclick = async () => {
      const r = await fp.newsPickDir();
      if (r && r.ok) {
        newsCfg.outDir = r.dir;
        S.cfg = await fp.getCfg();
        if (newsDir) newsDir.value = r.dir;
        toast('简报目录已更新');
      }
    };
  }

  const newsGap = $('#newsGap');
  if (newsGap) {
    newsGap.onchange = async (e) => {
      const v = Math.max(0, Math.min(72, parseFloat(e.target.value) || 6));
      e.target.value = v;
      await saveNews({ minGapHours: v });
    };
  }

  const newsMax = $('#newsMax');
  if (newsMax) {
    newsMax.onchange = async (e) => {
      const v = Math.max(5, Math.min(60, parseInt(e.target.value, 10) || 20));
      e.target.value = v;
      await saveNews({ maxItems: v });
    };
  }

  const newsNow = $('#newsNow');
  if (newsNow) {
    newsNow.onclick = async () => {
      const st = $('#newsStatus');
      newsNow.disabled = true;
      newsNow.textContent = '生成中…';
      if (st) { st.className = 'status'; st.textContent = '正在采集并调用模型…'; }
      const r = await fp.newsBuild({ refresh: true });
      newsNow.disabled = false;
      newsNow.textContent = '立即生成';
      if (st) {
        st.className = 'status ' + (r.ok ? 'ok' : (r.canceled ? '' : 'err'));
        st.textContent = r.ok
          ? `✓ 已保存 ${r.name}.md（${r.chars} 字）`
          : (r.canceled ? '已取消选择目录' : '✗ ' + (r.error || '生成失败'));
      }
    };
  }

  const newsOpenBtn = $('#newsOpenBtn');
  if (newsOpenBtn) newsOpenBtn.onclick = () => fp.newsOpenDir();

  fp.autoStartState().then((on) => { const cb = $('#autoStart'); if (cb) cb.checked = !!on; });
  $('#autoStart').onchange = async (e) => {
    const on = e.target.checked;
    const ok = await fp.setAutoStart(on);
    toast(on ? (ok ? '已开启开机自启' : '开启失败，请检查权限') : '已关闭开机自启', ok ? '' : 'err');
    S.cfg = await fp.getCfg();
  };

  $('#openHist').onclick = async () => { fp.blurGuard(); await fp.openHistory(); };
  $('#quitApp').onclick = () => fp.quit();
}

function sec(title) {
  const d = document.createElement('div');
  d.className = 'sec';
  const l = document.createElement('div');
  l.className = 'lb';
  l.textContent = title;
  d.appendChild(l);
  return d;
}

const normalizeHex = (v) => {
  let s = String(v).trim();
  if (!s.startsWith('#')) s = '#' + s;
  if (s.length === 4) s = '#' + s.slice(1).split('').map((c) => c + c).join('');
  return s.toLowerCase();
};

let accentTimer = 0;
function setAccent(color, syncInputs = true) {
  const hexv = normalizeHex(color);
  S.cfg.accent = hexv;
  applyTheme();
  if (syncInputs) {
    const cp = $('#cp'); const hx = $('#hex');
    if (cp) cp.value = hexv;
    if (hx) hx.value = hexv;
  }
  clearTimeout(accentTimer);
  accentTimer = setTimeout(async () => {
    await fp.setCfg({ accent: hexv });
    S.cfg = await fp.getCfg();
  }, 160);
}

/* ---------------- 对话 ---------------- */
function msgEl(role, text, opts = {}) {
  const d = document.createElement('div');
  d.className = 'msg ' + role;
  const mt = document.createElement('div');
  mt.className = 'mt';
  mt.textContent = `${role === 'user' ? '我' : '助手'} · ${fmtTime(new Date().toISOString())}`;
  const mx = document.createElement('div');
  mx.className = 'mx' + (opts.err ? ' err' : '');
  mx.textContent = text;
  d.appendChild(mt);
  d.appendChild(mx);
  const list = $('#chatlist');
  if (list) { list.appendChild(d); list.scrollTop = list.scrollHeight; }
  return { root: d, body: mx };
}

function markTyping(on) {
  clearTimeout(S.typingTimer);
  if (on) fp.state({ typing: true });
  else S.typingTimer = setTimeout(() => fp.state({ typing: false }), 1200);
}

async function sendFromChat() {
  const cta = $('#cta');
  if (!cta) return;
  const text = cta.value.trim();
  if (!text) return;
  cta.value = '';
  autogrow(cta);
  await doSend(text, []);
}

async function sendFromBar() {
  if (S.busy) return;
  const ta = $('#ta');
  const text = ta.value.trim();
  const imgs = S.atts.map((a) => a.url);
  if (!text && !imgs.length) return;
  ta.value = '';
  autogrow(ta);
  S.atts = [];
  S.shotSeq = 1;
  renderChips();
  syncSize(true);
  await openPanel('chat', null);
  await doSend(text, imgs);
}

async function doSend(text, images) {
  if (S.busy) return;
  S.busy = true;
  setSendBusy(true);
  fp.state({ busy: true });

  const u = msgEl('user', text || `[图片 ×${images.length}]`);
  if (images.length) {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;gap:3px;flex-wrap:wrap;margin-top:3px;justify-content:flex-end';
    images.slice(0, 4).forEach((src, i) => {
      const img = document.createElement('img');
      img.src = src;
      img.style.cssText = 'width:44px;height:44px;object-fit:cover;border-radius:6px;border:1px solid var(--edge)';
      wrap.appendChild(img);
    });
    u.root.appendChild(wrap);
  }

  const a = msgEl('assistant', '');
  a.body.innerHTML = '<span class="cursor"></span>';
  const id = String(Date.now()) + Math.random().toString(36).slice(2, 6);
  S.streams.set(id, a);

  try {
    const r = await fp.sendChat({ text, images, streamId: id });
    if (r && r.error) {
      a.body.textContent = r.error;
      a.body.classList.add('err');
    } else if (r && r.text) {
      a.body.textContent = r.text;
    } else {
      a.body.textContent = '（空响应）';
    }
    if (r && r.usedDates && r.usedDates.length) {
      const tip = document.createElement('div');
      tip.className = 'mt';
      tip.style.color = 'var(--accent)';
      tip.textContent = '已检索：' + r.usedDates.join('、');
      a.root.appendChild(tip);
    }
  } catch (e) {
    a.body.textContent = '请求失败：' + (e.message || e);
    a.body.classList.add('err');
  } finally {
    S.streams.delete(id);
    S.busy = false;
    setSendBusy(false);
    fp.state({ busy: false });
    const list = $('#chatlist');
    if (list) list.scrollTop = list.scrollHeight;
  }
}

function setSendBusy(on) {
  $$('.send').forEach((b) => {
    b.classList.toggle('busy', on);
    b.innerHTML = on
      ? '<svg viewBox="0 0 24 24"><rect x="7.5" y="7.5" width="9" height="9" rx="2"/></svg>'
      : ICON.send;
    b.style.pointerEvents = '';
  });
}

/* ---------------- 事件绑定 ---------------- */
function bind() {
  const ta = $('#ta');
  const field = $('#field');

  ta.addEventListener('input', () => { autogrow(ta); syncSize(); });
  ta.addEventListener('focus', () => { field.classList.add('focus'); markTyping(true); reportAttach(); });
  ta.addEventListener('blur', () => { field.classList.remove('focus'); markTyping(false); });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendFromBar(); }
  });

  $('#send').onclick = () => (S.busy ? fp.cancelChat() : sendFromBar());
  $('#btnHist').onclick = () => openPanel('history', $('#btnHist'));
  $('#btnSet').onclick = () => openPanel('settings', $('#btnSet'));
  $('#btnTrend').onclick = () => openPanel('trend', $('#btnTrend'));
  $('#btnNews').onclick = () => openPanel('news', $('#btnNews'));
  $('#btnBack').onclick = () => closePanel();
  $('#btnShot').onclick = async () => {
    if (S.mode === 'panel') await closePanel(true);
    fp.shotStart();
  };

  /* 拖动把手：把长条拖到屏幕左/右侧任意高度，松手自动吸附 */
  const grip = $('#grip');
  const endDrag = () => {
    if (!document.body.classList.contains('dragging')) return;
    document.body.classList.remove('dragging');
    fp.dragEnd();
  };
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (document.body.classList.contains('dragging')) return;
    e.preventDefault();
    try { grip.setPointerCapture(e.pointerId); } catch (_) {}
    document.body.classList.add('dragging');
    if (S.mode === 'panel') closePanel(true);
    fp.dragStart();
  });
  grip.addEventListener('pointerup', (e) => {
    try { grip.releasePointerCapture(e.pointerId); } catch (_) {}
    endDrag();
  });
  grip.addEventListener('pointercancel', endDrag);
  window.addEventListener('mouseup', endDrag);        // 指针捕获丢失时兜底
  window.addEventListener('pointermove', (e) => {
    // 指针事件丢失、或鼠标已在窗口外松开时，据此收尾
    if (document.body.classList.contains('dragging') && e.buttons === 0) endDrag();
  }, true);
  window.addEventListener('blur', endDrag);

  // 鼠标进入窗口任意区域即唤起
  document.addEventListener('mouseenter', () => fp.hover());
  window.addEventListener('mousemove', (e) => {
    if (document.body.classList.contains('collapsed') && e.clientX < 40) fp.hover();
  });

  // Esc 逐级退出
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (S.mode === 'panel') { e.preventDefault(); closePanel(); }
    else if (!document.body.classList.contains('collapsed')) fp.collapseNow();
  });

  new ResizeObserver(() => reportAttach()).observe(document.documentElement);
  window.addEventListener('resize', () => { reportAttach(); syncSize(); });

  /* 主进程事件 */
  fp.onExpanded(() => document.body.classList.remove('collapsed'));
  fp.onDock(({ edge }) => { if (edge) document.body.dataset.dock = edge; });
  fp.onDrag(({ on, edge }) => {
    // 拖到另一侧松手后主进程会把新停靠边带回来，必须落到 data-dock 上，
    // 否则镜像样式（尤其收起时露出的把柄）还按旧边算，拖到左边就看不见小条。
    if (edge) document.body.dataset.dock = edge;
    document.body.classList.toggle('dragging', !!on);
    if (!on) document.body.classList.remove('dragging');
  });
  fp.onCollapse(() => {
    document.body.classList.add('collapsed');
    if (S.mode === 'panel') closePanel(true);
    const t = $('#ta'); if (t) t.blur();
    markTyping(false);
  });
  fp.onForceClose(() => { if (S.mode === 'panel') closePanel(true); });

  fp.onCfg((cfg) => {
    if (!cfg) return;
    const changedApi = JSON.stringify(cfg.api) !== JSON.stringify(S.cfg.api);
    S.cfg = cfg;
    applyTheme();
    if (S.mode === 'panel' && S.panel === 'settings') {
      // 只同步色值输入框，避免打断正在输入的 API 字段
      const cp = $('#cp'); const hx = $('#hex');
      if (cp) cp.value = cfg.accent;
      if (hx) hx.value = cfg.accent;
    }
  });

  fp.onDelta(({ id, text }) => {
    const a = S.streams.get(id);
    if (!a) return;
    a.body.textContent = text;
    const list = $('#chatlist');
    if (list) list.scrollTop = list.scrollHeight;
  });
  fp.onError(({ message }) => toast(message, 'err'));
  fp.onToast(({ text, kind }) => toast(text, kind));
  fp.onShotAdded((payload) => { if (payload && payload.url) addAttachment(payload.url); });

  /* 趋势 / 简报事件 */
  fp.onTrendData(() => {
    if (S.mode === 'panel' && S.panel === 'trend') buildTrend($('#pbody'));
  });
  fp.onTrendStatus((s) => {
    if (!s) return;
    if (S.mode === 'panel' && S.panel === 'trend') buildTrend($('#pbody'));
  });
  fp.onNewsStatus((s) => {
    if (!s) return;
    const phaseChanged = (s.phase || '') !== newsState.phase;
    newsState.busy = !!s.busy;
    newsState.phase = s.phase || '';
    if (s.error) newsState.error = s.error;
    if (S.mode === 'panel' && S.panel === 'news' && (phaseChanged || !s.busy)) buildNews($('#pbody'));
  });
  fp.onNewsDone(() => {
    newsState.error = '';
    if (S.mode === 'panel' && S.panel === 'news') buildNews($('#pbody'));
  });
}

/* ---------------- 启动 ---------------- */
(async function boot() {
  const info = await fp.boot();
  S.cfg = info.cfg;
  S.meta = info.metrics;
  S.today = info.today;
  document.body.dataset.dock = (info.dock && info.dock.edge) || 'right';
  applyTheme();
  bind();
  autogrow($('#ta'));
  renderChips();
  syncSize(true);
  reportAttach();

  // 让 main 知道当前尺寸
  setTimeout(() => syncSize(true), 300);
})();

window.addEventListener('error', (e) => {
  if (e.message) toast('渲染异常：' + e.message, 'err');
});
