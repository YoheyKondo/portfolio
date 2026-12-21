/* ミツトモシ：世界のデータ（部屋の地形と出口、3 人の主人公、敵の強さ）。画面にも進行にも触らない。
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
const W = COLS * TILE; // 320
const H = ROWS * TILE; // 176

/* ---------- 地形のマス ----------
   # 木  o 岩  ~ 水  = 橋  . 草地  : 土の道  * 花  " 背の高い草  _ 石畳  x 石垣
   L 石灯籠（敵を全部倒すと灯る） C 宝箱  S 泉（立つと回復し、やられたときの戻り先になる）
   G 茨の門（五つの灯籠がすべて灯ると消える） */
const SOLID = new Set(['#', 'o', '~', 'x', 'L', 'C', 'G']);
// 飛び道具は水の上を越えるが、木・岩・壁では止まる
const SHOT_SOLID = new Set(['#', 'o', 'x', 'L', 'C', 'G']);

// 出口は東西なら 4〜6 行目、南北なら 8〜11 列目に開ける（隣の部屋と同じ位置）
const ROOMS = {
  iriguchi: {
    name: '森の入口',
    exits: { e: 'komichi' },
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
    exits: { w: 'iriguchi', n: 'sawa', e: 'izumi' },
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
    exits: { w: 'komichi', n: 'iwaba', e: 'sando' },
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
    exits: { s: 'komichi', e: 'iwaba' },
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
    exits: { w: 'sawa', s: 'izumi' },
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
    exits: { w: 'izumi', s: 'yashiro' },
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
    exits: { n: 'sando' },
    rows: [
      '########____########',
      '#xxxx__________xxxx#',
      '#x________________x#',
      '#x__*__________*__x#',
      '#x________________x#',
      '#x________________x#',
      '#x________________x#',
      '#x__*__________*__x#',
      '#x________________x#',
      '#xxxxxxxxxxxxxxxxxx#',
      '####################',
    ],
    enemies: [],
    boss: true,
  },
};

const START_ROOM = 'iriguchi';
const START_POS = { x: 5 * TILE + 8, y: 5 * TILE + 8 };
// 灯籠のある部屋。すべて灯ると、参道の茨の門が消えて社へ入れる
const LANTERN_ROOMS = Object.keys(ROOMS).filter((id) => ROOMS[id].rows.some((r) => r.includes('L')));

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
const ENEMIES = {
  koke: { name: '苔玉', hp: 4, atk: 3, def: 0, xp: 2, r: 6 },
  toge: { name: '棘虫', hp: 6, atk: 4, def: 1, xp: 4, r: 6 },
  kinoko: { name: '胞子茸', hp: 5, atk: 3, def: 0, xp: 3, r: 6 },
  kitsune: { name: '影狐', hp: 10, atk: 5, def: 1, xp: 7, r: 6 },
  nushi: { name: '朽ち木の主', hp: 110, atk: 6, def: 2, xp: 60, r: 18 },
};

function tileAt(room, tx, ty) {
  const def = ROOMS[room];
  if (!def || ty < 0 || ty >= ROWS || tx < 0 || tx >= COLS) return '#';
  return def.rows[ty][tx];
}

return {
  TILE, COLS, ROWS, W, H, SOLID, SHOT_SOLID, ROOMS, START_ROOM, START_POS, LANTERN_ROOMS,
  HEROES, HERO_IDS, MAX_LV, heroStats, xpToNext, ENEMIES, tileAt,
};
});
