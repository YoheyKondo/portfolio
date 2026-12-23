// ヨルカケ: 敵の絵を点で塗る道具。キャラ設定シートのドット絵（太い暗い輪郭・3〜4 段の塗り・左上からの光）に合わせる。
// 絵は RGBA の配列（Uint8ClampedArray）で作り、ブラウザでは art.js が ImageData に包んで canvas に写す。
// Why not canvas の arc や fill で描く: 線の縁がにじんで（アンチエイリアス）、シートの点の粗さと合わない。
//   1 点ずつ塗れば、輪郭の太さと塗りの段数をシートと同じに保てる。
(function (root) {
  'use strict';

  const hex = (s) => {
    const n = parseInt(s.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  // 光は左上の手前から。シートの絵も左上が明るい
  const LIGHT = (() => {
    const v = [-0.5, -0.62, 0.6];
    const l = Math.hypot(v[0], v[1], v[2]);
    return v.map((c) => c / l);
  })();

  // 明るさ（0〜1）を塗りの段に割り当てる。ramp は明るい順。段の境目を少し明るい側に寄せて、影の面を広めにとる
  function shadeIndex(lit, n) {
    const t = Math.max(0, Math.min(0.999, lit));
    return Math.min(n - 1, Math.floor((1 - t) * n * 0.92));
  }

  function create(w, h) {
    return { w, h, data: new Uint8ClampedArray(w * h * 4), mat: new Int16Array(w * h).fill(-1) };
  }

  function set(img, x, y, rgb, mat = 0) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
    const i = (y * img.w + x) * 4;
    img.data[i] = rgb[0];
    img.data[i + 1] = rgb[1];
    img.data[i + 2] = rgb[2];
    img.data[i + 3] = 255;
    img.mat[y * img.w + x] = mat;
  }

  function opaque(img, x, y) {
    if (x < 0 || y < 0 || x >= img.w || y >= img.h) return false;
    return img.data[(y * img.w + x) * 4 + 3] > 0;
  }

  // 楕円の玉。法線から明るさを出して段で塗る（丸い体や頭）
  function ball(img, cx, cy, rx, ry, ramp, mat = 1) {
    const cols = ramp.map(hex);
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        const d = nx * nx + ny * ny;
        if (d > 1) continue;
        const nz = Math.sqrt(1 - d);
        const lit = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
        set(img, x, y, cols[shadeIndex(lit, cols.length)], mat);
      }
    }
  }

  // 多角形（翼・耳・槍など平たいもの）。上ほど明るく、縦の位置で段を分ける
  function poly(img, pts, ramp, mat = 2) {
    const cols = ramp.map(hex);
    const ys = pts.map((p) => p[1]);
    const y0 = Math.floor(Math.min(...ys));
    const y1 = Math.ceil(Math.max(...ys));
    for (let y = y0; y <= y1; y++) {
      const cy = y + 0.5;
      const xs = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if ((a[1] <= cy && b[1] > cy) || (b[1] <= cy && a[1] > cy)) {
          xs.push(a[0] + ((cy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
        }
      }
      xs.sort((p, q) => p - q);
      const t = y1 > y0 ? (y - y0) / (y1 - y0) : 0;
      const c = cols[Math.min(cols.length - 1, Math.floor(t * cols.length))];
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.round(xs[k]); x < Math.round(xs[k + 1]); x++) set(img, x, y, c, mat);
      }
    }
  }

  function rect(img, x0, y0, w, h, color, mat = 3) {
    const c = hex(color);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(img, x, y, c, mat);
  }

  // 点を並べた小さな模様（目・口・縫い目）。文字 → 色の表で描く。'.' は塗らない
  function dots(img, x0, y0, rows, colors, mat = 9) {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch === '.' || !colors[ch]) continue;
        set(img, x0 + x, y0 + y, hex(colors[ch]), mat);
      }
    });
  }

  // 輪郭。塗った点のまわりの透明な点を暗い色で縁取る。bottomThick なら下側だけ 2 点にして、シートの接地感に寄せる。
  // 材質（mat）が違う点どうしの境目にも、やや明るい線を引く（頭と体、体と翼の重なりが見分けられるように）
  function outline(img, color, inner, bottomThick = true) {
    const c = hex(color);
    const ci = inner ? hex(inner) : null;
    const { w, h } = img;
    const edge = [];
    const seam = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!opaque(img, x, y)) {
          if (opaque(img, x - 1, y) || opaque(img, x + 1, y) || opaque(img, x, y - 1) || opaque(img, x, y + 1)) edge.push([x, y]);
        } else if (ci) {
          const m = img.mat[y * w + x];
          if (m >= 9) continue; // 目や口の点は線で囲まない
          const up = y > 0 ? img.mat[(y - 1) * w + x] : -1;
          const left = x > 0 ? img.mat[y * w + x - 1] : -1;
          if ((up >= 0 && up < 9 && up !== m && up < m) || (left >= 0 && left < 9 && left !== m && left < m)) seam.push([x, y]);
        }
      }
    }
    for (const [x, y] of seam) set(img, x, y, ci, img.mat[y * w + x]);
    for (const [x, y] of edge) set(img, x, y, c, 8);
    if (bottomThick) {
      // 下の輪郭をもう 1 点太くする
      const add = [];
      for (let y = h - 2; y >= 0; y--) {
        for (let x = 0; x < w; x++) {
          if (img.mat[y * w + x] === 8 && !opaque(img, x, y + 1) && opaque(img, x, y - 1) && img.mat[(y - 1) * w + x] !== 8) add.push([x, y + 1]);
        }
      }
      for (const [x, y] of add) set(img, x, y, c, 8);
    }
    return img;
  }

  // 左右反転した写し
  function mirror(img) {
    const out = create(img.w, img.h);
    for (let y = 0; y < img.h; y++) {
      for (let x = 0; x < img.w; x++) {
        const s = (y * img.w + x) * 4;
        const d = (y * img.w + (img.w - 1 - x)) * 4;
        for (let k = 0; k < 4; k++) out.data[d + k] = img.data[s + k];
      }
    }
    return out;
  }

  // 影の分身の色。明るさだけを残し、紫の段に置き換える（元の絵の線と塗りの形はそのまま）
  const SHADOW_RAMP = ['#1b1029', '#2c1a45', '#45286a', '#6a3f95', '#9a6cc8', '#d9b8ff'];
  function shadowColor(r, g, b) {
    const lum = (r * 299 + g * 587 + b * 114) / 255000;
    const idx = Math.min(SHADOW_RAMP.length - 1, Math.floor(Math.pow(lum, 0.8) * SHADOW_RAMP.length));
    return hex(SHADOW_RAMP[idx]);
  }
  function shadowize(data) {
    const out = new Uint8ClampedArray(data.length);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const c = shadowColor(data[i], data[i + 1], data[i + 2]);
      out[i] = c[0];
      out[i + 1] = c[1];
      out[i + 2] = c[2];
      out[i + 3] = data[i + 3];
    }
    return out;
  }

  // 髪のなびき: こまの画像から、揺らしてよい髪の点を選ぶ（2026-12-23 ユーザー決定「待機時も動作時も、髪がなびくように」）。
  // 原画を描き替えずに動かすため、髪の色に近い点のうち、頭から肩の高さで、その行の外側（顔の両脇・毛先）にある点だけを選ぶ。
  // 顔の中の目や眉は髪と同じ暗い色のことがあるので、行の内側は選ばない（揺れると目が動いて見えるため）。
  // data は RGBA、frames は { 名前: [x, y, 幅, 高さ, …] }。髪の色は正面の絵（front、なければ idleA）の頭の両脇から取る
  const HAIR = { top: 0.16, bottom: 0.72, outer: 0.32, near: 58 };
  function hairColor(data, width, f) {
    const [sx, sy, w, h] = f;
    const count = new Map();
    for (let y = Math.floor(h * 0.12); y < Math.floor(h * 0.42); y++) {
      let l = -1;
      let r = -1;
      for (let x = 0; x < w; x++) if (data[((sy + y) * width + sx + x) * 4 + 3] > 0) { if (l < 0) l = x; r = x; }
      if (l < 0 || r - l < 6) continue;
      for (const x of [l + 1, l + 2, r - 2, r - 1]) {
        const i = ((sy + y) * width + sx + x) * 4;
        const key = (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4);
        const c = count.get(key) || [0, 0, 0, 0];
        c[0]++; c[1] += data[i]; c[2] += data[i + 1]; c[3] += data[i + 2];
        count.set(key, c);
      }
    }
    let best = null;
    for (const c of count.values()) if (!best || c[0] > best[0]) best = c;
    return best ? [best[1] / best[0], best[2] / best[0], best[3] / best[0]] : null;
  }
  function hairMask(data, width, frames) {
    const mask = new Uint8Array(data.length / 4);
    const ref = hairColor(data, width, frames.front || frames.idleA);
    if (!ref) return mask;
    for (const f of Object.values(frames)) {
      const [sx, sy, w, h] = f;
      for (let y = Math.floor(h * HAIR.top); y < Math.floor(h * HAIR.bottom); y++) {
        let l = -1;
        let r = -1;
        for (let x = 0; x < w; x++) if (data[((sy + y) * width + sx + x) * 4 + 3] > 0) { if (l < 0) l = x; r = x; }
        if (l < 0) continue;
        const zone = Math.max(3, Math.round((r - l + 1) * HAIR.outer));
        for (let x = l; x <= r; x++) {
          if (x >= l + zone && x <= r - zone) continue;
          const i = ((sy + y) * width + sx + x) * 4;
          if (data[i + 3] === 0) continue;
          const d = Math.hypot(data[i] - ref[0], data[i + 1] - ref[1], data[i + 2] - ref[2]);
          if (d < HAIR.near) mask[(sy + y) * width + sx + x] = 1;
        }
        // 髪のふちの暗い線も一緒に動かす（線だけ残ると二重に見えるため）
        for (let x = l; x <= r; x++) {
          const k = (sy + y) * width + sx + x;
          if (mask[k]) continue;
          const i = k * 4;
          const lum = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;
          if (data[i + 3] > 0 && lum < 70 && (mask[k - 1] === 1 || mask[k + 1] === 1) && (x < l + zone || x > r - zone)) mask[k] = 2;
        }
      }
    }
    return mask;
  }
  // 行 y（こまの上から）での髪のずれ（点）。t は刻み、moving は走り・攻撃など体が動いているとき（毛先がうしろへ流れる）
  function hairOffset(y, h, t, moving) {
    const k = Math.min(1, (y - h * HAIR.top) / (h * (HAIR.bottom - HAIR.top)));
    if (k <= 0) return 0;
    const wave = Math.sin(t * (moving ? 0.22 : 0.07) + y * 0.22);
    return Math.round(k * (1.25 * wave - (moving ? 1 : 0)));
  }

  const api = { hex, shadeIndex, create, set, opaque, ball, poly, rect, dots, outline, mirror, shadowColor, shadowize, SHADOW_RAMP, LIGHT, HAIR, hairColor, hairMask, hairOffset };
  root.Yoru = root.Yoru || {};
  root.Yoru.Pixel = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
