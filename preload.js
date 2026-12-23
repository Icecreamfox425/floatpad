'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (ch, fn) => {
  const h = (_e, payload) => fn(payload);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('fp', {
  /* 启动信息 */
  boot: () => ipcRenderer.invoke('boot:info'),

  /* 配置 */
  getCfg: () => ipcRenderer.invoke('cfg:get'),
  setCfg: (patch) => ipcRenderer.invoke('cfg:set', patch),
  onCfg: (fn) => on('cfg:changed', fn),

  /* 窗口 */
  setSize: (height, width) => ipcRenderer.invoke('ui:size', { height, width }),
  state: (s) => ipcRenderer.send('ui:state', s),
  hover: () => ipcRenderer.send('ui:hover'),
  expand: () => ipcRenderer.send('ui:expand'),
  collapseNow: () => ipcRenderer.send('ui:collapse-now'),
  blurGuard: () => ipcRenderer.send('ui:blur-guard'),
  dragStart: () => ipcRenderer.send('ui:drag-start'),
  dragEnd: () => ipcRenderer.send('ui:drag-end'),
  onDock: (fn) => on('ui:dock', fn),
  onDrag: (fn) => on('ui:drag', fn),
  onExpanded: (fn) => on('ui:expanded', fn),
  onCollapse: (fn) => on('ui:collapse', fn),
  onForceClose: (fn) => on('ui:force-close-panel', fn),
  onToast: (fn) => on('ui:toast', fn),

  /* API */
  testApi: (conf) => ipcRenderer.invoke('api:test', conf),
  sendChat: (payload) => ipcRenderer.invoke('chat:send', payload),
  onDelta: (fn) => on('chat:delta', fn),
  onDone: (fn) => on('chat:done', fn),
  onError: (fn) => on('chat:error', fn),
  cancelChat: () => ipcRenderer.invoke('chat:cancel'),

  /* 记录 */
  todayRecs: () => ipcRenderer.invoke('rec:today'),
  dayRecs: (d) => ipcRenderer.invoke('rec:day', d),
  recIndex: () => ipcRenderer.invoke('rec:index'),
  recAll: () => ipcRenderer.invoke('rec:all'),
  openHistory: () => ipcRenderer.invoke('hist:open'),
  saveHistoryHtml: () => ipcRenderer.invoke('hist:save-html'),

  /* 截图 */
  shotStart: () => ipcRenderer.invoke('shot:start'),
  shotCancel: () => ipcRenderer.invoke('shot:cancel'),
  onShotAdded: (fn) => on('shot:added', fn),

  /* 截图浮层专用 */
  ovReset: (fn) => on('ov:reset', fn),
  ovCapturing: (fn) => on('ov:capturing', fn),
  ovFly: (fn) => on('ov:fly', fn),
  ovPick: (sel) => ipcRenderer.send('ov:pick', sel),
  ovCancel: () => ipcRenderer.send('ov:cancel'),
  ovFlyDone: () => ipcRenderer.send('ov:fly-done'),

  /* 趋势 */
  trendGet: () => ipcRenderer.invoke('trend:get'),
  trendRefresh: () => ipcRenderer.invoke('trend:refresh'),
  trendStatus: () => ipcRenderer.invoke('trend:status'),
  openItem: (url) => ipcRenderer.invoke('trend:open-item', url),
  onTrendData: (fn) => on('trend:data', fn),
  onTrendStatus: (fn) => on('trend:status', fn),

  /* 简报 */
  newsList: () => ipcRenderer.invoke('news:list'),
  newsRead: (file) => ipcRenderer.invoke('news:read', file),
  newsBuild: (opts) => ipcRenderer.invoke('news:build', opts),
  newsCancel: () => ipcRenderer.invoke('news:cancel'),
  newsPickDir: () => ipcRenderer.invoke('news:pick-dir'),
  newsOpenDir: () => ipcRenderer.invoke('news:open-dir'),
  newsOpenFile: (file) => ipcRenderer.invoke('news:open-file', file),
  onNewsStatus: (fn) => on('news:status', fn),
  onNewsDone: (fn) => on('news:done', fn),

  /* 阅读窗 */
  readerOpen: (payload) => ipcRenderer.invoke('reader:open', payload),
  onReaderData: (fn) => on('reader:data', fn),

  /* 系统 */
  quit: () => ipcRenderer.invoke('app:quit'),
  setAutoStart: (v) => ipcRenderer.invoke('app:autostart', v),
  autoStartState: () => ipcRenderer.invoke('app:autostart-state'),
});
