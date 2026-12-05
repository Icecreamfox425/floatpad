/* FloatPad 渲染层 */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

const PANEL_H = { history: 372, settings: 470, chat: 496 };
const PANEL_LABEL = { history: '浏览历史', settings: '设置', chat: '对话' };
const PANEL_TITLE = { history: '浏览历史', settings: '设置', chat: '对话' };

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

function barHeight() {
  return Math.ceil($('#bar').getBoundingClientRect().height) + 26;
}

function syncSize(force) {
  if (pendingSync) cancelAnimationFrame(pendingSync);
  pendingSync = requestAnimationFrame(() => {
    pendingSync = 0;
    const h = S.mode === 'panel' ? (PANEL_H[S.panel] || 400) : barHeight();
    if (!force && h === lastH) { reportAttach(); return; }
    lastH = h;
    fp.setSize(h, S.meta ? S.meta.W : 240);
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
}

const fmtTime = (iso) => {
  try {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch (_) { return ''; }
};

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
  fp.onDrag(({ on }) => {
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
