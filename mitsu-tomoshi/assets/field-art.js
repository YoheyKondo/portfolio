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

const BASE = {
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

/* エリアごとの色。文字の意味は同じで、絵の色と形だけを変える。
   沼：くすんだ苔の地面、沼の水、垂れ苔の木。山：灰の地面、溶岩（~）、木の代わりに黒い岩の柱（spire） */
const THEMES = {
  mori: BASE,
  numa: Object.assign({}, BASE, {
    grass: '#4d5c3a', grassD: '#3b4a2d', grassL: '#6c7b4c', grassLL: '#889a5c',
    path: '#6e5a3e', pathD: '#54442e', pathL: '#8a7452',
    tree: '#16241c', canopy: '#2e4a3c', canopyL: '#3e6250', canopyLL: '#5a806a', canopyD: '#1e3428', moss: '#7a8a5a',
    water: '#3a5446', waterL: '#6a8a74', waterD: '#2a4034',
    rock: '#6a6e62', rockL: '#8e927e', rockD: '#4a4e44',
    flower: ['#c8b0e0', '#e0e0a0', '#a0d0c8'], hang: true,
  }),
  yama: Object.assign({}, BASE, {
    grass: '#6a5a50', grassD: '#56483f', grassL: '#857468', grassLL: '#a08a78',
    path: '#4a3c36', pathD: '#3a2e2a', pathL: '#62524a',
    tree: '#2a2226', water: '#d8501e', waterL: '#ffb030', waterD: '#a8340e',
    rock: '#4a4248', rockL: '#6e646a', rockD: '#302a2e',
    flower: ['#ff9a40', '#ffd060', '#e05030'], spire: true, ash: true,
  }),
};
let C = BASE;
// 模様の散らし方を区画ごとに変える（同じ形の区画が同じ模様に見えないように、地図のマスの位置で決める）
let OX = 0, OY = 0;

/* ---------- 地形 ---------- */

// 草地：短い草の葉を散らす
function grass(b, X, Y, tx, ty) {
  b.rect(X, Y, T, T, C.grass);
  if (C.ash) {
    // 灰の地面：小石とひび
    for (let k = 0; k < 18; k++) {
      const h = hash(tx + OX, ty + OY, k);
      const x = X + h % 60, y = Y + (h >>> 8) % 60;
      if (k % 3) b.ell(x + 1.5, y + 1, 1.8, 1.2, k % 2 ? C.grassD : C.grassL);
      else b.line(x, y, x + 5, y + 2, C.grassD, 1);
    }
    return;
  }
  for (let k = 0; k < 30; k++) {
    const h = hash(tx + OX, ty + OY, k);
    const x = X + h % 62, y = Y + 2 + (h >>> 8) % 60;
    const c = k % 3 === 0 ? C.grassD : k % 3 === 1 ? C.grassL : tone(C.grass, 0.9);
    b.rect(x, y, 1, 3, c);
    if (k % 3 === 1) b.set(x + 1, y + 1, C.grassD);
  }
  for (let k = 0; k < 3; k++) {
    const h = hash(tx + OX, ty + OY, k + 50);
    b.rect(X + h % 60, Y + (h >>> 8) % 60, 2, 2, C.grassLL);
  }
}

function path(b, X, Y, tx, ty) {
  b.rect(X, Y, T, T, C.path);
  for (let k = 0; k < 14; k++) {
    const h = hash(tx + OX, ty + OY, k + 9);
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
  if (hash(tx + OX, ty + OY, 3) % 3 === 0) { b.ell(X + 18, Y + 3, 12, 5, C.moss); b.ell(X + 14, Y + 2, 6, 2, C.mossL); }
}

function water(b, X, Y, spring, tx, ty) {
  b.rect(X, Y, T, T, spring ? C.spring : C.water);
  if (spring) { for (let y = 0; y < T; y += 16) b.rect(X, Y + y + 10, T, 1, tone(C.spring, 0.94)); return; }
  // 水面の濃淡（溶岩なら冷えて黒くなった塊）を散らす
  for (let k = 0; k < 6; k++) {
    const h = hash(tx + OX, ty + OY, k + 70);
    const x = X + h % 56, y = Y + (h >>> 8) % 56;
    if (C.spire) b.ell(x + 4, y + 3, 5, 3, C.waterD);
    else b.rect(x, y, 6 + (h >>> 16) % 8, 1, tone(C.water, k % 2 ? 0.9 : 1.08));
  }
}

function baseTile(b, ch, tx, ty, X, Y) {
  switch (ch) {
    case ':': path(b, X, Y, tx, ty); break;
    case '_': stone(b, X, Y, tx, ty); break;
    case 'x': wall(b, X, Y, tx, ty); break;
    case '~': case '=': water(b, X, Y, false, tx, ty); break;
    case 'S': water(b, X, Y, true, tx, ty); break;
    default: grass(b, X, Y, tx, ty);
  }
}

// 木：幹の暗い下地に、葉のかたまりをいくつか重ねる（となりのマスに少しはみ出して森がつながって見えるように）
function tree(b, X, Y, tx, ty) {
  b.rect(X, Y, T, T, C.tree);
  const j = hash(tx + OX, ty + OY, 1);
  if (C.spire) {
    // 黒い岩の柱を 2〜3 本
    const n = 2 + (j % 2);
    for (let k = 0; k < n; k++) {
      const x = X + 8 + ((j >> (k * 3)) % 40) + k * 6, top = Y + 4 + ((j >> (k * 2)) % 18);
      b.poly([x - 12, Y + 64, x - 4, top, x + 2, top - 4, x + 12, Y + 64], C.rock);
      b.poly([x + 2, top - 4, x + 12, Y + 64, x + 4, Y + 64], C.rockD);
      b.line(x - 3, top + 4, x - 7, Y + 58, C.rockL, 1);
    }
    if (j % 5 === 0) b.ell(X + 20, Y + 54, 6, 3, C.waterD);
    return;
  }
  const cx = X + 32 + (j % 7) - 3, cy = Y + 28;
  b.ell(cx, cy + 4, 35, 33, C.canopyD);
  const blobs = [[-14, -8, 16], [12, -10, 17], [0, 6, 20], [-16, 10, 13], [16, 10, 14], [0, -16, 13]];
  blobs.forEach(([dx, dy, r], i) => {
    b.ell(cx + dx, cy + dy, r, r * 0.9, C.canopy, null, { at: 0.5, dark: C.canopyD, light: C.canopyL, spot: 0.18 });
    const hx = cx + dx - r * 0.35, hy = cy + dy - r * 0.4;
    b.ell(hx, hy, r * 0.3, r * 0.22, C.canopyLL);
    if ((j >> i) & 1) b.rect(Math.round(hx - 1), Math.round(hy - 1), 2, 1, C.hang ? '#a8c0a0' : '#8ac06a');
  });
  if (C.hang) for (let k = 0; k < 4; k++) {
    // 垂れ下がる苔
    const x = X + 10 + ((j >> (k * 4)) % 44), y = Y + 30 + ((j >> k) % 12);
    b.line(x, y, x + 1, y + 14 + (k % 3) * 4, C.moss, 2);
  }
}

function flowers(b, X, Y, tx, ty) {
  for (let k = 0; k < 3; k++) {
    const h = hash(tx + OX, ty + OY, k + 20);
    const fx = X + 8 + h % 46, fy = Y + 8 + (h >>> 8) % 46;
    const col = (C.flower || ['#f2d16b', '#e98ab0', '#f4f1e6'])[k];
    b.rect(fx + 2, fy + 5, 1, 5, C.grassD);
    [[0, -2], [2, 0], [0, 2], [-2, 0]].forEach(([dx, dy]) => b.ell(fx + 2.5 + dx, fy + 2.5 + dy, 1.8, 1.8, col));
    b.rect(fx + 2, fy + 2, 1, 1, '#c0703a');
    b.set(fx + 1, fy, tone(col, 1.15));
  }
}

function tallGrass(b, X, Y, tx, ty) {
  for (let k = 0; k < 9; k++) {
    const h = hash(tx + OX, ty + OY, k + 30);
    const bx = X + 4 + h % 52, by = Y + 22 + (h >>> 8) % 30;
    const c = k % 2 ? tone(C.grass, 0.65) : tone(C.grassL, 1.05);
    b.line(bx, by + 14, bx - 3, by, c, 2);
    b.line(bx + 3, by + 14, bx + 4, by - 2, k % 2 ? tone(C.grassL, 1.05) : tone(C.grass, 1.1), 2);
    b.line(bx + 6, by + 14, bx + 10, by + 3, tone(C.grass, 0.6), 2);
    if (C.hang && k % 3 === 0) b.ell(bx + 1, by - 1, 1.5, 3, '#8a6a3a');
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
    const h = hash(tx + OX, ty + OY, k + 40);
    const x = X + h % 56, y = Y + (h >>> 8) % 56;
    b.line(x, y, x + 10, y + 6, C.thornL, 2);
    b.line(x + 4, y + 8, x + 8, y + 2, C.thornL, 2);
    b.poly([x + 5, y + 2, x + 7, y - 3, x + 8, y + 2], C.thornT);
    b.poly([x + 11, y + 6, x + 15, y + 4, x + 12, y + 8], C.thornT);
  }
}

// 封じの門：お札を貼った石の扉
function seal(b, X, Y) {
  b.rect(X, Y, T, T, C.wallD);
  b.rect(X + 2, Y + 2, 60, 60, C.wall);
  b.rect(X + 2, Y + 2, 60, 3, C.wallL);
  b.rect(X + 30, Y + 2, 4, 60, C.wallD);
  b.rect(X + 22, Y + 18, 20, 30, '#f2e6c8');
  b.rect(X + 22, Y + 18, 20, 3, '#c83a3a');
  b.line(X + 28, Y + 26, X + 36, Y + 26, '#c83a3a', 2);
  b.line(X + 32, Y + 24, X + 32, Y + 42, '#c83a3a', 2);
  b.line(X + 27, Y + 34, X + 37, Y + 40, '#c83a3a', 2);
}

function decoTile(b, ch, tx, ty, view, X, Y) {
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
    case 'G': if (view.gateG) stone(b, X, Y, tx, ty); else thorns(b, X, Y, tx, ty); break;
    case 'B': if (view.gateB) stone(b, X, Y, tx, ty); else seal(b, X, Y); break;
  }
}

/* 1 マスの絵。模様の散らし方は v（0〜VARIANTS-1）で決め、同じ字・同じ v・同じ様子なら同じ絵になる。
   区画は同じ絵のマスを並べて作る（描く側が 1 マスずつ覚えておき、Canvas の drawImage で並べる）。
   Why not 区画ごとに全部の点を塗る: 1 区画で 90 万点を塗ることになり、升をまたぐたびに画面が止まる */
const VARIANTS = 6;
const SOLO_BASE = 'oLC*"';
function variantAt(gx, gy) {
  return hash(gx, gy, 99) % VARIANTS;
}
// view は { lit 灯籠が灯ったか, opened 宝箱が開いたか, gateG 茨の門が開いたか, gateB 封じの門が開いたか }
function tile(ch, area, v, view) {
  C = THEMES[area] || BASE;
  OX = 0; OY = 0;
  const b = new Bmp(T, T);
  baseTile(b, SOLO_BASE.includes(ch) ? '.' : ch, v, 0, 0, 0);
  decoTile(b, ch, v, 0, view || {}, 0, 0);
  C = BASE;
  return b;
}
// マスの絵が様子によって変わるか（描く側が覚えておくときの名前に使う）
function tileKey(ch, area, v, view) {
  const st = ch === 'L' ? (view.lit ? 1 : 0) : ch === 'C' ? (view.opened ? 1 : 0) : ch === 'G' ? (view.gateG ? 1 : 0) : ch === 'B' ? (view.gateB ? 1 : 0) : 0;
  return area + ch + v + st;
}

// 区画の動かない部分を 1 枚の点の並びにする（テストと絵の確認用。画面では描く側が tile を並べる）。
// rows は区画の地形、area は色を決めるエリア、gx0, gy0 は区画の左上の地図のマス
function room(rows, view, area, gx0, gy0) {
  const H = rows.length, W = rows[0].length;
  const b = new Bmp(W * T, H * T);
  const memo = new Map();
  for (let ty = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++) {
    const ch = rows[ty][tx];
    const v = variantAt((gx0 || 0) + tx, (gy0 || 0) + ty);
    const key = tileKey(ch, area, v, view);
    if (!memo.has(key)) memo.set(key, tile(ch, area, v, view));
    b.blit(memo.get(key), tx * T, ty * T);
  }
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
  // 沼蛙：苔玉と同じく跳ねる。口の下がふくらむ
  kaeru(st) {
    const b = new Bmp(64, 56);
    const sq = st.sq || 0;
    const body = '#5a8a3a';
    b.ell(32, 38 + sq, 22 + sq, 15 - sq, body, null, { at: 0.5, dark: '#3a6224', light: '#8ab85a', spot: 0.08 });
    b.ell(32, 44 + sq, 12, 6, '#d8d0a0');
    b.ell(20, 26 + sq, 7, 7, body); b.ell(44, 26 + sq, 7, 7, body);
    b.ell(20, 26 + sq, 4, 4.5, '#f0e8a0'); b.ell(44, 26 + sq, 4, 4.5, '#f0e8a0');
    b.rect(19, 25 + sq, 3, 4, C.ink); b.rect(43, 25 + sq, 3, 4, C.ink);
    b.line(24, 40 + sq, 40, 40 + sq, '#2a4a1a', 1);
    for (const [x, y] of [[22, 34], [40, 32], [30, 30]]) b.ell(x, y + sq, 2, 1.5, '#3a6224');
    b.rect(12, 48 + sq, 8, 4, '#3a6224'); b.rect(44, 48 + sq, 8, 4, '#3a6224');
    b.outline(0.45);
    return b;
  },
  // 泥蛇：並ぶと突進する。構えると赤い舌を出す
  hebi(st) {
    const b = new Bmp(64, 56);
    const body = st.aim ? '#8a5a2a' : '#6a5a34';
    b.ell(20, 44, 14, 8, body, null, { at: 0.5, dark: tone(body, 0.7) });
    b.ell(38, 40, 13, 9, body, null, { at: 0.5, dark: tone(body, 0.7) });
    b.ell(40, 26, 12, 11, body, null, { at: 0.5, dark: tone(body, 0.7), light: tone(body, 1.3), spot: 0.08 });
    for (let k = 0; k < 5; k++) b.ell(14 + k * 7, 43 - (k > 2 ? 3 : 0), 2.5, 2, '#c8a85a', 'on');
    b.ell(36, 24, 3, 3, '#f0e0a0'); b.ell(46, 24, 3, 3, '#f0e0a0');
    b.rect(36, 23, 1, 3, C.ink); b.rect(46, 23, 1, 3, C.ink);
    if (st.aim) { b.line(41, 34, 41, 40, '#e03a4a', 1); b.set(40, 41, '#e03a4a'); b.set(42, 41, '#e03a4a'); }
    b.outline(0.45);
    return b;
  },
  // 鬼火：ゆらめく青白い火の玉。撃つ前に大きくなる
  hotaru(st) {
    const b = new Bmp(64, 56);
    const p = st.puff || 0;
    b.poly([32, 4 - p * 2, 44, 26, 20, 26], '#6ad0f0');
    b.ell(32, 32, 14 + p, 14 + p, '#4ab0e0', null, { at: 0.55, dark: '#2a80c0', light: '#c0f0ff', spot: 0.1 });
    b.ell(32, 33, 8, 8, '#d8f8ff');
    eyes(b, 32, 32, 5);
    b.outline(0.45);
    return b;
  },
  // 火鼠：回り込んで飛びかかる。尾の先が燃えている
  hinezumi(st) {
    const b = new Bmp(72, 60);
    const low = st.crouch ? 6 : 0;
    const body = '#a84a2a';
    b.line(8, 34 + low, 20, 40 + low, '#6a2a1a', 3);
    b.ell(8, 30 + low, 5, 6, st.glow ? '#ffb030' : '#ffd060'); b.ell(8, 32 + low, 3, 3, '#fff0a0');
    b.ell(34, 40 + low, 17, 12, body, null, { at: 0.5, dark: tone(body, 0.7), light: tone(body, 1.35), spot: 0.06 });
    b.ell(52, 32 + low, 11, 10, body, null, { at: 0.5, dark: tone(body, 0.7), light: tone(body, 1.35), spot: 0.06 });
    b.ell(48, 22 + low, 5, 5, body); b.ell(48, 22 + low, 2.5, 2.5, '#f0a090');
    b.ell(62, 34 + low, 3, 2.5, '#3a1a14');
    b.rect(54, 29 + low, 3, 3, '#ffe060');
    b.rect(26, 50 + low, 5, 5 - low / 2, tone(body, 0.75)); b.rect(42, 50 + low, 5, 5 - low / 2, tone(body, 0.75));
    b.outline(0.45);
    return st.dir === 'l' ? b.flipX() : b;
  },
  // 岩亀：並ぶと突進する。甲羅が岩で硬い
  iwakame(st) {
    const b = new Bmp(64, 56);
    const skin = st.aim ? '#9a6a4a' : '#7a6a5a';
    b.ell(32, 46, 10, 6, skin);
    b.rect(12, 44, 8, 8, skin); b.rect(44, 44, 8, 8, skin);
    b.ell(32, 12, 9, 7, skin);
    b.rect(28, 10, 2, 3, st.aim ? '#ff4a2a' : C.ink); b.rect(35, 10, 2, 3, st.aim ? '#ff4a2a' : C.ink);
    b.ell(32, 32, 22, 17, '#5a5258', null, { at: 0.5, dark: '#3a3438', light: '#7e7680', spot: 0.08 });
    for (const [x, y] of [[24, 28], [38, 26], [31, 38], [20, 36], [43, 36]]) { b.ell(x, y, 4, 3, '#4a4248'); b.set(x - 1, y - 1, '#8a8088'); }
    b.line(22, 30, 30, 34, '#ff7a30', 1, 'on');
    b.outline(0.45);
    return b;
  },
  // 火の粉：燃える小さな玉。撃つ前に大きくなる
  hibana(st) {
    const b = new Bmp(64, 56);
    const p = st.puff || 0;
    for (let k = 0; k < 5; k++) { const a = k * 1.26; b.poly([32 + Math.cos(a) * 10, 30 + Math.sin(a) * 10, 32 + Math.cos(a + 0.3) * (22 + p * 2), 30 + Math.sin(a + 0.3) * (22 + p * 2), 32 + Math.cos(a + 0.6) * 10, 30 + Math.sin(a + 0.6) * 10], '#ff8a20'); }
    b.ell(32, 30, 13 + p, 13 + p, '#ff6a1a', null, { at: 0.55, dark: '#c83a0a', light: '#ffd060', spot: 0.12 });
    b.ell(32, 31, 7, 7, '#ffe8a0');
    eyes(b, 32, 30, 5);
    b.outline(0.45);
    return b;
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

// 沼の主：大きな蛙。st.z は跳んでいる高さ（影はそのまま、体だけ浮く）。足もとの点は (88, 120)
function oogama(st) {
  const b = new Bmp(176, 216);
  const X = 88, Y = 120;
  const body = '#4a7a3a';
  const tired = st.tired;
  b.ell(X - 56, Y + 44, 20, 12, tone(body, 0.8)); b.ell(X + 56, Y + 44, 20, 12, tone(body, 0.8));
  b.ell(X, Y + 6, 76, 54, body, null, { at: 0.5, dark: '#30582a', light: '#6aa04a', spot: 0.1 });
  b.ell(X, Y + 30, 50, 26, '#d8cc98', null, { at: 0.6, dark: '#b8ac78' });
  for (const [dx, dy, r] of [[-40, -20, 8], [30, -30, 10], [52, 0, 7], [-56, 8, 6], [10, -42, 6]]) b.ell(X + dx, Y + dy, r, r * 0.8, '#30582a');
  // 目：疲れていると半分閉じる
  for (const dx of [-36, 36]) {
    b.ell(X + dx, Y - 44, 18, 18, body, null, { at: 0.5, dark: '#30582a' });
    b.ell(X + dx, Y - 44, 12, tired ? 4 : 12, '#f0d860');
    b.rect(X + dx - 3, Y - (tired ? 46 : 52), 6, tired ? 4 : 16, '#1a1408');
  }
  const open = st.open ? 18 : 4;
  b.ell(X, Y + 12, 50, open, '#5a1a1a');
  if (st.open) b.ell(X, Y + 18, 20, 8, '#e06070');
  b.line(X - 50, Y + 12, X + 50, Y + 12, '#1e3a18', 2);
  if (tired) { b.ell(X - 8, Y - 70, 4, 4, '#9fd0ff'); b.ell(X + 8, Y - 78, 3, 3, '#9fd0ff'); }
  b.outline(0.45);
  return b;
}

// 火の主：岩の体に溶岩のひびが走る竜の頭。疲れると火が弱まる。足もとの点は (88, 120)
function enryu(st) {
  const b = new Bmp(176, 216);
  const X = 88, Y = 120;
  const tired = st.tired;
  const lava = tired ? '#a84a2a' : st.blink ? '#ff9a30' : '#ffc040';
  // 角
  b.poly([X - 50, Y - 60, X - 74, Y - 108, X - 36, Y - 72], '#3a3036');
  b.poly([X + 50, Y - 60, X + 74, Y - 108, X + 36, Y - 72], '#3a3036');
  b.ell(X, Y - 20, 66, 62, '#4a3e44', null, { at: 0.5, dark: '#2e262a', light: '#6a5e64', spot: 0.1 });
  b.poly([X - 60, Y + 10, X + 60, Y + 10, X + 44, Y + 64, X - 44, Y + 64], '#3e3438');
  // 溶岩のひび
  for (const [x0, y0, x1, y1] of [[-40, -50, -20, -10], [-20, -10, -30, 30], [30, -56, 18, -20], [18, -20, 34, 20], [0, 20, -6, 56], [44, 0, 52, 40]]) b.line(X + x0, Y + y0, X + x1, Y + y1, lava, 2, 'on');
  for (const dx of [-30, 30]) {
    b.ell(X + dx, Y - 22, 15, 10, '#1a1214');
    if (tired) b.rect(X + dx - 10, Y - 21, 20, 3, '#6a4a9a');
    else { b.ell(X + dx, Y - 22, 8, 6, lava); b.ell(X + dx - 2, Y - 24, 3, 2, '#fff0c0'); }
  }
  const open = st.open ? 16 : 6;
  b.ell(X, Y + 30, 34, open, '#1a0a06');
  if (st.open) b.ell(X, Y + 32, 22, open - 6, lava);
  for (let k = -3; k <= 3; k++) b.poly([X + k * 9 - 3, Y + 30 - open + 1, X + k * 9 + 3, Y + 30 - open + 1, X + k * 9, Y + 30 - open + 7], '#e8dcc8');
  b.outline(0.45);
  return b;
}

const BOSS_ART = { nushi: boss, oogama, enryu };

// 白くひらめかせた写し（攻撃が当たったとき）
function flash(src) {
  const b = new Bmp(src.w, src.h);
  for (let i = 0; i < src.d.length; i++) if (src.d[i] !== PX.EMPTY) b.d[i] = 0xffffff;
  return b;
}

return { T, C: BASE, THEMES, VARIANTS, variantAt, tile, tileKey, room, ENEMY, boss, BOSS_ART, flash };
});
