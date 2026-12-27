/* ミツトモシ：画面と入力（キーボード・ゲームパッド・タッチ）、1 秒 60 刻みの進行、描画、重ねる画面、端末への保存、
   2 人で遊ぶときの接続（RTCPeerConnection と DataChannel）。
   ゲームの進みは sim.js、絵は art.js、音は audio.js、招待リンクと送り合うメッセージの形は net.js */
(function () {
'use strict';
const WD = window.MAWorld;
const SIM = window.MASim;
const ART = window.MAArt;
const AU = window.MAAudio;
const NL = window.MANet;
const $ = (s) => document.querySelector(s);
const STEP_MS = 1000 / 60;

/* ---------- 端末への保存 ---------- */

const STORE_KEY = 'mitsu-tomoshi-v1';

function loadStore() {
  // helper は 1 人のときに連れて行く仲間（'' は連れて行かない）
  const base = { game: null, muted: false, helper: '' };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      base.game = SIM.loadSave(raw.game);
      base.muted = raw.muted === true;
      const helper = WD.HERO_IDS.includes(raw.helper) ? raw.helper : WD.LEGACY_HEROES[raw.helper];
      if (WD.HERO_IDS.includes(helper)) base.helper = helper;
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
// 絵を細かく見せるため、Canvas はゲームの座標の SC 倍の大きさにして、描くときに拡大をかける
cv.width = WD.W * ART.SC;
cv.height = WD.H * ART.SC;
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
// 地図の升ごとの絵（マスの絵を並べて作る）。1 枚が 1280×704 で記憶を食うので、映る 4 枚と先の 2 枚だけ残し、古い物から捨てる
const cells = new Map();
const CELL_KEEP = 6;
let startConfirm = false;

const ring = { open: false, sel: 0, a: 0, entries: [] };

// 2 人で遊ぶときの状態。role は 'host'（招待した・進みを持つ）| 'guest'（招待された・様子を描く）| null（1 人）
const NET = {
  role: null, pc: null, dc: null, fast: null, id: '', inviteSdp: '', live: false,
  lobby: { host: '', guest: '' },
  guestIn: { mx: 0, my: 0, atk: false, dash: false, menu: false }, guestInAt: 0, acts: [], dashHold: 0,
  snapAt: 0, prevPos: null, sent: '', sendT: 0,
};
const SNAP_EVERY = 3;   // ホストは 3 刻み（1 秒 20 回）ごとに様子を送る
const SNAP_MS = SNAP_EVERY * STEP_MS;
const me = () => (NET.role === 'guest' ? 1 : 0);

/* ---------- 入力 ---------- */

const KEYS = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  KeyA: 'left', KeyD: 'right', KeyW: 'up', KeyS: 'down',
  KeyZ: 'attack', KeyJ: 'attack', Space: 'attack',
  KeyX: 'menu', KeyK: 'menu',
  ShiftLeft: 'dash', ShiftRight: 'dash', KeyC: 'dash', KeyL: 'dash',
  Escape: 'pause', KeyP: 'pause',
};
const held = new Set();
const tapped = new Set();       // 1 刻みより短い押下も取りこぼさない
const touchBtn = new Map();     // pointerId → 'attack' | 'dash' | 'menu'
const stick = { id: null, x0: 0, y0: 0, mx: 0, my: 0 };
let prev = {};
let cursorDir = 0, cursorHold = 0;
const CURSOR_DELAY = 18;  // 押したままのとき、続けて動き始めるまでの刻み
const CURSOR_REPEAT = 6;  // 続けて動くときの間の刻み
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

// iPhone の Safari は、touch-action: none を付けていても、操作盤やゲーム画面を素早く続けて叩くと画面を拡大することがある
// （2026-12-27 本人の報告。カガリタビ #162 と同じ対策）。拡大されると touch-action: none の上では 2 本指でも戻せないので、
// 操作する場所（areas）ではタッチそのものの既定の動き（拡大・スクロール・クリックへの読み替え）を止める。押した判定は pointer のほうで取っている。
// 遊んでいる間は、ゲームの枠（zone）の中で 2 本指の拡大と、ボタン以外を続けて叩いたときのダブルタップも止める。
// それでも拡大されたら、操作する場所に触れたとき（keepScale なら遊んでいる間に倍率が変わったときにも）、
// viewport の指定を一度だけ書き換える。書き換えると Safari は倍率を 1 に戻す。
// Why not viewport の user-scalable=no だけ: iPhone の Safari は無視する。
// Why not ページ全体で止める: ゲームの外（遊び方の文章など）は、2 本指で拡大して読めるようにしておく。
function guardZoom(areas, zone, isPlaying, keepScale) {
  const TAPPABLE = 'button, a, input, label, select, textarea';
  const viewport = document.querySelector('meta[name="viewport"]');
  const viewportBase = viewport ? viewport.content : '';
  let fixing = 0;
  function resetZoom() {
    const vv = window.visualViewport;
    if (!viewport || !vv || vv.scale <= 1.01 || fixing) return;
    viewport.content = viewportBase + ',maximum-scale=1';
    fixing = setTimeout(function () {
      viewport.content = viewportBase;
      fixing = 0;
    }, 300);
    if (keepScale) window.scrollTo(0, 0);
    else zone.scrollIntoView({ block: 'nearest' });
  }
  function stopTouch(e) {
    if (!e.cancelable) return;
    // 操作盤のボタン（data-act）でないボタンやリンクは、クリックを受けられるように既定の動きを残す
    const t = e.target instanceof Element ? e.target : null;
    if (t && t.closest(TAPPABLE) && !t.closest('[data-act]')) return;
    e.preventDefault();
  }
  for (const el of areas) {
    for (const type of ['touchstart', 'touchmove', 'touchend']) el.addEventListener(type, stopTouch, { passive: false });
    el.addEventListener('pointerdown', resetZoom);
  }
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    zone.addEventListener(type, function (e) { if (isPlaying()) e.preventDefault(); }, { passive: false });
  }
  let lastTouchEnd = 0;
  zone.addEventListener('touchend', function (e) {
    const now = performance.now();
    const quick = now - lastTouchEnd < 350;
    lastTouchEnd = now;
    if (!quick || !e.cancelable || !isPlaying()) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t && t.closest(TAPPABLE)) return;
    e.preventDefault();
  }, { passive: false });
  if (keepScale && window.visualViewport) {
    window.visualViewport.addEventListener('resize', function () { if (isPlaying()) resetZoom(); });
  }
}

function bindTouch() {
  const pad = $('.pad');
  // 連打で文字の選択や拡大が始まらないように（iPhone の Safari）。pointer イベントはそのまま届く
  pad.addEventListener('touchstart', (e) => { e.preventDefault(); }, { passive: false });
  $('#stage').addEventListener('selectstart', (e) => e.preventDefault());
  $('#stage').addEventListener('dblclick', (e) => e.preventDefault());
  guardZoom([pad, $('#screen')], $('#stage'), () => mode === 'play', false);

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
  const now = { mx: 0, my: 0, attack: false, dash: false, menu: false, pause: false };
  if (held.has('left')) now.mx -= 1;
  if (held.has('right')) now.mx += 1;
  if (held.has('up')) now.my -= 1;
  if (held.has('down')) now.my += 1;
  for (const a of ['attack', 'dash', 'menu', 'pause']) if (held.has(a)) now[a] = true;
  for (const a of touchBtn.values()) now[a] = true;
  if (stick.id !== null) { now.mx = stick.mx; now.my = stick.my; }
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  // 合言葉の入力画面（gate.js）が出ている間は、ゲームパッドで後ろのゲームを動かさない
  const gp = !document.getElementById('gate') && pads && Array.from(pads).find((p) => p && p.connected);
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
    if (b(4) || b(5) || b(6) || b(7)) now.dash = true;
    if (b(9)) now.pause = true;
  }
  const pressed = {};
  for (const a of ['attack', 'dash', 'menu', 'pause']) pressed[a] = (now[a] && !prev[a]) || tapped.has(a);
  // メニューの選ぶ所を動かす向き。左か上で前へ、右か下で次へ。押したままだと、少し待ってから続けて動く
  const back = now.mx < -0.5 || now.my < -0.5, fwd = now.mx > 0.5 || now.my > 0.5;
  const dirNow = back && !fwd ? -1 : fwd && !back ? 1 : 0;
  cursorHold = dirNow && dirNow === cursorDir ? cursorHold + 1 : 0;
  pressed.step = (dirNow && dirNow !== cursorDir) || tapped.has('left') || tapped.has('up') ? dirNow || -1 : 0;
  if (!pressed.step && (tapped.has('right') || tapped.has('down'))) pressed.step = 1;
  if (cursorHold >= CURSOR_DELAY && (cursorHold - CURSOR_DELAY) % CURSOR_REPEAT === 0) pressed.step = dirNow;
  cursorDir = dirNow;
  tapped.clear();
  prev = now;
  return { now, pressed };
}

/* ---------- メニュー（主人公のまわりに輪の形で並べる） ---------- */

// メニューの中身は、ホストと 1 人のときは自分の進みから、ゲストは届いた様子から作る（どちらも同じ形）
const ringSource = () => (NET.role === 'guest' ? view : S);

function openRing() {
  if (!ringSource()) return;
  ring.entries = SIM.menuEntries(ringSource(), me());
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
  ring.entries = SIM.menuEntries(ringSource(), me());
  const n = ring.entries.length;
  if (inp.pressed.step) { ring.sel = (ring.sel + n + inp.pressed.step) % n; AU.sfx('move'); }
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

// 自分の入力を、進みに渡す形にする。重ねる画面が出ている間は歩かず、2 人のときはメニューを開いている扱いにする（進みが止まる）
function localInput() {
  const inp = readInput();
  if (overlay) return { mx: 0, my: 0, atk: false, dash: false, menu: overlay === 'pause', act: null };
  if (inp.pressed.pause && !ring.open) { openPause(); return { mx: 0, my: 0, atk: false, dash: false, menu: true, act: null }; }
  let act = null;
  const state = ringSource();
  if (ring.open) act = ringInput(inp);
  else if (inp.pressed.menu && state && state.mode === 'play') openRing();
  if (atkLock && !inp.now.attack) atkLock = false;
  const atk = inp.now.attack && !ring.open && !atkLock;
  // ダッシュは短く押しただけでも 1 刻みは押した扱いにする（刻みの間に離しても取りこぼさない）
  const dash = (inp.now.dash || inp.pressed.dash) && !ring.open;
  return { mx: ring.open ? 0 : inp.now.mx, my: ring.open ? 0 : inp.now.my, atk, dash, menu: ring.open, act };
}

function tick() {
  if (NET.role === 'guest') return tickGuest();
  const mine = localInput();
  const inputs = [mine];
  if (NET.role === 'host') {
    // ゲストの入力が 0.5 秒届かなければ、手を離したとみなす（押しっぱなしで歩き続けないように）
    const fresh = performance.now() - NET.guestInAt < 500;
    const gi = fresh ? NET.guestIn : { mx: 0, my: 0, atk: false, dash: false, menu: false };
    inputs.push({ mx: gi.mx, my: gi.my, atk: gi.atk, dash: gi.dash, menu: gi.menu, act: NET.acts.shift() || null });
  }
  SIM.step(S, inputs);
  if (NET.role === 'host' && S.tick % SNAP_EVERY === 0) sendSnapshot();
  if (S.saveNow) {
    S.saveNow = false;
    store.game = SIM.saveData(S);
    saveStore();
  }
  if (S.mode === 'over' && overlay !== 'over') showOver();
  if (S.mode === 'clear' && overlay !== 'clear') showClear();
  if (S.mode === 'play' && (overlay === 'over' || overlay === 'clear') && NET.role) showOverlay('');
}

// ゲスト：入力を送り、届いた様子に合わせて重ねる画面を出し入れする
function tickGuest() {
  const mine = localInput();
  if (mine.act) sendMain({ t: 'act', k: mine.act.k, item: mine.act.item });
  NET.sendT++;
  // ダッシュの押下は、届かなかった分を送り直さない通り道でも落ちないように、3 刻みは押したままとして送る
  // （ホスト側は押し始めだけを見るので、長く送っても 1 回しか出ない）
  NET.dashHold = mine.dash ? 3 : Math.max(0, NET.dashHold - 1);
  const msg = { t: 'in', mx: Math.round(mine.mx * 100) / 100, my: Math.round(mine.my * 100) / 100, atk: mine.atk, dash: NET.dashHold > 0, menu: mine.menu };
  const text = JSON.stringify(msg);
  // 変わったときと、2 刻みごとに送る（届かなかった分は次で埋まる通り道を使うので、送り続ける）
  if (text !== NET.sent || NET.sendT % 2 === 0) { sendFast(text); NET.sent = text; }
  if (!view) return;
  if (view.mode === 'over' && overlay !== 'over') showOver();
  if (view.mode === 'clear' && overlay !== 'clear') showClear();
  if (view.mode === 'play' && (overlay === 'over' || overlay === 'clear')) showOverlay('');
}

// 進みを動かすか。1 人のときは重ねる画面が出ている間は止める。ホストは相手に様子を送り続けるため、遊んでいる間はずっと動かす
function running() {
  if (mode !== 'play') return false;
  if (NET.role) return overlay !== 'drop';
  return !paused && !overlay;
}

function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(100, ts - (last || ts));
  last = ts;
  if (running()) {
    acc += dt;
    let n = 0;
    while (acc >= STEP_MS && n < 5) { tick(); acc -= STEP_MS; n++; }
    if (n >= 5) acc = 0;
  } else {
    acc = 0;
  }
  if (S) view = SIM.snapshot(S);
  else if (NET.role === 'guest' && NET.latest) view = guestView();
  if (NET.role && mode === 'play') showWaitNote();
  render();
}

/* ---------- 描画 ---------- */

/* 画面に映す所（地図の画素で、画面の左上）。1 人のときは自分を、2 人のときは 2 人の真ん中を追う。地図の端より外は映さない。
   2 人とも同じ式で決めるので、ゲストの端末でも同じ所が映る */
function camera(v) {
  const ps = v.players;
  let x, y;
  if (v.coop && ps.length > 1) { x = (ps[0].x + ps[1].x) / 2; y = (ps[0].y + ps[1].y) / 2; }
  else { const p = ps[me()] || ps[0]; x = p.x; y = p.y; }
  // 主人公の絵は足もとより上に伸びるので、少し上を真ん中にする
  const cx = Math.max(0, Math.min(WD.MAP_W - WD.W, x - WD.W / 2));
  const cy = Math.max(0, Math.min(WD.MAP_H - WD.H, y - 6 - WD.H / 2));
  return { x: Math.round(cx * ART.SC) / ART.SC, y: Math.round(cy * ART.SC) / ART.SC };
}

function cellCanvas(cx, cy) {
  const key = ART.cellKey(cx, cy, view);
  let cv2 = cells.get(key);
  if (cv2) { cells.delete(key); cells.set(key, cv2); return cv2; }
  cv2 = ART.renderCell(cx, cy, view);
  cells.set(key, cv2);
  while (cells.size > CELL_KEEP) cells.delete(cells.keys().next().value);
  return cv2;
}

// 画面の少し先の升の絵を、1 刻みに 1 枚だけ前もって作る（升をまたいだ瞬間に止まって見えないように）
function warmCells(cam) {
  for (const [dx, dy] of [[W2, 0], [-W2, 0], [0, H2], [0, -H2]]) {
    for (const [cx, cy] of ART.visibleCells({ x: cam.x + dx, y: cam.y + dy })) {
      if (!cells.has(ART.cellKey(cx, cy, view))) { cellCanvas(cx, cy); return; }
    }
  }
}
const W2 = WD.W / 2, H2 = WD.H / 2;

function render() {
  t++;
  g.setTransform(ART.SC, 0, 0, ART.SC, 0, 0);
  g.imageSmoothingEnabled = false;
  if (!view) {
    g.fillStyle = '#0c1612';
    g.fillRect(0, 0, WD.W, WD.H);
    return;
  }
  const cam = camera(view);
  g.setTransform(ART.SC, 0, 0, ART.SC, -cam.x * ART.SC, -cam.y * ART.SC);
  for (const [cx, cy] of ART.visibleCells(cam)) g.drawImage(cellCanvas(cx, cy), cx * WD.W, cy * WD.H, WD.W, WD.H);
  ART.animTiles(g, cam, t);
  // 画面の外の物は描かない
  const seen = (x, y, m) => x > cam.x - m && x < cam.x + WD.W + m && y > cam.y - m && y < cam.y + WD.H + m;
  for (const it of view.pickups) if (seen(it.x, it.y, 16)) ART.drawPickup(g, it, t);
  // 足もと順（奥から手前）に描く
  const list = [];
  view.players.forEach((p, i) => list.push({ y: p.y, k: 'p', o: p, i }));
  for (const e of view.enemies) {
    const boss = WD.ENEMIES[e.type].ai === 'boss';
    if (seen(e.x, e.y, boss ? 60 : 24)) list.push({ y: boss ? e.y + 12 : e.y, k: 'e', o: e });
  }
  list.sort((a, b) => a.y - b.y);
  for (const it of list) {
    if (it.k === 'p') ART.drawHero(g, it.o, t, view.coop || view.helper ? it.i : undefined);
    else ART.drawEnemy(g, it.o, t);
  }
  for (const sh of view.shots) if (seen(sh.x, sh.y, 16)) ART.drawShot(g, sh, t, view.players);
  for (const f of view.fx) if (f.k === 'snd' || seen(f.x, f.y, 40)) ART.drawFx(g, f);
  // ここからは画面の座標で描く
  g.setTransform(ART.SC, 0, 0, ART.SC, 0, 0);
  ART.lights(g, view, t, cam);
  if (ring.open || ring.a > 0) {
    ring.a = ring.open ? Math.min(1, ring.a + 0.2) : Math.max(0, ring.a - 0.25);
    const p = view.players[me()];
    if (ring.a > 0 && p) ART.drawRing(g, Math.round(p.x - cam.x), Math.round(p.y - 2 - cam.y), ring.entries, ring.sel, ring.a, t);
  }
  warmCells(cam);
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
  const bossAlive = view.enemies.some((e) => WD.ENEMIES[e.type].ai === 'boss');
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
    // ダッシュの溜まり具合は 10 刻みごとに更新する（毎刻み書き換えないように）
    return [p.hero, h.lv, h.hp, st.maxHp, h.mp, st.maxMp, h.xp, WD.xpToNext(h.lv), p.down, p.dleft || 0, Math.ceil((p.dcd || 0) / 10), st.dashes];
  });
  // 灯籠の数は、今いるエリアの分を出す
  const areaL = WD.AREA_LANTERNS[WD.ROOMS[view.room].area];
  const litN = areaL.filter((id) => view.lit.includes(id)).length;
  const key = JSON.stringify([parts, view.inv, litN, view.msg, view.room]);
  if (key === hudKey) return;
  hudKey = key;
  parts.forEach((pt, i) => {
    const box = $('#hudP' + i);
    box.hidden = false;
    const [hero, lv, hp, maxHp, mp, maxMp, xp, next, down, dleft, dcd10, dashes] = pt;
    const tag = view.coop ? (i + 1) + 'P ' : view.helper && i === 1 ? '仲間 ' : '';
    box.querySelector('.hp-name').textContent = tag + WD.HEROES[hero].name;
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
    const fill = dleft >= dashes ? 1 : (dleft + Math.max(0, 1 - (dcd10 * 10) / SIM.DASH_CD)) / dashes;
    box.querySelector('.g-dash').style.setProperty('--v', fill.toFixed(3));
    box.querySelector('.num-dash').textContent = '●'.repeat(dleft) + '○'.repeat(Math.max(0, dashes - dleft));
    box.setAttribute('aria-label', tag + WD.HEROES[hero].name + ' レベル' + lv + ' 体力' + hp + '/' + maxHp + (maxMp ? ' MP' + mp + '/' + maxMp : ''));
  });
  for (let i = parts.length; i < 2; i++) $('#hudP' + i).hidden = true;
  $('#hudHerb').textContent = view.inv.herb;
  $('#hudEther').textContent = view.inv.ether;
  $('#hudLit').textContent = litN + '/' + areaL.length;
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
    const bosses = WD.AREA_IDS.filter((a) => sv.beaten[a]).length;
    $('#contLabel').textContent = WD.ROOMS[sv.checkpoint].name + '・Lv' + lv + '・灯籠 ' + lit + '/' + WD.LANTERN_ROOMS.length + (bosses ? '・主を ' + bosses + ' 体鎮めた' : '');
  }
}

function toTitle() {
  // ホストがタイトルへ戻るときは、相手を主人公選びに戻す（つながりはそのまま）
  if (NET.role === 'host' && NET.live && mode === 'play') {
    sendMain({ t: 'title' });
    S = null;
    view = null;
    mode = 'lobby';
    AU.stopMusic();
    showLobby();
    return;
  }
  leaveNet();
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

// 仲間（ヘルプ）を選ぶ画面。'start' は主人公を選んだ続き、'settings' はタイトルの「仲間の設定」から
let helperMode = 'start';
let chosenHero = WD.HERO_IDS[0];
function openHelper(kind) {
  helperMode = kind;
  const self = kind === 'start' ? chosenHero : (store.game && store.game.hero) || '';
  for (const b of document.querySelectorAll('#helperCards .hero')) {
    const id = b.dataset.hero;
    b.disabled = id === self;
    b.classList.toggle('is-mine', id === store.helper && id !== self);
    b.setAttribute('aria-pressed', String(id === store.helper && id !== self));
    b.querySelector('.hero-tag').textContent = id === self ? 'あなた' : id === store.helper ? '仲間' : '';
  }
  $('#btnHelperBack').textContent = kind === 'start' ? 'もどる' : 'タイトルへ';
  showOverlay('helper');
}

function pickHelper(id) {
  store.helper = id;
  saveStore();
  if (helperMode === 'start') begin(null, chosenHero);
  else toTitle();
}

function begin(save, hero) {
  AU.init();
  const sv = save ? Object.assign({}, save, { hero: hero || save.hero }) : null;
  const me1 = hero || (sv && sv.hero) || WD.HERO_IDS[0];
  // 仲間が自分と同じ主人公なら連れて行かない（同じ人が 2 人にならないように）
  const helper = store.helper && store.helper !== me1 ? store.helper : '';
  S = SIM.newState({ save: sv, heroes: [me1], helper, seed: (Date.now() & 0x7fffffff) || 1 });
  lastFx = S.nextId;
  store.game = SIM.saveData(S);
  saveStore();
  mode = 'play';
  paused = false;
  ring.open = false;
  atkLock = true;
  showOverlay('');
  hudKey = '';
  // ?debug=区画の名前 で開くと、灯籠をすべて灯し、レベル 6 でその区画から始める（画面の確かめ用）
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
  const src = S || view;
  // やり直しはホストが決める（進みを持つのはホストだけなので）
  $('#btnRetry').hidden = NET.role === 'guest';
  $('#overWait').hidden = NET.role !== 'guest';
  showOverlay('over');
  $('#overRoom').textContent = WD.ROOMS[src.checkpoint].name;
}

function showClear() {
  AU.stopMusic();
  AU.sfx('clear');
  $('#btnKeep').hidden = NET.role === 'guest';
  showOverlay('clear');
}

// 2 人のとき、相手の都合で止まっていることを知らせる（自分が止めているときは出さない）
let waitText = '';
function showWaitNote() {
  let text = '';
  if (NET.role === 'guest' && performance.now() - NET.snapAt > 1500) {
    // ホストの画面が止まると様子が届かなくなる（裏に回した・閉じた など）
    text = '相手の画面が止まっています（裏に回したか、つながりが弱いようです）';
  } else if (view && view.paused && !ring.open && !overlay) {
    text = '相手がメニューを開いています（時間が止まっています）';
  }
  if (text === waitText) return;
  waitText = text;
  $('#stale').textContent = text;
  $('#stale').hidden = !text;
}

/* ---------- 2 人で遊ぶ：送る・受ける ---------- */

function sendMain(msg) {
  if (!NET.dc || NET.dc.readyState !== 'open') return false;
  try { NET.dc.send(JSON.stringify(msg)); return true; } catch (e) { return false; }
}

// 入力と様子は、届かなかった物を送り直さない通り道で送る（古い様子を待って止まらないように）。開いていなければふつうの通り道で送る
function sendFast(text) {
  const ch = NET.fast && NET.fast.readyState === 'open' ? NET.fast : NET.dc;
  if (!ch || ch.readyState !== 'open') return;
  try { ch.send(text); } catch (e) {}
}

function sendSnapshot() {
  sendFast(JSON.stringify({ t: 'st', s: SIM.snapshot(S) }));
}

function onNetMessage(raw) {
  const m = NL.cleanMessage(raw);
  if (!m) return;
  if (NET.role === 'host') {
    if (m.t === 'in') { NET.guestIn = m; NET.guestInAt = performance.now(); }
    else if (m.t === 'act') { if (NET.acts.length < 4) NET.acts.push({ k: m.k, item: m.item }); }
    else if (m.t === 'pick') {
      NET.lobby.guest = m.hero === NET.lobby.host ? '' : m.hero;
      sendLobby();
      drawLobby();
    } else if (m.t === 'bye') onDrop(true);
    return;
  }
  // ゲスト
  if (m.t === 'st') onSnapshot(m.s);
  else if (m.t === 'lobby') { NET.lobby = { host: m.host, guest: m.guest }; drawLobby(); }
  else if (m.t === 'start') startGuestPlay();
  else if (m.t === 'title') { mode = 'lobby'; NET.latest = null; view = null; AU.stopMusic(); showLobby(); }
  else if (m.t === 'bye') onDrop(true);
}

/* ---------- ゲスト：届いた様子を描く ----------
   様子は 1 秒 20 回しか届かないので、前の位置から新しい位置へ、次が届くまでの間になめらかに動かす */
function onSnapshot(snap) {
  // 主人公選びに戻った後に、順番を守らない通り道で遅れて届いた様子が来ても、遊ぶ画面へ戻らない（始まりは 'start' で知る）
  if (mode === 'lobby') return;
  if (NET.latest) NET.prevPos = positionsOf(guestView());
  NET.latest = snap;
  NET.snapAt = performance.now();
  if (mode !== 'play') startGuestPlay();
}

function positionsOf(v) {
  const pos = new Map();
  v.players.forEach((p, i) => pos.set('p' + i, [p.x, p.y]));
  for (const e of v.enemies) pos.set('e' + e.id, [e.x, e.y]);
  return { room: v.room, pos };
}

function guestView() {
  const v = NET.latest;
  const prev = NET.prevPos;
  // 地図はつながっているので、区画が変わってもなめらかにつなぐ（大きく飛んだ物だけはそのまま置く）
  if (!prev) return v;
  const a = Math.min(1, (performance.now() - NET.snapAt) / SNAP_MS);
  const lerp = (key, o) => {
    const old = prev.pos.get(key);
    if (!old || Math.abs(old[0] - o.x) > 40 || Math.abs(old[1] - o.y) > 40) return o;
    return Object.assign({}, o, { x: old[0] + (o.x - old[0]) * a, y: old[1] + (o.y - old[1]) * a });
  };
  return Object.assign({}, v, {
    players: v.players.map((p, i) => lerp('p' + i, p)),
    enemies: v.enemies.map((e) => lerp('e' + e.id, e)),
  });
}

function startGuestPlay() {
  mode = 'play';
  S = null;
  ring.open = false;
  atkLock = true;
  if (NET.latest) lastFx = Math.max(0, ...NET.latest.fx.map((f) => f.id));
  NET.snapAt = performance.now();
  showOverlay('');
  hudKey = '';
}

/* ---------- 2 人で遊ぶ：つなぐ ---------- */

function newPc() {
  const pc = new RTCPeerConnection({ iceServers: NL.ICE_SERVERS });
  // 両者で同じ番号の通り道を決め打ちにする（negotiated）。0 は順番どおり確実に届ける通り道（主人公選び・アイテム）、
  // 1 は届かなかった物を送り直さない通り道（入力と様子。古い物を待たない）
  const dc = pc.createDataChannel('main', { negotiated: true, id: 0, ordered: true });
  const fast = pc.createDataChannel('fast', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
  dc.addEventListener('open', onOpen);
  dc.addEventListener('message', (e) => onNetMessage(e.data));
  dc.addEventListener('close', () => onDrop(false));
  fast.addEventListener('message', (e) => onNetMessage(e.data));
  pc.addEventListener('connectionstatechange', () => {
    if (pc !== NET.pc) return;
    const st = pc.connectionState;
    if (st === 'failed' || st === 'closed') {
      if (NET.live) onDrop(false);
      else if (NET.role === 'host') netError('#inviteErr', 'つながりませんでした。時間が空いたか、ネットワークが直接の接続を通さないようです。招待リンクを作り直すか、別のネットワーク（スマートフォンのモバイル回線など）で試してください。');
      else netError('#replyState', 'つながりませんでした。返事コードを作り直して送り直すか、別のネットワーク（スマートフォンのモバイル回線など）で試してください。');
    }
  });
  NET.pc = pc;
  NET.dc = dc;
  NET.fast = fast;
  return pc;
}

function netError(sel, text) {
  $(sel).textContent = text;
  if (sel === '#replyState') $('#btnRemake').hidden = false;
  if (sel === '#inviteErr') { $('#btnLink').disabled = false; $('#connecting').hidden = true; }
}

function waitGathering(pc) {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const timer = setTimeout(done, NL.GATHER_TIMEOUT_MS);
    function done() {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    }
    function check() { if (pc.iceGatheringState === 'complete') done(); }
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function closePeer() {
  NET.live = false;
  for (const ch of [NET.fast, NET.dc]) { if (ch) { try { ch.close(); } catch (e) {} } }
  if (NET.pc) { try { NET.pc.close(); } catch (e) {} }
  NET.pc = NET.dc = NET.fast = null;
}

function leaveNet() {
  if (NET.live) sendMain({ t: 'bye' });
  closePeer();
  NET.role = null;
  NET.latest = null;
  NET.prevPos = null;
  NET.lobby = { host: '', guest: '' };
  $('#stale').hidden = true;
  waitText = '';
}

// 招待する側：招待リンクを作り、返事コードを待つ
async function startHost() {
  leaveNet();
  NET.role = 'host';
  NET.id = NL.makeId();
  $('#inviteGather').hidden = false;
  $('#inviteBox').hidden = true;
  $('#replyIn').value = '';
  $('#inviteErr').textContent = '';
  $('#btnLink').disabled = false;
  $('#connecting').hidden = true;
  showOverlay('invite');
  try {
    const pc = newPc();
    await pc.setLocalDescription(await pc.createOffer());
    await waitGathering(pc);
    const sdp = pc.localDescription.sdp;
    const code = await NL.encodeCode('invite', NET.id, sdp);
    $('#inviteOut').value = NL.inviteUrl(location.href, code);
    showReach('#inviteLocal', sdp);
    $('#btnShareInvite').hidden = !navigator.share;
    $('#inviteGather').hidden = true;
    $('#inviteBox').hidden = false;
  } catch (e) {
    $('#inviteGather').hidden = true;
    $('#inviteErr').textContent = '招待リンクを作れませんでした。ページを開き直してやり直してください（' + (e && e.name || 'エラー') + '）。';
  }
}

async function connectHost() {
  const err = $('#inviteErr');
  err.textContent = '';
  const btn = $('#btnLink');
  btn.disabled = true;
  try {
    const r = await NL.decodeCode($('#replyIn').value, 'reply');
    if (r.id !== NET.id) throw new NL.CodeError('id-mismatch');
    await NET.pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
  } catch (e) {
    btn.disabled = false;
    if (e instanceof NL.CodeError) err.textContent = NL.codeMessage(e);
    else if (NET.pc && NET.pc.signalingState === 'stable') err.textContent = 'この招待リンクには、もう返事コードを貼りました。もう一度つなぐときは、招待リンクを作り直してください。';
    else err.textContent = '返事コードを読み込めませんでした。相手に返事コードを作り直してもらってください（' + (e && e.name || 'エラー') + '）。';
    return;
  }
  $('#connecting').hidden = false;
}

// 招待された側：招待リンクを開いたとき
async function readInviteFromHash() {
  const hash = location.hash.slice(1);
  if (!hash) return false;
  try {
    const r = await NL.decodeCode(decodeURIComponent(hash), 'invite');
    NET.id = r.id;
    NET.inviteSdp = r.sdp;
    showOverlay('guest');
    return true;
  } catch (e) {
    $('#titleErr').textContent = e instanceof NL.CodeError && e.reason === 'other-app'
      ? 'このリンクはミツトモシの招待リンクではないようです。'
      : '招待リンクが途中で切れているか、壊れているようです。相手に送り直してもらってください。';
    $('#titleErr').hidden = false;
    return false;
  }
}

async function startGuest() {
  const keepId = NET.id, keepSdp = NET.inviteSdp;
  leaveNet();
  NET.role = 'guest';
  NET.id = keepId;
  NET.inviteSdp = keepSdp;
  $('#replyGather').hidden = false;
  $('#replyBox').hidden = true;
  $('#replyState').textContent = '';
  $('#btnRemake').hidden = true;
  showOverlay('reply');
  try {
    const pc = newPc();
    await pc.setRemoteDescription({ type: 'offer', sdp: NET.inviteSdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await waitGathering(pc);
    const sdp = pc.localDescription.sdp;
    $('#replyOut').value = await NL.encodeCode('reply', NET.id, sdp);
    showReach('#replyLocal', sdp);
    $('#btnShareReply').hidden = !navigator.share;
    $('#replyGather').hidden = true;
    $('#replyBox').hidden = false;
    $('#replyState').textContent = '相手が返事コードを貼るのを待っています…';
  } catch (e) {
    $('#replyGather').hidden = true;
    $('#replyState').textContent = '返事コードを作れませんでした。招待リンクが古いか、このブラウザでは読めないようです（' + (e && e.name || 'エラー') + '）。';
  }
}

// 経路の候補の見つかり方を知らせる（外からの住所がなければ同じ Wi-Fi の中だけ、何もなければつながらない見込み）
function showReach(sel, sdp) {
  const r = NL.reachability(sdp);
  const el = $(sel);
  el.hidden = r === 'internet';
  el.textContent = r === 'none'
    ? 'つながる経路が見つかりませんでした。このブラウザやネットワークでは、直接つなぐことができないかもしれません。'
    : '外から見た住所が見つかりませんでした。同じ Wi-Fi の中でしかつながらないかもしれません。';
}

async function copyText(sel, btn) {
  const text = $(sel).value;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = 'コピーしました';
  } catch (e) {
    // クリップボードが使えないブラウザでは、選んだ状態にして手でコピーしてもらう
    $(sel).select();
    btn.textContent = '選んだ所をコピーしてください';
  }
  setTimeout(() => { btn.textContent = btn.dataset.label; }, 2000);
}

async function shareText(sel) {
  try { await navigator.share({ text: $(sel).value }); } catch (e) {}
}

/* ---------- 2 人で遊ぶ：主人公選び ---------- */

function onOpen() {
  NET.live = true;
  // 招待リンクを開き直したときに、同じ招待にまた返事しようとしないように
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  mode = 'lobby';
  showLobby();
  if (NET.role === 'host') {
    NET.lobby = { host: (store.game && store.game.hero) || WD.HERO_IDS[0], guest: '' };
    sendLobby();
    drawLobby();
  }
}

function sendLobby() {
  sendMain({ t: 'lobby', host: NET.lobby.host, guest: NET.lobby.guest });
}

function showLobby() {
  ring.open = false;
  showOverlay('lobby');
  drawLobby();
}

function drawLobby() {
  const mine = NET.role === 'host' ? NET.lobby.host : NET.lobby.guest;
  const theirs = NET.role === 'host' ? NET.lobby.guest : NET.lobby.host;
  for (const b of document.querySelectorAll('#lobbyCards .hero')) {
    const id = b.dataset.hero;
    b.classList.toggle('is-mine', id === mine);
    b.classList.toggle('is-theirs', id === theirs);
    b.disabled = id === theirs;
    b.setAttribute('aria-pressed', String(id === mine));
    b.querySelector('.hero-tag').textContent = id === mine ? 'あなた' : id === theirs ? '相手' : '';
  }
  const ready = NET.lobby.host && NET.lobby.guest && NET.lobby.host !== NET.lobby.guest;
  $('#btnDuoStart').hidden = NET.role !== 'host';
  $('#btnDuoStart').disabled = !ready;
  $('#lobbyNote').textContent = NET.role === 'host'
    ? (ready ? '2 人とも選びました。「出発する」で始めます（あなたの記録の続きから）' : '相手が選ぶのを待っています')
    : (NET.lobby.guest ? '招待した人が出発するのを待っています' : '別々の主人公を選んでください');
}

function pickLobby(id) {
  if (NET.role === 'host') {
    if (id === NET.lobby.guest) return;
    NET.lobby.host = id;
    sendLobby();
  } else {
    if (id === NET.lobby.host) return;
    NET.lobby.guest = id;
    sendMain({ t: 'pick', hero: id });
  }
  drawLobby();
}

// ホスト：2 人で出発する。記録はホストの物を使い、ホストの端末にだけ残す
function beginDuo() {
  const heroes = [NET.lobby.host, NET.lobby.guest];
  AU.init();
  S = SIM.newState({ save: store.game, heroes, seed: (Date.now() & 0x7fffffff) || 1 });
  lastFx = S.nextId;
  store.game = SIM.saveData(S);
  saveStore();
  NET.acts = [];
  sendMain({ t: 'start', heroes });
  mode = 'play';
  paused = false;
  ring.open = false;
  atkLock = true;
  showOverlay('');
  hudKey = '';
  sendSnapshot();
}

// 接続が切れたとき（bye は相手がやめたとき）
function onDrop(bye) {
  if (!NET.live) return;
  NET.live = false;
  closePeer();
  ring.open = false;
  const msg = bye ? '相手がやめました。' : '相手とのつながりが切れました。';
  $('#dropText').textContent = msg + (NET.role === 'host' && S ? 'ここから 1 人で続けられます。' : '');
  $('#btnSolo').hidden = !(NET.role === 'host' && S);
  $('#stale').hidden = true;
  showOverlay('drop');
}

// ホスト：相手が抜けた後、1 人で続ける
function continueSolo() {
  S.players = [S.players[0]];
  S.coop = false;
  S.paused = false;
  NET.role = null;
  NET.latest = null;
  atkLock = true;
  hudKey = '';
  showOverlay(S.mode === 'over' ? 'over' : '');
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

// 主人公の札を並べる（1 人のときの主人公選び・仲間選びと、2 人のときの主人公選びで使う）。
// 札には絵と名前と武器だけを出し、特徴は札に触れたときに下の desc に出す（10 人の札が枠に収まるように）
function buildCards(wrap, onPick, tagged, desc) {
  for (const id of WD.HERO_IDS) {
    const h = WD.HEROES[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hero';
    b.dataset.hero = id;
    const pic = document.createElement('canvas');
    pic.width = 66; pic.height = 88;
    pic.className = 'hero-pic';
    pic.setAttribute('aria-hidden', 'true');
    ART.portrait(pic, id);
    const name = document.createElement('b');
    name.textContent = h.name;
    const wp = document.createElement('small');
    wp.textContent = '得物：' + h.weapon;
    const tr = document.createElement('span');
    tr.textContent = h.trait;
    b.append(pic, name, wp, tr);
    if (tagged) {
      const tag = document.createElement('em');
      tag.className = 'hero-tag';
      b.append(tag);
    }
    b.addEventListener('click', () => onPick(id));
    if (desc) {
      const show = () => { desc.textContent = h.name + '：' + h.trait; };
      b.addEventListener('focus', show);
      b.addEventListener('mouseenter', show);
    }
    wrap.append(b);
  }
}

function init() {
  if (window.matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  AU.setMuted(store.muted);
  bindTouch();
  bindFull();
  // 「はじめから」なので、前の記録は消して始める
  buildCards($('#heroCards'), (id) => { chosenHero = id; openHelper('start'); }, false, $('#heroDesc'));
  buildCards($('#helperCards'), pickHelper, true, $('#helperDesc'));
  buildCards($('#lobbyCards'), pickLobby, true, $('#lobbyDesc'));
  $('#btnAlone').addEventListener('click', () => pickHelper(''));
  $('#btnHelperBack').addEventListener('click', () => (helperMode === 'start' ? openSelect() : toTitle()));
  $('#btnHelperSet').addEventListener('click', () => openHelper('settings'));
  $('#btnDuo').addEventListener('click', () => {
    if (typeof RTCPeerConnection === 'undefined' || typeof CompressionStream === 'undefined') {
      $('#duoErr').textContent = 'このブラウザは 2 人で遊ぶ仕組み（WebRTC）に対応していません。新しい Chrome・Edge・Safari・Firefox で開いてください。';
      $('#btnHost').disabled = true;
    }
    showOverlay('duo');
  });
  $('#btnDuoBack').addEventListener('click', toTitle);
  $('#btnHost').addEventListener('click', startHost);
  $('#btnLink').addEventListener('click', connectHost);
  $('#btnInviteBack').addEventListener('click', toTitle);
  $('#btnGuest').addEventListener('click', startGuest);
  $('#btnGuestBack').addEventListener('click', () => {
    history.replaceState(null, '', location.pathname + location.search);
    toTitle();
  });
  $('#btnRemake').addEventListener('click', startGuest);
  $('#btnReplyBack').addEventListener('click', toTitle);
  for (const [btn, sel] of [['#btnCopyInvite', '#inviteOut'], ['#btnCopyReply', '#replyOut']]) {
    const b = $(btn);
    b.dataset.label = b.textContent;
    b.addEventListener('click', () => copyText(sel, b));
  }
  $('#btnShareInvite').addEventListener('click', () => shareText('#inviteOut'));
  $('#btnShareReply').addEventListener('click', () => shareText('#replyOut'));
  $('#btnDuoStart').addEventListener('click', beginDuo);
  $('#btnLobbyQuit').addEventListener('click', toTitle);
  $('#btnSolo').addEventListener('click', continueSolo);
  $('#btnDropTitle').addEventListener('click', toTitle);
  addEventListener('pagehide', () => { if (NET.live) sendMain({ t: 'bye' }); });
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
    // 火の主を鎮めた後も地図を歩けるようにする（倒したボスはもう出ない）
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
  readInviteFromHash();
  requestAnimationFrame(frame);
}

// 動作確認用（?debug を付けたときだけ、区画へ移ったり灯籠を灯したりできる）
if (new URLSearchParams(location.search).has('debug')) {
  window.maDebug = {
    get S() { return S; },
    warp(room) { if (S && WD.ROOMS[room]) SIM.enterRoom(S, room); },
    lightAll() { if (S) for (const id of WD.LANTERN_ROOMS) S.lit[id] = true; },
    // 指定したエリアまでのボスを倒した事にする（例: maDebug.beat('numa') で森と沼）
    beat(area) { if (S) for (const a of WD.AREA_IDS.slice(0, WD.AREA_IDS.indexOf(area) + 1)) S.beaten[a] = true; },
    level(lv) { if (S) for (const id of WD.HERO_IDS) S.heroes[id].lv = Math.max(1, Math.min(WD.MAX_LV, lv | 0)); },
    // WebRTC を使わずに、渡した関数で相手へ送る仮の通り道でつなぐ（2 つの画面を並べた確かめ用）。受け取る関数を返す
    fakePeer(role, sendFn) {
      leaveNet();
      NET.role = role;
      const ch = { readyState: 'open', send: (text) => sendFn(text), close() {} };
      NET.dc = ch;
      NET.fast = ch;
      onOpen();
      return (text) => onNetMessage(text);
    },
  };
}

init();
})();
