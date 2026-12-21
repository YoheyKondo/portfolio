/* ミツトモシ：8 人の主人公のドット絵（2 頭身、画面の 4 倍の細かさ）。
   1 枚は横 64 × 縦 80 点で、画面では横 16 × 縦 20 の大きさに縮めて描く（当たり判定は絵と別で、今までどおり sim.js が決める）。
   向きは下（d）・上（u）・右（r）。左は右を左右反転して使う。こまは 0 立ち・1 と 2 歩き（左右の足を交互に上げる）。
   体の形は全員共通で、髪・顔・服・小物だけを主人公ごとに変える。
   ブラウザでは window.MAHeroArt、Node では module.exports として使う（テストと絵の確認のため）
   描いた画像シート（assets/heroes/<名前>.png）がある主人公は、hero-sheet.js がそちらの絵を使い、ここの絵は使わない。
   Why not 参考の絵を画像のまま置く: 参考にもらった絵は写さずに描き直すので、形をコードで決めておけば、色や髪型を変えるのも 1 か所で済む */
(function (root, factory) {
  'use strict';
  const api = factory(root.MAPix || (typeof require === 'function' ? require('./pix.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MAHeroArt = api;
})(typeof self !== 'undefined' ? self : this, function (PX) {
'use strict';

const { Bmp, tone, mix } = PX;
const SW = 64, SH = 80;

/* ---------- 主人公ごとの色と形 ----------
   hair: 髪型（short 短い / spiky 立った短髪 / bob 耳の下までの波打つ髪 / long 長い髪 / curly 長い巻き髪 / buns 頭の上で結んだ髪）
   len: 長い髪の毛先の高さ。fringe: 前髪（side 片目を隠す / sweep 横に流す）
   low: 下の服（skirt 短いスカート / long 長いスカート / open 前の開いた長い布 / layer 重ねた長いスカート /
        tutu ふくらんだ段のスカート / tier 赤と黒の段の短いスカート / shorts 短パン / tunic 長い上着）
   sleeve: 袖（long 長袖 / short 半袖 / none 袖なし / puff ふくらんだ袖）。mid: おなかが見える短い上の服
   shoes: 靴（boots 長靴 / heel 細い紐のかかとの高い靴 / sneaker 運動靴 / なし 短い靴）。mouth: open 口を開けて笑う */
const DEFS = {
  // 剣士：赤い短髪の少年、青い上着と金の帯、茶色の長靴
  ken: {
    hair: 'spiky', low: 'tunic', sleeve: 'long', shoes: 'boots', boy: true,
    skin: '#f3c9a0', hairC: '#c4452c', eye: '#2a4a8a', top: '#3a6fc0', low2: '#2a4f8c', leg: '#2a3f6c', shoe: '#6a4228',
    belt: '#e6bf52',
  },
  // 槍使い：金色の短い髪を横に流し、白い短い上着と金の首飾り、前の開いた青い長い布、金の紐の靴
  yari: {
    hair: 'short', fringe: 'sweep', low: 'open', sleeve: 'none', mid: true, shoes: 'heel',
    skin: '#f6d6b8', hairC: '#e2b65a', eye: '#6a4428', top: '#f6f4ee', low2: '#2f6fd8', leg: '#f6d6b8', shoe: '#d9b060',
    inner: '#e4eaf6', gold: '#e8c14e',
  },
  // 術師：茶色の長い巻き髪、白い短い肌着に透ける桃色の羽織、桃色の布を重ねた灰色の長いスカート
  jutsu: {
    hair: 'curly', len: 58, low: 'layer', sleeve: 'long', sheer: true, mid: true, shoes: 'boots',
    skin: '#f7d8c0', hairC: '#7a4a30', eye: '#6a3a24', top: '#f2a2b6', low2: '#f0a2b4', leg: '#f7d8c0', shoe: '#e2c49c',
    inner: '#fbf6f2', under: '#d4cfd8', ribbon: '#d8405a',
  },
  // ブーメラン使い：橙の髪に格子柄のベレー帽と黄色の耳飾り、ふくらんだ袖の黒い上着、橙の短い服、格子柄のスカート、黒い長靴
  bume: {
    hair: 'long', len: 48, low: 'skirt', sleeve: 'puff', mid: true, shoes: 'boots', mouth: 'open',
    skin: '#f6d2b4', hairC: '#dc7a30', eye: '#6a3a20', top: '#24222a', low2: '#2a86a8', leg: '#f6d2b4', shoe: '#24222a',
    inner: '#f27c26', plaid: '#38b8b0', plaid2: '#f0c040', hat: '#b98c3e', scarf: '#f0b4c4', gold: '#f2c62e',
  },
  // 格闘家：茶色の短い髪（前髪で片目が隠れる）、白い T シャツと白い帯、黒い短パン、大きな白いグローブ、白い運動靴
  kaku: {
    hair: 'short', fringe: 'side', low: 'shorts', sleeve: 'short', shoes: 'sneaker', mouth: 'open', glove: true,
    skin: '#f3cfae', hairC: '#4a3020', eye: '#3a2418', top: '#f6f6f4', low2: '#2c2c36', leg: '#f3cfae', shoe: '#f2f2f4',
    belt: '#ffffff', wrap: '#d83a44',
  },
  // 弓使い：赤茶の長いまっすぐな髪、白い高い襟と銀の首飾り、黒い透ける腕の覆い、黒い長いスカート、黒い長靴
  yumi: {
    hair: 'long', len: 62, low: 'long', sleeve: 'none', shoes: 'boots',
    skin: '#f6d8c6', hairC: '#7c2e2e', eye: '#4a2420', top: '#f6f6f4', low2: '#24222a', leg: '#24222a', shoe: '#1e1c22',
    lip: '#b8384a', sheer: '#34303a',
  },
  // 爪使い：赤いリボンで頭の上に結んだ黒髪、金の輪の耳飾り、赤と黒の胴着と黒い首輪、ふくらんだ黒い段のスカート
  tsume: {
    hair: 'buns', low: 'tutu', sleeve: 'none', shoes: 'boots', mouth: 'open',
    skin: '#f6d6c4', hairC: '#2a2024', eye: '#2a1a1e', top: '#b01e32', low2: '#1e1a20', leg: '#f6d6c4', shoe: '#1e1a20',
    bow: '#d42a38', gold: '#e2b84a',
  },
  // 鞭使い：黒い角飾りと波打つ短い黒髪、銀の下がる耳飾り、肩の出た黒い上着に赤い胴着、赤と黒の段のスカート、黒い長靴
  muchi: {
    hair: 'bob', fringe: 'sweep', low: 'tier', sleeve: 'long', shoes: 'boots',
    skin: '#f4d4c2', hairC: '#3a2a28', eye: '#3a2420', top: '#24202a', low2: '#8a1e2e', leg: '#2e2830', shoe: '#1e1a20',
    horn: '#2a262c', lip: '#b0303e',
  },
};

// 1 人分の色の組を作る（基本の色から暗い色・明るい色を出す）
function palette(d) {
  return {
    skin: d.skin, skinD: tone(d.skin, 0.86), skinL: mix(d.skin, '#ffffff', 0.35), blush: '#f4a0a0',
    hair: d.hairC, hairD: tone(d.hairC, 0.72), hairL: tone(d.hairC, 1.35),
    eye: d.eye, eyeL: mix(d.eye, '#f0b878', 0.45), lash: '#22161a',
    top: d.top, topD: tone(d.top, 0.8), topL: mix(d.top, '#ffffff', 0.18),
    low: d.low2, lowD: tone(d.low2, 0.75), lowL: mix(d.low2, '#ffffff', 0.2),
    leg: d.leg, legD: tone(d.leg, 0.82),
    shoe: d.shoe, shoeD: tone(d.shoe, 0.7),
    mouth: d.lip || '#c8606a',
  };
}

/* ---------- 体（全員共通） ---------- */

// 足の上がり方：こま 1 は左足、こま 2 は右足を上げる
function lifts(frame) {
  return frame === 1 ? [2, 0] : frame === 2 ? [0, 2] : [0, 0];
}

// 靴（正面）。x は足の左端、y は靴の上端
function shoeFront(b, d, P, x, y) {
  if (d.shoes === 'heel') {
    // 素足に細い紐、かかとが少し高い
    b.rect(x, y, 5, 3, P.skin);
    b.rect(x, y, 5, 1, P.shoe); b.rect(x, y + 2, 5, 1, P.shoe);
    b.rect(x + 1, y + 3, 3, 1, P.shoeD);
    return;
  }
  if (d.shoes === 'boots') {
    b.rect(x - 1, y - 7, 7, 7, P.shoe);
    b.rect(x + 3, y - 7, 3, 7, P.shoeD, 'on');
    b.rect(x - 1, y - 7, 7, 1, tone(P.shoe, 1.35));
  }
  b.rect(x - 1, y, 7, 4, P.shoe);
  b.rect(x - 1, y + 3, 7, 1, P.shoeD);
  b.set(x - 1, y, null); b.set(x + 5, y, null);
  b.rect(x, y, 2, 1, tone(P.shoe, 1.3));
  if (d.shoes === 'sneaker') { b.rect(x - 1, y + 2, 7, 1, '#c8cad4'); b.set(x + 2, y + 1, '#d0d4de'); }
  if (d.shoes === 'boots') b.rect(x - 1, y + 3, 7, 1, tone(P.shoe, 0.45));
}

function legsFront(b, d, P, frame) {
  const [la, ra] = lifts(frame);
  [[26, la], [33, ra]].forEach(([x, up], i) => {
    b.rect(x, 57, 5, 17 - up, P.leg);
    b.rect(x + (i ? 3 : 0), 57, 2, 17 - up, P.legD, 'on');
    shoeFront(b, d, P, x, 74 - up);
  });
}

function legsSide(b, d, P, frame) {
  // こま 0 は両足をそろえ、1・2 は前後に開く（奥の足は暗く）
  const far = frame === 0 ? [30, 0] : frame === 1 ? [26, 1] : [35, 1];
  const near = frame === 0 ? [32, 0] : frame === 1 ? [35, 0] : [27, 0];
  const leg = (x, dark, up) => {
    const c = dark ? P.legD : P.leg;
    b.line(32, 58, x + 2, 73 - up, c, 4);
    if (d.shoes === 'heel') {
      b.rect(x, 74 - up, 7, 3, d.skin);
      b.rect(x, 74 - up, 7, 1, P.shoe); b.rect(x + 4, 76 - up, 3, 1, P.shoe); b.rect(x, 77 - up, 2, 1, P.shoeD);
      return;
    }
    if (d.shoes === 'boots') b.line(32, 66, x + 2, 73 - up, dark ? P.shoeD : P.shoe, 6);
    b.rect(x, 74 - up, 8, 4, dark ? P.shoeD : P.shoe);
    b.rect(x, 77 - up, 8, 1, tone(P.shoe, d.shoes === 'sneaker' ? 0.8 : 0.55));
    b.set(x, 74 - up, null);
    b.rect(x + 4, 74 - up, 3, 1, tone(P.shoe, dark ? 0.9 : 1.25));
  };
  leg(far[0], true, far[1]);
  leg(near[0], false, near[1]);
}

// 段のふち（小さな波）を y の高さに並べる
function ruffle(b, x0, x1, y, c, mode) {
  for (let x = x0; x <= x1; x++) b.set(x, y + ((x >> 1) & 1), c, mode);
}

function lowerFront(b, d, P, back) {
  switch (d.low) {
    case 'skirt':
      b.poly([24, 54, 40, 54, 47, 66, 17, 66], P.low);
      for (let x = 21; x <= 43; x += 4) b.line(x + (x - 32) * 0.12, 57, x + (x - 32) * 0.3, 65, P.lowD, 1, 'on');
      b.rect(16, 65, 32, 1, P.lowD, 'on');
      break;
    case 'long':
      b.poly([24, 54, 40, 54, 46, 76, 18, 76], P.low);
      for (let x = 23; x <= 41; x += 5) b.line(x + (x - 32) * 0.1, 58, x + (x - 32) * 0.45, 75, P.lowD, 1, 'on');
      b.rect(18, 75, 28, 1, P.lowD, 'on');
      break;
    case 'open':
      // 前が開いて、内側の淡い短い服と足が見える青い布
      if (back) { b.poly([23, 54, 41, 54, 48, 77, 16, 77], P.low); b.line(32, 56, 32, 76, P.lowD, 1); break; }
      b.rect(25, 54, 14, 6, d.inner);
      for (const [x, y] of [[27, 56], [31, 57], [35, 55], [29, 59], [36, 58]]) b.set(x, y, '#7a9ad8');
      b.poly([24, 54, 29, 54, 25, 66, 21, 77, 14, 74], P.low);
      b.poly([35, 54, 40, 54, 51, 73, 45, 77, 39, 66], P.low);
      b.line(26, 56, 18, 74, P.lowD, 1, 'on'); b.line(38, 56, 47, 75, P.lowD, 1, 'on');
      b.line(23, 57, 16, 72, P.lowL, 1, 'on'); b.line(40, 57, 49, 72, P.lowL, 1, 'on');
      break;
    case 'layer':
      // 灰色のレースの長いスカートに、桃色の布を左右から重ねる
      b.poly([24, 54, 40, 54, 46, 76, 18, 76], d.under);
      for (let y = 60; y <= 72; y += 4) for (let x = 20 + (y & 2); x <= 44; x += 4) b.set(x, y, '#ece8ee', 'on');
      ruffle(b, 18, 46, 75, '#f4f0f4', 'on');
      if (back) { b.poly([24, 54, 40, 54, 47, 72, 17, 72], P.low); ruffle(b, 17, 47, 71, P.lowD, 'on'); break; }
      b.poly([24, 54, 31, 54, 27, 73, 16, 71], P.low);
      b.poly([33, 54, 40, 54, 48, 71, 37, 73], P.low);
      b.line(27, 56, 21, 71, P.lowD, 1, 'on'); b.line(37, 56, 43, 71, P.lowD, 1, 'on');
      ruffle(b, 16, 27, 71, P.lowD, 'on'); ruffle(b, 37, 48, 71, P.lowD, 'on');
      break;
    case 'tutu':
      // 3 段にふくらんだ黒いスカート
      b.poly([24, 54, 40, 54, 45, 58, 49, 62, 50, 67, 14, 67, 15, 62, 19, 58], P.low);
      ruffle(b, 19, 45, 58, '#4a4450', 'on'); ruffle(b, 15, 49, 62, '#4a4450', 'on');
      ruffle(b, 14, 50, 66, '#5a5460', 'on');
      for (let x = 18; x <= 46; x += 5) b.line(x, 59, x + (x - 32) * 0.12, 66, '#38323c', 1, 'on');
      break;
    case 'tier':
      // 黒い段の下に赤い段、すそにレース
      b.poly([24, 54, 40, 54, 45, 61, 19, 61], d.top);
      b.poly([19, 60, 45, 60, 48, 67, 16, 67], P.low);
      ruffle(b, 19, 45, 60, '#1a161c', 'on'); ruffle(b, 16, 48, 66, '#1a161c', 'on');
      for (let x = 20; x <= 44; x += 4) b.line(x, 61, x + (x - 32) * 0.15, 65, P.lowD, 1, 'on');
      break;
    case 'shorts':
      b.rect(23, 54, 18, 8, P.low);
      b.rect(31, 58, 2, 4, null);
      b.rect(24, 55, 2, 6, P.lowL, 'on'); b.rect(34, 55, 1, 6, P.lowL, 'on');
      b.rect(23, 61, 8, 1, '#e8e8ec', 'on'); b.rect(33, 61, 8, 1, '#e8e8ec', 'on');
      break;
    case 'tunic':
      b.poly([24, 52, 40, 52, 44, 64, 20, 64], P.top);
      b.rect(20, 63, 25, 1, P.topD, 'on');
      b.rect(31, 56, 2, 8, P.topD, 'on');
      break;
  }
}

function lowerSide(b, d, P) {
  switch (d.low) {
    case 'skirt':
      b.poly([26, 54, 38, 54, 43, 66, 21, 66], P.low);
      b.line(30, 57, 28, 65, P.lowD, 1, 'on'); b.line(35, 57, 37, 65, P.lowD, 1, 'on');
      b.rect(21, 65, 23, 1, P.lowD, 'on');
      break;
    case 'long':
    case 'layer':
      b.poly([26, 54, 38, 54, 43, 76, 21, 76], d.low === 'layer' ? d.under : P.low);
      if (d.low === 'layer') { b.poly([26, 54, 33, 54, 30, 72, 19, 71], P.low); ruffle(b, 19, 30, 71, P.lowD, 'on'); ruffle(b, 21, 43, 75, '#f4f0f4', 'on'); }
      else { b.line(31, 58, 29, 75, P.lowD, 1, 'on'); b.line(36, 58, 39, 75, P.lowD, 1, 'on'); }
      break;
    case 'open':
      b.rect(27, 54, 10, 6, d.inner);
      b.poly([26, 54, 31, 54, 24, 70, 15, 77, 13, 72], P.low);
      b.line(28, 56, 17, 74, P.lowD, 1, 'on');
      break;
    case 'tutu':
      b.poly([26, 54, 38, 54, 43, 59, 46, 67, 18, 67, 21, 59], P.low);
      ruffle(b, 21, 43, 59, '#4a4450', 'on'); ruffle(b, 18, 46, 66, '#5a5460', 'on');
      break;
    case 'tier':
      b.poly([26, 54, 38, 54, 41, 61, 23, 61], d.top);
      b.poly([23, 60, 41, 60, 44, 67, 20, 67], P.low);
      ruffle(b, 20, 44, 66, '#1a161c', 'on');
      break;
    case 'shorts':
      b.rect(26, 54, 13, 8, P.low);
      b.rect(27, 55, 2, 6, P.lowL, 'on');
      b.rect(26, 61, 13, 1, '#e8e8ec', 'on');
      break;
    case 'tunic':
      b.poly([26, 52, 39, 52, 42, 64, 23, 64], P.top);
      b.rect(23, 63, 20, 1, P.topD, 'on');
      break;
  }
}

// 袖の色（透ける羽織は肌の色を少し混ぜる）
function sleeveColor(d, P, dark) {
  const c = d.sheer ? mix(P.top, P.skin, 0.3) : P.top;
  return dark ? tone(c, 0.82) : c;
}

function armFront(b, d, P, i) {
  const sx = i ? 43 : 21, hx = i ? 45 : 19;
  b.line(sx, 45, hx, 54, P.skin, 4);
  b.line(sx + (i ? 1 : -1), 46, hx + (i ? 1 : -1), 54, P.skinD, 1, 'on');
  const sc = sleeveColor(d, P, i);
  if (d.sleeve === 'long') {
    b.line(sx, 45, hx, 53, sc, 5);
    if (d.sheer) ruffle(b, hx - 2, hx + 2, 53, P.topL, 'on');
  } else if (d.sleeve === 'short') {
    b.line(sx, 45, sx + (hx - sx) * 0.4, 48, sc, 6);
  } else if (d.sleeve === 'puff') {
    b.ell(sx + (i ? 1 : -1), 48, 4.6, 5.2, sc, null, { at: 0.35, dark: tone(sc, 0.75), light: mix(sc, '#ffffff', 0.25), spot: 0.12 });
    b.line(sx + (i ? 1 : -1), 51, hx, 54, sc, 4);
    b.rect(hx - 2, 54, 5, 1, mix(sc, '#ffffff', 0.25));
  }
  b.ell(hx + 0.5, 56.5, 2.6, 2.4, P.skin);
  b.set(hx + (i ? 2 : -1), 57, P.skinD);
}

function torsoFront(b, d, P, back) {
  // 首
  b.rect(30, 39, 4, 5, P.skin);
  b.rect(30, 40, 4, 1, P.skinD);
  armFront(b, d, P, 0);
  armFront(b, d, P, 1);
  b.poly([24, 43, 40, 43, 42, 46, 40, 50, 39, 54, 25, 54, 24, 50, 22, 46], P.top);
  b.poly([36, 43, 40, 43, 42, 46, 40, 50, 39, 54, 36, 54], P.topD, 'on');
  if (d.mid) {
    // 短い上の服：おなかを少し見せる
    b.rect(25, 50, 14, 4, P.skin);
    b.rect(36, 50, 3, 4, P.skinD);
    b.rect(25, 49, 14, 1, P.topD);
    if (!back) b.set(32, 52, P.skinD);
  }
}

function torsoSide(b, d, P, frame) {
  b.rect(31, 39, 4, 5, P.skin);
  b.poly([27, 43, 37, 43, 39, 46, 38, 54, 27, 54, 26, 46], P.top);
  b.rect(27, 44, 3, 10, P.topD, 'on');
  if (d.mid) { b.rect(27, 50, 11, 4, P.skin); b.rect(27, 49, 11, 1, P.topD); b.rect(27, 50, 2, 4, P.skinD); }
  // 手前の腕：歩くこまで前後に振る
  const sw = frame === 1 ? 3 : frame === 2 ? -3 : 0;
  b.line(32, 46, 32 + sw, 55, P.skin, 4);
  b.line(31, 47, 31 + sw, 55, P.skinD, 1);
  const sc = sleeveColor(d, P, false);
  if (d.sleeve === 'long') b.line(32, 46, 32 + sw * 0.9, 54, mix(sc, '#ffffff', 0.08), 5);
  else if (d.sleeve === 'short') b.line(32, 46, 32 + sw * 0.3, 49, sc, 6);
  else if (d.sleeve === 'puff') { b.ell(32, 48, 4.5, 5, sc, null, { at: 0.35, dark: tone(sc, 0.75) }); b.line(32, 51, 32 + sw, 54, sc, 4); }
  b.ell(32.5 + sw, 57, 2.6, 2.6, P.skin);
}

/* ---------- 顔 ---------- */

// 目（左目。右目は左右反転）。k まつげ、s 白目、w 光、i 瞳、p 瞳の奥、l 瞳の下の明るい所、b 下まぶた
const EYE = [
  '..kkkkk.',
  '.kkkkkkk',
  'kkiiiiik',
  '.wwiiiis',
  '.wwppiis',
  '.ipppiis',
  '.lipppls',
  '.lllwll.',
  '..bbbb..',
];
const EYE_SIDE = [
  'kkkk.',
  'kkkkk',
  'wwiis',
  'wwpps',
  'ippps',
  'ilppl',
  'llwl.',
  'bbb..',
];

function mouth(b, d, P, x) {
  if (d.mouth === 'open') {
    // 口を開けて笑う
    b.rect(x - 3, 36, 6, 2, '#8a2a32');
    b.rect(x - 2, 36, 4, 1, '#ffffff');
    b.rect(x - 2, 37, 4, 1, '#e8808a');
    b.rect(x - 2, 38, 4, 1, '#8a2a32');
    b.set(x - 4, 35, '#8a2a32'); b.set(x + 3, 35, '#8a2a32');
  } else if (d.lip) {
    // 赤い口紅
    b.rect(x - 2, 37, 5, 1, d.lip);
    b.rect(x - 1, 38, 3, 1, tone(d.lip, 0.8));
  } else {
    b.rect(x - 1, 37, 3, 1, P.mouth);
    b.set(x - 2, 36, tone(P.mouth, 0.85)); b.set(x + 2, 36, tone(P.mouth, 0.85));
  }
}

/* 横向きの口。顔の縁（あごの線）から 1 点内側に、前（右）へ開くように置く。
   Why not 正面と同じ形を横にずらす: 横顔は口の所の幅が 2〜3 点しかなく、正面の形のままだと縁の線に重なって
     赤い点のかたまりに見えた（本人の指摘、2026-12-21） */
function mouthSide(b, d, P) {
  const dark = '#8a2a32';
  if (d.mouth === 'open') {
    // 口角を後ろに上げ、開いた口の中を 1 点だけ見せる
    b.set(38, 35, dark);
    b.rect(39, 36, 3, 1, dark);
    b.set(40, 37, '#e8808a'); b.set(39, 37, dark); b.set(41, 37, dark);
    b.set(40, 38, dark);
  } else if (d.lip) {
    b.set(38, 36, tone(d.lip, 0.85));
    b.rect(39, 37, 2, 1, d.lip);
  } else {
    b.set(38, 36, tone(P.mouth, 0.85));
    b.rect(39, 37, 2, 1, P.mouth);
  }
}

function face(b, d, P, dir) {
  const pal = { k: P.lash, s: '#ffffff', i: P.eye, p: tone(P.eye, 0.55), w: '#ffffff', l: P.eyeL, b: tone(P.skin, 0.72) };
  if (dir === 'd') {
    b.ell(32, 26, 14.5, 13.5, P.skin, null, { at: 0.9, dark: P.skinD });
    // あごを少し細く
    b.poly([18.5, 27, 45.5, 27, 44.5, 33, 39, 39, 32, 41.5, 25, 39, 19.5, 33], P.skin);
    b.line(44, 31, 38, 39, P.skinD, 1);
    // 眉（前髪に隠れることが多い）
    b.line(21, 22, 26, 21, P.hairD, 1); b.line(38, 21, 43, 22, P.hairD, 1);
    if (d.fringe !== 'side') b.stamp(20, 24, EYE, pal);
    b.stamp(36, 24, EYE, pal, true);
    b.ell(22, 34.5, 2.8, 1.2, P.blush);
    b.ell(42, 34.5, 2.8, 1.2, P.blush);
    b.set(32, 33, P.skinD);
    mouth(b, d, P, 32);
  } else if (dir === 'r') {
    b.ell(33, 26, 13.5, 13.5, P.skin, null, { at: 0.9, dark: P.skinD });
    b.poly([20, 27, 46.5, 27, 46.5, 32, 44, 37, 39, 40.5, 33, 41.5, 27, 38], P.skin);
    b.line(40, 21, 45, 22, P.hairD, 1);
    b.stamp(39, 24, EYE_SIDE, pal);
    b.rect(36, 33, 4, 1, P.blush); b.rect(37, 34, 2, 1, P.blush);
    mouthSide(b, d, P);
  } else {
    b.ell(32, 26, 14.5, 13.5, P.skin);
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

// 前髪：ぎざぎざの毛先をおでこに下ろす。y0 毛先の高さ、gap 毛束の幅、slope 横に流す傾き
function fringe(b, P, x0, x1, y0, gap, slope) {
  const pts = [x0 - 1, y0 - 2, x0 + 1, 12, 24, 8, 40, 8, x1 - 1, 12, x1 + 1, y0 - 2];
  for (let x = x1; x > x0; x -= gap) {
    const tip = slope ? y0 + Math.round((x - x0) / (x1 - x0) * slope) - Math.round(slope / 2) : y0;
    pts.push(x - gap / 2, tip, x - gap, tip - 5);
  }
  b.poly(pts, P.hair);
}

// 横の毛束（顔の横に垂らす）。wave で毛先を波打たせる
function lock(b, P, x, y0, y1, w, wave) {
  b.poly([x, y0, x + w, y0, x + w - 1, y1, x + w / 2, y1 + 2, x + 1, y1], P.hair);
  b.line(x + w / 2, y0 + 4, x + w / 2, y1 - 1, P.hairD, 1, 'on');
  if (wave) for (let y = y0 + 12; y <= y1; y += 6) { b.ell(x + (((y / 6) | 0) % 2 ? -0.5 : w + 0.5), y, 2, 2.6, P.hair); }
}

function isLong(d) { return d.hair === 'long' || d.hair === 'curly'; }

// 髪の後ろの部分（顔より先に描く）
function hairBehind(b, d, P, dir) {
  const st = d.hair;
  const len = d.len || 56;
  if (dir === 'u') {
    // 後ろ姿は頭全体と、長い髪なら背中まで
    if (isLong(d)) {
      b.poly([14, 26, 50, 26, 49, len - 2, 44, len + 2, 32, len, 20, len + 2, 15, len - 2], P.hair);
      if (st === 'curly') for (let y = 34; y <= len; y += 6) { b.ell(15.5, y, 2.5, 3, P.hair); b.ell(48.5, y, 2.5, 3, P.hair); }
      for (let x = 22; x <= 42; x += 5) b.line(x, 30, x + (x - 32) * 0.15, len - 2, P.hairD, 1, 'on');
    }
    if (st === 'bob') b.poly([13, 24, 51, 24, 52, 38, 47, 44, 32, 43, 17, 44, 12, 38], P.hair);
    if (st === 'buns') b.poly([15, 24, 49, 24, 50, 40, 44, 44, 20, 44, 14, 40], P.hair);
    return;
  }
  if (dir === 'd') {
    if (isLong(d)) {
      b.poly([15, 26, 49, 26, 50, len - 3, 45, len, 19, len, 14, len - 3], P.hairD);
      if (st === 'curly') for (let y = 36; y <= len - 2; y += 6) { b.ell(14.5, y, 2.5, 3.2, P.hairD); b.ell(49.5, y, 2.5, 3.2, P.hairD); }
    }
    if (st === 'bob') b.poly([13, 26, 51, 26, 52, 40, 47, 45, 17, 45, 12, 40], P.hairD);
    if (st === 'buns') b.poly([14, 26, 50, 26, 50, 40, 46, 44, 18, 44, 14, 40], P.hairD);
    return;
  }
  // 横向き：後ろ（左）に流れる髪
  if (isLong(d)) {
    b.poly([16, 22, 34, 22, 33, len - 2, 27, len + 2, 17, len, 14, len - 10], P.hairD);
    if (st === 'curly') for (let y = 36; y <= len; y += 6) b.ell(15.5, y, 2.8, 3.2, P.hairD);
  }
  if (st === 'bob' || st === 'buns') b.poly([14, 24, 36, 24, 36, 42, 28, 46, 18, 45, 13, 38], P.hairD);
}

// 頭の丸みと前髪（顔の後に描く）
function hairTop(b, d, P, dir) {
  const st = d.hair;
  const len = d.len || 56;
  if (dir === 'u') {
    b.ell(32, 25, 18, 17, P.hair, null, { at: 0.75, dark: P.hairD });
    shine(b, P, 32, 13, 10);
    if (st === 'spiky') for (let k = 0; k < 4; k++) b.poly([17 + k * 8, 12, 22 + k * 8 + (k - 1.5) * 2, 1 + (k % 3 ? 0 : 3), 27 + k * 8, 11], P.hair);
    if (st === 'short' || st === 'spiky') b.poly([18, 36, 46, 36, 44, 41, 20, 41], P.hair);
    return;
  }
  if (dir === 'd') {
    // 頭の上半分を髪でおおい、横に毛束を下ろす
    b.ell(32, 25, 18.5, 17, P.hair, 'under', { at: 0.62, dark: P.hairD });
    // 顔の前に出てしまった髪の下の部分を消して、横の毛束だけ残す
    const hh = [PX.hex(P.hair), PX.hex(P.hairD)];
    for (let y = 29; y < 44; y++) for (let x = 19; x <= 45; x++) if (hh.includes(b.get(x, y))) b.set(x, y, null);
    if (st === 'spiky') {
      for (let k = 0; k < 4; k++) b.poly([17 + k * 8, 12, 22 + k * 8 + (k - 1.5) * 2, 1 + (k % 3 ? 0 : 3), 27 + k * 8, 11], P.hair);
      fringe(b, P, 17, 47, 20, 6);
    } else if (d.fringe === 'side') {
      // 横に流した前髪で片目を隠す
      b.poly([15, 22, 17, 12, 26, 7, 40, 7, 48, 13, 49, 21, 44, 17, 38, 15, 33, 18, 29, 24, 27, 33, 23, 36, 18, 34], P.hair);
      b.line(30, 17, 23, 33, P.hairD, 1, 'on');
      b.line(27, 14, 20, 30, P.hairL, 1, 'on');
    } else if (d.fringe === 'sweep') {
      fringe(b, P, 17, 47, 21, 5, 6);
    } else {
      fringe(b, P, 17, 47, 22, 5);
    }
    // 横の毛束（長い髪は肩の前まで垂らす）
    const lockLen = st === 'short' || st === 'spiky' ? 35 : st === 'bob' || st === 'buns' ? 42 : len;
    const lw = isLong(d) ? 6 : 5;
    lock(b, P, 13, 22, lockLen, lw, st === 'curly');
    lock(b, P, 51 - lw, 22, lockLen, lw, st === 'curly');
    if (isLong(d) && st === 'long') { b.ell(14, lockLen - 1, 2.5, 2, P.hair); b.ell(50, lockLen - 1, 2.5, 2, P.hair); }
    shine(b, P, 32, 12, 10);
    // 前髪の毛筋
    for (const x of [24, 31, 38]) b.line(x, 13, x + (x - 31) * 0.2, 19, P.hairD, 1, 'on');
    if (st === 'bob') { b.ell(14.5, 41, 3, 3, P.hair); b.ell(49.5, 41, 3, 3, P.hair); b.ell(17, 44, 2.5, 2, P.hairD); b.ell(47, 44, 2.5, 2, P.hairD); }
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
  if (isLong(d)) lock(b, P, 27, 30, len - 6, 6, st === 'curly');
  b.line(24, 14, 22, 36, P.hairD, 1, 'on');
  shine(b, P, 30, 11, 9);
  if (st === 'bob') b.ell(21, 43, 4, 3, P.hair);
}

/* ---------- 主人公ごとの小物・柄 ---------- */

// 首飾り：鎖の弧を y の高さに n 本
function necklace(b, c, y, n, w) {
  for (let k = 0; k < n; k++) {
    for (let x = 32 - w; x <= 32 + w; x++) b.set(x, y + k * 2 + Math.round(((x - 32) / w) ** 2 * 2), c);
  }
}

// 首輪
function choker(b, side) {
  if (side) b.rect(32, 41, 4, 1, '#1a161c'); else b.rect(29, 41, 6, 2, '#1a161c');
}

// 肩を出す（上の服の肩の部分を肌に戻す）
function bareShoulders(b, P) {
  b.rect(22, 43, 20, 2, P.skin, 'on');
  b.rect(22, 45, 3, 1, P.skin, 'on'); b.rect(39, 45, 3, 1, P.skin, 'on');
}

function extras(b, id, d, P, dir, frame) {
  const side = dir === 'r', front = dir === 'd', back = dir === 'u';
  const sw = frame === 1 ? 3 : frame === 2 ? -3 : 0;
  if (id === 'ken') {
    // 金の帯と留め具
    if (side) b.rect(26, 52, 14, 2, d.belt); else b.rect(23, 52, 18, 2, d.belt);
    if (front) b.rect(30, 51, 4, 4, tone(d.belt, 1.2));
  } else if (id === 'yari') {
    if (front) {
      // 白い短い上着の裾のレース、何本も重ねた金の首飾り、金の鎖の帯
      bareShoulders(b, P);
      b.rect(24, 45, 16, 1, P.topD);
      ruffle(b, 25, 38, 48, '#dcd8cc', 'on');
      necklace(b, d.gold, 42, 3, 4);
      b.rect(24, 54, 16, 1, d.gold);
      for (const x of [27, 32, 37]) { b.set(x, 55, d.gold); b.set(x, 56, d.gold); }
      // 肩から垂らす青い布（右肩）
      b.poly([39, 44, 43, 44, 46, 56, 44, 60, 41, 52], P.low);
    } else if (side) {
      b.rect(26, 54, 12, 1, d.gold);
      b.poly([27, 44, 31, 44, 30, 58, 22, 64], P.low, 'under');
    }
  } else if (id === 'jutsu') {
    if (front) {
      // 白い短い肌着と細い首飾り、桃色の帯と赤いリボン
      b.rect(27, 44, 10, 5, d.inner);
      b.rect(27, 48, 10, 1, tone(d.inner, 0.9));
      necklace(b, '#e8c890', 42, 1, 3);
      b.rect(24, 53, 16, 2, tone(P.top, 0.92));
      b.line(32, 54, 30, 66, d.ribbon, 1); b.line(33, 54, 35, 64, d.ribbon, 1);
      b.rect(31, 53, 3, 2, d.ribbon);
    } else if (side) { b.rect(27, 44, 7, 5, d.inner); b.rect(26, 53, 12, 2, tone(P.top, 0.92)); b.line(33, 54, 32, 64, d.ribbon, 1); }
  } else if (id === 'bume') {
    if (front) {
      // 前の開いた黒い上着の間に、橙の短い服と黒い結び紐
      b.rect(27, 44, 10, 5, d.inner);
      b.rect(27, 48, 10, 1, tone(d.inner, 0.8));
      b.line(32, 44, 32, 46, '#1a161c', 1); b.line(31, 46, 29, 49, '#1a161c', 1); b.line(33, 46, 35, 49, '#1a161c', 1);
      // 首にかけた桃色と白の格子の布（斜めに垂らす）
      b.poly([28, 42, 33, 42, 41, 55, 38, 58, 35, 50], d.scarf);
      for (let y = 45; y <= 55; y += 3) b.line(31 + (y - 42) * 0.55, y, 34 + (y - 42) * 0.55, y, '#ffffff', 1, 'on');
      b.line(34, 44, 39, 56, tone(d.scarf, 0.8), 1, 'on');
      // 耳飾り（黄色の四角）
      b.rect(15, 35, 3, 3, d.gold); b.rect(46, 35, 3, 3, d.gold);
      b.set(16, 36, tone(d.gold, 0.7)); b.set(47, 36, tone(d.gold, 0.7));
    } else if (side) {
      b.rect(29, 44, 6, 5, d.inner);
      b.rect(29, 34, 3, 3, d.gold);
    }
    // 格子柄のスカート
    for (let y = 56; y <= 65; y += 3) b.rect(14, y, 36, 1, d.plaid, 'on');
    for (let x = 17; x <= 48; x += 4) b.rect(x, 54, 1, 12, d.plaid2, 'on');
    for (let x = 19; x <= 48; x += 8) b.rect(x, 54, 1, 12, '#1a3a5a', 'on');
    // ベレー帽：少し傾けてかぶる。緑・黄・橙の格子
    const hx = side ? 29 : 31;
    b.ell(hx + 2, 9, 18, 6.5, d.hat, null, { at: 0.5, dark: tone(d.hat, 0.78), light: tone(d.hat, 1.2), spot: 0.05 });
    for (let x = hx - 12; x <= hx + 16; x += 7) b.rect(x, 3, 2, 10, '#2f8a6a', 'on');
    for (let x = hx - 9; x <= hx + 16; x += 7) b.rect(x, 3, 1, 10, '#e8c040', 'on');
    b.rect(hx - 16, 6, 37, 1, '#2f8a6a', 'on');
    b.rect(hx - 16, 9, 37, 1, '#e0602a', 'on');
    b.poly([hx - 15, 12, hx + 16, 12, hx + 15, 15, hx - 14, 15], tone(d.hat, 0.62));
    for (let x = hx - 14; x <= hx + 15; x += 3) b.set(x, 13, '#e0602a');
    b.rect(hx + 1, 1, 3, 2, tone(d.hat, 0.6));
  } else if (id === 'kaku') {
    // 白い帯（右の腰で結んで垂らす）、手首の赤い布、大きな白いグローブ
    // 後ろ姿では胸の前のグローブは体に隠れ、はみ出た所だけ見える
    const gm = back ? 'under' : null;
    const glove = (x, y, r) => {
      b.ell(x, y, r + 1, r * 0.92 + 1, '#8a90a0', gm);
      b.ell(x, y, r, r * 0.92, '#f6f7fb', gm, { at: 0.45, dark: '#c8ccd8', light: '#ffffff', spot: 0.1 });
    };
    if (side) {
      b.rect(26, 52, 13, 2, d.belt);
      b.rect(31 + sw, 52, 3, 2, d.wrap, 'on');
      glove(32.5 + sw, 56.5, 5);
    } else {
      b.rect(23, 52, 18, 2, d.belt);
      if (front) { b.line(37, 54, 39, 65, d.belt, 2); b.line(39, 54, 42, 63, tone(d.belt, 0.88), 2); }
      // 両手を胸の前に上げて構える：下ろした手を消し、ひじから先を上に向ける
      b.rect(15, 51, 8, 9, null); b.rect(42, 51, 8, 9, null);
      b.line(20, 49, 23, 54, P.skin, 4); b.line(44, 49, 41, 54, P.skin, 4);
      b.rect(21, 52, 5, 2, d.wrap); b.rect(39, 52, 5, 2, d.wrap);
      b.rect(21, 53, 5, 1, '#ffffff'); b.rect(39, 53, 5, 1, '#ffffff');
      glove(24, 48, 5); glove(40, 48, 5);
      if (!back) { b.line(21, 50, 26, 50, '#c8ccd8', 1); b.line(38, 50, 43, 50, '#c8ccd8', 1); }
    }
  } else if (id === 'yumi') {
    if (front) {
      // 白い高い襟、肩の出た袖なしの上着と銀の首飾り、黒い透ける腕の覆いと、ひじにかけた黒い上着
      b.rect(28, 39, 8, 5, d.top); b.rect(28, 43, 8, 1, tone(d.top, 0.88));
      b.rect(22, 43, 3, 2, P.skin, 'on'); b.rect(39, 43, 3, 2, P.skin, 'on');
      b.line(32, 44, 32, 46, '#b8bcc6', 1); b.rect(31, 47, 3, 2, '#d0d4de');
      for (const [sx, hx] of [[20, 19], [44, 45]]) {
        b.line(sx, 49, hx, 54, d.sheer, 4);
        for (let y = 49; y <= 54; y += 2) b.set(hx + (y & 2 ? 0 : 1), y, '#5a5662');
      }
      b.ell(18, 50, 3.5, 3, '#1a181e'); b.ell(46, 50, 3.5, 3, '#1a181e');
      b.rect(24, 53, 16, 2, '#1a181e');
      for (let y = 68; y <= 75; y += 2) for (let x = 19 + (y & 2); x <= 45; x += 3) b.set(x, y, '#3e3a46', 'on');
    } else if (side) {
      b.rect(32, 39, 6, 5, d.top);
      b.line(32 + sw * 0.6, 50, 32 + sw, 55, d.sheer, 4);
      b.rect(26, 53, 12, 2, '#1a181e');
    } else b.rect(24, 53, 16, 2, '#1a181e');
  } else if (id === 'tsume') {
    if (front) {
      // 肩の出た赤い胴着、黒い脇と細い肩紐、中央の黒い編み上げ、黒い首輪と金の鎖
      bareShoulders(b, P);
      b.rect(24, 45, 4, 9, '#1e1a20', 'on'); b.rect(36, 45, 4, 9, '#1e1a20', 'on');
      b.rect(26, 43, 1, 2, '#1e1a20'); b.rect(37, 43, 1, 2, '#1e1a20');
      for (let y = 46; y <= 53; y += 2) { b.set(31, y, '#1e1a20'); b.set(33, y, '#1e1a20'); b.set(32, y + 1, '#1e1a20'); }
      b.rect(24, 45, 16, 1, '#1e1a20');
      choker(b, false);
      necklace(b, d.gold, 43, 1, 2);
      // 金の輪の耳飾り
      for (const x of [16, 48]) { b.set(x, 36, d.gold); b.set(x - 1, 37, d.gold); b.set(x + 1, 37, d.gold); b.set(x - 1, 38, d.gold); b.set(x + 1, 38, d.gold); b.set(x, 39, d.gold); }
    } else if (side) {
      b.rect(27, 43, 11, 2, P.skin, 'on'); b.rect(35, 45, 3, 9, '#1e1a20', 'on');
      choker(b, true);
      b.set(30, 37, d.gold); b.set(29, 38, d.gold); b.set(31, 38, d.gold); b.set(30, 39, d.gold);
    } else { bareShoulders(b, P); b.rect(24, 45, 16, 1, '#1e1a20'); }
    // 頭の上で結んだ 2 つの髪の房と赤いリボン
    const bun = (x, y, s) => {
      b.ell(x, y, 6.5, 6, P.hair, null, { at: 0.55, dark: P.hairD, light: P.hairL, spot: 0.06 });
      b.poly([x - 2 * s, y - 4, x + 3 * s, y - 5, x + 7 * s, y - 9, x + 4 * s, y - 2], P.hair);
      b.poly([x + 3 * s, y, x + 7 * s, y - 1, x + 10 * s, y + 1, x + 5 * s, y + 4], P.hairD);
    };
    const bow = (x, y) => {
      b.poly([x - 6, y - 3, x, y, x - 6, y + 3], d.bow); b.poly([x + 6, y - 3, x, y, x + 6, y + 3], d.bow);
      b.rect(x - 1, y - 1, 3, 3, tone(d.bow, 0.7));
      b.set(x - 5, y - 1, mix(d.bow, '#ffffff', 0.35)); b.set(x + 4, y - 1, mix(d.bow, '#ffffff', 0.35));
    };
    if (side) { bun(26, 10, -1); bow(31, 6); } else { bun(18, 11, -1); bun(46, 11, 1); bow(23, 7); bow(41, 7); }
  } else if (id === 'muchi') {
    // 黒い大きな巻き角
    const horn = (x, s) => {
      b.line(x, 13, x - 5 * s, 9, d.horn, 4);
      b.line(x - 5 * s, 9, x - 8 * s, 4, d.horn, 3);
      b.line(x - 8 * s, 4, x - 7 * s, 1, d.horn, 2);
      b.set(x - 6 * s, 0, d.horn);
      b.line(x - 1 * s, 12, x - 6 * s, 7, tone(d.horn, 1.8), 1);
    };
    if (side) horn(25, 1); else { horn(21, 1); horn(43, -1); }
    if (front) {
      // 肩の出た黒い上着と、中央の赤い胴着と編み上げ、黒い首輪、銀の下がる耳飾り
      b.rect(22, 43, 20, 2, P.skin, 'on');
      b.rect(27, 45, 10, 9, d.low2);
      b.rect(27, 45, 1, 9, '#1a161c'); b.rect(36, 45, 1, 9, '#1a161c');
      for (let y = 46; y <= 53; y += 2) b.line(30, y, 34, y + 1, '#1a161c', 1);
      choker(b, false);
      for (const x of [16, 48]) { b.rect(x, 36, 1, 4, '#c8ccd6'); b.set(x, 40, '#ffffff'); }
      b.rect(16, 66, 32, 1, '#1a161c', 'on');
    } else if (side) {
      b.rect(27, 43, 11, 2, P.skin, 'on');
      b.rect(34, 45, 4, 9, d.low2, 'on');
      choker(b, true);
      b.rect(30, 36, 1, 4, '#c8ccd6');
    } else b.rect(22, 43, 20, 2, P.skin, 'on');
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
    lowerFront(b, d, P, base === 'u');
    torsoFront(b, d, P, base === 'u');
  }
  if (base !== 'u') face(b, d, P, base);
  hairTop(b, d, P, base);
  extras(b, id, d, P, base, frame);
  if (base === 'r' && !d.glove) {
    // 横向きでは手前の手を服より前に描きなおす（スカートや帯に隠れないように）
    const sw = frame === 1 ? 3 : frame === 2 ? -3 : 0;
    b.ell(32.5 + sw, 57, 2.6, 2.6, P.skin);
  }
  b.outline();
  return dir === 'l' ? b.flipX() : b;
}

return { DEFS, build, SW, SH };
});
