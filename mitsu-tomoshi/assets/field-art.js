/* ミツトモシ：地形のマスと敵・ボスのドット絵（画面の 4 倍の細かさ）。
   地形は 1 マス 64 × 64 点、敵は 1 体ずつの点の並びとして作り、art.js が Canvas に写して使う。
   ブラウザでは window.MAFieldArt、Node では module.exports として使う（テストと絵の確認のため） */
(function (root, factory) {
  'use strict';
  const api = factory(root.MAPix || (typeof require === 'function' ? require('./pix.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MAFieldArt = api;
})(typeof self !== 'undefined' ? self : this, function (PX) {
'use strict';

const { Bmp, tone, hash } = PX;
const T = 64; // 1 マスの点の数

const C = {
  grass: '#3d7438', grassD: '#2f5f2e', grassL: '#5a9a48', grassLL: '#79b85a',
  path: '#a9845a', pathD: '#8a6a45', pathL: '#c8a576',
  tree: '#16301d', canopy: '#2c5a31', canopyL: '#3f7b3c', canopyLL: '#5d9a52', canopyD: '#1d4024',
  trunk: '#5a3a22', trunkD: '#3a2414',
  rock: '#7b7f87', rockL: '#a6aab0', rockD: '#51545c',
  water: '#2c6a95', waterL: '#5aa0c8', waterD: '#1e4f73',
  wood: '#8a5a32', woodD: '#5c3a1f', woodL: '#b07a45',
  stone: '#8a8577', stoneD: '#716b5f', stoneL: '#a49f90',
  wall: '#5b564e', wallD: '#403c36', wallL: '#716b62', moss: '#4f7f3c', mossL: '#6a9a48',
  spring: '#79c8db', springL: '#c9f1f7',
  thorn: '#3a2838', thornL: '#6b4a5f', thornT: '#d6c3a0',
  gold: '#e6bf52', flame: '#ffd27a', ink: '#141413',
};

/* ---------- 地形 ---------- */

// 草地：短い草の葉を散らす
function grass(b, X, Y, tx, ty) {
  b.rect(X, Y, T, T, C.grass);
  for (let k = 0; k < 30; k++) {
    const h = hash(tx, ty, k);
    const x = X + h % 62, y = Y + 2 + (h >>> 8) % 60;
    const c = k % 3 === 0 ? C.grassD : k % 3 === 1 ? C.grassL : tone(C.grass, 0.9);
    b.rect(x, y, 1, 3, c);
    if (k % 3 === 1) b.set(x + 1, y + 1, C.grassD);
  }
  for (let k = 0; k < 3; k++) {
    const h = hash(tx, ty, k + 50);
    b.rect(X + h % 60, Y + (h >>> 8) % 60, 2, 2, C.grassLL);
  }
}

function path(b, X, Y, tx, ty) {
  b.rect(X, Y, T, T, C.path);
  for (let k = 0; k < 14; k++) {
    const h = hash(tx, ty, k + 9);
    const x = X + h % 60, y = Y + (h >>> 8) % 60;
    if (k % 2) { b.ell(x + 2, y + 1.5, 2.5, 1.6, C.pathD); b.rect(x + 1, y, 2, 1, C.pathL); } else b.rect(x, y, 3, 1, C.pathL);
  }
}

function stone(b, X, Y, tx, ty) {
  b.rect(X, Y, T, T, C.stoneD);
  const off = ty % 2 ? 16 : 0;
  for (let r = 0; r < 2; r++) {
    for (let k = -1; k < 2; k++) {
      const x0 = X + k * 32 + off + (r ? 16 : 0), y0 = Y + r * 32;
      const x = Math.max(X, x0 + 1), x1 = Math.min(X + T, x0 + 31);
      if (x1 <= x) continue;
      b.rect(x, y0 + 1, x1 - x, 30, C.stone);
      b.rect(x, y0 + 1, x1 - x, 2, C.stoneL);
      b.rect(x, y0 + 28, x1 - x, 3, tone(C.stone, 0.9));
    }
  }
}

function wall(b, X, Y, tx, ty) {
  b.rect(X, Y, T, T, C.wallD);
  for (let r = 0; r < 4; r++) {
    const off = (r + tx) % 2 ? 12 : 28;
    for (let k = -1; k < 3; k++) {
      const x0 = X + off + k * 32;
      const x = Math.max(X, x0 + 1), x1 = Math.min(X + T, x0 + 31);
      if (x1 <= x) continue;
      b.rect(x, Y + r * 16 + 1, x1 - x, 13, C.wall);
      b.rect(x, Y + r * 16 + 1, x1 - x, 2, C.wallL);
    }
  }
  if (hash(tx, ty, 3) % 3 === 0) { b.ell(X + 18, Y + 3, 12, 5, C.moss); b.ell(X + 14, Y + 2, 6, 2, C.mossL); }
}

function water(b, X, Y, spring) {
  b.rect(X, Y, T, T, spring ? C.spring : C.water);
  for (let y = 0; y < T; y += 16) b.rect(X, Y + y + 10, T, 2, spring ? tone(C.spring, 0.92) : C.waterD);
}

function baseTile(b, ch, tx, ty) {
  const X = tx * T, Y = ty * T;
  switch (ch) {
    case ':': path(b, X, Y, tx, ty); break;
    case '_': stone(b, X, Y, tx, ty); break;
    case 'x': wall(b, X, Y, tx, ty); break;
    case '~': case '=': water(b, X, Y, false); break;
    case 'S': water(b, X, Y, true); break;
    default: grass(b, X, Y, tx, ty);
  }
}

// 木：幹の暗い下地に、葉のかたまりをいくつか重ねる（となりのマスに少しはみ出して森がつながって見えるように）
function tree(b, X, Y, tx, ty) {
  b.rect(X, Y, T, T, C.tree);
  const j = hash(tx, ty, 1);
  const cx = X + 32 + (j % 7) - 3, cy = Y + 28;
  b.ell(cx, cy + 4, 35, 33, C.canopyD);
  const blobs = [[-14, -8, 16], [12, -10, 17], [0, 6, 20], [-16, 10, 13], [16, 10, 14], [0, -16, 13]];
  blobs.forEach(([dx, dy, r], i) => {
    b.ell(cx + dx, cy + dy, r, r * 0.9, C.canopy, null, { at: 0.5, dark: C.canopyD, light: C.canopyL, spot: 0.18 });
    const hx = cx + dx - r * 0.35, hy = cy + dy - r * 0.4;
    b.ell(hx, hy, r * 0.3, r * 0.22, C.canopyLL);
    if ((j >> i) & 1) b.rect(Math.round(hx - 1), Math.round(hy - 1), 2, 1, '#8ac06a');
  });
}

function flowers(b, X, Y, tx, ty) {
  for (let k = 0; k < 3; k++) {
    const h = hash(tx, ty, k + 20);
    const fx = X + 8 + h % 46, fy = Y + 8 + (h >>> 8) % 46;
    const col = ['#f2d16b', '#e98ab0', '#f4f1e6'][k];
    b.rect(fx + 2, fy + 5, 1, 5, C.grassD);
    [[0, -2], [2, 0], [0, 2], [-2, 0]].forEach(([dx, dy]) => b.ell(fx + 2.5 + dx, fy + 2.5 + dy, 1.8, 1.8, col));
    b.rect(fx + 2, fy + 2, 1, 1, '#c0703a');
    b.set(fx + 1, fy, tone(col, 1.15));
  }
}

function tallGrass(b, X, Y, tx, ty) {
  for (let k = 0; k < 9; k++) {
    const h = hash(tx, ty, k + 30);
    const bx = X + 4 + h % 52, by = Y + 22 + (h >>> 8) % 30;
    const c = k % 2 ? '#2a5628' : '#64a650';
    b.line(bx, by + 14, bx - 3, by, c, 2);
    b.line(bx + 3, by + 14, bx + 4, by - 2, k % 2 ? '#64a650' : '#4a8a3c', 2);
    b.line(bx + 6, by + 14, bx + 10, by + 3, '#27502a', 2);
  }
}

function rock(b, X, Y) {
  b.ell(X + 32, Y + 46, 26, 10, tone(C.grass, 0.7));
  b.ell(X + 32, Y + 32, 27, 24, C.rock, null, { at: 0.45, dark: C.rockD, light: C.rockL, spot: 0.12 });
  b.line(X + 22, Y + 36, X + 32, Y + 42, C.rockD, 2);
  b.line(X + 36, Y + 22, X + 44, Y + 30, C.rockD, 2);
  b.outline(0.5);
}

function bridge(b, X, Y) {
  b.rect(X, Y + 4, T, 56, C.wood);
  for (let k = 0; k < 4; k++) {
    b.rect(X + k * 16, Y + 4, 2, 56, C.woodD);
    b.rect(X + k * 16 + 2, Y + 4, 2, 56, C.woodL);
    b.rect(X + k * 16 + 8, Y + 14 + (k % 2) * 20, 2, 2, C.woodD);
  }
  b.rect(X, Y + 4, T, 3, C.woodL);
  b.rect(X, Y + 56, T, 4, C.woodD);
}

// 石の灯籠：火袋の窓が灯っているかどうかで色を変える
function lantern(b, X, Y, lit) {
  b.ell(X + 32, Y + 58, 20, 5, tone(C.grass, 0.7));
  b.rect(X + 18, Y + 48, 28, 10, C.stoneD);
  b.rect(X + 18, Y + 48, 28, 2, C.stoneL);
  b.rect(X + 26, Y + 32, 12, 16, C.stone);
  b.rect(X + 26, Y + 32, 3, 16, C.stoneL);
  b.rect(X + 14, Y + 16, 36, 18, C.stone);
  b.rect(X + 14, Y + 16, 36, 2, C.stoneL);
  b.rect(X + 20, Y + 20, 24, 11, lit ? C.flame : '#2e2d34');
  if (lit) { b.rect(X + 26, Y + 22, 12, 7, '#fff0c0'); b.rect(X + 30, Y + 23, 4, 4, '#ffffff'); }
  b.rect(X + 31, Y + 20, 2, 11, C.stoneD);
  b.poly([X + 6, Y + 16, X + 58, Y + 16, X + 48, Y + 6, X + 16, Y + 6], C.stoneD);
  b.rect(X + 16, Y + 6, 32, 2, C.stoneL);
  b.ell(X + 32, Y + 4, 5, 4, C.stoneD);
  b.outline(0.45);
}

function chest(b, X, Y, open) {
  b.ell(X + 32, Y + 54, 24, 5, tone(C.grass, 0.7));
  b.rect(X + 8, Y + 26, 48, 28, open ? C.woodD : C.wood);
  for (let k = 1; k < 4; k++) b.rect(X + 8, Y + 26 + k * 7, 48, 1, C.woodD);
  b.rect(X + 8, Y + 36, 48, 4, C.gold);
  b.rect(X + 8, Y + 26, 4, 28, C.gold); b.rect(X + 52, Y + 26, 4, 28, C.gold);
  if (open) {
    b.rect(X + 8, Y + 8, 48, 16, C.woodL);
    b.rect(X + 12, Y + 24, 40, 6, '#2a1a0e');
    b.rect(X + 22, Y + 25, 20, 3, '#ffe9a0');
  } else {
    b.poly([X + 8, Y + 26, X + 56, Y + 26, X + 52, Y + 14, X + 12, Y + 14], C.woodL);
    b.rect(X + 12, Y + 14, 40, 2, tone(C.woodL, 1.15));
    b.rect(X + 28, Y + 32, 8, 10, C.gold);
    b.rect(X + 31, Y + 36, 2, 3, C.woodD);
  }
  b.outline(0.45);
}

function thorns(b, X, Y, tx, ty) {
  b.rect(X, Y, T, T, C.thorn);
  for (let k = 0; k < 7; k++) {
    const h = hash(tx, ty, k + 40);
    const x = X + h % 56, y = Y + (h >>> 8) % 56;
    b.line(x, y, x + 10, y + 6, C.thornL, 2);
    b.line(x + 4, y + 8, x + 8, y + 2, C.thornL, 2);
    b.poly([x + 5, y + 2, x + 7, y - 3, x + 8, y + 2], C.thornT);
    b.poly([x + 11, y + 6, x + 15, y + 4, x + 12, y + 8], C.thornT);
  }
}

function decoTile(b, ch, tx, ty, view) {
  const X = tx * T, Y = ty * T;
  // 小物は別の点の並びで描いてから重ねる（縁取りを小物だけに付けるため）
  const solo = (fn) => { const s = new Bmp(T, T); fn(s); b.blit(s, X, Y); };
  switch (ch) {
    case '#': tree(b, X, Y, tx, ty); break;
    case '*': flowers(b, X, Y, tx, ty); break;
    case '"': tallGrass(b, X, Y, tx, ty); break;
    case 'o': solo((s) => rock(s, 0, 0)); break;
    case '=': bridge(b, X, Y); break;
    case 'L': solo((s) => lantern(s, 0, 0, view.lit)); break;
    case 'C': solo((s) => chest(s, 0, 0, view.opened)); break;
    case 'G': if (view.allLit) stone(b, X, Y, tx, ty); else thorns(b, X, Y, tx, ty); break;
  }
}

// 部屋の動かない部分を 1 枚の点の並びにする。rows は部屋の地形の文字列
function room(rows, view) {
  const H = rows.length, W = rows[0].length;
  const b = new Bmp(W * T, H * T);
  for (let ty = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++) {
    const ch = rows[ty][tx];
    baseTile(b, ch === 'o' || ch === 'L' || ch === 'C' || ch === '*' || ch === '"' ? '.' : ch, tx, ty);
  }
  for (let ty = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++) decoTile(b, rows[ty][tx], tx, ty, view);
  return b;
}

/* ---------- 敵 ----------
   どれも中心 (w/2, h - foot) を足もとにして描く。state で姿を変える */

function eyes(b, x, y, gap, col, big) {
  const r = big ? 3 : 2.4;
  [x - gap, x + gap].forEach((ex) => {
    b.ell(ex, y, r, r + 0.6, '#ffffff');
    b.ell(ex + 0.6, y + 0.8, r * 0.55, r * 0.7, col || C.ink);
    b.set(Math.round(ex - 1), Math.round(y - 1.5), '#ffffff');
  });
}

const ENEMY = {
  // 苔の玉：ぷるぷる弾む
  koke(st) {
    const b = new Bmp(64, 56);
    const sq = st.sq || 0;
    b.ell(32, 36 + sq, 24 + sq, 18 - sq, '#4f9a3c', null, { at: 0.5, dark: '#2f6a2a', light: '#8fd06a', spot: 0.08 });
    for (let k = 0; k < 6; k++) b.ell(16 + k * 6.5, 21 + sq + Math.abs(k - 2.5) * 1.6, 4, 3, k % 2 ? '#8fd06a' : '#a6e07a');
    b.rect(30, 14 + sq, 2, 6, '#3a6a2a'); b.ell(33, 13 + sq, 4, 2.5, '#6ab04a');
    eyes(b, 32, 36 + sq, 8);
    b.rect(30, 44 + sq, 5, 1, '#2a4a20');
    b.outline(0.45);
    return b;
  },
  // 栗のとげ：構えると赤くなり、目が赤く光る
  toge(st) {
    const b = new Bmp(64, 56);
    const body = st.aim ? '#b34a2a' : '#7a4a2a';
    for (let k = -1; k <= 1; k++) { b.rect(4, 32 + k * 9, 8, 3, '#3a2414'); b.rect(52, 32 + k * 9, 8, 3, '#3a2414'); }
    for (let k = -3; k <= 3; k++) b.poly([28 + k * 6, 16, 32 + k * 6, 2 + Math.abs(k) * 3, 34 + k * 6, 16], '#e6d6b2');
    b.ell(32, 32, 22, 20, body, null, { at: 0.5, dark: tone(body, 0.7), light: tone(body, 1.3), spot: 0.06 });
    b.rect(12, 26, 40, 3, '#4a2c18', 'on');
    eyes(b, 32, 38, 8, st.aim ? '#ff3a2a' : C.ink);
    b.outline(0.45);
    return b;
  },
  // 茸：胞子をふくときに笠がふくらむ
  kinoko(st) {
    const b = new Bmp(72, 60);
    const p = st.puff || 0;
    b.ell(36, 44, 12, 13, '#e8dcc0', null, { at: 0.6, dark: '#c8bc9c' });
    b.ell(36, 24, 26 + p * 3, 18 + p, '#2f8f8a', null, { at: 0.45, dark: '#246e6a', light: '#4ab0a8', spot: 0.08 });
    b.rect(8 - p * 3, 30, 56 + p * 6, 4, '#246e6a', 'on');
    b.ell(26, 16, 5, 4, '#bff0e6'); b.ell(44, 20, 4, 3, '#bff0e6'); b.ell(36, 10, 3, 2, '#bff0e6');
    eyes(b, 36, 44, 6);
    b.outline(0.45);
    return b;
  },
  // 狐火の獣：低く構えてから跳ぶ。dir は向き
  kitsune(st) {
    const b = new Bmp(72, 60);
    const low = st.crouch ? 6 : 0;
    const body = '#3a2a55';
    b.poly([4, 30 + low, 18, 22 + low, 26, 30 + low, 16, 40 + low], '#4d3a70');
    b.ell(8, 24 + low, 6, 7, '#d9c7f2');
    b.ell(34, 38 + low, 18, 14, body, null, { at: 0.5, dark: tone(body, 0.75), light: tone(body, 1.4), spot: 0.06 });
    b.ell(50, 28 + low, 12, 11, body, null, { at: 0.5, dark: tone(body, 0.75), light: tone(body, 1.4), spot: 0.06 });
    b.poly([42, 22 + low, 44, 8 + low, 50, 20 + low], body); b.poly([52, 20 + low, 58, 8 + low, 60, 22 + low], body);
    b.poly([44, 19 + low, 45, 12 + low, 48, 19 + low], '#ff9ad8');
    b.ell(58, 32 + low, 4, 3, tone(body, 1.4));
    b.rect(52, 26 + low, 5, 3, st.glow ? '#ff6ad5' : '#ffd0f0');
    b.rect(24, 48 + low, 5, 6 - low / 2, tone(body, 0.8)); b.rect(40, 48 + low, 5, 6 - low / 2, tone(body, 0.8));
    b.outline(0.45);
    return st.dir === 'l' ? b.flipX() : b;
  },
};

// ボス：森の主（古い木）。足もとの点は (88, 120)。疲れている間は目の火が細く暗くなり、口を開けて種を吐く
function boss(st) {
  const b = new Bmp(176, 216);
  const X = 88, Y = 120;
  const bark = '#5a3d28';
  b.poly([X - 76, Y - 30, X - 52, Y - 34, X - 50, Y - 26, X - 72, Y - 22], '#4a3220');
  b.poly([X + 52, Y - 40, X + 82, Y - 48, X + 82, Y - 40, X + 54, Y - 32], '#4a3220');
  b.ell(X - 74, Y - 40, 18, 16, C.canopy, null, { at: 0.5, dark: C.canopyD, light: C.canopyL, spot: 0.12 });
  b.ell(X + 76, Y - 54, 20, 18, C.canopy, null, { at: 0.5, dark: C.canopyD, light: C.canopyL, spot: 0.12 });
  b.poly([X - 72, Y - 64, X + 72, Y - 64, X + 80, Y + 72, X - 80, Y + 72], bark);
  b.ell(X, Y + 20, 80, 56, bark, 'under');
  for (let k = 0; k < 7; k++) b.line(X - 60 + k * 20, Y - 56 + (k % 2) * 16, X - 62 + k * 20, Y + 64, '#3e2a1c', 3);
  // 幹の右側を暗く、左に光の筋。こぶを 2 つ
  b.poly([X + 40, Y - 64, X + 72, Y - 64, X + 80, Y + 72, X + 46, Y + 72], '#4a3020', 'on');
  b.rect(X - 66, Y - 60, 6, 128, '#6e4c32', 'on');
  b.ell(X - 46, Y + 44, 9, 7, '#3e2a1c'); b.ell(X - 46, Y + 43, 5, 4, '#5a3d28');
  b.ell(X + 52, Y - 36, 7, 6, '#3e2a1c');
  // 頭の葉：いくつかのかたまりを重ねる
  [[-34, -78, 30], [30, -80, 30], [0, -92, 32], [-2, -70, 36]].forEach(([dx, dy, r]) => {
    b.ell(X + dx, Y + dy, r, r * 0.62, '#2f6a33', null, { at: 0.5, dark: '#21502a', light: '#4a8a42', spot: 0.12 });
  });
  b.ell(X - 22, Y - 100, 12, 6, '#5d9a52'); b.ell(X + 26, Y - 92, 9, 5, '#5d9a52');
  const tired = st.tired;
  const glow = tired ? '#4a6ab0' : st.blink ? '#ffb347' : '#ffd27a';
  b.ell(X - 28, Y - 10, 16, 13, '#1a110a'); b.ell(X + 28, Y - 10, 16, 13, '#1a110a');
  if (tired) { b.rect(X - 38, Y - 8, 20, 3, glow); b.rect(X + 18, Y - 8, 20, 3, glow); }
  else { b.ell(X - 28, Y - 12, 8, 7, glow); b.ell(X + 28, Y - 12, 8, 7, glow); b.ell(X - 30, Y - 14, 3, 2, '#fff6d0'); b.ell(X + 26, Y - 14, 3, 2, '#fff6d0'); }
  const open = st.open ? 16 : 7;
  b.ell(X, Y + 24, 26, open, '#1a110a');
  for (let k = -2; k <= 2; k++) b.poly([X + k * 9 - 3, Y + 24 - open + 1, X + k * 9 + 3, Y + 24 - open + 1, X + k * 9, Y + 24 - open + 6], '#d8c8a0');
  if (tired) { b.ell(X - 8, Y - 72, 4, 4, '#9fd0ff'); b.ell(X + 8, Y - 80, 3, 3, '#9fd0ff'); }
  b.outline(0.45);
  return b;
}

// 白くひらめかせた写し（攻撃が当たったとき）
function flash(src) {
  const b = new Bmp(src.w, src.h);
  for (let i = 0; i < src.d.length; i++) if (src.d[i] !== PX.EMPTY) b.d[i] = 0xffffff;
  return b;
}

return { T, C, room, ENEMY, boss, flash };
});
