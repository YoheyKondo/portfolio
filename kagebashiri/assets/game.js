// 影走り: ゲーム本体（入力・物理・敵・ボス・画面の切り替え）。
// 1 秒 60 回の固定の刻みで進める。画面の更新間隔（60Hz / 120Hz）で動きの速さが変わらないように。
(function () {
  'use strict';
  const K = window.Kage;
  const A = K.Art;
  const S = K.Audio;
  const { W, H, T } = A;
  const ROWS = K.ROWS;
  const STAGES = K.STAGES;
  const MEN = K.MEN;

  const SOLID = new Set(['#', '=', '|', 'B', '?', 'S', 'R', 'U']);
  const OPENABLE = new Set(['B', '?', 'S', 'R']);
  const GRAV = 0.32;
  const MAX_FALL = 5.5;
  const RUN = 2.0;
  const JUMP_V = -5.9;
  const CUT_V = -2.2;
  const WALL_KICK_X = 1.7;
  const WALL_KICK_V = -6.1;
  const WALL_SLIDE = 0.9;
  const MAX_AMMO = 30;
  const STORE = 'kagebashiri-v1';

  const $ = (s) => document.querySelector(s);
  const cv = $('#screen');
  const g = cv.getContext('2d');
  cv.width = W;
  cv.height = H;
  g.imageSmoothingEnabled = false;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- 保存 ----------
  // beaten: ボスを倒した面の数（0〜3）。一面だけだったころの保存（cleared: true）は、一の面を倒した扱いに読み替える。
  // Why not 保存キーを v2 に上げる: 上げると最高得点とつづきからの幕が消えてしまう。足した値は読み替えで済む
  function loadSave() {
    const def = { best: 0, reached: 0, muted: false, beaten: 0 };
    try {
      const v = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (!v || typeof v !== 'object') return def;
      const beaten = Number.isInteger(v.beaten) && v.beaten >= 0 && v.beaten <= MEN.length ? v.beaten : (v.cleared === true ? 1 : 0);
      return {
        best: Number.isFinite(v.best) && v.best >= 0 ? Math.floor(v.best) : 0,
        reached: Number.isInteger(v.reached) && v.reached >= 0 && v.reached < STAGES.length ? v.reached : 0,
        muted: v.muted === true,
        beaten,
      };
    } catch (e) {
      return def;
    }
  }
  const SAVE = loadSave();
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(SAVE)); } catch (e) { /* 保存できなくても遊べる */ } };

  // ---------- 入力 ----------
  const KEYS = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowDown: 'down', KeyS: 'down',
    ArrowUp: 'jump', KeyW: 'jump', KeyZ: 'jump', Space: 'jump',
    KeyX: 'attack', KeyJ: 'attack', KeyC: 'throw', KeyK: 'throw',
    Escape: 'pause', KeyP: 'pause',
  };
  const ACTIONS = ['left', 'right', 'down', 'jump', 'attack', 'throw', 'pause'];
  const held = new Set();
  const tapped = new Set(); // 1 刻みより短い押下も取りこぼさない
  const touchHeld = new Map();
  let prev = {};
  let btn = {};
  let pressed = {};
  let inputMode = 'kb';
  let forced = null; // 動作確認用の入力の差し替え
  let frozen = false;

  window.addEventListener('keydown', (e) => {
    const act = KEYS[e.code];
    if (!act) return;
    const onButton = e.target instanceof HTMLElement && e.target.closest('button, a');
    if (onButton && (e.code === 'Enter' || e.code === 'Space')) return;
    if (mode === 'title' || mode === 'over' || mode === 'ending') return;
    e.preventDefault();
    inputMode = 'kb';
    if (!e.repeat) tapped.add(act);
    held.add(act);
  });
  window.addEventListener('keyup', (e) => { const act = KEYS[e.code]; if (act) held.delete(act); });
  window.addEventListener('blur', () => { held.clear(); touchHeld.clear(); });

  // iPhone の Safari では、操作盤を素早く連打すると二度押しが文字の選択や拡大と受け取られ、
  // 選択の取っ手が指を奪って操作盤が効かなくなる。CSS の user-select だけでは止まらない端末があるので、
  // 操作盤の上の touchstart の既定動作も止める（pointer イベントはそのまま届くので入力は取れる）
  function guardTouch() {
    const stage = $('#stage');
    const clearSelection = () => {
      const sel = window.getSelection && window.getSelection();
      if (sel && sel.rangeCount) sel.removeAllRanges();
    };
    $('.pad').addEventListener('touchstart', (e) => { e.preventDefault(); clearSelection(); }, { passive: false });
    stage.addEventListener('selectstart', (e) => e.preventDefault());
    stage.addEventListener('dblclick', (e) => e.preventDefault());
    stage.addEventListener('pointerdown', clearSelection);
    guardZoom([$('.pad'), $('#screen')], stage, () => mode !== 'title', false);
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
        inputMode = 'touch';
        document.body.classList.add('touch');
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
    // 十字キーは 1 つの要素にして、指を滑らせて ◀ ▶ ▼ を切り替えられるようにする
    // （ボタンを 3 つに分けると、押したまま指を滑らせても隣のボタンに移らない）。
    // 上段は左右に二分、▼ の段より下はすべて ▼。押したまま枠の外へ出ても、近い側の向きのまま
    const dpad = $('#dpad');
    const dpadDown = $('#dpadDown');
    const dirAt = (e) => {
      if (e.clientY >= dpadDown.getBoundingClientRect().top) return 'down';
      const r = dpad.getBoundingClientRect();
      return e.clientX < r.left + r.width / 2 ? 'left' : 'right';
    };
    dpad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      inputMode = 'touch';
      document.body.classList.add('touch');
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
    // 合言葉の入力画面（gate.js）が出ている間は、ゲームパッドで後ろのゲームを動かさない
    const gp = !document.getElementById('gate') && pads && pads[0];
    if (gp) {
      const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
      const ax = gp.axes[0] || 0;
      if (ax < -0.4 || b(14)) now.left = true;
      if (ax > 0.4 || b(15)) now.right = true;
      if ((gp.axes[1] || 0) > 0.6 || b(13)) now.down = true;
      if (b(0)) now.jump = true;
      if (b(2)) now.attack = true;
      if (b(1) || b(3)) now.throw = true;
      if (b(9)) now.pause = true;
    }
    for (const a of ACTIONS) pressed[a] = (now[a] && !prev[a]) || tapped.has(a);
    tapped.clear();
    btn = now;
    prev = now;
  }

  // ---------- 状態 ----------
  let mode = 'title';
  let G = null;
  let L = null;
  let tick = 0;
  let introT = 0;
  const cache = new Map();

  function themeAssets(theme) {
    if (!cache.has(theme)) cache.set(theme, { bg: A.makeBackground(theme), img: A.makeTiles(theme) });
    return cache.get(theme);
  }

  function makeEnemy(ch, x, y) {
    const base = { x, y, vx: 0, vy: 0, facing: -1, hp: 1, t: 0, active: false, dead: false, flash: 0, onGround: false };
    if (ch === 'a') return { ...base, type: 'ashigaru', x: x + 2, y: y + 1, w: 12, h: 15, score: 100 };
    if (ch === 'c') return { ...base, type: 'crow', y: y + 3, baseY: y + 3, w: 14, h: 10, state: 'fly', cd: 40, score: 200 };
    if (ch === 'k') return { ...base, type: 'thrower', x: x + 2, y: y + 2, w: 12, h: 14, wind: 0, cd: 50, score: 200 };
    if (ch === 'f') return { ...base, type: 'onibi', x: x + 2, y: y + 2, baseX: x + 2, baseY: y + 2, w: 12, h: 12, noStomp: true, score: 300 };
    if (ch === 'w') return { ...base, type: 'weasel', x: x + 2, y: y + 6, w: 12, h: 10, state: 'idle', cd: 30, st: 0, score: 300 };
    if (ch === 'j') return { ...base, type: 'kappa', x: x + 2, y: y + 2, w: 12, h: 14, cd: 40, score: 300 };
    return null;
  }

  function makePlayer(x, y) {
    return {
      x, y, w: 10, h: 14, vx: 0, vy: 0, facing: 1, onGround: false, coyote: 0, jumpBuf: 0, wall: 0, cling: false,
      lockT: 0, inv: 0, slashT: 0, slashCd: 0, throwT: 0, throwCd: 0, anim: 0, cut: false, dropT: 0, hitSet: null,
    };
  }

  // inRoom: 幕の本編ではなく、その幕の終わりのボスの部屋を読み込む
  function loadLevel(i, inRoom) {
    const def = inRoom ? STAGES[i].room : STAGES[i];
    const assets = themeAssets(def.theme);
    const lv = {
      def, i, room: !!inRoom, w: def.width, tiles: def.rows.map((r) => r.split('')),
      enemies: [], items: [], shots: [], foes: [], parts: [], pops: [], decor: [], bumps: [],
      camX: 0, t: 0, shake: 0, bossOn: false, goalX: null, bossSpawn: null, stairs: null, fade: 0, fadeIn: 0, wells: [],
      bg: assets.bg, img: assets.img, start: { x: 32, y: 128 }, hint: null,
    };
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < lv.w; x++) {
        const ch = lv.tiles[y][x];
        const px = x * T;
        const py = y * T;
        if (SOLID.has(ch) || ch === '.' || ch === '-' || ch === '^') continue;
        lv.tiles[y][x] = '.';
        if (ch === 'P') lv.start = { x: px + 3, y: py + 2 };
        else if (ch === 'L') lv.decor.push({ type: 'lantern', x: px, y: py, lit: false });
        else if (ch === 'T') { lv.decor.push({ type: 'torii', x: px, y: py }); lv.goalX = px + 8; }
        else if (ch === 'H') {
          const s = def.signs.find((sg) => sg.x === x && sg.y === y);
          lv.decor.push({ type: 'sign', x: px, y: py, hint: s ? s.hint : null });
        } else if (ch === 'X') lv.bossSpawn = { x: px, y: py };
        else if (ch === 'D') { lv.stairs = { type: 'stairs', x: px, y: py }; lv.decor.push(lv.stairs); }
        else if (ch === 'Y') lv.decor.push({ type: 'shachi', x: px, y: py, flip: x > lv.w / 2 });
        else if (ch === 'O') { const wl = { type: 'well', x: px, y: py, cx: px + 8 }; lv.wells.push(wl); lv.decor.push(wl); }
        else if (ch === 'o') lv.items.push({ type: 'koban', x: px + 4, y: py + 2, w: 8, h: 12, bob: false });
        else if (ch === 's') lv.items.push({ type: 'shuriken', x: px + 3, y: py + 4, w: 10, h: 10, bob: true });
        else if (ch === 'r') lv.items.push({ type: 'onigiri', x: px + 3, y: py + 5, w: 10, h: 9, bob: true });
        else {
          const e = makeEnemy(ch, px, py);
          if (e) lv.enemies.push(e);
        }
      }
    }
    return lv;
  }

  // ---------- 地形との当たり ----------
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
      for (let ty = y0; ty <= y1; ty++) if (solidAt(tx, ty)) { o.x = tx * T - o.w; return 1; }
    } else if (dx < 0) {
      const tx = Math.floor(o.x / T);
      for (let ty = y0; ty <= y1; ty++) if (solidAt(tx, ty)) { o.x = (tx + 1) * T; return -1; }
    }
    return 0;
  }
  // 戻り値: down = 着地した、head = 頭をぶつけたマス（中心にいちばん近いもの）
  function moveY(o, dy) {
    const prevBottom = o.y + o.h;
    o.y += dy;
    const x0 = Math.floor(o.x / T);
    const x1 = Math.floor((o.x + o.w - 0.001) / T);
    if (dy > 0) {
      const ty = Math.floor((o.y + o.h - 0.001) / T);
      for (let tx = x0; tx <= x1; tx++) {
        const oneWay = tileAt(tx, ty) === '-' && prevBottom <= ty * T + 0.5 && !(o.dropT > 0);
        if (solidAt(tx, ty) || oneWay) { o.y = ty * T - o.h; return { down: true, head: null }; }
      }
    } else if (dy < 0) {
      const ty = Math.floor(o.y / T);
      let best = null;
      for (let tx = x0; tx <= x1; tx++) {
        if (!solidAt(tx, ty) || tx < 0 || tx >= L.w) continue;
        const d = Math.abs(tx * T + 8 - (o.x + o.w / 2));
        if (!best || d < best.d) best = { tx, ty, d };
      }
      if (best) { o.y = (ty + 1) * T; return { down: false, head: best }; }
    }
    return { down: false, head: null };
  }
  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }
  const approach = (v, target, step) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));

  // ---------- 演出 ----------
  function burst(x, y, color, n = 8, speed = 2, grav = 0.12) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      L.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.8, life: 24 + Math.random() * 16, c: color, s: Math.random() < 0.3 ? 2 : 1, grav });
    }
  }
  function addScore(n, x, y) {
    G.score += n;
    if (x !== undefined) L.pops.push({ x, y, text: String(n), life: 40 });
  }
  function shake(n) { L.shake = Math.max(L.shake, n); }

  // ---------- 主人公 ----------
  function stepPlayer(p) {
    let dir = (btn.right ? 1 : 0) - (btn.left ? 1 : 0);
    if (p.lockT > 0) { p.lockT--; dir = 0; }
    const slashingOnGround = p.slashT > 0 && p.onGround;
    if (dir && !slashingOnGround) {
      p.vx += dir * (p.onGround ? 0.35 : 0.25);
      if (Math.abs(p.vx) > RUN) p.vx = approach(p.vx, dir * RUN, 0.4);
      if (p.slashT <= 0) p.facing = dir;
    } else if (p.lockT <= 0) {
      p.vx = approach(p.vx, 0, p.onGround ? 0.3 : 0.06);
    }

    // 跳ぶ（着地の直前の押下と、崖から落ちた直後の押下も受け付ける）
    if (pressed.jump) p.jumpBuf = 7; else if (p.jumpBuf > 0) p.jumpBuf--;
    if (p.onGround) p.coyote = 6; else if (p.coyote > 0) p.coyote--;
    if (p.dropT > 0) p.dropT--;
    if (p.jumpBuf > 0 && btn.down && p.onGround && standingOnOneWay(p)) {
      p.dropT = 10; p.jumpBuf = 0; p.onGround = false; p.coyote = 0; p.y += 1;
    } else if (p.jumpBuf > 0 && p.coyote > 0) {
      p.vy = JUMP_V; p.jumpBuf = 0; p.coyote = 0; p.onGround = false; p.cut = true;
      S.sfx('jump');
    } else if (p.jumpBuf > 0 && !p.onGround && p.wall) {
      p.vy = WALL_KICK_V; p.vx = -p.wall * WALL_KICK_X; p.facing = -p.wall; p.lockT = 6; p.jumpBuf = 0; p.cut = true;
      burst(p.wall > 0 ? p.x + p.w : p.x, p.y + 10, '#dfe7f5', 5, 1.2, 0.05);
      S.sfx('wall');
    }
    if (p.cut && !btn.jump && p.vy < CUT_V) { p.vy = CUT_V; p.cut = false; }
    if (p.vy >= 0) p.cut = false;

    p.vy = Math.min(p.vy + GRAV, MAX_FALL);
    p.cling = !!(p.wall && !p.onGround && p.vy > 0 && dir === p.wall);
    if (p.cling) {
      p.vy = Math.min(p.vy, WALL_SLIDE);
      p.facing = p.wall;
    }

    moveX(p, p.vx);
    const ry = moveY(p, p.vy);
    p.onGround = ry.down;
    if (ry.down) p.vy = 0;
    if (ry.head) {
      p.vy = 0.5;
      p.cut = false;
      hitTile(ry.head.tx, ry.head.ty, true);
    }
    p.wall = wallSide(p);
    if (p.onGround) p.anim += Math.abs(p.vx) > 0.3 ? 1 : 0;

    // 斬る
    if (p.slashCd > 0) p.slashCd--;
    if (pressed.attack && p.slashCd <= 0) {
      p.slashT = 16; p.slashCd = 20; p.hitSet = new Set();
      S.sfx('slash');
    }
    if (p.slashT > 0) {
      p.slashT--;
      if (p.slashT <= 14 && p.slashT >= 5) applySlash(p);
    }
    // 手裏剣
    if (p.throwCd > 0) p.throwCd--;
    if (p.throwT > 0) p.throwT--;
    if (pressed.throw && p.throwCd <= 0) {
      if (G.ammo > 0) {
        G.ammo--;
        p.throwCd = 14; p.throwT = 8;
        L.shots.push({ type: 'shuriken', x: p.facing > 0 ? p.x + p.w - 2 : p.x - 4, y: p.y + 4, w: 6, h: 6, vx: p.facing * 4.6, life: 70 });
        S.sfx('throw');
      } else {
        p.throwCd = 14;
        S.sfx('empty');
      }
    }
    if (p.inv > 0) p.inv--;

    // 撒菱
    const x0 = Math.floor(p.x / T);
    const x1 = Math.floor((p.x + p.w - 0.001) / T);
    const y0 = Math.floor(p.y / T);
    const y1 = Math.floor((p.y + p.h - 0.001) / T);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (tileAt(tx, ty) === '^' && overlap(p, { x: tx * T + 1, y: ty * T + 9, w: 14, h: 7 })) {
          if (hurtPlayer(tx * T + 8)) p.vy = -4.2;
        }
      }
    }
    if (p.y > H + 24) killPlayer();
  }

  function standingOnOneWay(p) {
    const ty = Math.floor((p.y + p.h + 1) / T);
    const x0 = Math.floor(p.x / T);
    const x1 = Math.floor((p.x + p.w - 0.001) / T);
    let one = false;
    for (let tx = x0; tx <= x1; tx++) {
      if (solidAt(tx, ty)) return false;
      if (tileAt(tx, ty) === '-') one = true;
    }
    return one;
  }

  function wallSide(o) {
    if (o.onGround) return 0;
    const y0 = Math.floor((o.y + 2) / T);
    const y1 = Math.floor((o.y + o.h - 3) / T);
    const lx = Math.floor((o.x - 1) / T);
    const rx = Math.floor((o.x + o.w) / T);
    for (let ty = y0; ty <= y1; ty++) {
      if (ty < 0 || ty >= ROWS) continue;
      if (lx >= 0 && SOLID.has(L.tiles[ty][lx])) return -1;
      if (rx < L.w && SOLID.has(L.tiles[ty][rx])) return 1;
    }
    return 0;
  }

  function slashBox(p) {
    return p.facing > 0 ? { x: p.x + p.w - 2, y: p.y - 5, w: 22, h: 22 } : { x: p.x - 20, y: p.y - 5, w: 22, h: 22 };
  }

  function applySlash(p) {
    const box = slashBox(p);
    for (const e of L.enemies) {
      if (e.dead || p.hitSet.has(e) || !overlap(box, e)) continue;
      p.hitSet.add(e);
      damageEnemy(e, 'slash');
    }
    for (const f of L.foes) {
      if (!f.dead && !f.hard && overlap(box, f)) {
        f.dead = true;
        burst(f.x + 3, f.y + 1, '#ffffff', 5, 1.5);
        addScore(10);
        S.sfx('clink');
      }
    }
    const x0 = Math.floor(box.x / T);
    const x1 = Math.floor((box.x + box.w) / T);
    const y0 = Math.floor(box.y / T);
    const y1 = Math.floor((box.y + box.h) / T);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const key = tx + ',' + ty;
        if (OPENABLE.has(tileAt(tx, ty)) && !p.hitSet.has(key)) {
          p.hitSet.add(key);
          hitTile(tx, ty, false);
        }
      }
    }
  }

  function hitTile(tx, ty, byHead) {
    const ch = tileAt(tx, ty);
    if (ch === 'B') {
      L.tiles[ty][tx] = '.';
      burst(tx * T + 8, ty * T + 8, '#9a6b3c', 12, 2.4, 0.2);
      addScore(50);
      S.sfx('break');
    } else if (ch === '?') {
      L.tiles[ty][tx] = 'U';
      L.bumps.push({ tx, ty, t: 8 });
      L.parts.push({ kind: 'koban', x: tx * T + 4, y: ty * T - 12, vx: 0, vy: -3, life: 26, grav: 0.2 });
      getKoban(tx * T + 8, ty * T - 8);
    } else if (ch === 'S' || ch === 'R') {
      L.tiles[ty][tx] = 'U';
      L.bumps.push({ tx, ty, t: 8 });
      const type = ch === 'S' ? 'shuriken' : 'onigiri';
      L.items.push({ type, x: tx * T + 3, y: ty * T - 12, w: 10, h: 10, vy: -2.4, pop: true, bob: false });
      S.sfx('bump');
    } else if (byHead) {
      S.sfx('bump');
    }
    // 箱の上に立っている敵は突き上げで倒れる
    if (byHead && SOLID.has(ch)) {
      const top = { x: tx * T, y: ty * T - 4, w: T, h: 4 };
      for (const e of L.enemies) if (!e.dead && e.type !== 'boss' && overlap(top, e)) damageEnemy(e, 'bump');
    }
  }

  function getKoban(x, y) {
    G.koban++;
    addScore(100, x, y);
    S.sfx('coin');
    if (G.koban >= 50) {
      G.koban -= 50;
      G.lives++;
      L.pops.push({ x, y: y - 10, text: '残機+1', life: 60 });
      S.sfx('oneup');
    }
  }

  function hurtPlayer(srcX) {
    const p = L.player;
    if (p.inv > 0 || mode !== 'play') return false;
    G.hp--;
    shake(6);
    if (G.hp <= 0) { killPlayer(); return true; }
    S.sfx('hurt');
    p.inv = 90;
    p.vx = (p.x + p.w / 2 < srcX ? -1 : 1) * 2.2;
    p.vy = -3.2;
    p.lockT = 12;
    p.cut = false;
    p.slashT = 0;
    return true;
  }

  function killPlayer() {
    if (mode !== 'play') return;
    const p = L.player;
    G.hp = 0;
    mode = 'dying';
    L.deathT = 0;
    p.vx = 0;
    p.vy = -5;
    p.slashT = 0;
    S.stopMusic();
    S.sfx('die');
    hideHint();
  }

  // ---------- 敵 ----------
  function damageEnemy(e, how) {
    if (e.type === 'boss') return damageBoss(e, how);
    e.hp--;
    e.flash = 8;
    if (e.hp <= 0) {
      e.dead = true;
      burst(e.x + e.w / 2, e.y + e.h / 2, e.type === 'onibi' ? '#7fd0ff' : '#f4e9c8', 12, 2.2);
      addScore(e.score, e.x + e.w / 2, e.y - 4);
      S.sfx(how === 'stomp' ? 'stomp' : 'kill');
    }
    return true;
  }

  function playerCenter() {
    const p = L.player;
    return { x: p.x + p.w / 2, y: p.y + p.h / 2 };
  }

  function updateEnemy(e) {
    const pc = playerCenter();
    const ex = e.x + e.w / 2;
    const dx = pc.x - ex;
    if (e.type === 'boss') { updateBoss(e); return; }
    e.t++;
    if (e.flash > 0) e.flash--;
    if (e.type === 'ashigaru') {
      e.vx = e.facing * 0.5;
      e.vy = Math.min(e.vy + GRAV, MAX_FALL);
      if (moveX(e, e.vx)) e.facing = -e.facing;
      const r = moveY(e, e.vy);
      e.onGround = r.down;
      if (r.down) e.vy = 0;
      if (e.onGround) {
        const fx = Math.floor((e.facing > 0 ? e.x + e.w + 1 : e.x - 1) / T);
        const fy = Math.floor((e.y + e.h + 1) / T);
        if (!solidAt(fx, fy) && tileAt(fx, fy) !== '-') e.facing = -e.facing;
      }
    } else if (e.type === 'crow') {
      if (e.state === 'fly') {
        e.facing = dx > 0 ? 1 : -1;
        e.vx = approach(e.vx, Math.sign(dx) * 0.7, 0.03);
        e.x += e.vx;
        e.y = e.baseY + Math.sin(e.t * 0.07) * 8;
        if (e.cd > 0) e.cd--;
        else if (Math.abs(dx) < 84 && pc.y > e.y + 10) {
          const dy = pc.y - (e.y + e.h / 2);
          const d = Math.hypot(dx, dy) || 1;
          e.state = 'swoop'; e.st = 0;
          e.vx = (dx / d) * 2.3;
          e.vy = (dy / d) * 2.3;
        }
      } else if (e.state === 'swoop') {
        e.x += e.vx; e.y += e.vy; e.st++;
        if (e.st > 70 || e.y > pc.y + 4 || e.y > H - 36) e.state = 'rise';
      } else {
        e.y -= 1.3;
        e.x += e.vx * 0.4;
        if (e.y <= e.baseY) { e.state = 'fly'; e.cd = 100; e.vx = 0; }
      }
    } else if (e.type === 'thrower') {
      e.facing = dx > 0 ? 1 : -1;
      e.vy = Math.min(e.vy + GRAV, MAX_FALL);
      const r = moveY(e, e.vy);
      if (r.down) e.vy = 0;
      if (e.wind > 0) {
        e.wind--;
        if (e.wind === 0) {
          L.foes.push({ type: 'kunai', x: e.facing > 0 ? e.x + e.w : e.x - 8, y: e.y + 5, w: 8, h: 3, vx: e.facing * 2.4, vy: 0, life: 180, solid: true });
        }
      } else if (e.cd > 0) e.cd--;
      else if (Math.abs(dx) < 200) { e.wind = 26; e.cd = 120; }
    } else if (e.type === 'weasel') {
      // 鎌鼬: 同じ高さで近づくと身を縮め（予告）、一気に突っ込む。止まった所が隙
      e.vy = Math.min(e.vy + GRAV, MAX_FALL);
      const r = moveY(e, e.vy);
      e.onGround = r.down;
      if (r.down) e.vy = 0;
      if (e.state === 'idle') {
        e.facing = dx > 0 ? 1 : -1;
        if (e.cd > 0) e.cd--;
        else if (e.onGround && Math.abs(dx) < 120 && Math.abs(pc.y - (e.y + e.h / 2)) < 28) { e.state = 'wind'; e.st = 0; }
      } else if (e.state === 'wind') {
        if (++e.st >= 24) { e.state = 'dash'; e.st = 0; S.sfx('wall'); }
      } else {
        e.st++;
        // 崖の手前では止まる（自分から穴に落ちない）
        const fx = Math.floor((e.facing > 0 ? e.x + e.w + 1 : e.x - 1) / T);
        const fy = Math.floor((e.y + e.h + 1) / T);
        const ledge = e.onGround && !solidAt(fx, fy) && tileAt(fx, fy) !== '-';
        if (ledge || moveX(e, e.facing * 3.4) || e.st > 45) { e.state = 'idle'; e.cd = 70; }
        else if (e.st % 3 === 0) L.parts.push({ x: e.x + e.w / 2 - e.facing * 6, y: e.y + e.h - 2, vx: -e.facing * 0.5, vy: -0.3, life: 14, c: '#c8d4e0', s: 1, grav: 0 });
      }
    } else if (e.type === 'kappa') {
      // 河童: 着地して間を置き、主人公へ向けて跳ねる
      e.vy = Math.min(e.vy + GRAV, MAX_FALL);
      if (!e.onGround && moveX(e, e.vx)) e.vx = 0;
      const r = moveY(e, e.vy);
      e.onGround = r.down;
      if (r.down) { e.vy = 0; e.vx = 0; }
      if (e.onGround) {
        e.facing = dx > 0 ? 1 : -1;
        if (e.cd > 0) e.cd--;
        else if (Math.abs(dx) < 160) { e.vy = -4.6; e.vx = e.facing * 1.3; e.onGround = false; e.cd = 70; }
      }
    } else if (e.type === 'onibi') {
      e.x = e.baseX + Math.sin(e.t * 0.03) * 10;
      e.y = e.baseY + Math.sin(e.t * 0.06) * 10;
    }
    if (e.y > H + 40) e.dead = true;
  }

  function contactEnemy(e) {
    const p = L.player;
    if (e.dead || !overlap(p, e)) return;
    if (e.type === 'boss' && (e.state === 'dead' || e.state === 'enter' || e.hidden)) return;
    const falling = p.vy > 0 && p.y + p.h - p.vy <= e.y + 6;
    if (falling && !e.noStomp) {
      p.y = e.y - p.h;
      p.vy = btn.jump ? -6 : -4;
      p.cut = false;
      damageEnemy(e, 'stomp');
      return;
    }
    hurtPlayer(e.x + e.w / 2);
  }

  // ---------- ボス ----------
  // ボスの部屋の両端 1 マスを残した範囲を動き回る
  function arena() {
    return { x0: T, x1: (L.w - 1) * T, floor: 10 * T };
  }

  // 面が進むほど体力を増やす（隙の短さと合わせて、少しずつ難しくする）
  const BOSS_HP = { tengu: 16, orochi: 20, umibouzu: 24 };

  // ボスの部屋を読み込んだときに呼ぶ。登場の演出（幕の名前の表示）の間は動かさず、
  // 曲は演出が終わって動き出すときに流す
  function startBoss() {
    L.bossOn = true;
    const kind = L.def.boss;
    const hp = BOSS_HP[kind];
    const base = { type: 'boss', kind, hp, maxHp: hp, state: 'enter', t: 0, inv: 0, flash: 0, facing: -1, vx: 0, vy: 0, active: true, dead: false };
    let boss;
    if (kind === 'orochi') {
      const wl = L.wells[Math.floor(L.wells.length / 2)];
      boss = { ...base, x: wl.cx - 10, y: arena().floor + 4, w: 20, h: 14, well: wl, hidden: true, neck: [] };
    } else if (kind === 'umibouzu') {
      boss = { ...base, x: 0, y: H + 10, w: 36, h: 30, side: 1, hidden: true, cycle: 0 };
      placeUmibouzu(boss);
    } else {
      const sp = L.bossSpawn || { x: (L.w - 5) * T, y: 48 };
      boss = { ...base, x: sp.x, y: -40, w: 24, h: 28 };
    }
    L.enemies.push(boss);
    L.boss = boss;
    $('#bossName').textContent = L.def.bossName;
    $('#bossBar').hidden = false;
    if (mode === 'play') S.music('boss');
    hideHint();
  }

  function updateBoss(e) {
    if (e.inv > 0) e.inv--;
    if (e.flash > 0) e.flash--;
    if (e.kind === 'orochi') updateOrochi(e);
    else if (e.kind === 'umibouzu') updateUmibouzu(e);
    else updateTengu(e);
    e.t++;
  }

  // 倒れたボス: ゆっくり沈みながら爆ぜ、間を置いて次へ進む
  function updateBossDeath(e, sink, color) {
    e.y += sink;
    if (e.t % 7 === 0) burst(e.x + Math.random() * e.w, e.y + Math.random() * e.h, Math.random() < 0.5 ? color : '#f4e9c8', 10, 2.6);
    if (e.t % 20 === 0) { S.sfx('boom'); shake(6); }
    if (e.t >= 160) { e.dead = true; bossDefeated(); }
  }

  // 放物線で落ちる弾（大蛇の毒・海坊主の水の玉）。flight 刻みで床の高さの tx に落ちるように初速を決める
  const LOB_G = 0.12;
  function lobSpread(type, e, hard) {
    const ar = arena();
    const pc = playerCenter();
    const cx = e.x + e.w / 2;
    const cy = e.y + e.h / 2;
    const flight = 56;
    for (const o of hard ? [-56, -28, 0, 28, 56] : [-36, 0, 36]) {
      const tx = Math.max(ar.x0 + 8, Math.min(ar.x1 - 8, pc.x + o));
      L.foes.push({
        type, x: cx - 4, y: cy - 4, w: 8, h: 8, life: 240, solid: true, grav: LOB_G,
        vx: (tx - cx) / flight, vy: (ar.floor - 4 - cy - 0.5 * LOB_G * flight * flight) / flight,
      });
    }
    S.sfx('throw');
  }

  // ---------- 鴉天狗 ----------
  function shootFeathers(e, hard) {
    const pc = playerCenter();
    const cx = e.x + e.w / 2;
    const cy = e.y + e.h / 2;
    const base = Math.atan2(pc.y - cy, pc.x - cx);
    const spread = hard ? [-0.5, -0.25, 0, 0.25, 0.5] : [-0.3, 0, 0.3];
    for (const s of spread) {
      L.foes.push({ type: 'feather', x: cx - 3, y: cy, w: 7, h: 3, vx: Math.cos(base + s) * 2.1, vy: Math.sin(base + s) * 2.1, life: 220, solid: false });
    }
    S.sfx('throw');
  }

  // 浮遊して羽を撃つ → 目が光る（予告）→ 急降下 → 着地して隙 → 上昇
  function updateTengu(e) {
    const ar = arena();
    const hard = e.hp <= e.maxHp / 2;
    const pc = playerCenter();
    switch (e.state) {
      case 'enter':
        e.y += 1.2;
        if (e.y >= 30) { e.state = 'hover'; e.t = 0; }
        break;
      case 'hover':
        if (e.t === 1 || e.tx === undefined) e.tx = e.x + e.w / 2 > (ar.x0 + ar.x1) / 2 ? ar.x0 + 20 : ar.x1 - 20 - e.w;
        e.x = approach(e.x, e.tx, hard ? 1.8 : 1.3);
        e.y = 30 + Math.sin(e.t * 0.08) * 6;
        e.facing = pc.x > e.x + e.w / 2 ? 1 : -1;
        if (e.t === 60 || e.t === 115 || (hard && e.t === 88)) shootFeathers(e, hard);
        if (e.t >= 150) { e.state = 'warn'; e.t = 0; }
        break;
      case 'warn':
        e.facing = pc.x > e.x + e.w / 2 ? 1 : -1;
        if (e.t >= (hard ? 22 : 34)) {
          const dx = pc.x - (e.x + e.w / 2);
          const dy = Math.max(30, pc.y - (e.y + e.h / 2));
          const d = Math.hypot(dx, dy);
          const sp = hard ? 5 : 4;
          e.vx = (dx / d) * sp;
          e.vy = (dy / d) * sp;
          e.state = 'dive'; e.t = 0;
          S.sfx('wall');
        }
        break;
      case 'dive':
        e.x += e.vx; e.y += e.vy;
        if (e.x < ar.x0) { e.x = ar.x0; e.vx = 0; }
        if (e.x + e.w > ar.x1) { e.x = ar.x1 - e.w; e.vx = 0; }
        if (e.y + e.h >= ar.floor) {
          e.y = ar.floor - e.h; e.state = 'land'; e.t = 0;
          shake(10);
          burst(e.x + e.w / 2, ar.floor - 2, '#8a8fa6', 14, 2.4, 0.15);
          S.sfx('stomp');
        }
        break;
      case 'land':
        if (e.t >= (hard ? 55 : 80)) { e.state = 'rise'; e.t = 0; }
        break;
      case 'rise':
        e.y -= 2;
        if (e.y <= 30) { e.state = 'hover'; e.t = 0; }
        break;
      case 'dead':
        updateBossDeath(e, 0.4, '#ff9a52');
        break;
      default:
        break;
    }
  }

  // ---------- 大蛇 ----------
  // 古井戸が揺れる（予告）→ 首を出す → 揺れながら毒を吐く → 目が光る（予告）→ 主人公の足元へ噛みつく
  // → 牙が床に刺さって止まる（隙）→ 首を戻して井戸に潜り、別の井戸から出る。首にも触れると痛い
  const OROCHI_TOP = 10 * T - 84; // 首を伸ばしきったときの頭の上端
  function updateOrochi(e) {
    const ar = arena();
    const hard = e.hp <= e.maxHp / 2;
    const pc = playerCenter();
    const homeX = e.well.cx - e.w / 2;
    switch (e.state) {
      case 'enter':
        if (e.t >= 30) { e.state = 'warn'; e.t = 0; }
        break;
      case 'warn':
        if (e.t % 6 === 0) burst(e.well.cx, ar.floor - 2, '#8a7a62', 4, 1.4, 0.15);
        if (e.t % 12 === 0) shake(2);
        if (e.t >= (hard ? 28 : 42)) { e.state = 'rise'; e.t = 0; e.hidden = false; e.x = homeX; S.sfx('break'); }
        break;
      case 'rise':
        e.y -= 3;
        if (e.y <= OROCHI_TOP) { e.y = OROCHI_TOP; e.state = 'sway'; e.t = 0; }
        break;
      case 'sway':
        e.x = homeX + Math.sin(e.t * 0.07) * 10;
        e.y = OROCHI_TOP + Math.sin(e.t * 0.11) * 3;
        e.facing = pc.x > e.x + e.w / 2 ? 1 : -1;
        if (e.t === 40 || (hard && e.t === 75)) lobSpread('venom', e, hard);
        if (e.t >= (hard ? 100 : 90)) { e.state = 'aim'; e.t = 0; }
        break;
      case 'aim':
        e.facing = pc.x > e.x + e.w / 2 ? 1 : -1;
        if (e.t >= (hard ? 18 : 28)) {
          const tx = Math.max(ar.x0, Math.min(ar.x1 - e.w, pc.x - e.w / 2));
          const dx = tx - e.x;
          const dy = ar.floor - e.h - e.y;
          const d = Math.hypot(dx, dy) || 1;
          const sp = hard ? 6 : 5;
          e.vx = (dx / d) * sp;
          e.vy = (dy / d) * sp;
          e.state = 'strike'; e.t = 0;
          S.sfx('wall');
        }
        break;
      case 'strike':
        e.x += e.vx; e.y += e.vy;
        if (e.y + e.h >= ar.floor) {
          e.y = ar.floor - e.h; e.state = 'stuck'; e.t = 0;
          shake(8);
          burst(e.x + e.w / 2, ar.floor - 2, '#8a7a62', 12, 2.2, 0.15);
          S.sfx('stomp');
        }
        break;
      case 'stuck':
        if (e.t >= (hard ? 55 : 75)) { e.state = 'back'; e.t = 0; }
        break;
      case 'back': {
        const dx = homeX - e.x;
        const dy = OROCHI_TOP - e.y;
        const d = Math.hypot(dx, dy);
        if (d <= 3.5) { e.x = homeX; e.y = OROCHI_TOP; e.state = 'sink'; e.t = 0; }
        else { e.x += (dx / d) * 3.5; e.y += (dy / d) * 3.5; }
        break;
      }
      case 'sink':
        e.y += 3;
        if (e.y >= ar.floor + 4) {
          e.hidden = true;
          // 同じ井戸から続けて出ない（出る場所が読めすぎないように、残りから無作為に選ぶ）
          const others = L.wells.filter((w) => w !== e.well);
          e.well = others[Math.floor(Math.random() * others.length)];
          e.state = 'warn'; e.t = 0;
        }
        break;
      case 'dead':
        updateBossDeath(e, 0.5, '#b67adf');
        break;
      default:
        break;
    }
    orochiNeck(e, ar);
  }

  // 首: 井戸の口から頭まで、頭が井戸から離れるほど上へふくらむ曲線（2 次ベジェ）
  function orochiNeck(e, ar) {
    e.neck = [];
    if (e.hidden) return;
    const rx = e.well.cx;
    const ry = ar.floor;
    const hx = e.x + e.w / 2;
    const hy = e.y + e.h / 2;
    const cy = Math.min(hy, ry) - Math.min(44, Math.abs(hx - rx) * 0.5);
    for (let i = 1; i <= 9; i++) {
      const u = i / 11;
      const x = (1 - u) * (1 - u) * rx + 2 * (1 - u) * u * rx + u * u * hx;
      const y = (1 - u) * (1 - u) * ry + 2 * (1 - u) * u * cy + u * u * hy;
      if (y < ry - 2) e.neck.push({ x, y });
    }
    const p = L.player;
    if (e.state === 'dead' || mode !== 'play' || p.inv > 0) return;
    for (const n of e.neck) {
      if (overlap(p, { x: n.x - 5, y: n.y - 5, w: 10, h: 10 })) { hurtPlayer(n.x); break; }
    }
  }

  // ---------- 海坊主 ----------
  // 甲板の端の先の海から現れる。波を立てる・水の玉を吐く → 目が光る（予告）→ 甲板へ身を乗り出す
  // → 頭を甲板に伏せて止まる（隙）→ 海へ潜り、反対の端から現れる。波は斬れないので跳んでかわす
  const UMI_TOP = 34; // 立ち上がったときの頭の上端
  function deckEdges() {
    const row = L.tiles[10];
    let a = 0;
    while (a < L.w - 1 && !SOLID.has(row[a])) a++;
    let b = L.w - 1;
    while (b > 0 && !SOLID.has(row[b])) b--;
    return { x0: a * T, x1: (b + 1) * T };
  }
  // 海の上の定位置（体の中心が甲板の端から 1 マス外）
  function placeUmibouzu(e) {
    const d = deckEdges();
    e.homeX = (e.side > 0 ? d.x1 + T : d.x0 - T) - e.w / 2;
    e.x = e.homeX;
  }
  function launchWave(e, hard) {
    const d = deckEdges();
    const floor = arena().floor;
    L.foes.push({
      type: 'wave', x: e.side > 0 ? d.x1 - 16 : d.x0 + 2, y: floor - 18, w: 14, h: 18,
      vx: -e.side * (hard ? 2.6 : 2.1), vy: 0, life: 220, solid: false, hard: true, ground: true,
    });
    burst(e.side > 0 ? d.x1 : d.x0, floor - 4, '#9fd4ff', 10, 1.8);
    S.sfx('break');
  }
  function updateUmibouzu(e) {
    const ar = arena();
    const hard = e.hp <= e.maxHp / 2;
    const pc = playerCenter();
    e.facing = pc.x > e.x + e.w / 2 ? 1 : -1;
    switch (e.state) {
      case 'enter':
        if (e.t >= 30) { e.state = 'rise'; e.t = 0; e.hidden = false; S.sfx('break'); }
        break;
      case 'rise':
        e.y -= 2.4;
        if (e.t % 5 === 0) burst(e.x + e.w / 2, 174, '#9fd4ff', 4, 1.6);
        if (e.y <= UMI_TOP) { e.y = UMI_TOP; e.state = 'idle'; e.t = 0; }
        break;
      case 'idle': {
        e.y = UMI_TOP + Math.sin(e.t * 0.06) * 3;
        // 一回目の技は面ごとに入れ替え、体力が半分を切るともう一つの技も続けて出す
        const first = e.cycle % 2 === 0 ? 'wave' : 'spit';
        const second = first === 'wave' ? 'spit' : 'wave';
        const act = (k) => (k === 'wave' ? launchWave(e, hard) : lobSpread('water', e, hard));
        if (e.t === 30) act(first);
        if (hard && e.t === 75) act(second);
        if (e.t >= (hard ? 120 : 95)) { e.state = 'warn'; e.t = 0; e.cycle++; }
        break;
      }
      case 'warn':
        e.y = UMI_TOP + Math.sin(e.t * 0.5) * 1.5;
        if (e.t >= (hard ? 28 : 40)) {
          const d = deckEdges();
          e.tx = e.side > 0 ? d.x1 - 92 - e.w : d.x0 + 92;
          e.ty = ar.floor - e.h;
          e.state = 'lean'; e.t = 0;
          S.sfx('wall');
        }
        break;
      case 'lean': {
        const dx = e.tx - e.x;
        const dy = e.ty - e.y;
        const d = Math.hypot(dx, dy);
        const sp = hard ? 6 : 5;
        if (d <= sp) {
          e.x = e.tx; e.y = e.ty; e.state = 'stuck'; e.t = 0;
          shake(10);
          burst(e.x + e.w / 2, ar.floor - 2, '#9fd4ff', 14, 2.4, 0.15);
          S.sfx('stomp');
        } else { e.x += (dx / d) * sp; e.y += (dy / d) * sp; }
        break;
      }
      case 'stuck':
        if (e.t >= (hard ? 50 : 70)) { e.state = 'back'; e.t = 0; }
        break;
      case 'back': {
        const dx = e.homeX - e.x;
        const dy = UMI_TOP - e.y;
        const d = Math.hypot(dx, dy);
        if (d <= 3) { e.x = e.homeX; e.y = UMI_TOP; e.state = 'sink'; e.t = 0; }
        else { e.x += (dx / d) * 3; e.y += (dy / d) * 3; }
        break;
      }
      case 'sink':
        e.y += 3;
        if (e.y >= H + 10) {
          e.hidden = true;
          e.side = -e.side;
          placeUmibouzu(e);
          e.state = 'enter'; e.t = hard ? 10 : 0;
        }
        break;
      case 'dead':
        updateBossDeath(e, 0.6, '#9fd4ff');
        break;
      default:
        break;
    }
  }

  function damageBoss(e, how) {
    if (e.inv > 0 || e.hidden || e.state === 'dead' || e.state === 'enter') return false;
    e.hp--;
    e.inv = 30;
    e.flash = 30;
    shake(4);
    S.sfx('bosshit');
    burst(e.x + e.w / 2, e.y + e.h / 2, '#ffffff', 8, 2);
    if (how === 'stomp') L.player.vy = -5;
    if (e.hp <= 0) {
      e.state = 'dead';
      e.t = 0;
      e.inv = 9999;
      L.foes = [];
      addScore(5000 * menOf(G.stage), e.x + e.w / 2, e.y - 6);
      S.stopMusic();
    }
    return true;
  }

  // ---------- 飛び道具・物・粒子 ----------
  function updateShots() {
    for (const s of L.shots) {
      s.x += s.vx;
      s.life--;
      if (s.life <= 0) s.dead = true;
      if (solidAt(Math.floor((s.x + 3) / T), Math.floor((s.y + 3) / T))) {
        s.dead = true;
        burst(s.x + 3, s.y + 3, '#dfe7f5', 4, 1.2);
        const tx = Math.floor((s.x + 3) / T);
        const ty = Math.floor((s.y + 3) / T);
        if (OPENABLE.has(tileAt(tx, ty))) hitTile(tx, ty, false);
        continue;
      }
      for (const e of L.enemies) {
        if (!e.dead && e.active && !e.hidden && overlap(s, e)) {
          s.dead = true;
          damageEnemy(e, 'shuriken');
          break;
        }
      }
    }
    L.shots = L.shots.filter((s) => !s.dead);
    const p = L.player;
    for (const f of L.foes) {
      if (f.grav) f.vy += f.grav;
      f.x += f.vx;
      f.y += f.vy;
      f.life--;
      if (f.life <= 0 || f.x < L.camX - 40 || f.x > L.camX + W + 40 || f.y > H + 20 || f.y < -40) f.dead = true;
      // 落ちてくる弾は下の端、まっすぐ飛ぶ弾は上の端で地形に当たる
      const cx = Math.floor((f.x + f.w / 2) / T);
      if (f.solid && solidAt(cx, Math.floor((f.y + (f.grav ? f.h : 1)) / T))) {
        f.dead = true;
        if (f.grav) burst(f.x + f.w / 2, f.y + f.h, f.type === 'venom' ? '#b67adf' : '#9fd4ff', 6, 1.4);
      }
      // 甲板を這う波は、足元の甲板が切れたら海へ落ちる
      if (f.ground && !solidAt(cx, Math.floor((f.y + f.h + 2) / T))) f.dead = true;
      if (!f.dead && mode === 'play' && overlap(p, f) && p.inv <= 0) {
        f.dead = true;
        hurtPlayer(f.x);
      }
    }
    L.foes = L.foes.filter((f) => !f.dead);
  }

  function updateItems() {
    const p = L.player;
    for (const it of L.items) {
      if (it.pop) {
        it.vy = Math.min((it.vy || 0) + GRAV, MAX_FALL);
        const r = moveY(it, it.vy);
        if (r.down) { it.vy = 0; it.pop = false; it.bob = true; }
      }
      if (!overlap(p, it)) continue;
      it.dead = true;
      if (it.type === 'koban') getKoban(it.x + 4, it.y);
      else if (it.type === 'shuriken') {
        G.ammo = Math.min(MAX_AMMO, G.ammo + 5);
        L.pops.push({ x: it.x + 5, y: it.y, text: '手裏剣+5', life: 50 });
        S.sfx('item');
      } else if (it.type === 'onigiri') {
        if (G.hp < 3) { G.hp++; L.pops.push({ x: it.x + 5, y: it.y, text: '体力+1', life: 50 }); S.sfx('heal'); }
        else { addScore(500, it.x + 5, it.y); S.sfx('item'); }
      }
    }
    L.items = L.items.filter((it) => !it.dead && it.y < H + 20);
  }

  function updateParts() {
    for (const q of L.parts) {
      q.vy += q.grav;
      q.x += q.vx;
      q.y += q.vy;
      q.life--;
    }
    L.parts = L.parts.filter((q) => q.life > 0);
    for (const q of L.pops) { q.y -= 0.5; q.life--; }
    L.pops = L.pops.filter((q) => q.life > 0);
    for (const b of L.bumps) b.t--;
    L.bumps = L.bumps.filter((b) => b.t > 0);
  }

  function updateCamera(snap) {
    const p = L.player;
    const target = p.x + p.w / 2 - W / 2 + p.facing * 20;
    L.camX = snap ? target : L.camX + (target - L.camX) * 0.1;
    const max = L.w * T - W;
    L.camX = Math.max(0, Math.min(max, L.camX));
  }

  function checkTriggers() {
    const p = L.player;
    let near = null;
    for (const d of L.decor) {
      if (d.type === 'lantern' && !d.lit && p.x > d.x) {
        d.lit = true;
        G.cp = { stage: L.i, x: d.x + 3, y: d.y + 2 };
        L.pops.push({ x: d.x + 8, y: d.y - 20, text: '中間地点', life: 60 });
        S.sfx('lantern');
      } else if (d.type === 'sign' && d.hint && Math.abs(p.x + p.w / 2 - (d.x + 8)) < 28) {
        near = d.hint;
      }
    }
    if (near !== L.hint) {
      L.hint = near;
      if (near) showHint(K.HINTS[near][inputMode === 'touch' ? 'touch' : 'kb']);
      else hideHint();
    }
    if (L.goalX !== null && p.x > L.goalX && p.onGround) reachGoal();
    if (L.stairs && p.onGround && p.x + p.w / 2 > L.stairs.x + 12) climbStairs();
  }

  // ---------- 天守の階段 → 屋上 ----------
  const STAIRS_RISE = 20; // 階段の一番上の高さ（px）。絵の段と合わせる
  function climbStairs() {
    mode = 'stairs';
    L.stairsT = 0;
    S.stopMusic();
    S.sfx('lantern');
    hideHint();
  }

  // 自動で階段を上がりながら暗転し、暗くなりきったら屋上の部屋に切り替える
  function updateStairs() {
    const p = L.player;
    const d = L.stairs;
    L.stairsT++;
    p.facing = 1;
    p.vx = 1;
    p.vy = 0;
    p.onGround = true;
    p.slashT = 0;
    p.x = Math.min(p.x + 1, d.x + 34);
    const climb = Math.max(0, Math.min(1, (p.x + p.w / 2 - (d.x + 4)) / 28));
    p.y = d.y + T - p.h - Math.round(climb * STAIRS_RISE);
    p.anim++;
    L.fade = Math.min(1, L.stairsT / 40);
    updateParts();
    if (L.stairsT >= 56) enterRoof();
  }

  // 屋上は中間地点を兼ねる（やられたら屋上の入口からやり直す）。体力は上がる前のまま
  function enterRoof() {
    const hp = G.hp;
    G.cp = { stage: G.stage, room: true };
    startStage(true);
    G.hp = hp;
    L.fadeIn = 30;
  }

  // ---------- 進行 ----------
  function updatePlay() {
    const p = L.player;
    L.t++;
    stepPlayer(p);
    if (mode !== 'play') return;
    for (const e of L.enemies) {
      if (e.dead) continue;
      if (!e.active && e.x < L.camX + W + 24 && e.x + e.w > L.camX - 24) e.active = true;
      if (!e.active) continue;
      updateEnemy(e);
      if (mode === 'play') contactEnemy(e);
    }
    L.enemies = L.enemies.filter((e) => !e.dead);
    updateShots();
    updateItems();
    updateParts();
    updateCamera(false);
    if (mode === 'play') checkTriggers();
  }

  function updateDying() {
    const p = L.player;
    L.deathT++;
    if (L.deathT > 30) {
      p.vy += 0.25;
      p.y += p.vy;
    }
    updateParts();
    if (L.deathT >= 130) {
      if (G.lives > 0) {
        G.lives--;
        startStage(true);
      } else {
        gameOver();
      }
    }
  }

  function reachGoal() {
    mode = 'goal';
    L.goalT = 0;
    S.stopMusic();
    S.sfx('clear');
    hideHint();
    const bonus = G.hp * 1000;
    addScore(bonus);
    showBanner(L.def.label + ' 突破', '体力ボーナス ' + bonus + ' 点');
  }

  // 面の番号（1〜）。幕は三つで一つの面
  function menOf(stage) { return Math.floor(stage / 3) + 1; }

  // ボスを倒した: 最後の面なら終幕、そうでなければ面の突破を見せてから次の面の一の幕へ
  function bossDefeated() {
    $('#bossBar').hidden = true;
    L.bossOn = false;
    SAVE.beaten = Math.max(SAVE.beaten, menOf(G.stage));
    if (G.stage >= STAGES.length - 1) { finishGame(); return; }
    mode = 'menclear';
    L.goalT = 0;
    S.stopMusic();
    S.sfx('clear');
    hideHint();
    const bonus = G.hp * 1000;
    addScore(bonus);
    showBanner(L.def.men + ' 突破', '体力ボーナス ' + bonus + ' 点');
    save();
  }

  // 面の突破の間はその場に立たせておく（ボスの部屋は狭く、歩かせると壁に当たるだけなので）
  function updateMenClear() {
    const p = L.player;
    L.goalT++;
    p.vx = 0;
    p.vy = Math.min(p.vy + GRAV, MAX_FALL);
    const r = moveY(p, p.vy);
    p.onGround = r.down;
    if (r.down) p.vy = 0;
    updateParts();
    if (L.goalT >= 180) advance();
  }

  function advance() {
    G.stage++;
    G.cp = null;
    SAVE.reached = Math.max(SAVE.reached, Math.min(G.stage, STAGES.length - 1));
    recordBest();
    startStage(false);
  }

  function updateGoal() {
    const p = L.player;
    L.goalT++;
    p.vx = 1.2;
    p.facing = 1;
    p.vy = Math.min(p.vy + GRAV, MAX_FALL);
    moveX(p, p.vx);
    const r = moveY(p, p.vy);
    p.onGround = r.down;
    if (r.down) p.vy = 0;
    p.anim++;
    updateParts();
    if (L.goalT >= 170) advance();
  }

  function startStage(fromCheckpoint) {
    const cp = fromCheckpoint && G.cp && G.cp.stage === G.stage ? G.cp : null;
    if (!cp) G.cp = null;
    L = loadLevel(G.stage, !!(cp && cp.room));
    G.hp = 3;
    let start = L.start;
    if (cp && !cp.room) {
      start = cp;
      for (const d of L.decor) if (d.type === 'lantern' && d.x + 3 <= cp.x) d.lit = true;
    }
    L.player = makePlayer(start.x, start.y);
    updateCamera(true);
    mode = 'intro';
    introT = fromCheckpoint ? 70 : 120;
    $('#bossBar').hidden = true;
    hideHint();
    if (L.room && L.def.boss) startBoss();
    showBanner(L.def.label, L.def.name);
    updateHud();
  }

  function newRun(stage) {
    G = { stage, score: 0, koban: 0, lives: 3, hp: 3, ammo: 5, cp: null };
    startStage(false);
  }

  function recordBest() {
    if (G && G.score > SAVE.best) SAVE.best = G.score;
    save();
  }

  function gameOver() {
    mode = 'over';
    recordBest();
    $('#overScore').textContent = G.score.toLocaleString('ja-JP');
    $('#overBest').textContent = SAVE.best.toLocaleString('ja-JP');
    $('#retryLabel').textContent = STAGES[G.stage].label;
    showOverlay('over');
  }

  function finishGame() {
    mode = 'ending';
    SAVE.beaten = MEN.length;
    recordBest();
    $('#endScore').textContent = G.score.toLocaleString('ja-JP');
    $('#endBest').textContent = SAVE.best.toLocaleString('ja-JP');
    $('#bossBar').hidden = true;
    S.sfx('clear');
    showOverlay('ending');
  }

  // ---------- 画面の部品 ----------
  const overlays = ['title', 'pause', 'over', 'ending'];
  function showOverlay(name) {
    for (const o of overlays) $('#' + o).hidden = o !== name;
    hideBanner();
    hideHint();
    const first = name && $('#' + name + ' button:not([hidden])');
    if (first) first.focus({ preventScroll: true });
  }
  function hideOverlays() { for (const o of overlays) $('#' + o).hidden = true; }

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
  function updateHud() {
    if (!G) return;
    setText('hudStage', STAGES[G.stage].label);
    setText('hudLives', G.lives);
    setText('hudKoban', G.koban);
    setText('hudAmmo', G.ammo);
    setText('padAmmo', G.ammo);
    const empty = G.ammo <= 0;
    if (hudCache.ammoEmpty !== empty) {
      hudCache.ammoEmpty = empty;
      $('#padAmmo').parentElement.classList.toggle('empty', empty);
    }
    setText('hudScore', G.score.toLocaleString('ja-JP'));
    const hpKey = 'hp' + G.hp;
    if (hudCache.hp !== hpKey) {
      hudCache.hp = hpKey;
      const hearts = document.querySelectorAll('#hudHp i');
      hearts.forEach((h, i) => h.classList.toggle('on', i < G.hp));
      $('#hudHp').setAttribute('aria-label', '体力 ' + G.hp + ' / 3');
    }
    if (L && L.boss) {
      const v = Math.max(0, L.boss.hp / L.boss.maxHp).toFixed(3);
      if (hudCache.boss !== v) { hudCache.boss = v; $('#bossFill').style.setProperty('--hp', v); }
    }
  }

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
    S.music(L.bossOn ? 'boss' : L.def.music);
    cv.focus({ preventScroll: true });
  }

  function toTitle() {
    S.stopMusic();
    if (G) recordBest();
    G = null;
    L = loadLevel(0);
    L.player = null;
    mode = 'title';
    $('#bossBar').hidden = true;
    $('.hud').hidden = true;
    refreshTitle();
    showOverlay('title');
  }

  function refreshTitle() {
    const cont = $('#btnCont');
    cont.hidden = SAVE.reached <= 0;
    $('#contLabel').textContent = STAGES[SAVE.reached].label;
    $('#titleBest').textContent = SAVE.best.toLocaleString('ja-JP');
    const tc = $('#titleCleared');
    tc.hidden = SAVE.beaten <= 0;
    if (SAVE.beaten > 0) tc.textContent = SAVE.beaten >= MEN.length ? '・三面すべて制覇' : '・' + MEN[SAVE.beaten - 1] + 'まで制覇';
    const open = K.selectableMen(SAVE.beaten);
    $('#menPick').hidden = open.length === 0;
    for (const b of document.querySelectorAll('#menPick [data-men]')) b.hidden = Number(b.dataset.men) >= open.length;
  }

  // 横向きのスマホでは、ゲームの枠をちょうど画面に収める（見出しの分だけずれて操作盤が切れないように）
  const landscapeTouch = window.matchMedia('(pointer: coarse) and (orientation: landscape)');
  function fitStage() {
    if (landscapeTouch.matches && document.body.classList.contains('touch')) $('#stage').scrollIntoView({ block: 'start' });
  }
  landscapeTouch.addEventListener('change', () => { if (mode !== 'title') setTimeout(fitStage, 300); });

  function begin(stage) {
    fitStage();
    S.init();
    S.setMuted(SAVE.muted);
    hideOverlays();
    $('.hud').hidden = false;
    newRun(stage);
    cv.focus({ preventScroll: true });
  }

  // ---------- 描画 ----------
  function drawTiles(cam) {
    const x0 = Math.floor(cam / T);
    const x1 = Math.min(L.w - 1, x0 + Math.ceil(W / T) + 1);
    for (let y = 0; y < ROWS; y++) {
      for (let x = x0; x <= x1; x++) {
        const ch = L.tiles[y][x];
        if (ch === '.') continue;
        let key = ch;
        if (ch === '#' || ch === '=') key = y > 0 && L.tiles[y - 1][x] === ch ? ch : ch + 'top';
        else if (ch === 'S' || ch === 'R') key = '?';
        const img = L.img[key];
        if (!img) continue;
        let oy = 0;
        for (const b of L.bumps) if (b.tx === x && b.ty === y) oy = -Math.round(Math.sin((b.t / 8) * Math.PI) * 4);
        g.drawImage(img, x * T - cam, y * T + oy);
      }
    }
  }

  function render() {
    if (!L) return;
    const cam = Math.round(L.camX);
    g.setTransform(1, 0, 0, 1, 0, 0);
    A.drawBackground(g, L.bg, cam, tick);
    const sh = L.shake > 0 && !reducedMotion.matches ? Math.round(Math.random() * 4 - 2) : 0;
    g.translate(sh, 0);
    drawTiles(cam);
    for (const d of L.decor) {
      if (d.x < cam - 64 || d.x > cam + W + 64) continue;
      if (d.type === 'lantern') A.drawLantern(g, d, cam, tick);
      else if (d.type === 'sign') A.drawSign(g, d, cam);
      else if (d.type === 'torii') A.drawTorii(g, d, cam);
      else if (d.type === 'stairs') A.drawStairs(g, d, cam);
      else if (d.type === 'shachi') A.drawShachi(g, d, cam);
      else if (d.type === 'well') A.drawWell(g, d, cam);
    }
    for (const it of L.items) if (it.x > cam - 16 && it.x < cam + W) A.drawItem(g, it, cam, tick);
    for (const e of L.enemies) {
      if (!e.active && !(e.x < cam + W && e.x + e.w > cam)) continue;
      if (e.type === 'ashigaru') A.drawAshigaru(g, e, cam, e.t);
      else if (e.type === 'crow') A.drawCrow(g, e, cam, e.t);
      else if (e.type === 'thrower') A.drawThrower(g, e, cam);
      else if (e.type === 'onibi') A.drawOnibi(g, e, cam, e.t);
      else if (e.type === 'weasel') A.drawWeasel(g, e, cam, tick);
      else if (e.type === 'kappa') A.drawKappa(g, e, cam, tick);
      else if (e.type === 'boss') A.drawBoss(g, e, cam, tick);
    }
    const p = L.player;
    if (p && !(p.inv > 0 && Math.floor(p.inv / 3) % 2)) {
      A.drawPlayer(g, p, cam, tick);
      A.drawSlash(g, p, cam);
    }
    for (const s of L.shots) A.drawProjectile(g, s, cam, tick);
    for (const f of L.foes) A.drawProjectile(g, f, cam, tick);
    for (const q of L.parts) {
      if (q.kind === 'koban') { A.drawItem(g, { type: 'koban', x: q.x, y: q.y }, cam, tick); continue; }
      g.globalAlpha = Math.min(1, q.life / 12);
      g.fillStyle = q.c;
      g.fillRect(Math.round(q.x - cam), Math.round(q.y), q.s, q.s);
    }
    g.globalAlpha = 1;
    A.drawWeather(g, L.bg, cam, tick);
    if (L.pops.length) {
      g.font = '10px "DotGothic16", monospace';
      g.textAlign = 'center';
      g.lineWidth = 3;
      g.strokeStyle = '#0a0f2e';
      g.fillStyle = A.C.gold;
      for (const q of L.pops) {
        const x = Math.round(q.x - cam);
        const y = Math.round(q.y);
        g.strokeText(q.text, x, y);
        g.fillText(q.text, x, y);
      }
    }
    if (mode === 'dying' && L.deathT > 60) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = 'rgba(10,15,46,' + Math.min(0.8, (L.deathT - 60) / 70) + ')';
      g.fillRect(0, 0, W, H);
    }
    // 階段を上がるときの暗転と、屋上に出たときの明転
    const dark = Math.max(L.fade, L.fadeIn / 30);
    if (dark > 0) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = 'rgba(5,6,15,' + dark + ')';
      g.fillRect(0, 0, W, H);
    }
    if (L.shake > 0) L.shake--;
  }

  // ---------- ループ ----------
  function step() {
    readInput();
    if (pressed.pause && (mode === 'play' || mode === 'pause')) togglePause();
    if (mode === 'title') {
      L.camX = (L.camX + 0.4) % (L.w * T - W);
    } else if (mode === 'intro') {
      introT--;
      updateParts();
      if (introT <= 0) {
        hideBanner();
        mode = 'play';
        S.music(L.bossOn ? 'boss' : L.def.music);
      }
    } else if (mode === 'play') {
      updatePlay();
    } else if (mode === 'dying') {
      updateDying();
    } else if (mode === 'goal') {
      updateGoal();
    } else if (mode === 'stairs') {
      updateStairs();
    } else if (mode === 'menclear') {
      updateMenClear();
    } else if (mode === 'ending' || mode === 'over') {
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
    b.querySelector('span').textContent = SAVE.muted ? '消音中' : '音あり';
  }

  // 全画面。iPhone の Safari は要素の全画面（Fullscreen API）に対応しないので、
  // そのときは枠を画面いっぱいに固定する（.is-full）。アドレスバーまでは消せないため、
  // ホーム画面に追加して開いたとき（manifest.json）に、ブラウザの枠のない全画面になる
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

  function init() {
    if (window.matchMedia('(pointer: coarse)').matches) {
      document.body.classList.add('touch');
      inputMode = 'touch';
    }
    bindPad();
    guardTouch();
    $('#btnStart').addEventListener('click', () => begin(0));
    $('#btnCont').addEventListener('click', () => begin(SAVE.reached));
    for (const b of document.querySelectorAll('#menPick [data-men]')) {
      b.addEventListener('click', () => {
        const pick = K.selectableMen(SAVE.beaten)[Number(b.dataset.men)];
        if (pick) begin(pick.stage);
      });
    }
    $('#btnResume').addEventListener('click', resume);
    $('#btnQuit').addEventListener('click', toTitle);
    $('#btnRetry').addEventListener('click', () => begin(G ? G.stage : 0));
    $('#btnOverTitle').addEventListener('click', toTitle);
    $('#btnEndTitle').addEventListener('click', toTitle);
    $('#btnPause').addEventListener('click', () => {
      if (mode === 'play' || mode === 'pause') togglePause();
    });
    $('#btnMute').addEventListener('click', () => {
      SAVE.muted = !SAVE.muted;
      S.init();
      S.setMuted(SAVE.muted);
      setMuteButton();
      save();
    });
    bindFull();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (mode === 'play') togglePause();
        S.suspend();
      } else {
        S.resume();
      }
    });
    setMuteButton();
    L = loadLevel(0);
    L.player = null;
    $('.hud').hidden = true;
    refreshTitle();
    showOverlay('title');
    requestAnimationFrame(frame);
  }

  // 動作確認用（?debug を付けたときだけ中身を覗ける）
  if (new URLSearchParams(location.search).has('debug')) {
    window.kageDebug = {
      get mode() { return mode; },
      get L() { return L; },
      get G() { return G; },
      begin,
      run(frames, input) {
        frozen = true;
        forced = input || {};
        for (let i = 0; i < frames; i++) step();
        forced = null;
      },
      thaw() { frozen = false; },
      // 状態の写しと復元（道筋を自動で探す確認用。絵と背景、幕の定義は写さずに使い回す）
      snap() { return { L: structuredClone({ ...L, bg: null, img: null, def: null }), G: structuredClone(G), mode, introT, prev: { ...prev } }; },
      restore(sv) {
        const keep = { bg: L.bg, img: L.img, def: L.def };
        L = Object.assign(structuredClone(sv.L), keep);
        G = structuredClone(sv.G);
        mode = sv.mode; introT = sv.introT; prev = { ...sv.prev };
      },
      // ボスの部屋から始める（その面の三の幕の番号を渡す）
      room(stage) { begin(stage); G.cp = { stage, room: true }; startStage(true); },
      warp(col, row = 9) { const p = L.player; p.x = col * T + 3; p.y = row * T + 2; p.vx = 0; p.vy = 0; updateCamera(true); },
    };
  }

  init();
})();
