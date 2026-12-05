'use strict';
/** 生成 assets/icon.png（无依赖，手写 PNG 编码 + 超采样抗锯齿）
 *  设计网格固定为 64×64，按 S 等比缩放，任何输出尺寸都不会跑位。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const S = 256;                       // 输出尺寸
const D = 64;                        // 设计网格
const SS = 3;                        // 超采样倍数
const N = S * SS;                    // 渲染画布
const K = N / D;                     // 每个设计单位对应的像素数

/** 设计坐标下的圆角矩形命中测试（输入为渲染画布像素坐标） */
const inRoundRect = (px, py, x0, y0, w, h, r) => {
  const x = px / K, y = py / K;
  if (x < x0 || y < y0 || x > x0 + w || y > y0 + h) return false;
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  const dx = x - cx, dy = y - cy;
  return dx * dx + dy * dy <= r * r
    || (x >= x0 + r && x <= x0 + w - r)
    || (y >= y0 + r && y <= y0 + h - r);
};

const buf = Buffer.alloc(N * N * 4);

for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    const u = x / N, v = y / N;      // 0..1，用于渐变
    const dx = x / K, dy = y / K;    // 0..64，用于几何
    let r = 0, g = 0, b = 0, a = 0;

    // 背板：边距 2 的圆角方块
    if (inRoundRect(x, y, 2, 2, D - 4, D - 4, 14)) {
      const t = (u + v) / 2;
      r = Math.round(34 + (16 - 34) * t);
      g = Math.round(214 + (150 - 214) * t);
      b = 255;
      const hi = Math.max(0, 1 - v * 2.6) * 0.34;   // 顶部高光
      r = Math.min(255, r + 255 * hi);
      g = Math.min(255, g + 255 * hi);
      b = Math.min(255, b + 255 * hi);
      a = 255;
    }

    // 对话气泡：外框 (13,18) 38×26 r=9，描边 2
    const outer = inRoundRect(x, y, 13, 18, 38, 26, 9);
    const inner = inRoundRect(x, y, 16, 21, 32, 20, 6.5);
    if (outer && !inner) { r = 255; g = 255; b = 255; a = 255; }

    // 气泡内两行文本条
    if (dy > 25 && dy < 28.5 && dx > 20.5 && dx < 43.5) { r = 18; g = 64; b = 86; a = 255; }
    if (dy > 31 && dy < 34.5 && dx > 20.5 && dx < 34) { r = 18; g = 64; b = 86; a = 255; }

    // 左下小尾巴
    if (dx > 16 && dx < 25 && dy > 40 && dy < 49 && (dx - 16) + (dy - 41) < 9) {
      r = 255; g = 255; b = 255; a = 255;
    }

    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a;
  }
}

// 下采样（按 alpha 加权，避免边缘发黑）
const out = Buffer.alloc(S * S * 4);
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    let R = 0, G = 0, B = 0, A = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const i = ((y * SS + sy) * N + (x * SS + sx)) * 4;
      const al = buf[i + 3] / 255;
      R += buf[i] * al; G += buf[i + 1] * al; B += buf[i + 2] * al; A += buf[i + 3];
    }
    const n = SS * SS;
    const a = A / n;
    const o = (y * S + x) * 4;
    if (a > 0) {
      const wa = A / 255;
      out[o] = Math.round(R / wa); out[o + 1] = Math.round(G / wa); out[o + 2] = Math.round(B / wa);
    }
    out[o + 3] = Math.round(a);
  }
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crcBuf]);
}

let table = null;
function crc32(buf) {
  if (!table) {
    table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return c ^ -1;
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) {
  raw[y * (S * 4 + 1)] = 0;
  out.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const outPath = path.join(__dirname, 'icon.png');
fs.writeFileSync(outPath, png);
console.log('wrote', outPath, png.length, 'bytes', S + 'x' + S);
