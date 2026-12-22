/* ミツトモシ：ゲームの進み（動き・当たり判定・攻撃・敵とボスの動き・レベル・区画ごとの敵の出入り・保存の形）。
   座標は 1 枚の地図の画素（world.js の MAP_W × MAP_H）。画面がどこを映すかは描く側（game.js）が決める。
   画面にも通信にも触らない。1 人のときは自分の端末が、2 人のときは招待した側（ホスト）の端末だけがこれを動かし、
   招待された側（ゲスト）は送られてきた様子（snapshot）を描くだけにする。
   ブラウザでは window.MASim、Node では module.exports として使う */
(function (root, factory) {
  'use strict';
  const world = root.MAWorld || (typeof require === 'function' ? require('./world.js') : null);
  const api = factory(world);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MASim = api;
})(typeof self !== 'undefined' ? self : this, function (WD) {
'use strict';

const { TILE, W, H, ROOMS, HEROES, HERO_IDS, ENEMIES, LANTERN_ROOMS, MAP_W, MAP_H, AREAS, AREA_IDS } = WD;

const CHARGE_FULL = 45;  // 溜め攻撃に要る刻み（0.75 秒）
const INV_FRAMES = 60;   // やられた後の無敵の刻み
const REVIVE_FRAMES = 90;
const ITEM_MAX = 9;
const HEAL_MP = 4;
const BODY = 5;          // 主人公の当たりの半径（四角の半分の幅）
const FX_LIFE = 45;
const DASH_FRAMES = 10;  // ダッシュの長さ（この間は攻撃を受けない）
const DASH_SPEED = 3.3;  // ダッシュ中に 1 刻みで進む画素（10 刻みで約 2 マス）
const DASH_CD = 180;     // 使い切ってから、また使えるまでの刻み（3 秒）。回数の上限はない
const KNOCK = 2.6;       // やられたときに押し戻される強さ
// 2 人のときに離れられる距離。2 人の真ん中を映す画面に、2 人とも収まるように（1 マス弱の余白を残す）
const LEASH_X = W - 24;
const LEASH_Y = H - 34;
// 区画の敵を出すのは、誰かが区画から画面半分ほどの所まで来たとき（画面に映る前に出しておく）。
// 誰もその倍より遠くへ行ったら、その区画の敵を消す（戻ってきたらまた全部出る）
const NEAR_X = W / 2 + 16, NEAR_Y = H / 2 + 16;
const FAR_X = W, FAR_Y = H;

/* ---------- 乱数 ----------
   状態の中に種を持つ（保存・送信しても続きから同じ並びになる）。Math.random を使わないのは、テストで結果を決められるように */
function rand(s) {
  s.seed = (s.seed * 1664525 + 1013904223) >>> 0;
  return s.seed / 4294967296;
}

/* ---------- 地形 ---------- */

// エリアの灯籠がすべて灯ったか（灯ると、そのエリアの茨の門 G が消える）
function areaLit(s, area) {
  return WD.AREA_LANTERNS[area].every((id) => s.lit[id]);
}
// 全部のエリアの灯籠が灯ったか
function allLit(s) {
  return LANTERN_ROOMS.every((id) => s.lit[id]);
}

function tile(s, tx, ty) {
  return WD.tileAt(tx, ty);
}

// マス (tx, ty) にある門が開いているか。G はそのエリアの灯籠、B はそのエリアのボスで開く
function gateOpen(s, ch, tx, ty) {
  const id = WD.roomAtCell(Math.floor(tx / WD.COLS), Math.floor(ty / WD.ROWS));
  if (!id) return false;
  const area = ROOMS[id].area;
  return ch === 'G' ? areaLit(s, area) : !!s.beaten[area];
}

function solidTile(s, ch, tx, ty) {
  if (ch === 'G' || ch === 'B') return !gateOpen(s, ch, tx, ty);
  return WD.SOLID.has(ch);
}

// 飛び道具が止まるマスか
function shotStop(s, tx, ty) {
  const ch = tile(s, tx, ty);
  if (ch === 'G' || ch === 'B') return !gateOpen(s, ch, tx, ty);
  return WD.SHOT_SOLID.has(ch);
}

// 中心 (x, y)、半径 r の四角が地形にぶつかるか
function blocked(s, x, y, r) {
  const x0 = Math.floor((x - r) / TILE);
  const x1 = Math.floor((x + r - 0.01) / TILE);
  const y0 = Math.floor((y - r) / TILE);
  const y1 = Math.floor((y + r - 0.01) / TILE);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (solidTile(s, tile(s, tx, ty), tx, ty)) return true;
    }
  }
  return false;
}

// 主人公を動かす。縦か横の一方へ歩いて壁の角に少しだけ掛かったときは、通れる側へ寄せる
// （角に引っ掛かって止まるのを防ぐ。大きくずれているときは寄せない）
const ASSIST = 5;
function movePlayer(s, p, dx, dy) {
  [dx, dy] = leash(s, p, dx, dy);
  const hit = moveBody(s, p, dx, dy, BODY);
  if (!hit || (dx && dy)) return hit;
  const step = Math.max(Math.abs(dx), Math.abs(dy));
  for (let o = 1; o <= ASSIST; o++) {
    for (const sgn of [1, -1]) {
      const ox = dy ? sgn * o : 0, oy = dx ? sgn * o : 0;
      if (blocked(s, p.x + ox, p.y + oy, BODY)) continue;
      if (blocked(s, p.x + ox + dx, p.y + oy + dy, BODY)) continue;
      // 1 刻みで寄せるのは歩く速さまで（瞬間移動に見えないように）
      p.x += Math.sign(ox) * Math.min(step, o);
      p.y += Math.sign(oy) * Math.min(step, o);
      return hit;
    }
  }
  return hit;
}

// 2 人のとき、もう 1 人から離れすぎる向きの動きを止める（2 人の真ん中を映す画面から、どちらもはみ出さないように）。
// Why not 離れたら呼び寄せる: 本人の決めごと（2026-12-21）で、2 人のときは寄せずに離れられないようにする
function leash(s, p, dx, dy) {
  if (!s.coop) return [dx, dy];
  const q = s.players.find((o) => o !== p);
  if (!q) return [dx, dy];
  const ox = p.x - q.x, oy = p.y - q.y;
  if (Math.abs(ox + dx) > LEASH_X && Math.abs(ox + dx) > Math.abs(ox)) dx = 0;
  if (Math.abs(oy + dy) > LEASH_Y && Math.abs(oy + dy) > Math.abs(oy)) dy = 0;
  return [dx, dy];
}

// 横 → 縦の順に動かし、ぶつかる向きだけ止める（壁に沿って滑れるように）
function moveBody(s, b, dx, dy, r) {
  let hit = false;
  if (dx) {
    if (!blocked(s, b.x + dx, b.y, r)) b.x += dx;
    else hit = true;
  }
  if (dy) {
    if (!blocked(s, b.x, b.y + dy, r)) b.y += dy;
    else hit = true;
  }
  return hit;
}

/* ---------- 主人公 ---------- */

function newHeroRecord(id) {
  const st = WD.heroStats(id, 1);
  return { lv: 1, xp: 0, hp: st.maxHp, mp: st.maxMp };
}

// 攻撃の作り（world.js の kind）。主人公の名前とは別に、攻撃の種類で動きを決める
const kindOf = (p) => HEROES[p.hero].kind;

function statsOf(s, p) {
  return WD.heroStats(p.hero, s.heroes[p.hero].lv);
}

function newPlayer(i, hero, x, y) {
  return {
    i, hero, x, y, dir: 'd', face: 'r', walk: 0,
    held: false, cd: 0, atk: 0, atkKind: '', atkId: 0, charge: 0,
    inv: 0, kx: 0, ky: 0, down: false, revive: 0, dash: 0, dvx: 0, dvy: 0, hurt: 0,
    dashHeld: false, dcd: 0, dleft: WD.heroStats(hero, 1).dashes,
  };
}

const DIRV = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };

// 歩く向きから、向く向きを決める。斜めのときは今の向きが含まれていれば変えない
function facing(cur, mx, my) {
  const h = mx > 0 ? 'r' : mx < 0 ? 'l' : '';
  const v = my > 0 ? 'd' : my < 0 ? 'u' : '';
  if (h && v && Math.min(Math.abs(mx), Math.abs(my)) > 0.35) {
    if (cur === h || cur === v) return cur;
  }
  if (Math.abs(mx) > Math.abs(my)) return h;
  return v || h || cur;
}

/* ---------- 状態を作る・保存の形 ---------- */

// save は loadSave で確かめた物。coop のときは heroes に 2 人分の主人公を渡す。
// helper は 1 人のときに連れて行く、コンピューターが動かす仲間（ヘルプ）の主人公。自分と同じ主人公は連れて行けない
function newState(opts) {
  const o = opts || {};
  const save = o.save || null;
  const heroes = {};
  for (const id of HERO_IDS) {
    const rec = save && save.heroes[id];
    const st = WD.heroStats(id, rec ? rec.lv : 1);
    heroes[id] = rec ? { lv: rec.lv, xp: rec.xp, hp: st.maxHp, mp: st.maxMp } : newHeroRecord(id);
  }
  const picks = (o.heroes && o.heroes.length ? o.heroes : [save ? save.hero : HERO_IDS[0]]).slice(0, 2);
  const helper = picks.length === 1 && HERO_IDS.includes(o.helper) && o.helper !== picks[0] ? o.helper : '';
  if (helper) picks.push(helper);
  const s = {
    v: 1, tick: 0, seed: (o.seed >>> 0) || 12345, mode: 'play', coop: picks.length > 1 && !helper, helper: !!helper,
    room: save ? save.checkpoint : WD.START_ROOM,
    players: [], heroes,
    inv: save ? { herb: save.inv.herb, ether: save.inv.ether } : { herb: 2, ether: 1 },
    lit: save ? Object.assign({}, save.lit) : {},
    opened: save ? Object.assign({}, save.opened) : {},
    checkpoint: save ? save.checkpoint : WD.START_ROOM,
    beaten: save ? Object.assign({}, save.beaten) : {},
    spawned: {},
    enemies: [], shots: [], pickups: [], fx: [], nextId: 1,
    paused: false, msg: '', msgT: 0, endT: 0, saveNow: false,
  };
  picks.forEach((hero, i) => s.players.push(newPlayer(i, hero, 0, 0)));
  enterRoom(s, s.room);
  return s;
}

const SAVE_KEYS_OK = (o) => o && typeof o === 'object' && !Array.isArray(o);
const bool = (v) => v === true;

// 端末に保存する物。体力は保存しない（読み込んだら満タンで始める）
function saveData(s) {
  const heroes = {};
  for (const id of HERO_IDS) heroes[id] = { lv: s.heroes[id].lv, xp: s.heroes[id].xp };
  return {
    v: 1, heroes, inv: { herb: s.inv.herb, ether: s.inv.ether },
    lit: Object.assign({}, s.lit), opened: Object.assign({}, s.opened),
    checkpoint: s.checkpoint, beaten: Object.assign({}, s.beaten), hero: s.players[0].hero,
  };
}

// 保存値の形を確かめる。形が違う所は既定値に戻す（壊れた保存値でもゲームが始まるように）
function loadSave(raw) {
  if (!SAVE_KEYS_OK(raw) || raw.v !== 1) return null;
  const out = { v: 1, heroes: {}, inv: { herb: 2, ether: 1 }, lit: {}, opened: {}, checkpoint: WD.START_ROOM, beaten: {}, hero: HERO_IDS[0] };
  const nat = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  const missing = [];
  // 前の顔ぶれの保存は、今の主人公に置き換えて読む（2 人が 1 人にまとまるときは高いレベルの方）
  const rawHeroes = SAVE_KEYS_OK(raw.heroes) ? Object.assign({}, raw.heroes) : {};
  for (const [old, now] of Object.entries(WD.LEGACY_HEROES)) {
    const h = rawHeroes[old];
    if (!SAVE_KEYS_OK(h) || HERO_IDS.includes(old)) continue;
    const cur = rawHeroes[now];
    if (!SAVE_KEYS_OK(cur) || !(cur.lv >= h.lv)) rawHeroes[now] = h;
  }
  for (const id of HERO_IDS) {
    const h = rawHeroes[id];
    if (!h) missing.push(id);
    out.heroes[id] = h && nat(h.lv, WD.MAX_LV) && h.lv >= 1 && nat(h.xp, 1e6) ? { lv: h.lv, xp: Math.min(h.xp, WD.xpToNext(h.lv) - 1) } : { lv: 1, xp: 0 };
  }
  // 後から加わった主人公は、前からいる仲間のいちばん低いレベルで迎える（交代してすぐ足手まといにならないように）
  const known = HERO_IDS.filter((id) => !missing.includes(id)).map((id) => out.heroes[id].lv);
  if (missing.length && known.length) for (const id of missing) out.heroes[id] = { lv: Math.min(...known), xp: 0 };
  if (SAVE_KEYS_OK(raw.inv)) {
    if (nat(raw.inv.herb, ITEM_MAX)) out.inv.herb = raw.inv.herb;
    if (nat(raw.inv.ether, ITEM_MAX)) out.inv.ether = raw.inv.ether;
  }
  if (SAVE_KEYS_OK(raw.lit)) for (const id of LANTERN_ROOMS) if (bool(raw.lit[id])) out.lit[id] = true;
  if (SAVE_KEYS_OK(raw.opened)) for (const id of Object.keys(ROOMS)) if (bool(raw.opened[id])) out.opened[id] = true;
  // 戻り先は灯った灯籠か泉の部屋だけ（敵の残る部屋から始まらないように）
  const cp = raw.checkpoint;
  if (typeof cp === 'string' && ROOMS[cp] && (out.lit[cp] || ROOMS[cp].spring)) out.checkpoint = cp;
  // 倒したボス。エリアが 1 つだった頃の保存（true）は、森のボスを倒した物として読む
  if (raw.beaten === true) out.beaten.mori = true;
  else if (SAVE_KEYS_OK(raw.beaten)) for (const a of AREA_IDS) if (bool(raw.beaten[a])) out.beaten[a] = true;
  const hero = HERO_IDS.includes(raw.hero) ? raw.hero : WD.LEGACY_HEROES[raw.hero];
  if (HERO_IDS.includes(hero)) out.hero = hero;
  return out;
}

/* ---------- 区画 ----------
   地図は切れ目なくつながっていて、区画は敵の出る範囲・灯籠・宝箱を分けるだけ。
   誰かが近づくと区画の敵が出て、全員が遠くへ離れると消える（戻ってきたらまた全部出る。灯籠が灯った区画には出ない） */

function spawnEnemy(s, type, x, y, zone) {
  const d = ENEMIES[type];
  const scale = s.coop ? 1.4 : 1;
  const hp = Math.round(d.hp * scale);
  const e = { id: s.nextId++, type, zone, x, y, hp, maxHp: hp, dir: 'd', st: 'idle', t: 30 + Math.floor(rand(s) * 60), kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 };
  s.enemies.push(e);
  return e;
}

// 区画の四角から (x, y) までの距離が (mx, my) 以内か
function nearRoom(id, x, y, mx, my) {
  const o = WD.roomOrigin(id);
  return x > o.x - mx && x < o.x + W + mx && y > o.y - my && y < o.y + H + my;
}

function spawnRoom(s, id) {
  const def = ROOMS[id];
  const o = WD.roomOrigin(id);
  s.spawned[id] = true;
  if (!s.lit[id]) for (const [type, tx, ty] of def.enemies) spawnEnemy(s, type, o.x + tx * TILE + 8, o.y + ty * TILE + 8, id);
  const area = def.area;
  if (def.boss && !s.beaten[area]) {
    const b = spawnEnemy(s, def.boss, o.x + W / 2, o.y + 4 * TILE, id);
    if (s.coop) b.hp = b.maxHp = Math.round(ENEMIES[def.boss].hp * 1.6);
    b.cx = o.x + W / 2;
    b.born = s.tick;
    b.st = 'wake';
    b.t = 70;
    say(s, ENEMIES[def.boss].name + 'が目を覚ました');
  }
}

function despawnRoom(s, id) {
  s.spawned[id] = false;
  s.enemies = s.enemies.filter((e) => e.zone !== id);
}

// 毎刻み：近い区画の敵を出し、遠い区画の敵を消す。今いる区画（1 人目の足もと）が変わったら名前を出す
function updateRooms(s) {
  const awake = s.players.filter((p) => !p.down);
  const who = awake.length ? awake : s.players;
  for (const id of Object.keys(ROOMS)) {
    const def = ROOMS[id];
    // ボスの区画は中に入ったときだけ出す（入口の手前で目を覚まさないように）
    const near = def.boss
      ? who.some((p) => nearRoom(id, p.x, p.y, -BODY, -BODY))
      : who.some((p) => nearRoom(id, p.x, p.y, NEAR_X, NEAR_Y));
    const far = !s.players.some((p) => nearRoom(id, p.x, p.y, FAR_X, FAR_Y));
    if (!s.spawned[id] && near) spawnRoom(s, id);
    else if (s.spawned[id] && far) despawnRoom(s, id);
  }
  const lead = s.players[0];
  const now = WD.roomAt(lead.x, lead.y);
  if (now && now !== s.room) {
    s.room = now;
    const def = ROOMS[now];
    if (def.spring) setCheckpoint(s, now);
    if (!(def.boss && !s.beaten[def.area])) say(s, def.name);
  }
}

// 戻り先に立つ：敵と飛び道具を片づけ、全員を区画の始めの場所へ置く（やられた後・続きから・デバッグのワープ）
function enterRoom(s, room) {
  s.room = room;
  s.enemies = [];
  s.shots = [];
  s.pickups = [];
  s.spawned = {};
  const spot = startSpot(room);
  s.players.forEach((p, idx) => {
    let x = spot.x, y = spot.y;
    // 2 人目は少しずらす（重なると見分けにくい）。ずらした先が壁なら同じ場所に立つ
    if (idx === 1 && !blocked(s, x, y + 14, BODY)) y += 14;
    p.x = x; p.y = y;
    p.atk = 0; p.charge = 0; p.dash = 0; p.kx = 0; p.ky = 0;
    p.dir = 'd';
  });
  if (ROOMS[room].spring) setCheckpoint(s, room);
  updateRooms(s);
}

// 戻り先・始めに立つ場所：泉なら泉の前、灯籠の区画なら灯籠の前、ほかは区画の真ん中に近い通れるマス
function startSpot(room) {
  if (room === WD.START_ROOM) return { x: WD.START_POS.x, y: WD.START_POS.y };
  const def = ROOMS[room];
  const o = WD.roomOrigin(room);
  let want = null;
  for (let ty = 0; ty < WD.ROWS && !want; ty++) {
    const tx = def.rows[ty].indexOf(def.spring ? 'S' : 'L');
    if (tx >= 0) want = def.spring ? { tx: tx + 2, ty: ty + 2 } : { tx, ty: ty + 1 };
  }
  if (!want) want = { tx: WD.COLS / 2, ty: Math.floor(WD.ROWS / 2) };
  // 目当てのマスに近い順に、通れるマスを探す
  let best = null, bd = Infinity;
  for (let ty = 1; ty < WD.ROWS - 1; ty++) {
    for (let tx = 1; tx < WD.COLS - 1; tx++) {
      const c = def.rows[ty][tx];
      if (WD.SOLID.has(c) || c === 'S') continue;
      const d = Math.abs(tx - want.tx) + Math.abs(ty - want.ty) * 1.1;
      if (d < bd) { bd = d; best = { x: o.x + tx * TILE + 8, y: o.y + ty * TILE + 8 }; }
    }
  }
  return best || { x: o.x + W / 2, y: o.y + H / 2 };
}

function setCheckpoint(s, room) {
  if (s.checkpoint !== room) s.saveNow = true;
  s.checkpoint = room;
}

function say(s, text) {
  s.msg = text;
  s.msgT = 150;
}

function fx(s, k, x, y, v) {
  s.fx.push({ id: s.nextId++, k, x: Math.round(x), y: Math.round(y), v: v === undefined ? 0 : v, t: 0 });
}
const snd = (s, name) => fx(s, 'snd', 0, 0, name);

/* ---------- 経験値 ---------- */

function gainXp(s, amount) {
  const active = s.players.map((p) => p.hero);
  for (const id of HERO_IDS) {
    // 1 人のときに控えにいる主人公にも半分入れる（交代したときに置いていかれないように）
    const amt = active.includes(id) ? amount : Math.floor(amount / 2);
    if (!amt) continue;
    const h = s.heroes[id];
    if (h.lv >= WD.MAX_LV) continue;
    h.xp += amt;
    while (h.lv < WD.MAX_LV && h.xp >= WD.xpToNext(h.lv)) {
      h.xp -= WD.xpToNext(h.lv);
      const before = WD.heroStats(id, h.lv);
      h.lv++;
      const after = WD.heroStats(id, h.lv);
      h.hp += after.maxHp - before.maxHp;
      h.mp += after.maxMp - before.maxMp;
      const p = s.players.find((q) => q.hero === id);
      if (p) {
        fx(s, 'lvup', p.x, p.y - 14, h.lv);
        snd(s, 'lvup');
      }
      s.saveNow = true;
    }
    if (h.lv >= WD.MAX_LV) h.xp = 0;
  }
}

/* ---------- 攻撃 ---------- */

// 攻撃の当たり：{ x, y, r }（中心と半径。四角として扱う）か { x, y, w, h }
function attackBoxes(p) {
  const [fx_, fy] = DIRV[p.dir];
  const f = p.atkFrame;
  switch (p.atkKind) {
    case 'ken':
      if (f >= 3 && f <= 9) return [{ x: p.x + fx_ * 13, y: p.y + fy * 13, w: fy ? 24 : 18, h: fy ? 18 : 24, mult: 1 }];
      return [];
    case 'ken2':
      if (f >= 4 && f <= 22) return [{ x: p.x, y: p.y, w: 54, h: 54, mult: 2.5 }];
      return [];
    case 'yari':
      if (f >= 5 && f <= 12) return [{ x: p.x + fx_ * 22, y: p.y + fy * 22, w: fy ? 8 : 30, h: fy ? 30 : 8, mult: 1 }];
      return [];
    case 'yari2':
      if (f >= 2 && f <= 18) return [{ x: p.x + fx_ * 10, y: p.y + fy * 10, w: 22, h: 22, mult: 2.2 }];
      return [];
    case 'mizu2':
      // 大きな鎖で前を広くなぎ払う（前の半分だけ。周り全部は打たない）
      if (f >= 6 && f <= 14) return [{ x: p.x + fx_ * 20, y: p.y + fy * 20, w: fy ? 60 : 40, h: fy ? 40 : 60, mult: 2 }];
      return [];
    case 'fude':
      if (f >= 5 && f <= 10) return [{ x: p.x + fx_ * 15, y: p.y + fy * 15, w: fy ? 34 : 22, h: fy ? 22 : 34, mult: 1.15 }];
      return [];
    case 'fude2':
      if (f >= 6 && f <= 12) return [{ x: p.x, y: p.y, w: 72, h: 72, mult: 1.3 }];
      return [];
    case 'muchi':
      if (f >= 7 && f <= 10) return [{ x: p.x + fx_ * 28, y: p.y + fy * 28, w: fy ? 8 : 36, h: fy ? 36 : 8, mult: 1.2 }];
      return [];
    case 'muchi2':
      if (f >= 6 && f <= 24) return [{ x: p.x, y: p.y, w: 64, h: 64, mult: 1.5 }];
      return [];
    case 'kaku':
      if (f >= 2 && f <= 5) return [{ x: p.x + fx_ * 11, y: p.y + fy * 11, w: 14, h: 14, mult: 0.8 }];
      return [];
    case 'kaku2':
      // 3 回の突きのあとに、強い一撃
      if (KAKU2_HITS.some((h) => f >= h && f <= h + 2)) return [{ x: p.x + fx_ * 12, y: p.y + fy * 12, w: 16, h: 16, mult: 0.9 }];
      if (f >= KAKU2_LAST && f <= KAKU2_LAST + 4) return [{ x: p.x + fx_ * 13, y: p.y + fy * 13, w: 22, h: 22, mult: 1.8 }];
      return [];
    default:
      return [];
  }
}

const KAKU2_HITS = [4, 9, 14];
const KAKU2_LAST = 20;
const ATK_LEN = {
  ken: 14, ken2: 26, yari: 18, yari2: 20, jutsu: 16, jutsu2: 22, bume: 12, bume2: 16, kaku: 9, kaku2: 30,
  yumi: 14, yumi2: 18, muchi: 18, muchi2: 28, mizu: 16, mizu2: 22, fude: 16, fude2: 22, hono: 16, hono2: 20,
};
const ATK_CD = {
  ken: 4, ken2: 12, yari: 8, yari2: 14, jutsu: 8, jutsu2: 16, bume: 6, bume2: 10, kaku: 2, kaku2: 12,
  yumi: 8, yumi2: 14, muchi: 8, muchi2: 14, mizu: 8, mizu2: 14, fude: 6, fude2: 14, hono: 8, hono2: 14,
};
// 墨の輪で遅くなる長さ（刻み）。遅い間、敵は 2 刻みに 1 回しか動かない
const SLOW_FRAMES = 150;

function startAttack(s, p, kind) {
  p.atkKind = kind;
  p.atk = ATK_LEN[kind];
  p.atkFrame = 0;
  p.atkId = s.nextId++;
  if (kind === 'yari2') {
    const [dx, dy] = DIRV[p.dir];
    p.dash = 18; p.dvx = dx * 3.2; p.dvy = dy * 3.2;
    snd(s, 'dash');
  } else if (kind === 'kaku' || kind === 'kaku2') snd(s, 'punch');
  else if (kind === 'muchi2' || kind === 'mizu2' || kind === 'fude2') snd(s, 'spin');
  else if (kind === 'ken2') snd(s, 'spin');
  else if (kind === 'jutsu2') snd(s, 'heal');
  else if (kind === 'jutsu' || kind === 'mizu' || kind === 'hono' || kind === 'hono2') snd(s, 'bolt');
  else snd(s, 'swing');
}

function overlap(a, bx, by, br) {
  const aw = (a.w !== undefined ? a.w / 2 : a.r);
  const ah = (a.h !== undefined ? a.h / 2 : a.r);
  return Math.abs(a.x - bx) < aw + br && Math.abs(a.y - by) < ah + br;
}

function damageEnemy(s, e, atk, mult, fromX, fromY, atkId) {
  if (e.hp <= 0) return;
  if (atkId && e.hitBy.includes(atkId)) return;
  if (atkId) { e.hitBy.push(atkId); if (e.hitBy.length > 8) e.hitBy.shift(); }
  const d = ENEMIES[e.type];
  let dmg = Math.max(1, Math.round(atk * mult + rand(s) * 1.5) - d.def);
  const boss = d.ai === 'boss';
  // ボスは空にいる間（沼の主の跳びかかり）は当たらない
  if (boss && e.z > 4) return;
  if (boss && e.st === 'tired') dmg *= 2;
  e.hp -= dmg;
  e.hurt = 10;
  fx(s, 'num', e.x, e.y - d.r - 4, dmg);
  snd(s, 'hit');
  if (!boss) {
    const dx = e.x - fromX, dy = e.y - fromY;
    const len = Math.hypot(dx, dy) || 1;
    e.kx = (dx / len) * 3;
    e.ky = (dy / len) * 3;
  }
  if (e.hp <= 0) killEnemy(s, e);
}

function killEnemy(s, e) {
  const d = ENEMIES[e.type];
  e.hp = 0;
  const boss = d.ai === 'boss';
  fx(s, 'poof', e.x, e.y, boss ? 2 : 1);
  snd(s, boss ? 'bossdown' : 'down');
  gainXp(s, d.xp);
  if (boss) {
    const area = ROOMS[e.zone].area;
    s.beaten[area] = true;
    s.saveNow = true;
    s.enemies.forEach((o) => { if (o !== e && o.hp > 0 && o.zone === e.zone) { o.hp = 0; fx(s, 'poof', o.x, o.y, 1); } });
    s.shots = s.shots.filter((sh) => sh.mine);
    // 最後のエリアのボスならクリア。ほかは次のエリアへの門が開く
    if (area === AREA_IDS[AREA_IDS.length - 1]) s.endT = 150;
    else say(s, AREAS[area].name + 'の封じが解けた。' + AREAS[AREA_IDS[AREA_IDS.indexOf(area) + 1]].name + 'への道が開いた');
  } else if (rand(s) < 0.14) {
    s.pickups.push({ id: s.nextId++, k: rand(s) < 0.75 ? 'herb' : 'ether', x: e.x, y: e.y, t: 600 });
  }
}

function hurtPlayer(s, p, atk, fromX, fromY) {
  if (p.down || p.inv > 0 || p.dash > 0 || s.mode !== 'play') return;
  const st = statsOf(s, p);
  const h = s.heroes[p.hero];
  const dmg = Math.max(1, atk - st.def);
  h.hp = Math.max(0, h.hp - dmg);
  p.inv = INV_FRAMES;
  p.hurt = 12;
  p.charge = 0;
  const dx = p.x - fromX, dy = p.y - fromY;
  const len = Math.hypot(dx, dy) || 1;
  p.kx = (dx / len) * KNOCK * st.kb;
  p.ky = (dy / len) * KNOCK * st.kb;
  fx(s, 'num', p.x, p.y - 14, -dmg);
  snd(s, 'hurt');
  if (h.hp <= 0) {
    p.down = true;
    p.revive = 0;
    p.atk = 0;
    snd(s, 'fall');
    if (s.players.every((q) => q.down)) {
      s.mode = 'over';
      s.endT = 0;
    } else {
      say(s, HEROES[p.hero].name + 'が倒れた。そばに立つと起こせる');
    }
  }
}

/* ---------- アイテム・メニュー ---------- */

// メニューに並べる物。i は開いた人。coop では交代を出さない（2 人がそれぞれ別の主人公を受け持つ。ヘルプの主人公にも交代しないため）
function menuEntries(s, i) {
  const p = s.players[i];
  if (!p) return [];
  const h = s.heroes[p.hero];
  const st = statsOf(s, p);
  const list = [
    { k: 'item', item: 'herb', label: '回復の実', count: s.inv.herb, ok: s.inv.herb > 0 && !p.down && h.hp < st.maxHp },
    { k: 'item', item: 'ether', label: '霊薬', count: s.inv.ether, ok: s.inv.ether > 0 && !p.down && h.mp < st.maxMp },
  ];
  if (!s.coop) {
    for (const id of HERO_IDS) if (!s.players.some((q) => q.hero === id)) list.push({ k: 'swap', hero: id, label: HEROES[id].name + 'に交代', ok: true });
  }
  list.push({ k: 'close', label: 'とじる', ok: true });
  return list;
}

function applyAct(s, i, act) {
  const p = s.players[i];
  if (!p || !act || s.mode !== 'play') return false;
  const entry = menuEntries(s, i).find((e) => e.k === act.k && (e.item === act.item || e.hero === act.hero));
  if (!entry || !entry.ok) return false;
  const h = s.heroes[p.hero];
  const st = statsOf(s, p);
  if (act.k === 'item' && act.item === 'herb') {
    s.inv.herb--;
    const v = Math.min(st.maxHp - h.hp, Math.ceil(st.maxHp * 0.5));
    h.hp += v;
    fx(s, 'heal', p.x, p.y - 14, v);
    snd(s, 'heal');
    s.saveNow = true;
  } else if (act.k === 'item' && act.item === 'ether') {
    s.inv.ether--;
    h.mp = st.maxMp;
    fx(s, 'heal', p.x, p.y - 14, 0);
    snd(s, 'heal');
    s.saveNow = true;
  } else if (act.k === 'swap') {
    p.hero = act.hero;
    p.atk = 0; p.charge = 0; p.cd = 10;
    p.dleft = Math.min(p.dleft, WD.heroStats(p.hero, 1).dashes);
    fx(s, 'swap', p.x, p.y, 0);
    snd(s, 'swap');
    s.saveNow = true;
  }
  return true;
}

/* ---------- 1 刻み進める ----------
   inputs[i] = { mx, my（-1〜1）, atk（攻撃ボタンを押している）, dash（ダッシュボタンを押している）, menu（メニューか一時停止を開いている）, act（メニューで選んだ物） } */
function step(s, inputs) {
  inputs = inputs || [];
  for (let i = 0; i < s.players.length; i++) {
    const inp = inputs[i];
    if (inp && inp.act) applyAct(s, i, inp.act);
  }
  s.paused = s.players.some((p, i) => inputs[i] && inputs[i].menu);
  if (s.paused) return s;
  s.tick++;
  if (s.msgT > 0) s.msgT--;
  for (const f of s.fx) f.t++;
  s.fx = s.fx.filter((f) => f.t < FX_LIFE);
  if (s.mode === 'over') return s;
  if (s.endT > 0 && s.beaten) {
    s.endT--;
    if (s.endT === 0) s.mode = 'clear';
  }

  // ヘルプの仲間は、ここで入力を作る（進みの中で決めるので、2 人のときのずれやテストの結果が変わらない）
  if (s.helper && s.players[1]) inputs = [inputs[0], helperInput(s, s.players[1])];
  for (let i = 0; i < s.players.length; i++) updatePlayer(s, s.players[i], inputs[i] || {});
  for (const e of s.enemies) updateEnemy(s, e);
  s.enemies = s.enemies.filter((e) => e.hp > 0);
  updateShots(s);
  updatePickups(s);
  recallHelper(s);
  updateRooms(s);
  updateRoomState(s);
  return s;
}

function updatePlayer(s, p, inp) {
  const h = s.heroes[p.hero];
  const st = statsOf(s, p);
  if (p.inv > 0) p.inv--;
  if (p.hurt > 0) p.hurt--;
  if (p.down) {
    p.held = !!inp.atk;
    // 起きている仲間がそばに立っていると起き上がる
    const near = s.players.some((q) => q !== p && !q.down && Math.abs(q.x - p.x) < 22 && Math.abs(q.y - p.y) < 22);
    p.revive = near ? p.revive + 1 : Math.max(0, p.revive - 2);
    if (p.revive >= REVIVE_FRAMES) reviveP(s, p, 0.3);
    return;
  }
  if (p.cd > 0) p.cd--;

  // 押し戻し
  if (p.kx || p.ky) {
    moveBody(s, p, ...leash(s, p, p.kx, p.ky), BODY);
    p.kx *= 0.6; p.ky *= 0.6;
    if (Math.abs(p.kx) < 0.1) p.kx = 0;
    if (Math.abs(p.ky) < 0.1) p.ky = 0;
  }

  let mx = Number(inp.mx) || 0, my = Number(inp.my) || 0;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  if (len < 0.2) { mx = 0; my = 0; }

  // 攻撃中は向きを変えない。斜めに歩くときは、今向いている向きが含まれていればそのまま（向きがちらつかないように）
  if (!p.atk && (mx || my)) p.dir = facing(p.dir, mx, my);
  // 絵は横向きだけなので、左右どちらを向いて描くかは、最後に左右へ動いた向きで決める
  if (!p.atk && Math.abs(mx) > 0.2) p.face = mx < 0 ? 'l' : 'r';
  else if (!p.atk && (p.dir === 'l' || p.dir === 'r')) p.face = p.dir;

  // ダッシュ：押した瞬間に、歩いている向き（止まっていれば向いている向き）へ短く飛び出す
  if (p.dcd > 0) { p.dcd--; if (p.dcd === 0) p.dleft = st.dashes; }
  const dashPressed = !!inp.dash && !p.dashHeld;
  p.dashHeld = !!inp.dash;
  if (dashPressed && p.dleft > 0 && !p.atk && p.dash <= 2) {
    let vx = mx, vy = my;
    if (!vx && !vy) [vx, vy] = DIRV[p.dir];
    const l = Math.hypot(vx, vy) || 1;
    p.dvx = (vx / l) * DASH_SPEED;
    p.dvy = (vy / l) * DASH_SPEED;
    p.dash = DASH_FRAMES;
    p.dleft--;
    if (p.dcd === 0) p.dcd = DASH_CD;
    p.charge = 0;
    snd(s, 'dash');
  }

  const x0 = p.x, y0 = p.y;
  if (p.dash > 0) {
    p.dash--;
    movePlayer(s, p, p.dvx, p.dvy);
  } else if (p.atk) {
    // 振っている間は止まる（向きを固定したまま流れて、滑って見えないように）。連続突きだけ少し前へ出る
    if (p.atkKind === 'kaku2' && p.atkFrame < KAKU2_LAST + 4) {
      const [dx, dy] = DIRV[p.dir];
      moveBody(s, p, ...leash(s, p, dx * 0.5, dy * 0.5), BODY);
    }
  } else if (mx || my) {
    const spd = st.spd * (p.charge > 0 ? 0.6 : 1);
    movePlayer(s, p, mx * spd, my * spd);
  }
  // 足の運びは進んだ距離で決める（速さと足がずれて滑って見えないように）
  const moved = Math.hypot(p.x - x0, p.y - y0);
  p.walk = moved > 0.05 && !p.atk ? p.walk + moved : 0;

  const pressed = inp.atk && !p.held;
  const released = !inp.atk && p.held;
  p.held = !!inp.atk;

  if (p.atk > 0) {
    p.atkFrame++;
    p.atk--;
    if (p.atkKind === 'jutsu' && p.atkFrame === 5) shootBolt(s, p, st, 1, 0);
    if (p.atkKind === 'jutsu2' && p.atkFrame === 6) healRing(s, p);
    if (p.atkKind === 'bume' && p.atkFrame === 4) throwBoom(s, p, st, false);
    if (p.atkKind === 'yumi' && p.atkFrame === 6) shootArrow(s, p, st, 0);
    if (p.atkKind === 'yumi2' && p.atkFrame === 6) for (const a of [-0.28, 0, 0.28]) shootArrow(s, p, st, a);
    if (p.atkKind === 'bume2' && p.atkFrame === 5) throwBoom(s, p, st, true);
    if (p.atkKind === 'mizu' && p.atkFrame === 5) shootBolt(s, p, st, 1, 0);
    if (p.atkKind === 'hono' && p.atkFrame === 5) shootBolt(s, p, st, 1.1, 0);
    if (p.atkKind === 'hono2' && p.atkFrame === 6) blowFlame(s, p, st);
    if (p.atkKind === 'fude2' && p.atkFrame === 6) inkRing(s, p);
    // 連続突きは 1 発ごとに別の攻撃として当てる（同じ敵に何度も当たるように）
    if (p.atkKind === 'kaku2' && (KAKU2_HITS.includes(p.atkFrame) || p.atkFrame === KAKU2_LAST)) {
      p.atkId = s.nextId++;
      snd(s, 'punch');
    }
    for (const box of attackBoxes(p)) {
      for (const e of s.enemies) {
        if (overlap(box, e.x, e.y, ENEMIES[e.type].r)) damageEnemy(s, e, st.atk, box.mult, p.x, p.y, p.atkId);
      }
    }
    if (p.atk === 0) { p.cd = ATK_CD[p.atkKind]; p.atkKind = ''; }
  } else if (pressed && p.cd <= 0 && !boomOut(s, p)) {
    startAttack(s, p, kindOf(p));
    p.charge = 0;
  } else if (p.held && p.cd <= 0) {
    // ブーメランが飛んでいる間も溜められる（押した瞬間に投げた 1 本目を待たずに、大きいのを投げられるように）
    // 押したままにすると溜まる。溜まりきった瞬間に知らせる
    if (p.charge < CHARGE_FULL) {
      p.charge++;
      if (p.charge === CHARGE_FULL) snd(s, 'ready');
    }
  } else if (released) {
    if (p.charge >= CHARGE_FULL) {
      if (kindOf(p) === 'jutsu' && h.mp < HEAL_MP) {
        say(s, 'MP が足りない（霊薬で戻る）');
        startAttack(s, p, 'jutsu');
      } else {
        if (kindOf(p) === 'jutsu') h.mp -= HEAL_MP;
        startAttack(s, p, kindOf(p) + '2');
      }
    }
    p.charge = 0;
  } else if (!p.held) {
    p.charge = 0;
  }

  // 泉に立つと少しずつ回復する
  if (tile(s, Math.floor(p.x / TILE), Math.floor(p.y / TILE)) === 'S' && s.tick % 6 === 0) {
    if (h.hp < st.maxHp) h.hp++;
    if (h.mp < st.maxMp && s.tick % 18 === 0) h.mp++;
    if (s.tick % 60 === 0) fx(s, 'sparkle', p.x, p.y - 10, 0);
  }

  // 宝箱に触れると開く
  const chest = adjacentTile(s, p, 'C');
  const chestRoom = chest && WD.roomAt(chest.x, chest.y);
  if (chestRoom && !s.opened[chestRoom]) {
    s.opened[chestRoom] = true;
    s.inv.herb = Math.min(ITEM_MAX, s.inv.herb + 2);
    s.inv.ether = Math.min(ITEM_MAX, s.inv.ether + 1);
    fx(s, 'chest', chest.x, chest.y, 0);
    snd(s, 'chest');
    say(s, '宝箱から 回復の実 2 つと 霊薬 1 つ');
    s.saveNow = true;
  }
}

function adjacentTile(s, p, ch) {
  for (const [dx, dy] of [[BODY + 2, 0], [-BODY - 2, 0], [0, BODY + 2], [0, -BODY - 2]]) {
    const tx = Math.floor((p.x + dx) / TILE), ty = Math.floor((p.y + dy) / TILE);
    if (tile(s, tx, ty) === ch) return { x: tx * TILE + 8, y: ty * TILE + 8 };
  }
  return null;
}

function reviveP(s, p, ratio) {
  const st = statsOf(s, p);
  p.down = false;
  p.revive = 0;
  p.inv = 90;
  s.heroes[p.hero].hp = Math.max(1, Math.ceil(st.maxHp * ratio));
  fx(s, 'heal', p.x, p.y - 14, s.heroes[p.hero].hp);
  snd(s, 'revive');
}

// 矢：速く、まっすぐ飛ぶ。a は向いている向きからずらす角度（溜めると 3 本を広げて放つ）
function shootArrow(s, p, st, a) {
  const [dx, dy] = DIRV[p.dir];
  const ang = Math.atan2(dy, dx) + a;
  const vx = Math.cos(ang) * 4.6, vy = Math.sin(ang) * 4.6;
  s.shots.push({ id: s.nextId++, k: 'arrow', x: p.x + dx * 8, y: p.y + dy * 8 - 2, vx, vy, t: 50, atk: st.atk, mult: 1.1, mine: true, owner: p.i });
}

function shootBolt(s, p, st, mult, spread) {
  const [dx, dy] = DIRV[p.dir];
  s.shots.push({ id: s.nextId++, k: 'bolt', x: p.x + dx * 8, y: p.y + dy * 8 - 2, vx: dx * 3.4 + spread * dy, vy: dy * 3.4 + spread * dx, t: 55, atk: st.atk, mult, mine: true, owner: p.i });
}

// ブーメラン：前へ飛んで少しずつ遅くなり、止まったら投げた人のもとへ戻る。敵を通り抜けて、行きと帰りで 1 回ずつ当たる
const BOOM = {
  boom: { v: 4.2, slow: 0.16, r: 5, mult: 0.9 },
  boom2: { v: 5, slow: 0.14, r: 9, mult: 2 },
};
function throwBoom(s, p, st, big) {
  const [dx, dy] = DIRV[p.dir];
  const k = big ? 'boom2' : 'boom';
  s.shots.push({ id: s.nextId++, k, x: p.x + dx * 8, y: p.y + dy * 8 - 2, vx: dx, vy: dy, sp: BOOM[k].v, back: false, t: 180, atk: st.atk, mult: BOOM[k].mult, mine: true, owner: p.i, hid: s.nextId++ });
}

// 自分のブーメランが飛んでいる間は、次の小さいのを投げない（溜めた大きいのは投げられる）
function boomOut(s, p) {
  return kindOf(p) === 'bume' && s.shots.some((sh) => sh.owner === p.i && (sh.k === 'boom' || sh.k === 'boom2'));
}

function updateBoom(s, sh) {
  const def = BOOM[sh.k];
  const owner = s.players[sh.owner];
  sh.t--;
  if (!sh.back) {
    sh.x += sh.vx * sh.sp;
    sh.y += sh.vy * sh.sp;
    sh.sp -= def.slow;
    const wall = shotStop(s, Math.floor(sh.x / TILE), Math.floor(sh.y / TILE));
    // 止まるか壁や地図の端に当たったら戻り始める（帰りは別の攻撃として当てる）
    if (sh.sp <= 0 || wall || sh.x < 0 || sh.x > MAP_W || sh.y < 0 || sh.y > MAP_H) {
      sh.back = true;
      sh.sp = 1;
      sh.hid = s.nextId++;
    }
  } else if (owner) {
    // 帰りは地形を越えて、投げた人を追う
    const dx = owner.x - sh.x, dy = owner.y - 2 - sh.y;
    const d = Math.hypot(dx, dy);
    sh.sp = Math.min(4.2, sh.sp + 0.2);
    if (d <= sh.sp + 4) { sh.t = 0; return; }
    sh.x += (dx / d) * sh.sp;
    sh.y += (dy / d) * sh.sp;
  } else sh.t = 0;
  for (const e of s.enemies) {
    if (e.hp > 0 && overlap({ x: sh.x, y: sh.y, r: def.r }, e.x, e.y, ENEMIES[e.type].r)) {
      if (!e.hitBy.includes(sh.hid)) fx(s, 'spark', sh.x, sh.y, 0);
      damageEnemy(s, e, sh.atk, sh.mult, sh.x - sh.vx * 4, sh.y - sh.vy * 4, sh.hid);
    }
  }
}

// 炎の波：前へまっすぐ進み、敵を通り抜けて、並んだ敵にまとめて当たる（同じ敵には 1 度だけ）
function blowFlame(s, p, st) {
  const [dx, dy] = DIRV[p.dir];
  s.shots.push({ id: s.nextId++, k: 'flame', x: p.x + dx * 10, y: p.y + dy * 10 - 2, vx: dx * 3.2, vy: dy * 3.2, t: 36, atk: st.atk, mult: 1.8, mine: true, owner: p.i, hid: s.nextId++ });
}

// 墨の輪：まわりの敵の動きを、しばらく遅くする（打つのは attackBoxes の fude2）
function inkRing(s, p) {
  fx(s, 'ink', p.x, p.y, 0);
  for (const e of s.enemies) {
    if (e.hp > 0 && Math.abs(e.x - p.x) < 36 + ENEMIES[e.type].r && Math.abs(e.y - p.y) < 36 + ENEMIES[e.type].r) e.slow = SLOW_FRAMES;
  }
}

function healRing(s, p) {
  fx(s, 'ring', p.x, p.y, 0);
  for (const q of s.players) {
    if (Math.abs(q.x - p.x) > 60 || Math.abs(q.y - p.y) > 60) continue;
    const st = statsOf(s, q);
    if (q.down) { reviveP(s, q, 0.4); continue; }
    const h = s.heroes[q.hero];
    const v = Math.min(st.maxHp - h.hp, Math.ceil(st.maxHp * 0.35));
    if (v > 0) { h.hp += v; fx(s, 'heal', q.x, q.y - 14, v); }
  }
}

/* ---------- ヘルプの仲間（コンピューターが動かす） ----------
   倒れた仲間がいれば起こしに行き、敵がいれば縦か横に並んで届く距離から攻撃し、いなければ自分の後ろについて歩く。
   攻撃は 4 方向なので、斜めから近づかずに縦か横へそろえてから打つ */
const REACH = { ken: 14, yari: 24, jutsu: 70, bume: 50, kaku: 12, yumi: 80, muchi: 30, mizu: 70, fude: 16, hono: 60 };

function helperInput(s, p) {
  const ai = p.ai || (p.ai = { atkT: 0, stuck: 0, alt: 0, lx: p.x, ly: p.y });
  const lead = s.players[0];
  const inp = { mx: 0, my: 0, atk: false, dash: false, menu: false };
  if (p.down) return inp;
  const go = (tx, ty, near) => {
    const dx = tx - p.x, dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    if (d <= near) return false;
    inp.mx = dx / d; inp.my = dy / d;
    return true;
  };
  if (lead.down) {
    go(lead.x + 8, lead.y, 6);
  } else {
    let best = null, bd = 140;
    for (const e of s.enemies) {
      if (e.hp <= 0) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bd) { bd = d; best = e; }
    }
    if (best) {
      const reach = REACH[kindOf(p)] || 14;
      const dx = best.x - p.x, dy = best.y - p.y;
      // 縦か横の近い方にそろえる
      const alongX = Math.abs(dx) >= Math.abs(dy);
      const off = alongX ? dy : dx;
      const dist = alongX ? Math.abs(dx) : Math.abs(dy);
      if (Math.abs(off) > 4) {
        if (alongX) inp.my = Math.sign(off); else inp.mx = Math.sign(off);
      } else if (dist > reach) {
        if (alongX) inp.mx = Math.sign(dx); else inp.my = Math.sign(dy);
      } else if (dist < reach * 0.5 && reach > 20) {
        // 飛び道具や長い武器は、少し離れて打つ
        if (alongX) inp.mx = -Math.sign(dx); else inp.my = -Math.sign(dy);
      } else {
        // 敵の方を向いて、押して離すを繰り返す（押した瞬間に攻撃が出る）
        p.dir = alongX ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'd' : 'u');
        ai.atkT++;
        inp.atk = ai.atkT % 2 === 1;
      }
    } else if (Math.hypot(lead.x - p.x, lead.y - p.y) > 70 && p.dleft > 0) {
      // 遅れたらダッシュで追いつく
      go(lead.x, lead.y, 20);
      inp.dash = !p.dashHeld;
    } else {
      go(lead.x - DIRV[lead.dir][0] * 18, lead.y - DIRV[lead.dir][1] * 18, 14);
    }
  }
  // 歩こうとして 20 刻み進めなければ、しばらく横へよける
  const moving = inp.mx || inp.my;
  if (moving && Math.hypot(p.x - ai.lx, p.y - ai.ly) < 0.3) ai.stuck++;
  else ai.stuck = Math.max(0, ai.stuck - 1);
  ai.lx = p.x; ai.ly = p.y;
  if (ai.stuck > 20) { ai.alt = 24; ai.stuck = 0; }
  if (ai.alt > 0) {
    ai.alt--;
    const mx = inp.mx;
    inp.mx = -inp.my || 0.7; inp.my = mx || 0.7;
  }
  return inp;
}

/* ---------- 敵 ---------- */

function nearestPlayer(s, e) {
  let best = null, bd = Infinity;
  for (const p of s.players) {
    if (p.down) continue;
    const d = Math.hypot(p.x - e.x, p.y - e.y);
    if (d < bd) { bd = d; best = p; }
  }
  return best ? { p: best, d: bd } : null;
}

function faceToward(e, dx, dy) {
  e.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'd' : 'u');
}

function updateEnemy(s, e) {
  const d = ENEMIES[e.type];
  if (e.hurt > 0) e.hurt--;
  if (e.kx || e.ky) {
    moveBody(s, e, e.kx, e.ky, d.r);
    e.kx *= 0.75; e.ky *= 0.75;
    if (Math.abs(e.kx) < 0.1) e.kx = 0;
    if (Math.abs(e.ky) < 0.1) e.ky = 0;
  }
  // 墨で遅くなっている間は、2 刻みに 1 回だけ動く（体当たりの痛みはそのまま）
  const still = e.slow > 0 && (e.slow-- % 2 === 1);
  const near = nearestPlayer(s, e);
  if (!still && e.t > 0) e.t--;
  if (still) { /* 遅い間の休み */ } else if (d.ai === 'koke') koke(s, e, near);
  else if (d.ai === 'toge') toge(s, e, near);
  else if (d.ai === 'kinoko') kinoko(s, e, near);
  else if (d.ai === 'kitsune') kitsune(s, e, near);
  else if (d.ai === 'boss') bossAI(s, e, near);
  // ぶつかると痛い（ボスは体の四角で判定する。空にいる間は当たらない）
  const boss = d.ai === 'boss';
  if (boss && e.z > 4) return;
  for (const p of s.players) {
    const r = boss ? 16 : d.r - 1;
    if (e.hp > 0 && overlap({ x: e.x, y: e.y + (boss ? 2 : 0), r }, p.x, p.y, BODY)) hurtPlayer(s, p, d.atk, e.x, e.y);
  }
}

// 苔玉：間を置いて、近い主人公へ向かって跳ねる
function koke(s, e, near) {
  if (e.st === 'hop') {
    e.z = Math.sin((1 - e.t / 24) * Math.PI) * 6;
    moveBody(s, e, e.vx, e.vy, ENEMIES[e.type].r);
    if (e.t <= 0) { e.st = 'idle'; e.z = 0; e.t = 30 + Math.floor(rand(s) * 40); }
    return;
  }
  if (e.t <= 0) {
    let ang = rand(s) * Math.PI * 2;
    if (near && near.d < 110) ang = Math.atan2(near.p.y - e.y, near.p.x - e.x) + (rand(s) - 0.5) * 0.6;
    e.vx = Math.cos(ang) * 0.9;
    e.vy = Math.sin(ang) * 0.9;
    faceToward(e, e.vx, e.vy);
    e.st = 'hop';
    e.t = 24;
  }
}

// 棘虫：うろつき、縦か横に並ぶと一直線に突っ込む（壁にぶつかると目を回す）
function toge(s, e, near) {
  const r = ENEMIES[e.type].r;
  if (e.st === 'rush') {
    if (moveBody(s, e, e.vx, e.vy, r) || e.t <= 0) { e.st = 'dizzy'; e.t = 50; }
    return;
  }
  if (e.st === 'aim') {
    if (e.t <= 0) { e.st = 'rush'; e.t = 60; snd(s, 'rush'); }
    return;
  }
  if (e.st === 'dizzy') {
    if (e.t <= 0) { e.st = 'idle'; e.t = 20; }
    return;
  }
  if (near && near.d < 140 && (Math.abs(near.p.x - e.x) < 8 || Math.abs(near.p.y - e.y) < 8)) {
    const dx = near.p.x - e.x, dy = near.p.y - e.y;
    faceToward(e, dx, dy);
    const [vx, vy] = DIRV[e.dir];
    e.vx = vx * 2.6; e.vy = vy * 2.6;
    e.st = 'aim';
    e.t = 22;
    return;
  }
  if (e.t <= 0) {
    const dirs = ['u', 'd', 'l', 'r'];
    e.dir = dirs[Math.floor(rand(s) * 4)];
    e.t = 40 + Math.floor(rand(s) * 50);
  }
  const [vx, vy] = DIRV[e.dir];
  if (moveBody(s, e, vx * 0.5, vy * 0.5, r)) e.t = 0;
}

// 胞子茸：その場から動かず、近い主人公へ胞子を飛ばす
function kinoko(s, e, near) {
  if (!near || near.d > 150) return;
  faceToward(e, near.p.x - e.x, near.p.y - e.y);
  if (e.st === 'puff') {
    if (e.t <= 0) {
      const ang = Math.atan2(near.p.y - e.y, near.p.x - e.x);
      const d = ENEMIES[e.type];
      // 鬼火・火の粉は少し速い
      const sp = d.shot === 'spore' ? 1.4 : 1.8;
      s.shots.push({ id: s.nextId++, k: d.shot, x: e.x, y: e.y - 3, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, t: 120, atk: d.atk, mine: false });
      snd(s, 'puff');
      e.st = 'idle';
      e.t = 90 + Math.floor(rand(s) * 40);
    }
    return;
  }
  if (e.t <= 0) { e.st = 'puff'; e.t = 24; }
}

// 影狐：素早く回り込み、間を置いて飛びかかる
function kitsune(s, e, near) {
  const r = ENEMIES[e.type].r;
  if (!near) return;
  const dx = near.p.x - e.x, dy = near.p.y - e.y;
  if (e.st === 'lunge') {
    moveBody(s, e, e.vx, e.vy, r);
    e.vx *= 0.94; e.vy *= 0.94;
    if (e.t <= 0) { e.st = 'idle'; e.t = 40 + Math.floor(rand(s) * 30); }
    return;
  }
  if (e.st === 'crouch') {
    if (e.t <= 0) {
      const len = Math.hypot(dx, dy) || 1;
      e.vx = (dx / len) * 3.6; e.vy = (dy / len) * 3.6;
      e.st = 'lunge'; e.t = 26;
      snd(s, 'rush');
    }
    return;
  }
  faceToward(e, dx, dy);
  // 相手の周りを、間合い 40px ほどで回る
  const ang = Math.atan2(-dy, -dx) + 0.04;
  const tx = near.p.x + Math.cos(ang) * 42, ty = near.p.y + Math.sin(ang) * 42;
  const mx = tx - e.x, my = ty - e.y;
  const ml = Math.hypot(mx, my) || 1;
  moveBody(s, e, (mx / ml) * Math.min(1.3, ml), (my / ml) * Math.min(1.3, ml), r);
  if (e.t <= 0 && near.d < 70) { e.st = 'crouch'; e.t = 26; }
}

/* ボス：大技を順に繰り返し、大技の後に疲れて（目が暗くなり）よく効く。どのボスも同じ作りで、技の並びと強さが違う。
   seeds 撃つ物をばらまく / roots 予告の輪の場所を突き上げる / summon 手下を呼ぶ / jump 予告の輪へ跳びかかる（沼の主だけ） */
const BOSS = {
  nushi: { order: ['seeds', 'roots', 'seeds', 'summon'], sway: 24, shots: [5, 7], speed: 1.9, spread: 0.28 },
  oogama: { order: ['seeds', 'jump', 'seeds', 'summon', 'jump'], sway: 0, shots: [5, 8], speed: 2, spread: 0.32 },
  enryu: { order: ['seeds', 'roots', 'summon', 'seeds', 'roots'], sway: 40, shots: [7, 11], speed: 2.3, spread: 0.24 },
};

function bossAI(s, e, near) {
  const d = ENEMIES[e.type], B = BOSS[e.type];
  const half = e.hp < e.maxHp / 2;
  const o = WD.roomOrigin(e.zone);
  // 左右にゆれる（出た刻みから数えて、出た瞬間に横へ飛ばないように）
  if (B.sway) {
    e.sway = Math.sin((s.tick - (e.born || 0)) / 40) * B.sway;
    e.x = e.cx + e.sway;
  }
  if (e.st === 'wake') {
    if (e.t <= 0) { e.st = 'idle'; e.t = 40; snd(s, 'roar'); }
    return;
  }
  if (e.st === 'tired') {
    if (e.t <= 0) { e.st = 'idle'; e.t = half ? 30 : 50; }
    return;
  }
  if (e.st === 'seeds') {
    if (e.t === 20 && near) {
      const base = Math.atan2(near.p.y - e.y, near.p.x - e.x);
      const n = half ? B.shots[1] : B.shots[0];
      for (let k = 0; k < n; k++) {
        const ang = base + (k - (n - 1) / 2) * B.spread;
        s.shots.push({ id: s.nextId++, k: d.shot, x: e.x, y: e.y + 8, vx: Math.cos(ang) * B.speed, vy: Math.sin(ang) * B.speed, t: 140, atk: d.atk - 1, mine: false });
      }
      snd(s, 'puff');
    }
    if (e.t <= 0) { e.st = 'tired'; e.t = 60; }
    return;
  }
  if (e.st === 'roots') {
    // 予告の輪が出た 40 刻み後に、輪の場所が突き上がる（根・火柱）
    if (e.t === 40) {
      e.marks = s.players.filter((p) => !p.down).map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
      for (const m of e.marks) fx(s, 'mark', m.x, m.y, 40);
      if (half) for (let k = 0; k < 2; k++) {
        const m = { x: Math.round(o.x + 40 + rand(s) * (W - 80)), y: Math.round(o.y + 56 + rand(s) * 64) };
        e.marks.push(m);
        fx(s, 'mark', m.x, m.y, 40);
      }
    }
    if (e.t === 1 && e.marks) {
      for (const m of e.marks) {
        fx(s, d.strike, m.x, m.y, 0);
        for (const p of s.players) if (Math.abs(p.x - m.x) < 13 && Math.abs(p.y - m.y) < 13) hurtPlayer(s, p, d.atk + 1, m.x, m.y - 10);
      }
      snd(s, 'root');
      e.marks = null;
    }
    if (e.t <= 0) { e.st = 'tired'; e.t = 70; }
    return;
  }
  if (e.st === 'jump') {
    // 跳ぶ前に狙う所へ輪を出し、空にいる間に輪の上へ動き、降りた所の周りを打つ
    if (e.t === 56 && near) {
      e.mark = { x: Math.round(near.p.x), y: Math.round(Math.max(o.y + 40, Math.min(o.y + H - 30, near.p.y))) };
      fx(s, 'mark', e.mark.x, e.mark.y, 40);
    }
    if (e.mark && e.t < 50 && e.t > 10) {
      const k = (50 - e.t) / 40;
      e.z = Math.sin(k * Math.PI) * 40;
      e.x += (e.mark.x - e.x) * 0.12;
      e.y += (e.mark.y - 10 - e.y) * 0.12;
    }
    if (e.t === 10 && e.mark) {
      e.z = 0;
      fx(s, d.strike, e.mark.x, e.mark.y, 0);
      for (const p of s.players) if (Math.abs(p.x - e.mark.x) < 24 && Math.abs(p.y - e.mark.y) < 20) hurtPlayer(s, p, d.atk + 2, e.mark.x, e.mark.y - 10);
      snd(s, 'root');
      e.mark = null;
    }
    if (e.t <= 0) { e.st = 'tired'; e.t = 70; e.z = 0; }
    return;
  }
  if (e.st === 'summon') {
    if (e.t === 10) {
      const kids = s.enemies.filter((q) => q.type === d.kid && q.zone === e.zone && q.hp > 0).length;
      for (let k = 0; k < 2 && kids + k < 4; k++) {
        const c = spawnEnemy(s, d.kid, e.x + (k ? 26 : -26), e.y + 24, e.zone);
        c.t = 20;
        fx(s, 'poof', c.x, c.y, 1);
      }
      snd(s, 'roar');
    }
    if (e.t <= 0) { e.st = 'idle'; e.t = 40; }
    return;
  }
  if (e.t <= 0) {
    e.n = ((e.n || 0) + 1) % B.order.length;
    e.st = B.order[e.n];
    e.t = e.st === 'roots' ? 60 : e.st === 'jump' ? 60 : e.st === 'summon' ? 30 : 40;
  }
}

/* ---------- 飛び道具・拾い物 ---------- */

function updateFlame(s, sh) {
  sh.x += sh.vx;
  sh.y += sh.vy;
  sh.t--;
  if (shotStop(s, Math.floor(sh.x / TILE), Math.floor(sh.y / TILE))) sh.t = 0;
  if (sh.t <= 0) return;
  for (const e of s.enemies) {
    if (e.hp > 0 && overlap({ x: sh.x, y: sh.y, r: 8 }, e.x, e.y, ENEMIES[e.type].r)) {
      if (!e.hitBy.includes(sh.hid)) fx(s, 'spark', sh.x, sh.y, 0);
      damageEnemy(s, e, sh.atk, sh.mult, sh.x - sh.vx * 4, sh.y - sh.vy * 4, sh.hid);
    }
  }
}

function updateShots(s) {
  for (const sh of s.shots) {
    if (sh.k === 'boom' || sh.k === 'boom2') { updateBoom(s, sh); continue; }
    if (sh.k === 'flame') { updateFlame(s, sh); continue; }
    sh.x += sh.vx;
    sh.y += sh.vy;
    sh.t--;
    if (shotStop(s, Math.floor(sh.x / TILE), Math.floor(sh.y / TILE))) sh.t = 0;
    if (sh.x < -8 || sh.x > MAP_W + 8 || sh.y < -8 || sh.y > MAP_H + 8) sh.t = 0;
    if (sh.t <= 0) continue;
    if (sh.mine) {
      for (const e of s.enemies) {
        if (e.hp > 0 && overlap({ x: sh.x, y: sh.y, r: 3 }, e.x, e.y, ENEMIES[e.type].r)) {
          damageEnemy(s, e, sh.atk, sh.mult, sh.x - sh.vx * 4, sh.y - sh.vy * 4, 0);
          sh.t = 0;
          fx(s, 'spark', sh.x, sh.y, 0);
          break;
        }
      }
    } else {
      for (const p of s.players) {
        if (!p.down && overlap({ x: sh.x, y: sh.y, r: 2 }, p.x, p.y, BODY)) {
          // 剣・槍の振りが当たると、飛んでくる物を払える
          const parried = attackBoxes(p).some((b) => overlap(b, sh.x, sh.y, 2));
          if (!parried) hurtPlayer(s, p, sh.atk, sh.x - sh.vx * 4, sh.y - sh.vy * 4);
          sh.t = 0;
          fx(s, 'spark', sh.x, sh.y, 0);
          break;
        }
      }
      // 大きいブーメランも飛んでくる物を払う
      if (s.shots.some((b) => b.k === 'boom2' && b.t > 0 && overlap({ x: b.x, y: b.y, r: BOOM.boom2.r }, sh.x, sh.y, 2))) {
        sh.t = 0;
        fx(s, 'spark', sh.x, sh.y, 0);
        snd(s, 'parry');
      }
      for (const p of s.players) {
        if (sh.t > 0 && !p.down && attackBoxes(p).some((b) => overlap(b, sh.x, sh.y, 3))) {
          sh.t = 0;
          fx(s, 'spark', sh.x, sh.y, 0);
          snd(s, 'parry');
        }
      }
    }
  }
  s.shots = s.shots.filter((sh) => sh.t > 0);
}

function updatePickups(s) {
  for (const it of s.pickups) {
    it.t--;
    for (const p of s.players) {
      if (it.t > 0 && !p.down && Math.abs(p.x - it.x) < 10 && Math.abs(p.y - it.y) < 10) {
        s.inv[it.k] = Math.min(ITEM_MAX, s.inv[it.k] + 1);
        it.t = 0;
        fx(s, 'pick', it.x, it.y, 0);
        snd(s, 'pick');
        say(s, (it.k === 'herb' ? '回復の実' : '霊薬') + 'を拾った');
        s.saveNow = true;
      }
    }
  }
  s.pickups = s.pickups.filter((it) => it.t > 0);
}

// 区画の敵を全部倒すと灯籠が灯り、戻り先になる
function updateRoomState(s) {
  for (const id of LANTERN_ROOMS) {
    if (s.lit[id] || !s.spawned[id] || s.enemies.some((e) => e.zone === id)) continue;
    s.lit[id] = true;
    setCheckpoint(s, id);
    s.saveNow = true;
    const spot = lanternSpot(id);
    fx(s, 'lit', spot.x, spot.y, 0);
    snd(s, 'lit');
    const area = ROOMS[id].area;
    const left = WD.AREA_LANTERNS[area].filter((r) => !s.lit[r]).length;
    say(s, left ? '灯籠が灯った（' + AREAS[area].name + 'の残り ' + left + ' つ）' : AREAS[area].name + 'の灯籠がすべて灯った。茨の門が消えていく');
  }
}

function lanternSpot(id) {
  const def = ROOMS[id];
  const o = WD.roomOrigin(id);
  for (let ty = 0; ty < WD.ROWS; ty++) {
    const tx = def.rows[ty].indexOf('L');
    if (tx >= 0) return { x: o.x + tx * TILE + 8, y: o.y + ty * TILE + 8 };
  }
  return { x: o.x + W / 2, y: o.y + H / 2 };
}

// 1 人のとき、ヘルプの仲間が画面の外へ出たら、自分の近くへ呼び寄せる（本人の決めごと 2026-12-21）
function recallHelper(s) {
  if (!s.helper) return;
  const lead = s.players[0], p = s.players[1];
  if (!p || lead.down) return;
  if (Math.abs(p.x - lead.x) <= W / 2 + 4 && Math.abs(p.y - lead.y) <= H / 2 + 4) return;
  const [bx, by] = DIRV[lead.dir];
  const tries = [[-bx * 16, -by * 16], [16, 0], [-16, 0], [0, 16], [0, -16], [0, 0]];
  for (const [dx, dy] of tries) {
    if (blocked(s, lead.x + dx, lead.y + dy, BODY)) continue;
    p.x = lead.x + dx; p.y = lead.y + dy;
    p.dash = 0; p.atk = 0; p.kx = 0; p.ky = 0; p.dir = lead.dir;
    if (p.ai) { p.ai.lx = p.x; p.ai.ly = p.y; }
    fx(s, 'swap', p.x, p.y, 0);
    return;
  }
}

// やられた後：戻り先の部屋から、全員の体力と MP を満たして始め直す。レベルと拾った物はそのまま
function retry(s) {
  for (const id of HERO_IDS) {
    const st = WD.heroStats(id, s.heroes[id].lv);
    s.heroes[id].hp = st.maxHp;
    s.heroes[id].mp = st.maxMp;
  }
  for (const p of s.players) { p.down = false; p.revive = 0; p.inv = 60; p.held = true; p.dcd = 0; p.dleft = WD.heroStats(p.hero, 1).dashes; }
  s.mode = 'play';
  s.fx = [];
  enterRoom(s, s.checkpoint);
}

/* ---------- 画面に送る様子 ----------
   描く側（ゲストの端末も含む）が使う物だけを、丸めた数で取り出す */
const r1 = (v) => Math.round(v * 10) / 10;

function snapshot(s) {
  return {
    v: 1, tick: s.tick, mode: s.mode, room: s.room, coop: s.coop, helper: !!s.helper, paused: s.paused,
    msg: s.msgT > 0 ? s.msg : '', beaten: AREA_IDS.filter((a) => s.beaten[a]), checkpoint: s.checkpoint,
    inv: { herb: s.inv.herb, ether: s.inv.ether },
    lit: Object.keys(s.lit).filter((k) => s.lit[k]),
    opened: Object.keys(s.opened).filter((k) => s.opened[k]),
    heroes: Object.fromEntries(HERO_IDS.map((id) => [id, { lv: s.heroes[id].lv, xp: s.heroes[id].xp, hp: s.heroes[id].hp, mp: s.heroes[id].mp }])),
    players: s.players.map((p) => ({
      hero: p.hero, x: r1(p.x), y: r1(p.y), dir: p.dir, face: p.face, walk: r1(p.walk), atk: p.atk, atkKind: p.atkKind, atkFrame: p.atkFrame || 0,
      charge: p.charge, inv: p.inv, down: p.down, revive: p.revive, hurt: p.hurt,
      dash: p.dash, dcd: p.dcd, dleft: p.dleft, boomOut: boomOut(s, p),
    })),
    enemies: s.enemies.map((e) => ({ id: e.id, type: e.type, x: r1(e.x), y: r1(e.y), z: r1(e.z || 0), hp: e.hp, maxHp: e.maxHp, dir: e.dir, st: e.st, t: e.t, hurt: e.hurt })),
    // a は飛ぶ向き（矢の絵の向きに使う）。o は撃った主人公の番号（主人公の飛び道具は、その人の得物の絵で描く。敵の弾は -1）
    shots: s.shots.map((sh) => ({ k: sh.k, x: r1(sh.x), y: r1(sh.y), a: r1(Math.atan2(sh.vy || 0, sh.vx || 0)), o: sh.mine ? sh.owner : -1 })),
    pickups: s.pickups.map((it) => ({ k: it.k, x: r1(it.x), y: r1(it.y), t: it.t })),
    fx: s.fx.map((f) => ({ id: f.id, k: f.k, x: f.x, y: f.y, v: f.v, t: f.t })),
  };
}

return {
  CHARGE_FULL, ITEM_MAX, HEAL_MP, BODY, REVIVE_FRAMES, DASH_FRAMES, DASH_CD,
  newState, step, snapshot, saveData, loadSave, menuEntries, applyAct, retry, allLit, areaLit, gateOpen, blocked, enterRoom, gainXp, attackBoxes, startSpot,
};
});
