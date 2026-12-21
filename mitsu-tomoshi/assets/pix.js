/* ミツトモシ：ドット絵を点の単位で描くための小さな道具（長方形・楕円・多角形・線・影・縁取り・左右反転）。
   主人公・敵・地形の絵は、これで画面の 4 倍の細かさの点の並びとして作り、Canvas に写して使う。
   ブラウザでは window.MAPix、Node では module.exports として使う（テストで点の並びを確かめるため）
   Why not Canvas の図形（arc・fill）でそのまま描く: なめらかに縁がぼけて（アンチエイリアス）ドット絵に見えない。
     点を 1 つずつ自分で塗れば、縁がくっきりし、縁取りや影の付け方も思いどおりにできる */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MAPix = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const EMPTY = -1;

// '#rrggbb' を 0xrrggbb の数にする（何度も使うので覚えておく）
const hexCache = new Map();
function hex(c) {
  if (typeof c === 'number') return c;
  let v = hexCache.get(c);
  if (v === undefined) { v = parseInt(c.slice(1), 16); hexCache.set(c, v); }
  return v;
}

// 色を明るく（k > 1）・暗く（k < 1）する
function tone(c, k) {
  const v = hex(c);
  const ch = (s) => Math.max(0, Math.min(255, Math.round(((v >> s) & 255) * k)));
  return '#' + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
}

// 2 色を t（0〜1）の割合で混ぜる
function mix(a, b, t) {
  const x = hex(a), y = hex(b);
  const ch = (s) => Math.round(((x >> s) & 255) * (1 - t) + ((y >> s) & 255) * t);
  return '#' + ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
}

/* 点の並び。d[y * w + x] に 0xrrggbb、何もない所は EMPTY。
   塗る道具はどれも、最後に塗り方（mode）を渡せる:
   'all'（既定）すべて塗る / 'on' すでに色のある所だけ塗る（影や模様を重ねる） / 'under' 何もない所だけ塗る（後ろに足す） */
function Bmp(w, h) {
  this.w = w;
  this.h = h;
  this.d = new Int32Array(w * h).fill(EMPTY);
}

Bmp.prototype.get = function (x, y) {
  if (x < 0 || y < 0 || x >= this.w || y >= this.h) return EMPTY;
  return this.d[y * this.w + x];
};

Bmp.prototype.set = function (x, y, c, mode) {
  x |= 0; y |= 0;
  if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
  const i = y * this.w + x;
  if (mode === 'on' && this.d[i] === EMPTY) return;
  if (mode === 'under' && this.d[i] !== EMPTY) return;
  this.d[i] = c === null ? EMPTY : hex(c);
};

Bmp.prototype.rect = function (x, y, w, h, c, mode) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c, mode);
  return this;
};

// 楕円（点の中心が楕円の中に入る所を塗る）。shade を渡すと、右下を暗く左上を明るくして丸みを出す
Bmp.prototype.ell = function (cx, cy, rx, ry, c, mode, shade) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      const r = nx * nx + ny * ny;
      if (r > 1) continue;
      let col = c;
      if (shade) {
        const lit = nx * 0.55 + ny * 0.85;
        if (lit > shade.at) col = shade.dark;
        else if (shade.light && (nx + 0.38) * (nx + 0.38) + (ny + 0.42) * (ny + 0.42) < shade.spot) col = shade.light;
      }
      this.set(x, y, col, mode);
    }
  }
  return this;
};

// 多角形（頂点の並び [x, y, x, y, ...]）。点の中心で内外を決める
Bmp.prototype.poly = function (pts, c, mode) {
  let minY = Infinity, maxY = -Infinity;
  for (let i = 1; i < pts.length; i += 2) { minY = Math.min(minY, pts[i]); maxY = Math.max(maxY, pts[i]); }
  const n = pts.length / 2;
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const sy = y + 0.5;
    const xs = [];
    for (let i = 0; i < n; i++) {
      const x0 = pts[i * 2], y0 = pts[i * 2 + 1];
      const x1 = pts[((i + 1) % n) * 2], y1 = pts[((i + 1) % n) * 2 + 1];
      if ((y0 <= sy && y1 > sy) || (y1 <= sy && y0 > sy)) xs.push(x0 + ((sy - y0) / (y1 - y0)) * (x1 - x0));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k] - 0.5); x < Math.ceil(xs[k + 1] - 0.5); x++) this.set(x, y, c, mode);
    }
  }
  return this;
};

// 線（ブレゼンハムの方法）。th で太さ（正方形の筆）
Bmp.prototype.line = function (x0, y0, x1, y1, c, th, mode) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const t = th || 1, o = Math.floor((t - 1) / 2);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    this.rect(x0 - o, y0 - o, t, t, c, mode);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return this;
};

// 文字の型（'.' は塗らない、ほかの文字は pal の色）を (x, y) から置く。目や小物を細かく描くのに使う
Bmp.prototype.stamp = function (x, y, rows, pal, flip, mode) {
  rows.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      const col = pal[row[rx]];
      if (col) this.set(flip ? x + row.length - 1 - rx : x + rx, y + ry, col, mode);
    }
  });
  return this;
};

// 色のある所のうち、色 from の点だけを to に塗りかえる
Bmp.prototype.swap = function (from, to) {
  const f = hex(from), t = hex(to);
  for (let i = 0; i < this.d.length; i++) if (this.d[i] === f) this.d[i] = t;
  return this;
};

/* 縁取り：色のある所に上下左右で接する空いた点を、となりの色を暗くした色で塗る。
   一色の黒より、髪は髪の暗い色・服は服の暗い色になり、参考のドット絵に近い柔らかい輪郭になる */
Bmp.prototype.outline = function (k, fixed) {
  const src = this.d.slice();
  const w = this.w, h = this.h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (src[y * w + x] !== EMPTY) continue;
      let nb = EMPTY;
      if (y + 1 < h && src[(y + 1) * w + x] !== EMPTY) nb = src[(y + 1) * w + x];
      else if (y > 0 && src[(y - 1) * w + x] !== EMPTY) nb = src[(y - 1) * w + x];
      else if (x > 0 && src[y * w + x - 1] !== EMPTY) nb = src[y * w + x - 1];
      else if (x + 1 < w && src[y * w + x + 1] !== EMPTY) nb = src[y * w + x + 1];
      if (nb === EMPTY) continue;
      this.d[y * w + x] = fixed !== undefined ? hex(fixed) : hex(mix(tone(nb, k || 0.38), '#1a1220', 0.35));
    }
  }
  return this;
};

// 左右反転した写し
Bmp.prototype.flipX = function () {
  const b = new Bmp(this.w, this.h);
  for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) b.d[y * this.w + x] = this.d[y * this.w + this.w - 1 - x];
  return b;
};

// 別の点の並びを (x, y) に重ねる（空いた点は写さない）
Bmp.prototype.blit = function (src, x, y) {
  for (let yy = 0; yy < src.h; yy++) {
    for (let xx = 0; xx < src.w; xx++) {
      const v = src.d[yy * src.w + xx];
      if (v !== EMPTY) this.set(x + xx, y + yy, v);
    }
  }
  return this;
};

// RGBA の並び（ImageData と同じ形）にする。空いた点は透明
Bmp.prototype.rgba = function () {
  const out = new Uint8ClampedArray(this.w * this.h * 4);
  for (let i = 0; i < this.d.length; i++) {
    const v = this.d[i];
    if (v === EMPTY) continue;
    out[i * 4] = (v >> 16) & 255;
    out[i * 4 + 1] = (v >> 8) & 255;
    out[i * 4 + 2] = v & 255;
    out[i * 4 + 3] = 255;
  }
  return out;
};

// Canvas に写す（ブラウザでだけ使う）
Bmp.prototype.toCanvas = function (doc) {
  const cv = (doc || document).createElement('canvas');
  cv.width = this.w; cv.height = this.h;
  const g = cv.getContext('2d');
  const img = g.createImageData(this.w, this.h);
  img.data.set(this.rgba());
  g.putImageData(img, 0, 0);
  return cv;
};

// 場所から決まる散らばった数（地形の模様を部屋ごとに変えずに毎回同じに描くため）
function hash(x, y, k) {
  let h = (x * 374761393 + y * 668265263 + (k || 0) * 2147483647) >>> 0;
  h = (h ^ (h >>> 13)) * 1274126177 >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

return { Bmp, EMPTY, hex, tone, mix, hash };
});
