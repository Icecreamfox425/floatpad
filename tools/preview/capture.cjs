'use strict';
/**
 * 生成 README 用的 UI 预览图（离线渲染，不截桌面）
 * 用法：electron tools/preview/capture.cjs
 */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const OUT = path.resolve(__dirname, '../../assets');
const HTML = path.join(__dirname, 'preview.html');

// 与 1920x1080@125% 无关，这里固定 2 倍像素密度出图
app.commandLine.appendSwitch('force-device-scale-factor', '2');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => { /* 逐张出图时不要退出 */ });

const JOBS = [
  { mode: 'bar', file: 'preview-bar.png', w: 232, h: 160 },
  { mode: 'panel', file: 'preview-panel.png', w: 232, h: 404 },
];

app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  for (const job of JOBS) {
    const win = new BrowserWindow({
      width: job.w,
      height: job.h,
      show: false,
      frame: false,
      backgroundColor: '#070a0f',
      webPreferences: { offscreen: false },
    });
    await win.loadFile(HTML);
    await win.webContents.executeJavaScript(`window.__show(${JSON.stringify(job.mode)})`);
    await new Promise((r) => setTimeout(r, 800));
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, job.file), img.toPNG());
    const s = img.getSize();
    console.log('OK', job.file, `${s.width}x${s.height}`);
    win.destroy();
  }
  app.quit();
});
