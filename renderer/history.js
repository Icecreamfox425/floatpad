/* FloatPad 全部历史页 */
const $ = (s, r = document) => r.querySelector(s);

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
let ALL = [];
let query = '';

const pad = (n) => String(n).padStart(2, '0');
const hhmm = (iso) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function applyTheme(cfg) {
  if (!cfg) return;
  document.documentElement.style.setProperty('--accent', cfg.accent || '#5ad2ff');
  document.body.dataset.border = cfg.borderStyle === 'square' ? 'square' : 'smooth';
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function hi(text) {
  if (!query) return esc(text);
  const t = esc(text);
  const q = esc(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return t.replace(new RegExp(q, 'gi'), (m) => `<span class="hit">${m}</span>`);
}

function render() {
  const list = $('#list');
  const q = query.toLowerCase();
  list.innerHTML = '';
  let total = 0;
  let shownDays = 0;

  ALL.forEach((day) => {
    const recs = day.records.filter((r) => !q || (r.text || '').toLowerCase().includes(q));
    if (!recs.length) return;
    total += recs.length;
    shownDays++;

    const d = new Date(day.date + 'T00:00:00');
    const el = document.createElement('section');
    el.className = 'day' + (q || ALL.length <= 3 ? ' open' : '');
    el.dataset.date = day.date;

    const pv = recs.filter((r) => r.role === 'user' && r.text)[0];
    el.innerHTML = `
      <div class="dhead">
        <span class="mark"></span>
        <span class="d">${day.date}</span>
        <span class="w">${WEEK[d.getDay()]}</span>
        <span class="pv">${pv ? esc(pv.text.slice(0, 46)) : ''}</span>
        <span class="n">${recs.length} 条</span>
      </div>
      <div class="wrap"><div class="inner"><div class="rows"></div></div></div>`;

    const rows = el.querySelector('.rows');
    recs.forEach((r) => {
      const row = document.createElement('div');
      row.className = 'row ' + r.role;
      const imgs = (r.images || []).map((u) => `<img src="${u}" alt="">`).join('');
      row.innerHTML = `
        <div class="t">${hhmm(r.ts)}</div>
        <div class="b">
          <div class="who">${r.role === 'user' ? '我' : '助手'}</div>
          <div class="x">${hi(r.text || (r.images && r.images.length ? '[图片]' : ''))}</div>
          ${imgs ? `<div class="imgs">${imgs}</div>` : ''}
        </div>`;
      rows.appendChild(row);
    });

    el.querySelector('.dhead').onclick = () => {
      el.classList.toggle('open');
      if (el.classList.contains('open')) {
        requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
      }
    };
    el.querySelectorAll('.imgs img').forEach((img) => {
      img.onclick = (e) => { e.stopPropagation(); openLightbox(img.src); };
    });

    list.appendChild(el);
  });

  $('#empty').hidden = total > 0;
  $('#empty').textContent = q ? `没有匹配「${query}」的记录` : '还没有任何记录';
  $('#sub').textContent = total
    ? `${shownDays} 天 · ${total} 条记录${q ? ` · 搜索「${query}」` : ''}`
    : '暂无记录';
}

function openLightbox(src) {
  let lb = $('#lightbox');
  if (!lb) {
    lb = document.createElement('div');
    lb.id = 'lightbox';
    lb.innerHTML = '<img alt="">';
    lb.onclick = () => lb.classList.remove('on');
    document.body.appendChild(lb);
  }
  lb.querySelector('img').src = src;
  lb.classList.add('on');
}

async function boot() {
  try {
    const cfg = await fp.getCfg();
    applyTheme(cfg);
    fp.onCfg && fp.onCfg((c) => applyTheme(c));
  } catch (_) {}

  ALL = await fp.recAll();
  render();

  let t = 0;
  $('#q').addEventListener('input', (e) => {
    query = e.target.value.trim();
    clearTimeout(t);
    t = setTimeout(render, 140);
  });
  $('#expandAll').onclick = () => document.querySelectorAll('.day').forEach((d) => d.classList.add('open'));
  $('#collapseAll').onclick = () => document.querySelectorAll('.day').forEach((d) => d.classList.remove('open'));
  $('#export').onclick = () => fp.saveHistoryHtml();

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { const lb = $('#lightbox'); if (lb) lb.classList.remove('on'); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'f') { e.preventDefault(); $('#q').focus(); }
  });
}

boot();
