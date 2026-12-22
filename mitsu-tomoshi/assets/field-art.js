/* ミツトモシ：地形のマスのドット絵（画面の 4 倍の細かさ、ヨルカケと同じ紫の夜の色）。
   地形は 1 マス 64 × 64 点の点の並びとして作り、art.js が Canvas に写して使う。敵とボスの絵は yoru-art.js。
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

// 夜の色（ヨルカケと同じ紫の夜）。地面と木は紫、灯籠と宝箱の金だけを明るく効かせる
const BASE = {
  grass: '#2e2650', grassD: '#231d40', grassL: '#3c3266', grassLL: '#5a4a8c',
  path: '#463a68', pathD: '#372c54', pathL: '#5a4c80',
  tree: '#120c22', canopy: '#2a2152', canopyL: '#3a2e6c', canopyLL: '#5c4a96', canopyD: '#1c1638',
  trunk: '#3a2644', trunkD: '#22142c',
  rock: '#5a5278', rockL: '#837aa6', rockD: '#3a3456',
  water: '#24356e', waterL: '#4a66b0', waterD: '#18244e',
  wood: '#5c3e64', woodD: '#3c2644', woodL: '#7c5a86',
  stone: '#5e5880', stoneD: '#443e62', stoneL: '#7e78a2',
  wall: '#3a3258', wallD: '#262040', wallL: '#4e466e', moss: '#3a5a74', mossL: '#567a94',
  spring: '#8ad8f0', springL: '#e0f6ff',
  thorn: '#2a1838', thornL: '#5b3a7e', thornT: '#dcb8f7',
  gold: '#ffe08a', flame: '#ffd27a', ink: '#2a1838',
  flower: ['#ffe08a', '#ff8fd0', '#e9dcff'], leaf: '#8a7ad0',
};

/* エリアごとの色。文字の意味は同じで、絵の色と形だけを変える。
   沼：藍色の地面と沼の水、垂れ苔の木。山：赤紫の灰の地面、溶岩（~）、木の代わりに黒い岩の柱（spire） */
const THEMES = {
  mori: BASE,
  numa: Object.assign({}, BASE, {
    grass: '#22304a', grassD: '#19243a', grassL: '#2e405e', grassLL: '#46607e',
    path: '#383452', pathD: '#2a2640', pathL: '#4a4668',
    tree: '#0e1424', canopy: '#1e2e4a', canopyL: '#2a4062', canopyLL: '#44608a', canopyD: '#142036', moss: '#3a6a76',
    water: '#1c3a4e', waterL: '#3c6a80', waterD: '#122a3a',
    rock: '#4a5470', rockL: '#6a7694', rockD: '#323a52',
    flower: ['#9ae4fa', '#dcb8f7', '#ffe08a'], leaf: '#9ab8c8', hang: true,
  }),
  yama: Object.assign({}, BASE, {
    grass: '#3a2840', grassD: '#2c1e32', grassL: '#4c3654', grassLL: '#664a6c',
    path: '#2c1e30', pathD: '#201624', pathL: '#3e2c44',
    tree: '#1a1020', water: '#d8501e', waterL: '#ffb030', waterD: '#a8340e',
    rock: '#3c2c44', rockL: '#5c4a66', rockD: '#24182c',
    flower: ['#ff9a40', '#ffe08a', '#d94a62'], spire: true, ash: true,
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
    if ((j >> i) & 1) b.rect(Math.round(hx - 1), Math.round(hy - 1), 2, 1, C.leaf);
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
    const col = C.flower[k];
    b.rect(fx + 2, fy + 5, 1, 5, C.grassD);
    [[0, -2], [2, 0], [0, 2], [-2, 0]].forEach(([dx, dy]) => b.ell(fx + 2.5 + dx, fy + 2.5 + dy, 1.8, 1.8, col));
    b.rect(fx + 2, fy + 2, 1, 1, '#fff3c4');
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
    if (C.hang && k % 3 === 0) b.ell(bx + 1, by - 1, 1.5, 3, '#6a6a9a');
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
  b.rect(X + 20, Y + 20, 24, 11, lit ? C.flame : '#241c38');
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
    b.rect(X + 12, Y + 24, 40, 6, '#1b1029');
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
  b.rect(X + 22, Y + 18, 20, 30, '#e9dcff');
  b.rect(X + 22, Y + 18, 20, 3, '#d94a62');
  b.line(X + 28, Y + 26, X + 36, Y + 26, '#d94a62', 2);
  b.line(X + 32, Y + 24, X + 32, Y + 42, '#d94a62', 2);
  b.line(X + 27, Y + 34, X + 37, Y + 40, '#d94a62', 2);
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

return { T, C: BASE, THEMES, VARIANTS, variantAt, tile, tileKey, room };
});
