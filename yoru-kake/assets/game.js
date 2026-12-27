// ヨルカケ: ゲーム本体（入力・物理・技・敵・影の分身・画面の切り替え・表示）。
// 1 秒 60 回の固定の刻みで進める（画面の更新間隔が 60Hz / 120Hz でも速さが変わらないように）。
(function () {
  'use strict';
  const Y = window.Yoru;
  const A = Y.Art;
  const S = Y.Audio;
  const R = Y.Rules;
  const LV = Y.Levels;
  const HE = Y.Heroes;
  const { W, H, T } = A;
  const ROWS = LV.ROWS;
  const STAGES = LV.STAGES;

  const GRAV = 0.42;
  // ツバキの技の楕円の軌道（2026-12-21 ユーザー決定「直線的でなく、楕円形な動き・エフェクトに」）。
  // チェーンスラッシュ: 肩から、頭の上の後ろ（a0）から前の足もと（a1）まで、鎖の先が楕円を描いて振り下ろされる。
  // 当たりは弧の線ではなく、掃いた扇の面（内側も含む。R.chainAngle）
  const CHAIN = { rx: 92, ry: 52, a0: -2.05, a1: 0.55, t0: 6, t1: 17 };
  // バーストステップ: 前へ抜けながら、半分の楕円を描いて浮き上がる
  const BURST = { dur: 18, speed: 5.6, height: 26 };
  // スズのキャットダッシュ: 重力を止めて前へ駆け抜ける。win は 1 回目のあと 2 回目を受け付ける刻み
  const DASH = { dur: 14, speed: 5.4, win: 40 };
  // オーバードライブ: 体のまわりの横長の楕円の渦
  const VORTEX = { rx: 104, ry: 60 };
  // シズクの必殺のチェーンスラッシュは、ツバキの技の楕円の 1.35 倍
  const BIGCHAIN = 1.35;
  // リンのシャドウストライク: 回り込める敵までの距離、斬る当たりの幅と高さ
  const SHADOW = { range: 230, reach: 64, h: 60 };
  // ホノカのファイアウェーブ: 炎の届く長さと太さ
  const FLAME = { reach: 150, h: 30 };
  // トウカの紅蓮戟撃: 突進する刻み（t0〜t1）、1 刻みに進む距離、戟の先の当たりの幅と高さ
  const CHARGE = { t0: 8, t1: 30, speed: 5.5, reach: 46, h: 40 };
  // スズの必殺のギガキャットクロー: 体の前の当たりの幅と高さ
  const CLAW = { reach: 92, h: 70 };
  const MAX_FALL = 7;
  const RUN = 2.0;
  const JUMP_V = -7.6;
  // ツバキの 2 段目。1 段目より少し低く（約 3 マス）、画面の上へ抜けないように
  const AIR_JUMP_V = -6.8;
  const CUT_V = -2.6;

  const $ = (s) => document.querySelector(s);
  const cv = $('#screen');
  const g = cv.getContext('2d');
  cv.width = W;
  cv.height = H;
  g.imageSmoothingEnabled = false;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- 保存 ----------
  let SAVE;
  try { SAVE = R.parseSave(localStorage.getItem(R.STORE), STAGES.length); } catch (e) { SAVE = R.parseSave(null, STAGES.length); }
  const save = () => { try { localStorage.setItem(R.STORE, JSON.stringify(SAVE)); } catch (e) { /* 保存できなくても遊べる */ } };

  // ---------- 入力 ----------
  // スマホの縦持ちが主。キーボードとゲームパッドは、パソコンで確かめるとき用に残す
  const KEYS = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowDown: 'down', KeyS: 'down',
    ArrowUp: 'jump', KeyW: 'jump', KeyZ: 'jump', Space: 'jump',
    KeyX: 'attack', KeyJ: 'attack', KeyC: 'skill', KeyK: 'skill', KeyV: 'move', KeyL: 'move',
    KeyF: 'special', KeyI: 'special', KeyQ: 'swap', KeyU: 'swap', Escape: 'pause', KeyP: 'pause',
  };
  const ACTIONS = ['left', 'right', 'down', 'jump', 'attack', 'skill', 'move', 'special', 'swap', 'pause'];
  const held = new Set();
  const tapped = new Set(); // 1 刻みより短い押下も取りこぼさない
  const touchHeld = new Map();
  let prev = {};
  let btn = {};
  let pressed = {};
  let forced = null; // 動作確認用の入力の差し替え
  let frozen = false;

  window.addEventListener('keydown', (e) => {
    const act = KEYS[e.code];
    if (!act) return;
    const onButton = e.target instanceof HTMLElement && e.target.closest('button, a');
    if (onButton && (e.code === 'Enter' || e.code === 'Space')) return;
    // ステージ名が出ている間（intro）や扉をくぐる間に押し始めたキーも、押したままとして持っておく
    if (mode === 'loading' || mode === 'title' || mode === 'over' || mode === 'ending') return;
    e.preventDefault();
    if (!e.repeat) tapped.add(act);
    held.add(act);
  });
  window.addEventListener('keyup', (e) => { const act = KEYS[e.code]; if (act) held.delete(act); });
  window.addEventListener('blur', () => { held.clear(); touchHeld.clear(); });

  // iPhone の Safari では、操作盤を素早く連打すると二度押しが文字の選択や拡大と受け取られる。
  // CSS の user-select だけでは止まらない端末があるので、操作盤の touchstart の既定動作も止める（影走りと同じ）
  function guardTouch() {
    const app = $('#app');
    const clearSelection = () => {
      const sel = window.getSelection && window.getSelection();
      if (sel && sel.rangeCount) sel.removeAllRanges();
    };
    $('.pad').addEventListener('touchstart', (e) => { e.preventDefault(); clearSelection(); }, { passive: false });
    app.addEventListener('selectstart', (e) => e.preventDefault());
    app.addEventListener('dblclick', (e) => e.preventDefault());
    app.addEventListener('pointerdown', clearSelection);
    guardZoom([$('.pad'), $('#screen')], app, () => document.body.classList.contains('playing'), true);
  }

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

  function bindPad() {
    const release = (e) => { touchHeld.delete(e.pointerId); };
    for (const b of document.querySelectorAll('[data-act]')) {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        touchHeld.set(e.pointerId, b.dataset.act);
        tapped.add(b.dataset.act);
        b.classList.add('on');
        S.init();
      });
      // touchstart の既定動作を止めると iPhone で :active が付かないので、押している間の見た目は class で出す
      const up = (e) => { release(e); b.classList.remove('on'); };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    // 十字キーは 1 つの要素にして、指を滑らせて ◀ ▶ ▼ を切り替えられるようにする（影走りと同じ）
    const dpad = $('#dpad');
    const dpadDown = $('#dpadDown');
    const dirAt = (e) => {
      if (e.clientY >= dpadDown.getBoundingClientRect().top) return 'down';
      const r = dpad.getBoundingClientRect();
      return e.clientX < r.left + r.width / 2 ? 'left' : 'right';
    };
    dpad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dpad.setPointerCapture(e.pointerId);
      const d = dirAt(e);
      touchHeld.set(e.pointerId, d);
      tapped.add(d);
      S.init();
    });
    dpad.addEventListener('pointermove', (e) => { if (touchHeld.has(e.pointerId)) touchHeld.set(e.pointerId, dirAt(e)); });
    dpad.addEventListener('pointerup', release);
    dpad.addEventListener('pointercancel', release);
    dpad.addEventListener('lostpointercapture', release);
    dpad.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function readInput() {
    const now = {};
    for (const a of ACTIONS) now[a] = held.has(a);
    for (const a of touchHeld.values()) now[a] = true;
    if (forced) Object.assign(now, forced);
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads && pads[0];
    if (gp) {
      const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
      const ax = gp.axes[0] || 0;
      if (ax < -0.4 || b(14)) now.left = true;
      if (ax > 0.4 || b(15)) now.right = true;
      if ((gp.axes[1] || 0) > 0.6 || b(13)) now.down = true;
      if (b(0)) now.jump = true;
      if (b(2)) now.attack = true;
      if (b(3)) now.skill = true;
      if (b(1)) now.move = true;
      if (b(5)) now.special = true;
      if (b(4)) now.swap = true;
      if (b(9)) now.pause = true;
    }
    for (const a of ACTIONS) pressed[a] = (now[a] && !prev[a]) || tapped.has(a);
    tapped.clear();
    btn = now;
    prev = now;
  }

  // ---------- 状態 ----------
  let mode = 'loading';
  let G = null; // 1 回の遊び（キャラ・体力・ゲージ・得点）
  let L = null; // 今のステージ
  let tick = 0;
  let introT = 0;
  let pickTeam = SAVE.team.slice();
  const bgCache = new Map();

  function themeAssets(theme) {
    if (!bgCache.has(theme)) bgCache.set(theme, { bg: A.makeBackground(theme), img: A.makeTiles(theme) });
    return bgCache.get(theme);
  }

  function makeEnemy(ch, x, y) {
    const base = { x, y, vx: 0, vy: 0, facing: -1, t: 0, active: false, dead: false, flash: 0, onGround: false, hitBy: 0 };
    if (ch === 'p') return { ...base, type: 'slime', x: x + 1, y: y + T - 20, w: 26, h: 20, hp: 2, cd: 60, score: 100 };
    if (ch === 'b') return { ...base, type: 'bat', y: y + 2, baseY: y + 2, w: 24, h: 16, hp: 1, state: 'fly', cd: 60, score: 150, fly: true };
    if (ch === 'g') return { ...base, type: 'ghost', y, baseY: y, w: 22, h: 28, hp: 2, cd: 90, score: 200, fly: true };
    if (ch === 'k') return { ...base, type: 'plush', x: x - 4, y: y + T - 34, w: 24, h: 34, hp: 4, state: 'walk', st: 0, score: 300 };
    return null;
  }

  function makePlayer(x, y) {
    return {
      x, y, w: 16, h: 44, vx: 0, vy: 0, facing: 1, onGround: false, coyote: 0, jumpBuf: 0, dropT: 0,
      act: null, actT: 0, combo: -1, comboT: 99, comboBuf: 0, hits: new Set(), airAtk: false,
      cd: { skill: 0, move: 0 }, buf: { skill: 0, move: 0, special: 0 }, swapCd: 0, inv: 0, dist: 0, idleT: 0, over: 0, moveUsed: false, airJumps: 0, dashes: 0, dashWin: 0,
      hurtT: 0, skillT: 0, joyT: 0, joyKind: 'smile', safe: { x, y },
    };
  }

  // inRoom: ステージ3 の扉の先の、影の分身の部屋を読み込む
  function loadLevel(i, inRoom) {
    const def = inRoom ? STAGES[i].room : STAGES[i];
    const assets = themeAssets(def.theme);
    const lv = {
      def, i, room: !!inRoom, w: def.width, tiles: def.rows.map((r) => r.split('')),
      bg: assets.bg, img: assets.img, enemies: [], items: [], shots: [], foes: [], fx: [], parts: [], pops: [], decor: [],
      camX: 0, shake: 0, stop: 0, start: { x: 2 * T, y: 0 }, boss: null, field: null, fade: 0, fadeIn: 30, signsSeen: new Set(),
    };
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < lv.w; x++) {
        const ch = lv.tiles[y][x];
        if ('#=-^'.includes(ch) || ch === '.') continue;
        lv.tiles[y][x] = '.';
        const px = x * T;
        const py = y * T;
        if (ch === 'P') lv.start = { x: px + 1, y: py + T - 44 };
        else if (ch === 'L') lv.decor.push({ type: 'lamp', x: px, y: py, lit: false });
        else if (ch === 'G') lv.decor.push({ type: 'gate', x: px, y: py });
        else if (ch === 'D') lv.decor.push({ type: 'door', x: px, y: py });
        else if (ch === 'H') {
          const s = def.signs.find((q) => q.x === x && q.y === y);
          lv.decor.push({ type: 'sign', x: px, y: py, hint: s ? s.hint : '' });
        } else if (ch === 'h') lv.items.push({ type: 'heart', x: px + 1, y: py + 2, w: 16, h: 15 });
        else if (ch === 's') lv.items.push({ type: 'shard', x: px + 3, y: py + 2, w: 12, h: 15 });
        else if (ch === 'X') lv.bossAt = { x: px, y: py + T - 44 };
        else {
          const e = makeEnemy(ch, px, py);
          if (e) lv.enemies.push(e);
        }
      }
    }
    return lv;
  }

  // ---------- 地形 ----------
  const SOLID = new Set(['#', '=']);
  function tileAt(tx, ty) {
    if (ty < 0 || ty >= ROWS || tx < 0 || tx >= L.w) return '.';
    return L.tiles[ty][tx];
  }
  function solidAt(tx, ty) {
    if (tx < 0 || tx >= L.w) return true;
    if (ty < 0 || ty >= ROWS) return false;
    return SOLID.has(L.tiles[ty][tx]);
  }
  function moveX(o, dx) {
    o.x += dx;
    const y0 = Math.floor(o.y / T);
    const y1 = Math.floor((o.y + o.h - 0.001) / T);
    if (dx > 0) {
      const tx = Math.floor((o.x + o.w - 0.001) / T);
      for (let y = y0; y <= y1; y++) if (solidAt(tx, y)) { o.x = tx * T - o.w; o.vx = 0; return true; }
    } else if (dx < 0) {
      const tx = Math.floor(o.x / T);
      for (let y = y0; y <= y1; y++) if (solidAt(tx, y)) { o.x = (tx + 1) * T; o.vx = 0; return true; }
    }
    return false;
  }
  function moveY(o, dy) {
    const prevBottom = o.y + o.h;
    o.y += dy;
    o.onGround = false;
    const x0 = Math.floor(o.x / T);
    const x1 = Math.floor((o.x + o.w - 0.001) / T);
    if (dy > 0) {
      const ty = Math.floor((o.y + o.h - 0.001) / T);
      for (let x = x0; x <= x1; x++) {
        const oneWay = tileAt(x, ty) === '-' && prevBottom <= ty * T + 0.01 && !(o.dropT > 0);
        if (solidAt(x, ty) || oneWay) { o.y = ty * T - o.h; o.vy = 0; o.onGround = true; return; }
      }
    } else if (dy < 0) {
      const ty = Math.floor(o.y / T);
      for (let x = x0; x <= x1; x++) if (solidAt(x, ty)) { o.y = (ty + 1) * T; o.vy = 0; return; }
    }
  }
  function onSpikes(o) {
    const ty = Math.floor((o.y + o.h - 4) / T);
    for (let x = Math.floor((o.x + 3) / T); x <= Math.floor((o.x + o.w - 4) / T); x++) if (tileAt(x, ty) === '^') return true;
    return false;
  }

  // ---------- 小物 ----------
  function burst(x, y, colors, n = 8, speed = 2, grav = 0.1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      L.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.6, life: 20 + Math.random() * 14, c: colors[i % colors.length], s: Math.random() < 0.3 ? 2 : 1, grav });
    }
  }
  function pop(text, x, y, color = '#ffe08a') { L.pops.push({ text, x, y, t: 40, color }); }
  function addScore(n, x, y) { G.score += n; if (x !== undefined) pop(String(n), x, y); }
  function shake(n) { L.shake = Math.max(L.shake, n); }
  const hero = () => G.party[G.hero];
  const HDEF = () => R.HEROES[G.hero];
  // 技の種類（rules.js の kinds）。キャラ名でなく種類で分けて、6 人とも同じ仕組みで動かす
  const KIND = (id, slot) => R.HEROES[id].kinds[slot];
  const mate = (id = G.hero) => R.mateOf(G.team, id);
  const FXC = (id) => HE.FX[id] || HE.FX.tsubaki;
  // キャラごとの通常攻撃 4 段（剣のリンは遠くまで、筆のスミレは上下に広く。rules.js の comboFor）
  const CB = (id = G.hero) => R.comboFor(id);
  const center = (o) => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 });
  const joy = (p) => { p.joyT = 60; p.joyKind = p.joyKind === 'smile' ? 'wink' : 'smile'; };

  // ---------- 主人公 ----------
  function startAct(p, act, dur) {
    p.act = act;
    p.actT = 0;
    p.actDur = dur;
    p.hits = new Set();
  }

  function stepPlayer(p) {
    for (const k of ['jumpBuf', 'coyote', 'dropT', 'inv', 'swapCd', 'hurtT', 'skillT', 'joyT', 'over', 'dashWin']) if (p[k] > 0) p[k]--;
    // キャラごとの跳び方（マオは高く、シズクは長く宙にいる。rules.js の physics）
    const ph = R.physics(G.hero);
    if (p.cd.skill > 0) p.cd.skill--;
    if (p.cd.move > 0) p.cd.move--;
    if (p.comboBuf > 0) p.comboBuf--;
    p.comboT++;
    const anyInput = ACTIONS.some((a) => btn[a]);
    p.idleT = anyInput ? 0 : p.idleT + 1;

    if (p.dashWin === 1 && p.dashes > 0 && p.act !== 'move') {
      // 2 回目を出さずに受付が切れた: 受付で待った分を差し引いた待ち時間に入る
      p.cd.move = Math.max(0, HDEF().skills.move.cd - DASH.win);
      p.dashes = 0;
    }
    if (pressed.swap) trySwap(p);
    if (pressed.jump) p.jumpBuf = 7;
    if (pressed.attack) p.comboBuf = 8;
    // 技も、前の動きの終わりぎわに押した分を少しだけ持っておく
    for (const k of ['skill', 'move', 'special']) {
      if (pressed[k]) p.buf[k] = 10;
      else if (p.buf[k] > 0) p.buf[k]--;
    }

    const busy = p.act !== null;
    const dir = (btn.right ? 1 : 0) - (btn.left ? 1 : 0);
    const speed = RUN * ph.run * (p.over > 0 ? 1.25 : 1);

    if (p.act === 'hurt') {
      p.vx *= 0.9;
    } else if (p.act === 'move' && KIND(G.hero, 'move') === 'dash') {
      // キャットダッシュ: 重力を止めて、まっすぐ前へ駆け抜ける
      p.vx = p.facing * DASH.speed;
      p.vy = 0;
    } else if (p.act === 'move' && KIND(G.hero, 'move') === 'burst') {
      // バーストステップ: 重力を止め、半分の楕円を描いて前へ抜ける
      p.vx = p.facing * BURST.speed;
      p.vy = R.hopOffset((p.actT + 1) / BURST.dur, BURST.height) - R.hopOffset(p.actT / BURST.dur, BURST.height);
    } else if (p.act === 'move') {
      // ハートジャンプなど: 跳んだ勢いのまま。少しだけ向きを変えられる
      p.vx += dir * 0.08;
      p.vx = Math.max(-3.8, Math.min(3.8, p.vx));
    } else if (busy && p.onGround) {
      p.vx *= 0.7; // 地上で技を出している間は足を止める
    } else {
      if (dir) {
        p.vx += dir * 0.35;
        p.vx = Math.max(-speed, Math.min(speed, p.vx));
        if (!busy) p.facing = dir;
      } else {
        p.vx *= p.onGround ? 0.6 : 0.92;
        if (Math.abs(p.vx) < 0.05) p.vx = 0;
      }
    }

    const free = !p.act || (p.act === 'atk' && p.airAtk);
    if (p.act !== 'hurt' && p.act !== 'special') {
      // 跳ぶ（着地の直前の押下と、崖から落ちた直後の押下も受け付ける）。▼ と一緒なら足場から降りる
      if (p.jumpBuf > 0 && (p.onGround || p.coyote > 0) && (free || p.act === 'atk')) {
        if (btn.down && standingOnOneWay(p)) {
          p.dropT = 10;
          p.y += 2;
        } else {
          p.vy = JUMP_V * ph.jump;
          S.sfx('jump');
          if (p.act === 'atk') { p.act = null; p.combo = -1; }
        }
        p.jumpBuf = 0;
        p.coyote = 0;
      } else if (p.jumpBuf > 0 && (free || p.act === 'atk') && R.canAirJump(G.hero, p.onGround, p.coyote, p.airJumps)) {
        // ツバキの 2 段ジャンプ。足もとに輪を残して、2 段目だと分かるようにする
        p.vy = AIR_JUMP_V * ph.jump;
        p.airJumps++;
        p.jumpBuf = 0;
        if (p.act === 'atk') { p.act = null; p.combo = -1; p.airAtk = false; }
        L.fx.push({ kind: 'airjump', x: p.x + p.w / 2, y: p.y + p.h, t: 0, life: 16 });
        S.sfx('jump2');
      }
      if (!btn.jump && p.vy < CUT_V * ph.jump && !p.act) p.vy = CUT_V * ph.jump;
    }

    // 攻撃・技
    if (!p.act || p.act === 'atk') {
      if (p.comboBuf > 0) {
        if (!p.onGround && !p.act) {
          startAct(p, 'atk', 18);
          p.airAtk = true;
          p.combo = 1;
          p.comboBuf = 0;
          S.sfx('swing');
        } else if (p.onGround || p.act) {
          const step = p.act === 'atk' ? p.combo : (p.comboT <= R.COMBO_GRACE + 6 ? p.combo : -1);
          const t = p.act === 'atk' ? p.actT : 99;
          let n = p.act === 'atk' ? R.nextCombo(step, t) : (step >= 0 && step < R.COMBO.length - 1 ? step + 1 : 0);
          if (p.airAtk && p.act) n = -1;
          if (n >= 0) {
            p.combo = n;
            p.airAtk = false;
            startAct(p, 'atk', CB()[n].dur);
            p.comboBuf = 0;
            p.vx += p.facing * (n === 3 ? 1.6 : 0.6);
            S.sfx(n === 3 ? 'fin' : 'swing');
          }
        }
      }
      if (p.buf.special > 0 && G.gauge >= R.GAUGE_MAX) { p.buf.special = 0; useSpecial(p); }
      else if (p.buf.skill > 0 && p.cd.skill <= 0) { p.buf.skill = 0; useSkill(p); }
      else if (p.buf.move > 0 && p.cd.move <= 0 && !(p.moveUsed && !p.onGround) && p.act !== 'move') { p.buf.move = 0; useMove(p); }
    }

    // 動きの進行
    if (p.act) {
      p.actT++;
      if (p.act === 'atk') applyAttack(p);
      else if (p.act === 'skill') updateSkill(p);
      else if (p.act === 'move') updateMove(p);
      else if (p.act === 'special') updateSpecial(p);
      if (p.act && p.act !== 'move' && p.actT >= p.actDur) {
        if (p.act === 'atk') p.comboT = 0;
        p.act = null;
        p.airAtk = false;
      }
    }

    // ホノカは、跳ぶボタンを押したまま落ちると炎の羽でゆっくり降りる
    const gliding = ph.glide && btn.jump && p.vy > 0 && !p.onGround && !p.act;
    if (gliding && tick % 4 === 0) burst(p.x + p.w / 2 - p.facing * 6, p.y + 16, FXC(G.hero).fin.slice(1, 4), 2, 0.7, -0.04);
    if (!(p.act === 'move' && ['burst', 'dash'].includes(KIND(G.hero, 'move')))) p.vy = Math.min(gliding ? ph.glide : MAX_FALL * ph.fall, p.vy + GRAV * ph.grav);
    const wasGround = p.onGround;
    moveX(p, p.vx);
    moveY(p, p.vy);
    // 画面の上を天井にする（2 段ジャンプで画面の外へ抜けて、見えなくならないように）
    if (p.y < 0) { p.y = 0; if (p.vy < 0) p.vy = 0; }
    if (p.onGround) {
      p.coyote = 6;
      p.moveUsed = false;
      p.airJumps = 0;
      const under = [Math.floor((p.x + 2) / T), Math.floor((p.x + p.w - 3) / T)].map((tx) => { const ty = Math.floor((p.y + p.h + 1) / T); return solidAt(tx, ty) || tileAt(tx, ty) === '-'; });
      if (!onSpikes(p) && under[0] && under[1]) p.safe = { x: p.x, y: p.y };
      if (p.act === 'move' && KIND(G.hero, 'move') === 'hop' && p.actT > 4) endMove(p);
      if (p.act === 'atk' && p.airAtk) { p.act = null; p.airAtk = false; }
    } else if (wasGround && p.vy >= 0) {
      p.coyote = 6;
    }
    if (p.onGround && Math.abs(p.vx) > 0.3) p.dist += Math.abs(p.vx);
    else if (p.onGround) p.dist = 0;
    if (p.x < 0) p.x = 0;

    if (onSpikes(p)) hurtPlayer(1, p.x + p.w / 2 - p.facing * 8, true);
    if (p.y > H + 30) fallIntoPit(p);
  }

  function standingOnOneWay(p) {
    if (!p.onGround) return false;
    const ty = Math.floor((p.y + p.h + 1) / T);
    for (let x = Math.floor(p.x / T); x <= Math.floor((p.x + p.w - 1) / T); x++) if (solidAt(x, ty)) return false;
    return true;
  }

  function applyAttack(p) {
    const c = CB()[p.combo];
    if (p.actT === c.act[0]) {
      const big = p.combo === 3;
      L.fx.push({ kind: (big ? 'fin_' : 'slash_') + G.hero, owner: p, t: 0, life: big ? 14 : 9, facing: p.facing, reach: c.reach, h: c.h });
    }
    if (p.actT < c.act[0] || p.actT > c.act[1]) return;
    const box = R.hitBox(p, c.reach, c.h, 4);
    hitEnemies(p, box, c.dmg, c.kb, p.combo === 3 ? 'fin' : 'atk', c.launch);
  }

  // 当たった敵に一度だけ当てる（同じ技で何度も当たらないように p.hits に覚える）
  function hitEnemies(p, box, dmg, kb, how, launch = 0) {
    const test = typeof box === 'function' ? box : (e) => R.overlap(box, e);
    const mul = p.over > 0 ? 2 : 1;
    // ヒビキのタンバリンは、敵を遠くへ押し返す
    const push = p === L.player ? R.physics(G.hero).push : 1;
    for (const e of L.enemies) {
      if (e.dead || p.hits.has(e) || !test(e)) continue;
      p.hits.add(e);
      damageEnemy(e, dmg * mul, kb * push, p.facing, how, launch);
    }
    if (L.boss && !L.boss.dead && !p.hits.has(L.boss) && test(L.boss)) {
      p.hits.add(L.boss);
      damageBoss(L.boss, dmg * mul, how);
    }
  }

  function useSkill(p) {
    const sk = HDEF().skills.skill;
    const chain = KIND(G.hero, 'skill') === 'chain';
    startAct(p, 'skill', chain ? 28 : 18);
    p.cd.skill = sk.cd;
    p.skillT = 50;
    p.combo = -1;
    if (chain) S.sfx('chain');
  }
  function updateSkill(p) {
    if (KIND(G.hero, 'skill') === 'chain') {
      // チェーンスラッシュ: 鎖の先が楕円を描いて振り下ろされ、掃いた扇の中の敵をまとめて打つ
      chainStrike(p, 1, 2, 2.6, 'skill', null);
    } else if (R.HEROES[G.hero].shot === 'batShot' && (p.actT === 6 || p.actT === 11)) {
      // マオのモンスターショット: コウモリが 2 匹、羽ばたいて上下に揺れながら飛んで打つ
      S.sfx('shot');
      const y = p.y + (p.actT === 6 ? 6 : 18);
      L.shots.push({ kind: 'batShot', x: p.facing > 0 ? p.x + p.w : p.x - 18, y, baseY: y, amp: 6, ph: p.actT === 6 ? 0 : Math.PI, w: 18, h: 12, vx: p.facing * 4, life: 58, dmg: 1, facing: p.facing, t: 0 });
    } else if (p.actT === 6) {
      // ハートショット・スターショットなど（弾の絵はキャラごと）
      S.sfx('shot');
      const kind = R.HEROES[G.hero].shot;
      // リンの氷の刃（クリスタルピアース）は速く、遠くまで飛ぶ。トウカの房の穂先（タッセルピアース）は敵を貫く
      const fast = kind === 'crystal';
      const pierce = !!HDEF().skills.skill.pierce;
      // アキラの拳圧（ソニック・ラッシュ）は速いが、近くまでしか届かない
      const short = !!HDEF().skills.skill.short;
      L.shots.push({ kind, x: p.facing > 0 ? p.x + p.w : p.x - 16, y: p.y + 12, w: 16, h: 14, vx: p.facing * (fast ? 6.4 : short ? 6 : pierce ? 5.2 : 4.4), life: fast ? 46 : short ? 16 : 52, dmg: 2, facing: p.facing, t: 0, pierce, hits: pierce ? new Set() : null });
    }
  }
  // 鎖の一振り。scale は楕円の大きさ（シズクの必殺は大きい）。links が false なら鎖そのものは描かない（絵に鎖があるため）
  function chainStrike(p, scale, dmg, kb, how, colors, links = true, launch = 0) {
    if (p.actT === CHAIN.t0) L.fx.push({ kind: 'chain', owner: p, t: 0, life: CHAIN.t1 - CHAIN.t0 + 12, facing: p.facing, scale, colors, links });
    const sw = chainSweep(p, p.actT - CHAIN.t0);
    if (sw) hitEnemies(p, (e) => R.inSweep(e.x + e.w / 2, e.y + e.h / 2, sw.cx, sw.cy, CHAIN.rx * scale + e.w / 2, CHAIN.ry * scale + e.h / 2, CHAIN.a0, R.chainAngle(sw.a), p.facing), dmg, kb, how, launch);
  }

  // 鎖を振り始めてから t 刻みの、肩の位置と鎖の先の角度。振り終えたら null
  function chainSweep(o, t) {
    const n = CHAIN.t1 - CHAIN.t0;
    if (t < 0 || t > n + 2) return null;
    const k = Math.min(1, t / n);
    const a = CHAIN.a0 + (CHAIN.a1 - CHAIN.a0) * (1 - (1 - k) * (1 - k));
    return { cx: o.x + o.w / 2, cy: o.y + 18, a };
  }

  function useMove(p) {
    const sk = HDEF().skills.move;
    p.cd.move = sk.cd;
    p.skillT = 40;
    p.combo = -1;
    startAct(p, 'move', 99);
    if (!p.onGround) p.moveUsed = true;
    if (KIND(G.hero, 'move') === 'dash') {
      // キャットダッシュは 2 回まで続けて出せる。2 回目を出すか受付が切れたら、ふつうの待ち時間に入る
      p.dashes = p.dashWin > 0 ? p.dashes + 1 : 1;
      if (p.dashes < (sk.chain || 1)) { p.cd.move = 0; p.moveUsed = false; } else p.dashWin = 0;
      p.inv = Math.max(p.inv, 10);
      p.vy = 0;
      S.sfx('step');
    } else if (KIND(G.hero, 'move') === 'burst') {
      p.inv = Math.max(p.inv, 16);
      S.sfx('step');
    } else {
      p.vy = -8.4 * R.physics(G.hero).jump;
      p.vx = p.facing * 3.6;
      p.onGround = false;
      S.sfx('leap');
    }
  }
  function updateMove(p) {
    if (KIND(G.hero, 'move') === 'dash') {
      // キャットダッシュ: 通った敵を打つ。走りの絵の残像と、鈴の色の尾を残す
      const mv = HDEF().skills.move;
      if (p.actT % 3 === 0) L.fx.push({ kind: 'after', id: G.hero, frame: mv.frame, x: p.x + p.w / 2, y: p.y + p.h, facing: p.facing, t: 0, life: 10 });
      L.fx.push({ kind: 'trail', x: p.x + p.w / 2 - p.facing * 6, y: p.y + p.h - 18, t: 0, life: 14, c1: FXC(G.hero).fin[3], c2: FXC(G.hero).fin[1] });
      // リンのファントムスラストは剣の先まで、トウカのランタンラッシュは戟の先まで当たる
      const tip = mv.tip || (mv.dmg ? 26 : 8);
      hitEnemies(p, p.facing > 0 ? { x: p.x - 8, y: p.y - 4, w: p.w + 8 + tip, h: p.h + 8 } : { x: p.x - tip, y: p.y - 4, w: p.w + 8 + tip, h: p.h + 8 }, mv.dmg || 1, 2.4, 'move');
      if (p.actT >= DASH.dur) endMove(p);
    } else if (KIND(G.hero, 'move') === 'burst') {
      // バーストステップ: 通った敵を打つ。弧に沿って残像と光の尾を残す
      if (p.actT % 3 === 0) L.fx.push({ kind: 'after', id: G.hero, frame: R.HEROES[G.hero].skills.move.frame, x: p.x + p.w / 2, y: p.y + p.h, facing: p.facing, t: 0, life: 12 });
      L.fx.push({ kind: 'trail', x: p.x + p.w / 2 - p.facing * 6, y: p.y + p.h - 14, t: 0, life: 16, c1: FXC(G.hero).fin[2], c2: FXC(G.hero).fin[1] });
      hitEnemies(p, { x: p.x - 8, y: p.y - 4, w: p.w + 16, h: p.h + 8 }, 1, 2.2, 'move');
      if (p.actT >= BURST.dur) endMove(p);
    } else {
      // ハートジャンプなど: 跳んでいる間、蹴りの足に当たりがある
      hitEnemies(p, R.hitBox(p, 22, 26, 12), 2, 2.2, 'move');
      if (p.actT % 5 === 0) burst(p.x + p.w / 2, p.y + p.h, FXC(G.hero).fin.slice(1, 3), 2, 0.8, 0.02);
      if (p.actT > 70) endMove(p);
    }
  }
  function endMove(p) {
    p.act = null;
    if (KIND(G.hero, 'move') === 'burst') p.vx = p.facing * 1.5;
    if (KIND(G.hero, 'move') === 'dash') {
      p.vx = p.facing * 1.5;
      if (p.cd.move <= 0) p.dashWin = DASH.win; // 1 回目のあと: 2 回目を受け付ける。切れたら待ち時間
    }
  }

  function useSpecial(p) {
    G.gauge = 0;
    p.combo = -1;
    p.skillT = 90;
    p.inv = Math.max(p.inv, 50);
    startAct(p, 'special', { batwave: 52, claw: 34, bigchain: 34, shadow: 30, flame: 52, charge: 42, blast: 36 }[KIND(G.hero, 'special')] || 42);
    S.sfx('special');
    shake(8);
  }
  function updateSpecial(p) {
    const c = center(p);
    const kind = KIND(G.hero, 'special');
    const col = FXC(G.hero).fin;
    if (kind === 'bigchain') {
      // シズクのチェーンスラッシュ: ツバキの技より大きな楕円でなぎ払い、敵を浮かせる
      if (p.actT === CHAIN.t0) S.sfx('chain');
      chainStrike(p, BIGCHAIN, 4, 3.4, 'special', ['#ffd86a', '#fff4c4'], false, 2.5);
      return;
    }
    if (kind === 'batwave') {
      // マオのバットウェーブ: コウモリが波打ちながら前へ飛び、通った敵をまとめて打つ（敵を突き抜ける）
      if (p.actT % 8 === 2 && p.actT < 44) {
        const i = (p.actT - 2) / 8;
        S.sfx('shot');
        L.shots.push({ kind: 'batShot', x: p.facing > 0 ? p.x + p.w : p.x - 18, y: p.y + 6 + (i % 3) * 8, baseY: p.y + 6 + (i % 3) * 8, amp: 9, ph: i * 1.3, w: 18, h: 12, vx: p.facing * 3.6, life: 80, dmg: 2, facing: p.facing, t: 0, pierce: true, hits: new Set() });
      }
      return;
    }
    if (kind === 'claw') {
      // スズのギガキャットクロー: 前を大きな爪で 3 回引き裂く
      if (p.actT === 8 || p.actT === 16 || p.actT === 24) {
        p.hits = new Set();
        S.sfx('fin');
        shake(4);
        L.fx.push({ kind: 'claw', owner: p, t: 0, life: 12, facing: p.facing, n: (p.actT - 8) / 8, c1: col[2], c2: col[1] });
        const box = p.facing > 0 ? { x: p.x + p.w - 6, y: p.y - 22, w: CLAW.reach, h: CLAW.h } : { x: p.x + 6 - CLAW.reach, y: p.y - 22, w: CLAW.reach, h: CLAW.h };
        hitEnemies(p, box, 3, 3, 'special', p.actT === 24 ? 3 : 1);
      }
      return;
    }
    if (kind === 'shadow') {
      // リンのシャドウストライク: 前のいちばん近い敵の背後へ一瞬で回り込み、振り向きざまに大きく斬る
      if (p.actT === 6) shadowWarp(p);
      if (p.actT === 11) {
        S.sfx('fin');
        shake(5);
        L.fx.push({ kind: 'fin_' + G.hero, owner: p, t: 0, life: 14, facing: p.facing, reach: SHADOW.reach, h: SHADOW.h });
        hitEnemies(p, R.hitBox(p, SHADOW.reach, SHADOW.h, 4), 5, 4, 'special', 2);
      }
      return;
    }
    if (kind === 'flame') {
      // ホノカのファイアウェーブ: 前へ長い炎を吹き続け、6 刻みごとに通った敵を焼く
      if (p.actT >= 10 && p.actT < 46) {
        if (p.actT === 10) S.sfx('special');
        flameBeam(p, FLAME.reach, col);
        if ((p.actT - 10) % 6 === 0) {
          p.hits = new Set();
          hitEnemies(p, R.hitBox(p, FLAME.reach, FLAME.h, 2), 1, 1.4, 'special');
        }
      }
      return;
    }
    if (kind === 'charge') {
      // トウカの紅蓮戟撃: 構えてから、紅い炎をまとって前へ長く突進し、通った敵を 1 回ずつ焼く（壁に当たれば止まる）
      if (p.actT >= CHARGE.t0 && p.actT < CHARGE.t1) {
        if (p.actT === CHARGE.t0) { S.sfx('fin'); shake(5); }
        moveX(p, p.facing * CHARGE.speed);
        if (p.actT % 2 === 0) L.fx.push({ kind: 'after', id: G.hero, frame: 'sk2', x: p.x + p.w / 2, y: p.y + p.h, facing: p.facing, t: 0, life: 10 });
        flameBeam(p, 40, col);
        hitEnemies(p, R.hitBox(p, CHARGE.reach, CHARGE.h, 4), 5, 3.4, 'special', 2);
      }
      return;
    }
    if (kind === 'blast') {
      // ヒビキ・ケイの衝撃波、アキラのメテオ・ストレート、ハナのチャーム・ハート: 大きな弾を前へ放ち、並んだ敵をまとめて打つ
      const sp = HDEF().skills.special;
      if (p.actT === 10) {
        S.sfx('fin');
        shake(5);
        const w = 24;
        const h = 30;
        L.shots.push({ kind: sp.shot, x: p.facing > 0 ? p.x + p.w - 4 : p.x - w + 4, y: p.y + p.h - h - 4, w, h, vx: p.facing * 4.6, life: 64, dmg: sp.dmg || 4, facing: p.facing, t: 0, pierce: true, hits: new Set(), big: true });
        if (sp.heal) {
          const hh = hero();
          if (hh.hp < R.HEROES[G.hero].hp) { hh.hp = Math.min(R.HEROES[G.hero].hp, hh.hp + sp.heal); pop('+' + sp.heal, p.x + 8, p.y - 4, col[1]); S.sfx('heal'); }
        }
      }
      return;
    }
    if (kind === 'overdrive') {
      // オーバードライブ: まわりを吹き飛ばし、しばらく攻撃が倍の強さに
      if (p.actT % 3 === 0) burst(c.x, p.y + p.h - 4, ['#ff5470', '#ffb3c0', '#b8263f'], 3, 1.6, -0.06);
      if (p.actT === 4) L.fx.push({ kind: 'vortex', owner: p, t: 0, life: 46 });
      if (p.actT === 14) {
        // 横長の楕円の渦の中を吹き飛ばす
        const inside = (o) => Math.hypot((center(o).x - c.x) / VORTEX.rx, (center(o).y - c.y) / VORTEX.ry) <= 1;
        for (const e of L.enemies) if (!e.dead && inside(e)) damageEnemy(e, 4, 4, Math.sign(center(e).x - c.x) || 1, 'special', 3);
        if (L.boss && !L.boss.dead && inside(L.boss)) damageBoss(L.boss, 4, 'special');
        p.over = 480;
      }
    } else if (p.actT === 14) {
      // ハートフィールド・スターフィールド: 足もとに輪を広げる（色はキャラごと）
      const sp = HDEF().skills.special;
      L.field = { x: c.x, y: p.y + p.h, r: 72, t: 0, life: 360, c1: col[2], c2: col[1], star: G.hero === 'kirara', follow: !!sp.follow, slow: !!sp.slow };
    }
  }
  // シャドウストライクの回り込み。前にいる敵を先に探し、いなければ後ろも探す。だれもいなければ前へ少し抜ける
  function shadowWarp(o) {
    const oc = center(o);
    const cands = L.enemies.filter((e) => !e.dead && e.active);
    if (L.boss && !L.boss.dead) cands.push(L.boss);
    const near = (list) => list.filter((e) => Math.abs(center(e).x - oc.x) < SHADOW.range && Math.abs(center(e).y - oc.y) < 80)
      .sort((a, b) => Math.abs(center(a).x - oc.x) - Math.abs(center(b).x - oc.x))[0];
    const tgt = near(cands.filter((e) => Math.sign(center(e).x - oc.x) === o.facing)) || near(cands);
    L.fx.push({ kind: 'after', id: G.hero, frame: 'sk2', x: oc.x, y: o.y + o.h, facing: o.facing, t: 0, life: 18 });
    burst(oc.x, oc.y, ['#2a2a3a', '#6a6a88', '#ffffff'], 10, 2);
    S.sfx('step');
    if (!tgt) { moveX(o, o.facing * 96); return; }
    const tc = center(tgt);
    const side = Math.sign(tc.x - oc.x) || o.facing;
    const nx = tc.x + side * (tgt.w / 2 + 8) - o.w / 2;
    const ny = Math.min(tgt.y + tgt.h - o.h, H - 3 * T - o.h);
    const midY = Math.floor((ny + o.h / 2) / T);
    const blocked = solidAt(Math.floor(nx / T), midY) || solidAt(Math.floor((nx + o.w) / T), midY) || nx < T || nx > L.w * T - T - o.w;
    if (blocked) { moveX(o, side * Math.max(0, Math.min(96, Math.abs(tc.x - oc.x) - tgt.w / 2 - 10))); o.facing = side; return; }
    o.x = nx;
    o.y = Math.max(0, ny);
    o.vx = 0;
    o.vy = 0;
    o.facing = -side;
    burst(o.x + o.w / 2, o.y + o.h / 2, ['#2a2a3a', '#6a6a88', '#ffffff'], 10, 2);
  }
  // ファイアウェーブの炎の帯。体の前から reach まで、火の粉を流す
  function flameBeam(o, reach, col) {
    const x0 = o.facing > 0 ? o.x + o.w : o.x;
    const y0 = o.y + 18;
    for (let i = 0; i < 5; i++) {
      const d = Math.random() * reach;
      L.parts.push({ x: x0 + o.facing * d, y: y0 + (Math.random() - 0.5) * (8 + d * 0.12), vx: o.facing * (1.4 + Math.random()), vy: -0.3 - Math.random() * 0.6, life: 12 + Math.random() * 8, c: [col[1], col[2], col[3], '#ffffff'][i % 4], s: Math.random() < 0.5 ? 3 : 2, grav: -0.02 });
    }
  }

  function trySwap(p) {
    const other = mate();
    if (p.swapCd > 0 || G.party[other].hp <= 0 || p.act === 'hurt' || p.act === 'special') return;
    swapTo(p, other);
  }
  function swapTo(p, id) {
    G.hero = id;
    p.dashes = 0;
    p.dashWin = 0;
    p.act = null;
    p.combo = -1;
    p.swapCd = 50;
    p.inv = Math.max(p.inv, 30);
    p.joyT = 0;
    p.hurtT = 0;
    p.over = 0;
    S.sfx('swap');
    burst(p.x + p.w / 2, p.y + p.h / 2, [FXC(id).fin[2], '#ffffff'], 12, 2);
    pop(R.HEROES[id].name, p.x + p.w / 2, p.y - 6, '#ffffff');
  }

  function hurtPlayer(dmg, srcX, small) {
    const p = L.player;
    if (!p || p.inv > 0 || mode !== 'play') return;
    const h = hero();
    h.hp = Math.max(0, h.hp - dmg);
    G.gauge = R.addGauge(G.gauge, 'hurt');
    p.inv = 70;
    p.hurtT = 50;
    p.combo = -1;
    // 袴で踏みとどまるスミレは、飛ばされる距離が短い
    p.vx = (p.x + p.w / 2 < srcX ? -1 : 1) * (small ? 2.2 : 3.4) * R.physics(G.hero).kb;
    p.vy = small ? -3.4 : -4.4;
    startAct(p, 'hurt', small ? 18 : 28);
    p.hurtBig = !small;
    S.sfx('hurt');
    shake(4);
    if (h.hp <= 0) heroDown(p);
  }

  function fallIntoPit(p) {
    const h = hero();
    h.hp = Math.max(0, h.hp - 2);
    S.sfx('hurt');
    p.x = p.safe.x;
    p.y = p.safe.y;
    p.vx = 0;
    p.vy = 0;
    p.act = null;
    p.inv = 80;
    p.hurtT = 50;
    if (h.hp <= 0) heroDown(p);
  }

  // 倒れたら相棒に代わる。2 人とも倒れたら、中間地点からやり直し
  function heroDown(p) {
    const downId = G.hero;
    L.fx.push({ kind: 'ko', id: downId, x: p.x + p.w / 2, y: p.y + p.h, facing: p.facing, t: 0, life: 90 });
    const other = mate(downId);
    if (G.party[other].hp > 0) {
      swapTo(p, other);
      p.inv = 100;
      showHint(R.HEROES[downId].name + 'が倒れた。月の灯に触れると戻ってくる');
      setTimeout(hideHint, 3200);
    } else {
      mode = 'dying';
      L.deathT = 0;
      p.act = null;
      S.stopMusic();
      S.sfx('down');
    }
  }

  // ---------- 敵 ----------
  function damageEnemy(e, dmg, kb, dir, how, launch = 0) {
    e.hp -= dmg;
    e.flash = 8;
    e.facing = -dir;
    L.stop = how === 'fin' ? 6 : 3;
    if (how === 'fin') shake(5);
    const c = center(e);
    burst(c.x, c.y, ['#ffffff', '#ffe08a', '#ff8fd0'], 6, 2.2, 0.05);
    G.gauge = R.addGauge(G.gauge, 'hit');
    S.sfx('hit');
    if (e.hp <= 0) {
      e.dead = true;
      G.gauge = R.addGauge(G.gauge, 'kill');
      addScore(e.score, c.x, e.y - 4);
      burst(c.x, c.y, ['#dcb8f7', '#b98be6', '#ffffff', '#ff9ccf'], 14, 2.6);
      S.sfx('kill');
      joy(L.player);
      if (Math.random() < 0.35) L.items.push({ type: 'shard', x: c.x - 6, y: e.y, w: 12, h: 15, vy: -3, drop: true });
      return;
    }
    if (e.type === 'plush' && how !== 'fin' && how !== 'special' && e.state === 'charge') return; // 突進中はのけぞらない
    e.vx = dir * kb * (e.fly ? 0.6 : 1);
    if (!e.fly) e.vy = -2 - launch;
    if (e.type === 'plush') { e.state = 'stagger'; e.st = 20; }
  }

  function updateEnemy(e) {
    const p = L.player;
    e.t++;
    if (e.flash > 0) e.flash--;
    if (!e.active) {
      if (e.x < L.camX + W + 30 && e.x + e.w > L.camX - 30) e.active = true;
      else return;
    }
    // スミレの墨フィールドの中では、敵は 2 刻みに 1 回しか動けない
    const f = L.field;
    if (f && f.slow && e.t % 2 && Math.abs(center(e).x - f.x) < f.r && Math.abs(center(e).y - (f.y - 20)) < 50) return;
    const pc = center(p);
    const ec = center(e);
    const dx = pc.x - ec.x;
    if (e.type === 'slime') {
      if (e.onGround) {
        e.vx *= 0.8;
        e.cd--;
        if (e.cd <= 0 && Math.abs(dx) < 200) {
          e.facing = Math.sign(dx) || -1;
          e.vx = e.facing * 1.4;
          e.vy = -5;
          e.cd = 70 + Math.floor(Math.random() * 40);
        }
      }
      e.vy = Math.min(MAX_FALL, e.vy + GRAV);
      if (moveX(e, e.vx)) e.vx = -e.vx * 0.5;
      moveY(e, e.vy);
    } else if (e.type === 'bat') {
      if (e.state === 'fly') {
        e.facing = Math.sign(dx) || -1;
        if (Math.abs(dx) < 220) e.x += Math.sign(dx) * 0.55;
        e.y = e.baseY + Math.sin(e.t / 18) * 10;
        if (Math.abs(dx) < 26 && pc.y > e.y + 20 && --e.cd <= 0) { e.state = 'dive'; e.vy = 3.6; }
      } else if (e.state === 'dive') {
        e.y += e.vy;
        if (e.y > e.baseY + 120 || e.y > H - 60) e.state = 'up';
      } else {
        e.y -= 1.6;
        if (e.y <= e.baseY) { e.state = 'fly'; e.cd = 50; }
      }
      e.x += e.vx;
      e.vx *= 0.88;
    } else if (e.type === 'ghost') {
      e.facing = Math.sign(dx) || -1;
      e.y = e.baseY + Math.sin(e.t / 30) * 8;
      e.x += e.vx;
      e.vx *= 0.88;
      if (--e.cd <= 0 && Math.abs(dx) < 230) {
        e.cd = 150;
        const dy = pc.y - ec.y;
        const d = Math.hypot(dx, dy) || 1;
        L.foes.push({ kind: 'orb', x: ec.x - 5 + e.facing * 8, y: ec.y, w: 10, h: 10, vx: (dx / d) * 1.5, vy: (dy / d) * 1.5, life: 220, dmg: 1 });
      }
    } else if (e.type === 'plush') {
      if (e.state === 'walk') {
        e.vx = e.facing * 0.5;
        const ahead = Math.floor((e.facing > 0 ? e.x + e.w + 2 : e.x - 2) / T);
        const footY = Math.floor((e.y + e.h + 2) / T);
        if (!solidAt(ahead, footY) || solidAt(ahead, Math.floor((e.y + e.h - 4) / T))) e.facing = -e.facing;
        if (Math.abs(dx) < 120 && Math.abs(pc.y - ec.y) < 30 && Math.sign(dx) === e.facing) { e.state = 'wind'; e.st = 26; e.vx = 0; }
      } else if (e.state === 'wind') {
        e.vx = 0;
        if (--e.st <= 0) { e.state = 'charge'; e.st = 50; }
      } else if (e.state === 'charge') {
        e.vx = e.facing * 3.2;
        const ahead = Math.floor((e.facing > 0 ? e.x + e.w + 2 : e.x - 2) / T);
        if (--e.st <= 0 || !solidAt(ahead, Math.floor((e.y + e.h + 2) / T))) { e.state = 'rest'; e.st = 40; e.vx = 0; }
      } else if (e.state === 'stagger') {
        e.vx *= 0.85;
        if (--e.st <= 0) e.state = 'walk';
      } else if (--e.st <= 0) {
        e.state = 'walk';
      }
      e.vy = Math.min(MAX_FALL, e.vy + GRAV);
      if (moveX(e, e.vx) && e.state === 'charge') { e.state = 'rest'; e.st = 40; }
      moveY(e, e.vy);
    }
    if (e.y > H + 40) e.dead = true;
    // 体当たり
    if (!e.dead && p.inv <= 0 && R.overlap(shrink(e, 3), p) && !(p.act === 'move' && ['burst', 'dash'].includes(KIND(G.hero, 'move')))) {
      hurtPlayer(e.type === 'plush' && e.state === 'charge' ? 2 : 1, ec.x, true);
    }
  }
  const shrink = (o, n) => ({ x: o.x + n, y: o.y + n, w: o.w - n * 2, h: o.h - n * 2 });

  // ---------- 影の分身・ライバル ----------
  // 影の分身: 相棒の絵を影の紫に塗った分身。相棒と同じ技（連続攻撃・技・移動技、体力が半分を切ると必殺）を使う。
  // ライバル（rivalId）: シートの絵のままのキャラ。自分の技を使い、勝つと使えるようになる（2026-12-21 ユーザー決定）
  function startBoss(rivalId) {
    const at = L.bossAt;
    // 章の終わりのボス: 部屋の boss に書いたキャラ（mate なら相棒）の影
    const bc = (L.def && L.def.boss) || { mate: true, hp: 44 };
    const id = rivalId || (bc.mate ? mate() : bc.id);
    const hp = rivalId ? R.RIVAL_HP : bc.hp;
    L.boss = {
      id, x: at.x, y: at.y, w: 16, h: 44, vx: 0, vy: 0, facing: -1, onGround: false, hp, maxHp: hp, dead: false, deathT: 0,
      state: 'intro', st: 70, frame: 'idleA', flash: 0, combo: 0, hits: new Set(), raged: false, shots: 0,
      shadow: !rivalId, rival: !!rivalId, moves: 0,
    };
    $('#bossName').textContent = rivalId ? R.HEROES[id].name : '影の' + R.HEROES[id].name;
    $('#bossBar').hidden = false;
    S.sfx('boss');
  }

  function bossSet(b, state, st) { b.state = state; b.st = st; b.t = 0; b.hits = new Set(); }

  function updateBoss(b) {
    const p = L.player;
    if (b.flash > 0) b.flash--;
    if (b.dead) {
      b.deathT++;
      if (b.deathT % 6 === 0) burst(b.x + 8, b.y + 22, b.rival ? [FXC(b.id).fin[2], '#ffffff', '#fff1b8'] : ['#6a3f95', '#d9b8ff', '#2c1a45'], 4, 1.6, -0.05);
      b.vy = Math.min(MAX_FALL, b.vy + GRAV);
      moveY(b, b.vy);
      if (b.deathT === (b.rival ? 110 : 150)) { if (b.rival) rivalWon(b.id); else if (L.def.final) finishGame(); else chapterWon(); }
      return;
    }
    const fast = b.hp <= b.maxHp / 2 ? 0.7 : 1;
    const dx = (p.x + p.w / 2) - (b.x + b.w / 2);
    b.t = (b.t || 0) + 1;
    b.st--;
    const face = () => { b.facing = Math.sign(dx) || b.facing; };
    if (b.state === 'intro') {
      b.frame = b.st % 30 < 15 ? 'idleA' : 'idleB';
      face();
      if (b.st <= 0) bossSet(b, 'idle', 40);
    } else if (b.state === 'idle') {
      face();
      b.vx = Math.abs(dx) > 90 ? b.facing * 1.2 : Math.abs(dx) < 40 ? -b.facing * 0.8 : 0;
      b.frame = b.vx ? R.walkFrame(b.t * 1.5) : (b.t % 40 < 20 ? 'idleA' : 'idleB');
      if (b.st <= 0) {
        if (!b.raged && b.hp <= b.maxHp / 2) { b.raged = true; bossSet(b, 'special', 70); return; }
        const r = Math.random();
        b.moves++;
        // ライバルは、体力が半分を切ったあとも時々必殺を使う
        if (b.rival && b.raged && b.moves % 4 === 0) bossSet(b, 'special', 70);
        else if (r < 0.4) bossSet(b, 'approach', 60);
        else if (r < 0.7) bossSet(b, 'skill', KIND(b.id, 'skill') === 'chain' ? 44 : 60);
        else bossSet(b, 'leap', 30);
      }
    } else if (b.state === 'approach') {
      face();
      b.vx = b.facing * 2.2 / fast;
      b.frame = R.walkFrame(b.t * 2.4);
      if (Math.abs(dx) < 30 || b.st <= 0) { b.combo = 0; bossSet(b, 'combo', 0); b.vx = 0; }
    } else if (b.state === 'combo') {
      const c = CB(b.id)[b.combo];
      b.frame = c.frame;
      b.vx = b.t === 2 ? b.facing * 1.2 : b.vx * 0.8;
      if (b.t === c.act[0]) S.sfx('shadow');
      if (b.t >= c.act[0] && b.t <= c.act[1] && !b.hits.has(p) && R.overlap(R.hitBox(b, c.reach * 0.8, c.h, 4), p)) {
        b.hits.add(p);
        hurtPlayer(b.combo === 3 ? 2 : 1, b.x + b.w / 2, b.combo < 3);
      }
      if (b.t >= Math.round(c.dur * fast + 6)) {
        if (b.combo < 3) { b.combo++; b.t = 0; b.hits = new Set(); } else bossSet(b, 'idle', Math.round(70 * fast));
      }
    } else if (b.state === 'skill') {
      b.vx = 0;
      if (KIND(b.id, 'skill') === 'chain') {
        // 影のチェーンスラッシュ: 光って予告してから、前を鎖でなぎ払う
        b.frame = 'sk1';
        if (b.t === 1) face();
        if (b.t === 24) { L.fx.push({ kind: 'chain', owner: b, t: 0, life: CHAIN.t1 - CHAIN.t0 + 12, facing: b.facing, dark: true }); S.sfx('chain'); }
        const sw = chainSweep(b, b.t - 24);
        if (sw && !b.hits.has(p) && R.inSweep(p.x + p.w / 2, p.y + p.h / 2, sw.cx, sw.cy, CHAIN.rx + 8, CHAIN.ry + 20, CHAIN.a0, R.chainAngle(sw.a), b.facing)) { b.hits.add(p); hurtPlayer(2, b.x + b.w / 2, false); }
      } else {
        // 影のハートショット・ライバルの弾: 3 つ続けて撃つ
        b.frame = R.HEROES[b.id].skills.skill.frame;
        face();
        if (b.t === 14 || b.t === 30 || b.t === 46) {
          S.sfx('shot');
          const kind = b.shadow ? 'dark' : R.HEROES[b.id].shot;
          const sz = b.shadow ? 10 : 14;
          L.foes.push({ kind, x: b.x + (b.facing > 0 ? b.w : -sz), y: b.y + 12 + (b.t === 30 ? -14 : 0), w: sz, h: sz - 2, vx: b.facing * 2.8, vy: 0, life: 120, dmg: 1, t: 0 });
        }
      }
      if (b.st <= 0) bossSet(b, 'idle', Math.round(60 * fast));
    } else if (b.state === 'leap') {
      if (KIND(b.id, 'move') === 'dash') {
        // スズのキャットダッシュ: 身構えてから 2 回続けて駆け抜ける（2 回目はこちらへ向き直る）
        // リンは 1 回だけ突進する（chain が 1）
        const mv = R.HEROES[b.id].skills.move;
        const twice = (mv.chain || 1) >= 2;
        const run = (b.t >= 20 && b.t < 20 + DASH.dur + 2) || (twice && b.t >= 46 && b.t < 46 + DASH.dur + 2);
        if (b.t === 1 || b.t === 44) { face(); b.hits = new Set(); }
        b.frame = run ? mv.frame : 'run';
        if (b.t === 20 || (twice && b.t === 46)) S.sfx('step');
        if (run) {
          b.vx = b.facing * DASH.speed;
          if (b.t % 3 === 0) L.fx.push({ kind: 'after', id: b.id, frame: mv.frame, x: b.x + b.w / 2, y: b.y + b.h, facing: b.facing, t: 0, life: 10, shadow: b.shadow });
          if (!b.hits.has(p) && R.overlap(b, p)) { b.hits.add(p); hurtPlayer(2, b.x + b.w / 2, false); }
        } else b.vx *= 0.7;
        if (b.t >= (twice ? 46 : 20) + DASH.dur + 10) bossSet(b, 'idle', Math.round(60 * fast));
      } else if (KIND(b.id, 'move') === 'burst') {
        // 影のバーストステップ: 身を沈めてから部屋を横切る
        if (b.t === 1) face();
        if (b.t < 26) { b.frame = 'sk2'; b.vx = 0; if (b.t % 6 === 0) burst(b.x + 8, b.y + 40, ['#9a6cc8'], 2, 1); }
        if (b.t === 26) S.sfx('step');
        if (b.t >= 26) {
          const k = b.t - 26;
          b.vx = b.facing * BURST.speed * 1.1;
          b.vy = R.hopOffset((k + 1) / BURST.dur, BURST.height) - R.hopOffset(k / BURST.dur, BURST.height);
          b.frame = 'sk2';
          L.fx.push({ kind: 'trail', x: b.x + b.w / 2, y: b.y + b.h - 14, t: 0, life: 16, c1: '#6a3f95', c2: '#d9b8ff' });
          if (b.t % 3 === 0) L.fx.push({ kind: 'after', id: b.id, frame: 'sk2', x: b.x + b.w / 2, y: b.y + b.h, facing: b.facing, t: 0, life: 12, shadow: true });
          if (!b.hits.has(p) && R.overlap(b, p)) { b.hits.add(p); hurtPlayer(2, b.x + b.w / 2, false); }
          if (b.t >= 26 + BURST.dur || (b.facing > 0 ? b.x > L.w * T - T - b.w - 4 : b.x < T + 4)) bossSet(b, 'idle', Math.round(70 * fast));
        }
      } else {
        // 影のハートジャンプ・ライバルの跳び蹴り: 上から蹴りかかる
        if (b.t === 1) { face(); b.vy = -8.6; b.vx = Math.max(-3.6, Math.min(3.6, dx / 26)); b.onGround = false; S.sfx('leap'); }
        b.frame = R.HEROES[b.id].skills.move.frame;
        if (!b.hits.has(p) && R.overlap(R.hitBox(b, 22, 26, 12), p)) { b.hits.add(p); hurtPlayer(2, b.x + b.w / 2, false); }
        if (b.t > 6 && b.onGround) { shake(4); bossSet(b, 'idle', Math.round(60 * fast)); }
      }
    } else if (b.state === 'special' && b.rival) {
      rivalSpecial(b, p, face, fast);
    } else if (b.state === 'special') {
      b.vx = 0;
      b.frame = 'sk3';
      if (b.t % 3 === 0) burst(b.x + 8, b.y + 40, ['#6a3f95', '#d9b8ff'], 3, 1.4, -0.06);
      if (b.t === 40) {
        // 影の必殺: 床を走る衝撃の輪（跳んでかわす）
        S.sfx('special');
        shake(8);
        L.foes.push({ kind: 'wave', x: b.x - 6, y: H - 3 * T - 14, w: 12, h: 14, vx: -2.6, vy: 0, life: 140, dmg: 2 });
        L.foes.push({ kind: 'wave', x: b.x + b.w - 6, y: H - 3 * T - 14, w: 12, h: 14, vx: 2.6, vy: 0, life: 140, dmg: 2 });
      }
      if (b.st <= 0) bossSet(b, 'idle', 40);
    } else if (b.state === 'stagger') {
      b.frame = 'hurtS';
      b.vx *= 0.85;
      if (b.st <= 0) bossSet(b, 'idle', Math.round(36 * fast));
    }
    if (!(b.state === 'leap' && KIND(b.id, 'move') === 'burst' && b.t >= 26)) b.vy = Math.min(MAX_FALL, b.vy + GRAV);
    moveX(b, b.vx);
    moveY(b, b.vy);
    if (b.state === 'idle' && !b.onGround) b.frame = R.jumpFrame(b.vy);
    // 体に触れても痛い（攻撃のときより弱い）
    if (p.inv <= 0 && R.overlap(shrink(b, 4), p) && b.state !== 'stagger') hurtPlayer(1, b.x + b.w / 2, true);
  }

  // ライバルの必殺。光って予告してから出す（ギリギリでかわせるように）
  function rivalSpecial(b, p, face, fast) {
    const kind = KIND(b.id, 'special');
    const col = FXC(b.id).fin;
    b.frame = R.HEROES[b.id].skills.special.frame;
    if (b.t === 1) face();
    if (b.t < 24) { b.vx = 0; if (b.t % 4 === 0) burst(b.x + 8, b.y + 40, [col[2], col[1]], 2, 1.2, -0.06); }
    if (kind === 'field') {
      // キララ・スミレ: 星（スミレは墨）が 2 回に分けて降ってくる（すき間に立てばかわせる）。自分の体力も少し戻す
      if (b.t === 24 || b.t === 46) {
        S.sfx('special');
        const off = b.t === 24 ? 0 : 27;
        const shot = R.HEROES[b.id].shot;
        for (let x = T + 6 + off; x < L.w * T - T - 10; x += 54) L.foes.push({ kind: shot, x, y: -14, w: 14, h: 14, vx: 0, vy: 2.8, life: 160, dmg: 1, t: 0, fall: true });
        if (b.t === 24) { b.hp = Math.min(b.maxHp, b.hp + 3); pop('+3', b.x + 8, b.y - 6, col[1]); }
      }
      if (b.st <= 0) bossSet(b, 'idle', Math.round(50 * fast));
    } else if (kind === 'shadow') {
      // リン: 消えてプレイヤーの背後に回り込み、振り向きざまに斬る（現れた瞬間に離れればかわせる）
      b.vx = 0;
      if (b.t === 24) {
        L.fx.push({ kind: 'after', id: b.id, frame: 'sk2', x: b.x + b.w / 2, y: b.y + b.h, facing: b.facing, t: 0, life: 18 });
        const side = Math.sign((b.x + b.w / 2) - (p.x + p.w / 2)) || 1;
        b.x = Math.max(T + 2, Math.min(L.w * T - T - b.w - 2, p.x + p.w / 2 - side * (p.w / 2 + 12) - b.w / 2));
        b.facing = side;
        S.sfx('step');
        burst(b.x + b.w / 2, b.y + 22, ['#2a2a3a', '#6a6a88', '#ffffff'], 10, 2);
      }
      if (b.t === 34) { S.sfx('fin'); L.fx.push({ kind: 'fin_' + b.id, owner: b, t: 0, life: 14, facing: b.facing, reach: 54, h: 54 }); }
      if (b.t >= 34 && b.t <= 38 && !b.hits.has(p) && R.overlap(R.hitBox(b, 54, 54, 4), p)) { b.hits.add(p); hurtPlayer(2, b.x + b.w / 2, false); }
      if (b.st <= 0) bossSet(b, 'idle', Math.round(60 * fast));
    } else if (kind === 'flame') {
      // ホノカ: 前へ長い炎を吹く（炎は胸の高さなので、跳べばかわせる）
      b.vx = 0;
      if (b.t === 24) S.sfx('special');
      if (b.t >= 24 && b.t < 56) {
        flameBeam(b, 130, col);
        const box = b.facing > 0 ? { x: b.x + b.w, y: b.y + 12, w: 130, h: 22 } : { x: b.x - 130, y: b.y + 12, w: 130, h: 22 };
        if (!b.hits.has(p) && R.overlap(box, p)) { b.hits.add(p); hurtPlayer(2, b.x + b.w / 2, false); }
      }
      if (b.st <= 0) bossSet(b, 'idle', Math.round(60 * fast));
    } else if (kind === 'blast') {
      // ヒビキ・ケイ・アキラ・ハナ: 大きな弾が床をはって飛んでくる（低いので、跳べばかわせる）
      b.vx = 0;
      if (b.t === 24) {
        S.sfx('fin');
        const sp = R.HEROES[b.id].skills.special;
        L.foes.push({ kind: sp.shot, x: b.x + (b.facing > 0 ? b.w : -24), y: H - 3 * T - 28, w: 22, h: 26, vx: b.facing * 3, vy: 0, life: 150, dmg: 2, t: 0 });
      }
      if (b.st <= 0) bossSet(b, 'idle', Math.round(50 * fast));
    } else if (kind === 'charge') {
      // トウカ: 構えてから、紅い炎をまとってプレイヤーの方へ長く突進する（当たりは腰の高さまでなので、跳べばかわせる）
      if (b.t === 24) { face(); S.sfx('fin'); }
      const rush = b.t >= 24 && b.t < 48;
      b.vx = rush ? b.facing * 4.6 : 0;
      if (rush) {
        if (b.t % 2 === 0) L.fx.push({ kind: 'after', id: b.id, frame: 'sk2', x: b.x + b.w / 2, y: b.y + b.h, facing: b.facing, t: 0, life: 10, shadow: b.shadow });
        flameBeam(b, 36, col);
        const box = { x: b.facing > 0 ? b.x + b.w - 8 : b.x - 30, y: b.y + b.h - 30, w: 38, h: 30 };
        if (!b.hits.has(p) && R.overlap(box, p)) { b.hits.add(p); hurtPlayer(2, b.x + b.w / 2, false); }
      }
      if (b.st <= 0) bossSet(b, 'idle', Math.round(60 * fast));
    } else if (kind === 'bigchain') {
      // シズク: 大きな鎖で前を広くなぎ払う
      b.vx = 0;
      if (b.t === 24) { L.fx.push({ kind: 'chain', owner: b, t: 0, life: CHAIN.t1 - CHAIN.t0 + 12, facing: b.facing, scale: BIGCHAIN, colors: ['#ffd86a', '#fff4c4'], links: false }); S.sfx('chain'); }
      const sw = chainSweep(b, b.t - 24);
      if (sw && !b.hits.has(p) && R.inSweep(p.x + p.w / 2, p.y + p.h / 2, sw.cx, sw.cy, CHAIN.rx * BIGCHAIN + 8, CHAIN.ry * BIGCHAIN + 20, CHAIN.a0, R.chainAngle(sw.a), b.facing)) { b.hits.add(p); hurtPlayer(2, b.x + b.w / 2, false); }
      if (b.st <= 0) bossSet(b, 'idle', Math.round(60 * fast));
    } else if (kind === 'batwave') {
      // マオ: コウモリの群れが波打ちながら飛んでくる（高さがばらばらなので、すき間をくぐる）
      b.vx = 0;
      if (b.t >= 24 && b.t <= 56 && (b.t - 24) % 8 === 0) {
        const i = (b.t - 24) / 8;
        S.sfx('shot');
        const y = b.y + 4 + (i % 3) * 10;
        L.foes.push({ kind: 'batShot', x: b.x + (b.facing > 0 ? b.w : -18), y, baseY: y, amp: 10, ph: i * 1.3, w: 16, h: 10, vx: b.facing * 2.4, vy: 0, life: 150, dmg: 1, t: 0 });
      }
      if (b.st <= 0) bossSet(b, 'idle', Math.round(60 * fast));
    } else if (kind === 'claw') {
      // スズ: 身を沈めてから飛びかかり、大きな爪で 2 回引き裂く
      if (b.t === 24) { face(); b.vx = b.facing * 4.2; b.vy = -3.4; b.onGround = false; S.sfx('leap'); }
      if (b.t > 24) b.vx *= 0.96;
      if (b.t === 30 || b.t === 40) {
        b.hits = new Set();
        S.sfx('fin');
        L.fx.push({ kind: 'claw', owner: b, t: 0, life: 12, facing: b.facing, n: b.t === 30 ? 0 : 1, c1: col[2], c2: col[1] });
      }
      if ((b.t >= 30 && b.t <= 34) || (b.t >= 40 && b.t <= 44)) {
        const box = b.facing > 0 ? { x: b.x + b.w - 6, y: b.y - 10, w: 54, h: 54 } : { x: b.x + 6 - 54, y: b.y - 10, w: 54, h: 54 };
        if (!b.hits.has(p) && R.overlap(box, p)) { b.hits.add(p); hurtPlayer(2, b.x + b.w / 2, false); }
      }
      if (b.st <= 0) bossSet(b, 'idle', Math.round(60 * fast));
    }
  }

  function damageBoss(b, dmg, how) {
    if (b.dead || b.state === 'intro') return;
    b.hp = Math.max(0, b.hp - dmg);
    b.flash = 8;
    L.stop = 4;
    G.gauge = R.addGauge(G.gauge, 'hit');
    burst(b.x + 8, b.y + 20, ['#ffffff', '#d9b8ff', '#ff8fd0'], 8, 2.4);
    S.sfx('hit');
    if (b.hp <= 0) {
      b.dead = true;
      b.frame = b.rival ? 'stun' : 'ko';
      b.vx = 0;
      addScore(5000, b.x + 8, b.y - 8);
      S.stopMusic();
      S.sfx('clear');
      joy(L.player);
      return;
    }
    if ((how === 'fin' || how === 'special') && b.state !== 'special') bossSet(b, 'stagger', 26);
  }

  // ---------- 弾・拾い物・小物 ----------
  function updateShots() {
    for (const s of L.shots) {
      s.x += s.vx;
      s.t = (s.t || 0) + 1;
      if (s.amp) s.y = s.baseY + Math.sin(s.t * 0.22 + s.ph) * s.amp;
      s.life--;
      if (solidAt(Math.floor((s.x + s.w / 2) / T), Math.floor((s.y + s.h / 2) / T))) s.life = 0;
      const mul = L.player.over > 0 ? 2 : 1;
      if (s.pierce) {
        // バットウェーブ・タッセルピアース: 敵を突き抜け、1 匹に 1 回ずつ当たる
        for (const e of L.enemies) if (!e.dead && e.active && !s.hits.has(e) && R.overlap(s, e)) { s.hits.add(e); damageEnemy(e, s.dmg * mul, 1.6, s.facing, 'shot'); }
        if (L.boss && !L.boss.dead && !s.hits.has(L.boss) && R.overlap(s, L.boss)) { s.hits.add(L.boss); damageBoss(L.boss, s.dmg, 'shot'); }
      } else {
        const tgt = L.enemies.find((e) => !e.dead && e.active && R.overlap(s, e));
        if (tgt) { damageEnemy(tgt, s.dmg * mul, 1.6, s.facing, 'shot'); s.life = 0; }
        else if (L.boss && !L.boss.dead && R.overlap(s, L.boss)) { damageBoss(L.boss, s.dmg, 'shot'); s.life = 0; }
      }
      if (s.life <= 0) burst(s.x + 8, s.y + 7, [FXC(G.hero).fin[1], '#ffffff'], 5, 1.4);
    }
    L.shots = L.shots.filter((s) => s.life > 0);
    const p = L.player;
    for (const f of L.foes) {
      f.x += f.vx;
      f.t = (f.t || 0) + 1;
      if (f.amp) f.y = f.baseY + Math.sin(f.t * 0.2 + f.ph) * f.amp;
      else f.y += f.vy;
      f.life--;
      if (f.kind !== 'wave' && solidAt(Math.floor((f.x + f.w / 2) / T), Math.floor((f.y + f.h / 2) / T))) f.life = 0;
      if (f.kind === 'wave' && (f.x < T || f.x > L.w * T - T - f.w)) f.life = 0;
      if (L.field && f.kind !== 'wave' && Math.hypot(f.x + 5 - L.field.x, f.y + 5 - (L.field.y - 20)) < L.field.r) { f.life = 0; burst(f.x + 5, f.y + 5, ['#ffc4e6'], 4, 1); }
      // 攻撃で弾を打ち消せる
      if (p.act === 'atk' && f.kind !== 'wave') {
        const c = CB()[p.combo];
        if (c && p.actT >= c.act[0] && p.actT <= c.act[1] && R.overlap(R.hitBox(p, c.reach, c.h, 4), f)) { f.life = 0; burst(f.x + 5, f.y + 5, ['#ffffff'], 4, 1.2); }
      }
      if (f.life > 0 && R.overlap(f, shrink(p, 2))) { hurtPlayer(f.dmg, f.x + f.w / 2, true); if (f.kind !== 'wave') f.life = 0; }
    }
    L.foes = L.foes.filter((f) => f.life > 0);
  }

  function updateItems() {
    const p = L.player;
    for (const it of L.items) {
      if (it.drop) {
        it.vy = Math.min(MAX_FALL, (it.vy || 0) + GRAV);
        moveY(it, it.vy);
        if (it.onGround) it.drop = false;
      }
      if (it.got || !R.overlap(it, p)) continue;
      it.got = true;
      if (it.type === 'heart') {
        const h = hero();
        h.hp = Math.min(R.HEROES[G.hero].hp, h.hp + 2);
        S.sfx('heal');
        pop('+2', it.x + 8, it.y - 4, '#ffc4e6');
        burst(it.x + 8, it.y + 7, ['#ff8fc8', '#ffffff'], 10, 1.8);
      } else {
        G.shards++;
        G.gauge = R.addGauge(G.gauge, 'shard');
        addScore(20);
        S.sfx('shard');
        burst(it.x + 6, it.y + 7, ['#d8b8ff', '#ffffff'], 5, 1.2);
      }
      joy(p);
    }
    L.items = L.items.filter((i) => !i.got);
  }

  function updateField() {
    const f = L.field;
    if (!f) return;
    f.t++;
    // キララのスターフィールドは、キララの足もとについて動く
    if (f.follow) { f.x = center(L.player).x; f.y = L.player.y + L.player.h; }
    if (f.t % 4 === 0) burst(f.x + (Math.random() - 0.5) * f.r * 1.6, f.y - 2, [f.c2 || '#ffc4e6', f.c1 || '#ff8fd0'], 1, 0.6, -0.05);
    if (f.t % 30 === 0) {
      for (const e of L.enemies) if (!e.dead && e.active && Math.abs(center(e).x - f.x) < f.r && Math.abs(center(e).y - (f.y - 20)) < 50) damageEnemy(e, 1, 0.6, Math.sign(center(e).x - f.x) || 1, 'field');
      if (L.boss && !L.boss.dead && Math.abs(center(L.boss).x - f.x) < f.r && Math.abs(center(L.boss).y - (f.y - 20)) < 50) damageBoss(L.boss, 1, 'field');
    }
    const p = L.player;
    if (f.t % 90 === 45 && Math.abs(center(p).x - f.x) < f.r && Math.abs(p.y + p.h - f.y) < 40) {
      const h = hero();
      if (h.hp < R.HEROES[G.hero].hp) { h.hp++; pop('+1', p.x + 8, p.y - 4, '#ffc4e6'); S.sfx('heal'); }
    }
    if (f.t >= f.life) L.field = null;
  }

  function updateParts() {
    for (const q of L.parts) {
      q.x += q.vx;
      q.y += q.vy;
      q.vy += q.grav;
      q.life--;
    }
    L.parts = L.parts.filter((q) => q.life > 0);
    for (const q of L.pops) { q.y -= 0.5; q.t--; }
    L.pops = L.pops.filter((q) => q.t > 0);
    for (const f of L.fx) f.t++;
    L.fx = L.fx.filter((f) => f.t < f.life);
  }

  function updateCamera(snap) {
    if (L.room) { L.camX = 0; return; }
    const p = L.player;
    const target = p.x + p.w / 2 - W * 0.42 + p.facing * 22;
    const max = L.w * T - W;
    const want = Math.max(0, Math.min(max, target));
    L.camX = snap ? want : L.camX + (want - L.camX) * 0.12;
  }

  function checkDecor() {
    const p = L.player;
    for (const d of L.decor) {
      const box = { x: d.x - 4, y: d.y - 40, w: T + 8, h: 58 };
      if (!R.overlap(box, p)) continue;
      if (d.type === 'lamp' && !d.lit) {
        d.lit = true;
        G.cp = { stage: G.stage, x: d.x, y: d.y + T - 44 };
        S.sfx('lamp');
        burst(d.x + 9, d.y - 28, ['#fff1b8', '#ffd27a'], 12, 1.8);
        // 倒れていた相棒が戻ってくる
        const other = mate();
        if (G.party[other].hp <= 0) { G.party[other].hp = 2; pop(R.HEROES[other].name + ' 復活', d.x + 9, d.y - 46, '#fff1b8'); }
        joy(p);
      } else if (d.type === 'sign' && !L.signsSeen.has(d)) {
        L.signsSeen.add(d);
        showHint(LV.HINTS[d.hint] || '');
        clearTimeout(hintTimer);
        hintTimer = setTimeout(hideHint, 4200);
      } else if (d.type === 'gate' && mode === 'play') {
        reachGoal();
      } else if (d.type === 'door' && mode === 'play') {
        enterRoom();
      }
    }
  }
  let hintTimer = 0;

  // ---------- 進行 ----------
  function updatePlay() {
    if (L.stop > 0) { L.stop--; return; } // 当たった瞬間のわずかな止め
    const p = L.player;
    stepPlayer(p);
    if (mode !== 'play') return;
    for (const e of L.enemies) if (!e.dead) updateEnemy(e);
    L.enemies = L.enemies.filter((e) => !e.dead);
    if (L.boss) updateBoss(L.boss);
    updateShots();
    updateItems();
    updateField();
    updateParts();
    checkDecor();
    updateCamera(false);
  }

  function updateDying() {
    L.deathT++;
    updateParts();
    if (L.deathT === 120) gameOver();
  }

  function reachGoal() {
    mode = 'clear';
    L.clearT = 0;
    const p = L.player;
    p.act = null;
    p.vx = 0;
    S.stopMusic();
    S.sfx('clear');
    addScore(1000 + hero().hp * 100);
    SAVE.reached = Math.max(SAVE.reached, Math.min(G.stage + 1, STAGES.length - 1));
    recordBest();
    showBanner(STAGES[G.stage].name, 'クリア');
    showClearCard();
  }
  // 章の終わりのボスを倒した: ボスを倒したあとの会話を見せてから、ステージのクリアと同じように次の章へ進む
  function chapterWon() {
    const key = L.def.after;
    if (!noStory && key && LV.STORY[key]) showStory(key, reachGoal);
    else reachGoal();
  }
  // クリアしたキャラの、シート左の大きな立ち絵（上下 2 枚のどちらか）とひとこと（2026-12-21 ユーザー決定）
  // id と line を渡すと、そのキャラとひとことで出す（ライバルが仲間になったとき）
  function showClearCard(id = G.hero, line) {
    const pick = R.pickClear(id, Math.random());
    const card = $('#clearCard');
    const art = $('#clearArt');
    art.src = 'assets/heroes/' + id + '-clear' + pick.art + '.png';
    art.alt = R.HEROES[id].name + 'の立ち絵';
    $('#clearName').textContent = R.HEROES[id].name;
    $('#clearLine').textContent = line || pick.line;
    card.dataset.hero = id;
    card.hidden = false;
    card.classList.remove('show');
    void card.offsetWidth;
    card.classList.add('show');
  }
  function hideClearCard() { $('#clearCard').hidden = true; }
  function updateClear() {
    L.clearT++;
    const p = L.player;
    p.vy = Math.min(MAX_FALL, p.vy + GRAV);
    moveY(p, p.vy);
    updateParts();
    // 立ち絵とひとことを読めるように少し長く見せる。1 秒たてば、跳ぶか攻撃で先へ進める
    if (L.clearT === 240 || (L.clearT > 60 && (pressed.jump || pressed.attack))) {
      hideClearCard();
      G.stage++;
      G.cp = { stage: G.stage };
      startStage();
    }
  }

  // ライバルに勝った: 仲間に加え、そのキャラの大きな立ち絵とひとことを出す
  function rivalWon(id) {
    mode = 'joined';
    L.clearT = 0;
    L.player.act = null;
    L.player.vx = 0;
    if (!SAVE.unlocked.includes(id)) SAVE.unlocked.push(id);
    recordBest();
    showBanner(R.HEROES[id].name + 'が仲間になった', 'タイトルでチームに入れられます');
    showClearCard(id, R.JOIN_LINES[id]);
  }
  function updateJoined() {
    L.clearT++;
    const p = L.player;
    p.vy = Math.min(MAX_FALL, p.vy + GRAV);
    moveY(p, p.vy);
    updateParts();
    if (L.clearT === 300 || (L.clearT > 60 && (pressed.jump || pressed.attack))) {
      hideClearCard();
      toTitle();
    }
  }

  function enterRoom() {
    mode = 'door';
    L.fade = 0;
    S.stopMusic();
  }
  function updateDoor() {
    L.fade = Math.min(1, L.fade + 0.03);
    updateParts();
    if (L.fade >= 1) {
      G.cp = { stage: G.stage, room: true };
      startStage();
    }
  }

  // ---------- 物語の会話 ----------
  // 2026-12-23 ユーザー決定「ストーリー・RPG系としたい」。章の始めとボスのあとに、チームの 2 人の会話を 1 行ずつ出す。
  // 跳ぶか攻撃、または「つぎへ」で進む。会話の間はゲームを止める
  let story = null;
  // 動作確認用（?debug の begin）では、会話を飛ばせる
  let noStory = false;
  function showStory(key, done) {
    story = { lines: LV.STORY[key], i: 0, t: 0, done, back: mode };
    mode = 'story';
    G.seen.add(key);
    S.stopMusic();
    $('#story').hidden = false;
    showStoryLine();
  }
  function showStoryLine() {
    const ln = story.lines[story.i];
    const id = ln.who === 'mate' ? mate() : G.hero;
    $('#storyFace').dataset.hero = id;
    $('#storyName').textContent = R.HEROES[id].name;
    $('#storyText').textContent = ln.text;
    story.t = 0;
  }
  function nextStoryLine() {
    if (!story || story.t < 12) return;
    story.i++;
    if (story.i < story.lines.length) { showStoryLine(); return; }
    const done = story.done;
    story = null;
    $('#story').hidden = true;
    done();
  }
  function updateStory() {
    story.t++;
    updateParts();
    if (pressed.jump || pressed.attack) nextStoryLine();
  }

  function startStage() {
    hideClearCard();
    const def = STAGES[G.stage];
    const cp0 = G.cp || { stage: G.stage };
    // 章の始め（その章の最初から始めたとき）は、先に会話を見せる
    if (!noStory && !G.rival && !cp0.room && cp0.x === undefined && def.story && !G.seen.has(def.story) && LV.STORY[def.story]) {
      L = loadLevel(G.stage, false);
      L.player = makePlayer(L.start.x, L.start.y);
      updateCamera(true);
      showStory(def.story, startStage);
      return;
    }
    const cp = G.cp || { stage: G.stage };
    L = loadLevel(G.stage, !!cp.room);
    const p = makePlayer(L.start.x, L.start.y);
    if (cp.x !== undefined && !cp.room) {
      p.x = cp.x + 1;
      p.y = cp.y;
      for (const d of L.decor) if (d.type === 'lamp' && d.x === cp.x) d.lit = true;
    }
    L.player = p;
    updateCamera(true);
    mode = 'intro';
    introT = 100;
    if (G.rival) {
      showBanner('ライバル戦', R.HEROES[G.rival].name + 'があらわれた');
      startBoss(G.rival);
    } else if (L.room) {
      startBoss();
      showBanner(L.def.name, $('#bossName').textContent + 'があらわれた');
    } else {
      $('#bossBar').hidden = true;
      showBanner(STAGES[G.stage].name, STAGES[G.stage].no);
    }
  }

  // team は [先に出るキャラ, 相棒]。rival を渡すと、塔のてっぺんの部屋でそのライバルと戦う
  function newRun(stage, team, rival = null) {
    G = {
      stage, team: team.slice(), hero: team[0], start: team[0], score: 0, banked: 0, seen: new Set(), shards: 0, gauge: 0, rival,
      cp: rival ? { stage, room: true } : { stage },
      party: { [team[0]]: { hp: R.HEROES[team[0]].hp }, [team[1]]: { hp: R.HEROES[team[1]].hp } },
    };
    startStage();
  }

  // 得点を記録し、まだためていない分をポイントに足す（2026-12-23 ユーザー決定「ポイントは加算で」）。
  // ステージのクリア・ゲームオーバー・エンディング・タイトルへ戻るときに呼ぶ。途中でやめても、それまでの分はたまる
  function recordBest() {
    if (G && G.score > SAVE.best) SAVE.best = G.score;
    if (G) {
      SAVE.points = Math.min(R.POINTS_MAX, SAVE.points + G.score - G.banked);
      G.banked = G.score;
    }
    save();
  }
  function gameOver() {
    mode = 'over';
    recordBest();
    $('#overScore').textContent = G.score.toLocaleString('ja-JP');
    $('#retryLabel').textContent = G.rival ? R.HEROES[G.rival].name + 'とのライバル戦' : G.cp.room ? STAGES[G.stage].room.name : (G.cp.x !== undefined ? '月の灯' : STAGES[G.stage].no + 'の最初');
    showOverlay('over');
  }
  function retry() {
    hideOverlays();
    for (const id of G.team) G.party[id].hp = R.HEROES[id].hp;
    G.gauge = 0;
    if (G.party[G.hero].hp <= 0) G.hero = G.start;
    startStage();
  }
  function finishGame() {
    mode = 'ending';
    SAVE.cleared = true;
    recordBest();
    L.player.act = null;
    $('#endScore').textContent = G.score.toLocaleString('ja-JP');
    document.querySelectorAll('.end-face').forEach((el, i) => { el.dataset.hero = G.team[i]; });
    showOverlay('ending');
  }

  // ---------- 画面の部品 ----------
  const overlays = ['loading', 'title', 'rivals', 'chars', 'howto', 'pause', 'over', 'ending'];
  function showOverlay(name) {
    for (const o of overlays) $('#' + o).hidden = o !== name;
    hideBanner();
    hideHint();
    document.body.classList.toggle('in-menu', !!name);
    const first = name && $('#' + name + ' button:not([hidden])');
    // 合言葉の入力画面（gate.js）が出ている間は、入力欄から選択を動かさない
    if (first && !document.getElementById('gate')) first.focus({ preventScroll: true });
  }
  function hideOverlays() {
    for (const o of overlays) $('#' + o).hidden = true;
    document.body.classList.remove('in-menu');
  }

  function showBanner(big, small) {
    const b = $('#banner');
    $('#bannerBig').textContent = big;
    $('#bannerSmall').textContent = small;
    b.hidden = false;
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }
  function hideBanner() { $('#banner').hidden = true; }
  function showHint(text) {
    const h = $('#hint');
    h.textContent = text;
    h.classList.add('show');
  }
  function hideHint() { $('#hint').classList.remove('show'); }

  const hudCache = {};
  function setText(id, v) {
    const s = String(v);
    if (hudCache[id] === s) return;
    hudCache[id] = s;
    $('#' + id).textContent = s;
  }
  function setStyle(key, el, prop, v) {
    if (hudCache[key] === v) return;
    hudCache[key] = v;
    el.style.setProperty(prop, v);
  }
  // 立ち絵（会話用）を選ぶ。HE.TALK の並びが画像の並び
  function talkPos(face) { return (HE.TALK.indexOf(face) * 100 / (HE.TALK.length - 1)).toFixed(4) + '%'; }
  function updateHud() {
    if (!G || !L || !L.player) return;
    const p = L.player;
    const id = G.hero;
    const other = mate(id);
    const h = G.party[id];
    const max = R.HEROES[id].hp;
    const face = R.pickFace({ hp: h.hp, maxHp: max, down: mode === 'dying' || mode === 'over', hurtT: p.hurtT, skillT: p.skillT, joyT: p.joyT, joyKind: p.joyKind, idleT: p.idleT });
    const talk = $('#talk');
    if (hudCache.hero !== id) {
      hudCache.hero = id;
      talk.dataset.hero = id;
      $('#mate').dataset.hero = other;
      setText('hudName', R.HEROES[id].name);
      for (const k of ['skill', 'move', 'special']) {
        const b = document.querySelector('[data-act=' + k + ']');
        b.setAttribute('aria-label', R.HEROES[id].skills[k].name);
      }
    }
    setStyle('face', talk, '--x', talkPos(face));
    talk.setAttribute('aria-label', R.HEROES[id].name + '（' + faceLabel[face] + '）');
    const hpKey = id + h.hp;
    if (hudCache.hp !== hpKey) {
      hudCache.hp = hpKey;
      document.querySelectorAll('#hudHp i').forEach((el, i) => el.classList.toggle('on', i < h.hp));
      $('#hudHp').setAttribute('aria-label', '体力 ' + h.hp + ' / ' + max);
    }
    const oh = G.party[other].hp;
    const mateFace = oh <= 0 ? 'cry' : 'normal';
    setStyle('mface', $('#mate'), '--x', talkPos(mateFace));
    setStyle('mhp', $('#mate'), '--hp', (oh / R.HEROES[other].hp).toFixed(2));
    $('#mate').classList.toggle('down', oh <= 0);
    setStyle('gauge', $('#gauge'), '--v', (G.gauge / R.GAUGE_MAX).toFixed(3));
    const full = G.gauge >= R.GAUGE_MAX;
    if (hudCache.full !== full) {
      hudCache.full = full;
      $('#gauge').classList.toggle('full', full);
      document.querySelector('[data-act=special]').classList.toggle('ready', full);
    }
    setText('hudStage', G.rival ? 'ライバル戦' : L.room ? L.def.name : STAGES[G.stage].no + ' ' + STAGES[G.stage].name);
    setText('hudScore', G.score.toLocaleString('ja-JP'));
    setText('hudShards', G.shards);
    // 技のボタンに、使えるまでの残りを出す
    const cds = { skill: p.cd.skill / R.HEROES[id].skills.skill.cd, move: p.cd.move / R.HEROES[id].skills.move.cd, swap: p.swapCd / 50 };
    for (const [k, v] of Object.entries(cds)) setStyle('cd' + k, document.querySelector('[data-act=' + k + ']'), '--cd', Math.max(0, v).toFixed(2));
    if (L.boss) {
      const v = Math.max(0, L.boss.hp / L.boss.maxHp).toFixed(3);
      setStyle('boss', $('#bossFill'), '--hp', v);
    }
  }
  const faceLabel = { normal: '通常', smile: 'にっこり', surprise: '驚き', fired: 'やる気', think: '考え中', trouble: '困り', cry: '泣き', wink: 'ウィンク' };

  function togglePause() {
    if (mode === 'play') {
      mode = 'pause';
      S.stopMusic();
      showOverlay('pause');
    } else if (mode === 'pause') {
      resume();
    }
  }
  function resume() {
    if (mode !== 'pause') return;
    hideOverlays();
    mode = 'play';
    S.music(L.room ? 'boss' : L.def.music);
  }

  function toTitle() {
    S.stopMusic();
    if (G) recordBest();
    G = null;
    hideClearCard();
    L = loadLevel(0);
    L.player = null;
    mode = 'title';
    $('#bossBar').hidden = true;
    document.body.classList.remove('playing');
    refreshTitle();
    showOverlay('title');
  }

  // キャラ紹介（2026-12-22 ユーザー決定「キャラ立ち絵・全身紹介ができるようにしたい」）。
  // まだ仲間になっていないライバルも紹介する（勝つと仲間になることを書き添える）
  const SLOT_LABEL = { skill: '技', move: '駆', special: '必' };
  let charId = 'tsubaki';
  function buildCharTabs() {
    const box = $('#charTabs');
    for (const id of R.ROSTER) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'char-tab';
      b.dataset.char = id;
      b.setAttribute('aria-label', R.HEROES[id].name);
      const face = document.createElement('span');
      face.className = 'pick-face';
      face.dataset.hero = id;
      b.append(face);
      b.addEventListener('click', () => { S.sfx('swap'); showChar(id, 2); });
      box.append(b);
    }
    for (const b of document.querySelectorAll('.char-sw')) b.addEventListener('click', () => { S.sfx('swap'); showChar(charId, Number(b.dataset.art)); });
  }
  function showChar(id, art) {
    charId = id;
    const h = R.HEROES[id];
    for (const b of document.querySelectorAll('.char-tab')) b.setAttribute('aria-pressed', String(b.dataset.char === id));
    for (const b of document.querySelectorAll('.char-sw')) b.setAttribute('aria-pressed', String(Number(b.dataset.art) === art));
    const img = $('#charArt');
    img.src = R.artFile(id, art);
    img.alt = h.name + 'の' + (art === 2 ? '全身' : '上半身');
    // data-hero は立ち絵の背景を付ける印（style.css）なので、カードには別の名前で付ける
    $('#charCard').dataset.char = id;
    $('#charName').textContent = h.name;
    $('#charWeapon').textContent = h.weapon;
    $('#charStyle').textContent = h.style;
    $('#charLock').hidden = !R.RIVALS.includes(id) || SAVE.unlocked.includes(id);
    $('#charLock').textContent = R.priceOf(id).toLocaleString('ja-JP') + ' ポイントで仲間になります（タイトルの札を押す）';
    const dl = $('#charSkills');
    dl.textContent = '';
    for (const slot of ['skill', 'move', 'special']) {
      const sk = h.skills[slot];
      const dt = document.createElement('dt');
      dt.textContent = SLOT_LABEL[slot];
      const dd = document.createElement('dd');
      const b = document.createElement('b');
      b.textContent = sk.name;
      dd.append(b, document.createElement('br'), sk.note);
      dl.append(dt, dd);
    }
    const ul = $('#charTraits');
    ul.textContent = '';
    for (const t of h.traits) {
      const li = document.createElement('li');
      li.textContent = t;
      ul.append(li);
    }
    const faces = $('#charFaces');
    faces.textContent = '';
    HE.TALK.forEach((f, i) => {
      const sp = document.createElement('span');
      sp.className = 'pick-face';
      sp.dataset.hero = id;
      sp.style.setProperty('--x', (i * 100 / (HE.TALK.length - 1)).toFixed(4) + '%');
      sp.setAttribute('role', 'img');
      sp.setAttribute('aria-label', faceLabel[f]);
      faces.append(sp);
    });
  }

  // タイトル: 使えるキャラからチームの 2 人を選ぶ。押したキャラが先に出て、それまで先だったキャラが相棒になる
  function refreshTitle() {
    pickTeam = R.validTeam(pickTeam, SAVE.unlocked);
    const ok = R.usable(SAVE.unlocked);
    // まだ仲間でない子も札を出し、ポイントの値段を書く（押すと解放できる）
    for (const b of document.querySelectorAll('[data-hero-pick]')) {
      const id = b.dataset.heroPick;
      const open = ok.includes(id);
      b.hidden = false;
      b.classList.toggle('locked', !open);
      b.classList.toggle('buying', id === buying);
      b.setAttribute('aria-pressed', String(id === pickTeam[0]));
      b.classList.toggle('is-mate', id === pickTeam[1]);
      b.querySelector('.pick-role').textContent = !open ? R.priceOf(id).toLocaleString('ja-JP') + 'P' : id === pickTeam[0] ? '先に出る' : id === pickTeam[1] ? '相棒' : '';
    }
    $('#picks').classList.add('many', 'crowd');
    $('#teamLine').textContent = teamNote || R.HEROES[pickTeam[0]].name + 'が先に出て、' + R.HEROES[pickTeam[1]].name + 'が相棒';
    teamNote = '';
    $('#titlePoints').textContent = SAVE.points.toLocaleString('ja-JP');
    $('#rivalCount').textContent = SAVE.unlocked.length + ' / ' + R.RIVALS.length;
    for (const b of document.querySelectorAll('[data-rival]')) {
      const won = SAVE.unlocked.includes(b.dataset.rival);
      b.classList.toggle('won', won);
      b.querySelector('.rival-state').textContent = won ? '仲間になった' : '勝つと仲間になる';
    }
    const cont = $('#btnCont');
    cont.hidden = SAVE.reached <= 0;
    $('#contLabel').textContent = STAGES[SAVE.reached].no + ' ' + STAGES[SAVE.reached].name;
    $('#titleCleared').hidden = !SAVE.cleared;
  }
  // まだ仲間でない子の札を押したとき: 1 回目は値段を見せ、もう一度押すとポイントで解放する（押しまちがいでポイントを使わないように）
  let buying = null;
  let teamNote = '';
  function tapPick(id) {
    if (R.usable(SAVE.unlocked).includes(id)) {
      buying = null;
      pickTeam = R.pickTeam(pickTeam, id, SAVE.unlocked);
      refreshTitle();
      return;
    }
    const name = R.HEROES[id].name;
    const price = R.priceOf(id);
    if (SAVE.points < price) {
      buying = null;
      teamNote = name + 'の解放には ' + price.toLocaleString('ja-JP') + ' ポイント（あと ' + (price - SAVE.points).toLocaleString('ja-JP') + '）';
    } else if (buying !== id) {
      buying = id;
      teamNote = 'もう一度押すと、' + price.toLocaleString('ja-JP') + ' ポイントで' + name + 'が仲間になります';
    } else {
      const r = R.buy(SAVE, id);
      buying = null;
      if (r.ok) {
        SAVE = r.save;
        pickTeam = R.pickTeam(pickTeam, id, SAVE.unlocked);
        save();
        S.sfx('clear');
        teamNote = name + 'が仲間になった！';
      }
    }
    refreshTitle();
  }

  function begin(stage) {
    S.init();
    S.setMuted(SAVE.muted);
    SAVE.team = pickTeam.slice();
    save();
    hideOverlays();
    document.body.classList.add('playing');
    newRun(stage, pickTeam);
  }
  function beginRival(id) {
    S.init();
    S.setMuted(SAVE.muted);
    SAVE.team = pickTeam.slice();
    save();
    hideOverlays();
    document.body.classList.add('playing');
    newRun(2, pickTeam, id);
  }

  // ---------- 描画 ----------
  function drawTiles(cam) {
    const x0 = Math.max(0, Math.floor(cam / T));
    const x1 = Math.min(L.w - 1, x0 + Math.ceil(W / T) + 1);
    for (let y = 0; y < ROWS; y++) {
      for (let x = x0; x <= x1; x++) {
        const ch = L.tiles[y][x];
        if (ch === '.') continue;
        let key = ch;
        if (ch === '#' || ch === '=') key = y > 0 && L.tiles[y - 1][x] === ch ? ch : ch + 'top';
        const img = L.img[key];
        if (img) g.drawImage(img, x * T - cam, y * T);
      }
    }
  }

  function enemyFrame(e) {
    if (e.type === 'slime') return e.onGround ? (e.cd < 12 ? 1 : 0) : 2;
    if (e.type === 'bat') return Math.floor(e.t / 6) % 2;
    if (e.type === 'ghost') return Math.floor(e.t / 20) % 2;
    if (e.type === 'plush') return e.state === 'charge' ? 2 : e.state === 'wind' ? (e.t % 4 < 2 ? 0 : 1) : Math.floor(e.t / 12) % 2;
    return 0;
  }
  function drawEnemy(e, cam) {
    const spr = A.SPR[e.type];
    const f = spr[enemyFrame(e)];
    const x = Math.round(e.x + e.w / 2 - f.w / 2 - cam);
    const y = Math.round(e.y + e.h - f.h + (e.type === 'slime' ? 2 : e.type === 'plush' ? 2 : 0));
    if (e.flash > 0 && e.flash % 4 < 2) g.globalAlpha = 0.45;
    g.drawImage(e.facing > 0 ? f.r : f.l, x, y);
    g.globalAlpha = 1;
    if (e.type === 'plush' && e.state === 'wind') {
      g.fillStyle = '#ff5470';
      g.fillRect(x + f.w / 2 - 1, y - 8, 2, 5);
      g.fillRect(x + f.w / 2 - 1, y - 2, 2, 2);
    }
  }

  function heroFrame(p) {
    const id = G.hero;
    if (mode === 'dying') return 'ko';
    if (mode === 'clear' || mode === 'joined') return L.clearT > 30 ? 'joy' : 'front';
    if (mode === 'ending') return 'win';
    if (p.act === 'hurt') return p.hurtBig ? 'hurtL' : 'hurtS';
    if (p.act === 'atk') return p.airAtk ? 'atk2' : CB()[p.combo].frame;
    if (p.act === 'skill') return R.HEROES[id].skills.skill.frame;
    if (p.act === 'move') return R.HEROES[id].skills.move.frame;
    if (p.act === 'special') return R.HEROES[id].skills.special.frame;
    if (!p.onGround) return R.jumpFrame(p.vy);
    if (Math.abs(p.vx) > 0.3) return R.walkFrame(p.dist);
    // 歩きも跳びもしていない待機中は、正面を向く（2026-12-23 ユーザー決定「待機状態の時には、キャラは正面向かせたまま」）
    return 'front';
  }

  function drawFx(cam) {
    for (const f of L.fx) {
      if (f.kind === 'after') {
        A.drawHero(g, f.id, f.frame, f.x - cam, f.y, f.facing, 0.4 * (1 - f.t / f.life), true);
      } else if (f.kind === 'ko') {
        A.drawHero(g, f.id, 'ko', f.x - cam, f.y, f.facing, Math.min(1, (f.life - f.t) / 30));
      } else if (f.kind === 'chain') {
        drawChain(f, cam);
      } else if (f.kind === 'trail') {
        // バーストステップの光の尾（通った弧に点を残す）
        const k = 1 - f.t / f.life;
        const r = Math.max(1, Math.round(3 * k));
        g.globalAlpha = k;
        g.fillStyle = f.c1;
        g.fillRect(Math.round(f.x - cam) - r, Math.round(f.y) - r, r * 2, r * 2);
        g.fillStyle = f.c2;
        g.fillRect(Math.round(f.x - cam) - 1, Math.round(f.y) - 1, 2, 2);
        g.globalAlpha = 1;
      } else if (f.kind === 'vortex') {
        drawVortex(f, cam);
      } else if (f.kind === 'claw') {
        drawClaw(f, cam);
      } else if (f.kind === 'airjump') {
        // 2 段ジャンプの足場: 横長の楕円の輪が広がって消える
        const k = f.t / f.life;
        const rx = 6 + k * 16;
        const ry = 2 + k * 4;
        g.globalAlpha = 1 - k;
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          g.fillStyle = i % 2 ? '#ffd6dd' : '#ff5470';
          g.fillRect(Math.round(f.x - cam + Math.cos(a) * rx) - 1, Math.round(f.y + 2 + f.t * 0.6 + Math.sin(a) * ry) - 1, 2, 2);
        }
        g.globalAlpha = 1;
      } else if (f.kind === 'ring') {
        const r = 8 + f.t * 4.4;
        g.globalAlpha = 1 - f.t / f.life;
        g.strokeStyle = f.color;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(Math.round(f.x - cam), Math.round(f.y), r, 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = 1;
      } else {
        // 太刀筋
        const o = f.owner;
        const s = A.SPR[f.kind][0];
        const edge = f.facing > 0 ? o.x + o.w - 8 + f.reach : o.x + 8 - f.reach;
        const x = f.facing > 0 ? edge - s.w : edge;
        g.globalAlpha = 1 - f.t / f.life * 0.6;
        g.drawImage(f.facing > 0 ? s.r : s.l, Math.round(x - cam), Math.round(o.y + o.h - f.h / 2 - s.h / 2 - 2));
        g.globalAlpha = 1;
      }
    }
  }

  // チェーンスラッシュ: 肩から鎖の先までの鎖と、先が通った楕円の弧の光
  function drawChain(f, cam) {
    const o = f.owner;
    const sw = chainSweep(o, f.t);
    const last = sw || chainSweep(o, CHAIN.t1 - CHAIN.t0);
    const fade = sw ? 1 : Math.max(0, 1 - (f.t - (CHAIN.t1 - CHAIN.t0 + 2)) / 10);
    const c1 = f.colors ? f.colors[0] : f.dark ? '#6a3f95' : '#ff5470';
    const c2 = f.colors ? f.colors[1] : f.dark ? '#d9b8ff' : '#ffd6dd';
    const rx = CHAIN.rx * (f.scale || 1);
    const ry = CHAIN.ry * (f.scale || 1);
    // 当たる面: 肩から弧までの扇（鎖の先が前へ来たら、前の足もとまで）をうすく塗る
    const aEnd = R.chainAngle(last.a);
    g.save();
    g.beginPath();
    g.rect(0, 0, W, Math.round(o.y + o.h + 3)); // 地面の中までは塗らない
    g.clip();
    g.globalAlpha = fade * 0.22;
    g.fillStyle = c1;
    g.beginPath();
    g.moveTo(Math.round(last.cx - cam), Math.round(last.cy));
    for (let i = 0; i <= 24; i++) {
      const q = R.ellipsePoint(last.cx, last.cy, rx, ry, CHAIN.a0 + ((aEnd - CHAIN.a0) * i) / 24, f.facing);
      g.lineTo(Math.round(q.x - cam), Math.round(q.y));
    }
    g.closePath();
    g.fill();
    g.restore();
    // 弧の光: 振り始めから今の角度まで、楕円の上に点を並べる（古い所ほど細く薄く）
    const steps = 26;
    for (let i = 0; i <= steps; i++) {
      const a = CHAIN.a0 + ((last.a - CHAIN.a0) * i) / steps;
      const q = R.ellipsePoint(last.cx, last.cy, rx, ry, a, f.facing);
      const k = i / steps;
      const r = 1 + Math.round(2 * k);
      g.globalAlpha = fade * (0.25 + 0.75 * k);
      g.fillStyle = c1;
      g.fillRect(Math.round(q.x - cam) - r, Math.round(q.y) - r, r * 2, r * 2);
      if (k > 0.5) {
        g.fillStyle = c2;
        g.fillRect(Math.round(q.x - cam) - 1, Math.round(q.y) - 1, 2, 1);
      }
    }
    g.globalAlpha = 1;
    if (!sw) return;
    // 鎖: 肩から先まで、外側へ少したわませて輪を並べる
    const tip = R.ellipsePoint(sw.cx, sw.cy, rx, ry, sw.a, f.facing);
    const dx = tip.x - sw.cx;
    const dy = tip.y - sw.cy;
    const len = Math.hypot(dx, dy) || 1;
    const n = f.links === false ? 0 : Math.max(2, Math.floor(len / 6));
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      const bow = Math.sin(k * Math.PI) * 7;
      const x = sw.cx + dx * k + (-dy / len) * bow * f.facing;
      const y = sw.cy + dy * k + (dx / len) * bow * f.facing;
      A.drawSpr(g, f.dark ? A.SPR.dark : A.SPR.link, 0, Math.round(x - cam) - 3, Math.round(y) - 2);
    }
    g.fillStyle = c2;
    g.fillRect(Math.round(tip.x - cam) - 2, Math.round(tip.y) - 2, 4, 4);
  }

  // ギガキャットクロー: 斜めの 3 本の爪あと。n で向きを変える
  function drawClaw(f, cam) {
    const o = f.owner;
    const k = f.t / f.life;
    const x0 = o.x + o.w / 2 + f.facing * 14;
    const y0 = o.y - 14;
    const len = 58;
    g.globalAlpha = 1 - k * 0.8;
    for (let j = 0; j < 3; j++) {
      const ox = f.facing * (10 + j * 12);
      const down = f.n % 2 === 0;
      for (let i = 0; i <= 14; i++) {
        const t = i / 14;
        if (t > 0.35 + k * 1.3) break;
        const x = x0 + ox + f.facing * t * 26;
        const y = y0 + (down ? t : 1 - t) * len + Math.sin(t * Math.PI) * 4;
        const r = Math.max(1, Math.round(3 * Math.sin(t * Math.PI)));
        g.fillStyle = f.c1;
        g.fillRect(Math.round(x - cam) - r, Math.round(y) - r, r * 2, r * 2);
        g.fillStyle = f.c2;
        g.fillRect(Math.round(x - cam) - 1, Math.round(y) - 1, 2, 2);
      }
    }
    g.globalAlpha = 1;
  }

  // オーバードライブ: 体のまわりを回る横長の楕円の渦
  function drawVortex(f, cam) {
    const o = f.owner;
    const cx = o.x + o.w / 2 - cam;
    const cy = o.y + o.h / 2;
    const k = f.t / f.life;
    const grow = Math.min(1, f.t / 12);
    for (let ring = 0; ring < 3; ring++) {
      const rx = VORTEX.rx * grow * (0.4 + ring * 0.3);
      const ry = VORTEX.ry * grow * (0.4 + ring * 0.3);
      const dots = 64 + ring * 24;
      const spin = f.t * (0.16 - ring * 0.03) * (ring % 2 ? -1 : 1);
      for (let i = 0; i < dots; i++) {
        // 渦の腕を 3 本にして、腕の先ほど細く薄くする
        const seg = ((i * 3) / dots) % 1;
        if (seg > 0.7) continue;
        const a = (i / dots) * Math.PI * 2 + spin;
        const x = Math.round(cx + Math.cos(a) * rx);
        const y = Math.round(cy + Math.sin(a) * ry);
        g.globalAlpha = (1 - k) * (1 - seg * 0.9);
        g.fillStyle = seg < 0.15 ? '#ffffff' : ring === 1 ? '#ffb3c0' : '#ff5470';
        const sz = seg < 0.35 ? 3 : 2;
        g.fillRect(x - 1, y - 1, sz, sz);
      }
    }
    g.globalAlpha = 1;
  }

  function drawField(cam) {
    const f = L.field;
    if (!f) return;
    const a = Math.min(1, (f.life - f.t) / 40);
    const x = Math.round(f.x - cam);
    g.globalAlpha = 0.5 * a;
    g.fillStyle = f.c1 || '#ff8fd0';
    g.beginPath();
    g.ellipse(x, f.y - 2, f.r, 9, 0, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = a;
    g.strokeStyle = f.c2 || '#ffd6ef';
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(x, f.y - 2, f.r * (0.6 + 0.4 * ((f.t % 40) / 40)), 7, 0, 0, Math.PI * 2);
    g.stroke();
    if (f.star) {
      // キララのスターフィールド: 輪の上を星が回る
      for (let i = 0; i < 5; i++) {
        const k = f.t * 0.04 + (i * Math.PI * 2) / 5;
        A.drawSpr(g, A.SPR.star, 0, Math.round(x + Math.cos(k) * f.r * 0.8) - 7, Math.round(f.y - 9 + Math.sin(k) * 6) - 7);
      }
    }
    g.globalAlpha = 1;
  }

  function render() {
    if (!L) return;
    const cam = Math.round(L.camX);
    g.setTransform(1, 0, 0, 1, 0, 0);
    A.drawBackground(g, L.bg, cam, tick);
    const sh = L.shake > 0 && !reducedMotion.matches ? Math.round(Math.random() * 4 - 2) : 0;
    g.translate(sh, 0);
    for (const d of L.decor) {
      if (d.x < cam - 60 || d.x > cam + W + 60) continue;
      if (d.type === 'lamp') A.drawLamp(g, d.x - cam, d.y, d.lit, tick);
      else if (d.type === 'gate') A.drawGate(g, d.x - cam, d.y, tick);
      else if (d.type === 'door') A.drawDoor(g, d.x - cam, d.y);
      else if (d.type === 'sign') A.drawSign(g, d.x - cam, d.y);
    }
    drawTiles(cam);
    drawField(cam);
    for (const it of L.items) {
      if (it.x < cam - 20 || it.x > cam + W) continue;
      const bob = it.drop ? 0 : Math.round(Math.sin(tick / 14 + it.x) * 2);
      A.drawSpr(g, A.SPR[it.type], it.type === 'shard' ? Math.floor((tick + it.x) / 20) % 2 : 0, it.x - cam, it.y + bob);
    }
    for (const e of L.enemies) if (e.active || (e.x < cam + W && e.x + e.w > cam)) drawEnemy(e, cam);
    const b = L.boss;
    if (b) {
      const alpha = b.dead ? Math.max(0, 1 - b.deathT / 140) : (b.flash > 0 && b.flash % 4 < 2 ? 0.5 : 1);
      A.drawHero(g, b.id, b.frame, b.x + b.w / 2 - cam, b.y + b.h, b.facing, b.rival && b.dead ? 1 : alpha, b.shadow);
      const warn = (b.state === 'skill' && KIND(b.id, 'skill') === 'chain') || (b.state === 'special' && b.rival);
      if (!b.dead && warn && b.t < 24 && b.t % 6 < 3) {
        g.fillStyle = b.rival ? FXC(b.id).fin[2] : '#ff5470';
        g.fillRect(Math.round(b.x + b.w / 2 - cam) - 1, Math.round(b.y) - 10, 3, 6);
      }
    }
    const p = L.player;
    if (p && G) {
      const blink = p.inv > 0 && mode === 'play' && Math.floor(p.inv / 3) % 2 && p.act !== 'move' && p.act !== 'special';
      if (p.over > 0 && tick % 4 === 0) burst(p.x + p.w / 2, p.y + p.h - 6, ['#ff5470', '#ffb3c0'], 1, 0.8, -0.08);
      if (!blink) A.drawHero(g, G.hero, heroFrame(p), p.x + p.w / 2 - cam, p.y + p.h, p.facing);
    }
    for (const s of L.shots) {
      const spr = A.SPR[s.kind] || A.SPR.heart;
      A.drawSpr(g, spr, Math.floor(s.t / 5) % spr.length, s.x - cam, s.y + (s.amp ? 0 : Math.round(Math.sin(s.life / 3))), s.facing);
    }
    drawFx(cam);
    for (const f of L.foes) {
      if (f.kind === 'wave') {
        g.fillStyle = '#2c1a45';
        g.fillRect(Math.round(f.x - cam), Math.round(f.y), f.w, f.h);
        g.fillStyle = '#d9b8ff';
        g.fillRect(Math.round(f.x - cam) + 2, Math.round(f.y) + 2, f.w - 4, f.h - 2);
        g.fillStyle = '#9a6cc8';
        g.fillRect(Math.round(f.x - cam) + 2, Math.round(f.y) + 8, f.w - 4, f.h - 8);
      } else {
        const spr = A.SPR[f.kind];
        A.drawSpr(g, spr, Math.floor((f.t || 0) / 5) % spr.length, f.x - cam, f.y, f.vx < 0 ? -1 : 1);
      }
    }
    for (const q of L.parts) {
      g.globalAlpha = Math.min(1, q.life / 12);
      g.fillStyle = q.c;
      g.fillRect(Math.round(q.x - cam), Math.round(q.y), q.s, q.s);
    }
    g.globalAlpha = 1;
    if (L.pops.length) {
      g.font = '10px "DotGothic16", monospace';
      g.textAlign = 'center';
      g.lineWidth = 3;
      g.strokeStyle = '#1b1029';
      for (const q of L.pops) {
        g.fillStyle = q.color;
        g.strokeText(q.text, Math.round(q.x - cam), Math.round(q.y));
        g.fillText(q.text, Math.round(q.x - cam), Math.round(q.y));
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (mode === 'dying' && L.deathT > 40) {
      g.fillStyle = 'rgba(20,12,36,' + Math.min(0.75, (L.deathT - 40) / 80) + ')';
      g.fillRect(0, 0, W, H);
    }
    const dark = Math.max(L.fade, L.fadeIn / 30);
    if (dark > 0) {
      g.fillStyle = 'rgba(12,8,24,' + dark + ')';
      g.fillRect(0, 0, W, H);
    }
    if (L.shake > 0) L.shake--;
  }

  // ---------- ループ ----------
  function step() {
    readInput();
    if (pressed.pause && (mode === 'play' || mode === 'pause')) togglePause();
    if (mode === 'title') {
      L.camX = (L.camX + 0.35) % (L.w * T - W);
    } else if (mode === 'intro') {
      introT--;
      updateParts();
      if (introT <= 0) {
        hideBanner();
        mode = 'play';
        S.music(L.room ? 'boss' : L.def.music);
      }
    } else if (mode === 'play') {
      updatePlay();
    } else if (mode === 'dying') {
      updateDying();
    } else if (mode === 'clear') {
      updateClear();
    } else if (mode === 'joined') {
      updateJoined();
    } else if (mode === 'story') {
      updateStory();
    } else if (mode === 'door') {
      updateDoor();
    } else if (mode === 'ending') {
      updateParts();
      if (L.boss) updateBoss(L.boss);
    } else if (mode === 'over') {
      updateParts();
    }
    if (L && L.fadeIn > 0) L.fadeIn--;
    updateHud();
    tick++;
  }

  let last = performance.now();
  let acc = 0;
  const STEP = 1000 / 60;
  function frame(now) {
    acc += Math.min(100, now - last);
    last = now;
    if (frozen) acc = 0;
    while (acc >= STEP) {
      step();
      acc -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  // ---------- 初期化 ----------
  function setMuteButton() {
    const b = $('#btnMute');
    b.setAttribute('aria-pressed', String(SAVE.muted));
    b.setAttribute('aria-label', SAVE.muted ? '音を出す' : '音を消す');
    b.textContent = SAVE.muted ? '音なし' : '音あり';
  }

  async function init() {
    bindPad();
    guardTouch();
    for (const b of document.querySelectorAll('[data-hero-pick]')) {
      b.addEventListener('click', () => tapPick(b.dataset.heroPick));
    }
    for (const b of document.querySelectorAll('[data-rival]')) b.addEventListener('click', () => beginRival(b.dataset.rival));
    $('#btnRivals').addEventListener('click', () => { refreshTitle(); showOverlay('rivals'); });
    $('#btnRivalsBack').addEventListener('click', () => { refreshTitle(); showOverlay('title'); });
    $('#btnStart').addEventListener('click', () => begin(0));
    $('#btnCont').addEventListener('click', () => begin(SAVE.reached));
    $('#btnHowto').addEventListener('click', () => showOverlay('howto'));
    buildCharTabs();
    // 全身（脚まで）を先に出す（2026-12-22 ユーザー決定「立ち絵は全身(脚含め)に」）
    $('#btnChars').addEventListener('click', () => { showChar(pickTeam[0], 2); showOverlay('chars'); });
    $('#btnCharsBack').addEventListener('click', () => { refreshTitle(); showOverlay('title'); });
    $('#btnHowtoBack').addEventListener('click', () => { refreshTitle(); showOverlay('title'); });
    $('#btnResume').addEventListener('click', resume);
    $('#btnStory').addEventListener('click', nextStoryLine);
    $('#btnQuit').addEventListener('click', toTitle);
    $('#btnRetry').addEventListener('click', retry);
    $('#btnOverTitle').addEventListener('click', toTitle);
    $('#btnEndTitle').addEventListener('click', toTitle);
    $('#btnPause').addEventListener('click', () => { if (mode === 'play' || mode === 'pause') togglePause(); });
    $('#btnMute').addEventListener('click', () => {
      SAVE.muted = !SAVE.muted;
      S.init();
      S.setMuted(SAVE.muted);
      setMuteButton();
      save();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (mode === 'play') togglePause();
        S.suspend();
      } else {
        S.resume();
      }
    });
    setMuteButton();
    A.makeSprites();
    showOverlay('loading');
    requestAnimationFrame(frame);
    try {
      await A.loadHeroes();
    } catch (e) {
      $('#loadingText').textContent = 'キャラの絵を読み込めませんでした。電波のよい所で開き直してください';
      return;
    }
    L = loadLevel(0);
    L.player = null;
    mode = 'title';
    refreshTitle();
    showOverlay('title');
  }

  // 動作確認用（?debug を付けたときだけ中身を覗ける）
  if (new URLSearchParams(location.search).has('debug')) {
    window.yoruDebug = {
      get mode() { return mode; },
      get L() { return L; },
      get G() { return G; },
      begin(stage = 0, heroId = 'tsubaki', mateId, withStory = false) { noStory = !withStory; pickTeam = [heroId, mateId || (heroId === 'tsubaki' ? 'yuki' : 'tsubaki')]; begin(stage); },
      run(frames, input) {
        frozen = true;
        forced = input || {};
        for (let i = 0; i < frames; i++) step();
        forced = null;
      },
      thaw() { frozen = false; },
      room(heroId = 'tsubaki', mateId, stage = STAGES.length - 1) { pickTeam = [heroId, mateId || (heroId === 'tsubaki' ? 'yuki' : 'tsubaki')]; begin(stage); G.seen.add(STAGES[stage].story); G.cp = { stage, room: true }; startStage(); },
      rival(id, heroId = 'tsubaki', mateId) { pickTeam = [heroId, mateId || (heroId === 'tsubaki' ? 'yuki' : 'tsubaki')]; beginRival(id); },
      unlock(ids) { SAVE.unlocked = ids.slice(); },
      get save() { return SAVE; },
      warp(col, row = 14) { const p = L.player; p.x = col * T + 1; p.y = row * T + T - 44; p.vx = 0; p.vy = 0; updateCamera(true); },
      gauge(v = 100) { G.gauge = v; },
    };
  }

  init();
})();
