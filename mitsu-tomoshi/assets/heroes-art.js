/* ミツトモシ：8 人の主人公のドット絵（2 頭身、画面の 4 倍の細かさ）。
   1 枚は横 64 × 縦 80 点で、画面では横 16 × 縦 20 の大きさに縮めて描く（当たり判定は絵と別で、今までどおり sim.js が決める）。
   向きは下（d）・上（u）・右（r）。左は右を左右反転して使う。こまは 0 立ち・1 と 2 歩き（左右の足を交互に上げる）。
   体の形は全員共通で、髪・顔・服・小物だけを主人公ごとに変える。
   ブラウザでは window.MAHeroArt、Node では module.exports として使う（テストと絵の確認のため）
   Why not 画像ファイル（PNG）を置く: このゲームは画像を持たずコードで描く作り。参考にもらった絵を写すのではなく描き直すので、
     形をコードで決めておけば、色や髪型を変えるのも 1 か所で済む */
(function (root, factory) {
  'use strict';
  const api = factory(root.MAPix || (typeof require === 'function' ? require('./pix.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MAHeroArt = api;
})(typeof self !== 'undefined' ? self : this, function (PX) {
'use strict';

const { Bmp, tone } = PX;
const SW = 64, SH = 80;

/* ---------- 主人公ごとの色と形 ----------
   hair: 髪型（short 短い / spiky 立った短髪 / bob 肩までのふくらんだ髪 / long 長い髪 / curly 長い巻き髪 / buns お団子）
   low: 下の服（pants ズボン / shorts 短パン / skirt 短いスカート / long 長いスカート / tunic 長い上着）
   sleeve: 袖（long 長袖 / short 半袖 / none 袖なし） */
const DEFS = {
  // 剣士：赤い短髪の少年、青い上着と金の帯、茶色の長靴
  ken: {
    hair: 'spiky', low: 'tunic', sleeve: 'long', boy: true,
    skin: '#f3c9a0', hairC: '#c4452c', eye: '#2a3a6a', top: '#3a6fc0', low2: '#2a4f8c', leg: '#2a3f6c', shoe: '#6a4228',
    belt: '#e6bf52',
  },
  // 槍使い：金色の短い髪、白い上衣に青い布を肩から垂らす
  yari: {
    hair: 'short', low: 'skirt', sleeve: 'none',
    skin: '#f6d6b8', hairC: '#e2b24a', eye: '#5a3a28', top: '#f4f2ec', low2: '#3a78d0', leg: '#f6d6b8', shoe: '#d8b070',
    drape: '#2f6fd0',
  },
  // 術師：茶色の長い巻き髪、桃色の羽織と淡い長いスカート
  jutsu: {
    hair: 'curly', low: 'long', sleeve: 'long',
    skin: '#f7d8c0', hairC: '#7a4a30', eye: '#5a3020', top: '#f2a0b4', low2: '#d9c6d6', leg: '#f7d8c0', shoe: '#e0c09a',
    inner: '#fbf3ee', ribbon: '#e0506a',
  },
  // ブーメラン使い：橙の長い髪に格子柄のベレー帽、黒い上着と橙の服、格子柄のスカート、黒い長靴
  bume: {
    hair: 'long', low: 'skirt', sleeve: 'long',
    skin: '#f6d2b4', hairC: '#d9762e', eye: '#6a3a20', top: '#26242c', low2: '#2a8a8a', leg: '#f6d2b4', shoe: '#2a2630',
    inner: '#f07a2a', plaid: '#3ab0b8', plaid2: '#f0c040', hat: '#c28a3a',
  },
  // 格闘家：茶色の短い髪（前髪で片目が隠れる）、白い T シャツと白い帯、黒い短パン、白い運動靴
  kaku: {
    hair: 'short', fringe: 'side', low: 'shorts', sleeve: 'short',
    skin: '#f3cfae', hairC: '#5a3a26', eye: '#3a2418', top: '#f6f6f4', low2: '#34343e', leg: '#f3cfae', shoe: '#f0f0f0',
    belt: '#ffffff',
  },
  // 弓使い：赤茶の長い髪、白い高い襟、黒い長いスカート
  yumi: {
    hair: 'long', low: 'long', sleeve: 'none',
    skin: '#f6d8c6', hairC: '#8a3a30', eye: '#4a2420', top: '#f6f6f4', low2: '#24222a', leg: '#24222a', shoe: '#1e1c22',
    lip: '#b03a48', sheer: '#3a3640',
  },
  // 爪使い：赤いリボンのお団子、黒と赤の服、赤い爪
  tsume: {
    hair: 'buns', low: 'skirt', sleeve: 'none',
    skin: '#f6d6c4', hairC: '#2e2226', eye: '#2a1a1e', top: '#a01e2e', low2: '#1e1a20', leg: '#f6d6c4', shoe: '#1e1a20',
    bow: '#d02a36', lip: '#c03a50',
  },
  // 鞭使い：黒い角飾りと波打つ黒髪、黒い上着、赤と黒の段のスカート
  muchi: {
    hair: 'bob', low: 'skirt', sleeve: 'long',
    skin: '#f4d4c2', hairC: '#2a2228', eye: '#2a1a20', top: '#26222a', low2: '#7a1a2a', leg: '#3a3036', shoe: '#1e1a20',
    horn: '#2e2a30', lip: '#a83a4a', tier: '#1e1a20',
  },
};

// 1 人分の色の組を作る（基本の色から暗い色・明るい色を出す）
function palette(d) {
  return {
    skin: d.skin, skinD: tone(d.skin, 0.86), blush: '#f29a9a',
    hair: d.hairC, hairD: tone(d.hairC, 0.72), hairL: tone(d.hairC, 1.35),
    eye: d.eye, eyeL: tone(d.eye, 1.9), lash: '#2a1a1e',
    top: d.top, topD: tone(d.top, 0.8), topL: tone(d.top, 1.12),
    low: d.low2, lowD: tone(d.low2, 0.75), lowL: tone(d.low2, 1.25),
    leg: d.leg, legD: tone(d.leg, 0.82),
    shoe: d.shoe, shoeD: tone(d.shoe, 0.7),
    mouth: d.lip || '#c0605a',
  };
}

/* ---------- 体（全員共通） ---------- */

// 足の上がり方：こま 1 は左足、こま 2 は右足を上げる
function lifts(frame) {
  return frame === 1 ? [2, 0] : frame === 2 ? [0, 2] : [0, 0];
}

function legsFront(b, d, P, frame) {
  const [la, ra] = lifts(frame);
  const legC = d.low === 'pants' || d.low === 'tunic' ? P.leg : P.leg;
  [[25, la], [35, ra]].forEach(([x, up], i) => {
    b.rect(x, 60, 5, 15 - up, legC);
    b.rect(x + (i ? 0 : 3), 60, 2, 15 - up, P.legD, 'on');
    // 靴：つま先を少し丸く、底を暗く
    b.rect(x - 1, 74 - up, 7, 4, P.shoe);
    b.rect(x - 1, 77 - up, 7, 1, P.shoeD);
    b.set(x - 1, 74 - up, null); b.set(x + 5, 74 - up, null);
    b.rect(x, 74 - up, 2, 1, tone(P.shoe, 1.25));
  });
}

function legsSide(b, d, P, frame) {
  // こま 0 は両足をそろえ、1・2 は前後に開く（奥の足は暗く）
  const far = frame === 0 ? [30, 0] : frame === 1 ? [26, 1] : [35, 1];
  const near = frame === 0 ? [32, 0] : frame === 1 ? [35, 0] : [27, 0];
  const leg = (x, dark, up) => {
    const c = dark ? P.legD : P.leg;
    b.line(31, 60, x + 2, 73 - up, c, 5);
    b.rect(x, 74 - up, 8, 4, dark ? P.shoeD : P.shoe);
    b.rect(x, 77 - up, 8, 1, tone(P.shoe, 0.55));
    b.set(x, 74 - up, null);
    b.rect(x + 4, 74 - up, 3, 1, tone(P.shoe, dark ? 0.9 : 1.25));
  };
  leg(far[0], true, far[1]);
  leg(near[0], false, near[1]);
}

function lowerFront(b, d, P) {
  switch (d.low) {
    case 'skirt':
      b.poly([22, 54, 42, 54, 48, 67, 16, 67], P.low);
      for (let x = 20; x <= 44; x += 4) b.line(x + (x - 32) * 0.12, 57, x + (x - 32) * 0.3, 66, P.lowD, 1, 'on');
      b.rect(16, 66, 32, 1, P.lowD, 'on');
      break;
    case 'long':
      b.poly([22, 54, 42, 54, 47, 75, 17, 75], P.low);
      for (let x = 22; x <= 42; x += 5) b.line(x + (x - 32) * 0.1, 58, x + (x - 32) * 0.45, 74, P.lowD, 1, 'on');
      b.rect(17, 74, 30, 1, P.lowD, 'on');
      break;
    case 'shorts':
      b.rect(22, 54, 20, 9, P.low);
      b.rect(30, 59, 4, 4, null);
      b.rect(22, 54, 20, 1, P.lowL, 'on');
      break;
    case 'pants':
      b.rect(22, 54, 20, 7, P.low);
      break;
    case 'tunic':
      b.poly([22, 52, 42, 52, 45, 64, 19, 64], P.top);
      b.rect(19, 63, 27, 1, P.topD, 'on');
      b.rect(31, 56, 2, 8, P.topD, 'on');
      break;
  }
}

function lowerSide(b, d, P) {
  switch (d.low) {
    case 'skirt':
      b.poly([25, 54, 39, 54, 44, 67, 21, 67], P.low);
      b.line(30, 57, 28, 66, P.lowD, 1, 'on'); b.line(36, 57, 38, 66, P.lowD, 1, 'on');
      b.rect(21, 66, 24, 1, P.lowD, 'on');
      break;
    case 'long':
      b.poly([25, 54, 39, 54, 44, 75, 21, 75], P.low);
      b.line(31, 58, 29, 74, P.lowD, 1, 'on'); b.line(37, 58, 40, 74, P.lowD, 1, 'on');
      break;
    case 'shorts':
      b.rect(26, 54, 13, 8, P.low);
      break;
    case 'pants':
      b.rect(26, 54, 13, 7, P.low);
      break;
    case 'tunic':
      b.poly([26, 52, 39, 52, 42, 64, 23, 64], P.top);
      b.rect(23, 63, 20, 1, P.topD, 'on');
      break;
  }
}

function torsoFront(b, d, P, back) {
  b.poly([23, 43, 41, 43, 43, 46, 42, 56, 22, 56, 21, 46], P.top);
  b.rect(37, 44, 6, 12, P.topD, 'on');
  // 腕：袖の長さで肌の見える所を変える
  const sleeveEnd = d.sleeve === 'long' ? 55 : d.sleeve === 'short' ? 49 : 45;
  [[16, 45], [43, 45]].forEach(([x, y], i) => {
    b.rect(x, y, 5, 11, P.skin);
    if (sleeveEnd > y) b.rect(x, y, 5, sleeveEnd - y, i ? P.topD : P.top);
    b.ell(x + 2.5, 57.5, 2.8, 2.6, P.skin);
    b.rect(x + (i ? 3 : 0), sleeveEnd, 2, 56 - sleeveEnd, P.skinD, 'on');
  });
  if (!back) b.rect(29, 43, 6, 2, P.skinD); // 首もと
}

function torsoSide(b, d, P, frame) {
  b.poly([27, 43, 38, 43, 40, 47, 39, 56, 26, 56, 25, 47], P.top);
  b.rect(26, 44, 3, 12, P.topD, 'on');
  // 手前の腕：歩くこまで前後に振る
  const sw = frame === 1 ? 3 : frame === 2 ? -3 : 0;
  const sleeveEnd = d.sleeve === 'long' ? 54 : d.sleeve === 'short' ? 49 : 45;
  b.line(31, 46, 31 + sw, 55, P.skin, 5);
  if (sleeveEnd > 45) b.line(31, 46, 31 + sw * ((sleeveEnd - 46) / 9), sleeveEnd, P.topL, 5);
  b.ell(31.5 + sw, 57, 2.6, 2.6, P.skin);
}

/* ---------- 顔 ---------- */

const EYE = [
  '.kkkkk.',
  'kkkkkkk',
  'kiwwiik',
  'kiwwppk',
  'kiippik',
  'kilppik',
  '.kilik.',
];
const EYE_SIDE = [
  'kkkkk',
  'kkkkk',
  'iwwik',
  'iwppk',
  'ippik',
  'ilppk',
  '.lik.',
];

function face(b, d, P, dir) {
  const pal = { k: P.lash, i: P.eye, p: tone(P.eye, 0.6), w: '#ffffff', l: P.eyeL };
  if (dir === 'd') {
    b.ell(32, 28, 14.5, 13.5, P.skin, null, { at: 0.82, dark: P.skinD });
    const hideL = d.fringe === 'side';
    if (!hideL) b.stamp(21, 26, EYE, pal);
    b.stamp(36, 26, EYE, pal, true);
    b.ell(22.5, 35.5, 2.6, 1.3, P.blush);
    b.ell(41.5, 35.5, 2.6, 1.3, P.blush);
    b.rect(31, 37, 3, 1, P.mouth);
    b.set(30, 36, tone(P.mouth, 0.8)); b.set(34, 36, tone(P.mouth, 0.8));
    b.set(32, 33, P.skinD);
  } else if (dir === 'r') {
    b.ell(33, 28, 13.5, 13.5, P.skin, null, { at: 0.82, dark: P.skinD });
    b.stamp(39, 26, EYE_SIDE, pal);
    b.ell(40.5, 35.5, 2.4, 1.3, P.blush);
    b.rect(42, 37, 2, 1, P.mouth);
  } else {
    b.ell(32, 28, 14.5, 13.5, P.skin);
  }
}

/* ---------- 髪 ---------- */

// 頭のてっぺんの丸い艶（天使の輪）
function shine(b, P, cx, y, half) {
  for (let x = cx - half; x <= cx + half; x++) {
    const yy = y + Math.round(((x - cx) / half) ** 2 * 2.5);
    b.set(x, yy, P.hairL, 'on');
    if (Math.abs(x - cx) < half - 2) b.set(x, yy + 1, P.hairL, 'on');
  }
}

// 前髪：ぎざぎざの毛先をおでこに下ろす。y0 毛先の高さ、gap 毛束の幅
function fringe(b, P, x0, x1, y0, gap, side) {
  const pts = [x0 - 1, y0 - 2, x0 + 1, 12, 24, 8, 40, 8, x1 - 1, 12, x1 + 1, y0 - 2];
  for (let x = x1; x > x0; x -= gap) {
    const tip = side ? y0 + Math.round((x - x0) / (x1 - x0) * 6) - 3 : y0;
    pts.push(x - gap / 2, tip, x - gap, tip - 5);
  }
  b.poly(pts, P.hair);
}

// 横の毛束（顔の横に垂らす）
function lock(b, P, x, y0, y1, w, dark) {
  b.poly([x, y0, x + w, y0, x + w - 1, y1, x + w / 2, y1 + 2, x + 1, y1], dark ? P.hairD : P.hair);
}

// 髪の後ろの部分（顔より先に描く）
function hairBehind(b, d, P, dir) {
  const st = d.hair;
  const long = st === 'long' || st === 'curly';
  if (dir === 'u') {
    // 後ろ姿は頭全体と、長い髪なら背中まで
    if (long) {
      b.poly([14, 26, 50, 26, 49, 60, 44, 64, 32, 62, 20, 64, 15, 60], P.hair);
      if (st === 'curly') for (let y = 34; y <= 62; y += 6) { b.ell(15.5, y, 2.5, 3, P.hair); b.ell(48.5, y, 2.5, 3, P.hair); }
      for (let x = 22; x <= 42; x += 5) b.line(x, 30, x + (x - 32) * 0.15, 60, P.hairD, 1, 'on');
    }
    if (st === 'bob') b.poly([13, 24, 51, 24, 52, 40, 46, 46, 32, 45, 18, 46, 12, 40], P.hair);
    return;
  }
  if (dir === 'd') {
    if (long) {
      b.poly([15, 26, 49, 26, 50, 58, 45, 61, 19, 61, 14, 58], P.hairD);
      if (st === 'curly') for (let y = 36; y <= 60; y += 6) { b.ell(14.5, y, 2.5, 3.2, P.hairD); b.ell(49.5, y, 2.5, 3.2, P.hairD); }
    }
    if (st === 'bob') b.poly([13, 26, 51, 26, 52, 42, 47, 47, 17, 47, 12, 42], P.hairD);
    return;
  }
  // 横向き：後ろ（左）に流れる髪
  if (long) {
    b.poly([16, 22, 34, 22, 33, 58, 27, 62, 17, 60, 14, 50], P.hairD);
    if (st === 'curly') for (let y = 36; y <= 60; y += 6) b.ell(15.5, y, 2.8, 3.2, P.hairD);
  }
  if (st === 'bob') b.poly([14, 24, 36, 24, 36, 44, 28, 48, 18, 47, 13, 40], P.hairD);
}

// 頭の丸みと前髪（顔の後に描く）
function hairTop(b, d, P, dir) {
  const st = d.hair;
  if (dir === 'u') {
    b.ell(32, 25, 18, 17, P.hair, null, { at: 0.75, dark: P.hairD });
    shine(b, P, 32, 13, 10);
    if (st === 'spiky') for (let k = 0; k < 4; k++) b.poly([17 + k * 8, 12, 22 + k * 8 + (k - 1.5) * 2, 1 + (k % 3 ? 0 : 3), 27 + k * 8, 11], P.hair);
    if (st === 'short' || st === 'spiky') b.poly([18, 36, 46, 36, 44, 42, 20, 42], P.hair);
    if (st === 'buns') { b.ell(32, 41, 9, 3, P.hair); }
    return;
  }
  if (dir === 'd') {
    // 頭の上半分を髪でおおい、横に毛束を下ろす
    b.ell(32, 25, 18.5, 17, P.hair, 'under', { at: 0.62, dark: P.hairD });
    const cut = (x, y) => b.set(x, y, null);
    // 顔の前に出てしまった髪の下の部分を消して、横の毛束だけ残す
    const hh = [PX.hex(P.hair), PX.hex(P.hairD)];
    for (let y = 30; y < 44; y++) for (let x = 19; x <= 45; x++) if (hh.includes(b.get(x, y)) && !hh.includes(PX.hex(P.skin))) cut(x, y);
    if (st === 'spiky') {
      for (let k = 0; k < 4; k++) b.poly([17 + k * 8, 12, 22 + k * 8 + (k - 1.5) * 2, 1 + (k % 3 ? 0 : 3), 27 + k * 8, 11], P.hair);
      fringe(b, P, 17, 47, 20, 6);
    } else if (d.fringe === 'side') {
      // 横に流した前髪で片目を隠す
      b.poly([15, 22, 17, 12, 26, 7, 40, 7, 48, 13, 49, 21, 44, 17, 38, 15, 33, 18, 29, 24, 27, 32, 24, 36, 18, 34], P.hair);
      b.line(30, 17, 23, 33, P.hairD, 1, 'on');
    } else {
      fringe(b, P, 17, 47, 22, 5);
    }
    // 横の毛束
    const lockLen = st === 'short' || st === 'spiky' ? 36 : st === 'bob' ? 44 : 50;
    lock(b, P, 14, 22, lockLen, 5);
    lock(b, P, 45, 22, lockLen, 5);
    shine(b, P, 32, 12, 10);
    // 前髪の毛筋
    for (const x of [24, 31, 38]) b.line(x, 14, x + (x - 31) * 0.2, 20, P.hairD, 1, 'on');
    if (st === 'bob') { b.ell(15, 42, 3, 3, P.hair); b.ell(49, 42, 3, 3, P.hair); }
    if (st === 'curly') for (let y = 40; y <= 52; y += 6) { b.ell(15.5, y, 2.6, 3, P.hair); b.ell(48.5, y, 2.6, 3, P.hair); }
    return;
  }
  // 横向き（右向き）：頭の後ろ半分と、おでこにかかる前髪
  b.ell(31, 25, 17.5, 16.5, P.hair, 'under', { at: 0.62, dark: P.hairD });
  const hh = [PX.hex(P.hair), PX.hex(P.hairD)];
  for (let y = 24; y < 44; y++) for (let x = 31; x <= 48; x++) if (hh.includes(b.get(x, y))) b.set(x, y, null);
  b.poly([14, 36, 13, 24, 17, 13, 26, 7, 37, 7, 45, 11, 49, 17, 49, 23, 46, 20, 44, 24, 41, 19, 38, 23, 35, 19, 32, 23, 30, 28, 30, 37, 26, 41, 19, 41], P.hair);
  b.poly([14, 36, 13, 26, 18, 30, 22, 38, 26, 41, 19, 41], P.hairD);
  if (st === 'spiky') for (let k = 0; k < 4; k++) b.poly([15 + k * 8, 12, 17 + k * 8 - (3 - k), 1 + (k % 2) * 3, 25 + k * 8, 11], P.hair);
  if (d.fringe === 'side') b.poly([38, 8, 49, 15, 50, 27, 46, 26, 41, 20], P.hair);
  b.line(24, 14, 22, 36, P.hairD, 1, 'on');
  shine(b, P, 30, 11, 9);
  if (st === 'bob') b.ell(20, 44, 4, 3, P.hair);
}

/* ---------- 主人公ごとの小物・柄 ---------- */

function extras(b, id, d, P, dir, frame) {
  const side = dir === 'r';
  if (id === 'ken') {
    // 金の帯と留め具
    if (side) b.rect(25, 52, 16, 2, d.belt); else b.rect(21, 52, 23, 2, d.belt);
    if (dir === 'd') b.rect(30, 51, 4, 4, tone(d.belt, 1.2));
  } else if (id === 'yari') {
    // 肩から垂らす青い布
    if (dir === 'd') { b.poly([38, 43, 44, 44, 47, 70, 41, 72, 39, 58], d.drape); b.line(42, 46, 44, 68, tone(d.drape, 0.75), 1); b.rect(26, 47, 12, 1, '#e6bf52'); }
    else if (dir === 'u') { b.poly([22, 43, 42, 43, 46, 72, 18, 72], d.drape); b.line(32, 46, 32, 70, tone(d.drape, 0.75), 1); }
    else { b.poly([24, 43, 30, 43, 28, 70, 19, 72], d.drape); }
  } else if (id === 'jutsu') {
    // 白い内着と赤いリボン
    if (dir === 'd') { b.rect(27, 44, 10, 10, d.inner); b.rect(22, 53, 20, 2, d.ribbon); b.line(33, 54, 35, 62, d.ribbon, 1); }
    else if (side) b.rect(25, 53, 15, 2, d.ribbon);
  } else if (id === 'bume') {
    // 橙の服と格子柄のスカート、ベレー帽
    if (dir === 'd') { b.rect(27, 44, 10, 8, d.inner); b.line(32, 44, 32, 51, tone(d.inner, 0.7), 1); }
    for (let y = 55; y <= 66; y += 4) b.rect(14, y, 36, 1, d.plaid, 'on');
    for (let x = 16; x <= 48; x += 5) b.rect(x, 54, 1, 13, d.plaid2, 'on');
    // ベレー帽：少し傾けてかぶる。格子は太い線を少しだけ
    const hx = side ? 29 : 31;
    b.ell(hx + 2, 9, 18, 6.5, d.hat, null, { at: 0.5, dark: tone(d.hat, 0.78), light: tone(d.hat, 1.2), spot: 0.05 });
    for (let x = hx - 9; x <= hx + 13; x += 11) b.rect(x, 3, 1, 10, '#2f8a8a', 'on');
    b.rect(hx - 16, 7, 37, 1, '#2f8a8a', 'on');
    b.rect(hx - 16, 10, 37, 1, '#e0602a', 'on');
    b.poly([hx - 15, 12, hx + 16, 12, hx + 15, 15, hx - 14, 15], tone(d.hat, 0.62));
    b.rect(hx + 1, 1, 3, 2, tone(d.hat, 0.6));
  } else if (id === 'kaku') {
    // 白い帯と、手に白いグローブ
    if (side) b.rect(25, 52, 15, 2, d.belt); else { b.rect(21, 52, 23, 2, d.belt); b.rect(36, 53, 3, 6, d.belt); }
    if (dir === 'd') { b.ell(18.5, 57.5, 3.8, 3.5, '#f4f5f9'); b.ell(45.5, 57.5, 3.8, 3.5, '#f4f5f9'); b.rect(15, 59, 8, 1, '#c8cad2', 'on'); b.rect(42, 59, 8, 1, '#c8cad2', 'on'); }
    else if (dir === 'u') { b.ell(18.5, 57.5, 3.8, 3.5, '#f4f5f9'); b.ell(45.5, 57.5, 3.8, 3.5, '#f4f5f9'); }
    else { const sw = frame === 1 ? 3 : frame === 2 ? -3 : 0; b.ell(31.5 + sw, 57, 4, 3.6, '#f4f5f9'); }
  } else if (id === 'yumi') {
    // 白い高い襟と、黒い透ける袖
    if (dir === 'd') { b.rect(26, 40, 12, 5, d.top); b.rect(26, 44, 12, 1, tone(d.top, 0.85)); b.poly([22, 50, 42, 50, 43, 56, 21, 56], d.sheer); b.rect(16, 50, 5, 6, d.sheer); b.rect(43, 50, 5, 6, d.sheer); }
    else if (side) { b.rect(31, 40, 8, 5, d.top); b.poly([25, 50, 39, 50, 40, 56, 25, 56], d.sheer); }
    else b.poly([22, 50, 42, 50, 43, 56, 21, 56], d.sheer);
  } else if (id === 'tsume') {
    // 黒い襟元、赤い胴着の編み上げ、段のスカート、赤い爪、お団子のリボン
    if (dir === 'd') {
      b.rect(23, 43, 18, 3, '#1e1a20');
      for (let y = 47; y <= 55; y += 3) b.line(29, y, 35, y + 1, '#1e1a20', 1);
      b.rect(16, 62, 32, 2, '#3a1a22', 'on');
      b.set(17, 60, d.bow); b.set(19, 60, d.bow); b.set(21, 60, d.bow); b.set(43, 60, d.bow); b.set(45, 60, d.bow); b.set(47, 60, d.bow);
    } else if (side) b.rect(27, 43, 12, 3, '#1e1a20');
    const bun = (x, y) => { b.ell(x, y, 6.5, 6, P.hair, null, { at: 0.55, dark: P.hairD, light: P.hairL, spot: 0.06 }); };
    if (dir === 'r') { bun(26, 9); } else { bun(19, 10); bun(45, 10); }
    const bow = (x, y) => { b.poly([x - 6, y - 3, x, y, x - 6, y + 3], d.bow); b.poly([x + 6, y - 3, x, y, x + 6, y + 3], d.bow); b.rect(x - 1, y - 1, 3, 3, tone(d.bow, 0.7)); };
    if (dir === 'r') bow(30, 5); else { bow(14, 6); bow(50, 6); }
  } else if (id === 'muchi') {
    // 黒い角飾り、赤と黒の段のスカート
    const horn = (x, s) => { b.poly([x, 12, x + 4 * s, 12, x + 9 * s, 2, x + 6 * s, 6], d.horn); b.set(x + 8 * s, 3, tone(d.horn, 1.6)); };
    if (dir === 'r') horn(24, -1); else { horn(18, -1); horn(46, 1); }
    if (dir === 'd') { b.rect(16, 60, 32, 2, d.tier, 'on'); b.rect(16, 64, 32, 1, tone(d.low2, 1.3), 'on'); b.rect(29, 43, 6, 3, '#e0d0d4'); b.set(32, 46, '#c0c4cc'); }
    else if (side) { b.rect(21, 60, 24, 2, d.tier, 'on'); }
    else b.rect(16, 60, 32, 2, d.tier, 'on');
  }
}

/* ---------- 1 枚を組み立てる ---------- */

function build(id, dir, frame) {
  const d = DEFS[id];
  const P = palette(d);
  const b = new Bmp(SW, SH);
  const base = dir === 'l' ? 'r' : dir;
  hairBehind(b, d, P, base);
  if (base === 'r') {
    legsSide(b, d, P, frame);
    lowerSide(b, d, P);
    torsoSide(b, d, P, frame);
  } else {
    legsFront(b, d, P, frame);
    lowerFront(b, d, P);
    torsoFront(b, d, P, base === 'u');
  }
  if (base !== 'u') face(b, d, P, base);
  hairTop(b, d, P, base);
  extras(b, id, d, P, base, frame);
  if (base === 'r' && id !== 'kaku') {
    // 横向きでは手前の腕を服より前に描きなおす（スカートや帯に隠れないように）
    const sw = frame === 1 ? 3 : frame === 2 ? -3 : 0;
    b.ell(31.5 + sw, 57, 2.6, 2.6, P.skin);
  }
  b.outline();
  return dir === 'l' ? b.flipX() : b;
}

return { DEFS, build, SW, SH };
});
