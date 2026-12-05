import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';

const OUT = 'dist';
const NAME = 'FloatPad';

const paths = await packager({
  dir: process.cwd(),
  out: OUT,
  name: NAME,
  platform: 'win32',
  arch: 'x64',
  icon: path.resolve('assets/icon.ico'),
  asar: true,
  overwrite: true,
  prune: true,
  appVersion: '1.0.0',
  buildVersion: '1.0.0',
  appCopyright: 'Copyright © 2026',
  ignore: [
    /^\/dist($|\/)/,
    /^\/tools($|\/)/,
    /^\/run\.log$/,
    /^\/README\.md$/,
    /^\/install-to-pc\.cmd$/,
    /^\/启动浮窗\.vbs$/,
    /^\/assets\/_preview/,
  ],
  win32metadata: {
    CompanyName: 'FloatPad',
    FileDescription: 'FloatPad 贴边悬浮对话浮窗',
    ProductName: 'FloatPad',
    InternalName: NAME,
    OriginalFilename: `${NAME}.exe`,
    'LegalCopyright': 'Copyright © 2026',
  },
});

const dir = paths[0];
const exe = path.join(dir, `${NAME}.exe`);
const size = (fs.statSync(exe).size / 1048576).toFixed(1);
console.log('OK   ', dir);
console.log('EXE  ', exe, size + ' MB');
