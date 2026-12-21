/* ミツトモシ：絵（地形のマス・主人公 3 人・敵・ボス・飛び道具・拾い物・効果・暗がりと灯り）。
   画像ファイルは持たず、Canvas に 1px 単位の点と図形で描く。描くだけで、ゲームの進みには触らない */
(function () {
'use strict';
const WD = window.MAWorld;
const { TILE, COLS, ROWS, W, H } = WD;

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

function px(g, x, y, w, h, c) {
  g.fillStyle = c;
  g.fillRect(x | 0, y | 0, w, h);
}

// 足もとの影。円だと体の一部に見えるので、平たい楕円にする
function shadow(g, cx, cy, r) {
  g.fillStyle = 'rgba(0,0,0,.28)';
  for (let dy = -1; dy <= 1; dy++) {
    const w = Math.round(r * Math.sqrt(1 - (dy * dy) / 4));
    g.fillRect((cx - w) | 0, (cy + dy) | 0, w * 2, 1);
  }
}

function disc(g, cx, cy, r, c) {
  g.fillStyle = c;
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.round(Math.sqrt(r * r - dy * dy));
    g.fillRect((cx - w) | 0, (cy + dy) | 0, w * 2, 1);
  }
}

/* ---------- 地形 ---------- */

function grassTile(g, x, y, tx, ty) {
  px(g, x, y, TILE, TILE, C.grass);
  for (let k = 0; k < 5; k++) {
    const hsh = hash(tx, ty, k);
    const ox = hsh % 15, oy = (hsh >>> 8) % 15;
    px(g, x + ox, y + oy, 1, 2, k % 2 ? C.grassD : C.grassL);
  }
}

function baseTile(g, room, tx, ty) {
  const x = tx * TILE, y = ty * TILE;
  const ch = WD.tileAt(room, tx, ty);
  switch (ch) {
    case ':':
      px(g, x, y, TILE, TILE, C.path);
      for (let k = 0; k < 4; k++) {
        const hsh = hash(tx, ty, k + 9);
        px(g, x + hsh % 14, y + (hsh >>> 8) % 14, 2, 1, k % 2 ? C.pathD : C.pathL);
      }
      break;
    case '_':
      px(g, x, y, TILE, TILE, C.stone);
      px(g, x, y + 7, TILE, 1, C.stoneD);
      px(g, x + ((ty % 2) ? 4 : 11), y, 1, 7, C.stoneD);
      px(g, x + ((ty % 2) ? 11 : 4), y + 8, 1, 8, C.stoneD);
      px(g, x + 1, y + 1, 3, 1, C.stoneL);
      break;
    case 'x':
      px(g, x, y, TILE, TILE, C.wall);
      for (let r = 0; r < 4; r++) {
        px(g, x, y + r * 4 + 3, TILE, 1, C.wallD);
        px(g, x + ((r + tx) % 2 ? 3 : 10), y + r * 4, 1, 3, C.wallD);
      }
      if (hash(tx, ty, 3) % 3 === 0) px(g, x + 2, y, 5, 2, C.moss);
      break;
    case '~':
    case '=':
    case 'S':
      px(g, x, y, TILE, TILE, ch === 'S' ? C.spring : C.water);
      break;
    default:
      grassTile(g, x, y, tx, ty);
  }
}

function treeTile(g, room, tx, ty) {
  const x = tx * TILE, y = ty * TILE;
  px(g, x, y, TILE, TILE, C.tree);
  const j = hash(tx, ty, 1);
  disc(g, x + 8 + (j % 3) - 1, y + 7, 9, C.canopyD);
  disc(g, x + 8 + (j % 3) - 1, y + 6, 8, C.canopy);
  disc(g, x + 6 + (j % 2), y + 4, 4, C.canopyL);
  px(g, x + 4 + (j % 5), y + 3, 2, 1, '#5d9a52');
}

function decoTile(g, room, tx, ty, view) {
  const x = tx * TILE, y = ty * TILE;
  const ch = WD.tileAt(room, tx, ty);
  switch (ch) {
    case '#': treeTile(g, room, tx, ty); break;
    case '*':
      for (let k = 0; k < 3; k++) {
        const hsh = hash(tx, ty, k + 20);
        const fx = x + 2 + hsh % 11, fy = y + 2 + (hsh >>> 8) % 11;
        const col = ['#f2d16b', '#e98ab0', '#f4f1e6'][k];
        px(g, fx, fy, 3, 1, col); px(g, fx + 1, fy - 1, 1, 3, col); px(g, fx + 1, fy, 1, 1, '#c0703a');
      }
      break;
    case '"':
      for (let k = 0; k < 6; k++) {
        const hsh = hash(tx, ty, k + 30);
        const bx = x + 1 + hsh % 14, by = y + 6 + (hsh >>> 8) % 8;
        px(g, bx, by, 1, 5, k % 2 ? '#2a5628' : '#64a650');
        px(g, bx + 1, by + 1, 1, 4, '#27502a');
      }
      break;
    case 'o':
      grassTile(g, x, y, tx, ty);
      disc(g, x + 8, y + 10, 6, 'rgba(0,0,0,.25)');
      disc(g, x + 8, y + 8, 7, C.rockD);
      disc(g, x + 8, y + 7, 6, C.rock);
      disc(g, x + 6, y + 5, 2, C.rockL);
      px(g, x + 9, y + 9, 3, 1, C.rockD);
      break;
    case '=': {
      // 橋の板は流れを横切る向き（東西の橋なので縦の板を並べる）
      px(g, x, y + 1, TILE, 14, C.wood);
      for (let k = 0; k < 4; k++) px(g, x + k * 4 + 3, y + 1, 1, 14, C.woodD);
      px(g, x, y + 1, TILE, 1, C.woodL);
      px(g, x, y + 14, TILE, 1, C.woodD);
      break;
    }
    case 'L': {
      grassTile(g, x, y, tx, ty);
      const lit = view.lit.includes(room);
      disc(g, x + 8, y + 14, 5, 'rgba(0,0,0,.25)');
      px(g, x + 5, y + 12, 6, 3, C.stoneD);
      px(g, x + 7, y + 8, 2, 4, C.stone);
      px(g, x + 3, y + 4, 10, 5, C.stone);
      px(g, x + 5, y + 5, 6, 3, lit ? C.flame : '#3b3a40');
      px(g, x + 2, y + 2, 12, 2, C.stoneD);
      px(g, x + 6, y + 0, 4, 2, C.stoneD);
      break;
    }
    case 'C': {
      grassTile(g, x, y, tx, ty);
      const open = view.opened.includes(room);
      disc(g, x + 8, y + 13, 6, 'rgba(0,0,0,.25)');
      px(g, x + 2, y + 6, 12, 8, open ? C.woodD : C.wood);
      px(g, x + 2, y + 9, 12, 1, C.gold);
      if (open) { px(g, x + 2, y + 2, 12, 4, C.woodL); px(g, x + 3, y + 6, 10, 2, '#2a1a0e'); }
      else { px(g, x + 2, y + 4, 12, 3, C.woodL); px(g, x + 7, y + 8, 2, 3, C.gold); }
      break;
    }
    case 'G': {
      if (view.allLit) { baseTile(g, room, tx, ty); px(g, x, y, TILE, TILE, C.stone); break; }
      px(g, x, y, TILE, TILE, C.thorn);
      for (let k = 0; k < 5; k++) {
        const hsh = hash(tx, ty, k + 40);
        px(g, x + hsh % 14, y + (hsh >>> 8) % 14, 3, 1, C.thornL);
        px(g, x + (hsh >>> 4) % 15, y + (hsh >>> 12) % 15, 1, 1, C.thornT);
      }
      break;
    }
  }
}

// 部屋の動かない部分を 1 枚の絵にしておく（毎刻み全部のマスを描かないように）
function renderRoom(room, view) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < COLS; tx++) baseTile(g, room, tx, ty);
  for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < COLS; tx++) decoTile(g, room, tx, ty, view);
  return cv;
}

// 水のさざなみと泉のきらめき（毎刻み描く）
function animTiles(g, room, t) {
  const def = WD.ROOMS[room];
  for (let ty = 0; ty < ROWS; ty++) {
    const row = def.rows[ty];
    for (let tx = 0; tx < COLS; tx++) {
      const ch = row[tx];
      const x = tx * TILE, y = ty * TILE;
      if (ch === '~') {
        const o = ((t >> 3) + tx * 3 + ty * 5) % 16;
        px(g, x + o, y + 4, 4, 1, C.waterL);
        px(g, x + ((o + 8) % 16), y + 11, 3, 1, C.waterL);
        px(g, x + ((o + 4) % 16), y + 8, 2, 1, C.waterD);
      } else if (ch === 'S') {
        if (((t >> 4) + tx + ty * 2) % 5 === 0) px(g, x + (hash(tx, ty, t >> 4) % 13) + 1, y + (hash(ty, tx, t >> 4) % 13) + 1, 2, 2, C.springL);
      }
    }
  }
}

/* ---------- 主人公 ----------
   16×16 の型（体 12 行 + 足 3 行）に色を当てはめる。向きは下（d）・上（u）・右（r）。左は右を左右反転して使う。
   色の記号は主人公ごとに pal で決める（h 髪 s 肌 k 目 m 頬 c 上着 d 下の服 l 脚 b 靴 など）。足は歩く 2 こま */
const HERO_SPRITES = {
  // 剣士：赤い髪の少年、青い上着
  ken: {
    pal: { h: '#b4452c', s: '#f0c9a0', k: '#1a1420', c: '#3a6fb8', d: '#22457c', w: '#e6bf52', b: '#4a3020', l: '#22457c' },
    d: [
      '................', '.....hhhhhh.....', '....hhhhhhhh....',
      '....hhhhhhhh....', '....hssssssh....', '....skssssks....',
      '.....ssssss.....', '.....dccccd.....', '....cccccccc....',
      '...scccwwcccs...', '...sccccccccs...', '....dddddddd....',
    ],
    u: [
      '................', '.....hhhhhh.....', '....hhhhhhhh....',
      '....hhhhhhhh....', '....hhhhhhhh....', '....hhhhhhhh....',
      '.....hhhhhh.....', '.....dccccd.....', '....cccccccc....',
      '...sccccccccs...', '...sccccccccs...', '....dddddddd....',
    ],
    r: [
      '................', '......hhhhh.....', '.....hhhhhhh....',
      '.....hhhhhhhh...', '.....hhhsssss...', '.....hhssskss...',
      '......hsssss....', '......dcccd.....', '.....ccccccs....',
      '.....ccwwccs....', '.....cccccc.....', '.....dddddd.....',
    ],
    legs: {
      d: [['....ll....ll....', '....bb....bb....', '...bbb....bbb...'], ['.....ll..ll.....', '.....bb..bb.....', '.....bb..bb.....']],
      r: [['.....ll..ll.....', '.....bb..bb.....', '....bbb..bbb....'], ['......llll......', '.......bb.......', '......bbb.......']],
    },
  },
  // 槍使い：明るい短髪、白い上着と金の首飾り、肩から青い布、切れ込みのある長い青のスカート
  yari: {
    pal: { h: '#d6a648', s: '#f0c9a0', k: '#2a1a18', m: '#ee9a96', c: '#f6f3ee', g: '#2f6fd0', w: '#e6bf52', d: '#3a7fe0', b: '#e6bf52', l: '#f0c9a0' },
    d: [
      '................', '.....hhhhhh.....', '....hhhhhhhh....',
      '....hhhhhhhh....', '....hhsssshh....', '....skssssks....',
      '....hmssssmh....', '.....swwwwsg....', '....ccccccggg...',
      '...sccwwccsgg...', '....dddddddgg...', '...ddddsddddg...',
    ],
    u: [
      '................', '.....hhhhhh.....', '....hhhhhhhh....',
      '....hhhhhhhh....', '....hhhhhhhh....', '....hhhhhhhh....',
      '.....hhhhhh.....', '....gccccccc....', '...gggcccccc....',
      '...ggsccwwccs...', '...ggddddddd....', '...gddddddddd...',
    ],
    r: [
      '................', '......hhhhh.....', '.....hhhhhhh....',
      '.....hhhhhhhh...', '.....hhhhssss...', '.....hhssskss...',
      '......hsssms....', '.....ggswws.....', '....gggcccccs...',
      '....ggccwwccs...', '....gddddddd....', '....dddddddd....',
    ],
    legs: {
      d: [['...dddsdddddg...', '...dddsdddddd...', '....bb....bb....'], ['...ddddsddddg...', '...dddddsdddd...', '.....bb..bb.....']],
      r: [['....ddddsddd....', '....dddddsdd....', '.....bb..bb.....'], ['....dddddddd....', '....ddddsddd....', '......bbb.......']],
    },
  },
  // 術師：長い巻き髪、白い上着に桃色の羽織、腰の帯、くるぶしまでの淡いスカート
  jutsu: {
    pal: { h: '#7a4428', g: '#a8683c', s: '#f3d2b3', k: '#3a1a22', m: '#f09aa6', c: '#f8f2ea', e: '#f0a0b4', a: '#e0487a', d: '#cfc8dc', w: '#e6bf52', b: '#d8c09a', l: '#cfc8dc' },
    d: [
      '.....hhhhhh.....', '....hhhhhhhh....', '...hhghhhhghh...',
      '...hhhhhhhhhh...', '..hhhsssssshhh..', '..hhsksssskshh..',
      '..hghmssssmhgh..', '..hhheccccehhh..', '..hheecccceehh..',
      '...eesccccsee...', '....eaaaaaae....', '...dddaddaddd...',
    ],
    u: [
      '.....hhhhhh.....', '....hhhhhhhh....', '...hhhhhhhhhh...',
      '...hhhhhhhhhh...', '..hhhhhhhhhhhh..', '..hhhhhhhhhhhh..',
      '..hhghhhhhhghh..', '..hhhhhhhhhhhh..', '..ehhhhhhhhhhe..',
      '...eehhhhhhee...', '....eaaaaaae....', '...dddddddddd...',
    ],
    r: [
      '......hhhhh.....', '.....hhhhhhh....', '....hhhhghhhh...',
      '....hhhhhhhhh...', '...hhhhhsssss...', '...hhhhssskss...',
      '...hghhhsssms...', '...hhhhheccc....', '...hhhheeccce...',
      '....hhheecccs...', '.....eaaaaa.....', '....dddddddd....',
    ],
    legs: {
      d: [['...dddddddddd...', '..dddddddddddd..', '....bb....bb....'], ['...dddddddddd...', '..dddddddddddd..', '.....bb..bb.....']],
      r: [['....dddddddd....', '...ddddddddd....', '.....bb..bb.....'], ['....dddddddd....', '....dddddddd....', '......bbb.......']],
    },
  },
  // ブーメラン使い：格子柄のベレー帽、赤茶の髪、橙の上着に黒い羽織、格子柄のスカート
  bume: {
    pal: { a: '#c98a2a', g: '#2f9a9a', h: '#b8642e', s: '#f3cfae', k: '#2a1a18', m: '#ee9a96', c: '#f07a2a', e: '#23202a', d: '#3aa0c8', n: '#3f8a3a', w: '#f0c23a', b: '#23202a', l: '#f3cfae' },
    d: [
      '....aaaaaaaa....', '...aaaaaaaaaa...', '...gggggggggg...',
      '...hhhhhhhhhh...', '...hhsssssshh...', '..whskssssksh...',
      '..hhhmssssmhhh..', '..hheecccceehh..', '...eeccccccee...',
      '...esccccccse...', '....ssssssss....', '...dndndndndn...',
    ],
    u: [
      '....aaaaaaaa....', '...aaaaaaaaaa...', '...gggggggggg...',
      '...hhhhhhhhhh...', '...hhhhhhhhhh...', '...hhhhhhhhhh...',
      '..hhhhhhhhhhhh..', '..hheeeeeeeehh..', '...eeeeeeeeee...',
      '...seeeeeeees...', '....ssssssss....', '...dndndndndn...',
    ],
    r: [
      '.....aaaaaaa....', '....aaaaaaaaa...', '....ggggggggg...',
      '....hhhhhhhh....', '....hhhhsssss...', '....hhhssskss...',
      '...hhhhsssms....', '...hhheccc......', '....heeccccc....',
      '.....eecccse....', '.....ssssss.....', '....dndndndn....',
    ],
    legs: {
      d: [['....ll....ll....', '....bb....bb....', '...bbb....bbb...'], ['.....ll..ll.....', '.....bb..bb.....', '.....bb..bb.....']],
      r: [['.....ll..ll.....', '.....bb..bb.....', '....bbb..bbb....'], ['......llll......', '.......bb.......', '......bbb.......']],
    },
  },
  // 格闘家：濃い茶色の短い髪（前髪で片目が隠れる）、白い T シャツと帯、黒いショートパンツ、白いグローブと運動靴
  kaku: {
    pal: { h: '#4a3020', s: '#f3cfae', k: '#2a1a18', m: '#ee9a96', c: '#f6f6f4', e: '#c9c9cf', a: '#eceef4', w: '#d6d6dc', d: '#34343e', b: '#f0f0f0', l: '#f3cfae' },
    d: [
      '................', '.....hhhhhh.....', '....hhhhhhhh....',
      '....hhhhhhhh....', '....hhhssssh....', '....hhssssks....',
      '....hhmssssm....', '.....ecccce.....', '....cccccccc....',
      '..aaccccccccaa..', '..aawwwwwwwwaa..', '....dddddddd....',
    ],
    u: [
      '................', '.....hhhhhh.....', '....hhhhhhhh....',
      '....hhhhhhhh....', '....hhhhhhhh....', '....hhhhhhhh....',
      '.....hhhhhh.....', '.....ecccce.....', '....cccccccc....',
      '..aaccccccccaa..', '..aawwwwwwwwaa..', '....dddddddd....',
    ],
    r: [
      '................', '......hhhhh.....', '.....hhhhhhh....',
      '.....hhhhhhhh...', '.....hhhhhsss...', '.....hhhssks....',
      '......hssssm....', '......ecccc.....', '.....cccccc.....',
      '.....ccccccaa...', '.....wwwwwwaa...', '.....dddddd.....',
    ],
    legs: {
      d: [['....ll....ll....', '....bb....bb....', '...bbb....bbb...'], ['.....ll..ll.....', '.....bb..bb.....', '.....bb..bb.....']],
      r: [['.....ll..ll.....', '.....bb..bb.....', '....bbb..bbb....'], ['......llll......', '.......bb.......', '......bbb.......']],
    },
  },
  // 弓使い：赤茶の長い髪、白い高い襟の上着に銀の首飾り、透ける黒い袖、黒い長いスカート
  yumi: {
    pal: { h: '#7a3a2e', s: '#f3d2b8', k: '#2a1a18', m: '#ee9a9a', c: '#f4f2f0', e: '#3a3440', a: '#c8ccd8', d: '#26232c', b: '#1c1a20', l: '#26232c' },
    d: [
      '.....hhhhhh.....', '....hhhhhhhh....', '...hhhhhhhhhh...',
      '...hhhhhhhhhh...', '...hhsssssshh...', '...hskssssksh...',
      '...hhmssssmhh...', '...hhhcccchhh...', '...ehcccacche...',
      '...eeccccccee...', '...eeddddddee...', '...dddddddddd...',
    ],
    u: [
      '.....hhhhhh.....', '....hhhhhhhh....', '...hhhhhhhhhh...',
      '...hhhhhhhhhh...', '...hhhhhhhhhh...', '...hhhhhhhhhh...',
      '...hhhhhhhhhh...', '...hhhhhhhhhh...', '...ehhhhhhhhe...',
      '...eehhhhhhee...', '...eeddddddee...', '...dddddddddd...',
    ],
    r: [
      '......hhhhh.....', '.....hhhhhhh....', '....hhhhhhhhh...',
      '....hhhhhhhhh...', '....hhhhsssss...', '....hhhssskss...',
      '....hhhsssms....', '....hhhhcccc....', '....hhheccac....',
      '.....heeccce....', '.....eeddddd....', '....dddddddd....',
    ],
    legs: {
      d: [['...dddddddddd...', '...dddddddddd...', '....bb....bb....'], ['...dddddddddd...', '...dddddddddd...', '.....bb..bb.....']],
      r: [['....dddddddd....', '....dddddddd....', '.....bb..bb.....'], ['....dddddddd....', '....dddddddd....', '......bbb.......']],
    },
  },
  // 爪使い：赤いリボンのお団子髪、黒い上着に赤い胴着、黒いひだのスカート、赤い爪
  tsume: {
    pal: { h: '#3a2420', s: '#f3d2b8', k: '#1c1418', m: '#ee9a9a', a: '#d02a3a', g: '#2a2230', c: '#26222c', e: '#9a2234', d: '#2c2832', w: '#d02a3a', b: '#1c1a20', l: '#f3d2b8' },
    d: [
      '..aa.hhhhhh.aa..', '...aahhhhhhaa...', '...hhhhhhhhhh...',
      '...hhhhhhhhhh...', '...hhsssssshh...', '...hskssssksh...',
      '....hmssssmh....', '.....skkkks.....', '....sccccccs....',
      '...sceeeeeecs...', '..wsdddeedddsw..', '...dddddddddd...',
    ],
    u: [
      '..aa.hhhhhh.aa..', '...aahhhhhhaa...', '...hhhhhhhhhh...',
      '...hhhhhhhhhh...', '...hhhhhhhhhh...', '...hhhhhhhhhh...',
      '....hhhhhhhh....', '.....skkkks.....', '....sccccccs....',
      '...sccccccccs...', '..wsddddddddsw..', '...dddddddddd...',
    ],
    r: [
      '.....aahhhhh....', '.....hhhhhhha...', '....hhhhhhhhh...',
      '....hhhhhhhhh...', '....hhhhsssss...', '.....hhssskss...',
      '......hsssms....', '......skkkk.....', '.....scccccs....',
      '.....ceeeecs....', '.....ddeeddsw...', '....dddddddd....',
    ],
    legs: {
      d: [['....ll....ll....', '....bb....bb....', '...bbb....bbb...'], ['.....ll..ll.....', '.....bb..bb.....', '.....bb..bb.....']],
      r: [['.....ll..ll.....', '.....bb..bb.....', '....bbb..bbb....'], ['......llll......', '.......bb.......', '......bbb.......']],
    },
  },
  // 鞭使い：黒い角飾りと短い黒髪、黒い羽織に赤い胴着、赤と黒の段のスカート、黒いタイツ
  muchi: {
    pal: { g: '#1e1a22', h: '#2e2224', s: '#f3d2b8', k: '#1c1418', m: '#ee9a9a', c: '#8a1f2e', e: '#25212a', d: '#a8283a', n: '#2a2630', b: '#1c1a20', l: '#2e2a34' },
    d: [
      '..g..........g..', '..gg.hhhhhh.gg..', '...ghhhhhhhhg...',
      '....hhhhhhhh....', '...hhssssssh....', '...hskssssks....',
      '...hhmssssm.....', '.....skkkks.....', '....eeeccccs....',
      '...eeecccccs....', '...ndndndndnd...', '...dndndndndn...',
    ],
    u: [
      '..g..........g..', '..gg.hhhhhh.gg..', '...ghhhhhhhhg...',
      '....hhhhhhhh....', '....hhhhhhhh....', '....hhhhhhhh....',
      '.....hhhhhh.....', '.....skkkks.....', '....eeeeeccc....',
      '...eeeeeecccs...', '...ndndndndnd...', '...dndndndndn...',
    ],
    r: [
      '.......g........', '......gghhh.....', '.....hhghhhh....',
      '.....hhhhhhhh...', '.....hhhsssss...', '.....hhssskss...',
      '......hsssms....', '......skkkk.....', '.....eeeccc.....',
      '.....eeecccs....', '....ndndndnd....', '....dndndndn....',
    ],
    legs: {
      d: [['....ll....ll....', '....bb....bb....', '...bbb....bbb...'], ['.....ll..ll.....', '.....bb..bb.....', '.....bb..bb.....']],
      r: [['.....ll..ll.....', '.....bb..bb.....', '....bbb..bbb....'], ['......llll......', '.......bb.......', '......bbb.......']],
    },
  },
};

const spriteCache = new Map();
function heroSprite(hero, dir, frame) {
  const key = hero + dir + frame;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = 16; cv.height = 16;
  const g = cv.getContext('2d');
  const base = dir === 'l' ? 'r' : dir;
  const sp = HERO_SPRITES[hero];
  const rows = sp[base].concat(sp.legs[base === 'u' ? 'd' : base][frame]);
  rows.forEach((row, y) => {
    for (let x = 0; x < 16; x++) {
      const col = sp.pal[row[x]];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(dir === 'l' ? 15 - x : x, y, 1, 1);
    }
  });
  spriteCache.set(key, cv);
  return cv;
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
    g.drawImage(heroSprite(p.hero, 'r', 0), -8, -8);
    g.restore();
    if (p.revive > 0) {
      g.strokeStyle = '#8ff0a0'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y - 10, 5, -Math.PI / 2, -Math.PI / 2 + (p.revive / 90) * Math.PI * 2); g.stroke();
    }
    return;
  }
  // 足は 7 画素進むごとに踏みかえる（歩く速さと足の運びを合わせる）
  const frame = p.walk ? Math.floor(p.walk / 7) % 2 : 0;
  // ダッシュ中は、来た向きに薄い残像を 2 つ残す
  if (p.dash > 0) {
    const [dx, dy] = DV[p.dir];
    g.globalAlpha = 0.3;
    for (let k = 2; k >= 1; k--) g.drawImage(heroSprite(p.hero, p.dir, frame), x - 8 - dx * k * 6, y - 9 - dy * k * 6);
    g.globalAlpha = 1;
  }
  const behind = p.dir === 'u';
  if (behind) weapon(g, p, t);
  g.drawImage(heroSprite(p.hero, p.dir, frame), x - 8, y - 9);
  if (p.hurt > 0 && (t >> 1) % 2) {
    px(g, x - 5, y - 8, 10, 15, 'rgba(255,90,80,.35)');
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
    px(g, x - 1, y - 14, 3, 2, idx === 0 ? '#ffd27a' : '#8fd8ff');
  }
}

/* ---------- 敵 ---------- */

function eyes(g, x, y, gap, col) {
  px(g, x - gap - 1, y, 2, 2, '#fff');
  px(g, x + gap - 1, y, 2, 2, '#fff');
  px(g, x - gap, y + 1, 1, 1, col || C.ink);
  px(g, x + gap, y + 1, 1, 1, col || C.ink);
}

function drawEnemy(g, e, t) {
  const x = Math.round(e.x), y = Math.round(e.y);
  const flash = e.hurt > 0 && (t >> 1) % 2;
  if (e.type === 'nushi') return drawBoss(g, e, t, flash);
  shadow(g, x, y + 6, 6);
  const z = Math.round(e.z || 0);
  if (e.type === 'koke') {
    const sq = e.st === 'hop' ? 0 : Math.sin(t / 8 + e.id) > 0 ? 1 : 0;
    disc(g, x, y - z + 1, 6, flash ? '#fff' : '#2f6a2a');
    disc(g, x, y - z, 6 - sq, flash ? '#fff' : '#4f9a3c');
    px(g, x - 3, y - z - 5, 2, 1, '#8fd06a'); px(g, x + 2, y - z - 4, 2, 1, '#8fd06a'); px(g, x - 1, y - z - 6, 2, 1, '#a6e07a');
    eyes(g, x, y - z - 1, 2);
  } else if (e.type === 'toge') {
    const body = flash ? '#fff' : e.st === 'aim' && (t >> 2) % 2 ? '#b34a2a' : '#7a4a2a';
    for (let k = -1; k <= 1; k++) { px(g, x - 7, y + k * 3, 2, 1, '#3a2414'); px(g, x + 5, y + k * 3, 2, 1, '#3a2414'); }
    disc(g, x, y, 6, body);
    px(g, x - 5, y - 1, 10, 1, '#4a2c18');
    for (let k = -2; k <= 2; k++) px(g, x + k * 2, y - 7 + Math.abs(k), 1, 3, '#e6d6b2');
    eyes(g, x, y + 2, 2, e.st === 'aim' ? '#ff3a2a' : C.ink);
    if (e.st === 'dizzy') {
      const a = t / 6;
      px(g, x + Math.cos(a) * 6, y - 10 + Math.sin(a) * 2, 2, 2, '#ffe680');
      px(g, x - Math.cos(a) * 6, y - 10 - Math.sin(a) * 2, 2, 2, '#ffe680');
    }
  } else if (e.type === 'kinoko') {
    const puff = e.st === 'puff' ? 1 + Math.round((24 - e.t) / 8) : 0;
    px(g, x - 3, y - 1, 6, 7, flash ? '#fff' : '#e8dcc0');
    disc(g, x, y - 4, 6 + puff, flash ? '#fff' : '#2f8f8a');
    px(g, x - 6 - puff, y - 3, 12 + puff * 2, 2, '#246e6a');
    px(g, x - 3, y - 7, 2, 2, '#bff0e6'); px(g, x + 2, y - 6, 2, 2, '#bff0e6');
    eyes(g, x, y + 1, 2);
  } else if (e.type === 'kitsune') {
    const low = e.st === 'crouch' ? 2 : 0;
    const side = e.dir === 'l' ? -1 : 1;
    const body = flash ? '#fff' : '#3a2a55';
    px(g, x - 6 * side - (side < 0 ? 5 : 0), y - 3 + low, 6, 3, '#4d3a70');
    px(g, x - 9 * side - (side < 0 ? 2 : 0), y - 6 + low, 3, 4, '#d9c7f2');
    disc(g, x, y + low, 5, body);
    px(g, x + 3 * side - 2, y - 6 + low, 5, 5, body);
    px(g, x + 2 * side - 1, y - 9 + low, 2, 3, body);
    px(g, x + 5 * side - 1, y - 9 + low, 2, 3, body);
    px(g, x + 4 * side - 1, y - 4 + low, 2, 1, (t >> 3) % 4 ? '#ff6ad5' : '#ffd0f0');
  }
  if (e.hp < e.maxHp) {
    px(g, x - 6, y - 12, 12, 2, 'rgba(0,0,0,.6)');
    px(g, x - 6, y - 12, Math.max(1, Math.round(12 * e.hp / e.maxHp)), 2, '#f06a5a');
  }
}

function drawBoss(g, e, t, flash) {
  const x = Math.round(e.x), y = Math.round(e.y);
  const tired = e.st === 'tired';
  // 根
  g.fillStyle = '#3e2a1c';
  for (let k = -3; k <= 3; k++) {
    const len = 10 + Math.abs(Math.sin(t / 30 + k)) * 4;
    g.fillRect(x + k * 6 - 1, y + 14, 3, len);
    g.fillRect(x + k * 6 - 1 + Math.sign(k) * 2, y + 14 + len - 2, 3, 2);
  }
  shadow(g, x, y + 22, 22);
  const bark = flash ? '#fff' : '#5a3d28';
  px(g, x - 18, y - 16, 36, 34, bark);
  px(g, x - 20, y - 6, 40, 22, bark);
  for (let k = 0; k < 6; k++) px(g, x - 16 + k * 6, y - 14 + (k % 2) * 4, 1, 26, '#3e2a1c');
  // 枝と苔
  px(g, x - 26, y - 20, 10, 3, '#4a3220'); px(g, x + 16, y - 24, 12, 3, '#4a3220');
  disc(g, x - 27, y - 23, 5, C.canopy); disc(g, x + 28, y - 27, 6, C.canopy);
  disc(g, x, y - 20, 14, '#2f6a33'); disc(g, x - 4, y - 23, 7, '#4a8a42');
  // 目と口：疲れている間は目の火が細く暗くなる
  const glow = tired ? '#4a6ab0' : (t >> 3) % 2 ? '#ffb347' : '#ffd27a';
  px(g, x - 11, y - 6, 8, 6, '#1a110a'); px(g, x + 3, y - 6, 8, 6, '#1a110a');
  px(g, x - 9, y - (tired ? 3 : 5), 4, tired ? 1 : 3, glow); px(g, x + 5, y - (tired ? 3 : 5), 4, tired ? 1 : 3, glow);
  const open = e.st === 'seeds' || e.st === 'summon' || e.st === 'wake' ? 4 : 2;
  px(g, x - 6, y + 4, 12, open, '#1a110a');
  if (tired) { px(g, x - 2, y - 18, 2, 2, '#9fd0ff'); px(g, x + 2, y - 20, 2, 2, '#9fd0ff'); }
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
    case 'swap':
      if (f.t < 12) { g.strokeStyle = 'rgba(255,255,255,' + (1 - f.t / 12) + ')'; g.lineWidth = 2; g.beginPath(); g.arc(f.x, f.y - 2, 4 + f.t * 1.5, 0, Math.PI * 2); g.stroke(); }
      break;
  }
}

/* ---------- 暗がりと灯り ----------
   灯籠が消えた部屋は暗く、主人公の周りと灯った灯籠・光の玉だけが明るい */
let darkCv = null;
function lights(g, view, t) {
  const room = view.room;
  const def = WD.ROOMS[room];
  let a = view.lit.includes(room) ? 0.1 : 0.5;
  if (def.spring) a = 0.12;
  if (def.boss) a = view.beaten ? 0.08 : 0.34;
  if (!darkCv) { darkCv = document.createElement('canvas'); darkCv.width = W; darkCv.height = H; }
  const d = darkCv.getContext('2d');
  d.globalCompositeOperation = 'source-over';
  d.clearRect(0, 0, W, H);
  d.fillStyle = 'rgba(8,10,30,' + a + ')';
  d.fillRect(0, 0, W, H);
  d.globalCompositeOperation = 'destination-out';
  const hole = (x, y, r, s) => {
    const gr = d.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(0,0,0,' + s + ')');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    d.fillStyle = gr;
    d.fillRect(x - r, y - r, r * 2, r * 2);
  };
  for (const p of view.players) hole(p.x, p.y, 52, 0.9);
  for (const sh of view.shots) if (sh.k === 'bolt') hole(sh.x, sh.y, 20, 0.8);
  const warm = [];
  for (let ty = 0; ty < ROWS; ty++) {
    const tx = def.rows[ty].indexOf('L');
    if (tx >= 0 && view.lit.includes(room)) warm.push([tx * TILE + 8, ty * TILE + 6]);
  }
  for (const [x, y] of warm) hole(x, y, 80 + Math.sin(t / 12) * 3, 1);
  g.drawImage(darkCv, 0, 0);
  // 灯籠の火のあたたかい色を足す
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const [x, y] of warm) {
    const gr = g.createRadialGradient(x, y, 0, x, y, 30);
    gr.addColorStop(0, 'rgba(255,170,80,.28)');
    gr.addColorStop(1, 'rgba(255,170,80,0)');
    g.fillStyle = gr;
    g.fillRect(x - 30, y - 30, 60, 60);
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
    else if (en.k === 'swap') g.drawImage(heroSprite(en.hero, 'd', 0), x - 8, y - 9);
    else { px(g, x - 3, y - 3, 1, 1, '#ddd'); g.strokeStyle = '#ddd'; g.beginPath(); g.moveTo(x - 3, y - 3); g.lineTo(x + 3, y + 3); g.moveTo(x + 3, y - 3); g.lineTo(x - 3, y + 3); g.stroke(); }
    g.globalAlpha = 1;
    if (en.k === 'item') text(g, en.count, x + 6, y + 3, '#fff6d0');
    if (on && (t >> 4) % 2 === 0) { g.strokeStyle = '#ffd27a'; g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.stroke(); }
  });
  g.restore();
}

// 主人公を選ぶ画面などに出す、大きめの絵
function portrait(cv, hero) {
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, cv.width, cv.height);
  const p = { hero, noShadow: true, x: 12, y: 13, dir: 'd', walk: 0, atk: 0, atkKind: '', atkFrame: 0, charge: 0, inv: 0, down: false, hurt: 0 };
  const tmp = document.createElement('canvas');
  tmp.width = 24; tmp.height = 24;
  drawHero(tmp.getContext('2d'), p, 0);
  g.drawImage(tmp, 0, 0, cv.width, cv.height);
}

window.MAArt = { renderRoom, animTiles, drawHero, drawEnemy, drawShot, drawPickup, drawFx, lights, drawRing, portrait, text, C };
})();
