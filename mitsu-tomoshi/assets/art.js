/* ミツトモシ：絵（地形・主人公・敵・ボス・飛び道具・拾い物・効果・暗がりと灯り）。
   画面は 4 倍の細かさの Canvas に、ゲームの座標（1 マス 16）のまま scale(4) をかけて描く。地形のドット絵は field-art.js、
   主人公・敵・飛び道具の絵はヨルカケと同じ物を yoru-art.js が用意する。描くだけで、ゲームの進みには触らない */
(function () {
'use strict';
const WD = window.MAWorld;
const { TILE, COLS, ROWS, W, H } = WD;
const FA = window.MAFieldArt, YA = window.MAYoruArt;
// 画面の細かさ（ゲームの 1 点を何点で描くか）
const SC = 4;

const C = {
  grass: '#3d7438', grassD: '#2f5f2e', grassL: '#5a9a48',
  path: '#a9845a', pathD: '#8a6a45', pathL: '#c8a576',
  tree: '#1d3a24', canopy: '#2c5a31', canopyL: '#3f7b3c', canopyD: '#173020',
  rock: '#7b7f87', rockL: '#a6aab0', rockD: '#51545c',
  water: '#2c6a95', waterL: '#5aa0c8', waterD: '#1e4f73',
  wood: '#8a5a32', woodD: '#5c3a1f', woodL: '#b07a45',
  stone: '#8a8577', stoneD: '#716b5f', stoneL: '#a49f90',
  wall: '#5b564e', wallD: '#403c36', moss: '#4f7f3c',
  spring: '#79c8db', springL: '#c9f1f7',
  thorn: '#3a2838', thornL: '#6b4a5f', thornT: '#d6c3a0',
  gold: '#e6bf52', flame: '#ffd27a', ink: '#141413',
};

function hash(x, y, k) {
  let h = (x * 374761393 + y * 668265263 + (k || 0) * 2147483647) >>> 0;
  h = (h ^ (h >>> 13)) * 1274126177 >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// 4 分の 1 点の細かさで塗る（ゲームの座標のまま、細かい絵と同じ目に合わせる）
function px(g, x, y, w, h, c) {
  g.fillStyle = c;
  g.fillRect(Math.round(x * SC) / SC, Math.round(y * SC) / SC, w, h);
}

// 足もとの影。円だと体の一部に見えるので、平たい楕円にする
function shadow(g, cx, cy, r) {
  g.fillStyle = 'rgba(0,0,0,.28)';
  g.beginPath(); g.ellipse(cx, cy, r, r * 0.4, 0, 0, Math.PI * 2); g.fill();
}

function disc(g, cx, cy, r, c) {
  g.fillStyle = c;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
}

/* ---------- 地形 ---------- */

// 区画の灯籠・宝箱・門の様子（絵を作り直すかどうかの目印にもする）
function cellState(id, view) {
  const def = WD.ROOMS[id];
  return {
    lit: view.lit.includes(id), opened: view.opened.includes(id),
    gateG: WD.AREA_LANTERNS[def.area].every((r) => view.lit.includes(r)), gateB: view.beaten.includes(def.area),
  };
}
function cellKey(cx, cy, view) {
  const id = WD.roomAtCell(cx, cy);
  if (!id) return 'fill' + cx + ',' + cy;
  const st = cellState(id, view);
  return id + (st.lit ? 'L' : '') + (st.opened ? 'O' : '') + (st.gateG ? 'G' : '') + (st.gateB ? 'B' : '');
}

// 地図の升 1 つ分の動かない部分を 1 枚の絵にする（区画のない升は、近いエリアの木や岩で埋める）。
// マスの絵は字・模様・様子ごとに 1 度だけ作り、drawImage で並べる
const FILL_ROWS = Array.from({ length: ROWS }, () => '#'.repeat(COLS));
const tileCache = new Map();
function renderCell(cx, cy, view) {
  const id = WD.roomAtCell(cx, cy);
  const rows = id ? WD.ROOMS[id].rows : FILL_ROWS;
  const area = id ? WD.ROOMS[id].area : WD.fillArea(cx, cy);
  const st = id ? cellState(id, view) : {};
  const cv = document.createElement('canvas');
  cv.width = W * SC; cv.height = H * SC;
  const g = cv.getContext('2d');
  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      const ch = rows[ty][tx];
      const v = FA.variantAt(cx * COLS + tx, cy * ROWS + ty);
      const key = FA.tileKey(ch, area, v, st);
      let tc = tileCache.get(key);
      if (!tc) { tc = FA.tile(ch, area, v, st).toCanvas(); tileCache.set(key, tc); }
      g.drawImage(tc, tx * FA.T, ty * FA.T);
    }
  }
  return cv;
}

// 画面に映る升の範囲
function visibleCells(cam) {
  const out = [];
  for (let cy = Math.floor(cam.y / H); cy <= Math.floor((cam.y + H - 0.01) / H); cy++) {
    for (let cx = Math.floor(cam.x / W); cx <= Math.floor((cam.x + W - 0.01) / W); cx++) {
      if (cx >= 0 && cy >= 0 && cx < WD.MAP_CX && cy < WD.MAP_CY) out.push([cx, cy]);
    }
  }
  return out;
}

// 水・溶岩のさざなみと泉のきらめき（毎刻み、画面に映る升だけ描く）。q は 4 分の 1 点
function animTiles(g, cam, t) {
  const q = 1 / SC;
  const tx0 = Math.max(0, Math.floor(cam.x / TILE)), ty0 = Math.max(0, Math.floor(cam.y / TILE));
  for (let ty = ty0; ty <= ty0 + ROWS && ty < WD.MAP_ROWS; ty++) {
    for (let tx = tx0; tx <= tx0 + COLS && tx < WD.MAP_COLS; tx++) {
      const ch = WD.tileAt(tx, ty);
      const x = tx * TILE, y = ty * TILE;
      if (ch === '~') {
        const id = WD.roomAtCell(Math.floor(tx / COLS), Math.floor(ty / ROWS));
        const th = FA.THEMES[id ? WD.ROOMS[id].area : 'mori'];
        const o = (((t >> 2) + tx * 11 + ty * 7) % 64) * q;
        g.fillStyle = th.waterL;
        g.fillRect(x + o % 16, y + 4, 14 * q, 2 * q);
        g.fillRect(x + (o + 8) % 16, y + 11, 10 * q, 2 * q);
        g.fillStyle = th.waterD;
        g.fillRect(x + (o + 4) % 16, y + 8, 8 * q, 2 * q);
      } else if (ch === 'S') {
        if (((t >> 4) + tx + ty * 2) % 4 === 0) {
          const sx = x + (hash(tx, ty, t >> 4) % 13) + 1, sy = y + (hash(ty, tx, t >> 4) % 13) + 1;
          g.fillStyle = C.springL;
          g.fillRect(sx, sy, 6 * q, 2 * q); g.fillRect(sx + 2 * q, sy - 2 * q, 2 * q, 6 * q);
        }
      }
    }
  }
}

/* ---------- 主人公 ----------
   絵はヨルカケの 10 人（yoru-art.js）。横向きのこまを、ヨルカケの絵の 1 点を Canvas の 2 点の大きさで、
   足もとを当たり判定の下の端に合わせて描く。読み込みの前は、何も描かない（影と印だけ） */
YA.load();
function heroPic(p, t, x, footY) {
  const frame = YA.heroFrame(p, t);
  const face = p.face === 'l' ? 'l' : 'r';
  const img = YA.frameCanvas(p.hero, frame, face);
  return img ? { img, ...YA.heroRect(p.hero, frame, face, x, footY) } : null;
}

const DV = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };

// 攻撃の光と軌跡。得物はキャラの絵が持っているので、ここでは振った跡と、鎖・爪・墨のような得物の伸びた所だけを描く
function weapon(g, p) {
  const [dx, dy] = DV[p.dir];
  const x = p.x, y = p.y - 5;
  const f = p.atkFrame;
  const k = p.atkKind;
  g.save();
  g.lineCap = 'round';
  if (k === 'ken') {
    // リンの剣：氷の色の弧
    const base = Math.atan2(dy, dx);
    const a = base - 1.3 + Math.min(1, f / 9) * 2.6;
    if (f >= 2 && f <= 10) {
      g.strokeStyle = 'rgba(168,196,232,.75)'; g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, 15, base - 1.3, a); g.stroke();
      g.strokeStyle = '#ffffff'; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, 16, Math.max(base - 1.3, a - 0.6), a); g.stroke();
    }
  } else if (k === 'ken2') {
    const a = (f / 22) * Math.PI * 2.2 + Math.atan2(dy, dx);
    g.strokeStyle = 'rgba(226,240,255,.7)'; g.lineWidth = 4;
    g.beginPath(); g.arc(x, y + 2, 23, a - 2.2, a); g.stroke();
    g.strokeStyle = 'rgba(168,196,232,.5)'; g.lineWidth = 2;
    g.beginPath(); g.arc(x, y + 2, 18, a - 1.6, a); g.stroke();
  } else if (k === 'yari' || k === 'yari2') {
    // トウカの戟：絵の戟の先に光る穂先と房。溜めは紅い炎をまとって突進する
    const reach = k === 'yari2' ? 24 : f >= 5 && f <= 12 ? 30 : 0;
    if (reach) {
      px(g, x + dx * reach - 1, y + dy * reach - 1, 3, 3, '#f0e4ff');
      px(g, x + dx * (reach - 6) - dy * 2 - 1, y + dy * (reach - 6) + dx * 2 - 1, 2, 2, '#d94a62');
    }
    if (k === 'yari2') {
      for (let n = 1; n <= 4; n++) disc(g, x - dx * n * 7, y + 3 - dy * n * 7, 4 - n * 0.6, n % 2 ? 'rgba(255,122,60,.55)' : 'rgba(217,74,98,.5)');
    }
  } else if (k === 'muchi' || k === 'mizu2') {
    // ツバキの鎖（シズクの溜めは、水色の大きな鎖を前へ広く振る）
    const big = k === 'mizu2';
    const reach = big ? 30 : f < 7 ? -4 : f <= 10 ? 38 : Math.max(4, 38 - (f - 10) * 5);
    if (big) {
      const base = Math.atan2(dy, dx), a = base - 1.4 + Math.min(1, f / 14) * 2.8;
      g.strokeStyle = 'rgba(75,184,230,.45)'; g.lineWidth = 6;
      g.beginPath(); g.arc(x, y, reach, base - 1.4, a); g.stroke();
      chain(g, x, y, x + Math.cos(a) * reach, y + Math.sin(a) * reach, '#9ae4fa');
    } else if (reach > 0) {
      chain(g, x + dx * 4, y + 2 + dy * 4, x + dx * reach, y + 2 + dy * reach, '#d7d2e6');
      if (f >= 7 && f <= 10) px(g, x + dx * reach - 1.5, y + 2 + dy * reach - 1.5, 3, 3, '#d94a62');
    }
  } else if (k === 'muchi2') {
    const a = (f / 22) * Math.PI * 4 + Math.atan2(dy, dx);
    g.strokeStyle = 'rgba(217,74,98,.4)'; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y + 2, 28, a - 1.6, a); g.stroke();
    chain(g, x, y + 2, x + Math.cos(a) * 30, y + 2 + Math.sin(a) * 30, '#d7d2e6');
  } else if (k === 'kaku' || k === 'kaku2') {
    // スズの爪：金色の 3 本の引っかき跡。溜めの最後は大きな爪
    const k2 = k === 'kaku2';
    const hitF = k2 ? [4, 9, 14, 20].find((h) => f >= h && f <= h + 4) : (f <= 6 ? 2 : undefined);
    if (hitF !== undefined) {
      const big = k2 && hitF === 20;
      const side = (p.atkId + (k2 ? hitF : 0)) % 2 ? 1 : -1;
      const cx = x + dx * 11, cy = y + 3 + dy * 11, len = big ? 10 : 6;
      g.strokeStyle = big ? 'rgba(255,210,90,.95)' : 'rgba(255,243,196,.9)'; g.lineWidth = big ? 2 : 1;
      for (let n = -1; n <= 1; n++) {
        const ox = -dy * n * 3, oy = dx * n * 3;
        g.beginPath();
        g.moveTo(cx + ox - dy * len * side - dx * 4, cy + oy + dx * len * side - dy * 4);
        g.lineTo(cx + ox + dy * len * side + dx * 4, cy + oy - dx * len * side + dy * 4);
        g.stroke();
      }
    }
  } else if (k === 'fude') {
    // スミレの大筆：墨の太い一筆
    if (f >= 4 && f <= 12) {
      const base = Math.atan2(dy, dx), a = base - 1.2 + Math.min(1, (f - 4) / 6) * 2.4;
      g.strokeStyle = 'rgba(16,16,22,.85)'; g.lineWidth = 5;
      g.beginPath(); g.arc(x, y + 2, 15, base - 1.2, a); g.stroke();
      g.strokeStyle = 'rgba(138,138,158,.6)'; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y + 2, 17, base - 1.2, a); g.stroke();
    }
  }
  g.restore();
}
// 鎖：丸い輪を点で並べる
function chain(g, x0, y0, x1, y1, col) {
  const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 3));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    px(g, x0 + (x1 - x0) * t - 1, y0 + (y1 - y0) * t - 1, 2, 2, i % 2 ? col : '#5b3a7e');
  }
}

function drawHero(g, p, t, idx) {
  // やられた後の無敵の間は点滅させる
  if (p.inv > 0 && !p.down && (t >> 2) % 2) return;
  const x = Math.round(p.x), y = Math.round(p.y);
  if (!p.noShadow) shadow(g, x, y + 7, 6);
  const pic = heroPic(p, t, x, y + 7);
  if (p.down) {
    if (pic) g.drawImage(pic.img, pic.x, pic.y, pic.w, pic.h);
    if (p.revive > 0) {
      g.strokeStyle = '#ffe08a'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y - 10, 5, -Math.PI / 2, -Math.PI / 2 + (p.revive / 90) * Math.PI * 2); g.stroke();
    }
    return;
  }
  // ダッシュ中は、来た向きに薄い残像を 2 つ残す
  if (p.dash > 0 && pic) {
    const [dx, dy] = DV[p.dir];
    g.globalAlpha = 0.3;
    for (let k = 2; k >= 1; k--) g.drawImage(pic.img, pic.x - dx * k * 6, pic.y - dy * k * 6, pic.w, pic.h);
    g.globalAlpha = 1;
  }
  const behind = p.dir === 'u';
  if (behind) weapon(g, p);
  if (pic) g.drawImage(pic.img, pic.x, pic.y, pic.w, pic.h);
  if (!behind) weapon(g, p);
  // 溜め：足もとの円が埋まっていき、溜まりきると光る
  if (p.charge > 0) {
    const full = p.charge >= 45;
    g.strokeStyle = full ? ((t >> 2) % 2 ? '#fff6b8' : '#ff8fd0') : 'rgba(233,220,255,.85)';
    g.lineWidth = 2;
    g.beginPath(); g.ellipse(x, y + 7, 9, 4, 0, -Math.PI / 2, -Math.PI / 2 + Math.min(1, p.charge / 45) * Math.PI * 2); g.stroke();
  }
  // 2 人のときは頭の上に 1P・2P の印
  if (idx !== undefined) {
    const top = Math.min(y - 16, pic ? pic.y : y - 16);
    g.fillStyle = idx === 0 ? '#ff8fd0' : '#9ae4fa';
    g.beginPath(); g.moveTo(x - 2, top - 2); g.lineTo(x + 2, top - 2); g.lineTo(x, top); g.fill();
  }
}

/* ---------- 敵 ---------- */

// 敵の絵（yoru-art.js：ヨルカケの敵の絵を、敵ごとに色を変えた物）。足もとを敵の場所の少し下に合わせ、左を向くときは反転する
function enemyImage(e, t, flash) {
  const look = YA.ENEMY_LOOK[e.type];
  const list = YA.enemyPics(e.type);
  const img = list[YA.enemyFrame(e, t, look.pic) % list.length];
  return { img: YA.pixCanvas(flash ? YA.whiteOf(img) : img, e.dir === 'l'), w: img.w, h: img.h, scale: look.scale || 2 };
}

function drawEnemy(g, e, t) {
  const x = Math.round(e.x), y = Math.round(e.y);
  const flash = e.hurt > 0 && (t >> 1) % 2;
  const ai = WD.ENEMIES[e.type].ai;
  if (ai === 'boss') return drawBoss(g, e, t, flash);
  shadow(g, x, y + 6, 6);
  const z = Math.round(e.z || 0);
  const pic = enemyImage(e, t, flash);
  const k = pic.scale / SC;
  g.drawImage(pic.img, x - (pic.w * k) / 2, y + 7 - z - pic.h * k, pic.w * k, pic.h * k);
  if (ai === 'toge' && e.st === 'dizzy') {
    const a = t / 6;
    disc(g, x + Math.cos(a) * 6, y - 13 + Math.sin(a) * 2, 1.2, '#ffe08a');
    disc(g, x - Math.cos(a) * 6, y - 13 - Math.sin(a) * 2, 1.2, '#ffe08a');
  }
  if (e.hp < e.maxHp) {
    px(g, x - 6, y - 15, 12, 1.5, 'rgba(27,16,41,.75)');
    px(g, x - 6, y - 15, Math.max(0.5, 12 * e.hp / e.maxHp), 1.5, '#ff8fd0');
  }
}

function drawBoss(g, e, t, flash) {
  const x = Math.round(e.x), y = Math.round(e.y);
  const tired = e.st === 'tired';
  // 沼の主が跳んでいる間は、影だけが地面に残る
  const z = e.z || 0;
  shadow(g, x, y + 22, Math.max(8, 22 - z / 3));
  const pic = enemyImage(e, t, flash);
  const k = pic.scale / SC;
  // 疲れている間は、少しつぶれて目を回す
  const sq = tired ? 0.9 : 1;
  g.drawImage(pic.img, x - (pic.w * k) / 2, y + 24 - z - pic.h * k * sq, pic.w * k, pic.h * k * sq);
  if (tired) {
    const a = t / 6;
    for (let n = 0; n < 3; n++) disc(g, x + Math.cos(a + n * 2.1) * 14, y - 24 - z + Math.sin(a + n * 2.1) * 3, 1.6, '#ffe08a');
  }
}

/* ---------- 飛び道具・拾い物 ---------- */

// 飛び道具：主人公の弾は撃った人の得物の絵、敵の弾は色を変えた絵（yoru-art.js）。ブーメランの代わりのコウモリは回して描く
function drawShot(g, sh, t, players) {
  const x = Math.round(sh.x), y = Math.round(sh.y);
  const owner = sh.o >= 0 && players && players[sh.o] ? players[sh.o].hero : '';
  const img = YA.shotImage(YA.shotPic(sh, owner));
  const big = sh.k === 'boom2' || sh.k === 'flame';
  const k = (big ? 3 : 2) / SC;
  const left = Math.cos(sh.a || 0) < -0.1;
  const cv = YA.pixCanvas(img, left);
  if (sh.k === 'flame') {
    // 炎の波：火の玉を 3 つ重ねて、ゆらゆら伸ばす
    for (let n = 2; n >= 0; n--) {
      const ox = -Math.cos(sh.a || 0) * n * 5, oy = -Math.sin(sh.a || 0) * n * 5 + Math.sin(t / 3 + n) * 1.5;
      g.globalAlpha = 1 - n * 0.25;
      g.drawImage(cv, x + ox - (img.w * k) / 2, y + oy - (img.h * k) / 2, img.w * k, img.h * k);
    }
    g.globalAlpha = 1;
    return;
  }
  if (sh.k === 'boom' || sh.k === 'boom2') {
    const bob = Math.sin(t / 2) * 1.5;
    g.drawImage(cv, x - (img.w * k) / 2, y + bob - (img.h * k) / 2, img.w * k, img.h * k);
    if (big) disc(g, x, y, 9, 'rgba(185,139,230,.18)');
    return;
  }
  g.drawImage(cv, x - (img.w * k) / 2, y - (img.h * k) / 2, img.w * k, img.h * k);
}

function drawPickup(g, it, t) {
  if (it.t < 120 && (t >> 2) % 2) return;
  const x = Math.round(it.x), y = Math.round(it.y) + (Math.sin(t / 10) > 0 ? -1 : 0);
  shadow(g, x, y + 5, 3);
  if (it.k === 'herb') { herbIcon(g, x, y); } else { etherIcon(g, x, y); }
}

function herbIcon(g, x, y) {
  disc(g, x - 2, y + 1, 3, '#d8403a'); disc(g, x + 2, y + 1, 3, '#e8564a');
  px(g, x - 3, y - 1, 1, 1, '#ffb0a0');
  px(g, x, y - 4, 1, 3, '#3a6a2a'); px(g, x + 1, y - 4, 3, 2, '#5ea34f');
}

function etherIcon(g, x, y) {
  px(g, x - 1, y - 5, 3, 2, '#c9b38a');
  px(g, x - 3, y - 3, 7, 7, '#e8f6ff');
  px(g, x - 2, y - 1, 5, 4, '#4aa8e0');
  px(g, x - 2, y - 2, 1, 1, '#ffffff');
}

/* ---------- 小さな数字の字 ---------- */
const FONT = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111',
  L: '100100100100111', V: '101101101101010', U: '101101101101111', P: '111101111100100', '+': '000010111010000',
};
function text(g, str, x, y, col) {
  const s = String(str);
  let cx = Math.round(x - (s.length * 4 - 1) / 2);
  for (const ch of s) {
    const bits = FONT[ch];
    if (bits) {
      for (let i = 0; i < 15; i++) {
        if (bits[i] === '1') {
          px(g, cx + (i % 3) + 1, y + Math.floor(i / 3) + 1, 1, 1, 'rgba(0,0,0,.6)');
          px(g, cx + (i % 3), y + Math.floor(i / 3), 1, 1, col);
        }
      }
    }
    cx += 4;
  }
}

/* ---------- 効果 ---------- */

function drawFx(g, f) {
  const k = f.t / 45;
  switch (f.k) {
    case 'num':
      if (f.t < 36) text(g, Math.abs(f.v), f.x, f.y - Math.min(10, f.t / 2), f.v < 0 ? '#ff7a6a' : '#fff6d0');
      break;
    case 'heal':
      if (f.t < 36 && f.v > 0) text(g, '+' + f.v, f.x, f.y - Math.min(10, f.t / 2), '#8ff0a0');
      for (let i = 0; i < 4; i++) px(g, f.x - 6 + i * 4, f.y + 10 - f.t / 2 - (i % 2) * 4, 1, 3, 'rgba(143,240,160,' + (1 - k) + ')');
      break;
    case 'lvup':
      if (f.t < 40) text(g, 'LV UP', f.x, f.y - Math.min(8, f.t / 3), (f.t >> 2) % 2 ? '#ffd27a' : '#fff6d0');
      break;
    case 'poof':
      for (let i = 0; i < 8 * f.v; i++) {
        const a = (i / (8 * f.v)) * Math.PI * 2;
        const r = 3 + f.t * 0.5 * f.v;
        px(g, f.x + Math.cos(a) * r, f.y + Math.sin(a) * r, 2, 2, 'rgba(230,225,210,' + (1 - k) + ')');
      }
      break;
    case 'spark':
      if (f.t < 10) for (let i = 0; i < 4; i++) px(g, f.x + [-3, 3, 0, 0][i] * f.t / 3, f.y + [0, 0, -3, 3][i] * f.t / 3, 1, 1, '#fff6b8');
      break;
    case 'lit':
    case 'chest':
    case 'pick':
    case 'sparkle':
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + f.t / 10;
        px(g, f.x + Math.cos(a) * (4 + f.t / 3), f.y - f.t / 2 + Math.sin(a) * 3, 1, 2, f.k === 'lit' ? 'rgba(255,210,122,' + (1 - k) + ')' : 'rgba(255,246,184,' + (1 - k) + ')');
      }
      break;
    case 'ring':
      g.strokeStyle = 'rgba(255,143,200,' + (1 - k) + ')'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(f.x, f.y + 4, 8 + f.t * 1.4, 4 + f.t * 0.7, 0, 0, Math.PI * 2); g.stroke();
      break;
    case 'ink':
      // 墨の輪：黒い輪が広がって薄れる
      g.strokeStyle = 'rgba(16,16,22,' + (0.8 - k * 0.8) + ')'; g.lineWidth = 3;
      g.beginPath(); g.ellipse(f.x, f.y + 4, 8 + f.t * 1.2, 4 + f.t * 0.6, 0, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(138,138,158,' + (0.6 - k * 0.6) + ')'; g.lineWidth = 1;
      g.beginPath(); g.ellipse(f.x, f.y + 4, 10 + f.t * 1.2, 5 + f.t * 0.6, 0, 0, Math.PI * 2); g.stroke();
      break;
    case 'mark':
      if (f.t < 40) {
        g.strokeStyle = (f.t >> 2) % 2 ? 'rgba(255,90,70,.9)' : 'rgba(255,200,120,.7)'; g.lineWidth = 1;
        g.beginPath(); g.ellipse(f.x, f.y + 4, 12 - f.t / 8, 6 - f.t / 16, 0, 0, Math.PI * 2); g.stroke();
      }
      break;
    case 'root':
      if (f.t < 20) {
        const hgt = Math.min(14, f.t * 3) - Math.max(0, f.t - 12) * 2;
        for (let i = -2; i <= 2; i++) px(g, f.x + i * 4 - 1, f.y + 6 - hgt + Math.abs(i) * 2, 3, Math.max(0, hgt - Math.abs(i) * 2), '#5a3d28');
      }
      break;
    case 'splash':
      // 沼の主が降りた所に広がる泥の輪
      if (f.t < 24) {
        g.strokeStyle = 'rgba(120,150,110,' + (1 - f.t / 24) + ')'; g.lineWidth = 2;
        g.beginPath(); g.ellipse(f.x, f.y + 4, 8 + f.t * 1.2, 4 + f.t * 0.6, 0, 0, Math.PI * 2); g.stroke();
      }
      break;
    case 'flame':
      // 火柱：細長い炎が上へ伸びて消える
      if (f.t < 22) {
        const hgt = Math.min(20, f.t * 4) - Math.max(0, f.t - 14) * 2.5;
        for (let i = -1; i <= 1; i++) {
          g.fillStyle = i ? 'rgba(255,120,30,.85)' : 'rgba(255,220,120,.95)';
          g.beginPath(); g.ellipse(f.x + i * 4, f.y + 6 - Math.max(0, hgt) / 2, 3 - Math.abs(i), Math.max(0, hgt) / 2, 0, 0, Math.PI * 2); g.fill();
        }
      }
      break;
    case 'swap':
      if (f.t < 12) { g.strokeStyle = 'rgba(255,255,255,' + (1 - f.t / 12) + ')'; g.lineWidth = 2; g.beginPath(); g.arc(f.x, f.y - 2, 4 + f.t * 1.5, 0, Math.PI * 2); g.stroke(); }
      break;
  }
}

/* ---------- 暗がりと灯り ----------
   灯籠が消えた部屋は暗く、主人公の周りと灯った灯籠・光の玉だけが明るい */
let darkCv = null;
// 区画ごとの暗さ：灯籠の消えた区画は暗く、灯ると明るい。泉は明るく、ボスの所は倒すまで薄暗い
function roomDark(id, view) {
  if (!id) return 0.45;
  const def = WD.ROOMS[id];
  if (def.spring) return 0.12;
  if (def.boss) return view.beaten.includes(def.area) ? 0.08 : 0.34;
  return view.lit.includes(id) ? 0.1 : 0.5;
}

// g は画面の座標（拡大だけかけた状態）で渡す。cam は画面の左上の地図の画素
function lights(g, view, t, cam) {
  if (!darkCv) { darkCv = document.createElement('canvas'); darkCv.width = W; darkCv.height = H; }
  const d = darkCv.getContext('2d');
  d.globalCompositeOperation = 'source-over';
  d.clearRect(0, 0, W, H);
  // 映っている升ごとに暗さを塗る
  for (const [cx, cy] of visibleCells(cam)) {
    d.fillStyle = 'rgba(18,8,38,' + roomDark(WD.roomAtCell(cx, cy), view) + ')';
    d.fillRect(Math.round(cx * W - cam.x), Math.round(cy * H - cam.y), W, H);
  }
  d.globalCompositeOperation = 'destination-out';
  const hole = (x, y, r, s) => {
    const gr = d.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(0,0,0,' + s + ')');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    d.fillStyle = gr;
    d.fillRect(x - r, y - r, r * 2, r * 2);
  };
  for (const p of view.players) hole(p.x - cam.x, p.y - cam.y, 52, 0.9);
  for (const sh of view.shots) if (sh.k === 'bolt' || sh.k === 'ember' || sh.k === 'wisp') hole(sh.x - cam.x, sh.y - cam.y, 20, 0.8);
  // 映っている区画の、灯った灯籠
  const warm = [];
  for (const [cx, cy] of visibleCells({ x: cam.x - 40, y: cam.y - 40 }).concat(visibleCells({ x: cam.x + 40, y: cam.y + 40 }))) {
    const id = WD.roomAtCell(cx, cy);
    if (!id || !view.lit.includes(id) || warm.some((w) => w.id === id)) continue;
    const def = WD.ROOMS[id];
    for (let ty = 0; ty < ROWS; ty++) {
      const tx = def.rows[ty].indexOf('L');
      if (tx >= 0) warm.push({ id, x: cx * W + tx * TILE + 8 - cam.x, y: cy * H + ty * TILE + 6 - cam.y });
    }
  }
  for (const w of warm) hole(w.x, w.y, 80 + Math.sin(t / 12) * 3, 1);
  // 暗がりは粗い Canvas をなめらかに引きのばす（細かく描くと毎刻みの手間が 16 倍になる）
  g.imageSmoothingEnabled = true;
  g.drawImage(darkCv, 0, 0, W, H);
  g.imageSmoothingEnabled = false;
  // 灯籠の火のあたたかい色を足す
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const w of warm) {
    const gr = g.createRadialGradient(w.x, w.y, 0, w.x, w.y, 30);
    gr.addColorStop(0, 'rgba(255,170,80,.28)');
    gr.addColorStop(1, 'rgba(255,170,80,0)');
    g.fillStyle = gr;
    g.fillRect(w.x - 30, w.y - 30, 60, 60);
  }
  g.restore();
}

/* ---------- メニュー（主人公のまわりに輪の形で並べる） ---------- */

function drawRing(g, cx, cy, entries, sel, open01, t) {
  const n = entries.length;
  // 並べる数が多いときは輪を大きくして、隣どうしが重ならないようにする
  const R = Math.max(30, n * 3.8) * open01;
  g.save();
  g.fillStyle = 'rgba(10,12,30,' + 0.45 * open01 + ')';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,210,122,' + 0.5 * open01 + ')';
  g.lineWidth = 1;
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
  entries.forEach((en, i) => {
    // 選んでいる物が真上に来るように回す
    const a = -Math.PI / 2 + ((i - sel) / n) * Math.PI * 2;
    const x = Math.round(cx + Math.cos(a) * R), y = Math.round(cy + Math.sin(a) * R);
    const on = i === sel;
    disc(g, x, y, on ? 9 : 7, on ? '#ffd27a' : 'rgba(30,32,60,.9)');
    disc(g, x, y, on ? 8 : 6, on ? '#2a2440' : '#1c1d38');
    g.globalAlpha = en.ok ? 1 : 0.35;
    if (en.k === 'item' && en.item === 'herb') herbIcon(g, x, y);
    else if (en.k === 'item') etherIcon(g, x, y);
    else if (en.k === 'swap') face(g, en.hero, x - 6, y - 8, 12, 16);
    else { px(g, x - 3, y - 3, 1, 1, '#ddd'); g.strokeStyle = '#ddd'; g.beginPath(); g.moveTo(x - 3, y - 3); g.lineTo(x + 3, y + 3); g.moveTo(x + 3, y - 3); g.lineTo(x - 3, y + 3); g.stroke(); }
    g.globalAlpha = 1;
    if (en.k === 'item') text(g, en.count, x + 6, y + 3, '#fff6d0');
    if (on && (t >> 4) % 2 === 0) { g.strokeStyle = '#ffd27a'; g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.stroke(); }
  });
  g.restore();
}

// 主人公の顔：ヨルカケの会話用の立ち絵（1 枚目の表情）の上の方を写す。読み込み前は何も描かない
function face(g, hero, x, y, w, h) {
  const im = YA.talkImage(hero);
  if (!im) return;
  const TW = 66;
  g.drawImage(im, 0, 0, TW, Math.round(TW * h / w), x, y, w, h);
}

// 主人公を選ぶ画面などに出す絵（会話用の立ち絵の 1 枚目）。読み込みが終わってから描き直す
function portrait(cv, hero) {
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, cv.width, cv.height);
  const im = YA.talkImage(hero);
  if (im) { g.drawImage(im, 0, 0, 66, 88, 0, 0, cv.width, cv.height); return; }
  const wait = () => (YA.talkImage(hero) ? portrait(cv, hero) : setTimeout(wait, 200));
  setTimeout(wait, 200);
}

window.MAArt = { SC, renderCell, cellKey, visibleCells, animTiles, drawHero, drawEnemy, drawShot, drawPickup, drawFx, lights, drawRing, portrait, text, C };
})();
