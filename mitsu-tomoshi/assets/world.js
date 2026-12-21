/* ミツトモシ：世界のデータ（1 枚の地図を作る区画の地形、3 つのエリア、8 人の主人公、敵とボスの強さ）。画面にも進行にも触らない。
   ブラウザでは window.MAWorld、Node では module.exports として使う */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MAWorld = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const TILE = 16;
const COLS = 20;
const ROWS = 11;
const W = COLS * TILE; // 320（画面に映る広さ）
const H = ROWS * TILE; // 176

/* 地図は、画面 1 枚分（20 × 11 マス）の区画を縦横に並べた 1 枚の広い地形。区画どうしに切れ目はなく、
   画面はキャラを追ってスクロールする。区画は「どこにいるか」（名前・灯籠・宝箱・敵の出る範囲）を分けるためだけに使う。
   Why not 地図全体を 1 つの大きな文字列にする: 灯籠・宝箱・敵の出方を区画ごとに持つ今の作りをそのまま使え、
     区画の形をそろえておけば、隣との境目（東西は 4〜6 行目、南北は 8〜11 列目）が合っているかをテストで確かめやすい */
const MAP_CX = 7, MAP_CY = 4;      // 区画を並べる升の数（横・縦）
const MAP_COLS = MAP_CX * COLS;    // 地図のマスの数
const MAP_ROWS = MAP_CY * ROWS;
const MAP_W = MAP_COLS * TILE;     // 地図の広さ（画素）
const MAP_H = MAP_ROWS * TILE;

/* エリア：森 → 霧の沼 → 灰の山 の順に進む。エリアのボスを倒すと、次のエリアへの門（B）が開く。
   最後のエリアのボスを倒すとクリア */
const AREAS = {
  mori: { name: '森', boss: 'nushi', bossRoom: 'yashiro' },
  numa: { name: '霧の沼', boss: 'oogama', bossRoom: 'numaboss' },
  yama: { name: '灰の山', boss: 'enryu', bossRoom: 'yamaboss' },
};
const AREA_IDS = Object.keys(AREAS);

/* ---------- 地形のマス ----------
   # 木  o 岩  ~ 水  = 橋  . 草地  : 土の道  * 花  " 背の高い草  _ 石畳  x 石垣
   L 石灯籠（敵を全部倒すと灯る） C 宝箱  S 泉（立つと回復し、やられたときの戻り先になる）
   G 茨の門（そのエリアの灯籠がすべて灯ると消える） B 封じの門（そのエリアのボスを倒すと消え、次のエリアへ進める）
   沼では ~ は沼の水、山では ~ は溶岩（どちらも入れない）。絵の色はエリアごとに変わるが、文字の意味は同じ */
const SOLID = new Set(['#', 'o', '~', 'x', 'L', 'C', 'G', 'B']);
// 飛び道具は水の上を越えるが、木・岩・壁では止まる
const SHOT_SOLID = new Set(['#', 'o', 'x', 'L', 'C', 'G', 'B']);

// 区画。at は地図の升（横, 縦）、area は属するエリア。隣と通じる所は、東西なら 4〜6 行目、南北なら 8〜11 列目に開ける
const ROOMS = {
  iriguchi: {
    name: '森の入口',
    at: [0, 2], area: 'mori',
    rows: [
      '####################',
      '##....""....########',
      '#..*.......:...#####',
      '#.....:::::::.....##',
      '#..L..:.....::......',
      '#.....:......:::::::',
      '#..*..:.............',
      '#.....:::.....*....#',
      '##.""....o........##',
      '###.....##.....#####',
      '####################',
    ],
    enemies: [['koke', 12, 3], ['koke', 15, 6]],
  },
  komichi: {
    name: '木漏れ日の小道',
    at: [1, 2], area: 'mori',
    rows: [
      '########....########',
      '#####."..::..".#####',
      '###.....::::.....###',
      '##..o....::....o..##',
      '......L..::.........',
      '::::::::::::::::::::',
      '..........::*.......',
      '##..""...::...""..##',
      '###.....o::.....####',
      '#####.........######',
      '####################',
    ],
    enemies: [['koke', 4, 2], ['koke', 14, 3], ['toge', 15, 7], ['kinoko', 6, 8]],
  },
  izumi: {
    name: '癒やしの泉',
    at: [2, 2], area: 'mori',
    rows: [
      '########....########',
      '###......::.....####',
      '##..*...::::...*..##',
      '#.....~~~~~~~~.....#',
      '......~SSSSSS~......',
      '::::::~SSSSSS~::::::',
      '......~~~..~~~......',
      '#..*.....::.....C..#',
      '##....."::"......###',
      '####.....::.....####',
      '####################',
    ],
    enemies: [],
    spring: true,
  },
  sawa: {
    name: 'せせらぎの沢',
    at: [1, 1], area: 'mori',
    rows: [
      '####################',
      '###..""......~~.####',
      '##...o.......~~*.###',
      '#..L.........~~....#',
      '#............==.....',
      '#..::::::::::==:::::',
      '#........::..==.....',
      '#...o....::..~~..o.#',
      '##..""...::..~~"..##',
      '######..::..#~~#####',
      '########....########',
    ],
    enemies: [['toge', 6, 3], ['kinoko', 16, 2], ['koke', 5, 7], ['toge', 17, 5]],
  },
  iwaba: {
    name: '苔むす岩場',
    at: [2, 1], area: 'mori',
    rows: [
      '####################',
      '#oo....oo....ooo####',
      '#o..*.....o.....oo##',
      '#....oo.......L...o#',
      '.....oo..o.......o.#',
      ':::::::::..o...o...#',
      '........::.....oo..#',
      '#oo.....::..o......#',
      '##o..o..::.....o.###',
      '###o....::....oo####',
      '########....########',
    ],
    enemies: [['kitsune', 12, 4], ['kinoko', 3, 2], ['toge', 13, 7], ['koke', 6, 8]],
  },
  sando: {
    name: '古い参道',
    at: [3, 2], area: 'mori',
    rows: [
      '####################',
      '####."..o.....".####',
      '###..L...__.....o###',
      '##.......__.......##',
      '........*__........#',
      ':::::::::__........#',
      '...o.....__....*...#',
      '##.......__.......##',
      '###.""...__..."".###',
      '#####..x.__.x..#####',
      '########GGGG########',
    ],
    enemies: [['kitsune', 6, 3], ['kitsune', 14, 6], ['kinoko', 4, 7], ['toge', 15, 3]],
  },
  yashiro: {
    name: '森の社',
    at: [3, 3], area: 'mori',
    rows: [
      '########____########',
      '#xxxx__________xxxx#',
      '#x________________x#',
      '#x__*__________*__x#',
      '#x_________________B',
      '#x_________________B',
      '#x_________________B',
      '#x__*__________*__x#',
      '#x________________x#',
      '#xxxxxxxxxxxxxxxxxx#',
      '####################',
    ],
    enemies: [],
    boss: 'nushi',
  },
  // ---- 霧の沼 ----
  numa1: {
    name: '霧の入口',
    at: [4, 3], area: 'numa',
    rows: [
      '########....########',
      '##~~~.."..::.."..###',
      '#~~~.....::....~~~##',
      '#~~..o...::...L.~~.#',
      '.....""..::.........',
      '::::::::::::::::::::',
      '..........:::.......',
      '#~~..*.......""..~~#',
      '#~~~~...o.....~~~~~#',
      '###~~~~.....~~~~####',
      '####################',
    ],
    enemies: [['kaeru', 5, 2], ['kaeru', 12, 7], ['hebi', 16, 4], ['hotaru', 7, 8]],
  },
  numa2: {
    name: '葦の原',
    at: [5, 3], area: 'numa',
    rows: [
      '########....########',
      '###~~...."::"...~###',
      '##~~..*...::...C.~##',
      '#~~.......::......~#',
      '........o.::..""..~#',
      '::::::::::::....L.~#',
      '..........""......~#',
      '#~~..""......o....~#',
      '#~~~~.....*.....~~~#',
      '###~~~~~.....~~~####',
      '####################',
    ],
    enemies: [['kaeru', 4, 3], ['hebi', 13, 6], ['hotaru', 9, 8], ['kaeru', 14, 3]],
  },
  numa3: {
    name: '沈んだ祠',
    at: [4, 2], area: 'numa',
    rows: [
      '####################',
      '###.."......."..####',
      '##..x...........x.##',
      '#...x.~~~~~~~~..x..#',
      '#.....~SSSSSS~......',
      '#..*..~SSSSSS~::::::',
      '#.....~~~..~~~......',
      '#...x.....:.....xC.#',
      '##..x.....:.....x.##',
      '###......::......###',
      '########....########',
    ],
    enemies: [],
    spring: true,
  },
  numa4: {
    name: '霧の浮島',
    at: [5, 2], area: 'numa',
    rows: [
      '####################',
      '###~~~..""..~~~~####',
      '##~~.....:.....~~~##',
      '#~~..o...:..L...~~.#',
      '.........:.........G',
      ':::::::::::::::::::G',
      '.........:.........G',
      '#~~..""..:..o...~~.#',
      '##~~~....::....~~###',
      '###~~~...::...~~####',
      '########....########',
    ],
    enemies: [['hebi', 4, 2], ['hotaru', 15, 3], ['kaeru', 6, 7], ['hebi', 14, 7], ['kitsune', 10, 8]],
  },
  numaboss: {
    name: '沼の主の淵',
    at: [6, 2], area: 'numa',
    rows: [
      '########BBBB########',
      '##~~~~~~....~~~~~~##',
      '#~~..............~~#',
      '#~................~#',
      '..................~#',
      ':.................~#',
      '..................~#',
      '#~................~#',
      '#~~..............~~#',
      '##~~~~~~~~~~~~~~~~##',
      '####################',
    ],
    enemies: [],
    boss: 'oogama',
  },
  // ---- 灰の山 ----
  yama1: {
    name: '灰の坂',
    at: [6, 1], area: 'yama',
    rows: [
      '####################',
      '###oo...."...oo#####',
      '##o.......L.....o###',
      '#o..~~~........o..##',
      '....~~~...o.......o#',
      ':::::::::::::.....o#',
      '...........:......o#',
      '#o..o......:...~~~o#',
      '##.........::..~~~##',
      '###oo.....:::...o###',
      '########....########',
    ],
    enemies: [['hinezumi', 5, 7], ['iwakame', 14, 4], ['hibana', 14, 2], ['hinezumi', 3, 2]],
  },
  yama2: {
    name: '熱い岩場',
    at: [5, 1], area: 'yama',
    rows: [
      '####################',
      '##oo..."....oo..o###',
      '#o.......~~~.....o##',
      '#..L.....~~~..o....#',
      '.........~~~........',
      '::::::::::=:::::::::',
      '.........~~~........',
      '#..o.....~~~...*..o#',
      '##o......~~~.....###',
      '###oo....~~~...oo###',
      '####################',
    ],
    enemies: [['iwakame', 5, 7], ['hibana', 14, 2], ['hinezumi', 15, 7], ['hibana', 6, 2]],
  },
  yama3: {
    name: '溶岩の川',
    at: [4, 1], area: 'yama',
    rows: [
      '########....########',
      '###o....:::.....####',
      '##..~~~~~=~~~~~...##',
      '#...~~~~~=~~~~~..C.#',
      '#.......:::.........',
      '#..SS...::::::::::::',
      '#..SS...............',
      '#o.....~~~~~~.....o#',
      '##o...~~~~~~~~...o##',
      '###oo..~~~~~~..oo###',
      '####################',
    ],
    enemies: [['hinezumi', 13, 4], ['iwakame', 4, 1]],
    spring: true,
  },
  yama4: {
    name: '火口の縁',
    at: [4, 0], area: 'yama',
    rows: [
      '####################',
      '###oo~~~~~~~~~~oo###',
      '##o..~~~~~~~~~~..o##',
      '#o.......L........o#',
      'G..................#',
      'G::::::::::::.....o#',
      'G..........:......o#',
      '#o..~~~....:...~~~o#',
      '##o.~~~...::...~~o##',
      '###oo....::....oo###',
      '########....########',
    ],
    enemies: [['iwakame', 4, 4], ['hinezumi', 15, 4], ['hibana', 14, 8], ['hinezumi', 8, 8], ['hibana', 15, 2]],
  },
  yamaboss: {
    name: '火の主の座',
    at: [3, 0], area: 'yama',
    rows: [
      '####################',
      '##oo~~~~~~~~~~~~oo##',
      '#o~~............~~o#',
      '#o~..............~o#',
      '#o..................',
      '#o.................:',
      '#o..................',
      '#o~..............~o#',
      '#o~~............~~o#',
      '##oo~~~~~~~~~~~~oo##',
      '####################',
    ],
    enemies: [],
    boss: 'enryu',
  },
};

// 地図の升 → 区画の名前（升に区画がなければ undefined）
const GRID = {};
for (const [id, r] of Object.entries(ROOMS)) GRID[r.at[0] + ',' + r.at[1]] = id;
function roomAtCell(cx, cy) {
  return GRID[cx + ',' + cy];
}
// 区画の左上の画素
function roomOrigin(id) {
  const r = ROOMS[id];
  return { x: r.at[0] * W, y: r.at[1] * H };
}
// 画素 (x, y) のある区画（地図の外や区画のない升は null）
function roomAt(x, y) {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return null;
  return roomAtCell(Math.floor(x / W), Math.floor(y / H)) || null;
}
// 区画のない升の景色（いちばん近い区画のエリアに合わせる）
// 同じ近さなら、隣り合う区画の多いエリアを、それも同じなら奥のエリアを選ぶ
function fillArea(cx, cy) {
  const score = {};
  let bd = Infinity;
  for (const r of Object.values(ROOMS)) bd = Math.min(bd, Math.abs(r.at[0] - cx) + Math.abs(r.at[1] - cy));
  for (const r of Object.values(ROOMS)) {
    if (Math.abs(r.at[0] - cx) + Math.abs(r.at[1] - cy) === bd) score[r.area] = (score[r.area] || 0) + 1;
  }
  let best = 'mori';
  for (const a of AREA_IDS) if ((score[a] || 0) >= (score[best] || 0) && score[a]) best = a;
  return best;
}

const START_ROOM = 'iriguchi';
// 始めに立つ場所（地図の画素）
const START_POS = { x: roomOrigin(START_ROOM).x + 5 * TILE + 8, y: roomOrigin(START_ROOM).y + 5 * TILE + 8 };
// 灯籠のある区画。エリアの灯籠がすべて灯ると、そのエリアの茨の門（G）が消えてボスの所へ入れる
const LANTERN_ROOMS = Object.keys(ROOMS).filter((id) => ROOMS[id].rows.some((r) => r.includes('L')));
const AREA_LANTERNS = Object.fromEntries(AREA_IDS.map((a) => [a, LANTERN_ROOMS.filter((id) => ROOMS[id].area === a)]));

/* ---------- 主人公 ----------
   spd は 1 刻み（1/60 秒）に進む画素。grow は 1 レベルごとの伸び。dashes は続けてダッシュできる回数（書かなければ 1） */
const HEROES = {
  ken: {
    name: '剣士', weapon: '剣', short: '剣',
    trait: '振りが速い近接。溜めると周りを回転斬り',
    base: { hp: 24, atk: 3, def: 1, mp: 0 }, grow: { hp: 5, atk: 1, def: 0.5, mp: 0 }, spd: 1.3,
  },
  yari: {
    name: '槍使い', weapon: '槍', short: '槍',
    trait: '遠くまで届くが振りは遅い。溜めると突進突き',
    base: { hp: 28, atk: 4, def: 2, mp: 0 }, grow: { hp: 6, atk: 1, def: 0.5, mp: 0 }, spd: 1.15,
  },
  jutsu: {
    name: '術師', weapon: '杖', short: '術',
    trait: '光の玉を飛ばす。溜めると仲間ごと回復（MP 4）',
    base: { hp: 18, atk: 3, def: 0, mp: 12 }, grow: { hp: 3, atk: 1, def: 0.25, mp: 2 }, spd: 1.2,
  },
  bume: {
    name: 'ブーメラン使い', weapon: 'ブーメラン', short: '投',
    trait: '弧を描いて戻るブーメランを投げ、行きと帰りで当てる。溜めると大きく遠くへ',
    base: { hp: 22, atk: 3, def: 1, mp: 0 }, grow: { hp: 4, atk: 1, def: 0.5, mp: 0 }, spd: 1.25,
  },
  kaku: {
    name: '格闘家', weapon: 'グローブ', short: '拳',
    trait: '素早い拳の連打。溜めると連続突き。ダッシュを 2 回続けられる',
    base: { hp: 26, atk: 3, def: 1, mp: 0 }, grow: { hp: 5, atk: 1, def: 0.5, mp: 0 }, spd: 1.35, dashes: 2,
  },
  yumi: {
    name: '弓使い', weapon: '弓', short: '弓',
    trait: '速い矢で遠くの敵を射る。溜めると 3 本の矢を広げて放つ',
    base: { hp: 20, atk: 3, def: 0, mp: 0 }, grow: { hp: 4, atk: 1, def: 0.25, mp: 0 }, spd: 1.25,
  },
  tsume: {
    name: '爪使い', weapon: '鉤爪', short: '爪',
    trait: '左右の爪で素早く引っかく。溜めると前へ飛びかかる（その間は攻撃を受けない）',
    base: { hp: 22, atk: 4, def: 1, mp: 0 }, grow: { hp: 4, atk: 1, def: 0.5, mp: 0 }, spd: 1.4,
  },
  muchi: {
    name: '鞭使い', weapon: '鞭', short: '鞭',
    trait: '誰よりも遠くまで届く鞭。溜めると鞭を振り回して周りを打つ',
    base: { hp: 24, atk: 4, def: 1, mp: 0 }, grow: { hp: 5, atk: 1, def: 0.5, mp: 0 }, spd: 1.2,
  },
};
const HERO_IDS = Object.keys(HEROES);
const MAX_LV = 20;

function heroStats(id, lv) {
  const h = HEROES[id];
  const n = Math.max(1, Math.min(MAX_LV, lv | 0)) - 1;
  return {
    maxHp: h.base.hp + h.grow.hp * n,
    atk: h.base.atk + h.grow.atk * n,
    def: Math.floor(h.base.def + h.grow.def * n),
    maxMp: h.base.mp + h.grow.mp * n,
    spd: h.spd,
    dashes: h.dashes || 1,
  };
}

// 次のレベルまでに要る経験値
function xpToNext(lv) {
  return 8 + lv * 6;
}

/* ---------- 敵 ---------- */
/* ai は動き方（koke 跳ねる / toge 並ぶと突進 / kinoko その場から撃つ / kitsune 回り込んで飛びかかる / boss ボス）。
   shot は撃つ物の種類。エリアが進むほど強い */
const ENEMIES = {
  koke: { name: '苔玉', hp: 4, atk: 3, def: 0, xp: 2, r: 6, ai: 'koke' },
  toge: { name: '棘虫', hp: 6, atk: 4, def: 1, xp: 4, r: 6, ai: 'toge' },
  kinoko: { name: '胞子茸', hp: 5, atk: 3, def: 0, xp: 3, r: 6, ai: 'kinoko', shot: 'spore' },
  kitsune: { name: '影狐', hp: 10, atk: 5, def: 1, xp: 7, r: 6, ai: 'kitsune' },
  kaeru: { name: '沼蛙', hp: 11, atk: 6, def: 1, xp: 8, r: 6, ai: 'koke' },
  hebi: { name: '泥蛇', hp: 14, atk: 7, def: 2, xp: 10, r: 6, ai: 'toge' },
  hotaru: { name: '鬼火', hp: 10, atk: 6, def: 1, xp: 9, r: 6, ai: 'kinoko', shot: 'wisp' },
  hinezumi: { name: '火鼠', hp: 20, atk: 9, def: 2, xp: 15, r: 6, ai: 'kitsune' },
  iwakame: { name: '岩亀', hp: 26, atk: 9, def: 4, xp: 16, r: 7, ai: 'toge' },
  hibana: { name: '火の粉', hp: 16, atk: 8, def: 2, xp: 14, r: 6, ai: 'kinoko', shot: 'ember' },
  nushi: { name: '朽ち木の主', hp: 110, atk: 6, def: 2, xp: 60, r: 18, ai: 'boss', shot: 'seed', kid: 'koke', strike: 'root' },
  oogama: { name: '沼の主', hp: 190, atk: 9, def: 3, xp: 140, r: 18, ai: 'boss', shot: 'bubble', kid: 'kaeru', strike: 'splash' },
  enryu: { name: '火の主', hp: 280, atk: 12, def: 4, xp: 240, r: 18, ai: 'boss', shot: 'ember', kid: 'hibana', strike: 'flame' },
};
const BOSS_IDS = Object.keys(ENEMIES).filter((k) => ENEMIES[k].ai === 'boss');

// 地図のマス (gx, gy) の文字。地図の外と、区画のない升は木
function tileAt(gx, gy) {
  if (gx < 0 || gy < 0 || gx >= MAP_COLS || gy >= MAP_ROWS) return '#';
  const id = roomAtCell(Math.floor(gx / COLS), Math.floor(gy / ROWS));
  if (!id) return '#';
  return ROOMS[id].rows[gy % ROWS][gx % COLS];
}

return {
  TILE, COLS, ROWS, W, H, MAP_CX, MAP_CY, MAP_COLS, MAP_ROWS, MAP_W, MAP_H, AREAS, AREA_IDS, AREA_LANTERNS,
  SOLID, SHOT_SOLID, ROOMS, START_ROOM, START_POS, LANTERN_ROOMS,
  HEROES, HERO_IDS, MAX_LV, heroStats, xpToNext, ENEMIES, BOSS_IDS, tileAt, roomAt, roomAtCell, roomOrigin, fillArea,
};
});
