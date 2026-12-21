/* ミツトモシ：画面と入力（キーボード・ゲームパッド・タッチ）、1 秒 60 刻みの進行、描画、重ねる画面、端末への保存。
   ゲームの進みは sim.js、絵は art.js、音は audio.js */
(function () {
'use strict';
const WD = window.MAWorld;
const SIM = window.MASim;
const ART = window.MAArt;
const AU = window.MAAudio;
const $ = (s) => document.querySelector(s);
const STEP_MS = 1000 / 60;

/* ---------- 端末への保存 ---------- */

const STORE_KEY = 'mitsu-tomoshi-v1';

function loadStore() {
  const base = { game: null, muted: false };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      base.game = SIM.loadSave(raw.game);
      base.muted = raw.muted === true;
    }
  } catch (e) {}
  return base;
}

let store = loadStore();

function saveStore() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) {}
}

/* ---------- 画面 ---------- */

const cv = $('#screen');
cv.width = WD.W;
cv.height = WD.H;
const g = cv.getContext('2d');
g.imageSmoothingEnabled = false;

let mode = 'title';      // title | select | play
let S = null;            // ゲームの状態（sim.js）
let view = null;         // 描く様子（sim.snapshot の形）
let overlay = 'title';   // 出している重ねる画面（なければ ''）
let paused = false;
let acc = 0;
let last = 0;
let t = 0;               // 描いた回数（点滅などに使う）
let lastFx = 0;
let roomCv = null;
let roomKey = '';
let startConfirm = false;

const ring = { open: false, sel: 0, a: 0, entries: [] };

/* ---------- 入力 ---------- */

const KEYS = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down',
  KeyZ: 'attack', KeyJ: 'attack', Space: 'attack',
  KeyX: 'menu', KeyK: 'menu',
  Escape: 'pause', KeyP: 'pause',
};
const held = new Set();
const tapped = new Set();       // 1 刻みより短い押下も取りこぼさない
const touchBtn = new Map();     // pointerId → 'attack' | 'menu'
const stick = { id: null, x0: 0, y0: 0, mx: 0, my: 0 };
let prev = {};
let atkLock = false;            // メニューを閉じた攻撃ボタンを、離すまで攻撃に使わない

window.addEventListener('keydown', (e) => {
  const act = KEYS[e.code];
  if (!act) return;
  const onButton = e.target instanceof HTMLElement && e.target.closest('button, a, input');
  if (onButton && (e.code === 'Enter' || e.code === 'Space')) return;
  if (act === 'pause' && overlay === 'pause') { e.preventDefault(); resume(); return; }
  if (mode !== 'play' || overlay) return;
  e.preventDefault();
  AU.init();
  if (!e.repeat) tapped.add(act);
  held.add(act);
});
window.addEventListener('keyup', (e) => { const act = KEYS[e.code]; if (act) held.delete(act); });
window.addEventListener('blur', () => { held.clear(); touchBtn.clear(); stick.id = null; stick.mx = stick.my = 0; });

function bindTouch() {
  const pad = $('.pad');
  // 連打で文字の選択や拡大が始まらないように（iPhone の Safari）。pointer イベントはそのまま届く
  pad.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
  $('#stage').addEventListener('selectstart', (e) => e.preventDefault());
  $('#stage').addEventListener('dblclick', (e) => e.preventDefault());

  for (const b of document.querySelectorAll('[data-act]')) {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      document.body.classList.add('touch');
      b.setPointerCapture(e.pointerId);
      touchBtn.set(e.pointerId, b.dataset.act);
      tapped.add(b.dataset.act);
      b.classList.add('on');
      AU.init();
    });
    const up = (e) => { touchBtn.delete(e.pointerId); b.classList.remove('on'); };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('lostpointercapture', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // スティック：触れた所を中心に、そこからずらした向きと大きさで歩く（8 方向に限らない）
  const area = $('#stick');
  const knob = $('#stickKnob');
  const R = 36;
  const show = () => {
    knob.style.transform = 'translate(' + (stick.mx * R).toFixed(1) + 'px,' + (stick.my * R).toFixed(1) + 'px)';
  };
  area.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    document.body.classList.add('touch');
    area.setPointerCapture(e.pointerId);
    const r = area.getBoundingClientRect();
    stick.id = e.pointerId;
    stick.x0 = r.left + r.width / 2;
    stick.y0 = r.top + r.height / 2;
    move(e);
    AU.init();
  });
  const move = (e) => {
    if (e.pointerId !== stick.id) return;
    let dx = (e.clientX - stick.x0) / R, dy = (e.clientY - stick.y0) / R;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    stick.mx = dx; stick.my = dy;
    show();
  };
  area.addEventListener('pointermove', move);
  const up = (e) => {
    if (e.pointerId !== stick.id) return;
    stick.id = null; stick.mx = 0; stick.my = 0;
    show();
  };
  area.addEventListener('pointerup', up);
  area.addEventListener('pointercancel', up);
  area.addEventListener('lostpointercapture', up);
  area.addEventListener('contextmenu', (e) => e.preventDefault());
}

// 今の入力。mx, my は -1〜1。pressed は押した瞬間
function readInput() {
  const now = { mx: 0, my: 0, attack: false, menu: false, pause: false };
  if (held.has('left')) now.mx -= 1;
  if (held.has('right')) now.mx += 1;
  if (held.has('up')) now.my -= 1;
  if (held.has('down')) now.my += 1;
  for (const a of ['attack', 'menu', 'pause']) if (held.has(a)) now[a] = true;
  for (const a of touchBtn.values()) now[a] = true;
  if (stick.id !== null) { now.mx = stick.mx; now.my = stick.my; }
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && Array.from(pads).find((p) => p && p.connected);
  if (gp) {
    const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    if (Math.hypot(ax, ay) > 0.25) { now.mx = ax; now.my = ay; }
    if (b(14)) now.mx = -1;
    if (b(15)) now.mx = 1;
    if (b(12)) now.my = -1;
    if (b(13)) now.my = 1;
    if (b(0) || b(2)) now.attack = true;
    if (b(1) || b(3)) now.menu = true;
    if (b(9)) now.pause = true;
  }
  const pressed = {};
  for (const a of ['attack', 'menu', 'pause']) pressed[a] = (now[a] && !prev[a]) || tapped.has(a);
  // 左右の倒し始めも「押した」とみなす（リング型メニューを回すため）
  pressed.left = (now.mx < -0.5 && !(prev.mx < -0.5)) || tapped.has('left');
  pressed.right = (now.mx > 0.5 && !(prev.mx > 0.5)) || tapped.has('right');
  tapped.clear();
  prev = now;
  return { now, pressed };
}

/* ---------- リング型メニュー ---------- */

function openRing() {
  ring.entries = SIM.menuEntries(S, 0);
  ring.sel = Math.max(0, ring.entries.findIndex((e) => e.ok && e.k !== 'close'));
  ring.open = true;
  AU.sfx('open');
}

function closeRing() {
  ring.open = false;
  atkLock = true;
  AU.sfx('close');
}

function ringInput(inp) {
  ring.entries = SIM.menuEntries(S, 0);
  const n = ring.entries.length;
  if (inp.pressed.left) { ring.sel = (ring.sel + n - 1) % n; AU.sfx('move'); }
  if (inp.pressed.right) { ring.sel = (ring.sel + 1) % n; AU.sfx('move'); }
  if (inp.pressed.menu || inp.pressed.pause) { closeRing(); return null; }
  if (inp.pressed.attack) {
    const en = ring.entries[ring.sel];
    if (!en) return null;
    if (en.k === 'close') { closeRing(); return null; }
    if (!en.ok) { AU.sfx('nope'); return null; }
    closeRing();
    return en.k === 'item' ? { k: 'item', item: en.item } : { k: 'swap', hero: en.hero };
  }
  return null;
}

/* ---------- 進行 ---------- */

function tick() {
  const inp = readInput();
  if (inp.pressed.pause && !ring.open) { openPause(); return; }
  let act = null;
  if (ring.open) act = ringInput(inp);
  else if (inp.pressed.menu && S.mode === 'play') openRing();
  if (atkLock && !inp.now.attack) atkLock = false;
  const atk = inp.now.attack && !ring.open && !atkLock;
  SIM.step(S, [{ mx: ring.open ? 0 : inp.now.mx, my: ring.open ? 0 : inp.now.my, atk, menu: ring.open, act }]);
  if (S.saveNow) {
    S.saveNow = false;
    store.game = SIM.saveData(S);
    saveStore();
  }
  if (S.mode === 'over' && overlay !== 'over') showOver();
  if (S.mode === 'clear' && overlay !== 'clear') showClear();
}

function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, ts - (last || ts));
  last = ts;
  if (mode === 'play' && !paused && !overlay) {
    acc += dt;
    let n = 0;
    while (acc >= STEP_MS && n < 5) { tick(); acc -= STEP_MS; n++; }
    if (n >= 5) acc = 0;
  } else {
    acc = 0;
  }
  if (S) view = SIM.snapshot(S);
  render();
}

/* ---------- 描画 ---------- */

function render() {
  t++;
  if (!view) {
    g.fillStyle = '#0c1612';
    g.fillRect(0, 0, WD.W, WD.H);
    return;
  }
  const allLit = WD.LANTERN_ROOMS.every((id) => view.lit.includes(id));
  const key = view.room + '|' + view.lit.join(',') + '|' + view.opened.join(',') + '|' + allLit;
  if (key !== roomKey) {
    roomCv = ART.renderRoom(view.room, { lit: view.lit, opened: view.opened, allLit });
    roomKey = key;
  }
  g.drawImage(roomCv, 0, 0);
  ART.animTiles(g, view.room, t);
  for (const it of view.pickups) ART.drawPickup(g, it, t);
  // 足もと順（奥から手前）に描く
  const list = [];
  view.players.forEach((p, i) => list.push({ y: p.y, k: 'p', o: p, i }));
  for (const e of view.enemies) list.push({ y: e.type === 'nushi' ? e.y + 12 : e.y, k: 'e', o: e });
  list.sort((a, b) => a.y - b.y);
  for (const it of list) {
    if (it.k === 'p') ART.drawHero(g, it.o, t, view.coop ? it.i : undefined);
    else ART.drawEnemy(g, it.o, t);
  }
  for (const sh of view.shots) ART.drawShot(g, sh, t);
  for (const f of view.fx) ART.drawFx(g, f);
  ART.lights(g, view, t);
  if (ring.open || ring.a > 0) {
    ring.a = ring.open ? Math.min(1, ring.a + 0.2) : Math.max(0, ring.a - 0.25);
    const me = view.players[0];
    if (ring.a > 0) ART.drawRing(g, Math.round(me.x), Math.round(me.y - 2), ring.entries, ring.sel, ring.a, t);
  }
  updateRingLabel();
  playFx();
  updateHud();
  updateMusic();
}

let ringLabelText = '';
function updateRingLabel() {
  const el = $('#ringLabel');
  const en = ring.open && ring.entries[ring.sel];
  const text = en ? en.label + (en.k === 'item' ? ' × ' + en.count : '') + (en.ok ? '' : '（今は使えない）') : '';
  if (text === ringLabelText) return;
  ringLabelText = text;
  el.textContent = text;
  el.hidden = !text;
}

// 効果音は、様子の中の新しい印（snd）を見て鳴らす（2 人のときゲストの端末でも同じように鳴るように）
function playFx() {
  let top = lastFx;
  for (const f of view.fx) {
    if (f.id > lastFx) {
      if (f.k === 'snd') AU.sfx(f.v);
      if (f.id > top) top = f.id;
    }
  }
  lastFx = top;
}

function updateMusic() {
  if (mode !== 'play') return;
  const def = WD.ROOMS[view.room];
  const bossAlive = view.enemies.some((e) => e.type === 'nushi');
  AU.music(bossAlive ? 'boss' : def.spring ? 'spring' : 'forest');
}

/* ---------- 状態の表示 ---------- */

let hudKey = '';
function updateHud() {
  const hud = $('#hud');
  if (mode !== 'play') { hud.hidden = true; return; }
  hud.hidden = false;
  const parts = view.players.map((p) => {
    const h = view.heroes[p.hero];
    const st = WD.heroStats(p.hero, h.lv);
    return [p.hero, h.lv, h.hp, st.maxHp, h.mp, st.maxMp, h.xp, WD.xpToNext(h.lv), p.down];
  });
  const litN = WD.LANTERN_ROOMS.filter((id) => view.lit.includes(id)).length;
  const key = JSON.stringify([parts, view.inv, litN, view.msg, view.room]);
  if (key === hudKey) return;
  hudKey = key;
  parts.forEach((pt, i) => {
    const box = $('#hudP' + i);
    box.hidden = false;
    const [hero, lv, hp, maxHp, mp, maxMp, xp, next, down] = pt;
    box.querySelector('.hp-name').textContent = (view.coop ? (i + 1) + 'P ' : '') + WD.HEROES[hero].name;
    box.querySelector('.hp-lv').textContent = 'Lv' + lv;
    box.querySelector('.g-hp').style.setProperty('--v', (hp / maxHp).toFixed(3));
    box.querySelector('.num-hp').textContent = down ? '倒れた' : hp + '/' + maxHp;
    const mpRow = box.querySelector('.row-mp');
    mpRow.hidden = !maxMp;
    if (maxMp) {
      box.querySelector('.g-mp').style.setProperty('--v', (mp / maxMp).toFixed(3));
      box.querySelector('.num-mp').textContent = mp + '/' + maxMp;
    }
    box.querySelector('.g-xp').style.setProperty('--v', (xp / next).toFixed(3));
    box.setAttribute('aria-label', (view.coop ? (i + 1) + 'P ' : '') + WD.HEROES[hero].name + ' レベル' + lv + ' 体力' + hp + '/' + maxHp + (maxMp ? ' MP' + mp + '/' + maxMp : ''));
  });
  for (let i = parts.length; i < 2; i++) $('#hudP' + i).hidden = true;
  $('#hudHerb').textContent = view.inv.herb;
  $('#hudEther').textContent = view.inv.ether;
  $('#hudLit').textContent = litN + '/' + WD.LANTERN_ROOMS.length;
  $('#hudRoom').textContent = WD.ROOMS[view.room].name;
  const hint = $('#hint');
  if (view.msg) { hint.textContent = view.msg; hint.classList.add('show'); }
  else hint.classList.remove('show');
}

/* ---------- 重ねる画面 ---------- */

function showOverlay(id) {
  overlay = id;
  for (const el of document.querySelectorAll('.ov')) el.hidden = el.id !== id;
  const first = id && document.querySelector('#' + id + ' button:not([hidden])');
  if (first) first.focus({ preventScroll: true });
  else cv.focus({ preventScroll: true });
}

function refreshTitle() {
  const sv = store.game;
  const cont = $('#btnCont');
  cont.hidden = !sv;
  startConfirm = false;
  $('#btnNew').textContent = sv ? 'はじめから' : 'はじめる';
  if (sv) {
    const lv = Math.max(...WD.HERO_IDS.map((id) => sv.heroes[id].lv));
    const lit = WD.LANTERN_ROOMS.filter((id) => sv.lit[id]).length;
    $('#contLabel').textContent = WD.ROOMS[sv.checkpoint].name + '・Lv' + lv + '・灯籠 ' + lit + '/' + WD.LANTERN_ROOMS.length + (sv.beaten ? '・社を清めた' : '');
  }
}

function toTitle() {
  mode = 'title';
  S = null;
  view = null;
  ring.open = false;
  ring.a = 0;
  paused = false;
  AU.stopMusic();
  refreshTitle();
  showOverlay('title');
}

function openSelect() {
  mode = 'select';
  showOverlay('select');
}

function begin(save, hero) {
  AU.init();
  const sv = save ? Object.assign({}, save, { hero: hero || save.hero }) : null;
  S = SIM.newState({ save: sv, heroes: [hero || (sv && sv.hero) || 'ken'], seed: (Date.now() & 0x7fffffff) || 1 });
  lastFx = S.nextId;
  store.game = SIM.saveData(S);
  saveStore();
  mode = 'play';
  paused = false;
  ring.open = false;
  atkLock = true;
  showOverlay('');
  hudKey = '';
  // ?debug=部屋の名前 で開くと、灯籠をすべて灯し、レベル 6 でその部屋から始める（画面の確かめ用）
  const dbg = new URLSearchParams(location.search).get('debug');
  if (dbg && window.maDebug && WD.ROOMS[dbg]) { window.maDebug.lightAll(); window.maDebug.level(6); window.maDebug.warp(dbg); }
}

function openPause() {
  if (mode !== 'play' || overlay) return;
  paused = true;
  showOverlay('pause');
}

function resume() {
  paused = false;
  atkLock = true;
  showOverlay('');
}

function showOver() {
  showOverlay('over');
  $('#overRoom').textContent = WD.ROOMS[S.checkpoint].name;
}

function showClear() {
  AU.stopMusic();
  AU.sfx('clear');
  showOverlay('clear');
}

/* ---------- 全画面 ----------
   iPhone の Safari は要素の全画面（Fullscreen API）に対応しないので、そのときは枠を画面いっぱいに固定する（.is-full）。
   アドレスバーまでは消せないため、ホーム画面に追加して開いたとき（manifest.json）にブラウザの枠のない全画面になる */
function bindFull() {
  const stage = $('#stage');
  const full = $('#btnFull');
  const req = stage.requestFullscreen || stage.webkitRequestFullscreen;
  const nativeEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const sync = () => {
    const on = !!nativeEl() || stage.classList.contains('is-full');
    full.setAttribute('aria-label', on ? '全画面を終える' : '全画面で遊ぶ');
    full.querySelector('.t-label').textContent = on ? '戻す' : '全画面';
  };
  const setPseudo = (on) => {
    stage.classList.toggle('is-full', on);
    document.documentElement.classList.toggle('is-full', on);
    sync();
  };
  full.addEventListener('click', () => {
    if (stage.classList.contains('is-full')) { setPseudo(false); return; }
    if (nativeEl()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      const r = exit.call(document);
      if (r && r.catch) r.catch(() => {});
      return;
    }
    if (!req) { setPseudo(true); return; }
    let r;
    try { r = req.call(stage); } catch (err) { setPseudo(true); return; }
    Promise.resolve(r).then(() => {
      if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
    }).catch(() => setPseudo(true)); // 断られたら枠いっぱいの表示で代える
  });
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
}

function setMuteButton() {
  const b = $('#btnMute');
  b.setAttribute('aria-pressed', String(store.muted));
  b.setAttribute('aria-label', store.muted ? '音を出す' : '音を消す');
  b.querySelector('.t-label').textContent = store.muted ? '消音中' : '音あり';
}

function buildSelect() {
  const wrap = $('#heroCards');
  for (const id of WD.HERO_IDS) {
    const h = WD.HEROES[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hero';
    b.dataset.hero = id;
    const pic = document.createElement('canvas');
    pic.width = 48; pic.height = 48;
    pic.className = 'hero-pic';
    pic.setAttribute('aria-hidden', 'true');
    ART.portrait(pic, id);
    const name = document.createElement('b');
    name.textContent = h.name;
    const wp = document.createElement('small');
    wp.textContent = '武器：' + h.weapon;
    const tr = document.createElement('span');
    tr.textContent = h.trait;
    b.append(pic, name, wp, tr);
    b.addEventListener('click', () => {
      // 「はじめから」なので、前の記録は消して始める
      begin(null, id);
    });
    wrap.append(b);
  }
}

function init() {
  if (window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  AU.setMuted(store.muted);
  bindTouch();
  bindFull();
  buildSelect();
  $('#btnNew').addEventListener('click', () => {
    if (store.game && !startConfirm) {
      startConfirm = true;
      $('#btnNew').textContent = 'もう一度押すと記録を消して始めます';
      return;
    }
    openSelect();
  });
  $('#btnCont').addEventListener('click', () => begin(store.game));
  $('#btnSelectBack').addEventListener('click', toTitle);
  $('#btnResume').addEventListener('click', resume);
  $('#btnQuit').addEventListener('click', toTitle);
  $('#btnRetry').addEventListener('click', () => {
    SIM.retry(S);
    lastFx = S.nextId;
    atkLock = true;
    showOverlay('');
  });
  $('#btnOverTitle').addEventListener('click', toTitle);
  $('#btnKeep').addEventListener('click', () => {
    // 社を清めた後も森を歩けるようにする（ボスはもう出ない）
    S.mode = 'play';
    S.endT = 0;
    showOverlay('');
  });
  $('#btnClearTitle').addEventListener('click', toTitle);
  $('#btnPause').addEventListener('click', () => {
    if (overlay === 'pause') resume();
    else openPause();
  });
  $('#btnMute').addEventListener('click', () => {
    store.muted = !store.muted;
    AU.init();
    AU.setMuted(store.muted);
    setMuteButton();
    saveStore();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (mode === 'play' && !overlay) openPause();
      AU.suspend();
    } else {
      AU.resume();
    }
  });
  setMuteButton();
  refreshTitle();
  showOverlay('title');
  requestAnimationFrame(frame);
}

// 動作確認用（?debug を付けたときだけ、部屋を移ったり灯籠を灯したりできる）
if (new URLSearchParams(location.search).has('debug')) {
  window.maDebug = {
    get S() { return S; },
    warp(room) { if (S && WD.ROOMS[room]) SIM.enterRoom(S, room, null); },
    lightAll() { if (S) for (const id of WD.LANTERN_ROOMS) S.lit[id] = true; },
    level(lv) { if (S) for (const id of WD.HERO_IDS) S.heroes[id].lv = Math.max(1, Math.min(WD.MAX_LV, lv | 0)); },
  };
}

init();
})();
