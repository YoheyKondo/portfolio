/* ミツトモシ：絵（地形・主人公・敵・ボス・飛び道具・拾い物・効果・暗がりと灯り）。
   画面は 4 倍の細かさの Canvas に、ゲームの座標（1 マス 16）のまま scale(4) をかけて描く。主人公・敵・地形のドット絵は heroes-art.js と field-art.js が作る。描くだけで、ゲームの進みには触らない */
(function () {
'use strict';
const WD = window.MAWorld;
const { TILE, COLS, ROWS, W, H } = WD;
const HA = window.MAHeroArt, FA = window.MAFieldArt, HS = window.MAHeroSheet;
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

// 点の並び（pix.js）を Canvas にして覚えておく
const bmpCache = new Map();
function cached(key, make) {
  let cv = bmpCache.get(key);
  if (!cv) { cv = make().toCanvas(); bmpCache.set(key, cv); }
  return cv;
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
   絵は heroes-art.js（横 64 × 縦 80 点）。画面では横 16 × 縦 20 の大きさで、足もとを当たり判定の下の端に合わせる。
   こまは 0 立ち・1 と 2 歩き */
function heroSprite(hero, dir, frame) {
  return cached('h' + hero + dir + frame, () => HA.build(hero, dir, frame));
}
const HW = HA.SW / SC, HH = HA.SH / SC;
HS.load('assets/heroes/');
// 描いた画像シート（hero-sheet.js）がある主人公はそのこまを、無ければコードで描いた絵を使う。
// 返す絵は、足もとを (x, footY) に合わせて描く長方形と組にする
function heroPic(p, dir, x, footY) {
  const sheet = HS.frame(p.hero, dir, HS.column(p));
  if (sheet) return { img: sheet, ...HS.dest(x, footY) };
  const frame = p.walk ? 1 + Math.floor(p.walk / 7) % 2 : 0;
  return { img: heroSprite(p.hero, dir, frame), x: x - HW / 2, y: footY - HH, w: HW, h: HH };
}

const DV = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };

function weapon(g, p, t) {
  const [dx, dy] = DV[p.dir];
  const x = p.x, y = p.y - 3;
  const f = p.atkFrame;
  g.save();
  g.lineCap = 'square';
  if (p.atkKind === 'ken') {
    const base = Math.atan2(dy, dx);
    const a = base - 1.3 + Math.min(1, f / 9) * 2.6;
    g.strokeStyle = '#e8ecf2'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4); g.lineTo(x + Math.cos(a) * 16, y + Math.sin(a) * 16); g.stroke();
    if (f >= 3 && f <= 9) {
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 3;
      g.beginPath(); g.arc(x, y, 14, base - 1.3, a); g.stroke();
    }
  } else if (p.atkKind === 'ken2') {
    const a = (f / 22) * Math.PI * 2.2 + Math.atan2(dy, dx);
    g.strokeStyle = 'rgba(255,240,180,.6)'; g.lineWidth = 4;
    g.beginPath(); g.arc(x, y + 2, 22, a - 2.2, a); g.stroke();
    g.strokeStyle = '#f4f6fa'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + Math.cos(a) * 5, y + 2 + Math.sin(a) * 5); g.lineTo(x + Math.cos(a) * 22, y + 2 + Math.sin(a) * 22); g.stroke();
  } else if (p.atkKind === 'yari' || p.atkKind === 'yari2') {
    const reach = p.atkKind === 'yari2' ? 22 : f < 5 ? 6 + f : f <= 12 ? 30 : Math.max(8, 30 - (f - 12) * 4);
    const sx = x - dx * 6, sy = y - dy * 6;
    g.strokeStyle = C.woodL; g.lineWidth = 2;
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(x + dx * reach, y + dy * reach); g.stroke();
    px(g, x + dx * reach - 1 + dx * 2, y + dy * reach - 1 + dy * 2, 3, 3, '#e8ecf2');
    if (p.atkKind === 'yari2') {
      g.fillStyle = 'rgba(160,230,170,.35)';
      for (let k = 1; k <= 3; k++) g.fillRect(x - dx * k * 8 - 4, y - dy * k * 8 - 4, 9, 11);
    }
  } else if (p.hero === 'yari') {
    // 構えた槍を背中に立てて持つ
    g.strokeStyle = C.woodL; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x + 6 * (p.dir === 'l' ? -1 : 1), y + 8); g.lineTo(x + 6 * (p.dir === 'l' ? -1 : 1), y - 12); g.stroke();
    px(g, x + 6 * (p.dir === 'l' ? -1 : 1) - 1, y - 15, 3, 3, '#e8ecf2');
  } else if (p.hero === 'jutsu') {
    const side = p.dir === 'l' ? -1 : 1;
    const cast = p.atkKind === 'jutsu' || p.atkKind === 'jutsu2';
    const tx = cast ? x + dx * 10 : x + 7 * side, ty = cast ? y + dy * 10 - 4 : y - 9;
    g.strokeStyle = C.woodD; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x + 6 * side, y + 9); g.lineTo(tx, ty); g.stroke();
    const glow = cast ? '#fff6b8' : (t >> 3) % 2 ? '#9fe8ff' : '#7fd0f0';
    px(g, tx - 1, ty - 1, 3, 3, glow);
  } else if (p.atkKind === 'yumi' || p.atkKind === 'yumi2') {
    // 弓：前に構え、引いた弦を放つ
    const bx = x + dx * 7, by = y + dy * 7;
    const pull = f < 6 ? f : 0;
    g.strokeStyle = '#8a5a30'; g.lineWidth = 2;
    g.beginPath(); g.arc(bx - dx * 2, by - dy * 2, 6, Math.atan2(dy, dx) - 1.2, Math.atan2(dy, dx) + 1.2); g.stroke();
    g.strokeStyle = '#e8e2d0'; g.lineWidth = 1;
    const ex = -dy * 6, ey = dx * 6;
    g.beginPath(); g.moveTo(bx + ex + dx * 1, by + ey + dy * 1); g.lineTo(bx - dx * pull, by - dy * pull); g.lineTo(bx - ex + dx * 1, by - ey + dy * 1); g.stroke();
  } else if (p.atkKind === 'tsume' || p.atkKind === 'tsume2') {
    // 爪：赤い 3 本の引っかき跡。1 振りごとに左右を入れ替える
    const on = p.atkKind === 'tsume2' ? f <= 13 : f >= 2 && f <= 6;
    if (on) {
      const side = p.atkId % 2 ? 1 : -1;
      const cx = x + dx * 10, cy = y + 2 + dy * 10;
      g.strokeStyle = 'rgba(240,80,96,.9)'; g.lineWidth = 1;
      for (let k = -1; k <= 1; k++) {
        const ox = -dy * k * 3, oy = dx * k * 3;
        g.beginPath();
        g.moveTo(cx + ox - dy * 6 * side - dx * 4, cy + oy + dx * 6 * side - dy * 4);
        g.lineTo(cx + ox + dy * 6 * side + dx * 4, cy + oy - dx * 6 * side + dy * 4);
        g.stroke();
      }
    }
  } else if (p.atkKind === 'muchi') {
    // 鞭：振りかぶってから前へ伸ばし、また手もとへ戻す
    const reach = f < 7 ? -6 : f <= 10 ? 36 : Math.max(4, 36 - (f - 10) * 5);
    g.strokeStyle = '#3a1a22'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + dx * 4, y + 2 + dy * 4);
    g.quadraticCurveTo(x + dx * reach * 0.5 - dy * 4, y + 2 + dy * reach * 0.5 + dx * 4, x + dx * reach, y + 2 + dy * reach);
    g.stroke();
    if (f >= 7 && f <= 10) px(g, Math.round(x + dx * reach) - 1, Math.round(y + 2 + dy * reach) - 1, 3, 3, '#f06070');
  } else if (p.atkKind === 'muchi2') {
    // 溜め：鞭を振り回して周りを打つ
    const a = (f / 22) * Math.PI * 4 + Math.atan2(dy, dx);
    g.strokeStyle = 'rgba(240,96,112,.45)'; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y + 2, 28, a - 1.6, a); g.stroke();
    g.strokeStyle = '#3a1a22'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x, y + 2); g.lineTo(x + Math.cos(a) * 30, y + 2 + Math.sin(a) * 30); g.stroke();
  } else if (p.hero === 'yumi') {
    // 背中の弓
    const side = p.dir === 'l' ? 1 : -1;
    g.strokeStyle = '#8a5a30'; g.lineWidth = 1;
    g.beginPath(); g.arc(x + 4 * side, y + 2, 7, -1.3, 1.3); g.stroke();
  } else if (p.atkKind === 'kaku' || p.atkKind === 'kaku2') {
    // 拳（グローブ）：前へ突き出す。連続突きは左右の手を交互に出し、最後の一撃は大きく光る
    const k2 = p.atkKind === 'kaku2';
    const hitF = k2 ? [4, 9, 14, 20].find((h) => f >= h && f <= h + 4) : (f <= 6 ? 2 : undefined);
    if (hitF !== undefined) {
      const reach = 6 + Math.min(6, (f - hitF + 1) * 3);
      const side = k2 && [9, 20].includes(hitF) ? -1 : 1;
      const hx = x + dx * reach + dy * 3 * side, hy = y + 2 + dy * reach + dx * 3 * side;
      // 白いグローブ（縁を少し暗く）
      px(g, Math.round(hx) - 2, Math.round(hy) - 2, 5, 5, '#b9bcc6');
      px(g, Math.round(hx) - 1, Math.round(hy) - 1, 3, 3, '#f6f7fb');
      if (k2 && hitF === 20) {
        g.strokeStyle = 'rgba(255,240,180,.8)'; g.lineWidth = 2;
        g.beginPath(); g.arc(hx + dx * 3, hy + dy * 3, 6 + (f - 20), 0, Math.PI * 2); g.stroke();
      } else {
        g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(hx - dx * 6 + dy * 2, hy - dy * 6 + dx * 2); g.lineTo(hx - dx * 2 + dy * 2, hy - dy * 2 + dx * 2); g.stroke();
      }
    }
  } else if (p.atkKind === 'bume' || p.atkKind === 'bume2') {
    // 投げる手：振りかぶってから前へ
    const reach = f < 4 ? -4 : 7;
    px(g, Math.round(x + dx * reach) - 1, Math.round(y + 2 + dy * reach) - 1, 3, 3, '#f3cfae');
  } else if (p.hero === 'bume') {
    // 背中のブーメラン（投げている間は持っていない）
    if (!p.boomOut) {
      const side = p.dir === 'l' ? 1 : -1;
      g.strokeStyle = '#c98a2a'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x + 5 * side, y - 4); g.lineTo(x + 7 * side, y + 1); g.lineTo(x + 3 * side, y + 3); g.stroke();
    }
  } else if (p.hero === 'ken') {
    const side = p.dir === 'l' ? 1 : -1;
    px(g, x + 6 * side, y + 6, 1, 6, '#c9ced6');
    px(g, x + 6 * side - 1, y + 6, 3, 1, C.gold);
  }
  g.restore();
}

function drawHero(g, p, t, idx) {
  // やられた後の無敵の間は点滅させる
  if (p.inv > 0 && !p.down && (t >> 2) % 2) return;
  const x = Math.round(p.x), y = Math.round(p.y);
  if (!p.noShadow) shadow(g, x, y + 7, 5);
  if (p.down) {
    g.save();
    g.translate(x, y + 2);
    g.rotate(Math.PI / 2);
    { const d = heroPic({ hero: p.hero }, 'r', 0, 0); g.drawImage(d.img, d.x, d.y + d.h / 2 - 2, d.w, d.h); }
    g.restore();
    if (p.revive > 0) {
      g.strokeStyle = '#8ff0a0'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y - 14, 5, -Math.PI / 2, -Math.PI / 2 + (p.revive / 90) * Math.PI * 2); g.stroke();
    }
    return;
  }
  // 足は 7 画素進むごとに踏みかえる（歩く速さと足の運びを合わせる）。止まっているときは立ちのこま。シートの絵にはダッシュのこまがある
  const pic = heroPic(p, p.dir, x, y + 7);
  // ダッシュ中は、来た向きに薄い残像を 2 つ残す
  if (p.dash > 0) {
    const [dx, dy] = DV[p.dir];
    g.globalAlpha = 0.3;
    for (let k = 2; k >= 1; k--) g.drawImage(pic.img, pic.x - dx * k * 6, pic.y - dy * k * 6, pic.w, pic.h);
    g.globalAlpha = 1;
  }
  const behind = p.dir === 'u';
  if (behind) weapon(g, p, t);
  g.drawImage(pic.img, pic.x, pic.y, pic.w, pic.h);
  if (p.hurt > 0 && (t >> 1) % 2) {
    px(g, x - 5, y - 12, 10, 19, 'rgba(255,90,80,.35)');
  }
  if (!behind) weapon(g, p, t);
  // 溜め：足もとの円が埋まっていき、溜まりきると光る
  if (p.charge > 0) {
    const full = p.charge >= 45;
    g.strokeStyle = full ? ((t >> 2) % 2 ? '#fff6b8' : '#ffb347') : 'rgba(255,240,190,.8)';
    g.lineWidth = 2;
    g.beginPath(); g.ellipse(x, y + 7, 9, 4, 0, -Math.PI / 2, -Math.PI / 2 + Math.min(1, p.charge / 45) * Math.PI * 2); g.stroke();
  }
  // 2 人のときは頭の上に 1P・2P の印
  if (idx !== undefined) {
    const top = Math.min(y - 14, pic.y); // シートの絵は今の絵より背が高いので、印をこまの上の端より上に出す
    g.fillStyle = idx === 0 ? '#ffd27a' : '#8fd8ff';
    g.beginPath(); g.moveTo(x - 2, top - 2); g.lineTo(x + 2, top - 2); g.lineTo(x, top); g.fill();
  }
}

/* ---------- 敵 ---------- */

// 敵の絵の足もと（点の並びの中で、敵の場所に重ねる点）
const ANCHOR = {
  koke: [32, 36], toge: [32, 32], kinoko: [36, 40], kitsune: [36, 40],
  kaeru: [32, 38], hebi: [32, 36], hotaru: [32, 36], hinezumi: [36, 40], iwakame: [32, 34], hibana: [32, 34],
};

function drawEnemy(g, e, t) {
  const x = Math.round(e.x), y = Math.round(e.y);
  const flash = e.hurt > 0 && (t >> 1) % 2;
  const ai = WD.ENEMIES[e.type].ai;
  if (ai === 'boss') return drawBoss(g, e, t, flash);
  shadow(g, x, y + 6, 6);
  const z = Math.round(e.z || 0);
  // 姿を決める（同じ姿の絵は 1 度だけ作る）
  const st = {};
  if (ai === 'koke') st.sq = e.st === 'hop' ? 0 : Math.sin(t / 8 + e.id) > 0 ? 3 : 0;
  else if (ai === 'toge') st.aim = e.st === 'aim' && (t >> 2) % 2;
  else if (ai === 'kinoko') st.puff = e.st === 'puff' ? 1 + Math.round((24 - e.t) / 8) : 0;
  else if (ai === 'kitsune') { st.crouch = e.st === 'crouch'; st.dir = e.dir === 'l' ? 'l' : 'r'; st.glow = (t >> 3) % 4 !== 0; }
  const key = e.type + JSON.stringify(st);
  const cv = flash ? cached('f' + key, () => FA.flash(FA.ENEMY[e.type](st))) : cached('e' + key, () => FA.ENEMY[e.type](st));
  const [ax, ay] = ANCHOR[e.type];
  g.drawImage(cv, x - ax / SC, y - z - ay / SC, cv.width / SC, cv.height / SC);
  if (ai === 'toge' && e.st === 'dizzy') {
    const a = t / 6;
    disc(g, x + Math.cos(a) * 6, y - 11 + Math.sin(a) * 2, 1.2, '#ffe680');
    disc(g, x - Math.cos(a) * 6, y - 11 - Math.sin(a) * 2, 1.2, '#ffe680');
  }
  if (e.hp < e.maxHp) {
    px(g, x - 6, y - 13, 12, 1.5, 'rgba(0,0,0,.6)');
    px(g, x - 6, y - 13, Math.max(0.5, 12 * e.hp / e.maxHp), 1.5, '#f06a5a');
  }
}

function drawBoss(g, e, t, flash) {
  const x = Math.round(e.x), y = Math.round(e.y);
  const tired = e.st === 'tired';
  if (e.type === 'nushi') {
    // 根（ゆらゆら伸び縮みするので毎刻み描く）
    g.fillStyle = '#3e2a1c';
    for (let k = -3; k <= 3; k++) {
      const len = 10 + Math.abs(Math.sin(t / 30 + k)) * 4;
      g.fillRect(x + k * 6 - 1, y + 14, 2.5, len);
      g.fillRect(x + k * 6 - 1 + Math.sign(k) * 1.5, y + 14 + len - 1.5, 2.5, 1.5);
    }
  }
  // 沼の主が跳んでいる間は、影だけが地面に残る
  const z = e.z || 0;
  shadow(g, x, y + 22, Math.max(8, 22 - z / 3));
  const st = { tired, blink: (t >> 3) % 2 === 1, open: e.st === 'seeds' || e.st === 'summon' || e.st === 'wake' };
  const key = e.type + JSON.stringify(st);
  const make = () => FA.BOSS_ART[e.type](st);
  const cv = flash ? cached('f' + key, () => FA.flash(make())) : cached('b' + key, make);
  g.drawImage(cv, x - 88 / SC, y - z - 120 / SC, cv.width / SC, cv.height / SC);
}


/* ---------- 飛び道具・拾い物 ---------- */

function drawShot(g, sh, t) {
  const x = Math.round(sh.x), y = Math.round(sh.y);
  if (sh.k === 'bolt') {
    disc(g, x, y, 3, 'rgba(255,246,184,.45)');
    px(g, x - 1, y - 1, 3, 3, (t >> 1) % 2 ? '#fff6b8' : '#ffffff');
  } else if (sh.k === 'arrow') {
    // 矢：飛ぶ向きに沿った細い棒と、明るい矢じり
    const a = sh.a || 0, c = Math.cos(a), sn = Math.sin(a);
    g.strokeStyle = '#d8c08a'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x - c * 7, y - sn * 7); g.lineTo(x + c * 2, y + sn * 2); g.stroke();
    px(g, Math.round(x + c * 3) - 1, Math.round(y + sn * 3) - 1, 2, 2, '#f4f6fa');
    px(g, Math.round(x - c * 7), Math.round(y - sn * 7), 1, 1, '#e05050');
  } else if (sh.k === 'boom' || sh.k === 'boom2') {
    // ブーメラン：く の字の板が回る
    const big = sh.k === 'boom2';
    const r = big ? 7 : 4;
    const a = t * 0.6;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.lineCap = 'round';
    g.strokeStyle = '#4a2a14'; g.lineWidth = big ? 4 : 3;
    g.beginPath(); g.moveTo(-r, -r * 0.4); g.lineTo(0, 0); g.lineTo(-r * 0.4, r); g.stroke();
    g.strokeStyle = big ? '#ffd27a' : '#e0a050'; g.lineWidth = big ? 2 : 1.5;
    g.beginPath(); g.moveTo(-r, -r * 0.4); g.lineTo(0, 0); g.lineTo(-r * 0.4, r); g.stroke();
    g.restore();
    if (big) disc(g, x, y, 9, 'rgba(255,210,122,.18)');
  } else if (sh.k === 'spore') {
    disc(g, x, y, 2, '#c58bff');
    px(g, x - 1, y - 1, 1, 1, '#f0dcff');
  } else if (sh.k === 'wisp') {
    disc(g, x, y, 3, 'rgba(110,210,240,.4)');
    disc(g, x, y, 1.8, (t >> 2) % 2 ? '#c8f4ff' : '#8ae0ff');
  } else if (sh.k === 'ember') {
    disc(g, x, y, 3.2, 'rgba(255,120,30,.45)');
    disc(g, x, y, 2, (t >> 1) % 2 ? '#ffd060' : '#ff8a20');
  } else if (sh.k === 'bubble') {
    g.strokeStyle = '#c8f0e0'; g.lineWidth = 0.75;
    g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.stroke();
    px(g, x - 1.5, y - 1.5, 1, 1, '#ffffff');
  } else {
    disc(g, x, y, 3, '#2a1a0e');
    disc(g, x, y, 2, '#9a6a3a');
  }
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
      g.strokeStyle = 'rgba(143,240,160,' + (1 - k) + ')'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(f.x, f.y + 4, 8 + f.t * 1.4, 4 + f.t * 0.7, 0, 0, Math.PI * 2); g.stroke();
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
    d.fillStyle = 'rgba(8,10,30,' + roomDark(WD.roomAtCell(cx, cy), view) + ')';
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
    else if (en.k === 'swap') g.drawImage(HS.frame(en.hero, 'd', 0) || heroSprite(en.hero, 'd', 0), x - 5.6, y - 8, 11.2, 14);
    else { px(g, x - 3, y - 3, 1, 1, '#ddd'); g.strokeStyle = '#ddd'; g.beginPath(); g.moveTo(x - 3, y - 3); g.lineTo(x + 3, y + 3); g.moveTo(x + 3, y - 3); g.lineTo(x - 3, y + 3); g.stroke(); }
    g.globalAlpha = 1;
    if (en.k === 'item') text(g, en.count, x + 6, y + 3, '#fff6d0');
    if (on && (t >> 4) % 2 === 0) { g.strokeStyle = '#ffd27a'; g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.stroke(); }
  });
  g.restore();
}

// 主人公を選ぶ画面などに出す絵（下向きの立ちのこまをそのまま写す。どちらの絵も横 4 : 縦 5）
function portrait(cv, hero) {
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, cv.width, cv.height);
  const sheet = HS.frame(hero, 'd', 0);
  g.drawImage(sheet || heroSprite(hero, 'd', 0), 0, 0, cv.width, cv.height);
  if (!sheet) HS.onReady(hero, () => portrait(cv, hero));
}

window.MAArt = { SC, renderCell, cellKey, visibleCells, animTiles, drawHero, drawEnemy, drawShot, drawPickup, drawFx, lights, drawRing, portrait, text, C };
})();
