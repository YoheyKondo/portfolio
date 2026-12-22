/* ミツトモシ：ヨルカケ（../yoru-kake/）と同じ絵柄の主人公・敵・飛び道具。
   主人公はヨルカケの 10 人の絵（本人が描いたキャラ設定シートから切り出した横向きのこま）をそのまま使い、
   敵と飛び道具はヨルカケの pixel.js・enemies.js が点で塗る絵を、敵ごとに色相を回して使い分ける。
   絵のファイルと点の並びはヨルカケの物を読む（同じ絵を 2 か所に置かない）。どのこま・どの色を使うかの決まりは、
   画面に触らない関数にしてある（テストのため）。
   ブラウザでは window.MAYoruArt、Node では module.exports として使う
   Why not 見下ろしの上向き・下向きの絵を描き足す: 本人の絵から離れた絵になる（コードでの描き直しは何度も原画に届かなかった）。
     上下に歩くときも、最後に左右へ歩いた向きの横向きの絵で描く */
(function (root, factory) {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  const Y = node
    ? { Heroes: require('../../yoru-kake/assets/heroes.js'), Pixel: require('../../yoru-kake/assets/pixel.js'), Enemies: null }
    : root.Yoru;
  if (node) { Y.Enemies = require('../../yoru-kake/assets/enemies.js'); module.exports = factory(Y); }
  else root.MAYoruArt = factory(Y);
})(typeof self !== 'undefined' ? self : this, function (Y) {
'use strict';

const SPRITES = Y.Heroes.SPRITES;
const BASE = '../yoru-kake/';
const LINE = '#2a1838';
// 画面の Canvas はゲームの座標の 4 倍。ヨルカケの絵の 1 点を Canvas の 2 点で描く（ゲームの座標では半分の大きさ）
const HERO_SCALE = 2;

/* ---------- 主人公 ---------- */

// 歩くこまの並び（ヨルカケと同じ）と、進んだ距離何画素ごとに次のこまにするか
const WALK = ['idleB', 'walk', 'run', 'walk'];
const WALK_STEP = 8;
// 飛び道具を撃つ攻撃（構えのこまで描く）
const SHOOT = ['jutsu', 'yumi', 'bume', 'mizu', 'hono'];
// 溜め攻撃で、輪や波を出す物（ヨルカケの必殺のこま sk2）。ほかの溜めは大技のこま fin
const FIELD = ['jutsu2', 'fude2', 'hono2', 'bume2', 'yumi2', 'mizu2'];

// 主人公の様子から、使うこまの名前を決める
function heroFrame(p, t) {
  if (p.down) return 'ko';
  if (p.hurt > 0) return 'hurtS';
  if (p.dash > 0 && !p.atk) return 'dash';
  if (p.atk > 0 && p.atkKind) {
    const k = p.atkKind;
    if (k.endsWith('2')) {
      if (k === 'kaku2') return ['atk1', 'atk2', 'atk3', 'fin'][Math.min(3, Math.floor(p.atkFrame / 5))];
      return FIELD.includes(k) ? 'sk2' : 'fin';
    }
    if (SHOOT.includes(k)) return 'sk1';
    return ['atk1', 'atk2', 'atk3'][(p.atkId || 0) % 3];
  }
  if (p.walk > 0) return WALK[Math.floor(p.walk / WALK_STEP) % WALK.length];
  return Math.floor(t / 36) % 2 ? 'idleB' : 'idleA';
}

// こまを描く長方形（ゲームの座標）。足もと（こまの足の y）を footY に、頭の中心を x に合わせる。左向きは左右反転した絵の座標
function heroRect(hero, frame, face, x, footY) {
  const [, , w, h, hx, fy] = SPRITES[hero].frames[frame];
  const k = HERO_SCALE / 4;
  const ax = face === 'l' ? w - hx : hx;
  return { x: x - ax * k, y: footY - fy * k, w: w * k, h: h * k };
}

/* ---------- 敵 ---------- */

// 敵ごとの絵（ヨルカケの 4 種）と、回す色相（度）。s は鮮やかさの倍率。scale は 1 点を Canvas の何点で描くか
const ENEMY_LOOK = {
  // 元の絵は紫（色相およそ 275 度）。沼の敵は藍緑、山の敵は赤みに回す
  koke: { pic: 'slime', hue: 0 },
  kaeru: { pic: 'slime', hue: -100 },
  toge: { pic: 'plush', hue: 0 },
  hebi: { pic: 'plush', hue: -110, s: 0.8 },
  iwakame: { pic: 'plush', hue: -50, s: 0.25 },
  kinoko: { pic: 'ghost', hue: 0 },
  hotaru: { pic: 'ghost', hue: -60 },
  hibana: { pic: 'ghost', hue: 100 },
  kitsune: { pic: 'bat', hue: 0 },
  hinezumi: { pic: 'bat', hue: 100 },
  // ボス：同じ絵を大きく。森の主は熊のぬいぐるみ、沼の主は大きなぷにゅ、火の主は灯りを持つ大きなおばけ
  nushi: { pic: 'plush', hue: 0, scale: 5 },
  oogama: { pic: 'slime', hue: -100, scale: 6 },
  enryu: { pic: 'ghost', hue: 100, scale: 5 },
};

// 敵の様子から、絵のこまを決める（ぷにゅ: 0 普通・1 縮む・2 伸びる / コウモリ・おばけ: 2 こま / ぬいぐるみ: 3 こま）
function enemyFrame(e, t, pic) {
  if (pic === 'slime') {
    if (e.st === 'hop' || e.st === 'jump') return (e.z || 0) > 2 ? 2 : 1;
    return Math.sin(t / 8 + (e.id || 0)) > 0.6 ? 1 : 0;
  }
  if (pic === 'plush') return e.st === 'rush' || e.st === 'roots' ? Math.floor(t / 4) % 3 : e.st === 'idle' ? 0 : Math.floor(t / 10) % 3;
  return Math.floor(t / (pic === 'bat' ? 6 : 14)) % 2;
}

// 色相を回す。輪郭・白・頬の桃色はそのまま残す（どの敵も同じ絵柄に見えるように）
const KEEP = new Set([LINE, '#ffffff', '#ff9ccf']);
function hex(r, g, b) { return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''); }
function recolor(img, hue, sat) {
  const out = { w: img.w, h: img.h, data: new Uint8ClampedArray(img.data) };
  if (!hue && (sat === undefined || sat === 1)) return out;
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3] || KEEP.has(hex(d[i], d[i + 1], d[i + 2]))) continue;
    const [h, s, l] = toHsl(d[i], d[i + 1], d[i + 2]);
    const [r, g, b] = toRgb((h + hue / 360 + 1) % 1, Math.min(1, s * (sat === undefined ? 1 : sat)), l);
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  return out;
}
// 当たったときの白い写し（形はそのまま、輪郭も白く）
function whiten(img) {
  const out = { w: img.w, h: img.h, data: new Uint8ClampedArray(img.data) };
  for (let i = 0; i < out.data.length; i += 4) if (out.data[i + 3]) { out.data[i] = 255; out.data[i + 1] = 255; out.data[i + 2] = 255; }
  return out;
}
function toHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function toRgb(h, s, l) {
  if (!s) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255));
}

// 敵の絵のこま（pixel.js の絵）。同じ物は 1 度だけ作る
const pics = {};
function enemyPics(type) {
  if (!pics[type]) {
    const look = ENEMY_LOOK[type];
    pics[type] = Y.Enemies[look.pic]().map((img) => recolor(img, look.hue, look.s));
  }
  return pics[type];
}

/* ---------- 飛び道具 ---------- */

// 主人公の飛び道具は、撃った主人公の得物の絵で描く（ヨルカケの技の弾と同じ絵）
const HERO_SHOT = { yuki: 'heart', kirara: 'star', shizuku: 'aqua', mao: 'batShot', honoka: 'fire', touka: 'tassel', rin: 'crystal', sumire: 'ink', suzu: 'bell', tsubaki: 'shard' };
// 敵の弾の絵と、回す色相
const ENEMY_SHOT = {
  spore: { pic: 'shard', hue: 0 },
  seed: { pic: 'shard', hue: -150, s: 0.6 },
  wisp: { pic: 'aqua', hue: 0 },
  ember: { pic: 'fire', hue: 0 },
  bubble: { pic: 'aqua', hue: -20, s: 0.5 },
};
function shotPic(sh, ownerHero) {
  if (sh.o >= 0 && ownerHero) return { pic: HERO_SHOT[ownerHero] || 'star', hue: 0 };
  return ENEMY_SHOT[sh.k] || { pic: 'shard', hue: 0 };
}
const shotCache = {};
function shotImage(look) {
  const key = look.pic + look.hue + (look.s || 1);
  if (!shotCache[key]) shotCache[key] = recolor(Y.Enemies[look.pic]()[0], look.hue, look.s);
  return shotCache[key];
}

/* ---------- ブラウザでの読み込み ---------- */
const images = {};
function load(onload) {
  if (typeof Image === 'undefined') return;
  for (const [id, s] of Object.entries(SPRITES)) {
    for (const key of ['img', 'talk']) {
      const im = new Image();
      im.onload = () => { images[id + key] = im; if (onload) onload(id, key); };
      im.src = BASE + s[key];
    }
  }
}
const ready = (hero) => !!images[hero + 'img'];
const talkImage = (hero) => images[hero + 'talk'] || null;

// こまを Canvas に切り出す（左向きは左右反転）。読み込み前は null
const frames = {};
function frameCanvas(hero, frame, face) {
  const im = images[hero + 'img'];
  if (!im) return null;
  const key = hero + frame + face;
  if (!frames[key]) {
    const [x, y, w, h] = SPRITES[hero].frames[frame];
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    if (face === 'l') { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(im, x, y, w, h, 0, 0, w, h);
    frames[key] = c;
  }
  return frames[key];
}

// pixel.js の絵を Canvas に（mirror で左右反転）
const canvases = new Map();
function pixCanvas(img, mirror) {
  const key = img;
  let pair = canvases.get(key);
  if (!pair) { pair = {}; canvases.set(key, pair); }
  const side = mirror ? 'l' : 'r';
  if (!pair[side]) {
    const src = mirror ? Y.Pixel.mirror(img) : img;
    const c = document.createElement('canvas'); c.width = src.w; c.height = src.h;
    const g = c.getContext('2d'); const d = g.createImageData(src.w, src.h); d.data.set(src.data); g.putImageData(d, 0, 0);
    pair[side] = c;
  }
  return pair[side];
}
const white = new Map();
function whiteOf(img) { if (!white.has(img)) white.set(img, whiten(img)); return white.get(img); }

return {
  SPRITES, HERO_SCALE, WALK, WALK_STEP, ENEMY_LOOK, HERO_SHOT, ENEMY_SHOT, LINE,
  heroFrame, heroRect, enemyFrame, enemyPics, recolor, whiten, shotPic, shotImage,
  load, ready, talkImage, frameCanvas, pixCanvas, whiteOf,
};
});
