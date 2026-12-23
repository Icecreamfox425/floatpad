'use strict';
/**
 * FloatPad 主进程
 * 贴边悬浮窗 / 悬浮唤起 / 面板尺寸 / 截图浮层 / 历史页 / API 流式对话
 */
const { app, BrowserWindow, ipcMain, screen, desktopCapturer, Tray, Menu, nativeImage, globalShortcut, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./src/store');
const api = require('./src/api');
const ctx = require('./src/context');
const { Collector } = require('./src/trend/collector');
const analyzer = require('./src/trend/analyzer');
const NetworkMonitor = require('./src/trend/monitor');
const brief = require('./src/news/brief');
const recall = require('./src/news/recall');

const STRIP_H = 26;   // 主体矩形下方外挂截图按钮的透明带
const PEEK = 10;      // 收起后露出的宽度

let win = null;
let overlay = null;
let historyWin = null;
let tray = null;
let expanded = true;
let quitting = false;
let animating = null;
let lastInside = 0;
let suppressBlur = 0;
let busyShot = false;
let chatAbort = null;
let lastShotUrl = '';
let holdUntil = 0;

/** 渲染层上报的运行时状态 */
const ui = { panelOpen: false, typing: false, panelName: null, attachRect: null, busy: false };
let attachRect = { x: 0, y: 0, w: 0, h: 0 };

/* 趋势 / 简报 */
let collector = null;
let netMonitor = null;
let trendTimer = null;
let trendBusy = false;
let trendCache = { items: [], report: null, at: 0, failed: [] };
let newsBusy = false;
let newsAbort = null;
let pickingDir = false;
let readerWin = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function metrics() {
  const d = screen.getPrimaryDisplay();
  const wa = d.workArea;
  const cfg = store.readConfig();
  const W = Math.round(d.bounds.width / (cfg.size && cfg.size.w ? cfg.size.w : 8));
  const H = Math.round(d.bounds.height / (cfg.size && cfg.size.h ? cfg.size.h : 16));
  return { d, wa, W, H };
}

/** 停靠状态：edge = left | right，ratio = 顶边在可用高度中的比例（0 顶 1 底） */
function dockState() {
  const c = store.readConfig();
  const d = (c && c.dock) || {};
  return {
    edge: d.edge === 'left' ? 'left' : 'right',
    ratio: Math.min(1, Math.max(0, typeof d.ratio === 'number' ? d.ratio : 0.4)),
  };
}
let docking = { edge: 'right', ratio: 0.4 };

/** 由比例与高度算顶边 y */
function yByRatio(h, ratio) {
  const { wa } = metrics();
  const minY = wa.y + 4;
  const maxY = Math.max(minY, wa.y + wa.height - h - 4);
  return Math.round(minY + (maxY - minY) * ratio);
}

/** 由当前顶边反算比例，拖拽落位后据此记住位置 */
function ratioByY(y, h) {
  const { wa } = metrics();
  const minY = wa.y + 4;
  const maxY = Math.max(minY, wa.y + wa.height - h - 4);
  if (maxY <= minY) return 0;
  return Math.min(1, Math.max(0, (y - minY) / (maxY - minY)));
}

function clampY(y, h) {
  const { wa } = metrics();
  const maxY = wa.y + wa.height - h - 4;
  return Math.max(wa.y + 4, Math.min(y, Math.max(wa.y + 4, maxY)));
}

/** 贴边横向坐标：展开时贴边内侧，收起时只露 PEEK */
function edgeX(edge, w, collapsed) {
  const { wa } = metrics();
  if (edge === 'left') return collapsed ? wa.x - w + PEEK : wa.x;
  return collapsed ? wa.x + wa.width - PEEK : wa.x + wa.width - w;
}

function baseHeight() {
  return metrics().H + STRIP_H;
}

function baseBounds() {
  const { W } = metrics();
  const h = baseHeight();
  return { width: W, height: h, x: edgeX(docking.edge, W, false), y: yByRatio(h, docking.ratio) };
}

/** 用定时器做补间，Windows 上比一次性 setBounds 顺滑 */
let animResolve = null;
function animateTo(target, ms = 220) {
  return new Promise((resolve) => {
    if (animating) {
      clearInterval(animating);
      animating = null;
      if (animResolve) { const r = animResolve; animResolve = null; r(); }
    }
    if (!win || win.isDestroyed()) return resolve();
    animResolve = resolve;
    const from = win.getBounds();
    const t0 = Date.now();
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    animating = setInterval(() => {
      if (!win || win.isDestroyed()) {
        clearInterval(animating); animating = null;
        if (animResolve) { const r = animResolve; animResolve = null; r(); }
        return;
      }
      const p = Math.min(1, (Date.now() - t0) / ms);
      const e = ease(p);
      win.setBounds({
        x: Math.round(from.x + (target.x - from.x) * e),
        y: Math.round(from.y + (target.y - from.y) * e),
        width: Math.round(from.width + (target.width - from.width) * e),
        height: Math.round(from.height + (target.height - from.height) * e),
      });
      if (p >= 1) {
        clearInterval(animating); animating = null;
        if (animResolve) { const r = animResolve; animResolve = null; r(); }
      }
    }, 12);
  });
}

/* ---------------- 主窗口 ---------------- */

function expandedBounds(h) {
  const { W } = metrics();
  const cur = win.getBounds();
  const height = h || cur.height;
  return { x: edgeX(docking.edge, W, false), y: clampY(cur.y, height), width: W, height };
}

function collapsedBounds() {
  const { W } = metrics();
  const cur = win.getBounds();
  return { x: edgeX(docking.edge, W, true), y: clampY(cur.y, cur.height), width: W, height: cur.height };
}

async function expand() {
  if (!win || win.isDestroyed()) return;
  lastInside = Date.now();
  if (expanded) return;
  expanded = true;
  const b = expandedBounds();
  win.webContents.send('ui:expanded');
  await animateTo(b, 200);
}

async function collapse(reason) {
  if (!win || win.isDestroyed()) return;
  if (!expanded) return;
  console.log('[collapse]', reason || '', new Date().toISOString());
  expanded = false;
  ui.panelOpen = false;
  ui.panelName = null;
  // 先让渲染层把面板/长条淡出，再滑出屏幕
  win.webContents.send('ui:collapse');
  await sleep(90);
  const b = baseBounds();
  win.setBounds({ ...win.getBounds(), height: b.height });
  await animateTo({ ...collapsedBounds(), height: b.height }, 240);
}

function createWindow() {
  const b = baseBounds();
  win = new BrowserWindow({
    ...b,
    x: edgeX(docking.edge, b.width, true), // 直接落在贴边收起位
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    acceptFirstMouse: true,
    show: false,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, 'renderer', 'widget.html'));

  win.once('ready-to-show', () => {
    win.showInactive();
    const { W } = metrics();
    win.setBounds({ x: edgeX(docking.edge, W, true), y: b.y, width: W, height: b.height });
    expanded = false;
    win.webContents.send('ui:dock', { edge: docking.edge });
    setTimeout(() => {
      // 首次启动做一次“滑出再收回”的自我介绍
      expand().then(() => setTimeout(() => {
        const p = screen.getCursorScreenPoint();
        const bb = win.getBounds();
        const hovered = p.x >= bb.x && p.x < bb.x + bb.width && p.y >= bb.y && p.y < bb.y + bb.height;
        if (!ui.panelOpen && !ui.typing && !hovered) collapse('intro');
      }, 2600));
    }, 900);
  });

  win.on('blur', () => {
    console.log('[blur] panel=', ui.panelOpen, 'typing=', ui.typing, 'guard=', suppressBlur - Date.now());
    if (pickingDir) return;
    if (Date.now() < suppressBlur) return;
    if (ui.busy) return; // 请求进行中不自动收起
    ui.typing = false;
    // 失焦只收起面板，窗口本身交给指针看门狗决定
    if (ui.panelOpen) {
      win.webContents.send('ui:force-close-panel');
      ui.panelOpen = false;
      ui.panelName = null;
    }
  });

  const logConsole = (e, level, message, line, src) => {
    const msg = (e && e.message !== undefined) ? e.message : message;
    console.log('[renderer]', msg);
  };
  win.webContents.on('console-message', logConsole);

  win.on('closed', () => { win = null; });
  if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' });
}

/* ---------------- 悬停看门狗 ---------------- */

/** 收敛：确保窗口横向位置与 expanded 标志一致，防止动画互相打断后卡死 */
function settle() {
  if (!win || win.isDestroyed() || animating) return;
  if (dragging) return;
  const b = win.getBounds();
  // 宽度跟着当前状态走：面板打开时是宽面板，不能按长条宽校正
  const wantX = edgeX(docking.edge, b.width, !expanded);
  if (Math.abs(b.x - wantX) > 1) {
    animateTo({ x: wantX, y: b.y, width: b.width, height: b.height }, 170);
  }
}

let lastOutsideSince = Date.now();
setInterval(() => {
  if (!win || win.isDestroyed()) return;
  if (!dragging) settle();
  if (busyShot) return;
  if (pickingDir) return;            // 选择目录对话框打开期间不自动收起
  if (dragging) return;              // 拖拽期间不自动收起
  if (Date.now() < holdUntil) return; // 截图落袋后短暂保持展开，让用户看到附件
  if (animating) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const inside = p.x >= b.x - 2 && p.x < b.x + b.width + 2 && p.y >= b.y - 2 && p.y < b.y + b.height + 2;

  if (!expanded) {
    // 收起状态下，光标进入右边缘那一条就唤起
    if (inside) expand();
    return;
  }

  if (inside) {
    lastInside = Date.now();
    lastOutsideSince = 0;
    return;
  }
  if (!lastOutsideSince) lastOutsideSince = Date.now();
  if (ui.typing || ui.busy) return;
  if (newsBusy) return; // 生成简报期间保持展开
  if (ui.panelOpen) return; // 面板由 blur / 返回键关闭
  if (Date.now() - lastOutsideSince > 800) collapse('watchdog');
}, 200);

/* ---------------- 拖拽移动 ---------------- */

let dragging = false;
let dragTimer = null;
let dragGrab = { dx: 0, dy: 0 };
let lastDragP = { x: 0, y: 0 };
let lastDragMoveAt = 0;
let dragCooldownUntil = 0;

function startDrag() {
  if (!win || win.isDestroyed()) return;
  if (dragging) return;                       // 重复事件直接忽略
  if (Date.now() < dragCooldownUntil) return; // 刚吸附完，抑制抖动重入
  if (animating) {
    clearInterval(animating); animating = null;
    if (animResolve) { const r = animResolve; animResolve = null; r(); }
  }
  const b = win.getBounds();
  const p = screen.getCursorScreenPoint();
  dragGrab = { dx: p.x - b.x, dy: p.y - b.y };
  lastDragP = { x: p.x, y: p.y };
  lastDragMoveAt = Date.now();
  dragging = true;

  if (ui.panelOpen) {
    win.webContents.send('ui:force-close-panel');
    ui.panelOpen = false;
    ui.panelName = null;
  }
  expanded = true;
  win.setBounds({ x: b.x, y: b.y, width: b.width, height: baseHeight() });
  win.webContents.send('ui:drag', { on: true, edge: docking.edge });

  clearInterval(dragTimer);
  dragTimer = setInterval(trackDrag, 8);
}

function trackDrag() {
  if (!win || win.isDestroyed()) return;
  const { wa, W } = metrics();
  const p = screen.getCursorScreenPoint();
  if (p.x === lastDragP.x && p.y === lastDragP.y) {
    // 指针事件丢失时的兜底：光标长时间不动就当松手
    if (Date.now() - lastDragMoveAt > 1600) { stopDrag(); return; }
  } else {
    lastDragP = { x: p.x, y: p.y };
    lastDragMoveAt = Date.now();
  }
  const h = baseHeight();
  let x = Math.round(p.x - dragGrab.dx);
  let y = Math.round(p.y - dragGrab.dy);
  // 允许暂时探出屏幕，但不让整块被拖丢
  x = Math.max(wa.x - Math.round(W * 0.5), Math.min(x, wa.x + wa.width - Math.round(W * 0.5)));
  y = Math.max(wa.y + 4, Math.min(y, wa.y + wa.height - h - 4));
  win.setBounds({ x, y, width: W, height: h });
}

async function stopDrag() {
  if (!dragging) return;
  dragging = false;
  clearInterval(dragTimer);
  dragTimer = null;
  if (!win || win.isDestroyed()) return;

  const { wa, W } = metrics();
  const b = win.getBounds();
  const h = baseHeight();
  const centerX = b.x + b.width / 2;
  const edge = centerX < wa.x + wa.width / 2 ? 'left' : 'right';
  const y = clampY(b.y, h);
  const ratio = ratioByY(y, h);

  dragCooldownUntil = Date.now() + 500;
  docking = { edge, ratio };
  store.saveConfig({ dock: { edge, ratio } });
  win.webContents.send('ui:drag', { on: false, edge });
  holdUntil = Date.now() + 900;
  console.log('[drag] snap', edge, 'ratio', ratio.toFixed(3));
  await animateTo({ x: edgeX(edge, W, false), y, width: W, height: h }, 260);
}

/* ---------------- 截图浮层 ---------------- */

function getOverlay() {
  if (overlay && !overlay.isDestroyed()) return overlay;
  const d = screen.getPrimaryDisplay();
  overlay = new BrowserWindow({
    x: d.bounds.x,
    y: d.bounds.y,
    width: d.bounds.width,
    height: d.bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    enableLargerThanScreen: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.loadFile(path.join(__dirname, 'renderer', 'overlay.html'));
  overlay.on('closed', () => { overlay = null; });
  overlay.webContents.on('did-finish-load', () => {
    overlay.webContents.send('cfg:changed', store.readConfig());
  });
  return overlay;
}

async function startShot() {
  if (!win) return;
  if (!expanded) await expand();
  busyShot = true;
  await sleep(120);
  const ov = getOverlay();
  const b = win.getBounds();
  const target = attachRect && attachRect.w
    ? { x: b.x + attachRect.x + attachRect.w / 2, y: b.y + attachRect.y + attachRect.h / 2 }
    : { x: b.x + 60, y: b.y + 34 };
  suppressBlur = Date.now() + 2500;
  ov.show();
  ov.focus();
  ov.setAlwaysOnTop(true, 'screen-saver');
  ov.webContents.send('ov:reset', { target });
}

async function handlePick(sel) {
  const ov = getOverlay();
  try {
    ov.webContents.send('ov:capturing');
    await sleep(60);
    if (!ov.isDestroyed()) ov.hide();
    await sleep(120);

    const d = screen.getPrimaryDisplay();
    const sf = d.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.round(d.bounds.width * sf),
        height: Math.round(d.bounds.height * sf),
      },
    });
    if (!sources.length) throw new Error('未获取到屏幕源');
    const src = sources.find((s) => String(s.display_id) === String(d.id)) || sources[0];
    const full = src.thumbnail;
    if (full.isEmpty()) throw new Error('截屏为空');

    const fx = Math.round(sel.x * sf), fy = Math.round(sel.y * sf);
    const fw = Math.min(Math.round(sel.w * sf), full.getSize().width - fx);
    const fh = Math.min(Math.round(sel.h * sf), full.getSize().height - fy);
    let img = full.crop({ x: Math.max(0, fx), y: Math.max(0, fy), width: Math.max(1, fw), height: Math.max(1, fh) });
    if (img.getSize().width > 1600) img = img.resize({ width: 1600, quality: 'good' });
    const dataUrl = img.toDataURL();
    lastShotUrl = dataUrl;

    const b = win.getBounds();
    const target = attachRect && attachRect.w
      ? { x: b.x + attachRect.x + attachRect.w / 2, y: b.y + attachRect.y + attachRect.h / 2 }
      : { x: b.x + 60, y: b.y + 34 };

    ov.show();
    ov.webContents.send('ov:fly', { sel, dataUrl, target });
  } catch (err) {
    console.error('capture failed', err);
    busyShot = false;
    if (ov && !ov.isDestroyed()) {
      ov.hide();
      win.webContents.send('ui:toast', { text: '截图失败：' + (err.message || '未知错误'), kind: 'err' });
    }
  }
}

/* ---------------- 历史页 ---------------- */

function openHistory() {
  if (historyWin && !historyWin.isDestroyed()) {
    historyWin.show();
    historyWin.focus();
    return;
  }
  historyWin = new BrowserWindow({
    width: 1060,
    height: 760,
    minWidth: 720,
    minHeight: 520,
    backgroundColor: '#080b11',
    title: 'FloatPad · 全部历史记录',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  historyWin.loadFile(path.join(__dirname, 'renderer', 'history.html'));
  historyWin.on('closed', () => { historyWin = null; });
  historyWin.webContents.on('did-finish-load', () => {
    historyWin.webContents.send('cfg:changed', store.readConfig());
  });
}

/* ---------------- 上下文装配（见 src/context.js） ---------------- */

/* ---------------- 自启 ---------------- */

function applyAutoStart(on) {
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: !!on, openAsHidden: true });
    } else {
      app.setLoginItemSettings({
        openAtLogin: !!on,
        path: process.execPath,
        args: [path.resolve(__dirname)],
      });
    }
    return true;
  } catch (e) {
    console.error('autoStart failed', e);
    return false;
  }
}

function buildTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'));
  tray = new Tray(img.resize({ width: 20, height: 20 }));
  tray.setToolTip('FloatPad · 悬浮助理');
  const refresh = () => {
    const c = store.readConfig();
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '展开浮窗', click: () => { expand(); if (win) win.focus(); } },
      { label: '收起浮窗', click: () => collapse('tray') },
      { type: 'separator' },
      { label: '截图（Alt+Shift+A）', click: () => startShot() },
      { label: '全部历史记录', click: () => openHistory() },
      { type: 'separator' },
      {
        label: '开机自启',
        type: 'checkbox',
        checked: !!c.autoStart,
        click: (item) => {
          store.saveConfig({ autoStart: item.checked });
          applyAutoStart(item.checked);
          broadcast('cfg:changed', store.readConfig());
          refresh();
        },
      },
      { type: 'separator' },
      { label: '退出 FloatPad', click: () => { quitting = true; app.quit(); } },
    ]));
  };
  refresh();
  tray.on('click', () => {
    if (!win) return;
    if (expanded) win.focus(); else expand();
  });
}

function broadcast(channel, payload) {
  for (const w of [win, overlay, historyWin, readerWin]) {
    if (w && !w.isDestroyed() && w.webContents && !w.webContents.isDestroyed()) {
      w.webContents.send(channel, payload);
    }
  }
}

/* ---------------- 趋势采集 / 新闻简报 ---------------- */

function enabledSources() {
  const s = (store.readConfig().trend || {}).sources || {};
  const on = Object.keys(s).filter((k) => s[k]);
  return on.length ? on : undefined;
}

async function runTrend(opts = {}) {
  const force = !!opts.force;
  const cfg = store.readConfig();
  if (!force && cfg.trend && cfg.trend.enabled === false) {
    return { ok: false, error: '趋势采集已关闭' };
  }
  if (trendBusy) return { ok: false, error: '正在采集' };
  if (netMonitor && !netMonitor.isOnline) return { ok: false, error: '当前离线' };

  trendBusy = true;
  broadcast('trend:status', { busy: true, phase: 'collect' });
  try {
    if (!collector) collector = new Collector();
    const res = await collector.fetchAll(enabledSources());
    const report = analyzer.buildReport(res.items, 14);
    trendCache = { items: res.items, report, at: Date.now(), failed: res.failed || [] };
    store.writeTrend(trendCache);
    broadcast('trend:data', trendCache);
    broadcast('trend:status', { busy: false, count: res.items.length, failed: res.failed || [] });
    console.log('[trend] collected', res.items.length, 'failed', (res.failed || []).length);
    maybeBuildNews(res.items);
    return { ok: true, count: res.items.length, failed: res.failed || [] };
  } catch (e) {
    console.error('[trend] failed', e);
    broadcast('trend:status', { busy: false, error: String(e.message || e) });
    return { ok: false, error: String(e.message || e) };
  } finally {
    trendBusy = false;
  }
}

/** 让用户选简报存放目录；取消返回 ''，选定后写入配置 */
async function pickNewsDir() {
  if (pickingDir) return '';
  const cur = (store.readConfig().news || {}).outDir || '';
  const defaultPath = (cur && fs.existsSync(cur)) ? cur : app.getPath('documents');
  const opts = {
    title: '选择简报保存目录',
    defaultPath,
    buttonLabel: '选为简报目录',
    properties: ['openDirectory', 'createDirectory'],
  };
  pickingDir = true;
  try {
    const res = (win && !win.isDestroyed())
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return '';
    const dir = path.resolve(res.filePaths[0]);
    const n = Object.assign({}, store.readConfig().news || {}, { outDir: dir });
    const c = store.saveConfig({ news: n });
    broadcast('cfg:changed', c);
    console.log('[news] outDir picked', dir);
    return dir;
  } catch (e) {
    console.error('[news] pick dir failed', e);
    return '';
  } finally {
    pickingDir = false;
    suppressBlur = Date.now() + 500;
    if (win && !win.isDestroyed()) {
      try { win.focus(); } catch (_) {}
    }
  }
}

async function buildNewsNow(opts = {}) {
  if (newsBusy) return { ok: false, error: '正在生成' };
  const cfg = store.readConfig();
  const n = cfg.news || {};
  if (!cfg.api || !cfg.api.baseUrl || !cfg.api.model) return { ok: false, error: '未配置 API' };
  if (!n.outDir) {
    // 第一次生成：先让用户选好简报目录
    const dir = await pickNewsDir();
    if (!dir) return { ok: false, canceled: true, error: '未选择简报目录' };
    return buildNewsNow(opts);
  }

  let items = trendCache.items || [];
  if (opts.refresh || !items.length) {
    const r = await runTrend({ force: true });
    if (!r.ok) return r;
    items = trendCache.items || [];
  }
  if (!items.length) return { ok: false, error: '没有采集到素材' };

  newsBusy = true;
  newsAbort = new AbortController();
  broadcast('news:status', { busy: true, phase: 'brief' });
  try {
    const out = await brief.build({
      items,
      conf: cfg.api,
      outDir: n.outDir,
      maxItems: n.maxItems || 20,
      humanize: n.humanize !== false,
      signal: newsAbort.signal,
      onStep: (phase) => {
        broadcast('news:status', { busy: true, phase });
        holdUntil = Date.now() + 4000;
      },
    });
    broadcast('news:done', out);
    broadcast('news:status', { busy: false, last: out });
    try { recall.warm(n.outDir); } catch (_) {}
    if (win && !win.isDestroyed()) {
      win.webContents.send('ui:toast', `简报已存到 ${path.basename(n.outDir)}：${path.basename(out.file)}`);
    }
    holdUntil = Date.now() + 3000;
    console.log('[news] saved', out.file, out.chars, 'chars');
    return { ok: true, ...out };
  } catch (e) {
    if (newsAbort && newsAbort.signal.aborted) {
      broadcast('news:status', { busy: false, error: '已取消' });
      return { ok: false, error: '已取消' };
    }
    console.error('[news] failed', e);
    broadcast('news:status', { busy: false, error: String(e.message || e) });
    return { ok: false, error: String(e.message || e) };
  } finally {
    newsBusy = false;
    newsAbort = null;
  }
}

/** 联网采集后按间隔判断是否自动生成，不阻塞采集返回 */
function maybeBuildNews(items) {
  const cfg = store.readConfig();
  const n = cfg.news || {};
  if (!n.auto) return;
  if (newsBusy) return;
  if (!n.outDir) return;
  if (!cfg.api || !cfg.api.baseUrl || !cfg.api.model) return;
  if (!items || items.length < 3) return;
  if (!brief.shouldBuild(n.outDir, n.minGapHours || 6)) return;
  setTimeout(() => { buildNewsNow().catch(() => {}); }, 1500);
}

function startTrendLoop() {
  if (!netMonitor) {
    netMonitor = new NetworkMonitor({ interval: 15000 });
    netMonitor.on('online', () => {
      broadcast('trend:status', { online: true });
      runTrend({ force: true });
    });
    netMonitor.on('offline', () => broadcast('trend:status', { online: false }));
    netMonitor.start();
  }
  if (trendTimer) clearInterval(trendTimer);
  const cfg = store.readConfig();
  const min = Math.max(5, (cfg.trend && cfg.trend.intervalMin) || 30);
  trendTimer = setInterval(() => {
    if (netMonitor && netMonitor.isOnline) runTrend();
  }, min * 60 * 1000);

  const cached = store.readTrend();
  if (cached && cached.items && cached.items.length) {
    trendCache = { ...cached, failed: cached.failed || [] };
    broadcast('trend:data', trendCache);
  }
  setTimeout(() => { if (netMonitor && netMonitor.isOnline) runTrend({ force: true }); }, 6000);
}

function openReader(payload) {
  const url = `file://${path.join(__dirname, 'renderer', 'reader.html').replace(/\\/g, '/')}`;
  if (readerWin && !readerWin.isDestroyed()) {
    readerWin.loadURL(url);
    readerWin.once('ready-to-show', () => readerWin.show());
  } else {
    readerWin = new BrowserWindow({
      width: 880,
      height: 660,
      minWidth: 520,
      minHeight: 420,
      show: false,
      frame: false,
      backgroundColor: '#070a0f',
      title: 'FloatPad · 阅读',
      icon: path.join(__dirname, 'assets', 'icon.ico'),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    readerWin.loadURL(url);
    readerWin.once('ready-to-show', () => readerWin.show());
    readerWin.on('closed', () => { readerWin = null; });
    readerWin.webContents.setWindowOpenHandler(({ url: u }) => {
      if (/^https?:/i.test(u)) shell.openExternal(u);
      return { action: 'deny' };
    });
  }
  const send = () => {
    if (readerWin && !readerWin.isDestroyed()) {
      readerWin.webContents.send('reader:data', payload || {});
    }
  };
  if (readerWin.webContents.isLoading()) readerWin.webContents.once('did-finish-load', send);
  else send();
  return true;
}

/* ---------------- IPC ---------------- */

function registerIpc() {
  ipcMain.handle('boot:info', () => {
    const { W, H, wa } = metrics();
    return {
      cfg: store.readConfig(),
      metrics: { W, H, strip: STRIP_H, peek: PEEK, workArea: wa },
      dock: { edge: docking.edge, ratio: docking.ratio },
      today: store.dateKey(),
      version: app.getVersion(),
    };
  });

  ipcMain.handle('cfg:get', () => store.readConfig());

  ipcMain.handle('cfg:set', (e, patch) => {
    const c = store.saveConfig(patch || {});
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'autoStart')) applyAutoStart(!!c.autoStart);
    if (patch && patch.size) {
      const b = baseBounds();
      if (win && !win.isDestroyed()) {
        win.setBounds({
          x: edgeX(docking.edge, b.width, !expanded),
          y: clampY(win.getBounds().y, b.height),
          width: b.width,
          height: b.height,
        });
      }
    }
    broadcast('cfg:changed', c);
    return c;
  });

  ipcMain.handle('ui:size', (e, { height, width }) => {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    const h = Math.max(metrics().H + STRIP_H, Math.round(height));
    const w = Math.round(width) || b.width;
    // 拖拽中只改高度，位置由指针决定
    if (dragging) {
      win.setBounds({ x: b.x, y: b.y, width: w, height: h });
      return win.getBounds();
    }
    let y = clampY(b.y, h);
    const x = edgeX(docking.edge, w, !expanded);
    win.setBounds({ x, y, width: w, height: h });
    console.log('[size]', w, h, 'panel', ui.panelName, 'dock', docking.edge);
    return win.getBounds();
  });

  ipcMain.on('ui:state', (e, s) => {
    if (!s) return;
    if (s.panelOpen !== undefined && s.panelOpen !== ui.panelOpen) console.log('[panel]', s.panelOpen, s.panelName);
    if (s.panelOpen !== undefined) ui.panelOpen = !!s.panelOpen;
    if (s.typing !== undefined) ui.typing = !!s.typing;
    if (s.panelName !== undefined) ui.panelName = s.panelName;
    if (s.busy !== undefined) ui.busy = !!s.busy;
    if (s.attachRect) attachRect = s.attachRect;
  });

  ipcMain.on('ui:hover', () => expand());
  ipcMain.on('ui:expand', () => expand());
  ipcMain.on('ui:collapse-now', () => collapse('esc'));
  ipcMain.on('ui:blur-guard', () => { suppressBlur = Date.now() + 1500; });
  ipcMain.on('ui:drag-start', () => startDrag());
  ipcMain.on('ui:drag-end', () => { stopDrag(); });

  ipcMain.handle('api:test', async (e, conf) => {
    const c = Object.assign({}, store.readConfig().api, conf || {});
    if (!c.baseUrl) return { ok: false, message: '请先填写 API 地址' };
    return api.test(c);
  });

  ipcMain.handle('chat:cancel', () => {
    if (chatAbort) { chatAbort.abort(); chatAbort = null; }
    return true;
  });

  ipcMain.handle('chat:send', async (e, payload) => {
    const cfg = store.readConfig();
    const conf = cfg.api;
    if (!conf.baseUrl || !conf.model) {
      return { error: '请先在设置里填写 API 地址与模型名' };
    }
    const raw = String(payload.text || '');
    const images = Array.isArray(payload.images) ? payload.images : [];
    const { clean, dates } = ctx.extractDates(raw);
    if (!clean && !images.length) return { error: '内容为空' };

    // 简报召回：常驻概要与索引 + 按问题附全文（不额外调用模型）
    let newsIndex = '';
    let newsDocs = '';
    const nCfg = cfg.news || {};
    if (nCfg.recall !== false && nCfg.outDir) {
      try {
        const got = recall.compose(nCfg.outDir, { text: raw, today: store.dateKey() });
        newsIndex = got.index;
        newsDocs = got.docs;
        if (got.stats.briefs) {
          console.log('[news] recall', got.stats.briefs, 'briefs', got.stats.indexTokens, 'tok index', got.stats.docs.length ? `+ full: ${got.stats.docs.join(', ')}` : '');
        }
      } catch (err) {
        console.error('[news] recall failed', err && err.message);
      }
    }

    const userRec = store.appendRecord({ role: 'user', text: clean, images });
    const messages = ctx.buildMessages(store.readDay, store.dateKey(), {
      text: clean, images, extraDates: dates, budget: cfg.contextChars, news: newsIndex, newsDocs,
    });
    const streamId = payload.streamId || `${Date.now()}`;
    let acc = '';
    chatAbort = new AbortController();

    try {
      const r = await api.chat(conf, messages, (piece) => {
        acc += piece;
        if (win && !win.isDestroyed()) win.webContents.send('chat:delta', { id: streamId, text: acc });
      }, chatAbort.signal);
      const text = (r.text || acc || '').trim();
      const aRec = store.appendRecord({ role: 'assistant', text, model: conf.model });
      if (win && !win.isDestroyed()) win.webContents.send('chat:done', { id: streamId, text, record: aRec, userRecord: userRec });
      return { ok: true, text, record: aRec, userRecord: userRec, usedDates: dates };
    } catch (err) {
      const msg = String(err && err.message || err);
      if (win && !win.isDestroyed()) win.webContents.send('chat:error', { id: streamId, message: msg });
      return { error: msg };
    } finally {
      chatAbort = null;
    }
  });

  ipcMain.handle('rec:today', () => store.readDay(store.dateKey()));
  ipcMain.handle('rec:day', (e, date) => store.readDay(date));
  ipcMain.handle('rec:index', () => store.listIndex());
  ipcMain.handle('rec:all', () => store.listAll());
  ipcMain.handle('rec:clear-today', () => { store.writeDay(store.dateKey(), []); return true; });

  ipcMain.handle('shot:start', async () => { await startShot(); return true; });
  ipcMain.handle('shot:cancel', () => {
    if (overlay && !overlay.isDestroyed()) overlay.hide();
    return true;
  });
  ipcMain.on('ov:pick', (e, sel) => { if (sel && sel.w > 4 && sel.h > 4) handlePick(sel); });
  ipcMain.on('ov:cancel', () => {
    busyShot = false;
    if (overlay && !overlay.isDestroyed()) overlay.hide();
  });
  ipcMain.on('ov:fly-done', () => {
    busyShot = false;
    if (overlay && !overlay.isDestroyed()) overlay.hide();
    if (win && !win.isDestroyed()) win.webContents.send('shot:added', { url: lastShotUrl });
    lastShotUrl = '';
    holdUntil = Date.now() + 2600;
  });

  ipcMain.handle('hist:open', () => { openHistory(); return true; });

  /* ---------- 趋势 ---------- */
  ipcMain.handle('trend:get', () => trendCache);
  ipcMain.handle('trend:refresh', () => runTrend({ force: true }));
  ipcMain.handle('trend:status', () => ({
    online: !!(netMonitor && netMonitor.isOnline),
    busy: trendBusy,
    at: trendCache.at,
  }));
  ipcMain.handle('trend:open-item', (e, url) => {
    if (/^https?:/i.test(String(url || ''))) shell.openExternal(url);
    return true;
  });

  /* ---------- 简报 ---------- */
  ipcMain.handle('news:list', () => {
    const n = store.readConfig().news || {};
    return { dir: n.outDir, items: brief.list(n.outDir) };
  });
  ipcMain.handle('news:read', (e, file) => {
    const n = store.readConfig().news || {};
    return brief.read(n.outDir, file);
  });
  ipcMain.handle('news:build', (e, opts) => buildNewsNow(opts || {}));
  ipcMain.handle('news:cancel', () => {
    if (newsAbort) newsAbort.abort();
    return true;
  });
  ipcMain.handle('news:open-dir', async () => {
    let n = store.readConfig().news || {};
    if (!n.outDir) {
      const dir = await pickNewsDir();
      if (!dir) return false;
      n = store.readConfig().news || {};
    }
    try {
      fs.mkdirSync(n.outDir, { recursive: true });
      await shell.openPath(n.outDir);
      return true;
    } catch (e) {
      console.error('[news] open dir failed', e);
      return false;
    }
  });
  ipcMain.handle('news:pick-dir', async () => {
    const dir = await pickNewsDir();
    return dir ? { ok: true, dir } : { ok: false, canceled: true };
  });
  ipcMain.handle('news:open-file', async (e, file) => {
    const n = store.readConfig().news || {};
    const full = path.join(n.outDir || '', path.basename(String(file || '')));
    await shell.openPath(full);
    return true;
  });
  ipcMain.handle('reader:open', (e, payload) => openReader(payload));

  ipcMain.handle('hist:save-html', async () => {
    const all = store.listAll();
    const target = path.join(app.getPath('desktop'), `FloatPad-历史记录-${store.dateKey()}.html`);
    const html = buildStandaloneHistory(all, store.readConfig());
    fs.writeFileSync(target, html, 'utf8');
    shell.openPath(target);
    return target;
  });

  ipcMain.handle('app:quit', () => { quitting = true; app.quit(); return true; });
  ipcMain.handle('app:autostart', (e, on) => {
    store.saveConfig({ autoStart: !!on });
    const ok = applyAutoStart(!!on);
    broadcast('cfg:changed', store.readConfig());
    return ok;
  });
  ipcMain.handle('app:autostart-state', () => {
    try {
      const opts = app.isPackaged ? {} : { path: process.execPath, args: [path.resolve(__dirname)] };
      return app.getLoginItemSettings(opts).openAtLogin;
    } catch (_) {
      return false;
    }
  });
}

function buildStandaloneHistory(all, cfg) {
  const accent = cfg.accent || '#5ad2ff';
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const days = all.map((d) => {
    const rows = d.records.map((r) => `<div class="row ${r.role}"><span class="t">${new Date(r.ts).toLocaleTimeString('zh-CN', { hour12: false }).slice(0, 5)}</span><div class="c">${esc(r.text).replace(/\n/g, '<br>')}</div></div>`).join('');
    return `<details><summary><b>${d.date}</b><i>${d.count} 条</i></summary><div class="rows">${rows}</div></details>`;
  }).join('');
  return `<!doctype html><meta charset="utf-8"><title>FloatPad 历史记录</title>
<style>
:root{--accent:${accent}}
body{background:#080b11;color:#e7f0fb;font:14px/1.7 "Microsoft YaHei UI",system-ui;margin:0;padding:40px}
h1{font-size:20px;letter-spacing:.5px}
h1:before{content:"";display:inline-block;width:8px;height:8px;background:var(--accent);margin-right:10px;border-radius:2px}
details{border:1px solid rgba(255,255,255,.1);border-radius:10px;margin:10px 0;padding:4px 14px;background:rgba(255,255,255,.02)}
summary{cursor:pointer;padding:8px 0;outline:none}
summary b{color:var(--accent);font-weight:600;margin-right:8px}
summary i{opacity:.45;font-style:normal;font-size:12px}
.row{display:flex;gap:12px;padding:6px 0;border-top:1px dashed rgba(255,255,255,.07)}
.row .t{opacity:.4;font-size:12px;width:44px;flex:none}
.row.assistant .c{color:var(--accent)}
</style><h1>FloatPad 全部历史记录</h1>${days || '<p style="opacity:.5">暂无记录</p>'}`;
}

/* ---------------- 生命周期 ---------------- */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { expand(); win.focus(); } });

  app.whenReady().then(() => {
    app.setAppUserModelId('com.floatpad.app');
    store.init(app.getPath('userData'));
    docking = dockState();
    registerIpc();
    createWindow();
    buildTray();

    const cfg = store.readConfig();
    if (cfg.autoStart) applyAutoStart(true);

    try {
      globalShortcut.register('Alt+Shift+A', () => startShot());
      globalShortcut.register('Alt+Shift+E', () => { if (expanded) collapse(); else expand(); });
    } catch (_) {}

    startTrendLoop();

    screen.on('display-metrics-changed', () => {
      if (!win || win.isDestroyed()) return;
      const b = win.getBounds();
      const x = edgeX(docking.edge, b.width, !expanded);
      win.setBounds({ x, y: clampY(b.y, b.height), width: b.width, height: expanded ? b.height : baseHeight() });
    });
  });

  app.on('window-all-closed', (e) => { /* 常驻托盘，不退出 */ });
  app.on('before-quit', () => {
    quitting = true;
    if (trendTimer) clearInterval(trendTimer);
    if (netMonitor) netMonitor.stop();
    if (newsAbort) newsAbort.abort();
  });
}
