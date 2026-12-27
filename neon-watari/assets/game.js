// ネオンワタリ: 本体。入力（タッチ・キー・ゲームパッド）、体の動き、連続攻撃と技、敵とボス、進行、描画、画面の切り替え。
// 決まりは rules.js、ステージは levels.js、こまの位置は sprites.js、絵は art.js、音は audio.js。
(function () {
  'use strict';
  const NS = window.Neon;
  const R = NS;
  const { VIEW, PHYS, CHARS, ORDER, ATTACK, MAX_HP, GAUGE_MAX, SKILL_COST, DRAW_H } = R;
  const { STAGES, STORY, BOSS, SPRITES } = NS;
  const S = NS.Audio;
  const $ = (s) => document.querySelector(s);
  const W = VIEW.w;
  const H = VIEW.h;
  const SAVE_KEY = 'neon-watari-v1';
  const params = new URLSearchParams(location.search);
  const DEBUG = params.has('debug');

  // 古いブラウザ向け: roundRect がなければ角の丸くない四角で代わりに描く
  if (!CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); };
  }

  const canvas = $('#screen');
  const ctx = canvas.getContext('2d');
  let scale = 1;

  // 画面の大きさに合わせて、キャンバスの実際の点の数を決める（端末の画素の細かさまで使い、絵をにじませない）
  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.max(W, Math.round(r.width * dpr));
    canvas.width = w;
    canvas.height = Math.round((w * H) / W);
    scale = canvas.width / W;
  }
  window.addEventListener('resize', resize);

  // ---------- 保存 ----------
  let SAVE = R.defaultSave();
  try { SAVE = R.loadSave(localStorage.getItem(SAVE_KEY), STAGES.length); } catch (e) { SAVE = R.defaultSave(); }
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(SAVE)); } catch (e) { /* 保存できなくても遊べる */ }
  }

  // ---------- 絵の読み込み ----------
  const IMG = {};
  function loadImages() {
    return Promise.all(ORDER.map((id) => new Promise((resolve) => {
      const im = new Image();
      im.onload = () => resolve();
      im.onerror = () => resolve();
      im.src = `assets/chars/${id}.webp`;
      IMG[id] = im;
    })));
  }

  // ---------- 入力 ----------
  const KEYS = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowDown: 'down', KeyS: 'down',
    KeyZ: 'jump', Space: 'jump', KeyK: 'jump', ArrowUp: 'jump', KeyW: 'jump',
    KeyX: 'attack', KeyJ: 'attack', KeyC: 'skill', KeyL: 'skill', ShiftLeft: 'dash', ShiftRight: 'dash', KeyV: 'dash', KeyI: 'dash',
    Escape: 'pause', KeyP: 'pause', Enter: 'ok',
  };
  const ACTIONS = ['left', 'right', 'down', 'jump', 'attack', 'skill', 'dash', 'pause', 'ok'];
  const held = new Set();
  const tapped = new Set();
  const touchHeld = new Map();
  let padHeld = new Set();
  let prevPad = new Set();
  let btn = {};
  let pressed = {};

  window.addEventListener('keydown', (e) => {
    const act = KEYS[e.code];
    if (!act) return;
    const onControl = e.target instanceof HTMLElement && e.target.closest('button, a, input');
    if (onControl && (e.code === 'Enter' || e.code === 'Space')) return;
    if (mode !== 'play' && mode !== 'story' && act !== 'pause') return;
    e.preventDefault();
    if (!e.repeat) tapped.add(act);
    held.add(act);
  });
  window.addEventListener('keyup', (e) => { const act = KEYS[e.code]; if (act) held.delete(act); });
  window.addEventListener('blur', () => { held.clear(); touchHeld.clear(); });

  // 操作盤: 指の下にある部品を、指ごとに覚える（指を滑らせても追いかける）
  const pad = $('#pad');
  function actAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const a = el && el.closest('[data-act]');
    return a && pad.contains(a) ? a.dataset.act : null;
  }
  function touchSet(e) {
    const act = actAt(e.clientX, e.clientY);
    const before = touchHeld.get(e.pointerId);
    if (act && act !== before && !['left', 'right', 'down'].includes(act)) tapped.add(act);
    if (act) touchHeld.set(e.pointerId, act);
    else touchHeld.delete(e.pointerId);
    S.unlock();
  }
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch (err) { /* 古い端末 */ }
    touchSet(e);
  });
  pad.addEventListener('pointermove', (e) => { if (touchHeld.has(e.pointerId)) touchSet(e); });
  const lift = (e) => touchHeld.delete(e.pointerId);
  pad.addEventListener('pointerup', lift);
  pad.addEventListener('pointercancel', lift);
  pad.addEventListener('contextmenu', (e) => e.preventDefault());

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
  guardZoom([pad, canvas], $('#app'), () => document.body.classList.contains('playing'), true);

  function readGamepad() {
    padHeld = new Set();
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of gps) {
      if (!gp) continue;
      const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
      const ax = gp.axes[0] || 0;
      if (ax < -0.4 || b(14)) padHeld.add('left');
      if (ax > 0.4 || b(15)) padHeld.add('right');
      if ((gp.axes[1] || 0) > 0.5 || b(13)) padHeld.add('down');
      if (b(0)) padHeld.add('jump');
      if (b(2)) padHeld.add('attack');
      if (b(1) || b(5)) padHeld.add('dash');
      if (b(3) || b(4)) padHeld.add('skill');
      if (b(9)) padHeld.add('pause');
      break;
    }
    for (const a of padHeld) if (!prevPad.has(a)) tapped.add(a);
    prevPad = padHeld;
  }

  function pollInput() {
    readGamepad();
    const now = {};
    for (const a of ACTIONS) now[a] = held.has(a) || padHeld.has(a);
    for (const a of touchHeld.values()) now[a] = true;
    pressed = {};
    for (const a of ACTIONS) pressed[a] = tapped.has(a);
    tapped.clear();
    btn = now;
  }

  // ---------- 状態 ----------
  let mode = 'loading';
  let stageNo = 0;
  let stage = null;
  let backdrop = null;
  let P = null; // 自分
  let enemies = [];
  let items = [];
  let shots = [];
  let rings = [];
  let fx = [];
  let boss = null;
  let camX = 0;
  let tick = 0;
  let freeze = 0; // カットインの間、世界を止める
  let score = 0;
  let cpIndex = -1;
  let overTimer = 0;
  let bossLock = false;

  const lead = () => SAVE.lead;
  const mates = () => {
    const i = ORDER.indexOf(lead());
    return [1, 2, 3].map((k) => ORDER[(i + k) % ORDER.length]);
  };

  function newPlayer(id, x) {
    return {
      id, x, y: VIEW.ground, w: 18, h: 58, vx: 0, vy: 0, onGround: true, facing: 1,
      hp: MAX_HP, gauge: 0, jumps: 0, coyote: 0, jumpBuf: 0, cut: false,
      atk: { step: 0, t: 0, hit: new Set(), buf: false }, sinceAtk: 99,
      dash: 0, dashCd: 0, airDash: true, inv: 0, hurt: 0, skill: 0, joy: 0,
      animT: 0, land: 0, turn: 0, drop: 0, down: false, safeX: x, trail: [],
    };
  }

  function makeEnemy(def, k) {
    const base = { type: def.type, x: def.x, y: def.y, vx: 0, vy: 0, w: 22, h: 28, face: -1, t: k * 17, flash: 0, kb: 0, dying: 0, seed: k * 7, onGround: false };
    if (def.type === 'noise') return { ...base, hp: 3, speed: 0.55 + stageNo * 0.12 };
    if (def.type === 'drone') return { ...base, hp: 2, w: 26, h: 20, baseY: def.y - 10, baseX: def.x, dive: 0, cool: 60 };
    return { ...base, type: 'speaker', hp: 5, w: 30, h: 40, cool: 90 + (k % 3) * 30, charge: 0 };
  }

  // retry: 倒れてやり直すとき（体力を満たし、会話を飛ばす）。そうでなければ前のステージの体力とゲージを持ち越す
  function startStage(n, fromCp, retry) {
    stageNo = n;
    stage = STAGES[n];
    backdrop = NS.makeBackdrop(stage.theme);
    const keepHp = retry || !P || P.id !== lead() ? MAX_HP : P.hp;
    const keepGauge = P && !retry ? P.gauge : 0;
    const startX = fromCp && cpIndex >= 0 ? stage.checkpoints[cpIndex] : 40;
    P = newPlayer(lead(), startX);
    P.hp = Math.max(3, keepHp);
    P.gauge = keepGauge;
    if (!fromCp) cpIndex = -1;
    enemies = stage.enemies.filter((e) => !fromCp || e.x > startX + 160).map(makeEnemy);
    items = stage.items.map((i) => ({ ...i, got: false }));
    shots = [];
    rings = [];
    fx = [];
    boss = null;
    bossLock = false;
    camX = clamp(P.x - 180, 0, stage.length - W);
    tick = 0;
    freeze = 0;
    overTimer = 0;
    $('#bossBar').hidden = true;
    S.bgm(stage.bgm);
    updateHud(true);
    SAVE.reached[lead()] = Math.max(SAVE.reached[lead()] || 0, n);
    save();
    if (!fromCp) showBanner(stage.name, `ステージ ${n + 1}`);
    if (!retry && STORY[n]) showStory(STORY[n], () => setMode('play'));
    else setMode('play');
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- 自分の動き ----------
  function hurtPlayer(dmg, fromX) {
    if (P.inv > 0 || P.dash > 0 || P.down || mode !== 'play') return;
    P.hp -= dmg;
    P.hurt = 36;
    P.inv = 90;
    P.atk.t = 0;
    P.skill = 0;
    const dir = P.x < fromX ? -1 : 1;
    P.vx = dir * 3;
    P.vy = -4;
    P.gauge = R.gainGauge(P.gauge, 'hurt');
    S.play('hurt');
    shake = 6;
    if (P.hp <= 0) {
      P.hp = 0;
      P.down = true;
      overTimer = 80;
      S.stop();
      S.play('over');
    }
  }

  function updatePlayer() {
    const c = CHARS[P.id];
    if (P.down) {
      P.vx *= 0.9;
      P.vy = Math.min(P.vy + PHYS.g, PHYS.maxFall);
      R.moveBody(P, stage.solids, false);
      return;
    }
    const dir = (btn.right ? 1 : 0) - (btn.left ? 1 : 0);
    const busy = P.hurt > 20 || P.skill > 0;
    if (P.hurt > 0) P.hurt--;
    if (P.inv > 0) P.inv--;
    if (P.joy > 0) P.joy--;
    if (P.dashCd > 0) P.dashCd--;
    if (P.drop > 0) P.drop--;
    P.sinceAtk++;

    // 向き
    if (dir && !busy && P.atk.t === 0 && P.dash === 0 && dir !== P.facing) {
      P.facing = dir;
      if (P.onGround) P.turn = 8;
    }

    // ダッシュ
    if (pressed.dash && !busy && P.dashCd === 0 && (P.onGround || P.airDash)) {
      P.dash = PHYS.dashFrames;
      P.dashCd = 32;
      if (dir) P.facing = dir;
      if (!P.onGround) P.airDash = false;
      P.atk.t = 0;
      S.play('dash');
      addFx({ kind: 'dust', x: P.x, y: P.y, life: 16, dir: -P.facing });
    }

    if (P.dash > 0) {
      P.dash--;
      P.vx = P.facing * PHYS.dash;
      P.vy = 0;
      if (tick % 3 === 0) P.trail.push({ x: P.x, y: P.y, facing: P.facing, life: 10 });
    } else {
      const atkSlow = P.atk.t > 0 && P.onGround ? 0.35 : 1;
      const target = busy ? P.vx : dir * c.run * atkSlow;
      if (busy) P.vx *= 0.92;
      else if (dir) P.vx += clamp(target - P.vx, -PHYS.accel, PHYS.accel);
      else P.vx *= P.onGround ? PHYS.friction : 0.92;
      if (Math.abs(P.vx) < 0.05) P.vx = 0;

      // 跳ぶ（押した少し後に着地しても受け付ける。足場を出た直後も跳べる）
      if (pressed.jump) P.jumpBuf = PHYS.jumpBuffer;
      else if (P.jumpBuf > 0) P.jumpBuf--;
      if (P.jumpBuf > 0 && !busy) {
        if (btn.down && P.onGround && onOneway()) {
          P.drop = 12;
          P.jumpBuf = 0;
          P.onGround = false;
        } else if (P.onGround || P.coyote > 0) {
          P.vy = -c.jump;
          P.jumps = c.jumps - 1;
          P.coyote = 0;
          P.jumpBuf = 0;
          P.cut = false;
          P.onGround = false;
          S.play('jump');
        } else if (P.jumps > 0) {
          P.vy = -c.jump * 0.88;
          P.jumps--;
          P.jumpBuf = 0;
          P.cut = false;
          S.play('jump');
          addFx({ kind: 'ring', x: P.x, y: P.y, r: 26, life: 14, color: c.color });
        }
      }
      // 跳ぶボタンを早く離すと低く跳ぶ
      if (!btn.jump && P.vy < -3 && !P.cut) {
        P.vy *= 0.55;
        P.cut = true;
      }
      P.vy = Math.min(P.vy + PHYS.g, PHYS.maxFall);
      if (c.float && btn.jump && P.vy > PHYS.floatFall) P.vy = PHYS.floatFall;
    }

    const wasGround = P.onGround;
    R.moveBody(P, stage.solids, P.drop > 0);
    if (P.onGround) {
      P.coyote = PHYS.coyote;
      P.airDash = true;
      P.jumps = c.jumps - 1;
      if (!wasGround) {
        P.land = 8;
        addFx({ kind: 'dust', x: P.x, y: P.y, life: 14, dir: 1 });
      }
      if (!onOneway()) P.safeX = P.x;
    } else if (P.coyote > 0) P.coyote--;
    if (P.land > 0) P.land--;
    if (P.turn > 0) P.turn--;

    // 端
    const minX = bossLock ? stage.boss.arena[0] + 12 : 10;
    const maxX = bossLock ? stage.boss.arena[1] - 12 : stage.length - 10;
    if (P.x < minX) { P.x = minX; P.vx = 0; }
    if (P.x > maxX) { P.x = maxX; P.vx = 0; }

    // 穴に落ちた
    if (P.y > H + 40) {
      S.play('fall');
      P.x = safeSpot(P.safeX - P.facing * 30);
      P.y = VIEW.ground - 120;
      P.vx = 0;
      P.vy = 0;
      P.inv = 0;
      P.dash = 0;
      hurtPlayer(1, P.x + P.facing);
      P.vx = 0;
      P.vy = 0;
      P.inv = 90;
    }

    // 攻撃
    if (pressed.attack && !busy && P.dash === 0) {
      if (P.atk.t > 0) P.atk.buf = true;
      else startAttack(R.nextCombo(P.atk.step, P.sinceAtk));
    }
    if (P.atk.t > 0) {
      const st = ATTACK.steps[P.atk.step - 1];
      P.atk.t++;
      if (P.atk.t >= st.hitFrom && P.atk.t <= st.hitTo) attackHits(st);
      if (P.atk.t >= st.dur) {
        P.atk.t = 0;
        P.sinceAtk = 0;
        if (P.atk.buf) startAttack(R.nextCombo(P.atk.step, 0));
      }
    }

    // 技
    if (pressed.skill && !busy && P.gauge >= SKILL_COST) startSkill();
    if (P.skill > 0) {
      P.skill--;
      skillTick();
    }

    for (const t of P.trail) t.life--;
    P.trail = P.trail.filter((t) => t.life > 0);
    P.animT++;
  }

  function onOneway() {
    return stage.solids.some((s) => s.oneway && Math.abs(s.y - P.y) < 1 && P.x > s.x && P.x < s.x + s.w);
  }

  // 穴に落ちたときに戻る場所: 最後に立っていた所から、手前の地面の上
  function safeSpot(x) {
    const ground = stage.solids.filter((q) => !q.oneway);
    const s = ground.find((q) => x >= q.x - 1 && x <= q.x + q.w + 1) ||
      ground.filter((q) => q.x + q.w <= x).sort((a, b) => b.x - a.x)[0] || ground[0];
    return clamp(x, s.x + 20, s.x + s.w - 20);
  }

  function startAttack(step) {
    const c = CHARS[P.id];
    P.atk = { step, t: 1, hit: new Set(), buf: false };
    S.play(step === 3 ? 'swing3' : 'swing');
    const st = ATTACK.steps[step - 1];
    const reach = st.w * c.reach;
    const arcs = [[-1.9, 0.9], [1.6, -1.2], [-2.2, 1.4]];
    addFx({ kind: 'slash', x: P.x + P.facing * (reach * 0.45), y: P.y + st.dy, r: reach * 0.58, a0: arcs[step - 1][0], a1: arcs[step - 1][1], dir: P.facing, color: c.color, life: 12, follow: true });
  }

  function hitBoxOf(e) {
    return { x: e.x - e.w / 2, y: e.y - e.h, w: e.w, h: e.h };
  }

  function attackHits(st) {
    const box = R.attackBox(P.id, P.atk.step, P.x, P.y, P.facing);
    const dmg = R.attackDamage(P.id, P.atk.step);
    for (const e of enemies) {
      if (e.dying || P.atk.hit.has(e)) continue;
      if (R.overlap(box, hitBoxOf(e))) {
        P.atk.hit.add(e);
        damageEnemy(e, dmg, P.facing * st.kb * (P.id === 'kohaku' && P.atk.step === 3 ? 1.4 : 1), P.atk.step === 3 ? -3 : -1);
      }
    }
    if (boss && !boss.dying && !P.atk.hit.has(boss) && R.overlap(box, bossBox())) {
      P.atk.hit.add(boss);
      damageBoss(dmg);
    }
    // 3 段目は音の輪を打ち消す
    if (P.atk.step === 3) {
      for (const r of rings) {
        if (!r.dead && R.overlap(box, { x: r.x - r.r * 0.6, y: r.y - r.r, w: r.r * 1.2, h: r.r * 2 })) {
          r.dead = true;
          S.play('cancel');
          addFx({ kind: 'spark', x: r.x, y: r.y, life: 12, seed: tick, color: '#ff9ad8' });
        }
      }
    }
  }

  // ---------- 技 ----------
  const SKILL_TIME = { burst: 34, shine: 70, crimson: 26, wave: 30 };

  function startSkill() {
    const c = CHARS[P.id];
    P.gauge -= SKILL_COST;
    P.skill = SKILL_TIME[c.skill];
    P.atk.t = 0;
    P.vx = 0;
    if (!P.onGround) P.vy = Math.min(P.vy, -1);
    S.play('skill');
    cutIn(P.id, c.skillName);
    freeze = 30;
    if (c.skill === 'burst') {
      addFx({ kind: 'ring', x: P.x, y: P.y - 4, r: 120, life: 26, color: '#ffa23a' });
      addFx({ kind: 'ring', x: P.x, y: P.y - 30, r: 90, life: 22, color: '#ffd36b' });
      areaHit(P.x, P.y - 30, 100, 60, 3, 7);
      for (const r of rings) if (Math.abs(r.x - P.x) < 110) r.dead = true;
    } else if (c.skill === 'shine') {
      P.hp = Math.min(MAX_HP, P.hp + 1);
      addFx({ kind: 'swirl', x: P.x, y: P.y - 30, life: 70, follow: true });
    } else if (c.skill === 'crimson') {
      shots.push({ kind: 'crimson', x: P.x + P.facing * 20, y: P.y - 34, vx: P.facing * 7, dir: P.facing, life: 70, hit: new Set(), w: 30, h: 50, dmg: 3 });
    } else if (c.skill === 'wave') {
      shots.push({ kind: 'wave', x: P.x + P.facing * 20, y: P.y, vx: P.facing * 5, dir: P.facing, life: 90, hit: new Set(), w: 40, h: 36, dmg: 3, ground: true });
    }
  }

  function skillTick() {
    const c = CHARS[P.id];
    if (c.skill === 'shine' && P.skill % 10 === 0) {
      areaHit(P.x, P.y - 30, 70, 40, 1, 2, true);
      for (const r of rings) if (Math.abs(r.x - P.x) < 70 && Math.abs(r.y - (P.y - 30)) < 50) r.dead = true;
    }
  }

  // 楕円の中の敵にまとめて当てる（again が true なら同じ敵に何度でも）
  function areaHit(x, y, rx, ry, dmg, kb, again) {
    for (const e of enemies) {
      if (e.dying) continue;
      const dx = (e.x - x) / rx;
      const dy = (e.y - e.h / 2 - y) / ry;
      if (dx * dx + dy * dy <= 1) damageEnemy(e, dmg, Math.sign(e.x - x || 1) * kb, -3);
    }
    if (boss && !boss.dying) {
      const dx = (boss.x - x) / (rx + 44);
      if (Math.abs(dx) <= 1) damageBoss(dmg * (again ? 1 : 2));
    }
  }

  // ---------- 敵 ----------
  const SCORE = { noise: 200, drone: 300, speaker: 400 };

  function damageEnemy(e, dmg, kb, up) {
    e.hp -= dmg;
    e.flash = 10;
    addFx({ kind: 'spark', x: e.x, y: e.y - e.h / 2, life: 10, seed: tick });
    P.gauge = R.gainGauge(P.gauge, 'hit');
    if (e.type !== 'speaker') {
      e.vx = kb;
      e.kb = 14;
      if (e.type === 'noise') e.vy = up;
    }
    hitStop = 3;
    if (e.hp <= 0) {
      e.dying = 20;
      S.play('kill');
      P.gauge = R.gainGauge(P.gauge, 'kill');
      P.joy = 40;
      addScore(SCORE[e.type] || 100, e.x, e.y - e.h);
    } else S.play('hit');
  }

  function updateEnemies() {
    for (const e of enemies) {
      e.t++;
      if (e.flash > 0) e.flash--;
      if (e.dying) {
        e.dying--;
        continue;
      }
      const dx = P.x - e.x;
      const near = Math.abs(dx) < 280;
      if (e.type === 'noise') {
        if (e.kb > 0) {
          e.kb--;
          e.vx *= 0.9;
        } else if (near) {
          e.face = Math.sign(dx) || e.face;
          e.vx = e.face * e.speed;
        } else e.vx = 0;
        e.vy = Math.min(e.vy + PHYS.g, PHYS.maxFall);
        const ahead = e.x + Math.sign(e.vx) * 12;
        if (e.kb === 0 && e.onGround && !R.groundAt(stage.solids, ahead, e.y)) {
          e.vx = 0;
        }
        R.moveBody(e, stage.solids, false);
        if (e.y > H + 40) { e.hp = 0; e.dying = 1; }
      } else if (e.type === 'drone') {
        if (e.kb > 0) {
          e.kb--;
          e.x += e.vx;
          e.vx *= 0.88;
        } else if (e.dive > 0) {
          e.dive--;
          e.x += e.vx;
          e.y += e.vy;
          e.vy -= 0.12;
          if (e.dive === 0) e.cool = 90;
        } else {
          e.face = Math.sign(dx) || e.face;
          e.x += clamp((e.baseX + Math.sin(e.t * 0.02) * 30) - e.x, -0.8, 0.8);
          e.y += clamp(e.baseY + Math.sin(e.t * 0.06) * 6 - e.y, -1, 1);
          if (e.cool > 0) e.cool--;
          e.alert = Math.abs(dx) < 130 && e.cool < 20;
          if (e.cool === 0 && Math.abs(dx) < 130 && P.y > e.y) {
            // 自分めがけて急降下し、弧を描いて戻る
            e.dive = 40;
            e.vx = dx / 40;
            e.vy = Math.min(5, (P.y - 20 - e.y) / 20 + 2.2);
          }
        }
      } else if (e.type === 'speaker') {
        e.face = Math.sign(dx) || e.face;
        if (near && e.cool > 0) e.cool--;
        if (near && e.cool === 0) {
          e.charge = Math.min(1, e.charge + 1 / 40);
          if (e.charge >= 1) {
            e.charge = 0;
            e.cool = 150;
            rings.push({ x: e.x + e.face * 16, y: e.y - 27, vx: e.face * 2.6, r: 10, life: 200 });
            S.play('ring');
          }
        }
      }
      // ぶつかる
      // ぶつかったら、敵を少し押し戻して離す（重なったまま何度も当たらないように）
      if (!e.dying && R.overlap(hitBoxOf(e), playerBox())) {
        const hit = P.inv <= 0 && P.dash <= 0;
        hurtPlayer(1, e.x);
        if (hit && e.type === 'noise') {
          e.vx = (e.x < P.x ? -1 : 1) * 2.5;
          e.kb = 24;
        }
      }
    }
    enemies = enemies.filter((e) => !(e.hp <= 0 && e.dying <= 0));
  }

  function playerBox() {
    return { x: P.x - P.w / 2, y: P.y - P.h, w: P.w, h: P.h };
  }

  function updateShots() {
    for (const s of shots) {
      s.x += s.vx;
      s.life--;
      const box = { x: s.x - s.w / 2, y: s.y - (s.ground ? s.h : s.h / 2), w: s.w, h: s.h };
      for (const e of enemies) {
        if (e.dying || s.hit.has(e)) continue;
        if (R.overlap(box, hitBoxOf(e))) {
          s.hit.add(e);
          damageEnemy(e, s.dmg, s.dir * 4, -3);
        }
      }
      if (boss && !boss.dying && !s.hit.has(boss) && R.overlap(box, bossBox())) {
        s.hit.add(boss);
        damageBoss(5);
      }
      for (const r of rings) if (!r.dead && Math.abs(r.x - s.x) < 20 && Math.abs(r.y - (s.ground ? s.y - 18 : s.y)) < 30) r.dead = true;
      // 波は穴の上で消える
      if (s.ground && !R.groundAt(stage.solids, s.x, s.y)) s.life = Math.min(s.life, 4);
    }
    shots = shots.filter((s) => s.life > 0 && s.x > camX - 60 && s.x < camX + W + 60);

    for (const r of rings) {
      r.x += r.vx;
      if (r.vy) r.y += r.vy;
      r.life--;
      if (!r.dead && R.overlap({ x: r.x - r.r * 0.5, y: r.y - r.r * 0.8, w: r.r, h: r.r * 1.6 }, playerBox())) {
        r.dead = true;
        hurtPlayer(1, r.x);
      }
    }
    rings = rings.filter((r) => !r.dead && r.life > 0);
  }

  function updateItems() {
    const pb = playerBox();
    for (const it of items) {
      if (it.got) continue;
      if (R.overlap(pb, { x: it.x - 8, y: it.y - 18, w: 16, h: 18 })) {
        it.got = true;
        if (it.type === 'note') {
          S.play('note');
          P.gauge = R.gainGauge(P.gauge, 'note');
          addScore(100, it.x, it.y - 16);
        } else {
          S.play('heart');
          P.hp = Math.min(MAX_HP, P.hp + 1);
          P.joy = 40;
        }
      }
    }
    // 中間の灯り
    stage.checkpoints.forEach((cx, i) => {
      if (i > cpIndex && P.x > cx) {
        cpIndex = i;
        S.play('note');
        addFx({ kind: 'pop', x: cx, y: 180, text: '灯りがともった', life: 50, color: '#fff3c0' });
      }
    });
  }

  // ---------- ボス ----------
  function bossBox() {
    return { x: boss.x - 44, y: boss.y - 126, w: 88, h: 126 };
  }

  function startBoss() {
    bossLock = true;
    boss = { x: stage.boss.x + 120, y: VIEW.ground, vy: 0, hp: BOSS.hp, max: BOSS.hp, t: 0, act: 'enter', at: 0, flash: 0, phase: 1, dying: 0, shake: 0, charge: 0, roar: 0, face: -1, air: false };
    $('#bossName').textContent = BOSS.name;
    $('#bossBar').hidden = false;
    S.play('boss');
    shake = 10;
    showBanner(BOSS.name, 'ステージを食べるノイズの塊');
  }

  function damageBoss(dmg) {
    if (!boss || boss.dying || boss.act === 'enter') return;
    boss.hp -= dmg;
    boss.flash = 10;
    P.gauge = R.gainGauge(P.gauge, 'hit');
    addFx({ kind: 'spark', x: boss.x + (P.x < boss.x ? -40 : 40), y: boss.y - 70 + Math.random() * 40, life: 12, seed: tick, color: '#ffe08a' });
    S.play('hit');
    hitStop = 3;
    if (boss.phase === 1 && boss.hp <= boss.max / 2) {
      boss.phase = 2;
      boss.roar = 60;
      S.play('boss');
      shake = 8;
    }
    if (boss.hp <= 0) {
      boss.hp = 0;
      boss.dying = 90;
      rings = [];
      S.stop();
      S.play('boss');
      addScore(5000, boss.x, boss.y - 140);
      P.joy = 200;
    }
  }

  function updateBoss() {
    const b = boss;
    b.t++;
    if (b.flash > 0) b.flash--;
    if (b.roar > 0) b.roar--;
    if (b.shake > 0) b.shake *= 0.9;
    if (b.dying) {
      b.dying--;
      b.shake = 3;
      if (b.dying % 8 === 0) addFx({ kind: 'spark', x: b.x - 40 + Math.random() * 80, y: b.y - 120 + Math.random() * 110, life: 16, seed: b.dying, color: '#7ef9ff' });
      if (b.dying === 0) {
        boss = null;
        $('#bossBar').hidden = true;
        bossWon();
      }
      return;
    }
    const fast = b.phase === 2 ? 0.7 : 1;
    b.at++;
    const [a0, a1] = stage.boss.arena;
    if (b.act === 'enter') {
      b.x += (stage.boss.x - b.x) * 0.05;
      if (b.at > 60) setBossAct('idle');
    } else if (b.act === 'idle') {
      b.face = P.x < b.x ? -1 : 1;
      b.x += clamp((P.x + (P.x < b.x ? 140 : -140)) - b.x, -0.6, 0.6);
      if (b.at > 50 * fast) {
        const pick = ['rings', 'slam', b.phase === 2 ? 'rings' : 'summon', 'slam'][Math.floor(b.t / 7) % 4];
        setBossAct(pick);
      }
    } else if (b.act === 'rings') {
      b.charge = Math.min(1, b.at / 30);
      const n = b.phase === 2 ? 5 : 3;
      const gap = 22 * fast;
      if (b.at > 30 && (b.at - 30) % Math.round(gap) === 0 && (b.at - 30) / Math.round(gap) < n) {
        const i = (b.at - 30) / Math.round(gap);
        const high = i % 2 === 1;
        rings.push({ x: b.x + b.face * 44, y: b.y - (high ? 78 : 26), vx: b.face * (2.8 + (b.phase === 2 ? 0.8 : 0)), r: 12, life: 260, color: high ? '#7ef9ff' : '#ff6fc8' });
        S.play('ring');
      }
      if (b.at > 30 + gap * n + 30) {
        b.charge = 0;
        setBossAct('idle');
      }
    } else if (b.act === 'slam') {
      if (b.at === 1) {
        b.vy = -11;
        b.tx = clamp(P.x, a0 + 60, a1 - 60);
        b.air = true;
      }
      if (b.air) {
        b.vy += 0.45;
        b.y += b.vy;
        b.x += (b.tx - b.x) * 0.06;
        if (b.y >= VIEW.ground && b.vy > 0) {
          b.y = VIEW.ground;
          b.air = false;
          shake = 8;
          b.shake = 6;
          S.play('boss');
          // 地をはう衝撃波（跳んでかわす）
          for (const d of [-1, 1]) rings.push({ x: b.x + d * 50, y: VIEW.ground - 10, vx: d * (3.2 + (b.phase === 2 ? 0.8 : 0)), r: 9, life: 120, color: '#ffd36b' });
          addFx({ kind: 'ring', x: b.x, y: VIEW.ground, r: 140, life: 24, color: '#ffd36b' });
        }
      } else if (b.at > 40) setBossAct('idle');
    } else if (b.act === 'summon') {
      b.roar = 20;
      if (b.at === 20) {
        for (const d of [-1, 1]) {
          const x = clamp(b.x + d * 90, a0 + 30, a1 - 30);
          enemies.push(makeEnemy({ type: 'noise', x, y: VIEW.ground }, enemies.length + b.t));
          addFx({ kind: 'spark', x, y: VIEW.ground - 16, life: 16, seed: d, color: '#b98bff' });
        }
      }
      if (b.at > 60) setBossAct('idle');
    }
    b.x = clamp(b.x, a0 + 50, a1 - 50);
    if (R.overlap(bossBox(), playerBox())) hurtPlayer(1, b.x);
  }

  function setBossAct(a) {
    boss.act = a;
    boss.at = 0;
  }

  // ---------- 進行 ----------
  function addScore(n, x, y) {
    score += n;
    addFx({ kind: 'pop', x, y, text: '+' + n, life: 40 });
  }

  function addFx(f) {
    fx.push({ t: 0, ...f, ox: f.follow ? f.x - P.x : 0, oy: f.follow ? f.y - P.y : 0 });
  }

  function updateFx() {
    for (const f of fx) {
      f.t++;
      if (f.follow && P) {
        f.x = P.x + (f.kind === 'slash' ? P.facing * Math.abs(f.ox) : f.ox);
        f.y = P.y + f.oy;
        if (f.kind === 'slash') f.dir = P.facing;
      }
    }
    fx = fx.filter((f) => f.t < f.life);
  }

  let shake = 0;
  let hitStop = 0;

  function update() {
    tick++;
    if (freeze > 0) {
      freeze--;
      return;
    }
    if (hitStop > 0) {
      hitStop--;
      return;
    }
    updatePlayer();
    updateEnemies();
    if (boss) updateBoss();
    updateShots();
    updateItems();
    updateFx();
    if (shake > 0) shake *= 0.85;

    // ボスの部屋へ
    if (stage.boss && !bossLock && P.x > stage.boss.arena[0] + 40) startBoss();

    // カメラ
    let target = P.x - 200 + P.facing * 20;
    if (bossLock) target = stage.boss.arena[0];
    camX += (clamp(target, 0, stage.length - W) - camX) * 0.12;

    // ゴール
    if (!stage.boss && P.x > stage.length - 90 && !P.down) stageClear();

    if (overTimer > 0) {
      overTimer--;
      if (overTimer === 0) gameOver();
    }

    // 立て札
    const sign = stage.signs.find((s) => Math.abs(s.x - P.x) < 70);
    setHint(sign ? sign.text : '');
    updateHud(false);
  }

  function stageClear() {
    if (mode !== 'play') return;
    const bonus = 1000 + P.hp * 200;
    score += bonus;
    S.stop();
    S.play('clear');
    SAVE.reached[lead()] = Math.max(SAVE.reached[lead()] || 0, Math.min(stageNo + 1, STAGES.length - 1));
    SAVE.best = Math.max(SAVE.best, score);
    save();
    showClear(bonus);
  }

  function bossWon() {
    S.play('clear');
    showStory(STORY.boss, () => {
      score += 2000 + P.hp * 300;
      if (!SAVE.cleared.includes(lead())) SAVE.cleared.push(lead());
      SAVE.best = Math.max(SAVE.best, score);
      SAVE.reached[lead()] = 0;
      save();
      showEnding();
    });
  }

  function gameOver() {
    SAVE.best = Math.max(SAVE.best, score);
    save();
    $('#overScore').textContent = score.toLocaleString('ja-JP');
    $('#retryLabel').textContent = cpIndex >= 0 ? '中間の灯り' : 'ステージのはじめ';
    setMode('over');
  }

  // ---------- 描画 ----------
  function poseOf(p) {
    if (p.down) return 'down';
    if (p.hurt > 18) return 'hurt';
    if (p.skill > 0) return 'skill';
    if (p.atk.t > 0) return 'atk' + p.atk.step;
    if (p.dash > 0) return 'dash';
    if (!p.onGround) return p.vy < 0 ? 'up' : 'fall';
    if (p.land > 0) return 'land';
    if (p.turn > 0) return 'turn';
    if (Math.abs(p.vx) > 1.6) return 'run';
    if (Math.abs(p.vx) > 0.25) return 'walk';
    return 'idle';
  }

  const ANIM_SPEED = { idle: 24, walk: 12, run: 8, turn: 4 };

  function drawChar(id, pose, t, x, y, facing, alpha) {
    const sp = SPRITES[id];
    const img = IMG[id];
    if (!img || !img.complete || !img.naturalWidth) return;
    const list = sp.poses[pose] || sp.poses.idle;
    const fi = list[Math.floor(t / (ANIM_SPEED[pose] || 6)) % list.length];
    const [fx0, fy0, fw, fh, ax] = sp.frames[fi];
    const s = DRAW_H / sp.idleH;
    const dw = fw * s;
    const dh = fh * s;
    // 走りと歩きは、こまが少ないので上下に少し弾ませる
    const bob = pose === 'run' ? -Math.abs(Math.sin(t * 0.4)) * 2.5 : pose === 'walk' ? -Math.abs(Math.sin(t * 0.26)) * 1.2 : 0;
    const breathe = pose === 'idle' ? 1 + Math.sin(t * 0.08) * 0.012 : 1;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y + bob);
    ctx.scale(facing, breathe);
    ctx.drawImage(img, fx0, fy0, fw, fh, -ax * s, -dh, dw, dh);
    ctx.restore();
  }

  function drawPlayer() {
    const x = P.x - camX;
    // 影
    if (P.onGround || P.y > VIEW.ground - 120) {
      ctx.fillStyle = '#00000044';
      ctx.beginPath();
      ctx.ellipse(x, P.onGround ? P.y : groundBelow(P.x, P.y), 16, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const tr of P.trail) drawChar(P.id, 'dash', 0, tr.x - camX, tr.y, tr.facing, tr.life / 30);
    const blink = P.inv > 0 && !P.down && Math.floor(P.inv / 4) % 2 === 0;
    drawChar(P.id, poseOf(P), P.animT, x, P.y, P.facing, blink ? 0.45 : 1);
  }

  function groundBelow(x, y) {
    let best = VIEW.ground + 60;
    for (const s of stage.solids) if (x >= s.x && x <= s.x + s.w && s.y >= y - 1 && s.y < best) best = s.y;
    return best;
  }

  function render() {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (!stage) {
      ctx.fillStyle = '#0b0a1e';
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const sx = shake > 0.5 ? (Math.random() - 0.5) * shake : 0;
    const sy = shake > 0.5 ? (Math.random() - 0.5) * shake : 0;
    const cam = Math.round(camX * scale) / scale;
    backdrop.draw(ctx, cam);
    ctx.save();
    ctx.translate(sx, sy);
    const T = backdrop.theme;
    for (const s of stage.solids) NS.drawSolid(ctx, s, T, cam);
    stage.signs.forEach((s) => NS.drawSign(ctx, s.x, cam));
    stage.checkpoints.forEach((cx, i) => NS.drawCheckpoint(ctx, cx, cam, i <= cpIndex));
    if (!stage.boss) NS.drawGoal(ctx, stage.length - 60, cam, tick, T.accent);
    for (const it of items) if (!it.got) NS.drawItem(ctx, it, cam, tick);
    if (boss) NS.drawBoss(ctx, boss, cam, tick);
    for (const e of enemies) NS.drawEnemy(ctx, e, cam, tick);
    for (const f of fx) if (f.kind === 'ring' || f.kind === 'swirl') NS.drawFx(ctx, f, cam);
    drawPlayer();
    for (const s of shots) NS.drawShot(ctx, s, cam, tick);
    for (const r of rings) NS.drawRing(ctx, r, cam);
    for (const f of fx) if (f.kind !== 'ring' && f.kind !== 'swirl') NS.drawFx(ctx, f, cam);
    ctx.restore();
    backdrop.front(ctx, tick);
    if (DEBUG) {
      ctx.fillStyle = '#fff';
      ctx.font = '10px monospace';
      ctx.fillText(`x${P.x.toFixed(0)} y${P.y.toFixed(0)} ${poseOf(P)}`, 4, 12);
    }
  }

  // ---------- 画面の部品 ----------
  const hudEl = {
    face: $('#hudFace'), name: $('#hudName'), hp: $('#hudHp'), gauge: $('#gauge'), stage: $('#hudStage'), score: $('#hudScore'),
  };
  const last = {};
  function setFace(el, id, n) {
    el.dataset.char = id;
    el.style.setProperty('--x', (n * 25) + '%');
  }
  function updateHud(force) {
    if (!P) return;
    const c = CHARS[P.id];
    const face = R.pickFace(P);
    const vals = { id: P.id, face, hp: P.hp, g: Math.floor(P.gauge), stage: stageNo, score };
    if (force || vals.id !== last.id) {
      hudEl.name.textContent = c.name;
      document.documentElement.style.setProperty('--me', c.color);
    }
    if (force || vals.id !== last.id || vals.face !== last.face) setFace(hudEl.face, P.id, face);
    if (force || vals.hp !== last.hp) {
      hudEl.hp.replaceChildren(...Array.from({ length: MAX_HP }, (_, i) => {
        const b = document.createElement('i');
        if (i < P.hp) b.className = 'on';
        return b;
      }));
      hudEl.hp.setAttribute('aria-label', `体力 ${P.hp} / ${MAX_HP}`);
    }
    if (force || vals.g !== last.g) {
      hudEl.gauge.style.setProperty('--g', (vals.g / GAUGE_MAX) * 100 + '%');
      hudEl.gauge.classList.toggle('ready', vals.g >= SKILL_COST);
      hudEl.gauge.setAttribute('aria-label', `ゲージ ${vals.g} / ${GAUGE_MAX}`);
    }
    if (force || vals.stage !== last.stage) hudEl.stage.textContent = `${stageNo + 1}. ${stage.name}`;
    if (force || vals.score !== last.score) hudEl.score.textContent = score.toLocaleString('ja-JP');
    if (boss) $('#bossFill').style.setProperty('--b', (boss.hp / boss.max) * 100 + '%');
    Object.assign(last, vals);
  }

  let hintText = '';
  function setHint(t) {
    if (t === hintText) return;
    hintText = t;
    const el = $('#hint');
    el.textContent = t;
    el.classList.toggle('on', !!t);
  }

  let bannerTimer = 0;
  function showBanner(big, small) {
    $('#bannerBig').textContent = big;
    $('#bannerSmall').textContent = small;
    const b = $('#banner');
    b.hidden = false;
    b.classList.remove('go');
    void b.offsetWidth;
    b.classList.add('go');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { b.hidden = true; }, 2200);
  }

  // スキルのカットイン（バストアップの絵が斜めの帯で横切る）
  let cutTimer = 0;
  function cutIn(id, name) {
    const el = $('#cutin');
    el.dataset.char = id;
    $('#cutinImg').src = `assets/chars/${id}-bust.jpg`;
    $('#cutinName').textContent = name;
    el.hidden = false;
    el.classList.remove('go');
    void el.offsetWidth;
    el.classList.add('go');
    clearTimeout(cutTimer);
    cutTimer = setTimeout(() => { el.hidden = true; }, 900);
  }

  // 物語の会話
  let storyLines = [];
  let storyAt = 0;
  let storyDone = null;
  function whoOf(w) {
    if (w === 'self') return lead();
    const m = mates();
    return { mate1: m[0], mate2: m[1], mate3: m[2] }[w] || lead();
  }
  function showStory(lines, done) {
    storyLines = lines;
    storyAt = 0;
    storyDone = done;
    setMode('story');
    $('#story').hidden = false;
    showLine();
  }
  function showLine() {
    const l = storyLines[storyAt];
    const id = whoOf(l.who);
    setFace($('#storyFace'), id, l.face);
    $('#storyName').textContent = CHARS[id].name;
    $('#storyName').style.color = CHARS[id].color;
    $('#storyText').textContent = l.text;
    S.play('talk');
  }
  function nextLine() {
    storyAt++;
    if (storyAt >= storyLines.length) {
      $('#story').hidden = true;
      const d = storyDone;
      storyDone = null;
      if (d) d();
      return;
    }
    showLine();
  }
  $('#btnStory').addEventListener('click', () => { if (mode === 'story') nextLine(); });

  // ---------- 重ねる画面 ----------
  const OVERLAYS = ['loading', 'title', 'howto', 'pause', 'clear', 'over', 'ending'];
  function setMode(m) {
    mode = m;
    for (const id of OVERLAYS) $('#' + id).hidden = id !== m;
    document.body.classList.toggle('playing', m === 'play' || m === 'story' || m === 'pause');
    $('#upd').classList.toggle('show', OVERLAYS.includes(m) && m !== 'loading');
    if (m === 'title') renderTitle();
    held.clear();
    tapped.clear();
    const first = m !== 'play' && m !== 'story' && $('#' + m) && $('#' + m).querySelector('.b-hot');
    // 合言葉の入力画面が出ている間は、入力欄から注目を奪わない
    if (first && !document.getElementById('gate') && !matchMedia('(pointer: coarse)').matches) first.focus({ preventScroll: true });
  }

  function renderTitle() {
    const box = $('#picks');
    box.replaceChildren();
    for (const id of ORDER) {
      const c = CHARS[id];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pick';
      b.dataset.char = id;
      b.setAttribute('aria-pressed', String(id === lead()));
      const f = document.createElement('span');
      f.className = 'face';
      setFace(f, id, id === lead() ? 1 : 0);
      const nm = document.createElement('b');
      nm.textContent = c.name;
      const tg = document.createElement('small');
      tg.textContent = c.tag;
      b.append(f, nm, tg);
      if (SAVE.cleared.includes(id)) {
        const m = document.createElement('i');
        m.className = 'pick-done';
        m.textContent = 'クリア';
        b.append(m);
      }
      b.addEventListener('click', () => {
        SAVE.lead = id;
        save();
        S.unlock();
        S.play('talk');
        renderTitle();
      });
      box.append(b);
    }
    const c = CHARS[lead()];
    $('#introImg').src = `assets/chars/${lead()}-bust.jpg`;
    $('#introImg').alt = `${c.name}のバストアップ`;
    $('#introName').textContent = c.name;
    $('#introName').style.color = c.color;
    $('#introText').textContent = c.text;
    $('#introSkill').textContent = c.skillName;
    $('#introSkillText').textContent = c.skillText;
    $('#introTrait').textContent = c.trait;
    const r = SAVE.reached[lead()] || 0;
    $('#btnCont').hidden = r <= 0;
    $('#contLabel').textContent = `ステージ${r + 1}`;
    $('#titleBest').textContent = SAVE.best.toLocaleString('ja-JP');
  }

  function showClear(bonus) {
    const c = CHARS[P.id];
    const lines = ['この調子で、ステージまで！', 'まだ走れる。次へ行こう', 'あと少し。音を取り戻そう'];
    $('#clearImg').src = `assets/chars/${P.id}-bust.jpg`;
    $('#clearImg').alt = `${c.name}のバストアップ`;
    $('#clearName').textContent = c.name;
    $('#clearName').style.color = c.color;
    $('#clearLine').textContent = lines[stageNo % lines.length];
    $('#clearStage').textContent = stage.name;
    $('#clearBonus').textContent = bonus.toLocaleString('ja-JP');
    $('#clearScore').textContent = score.toLocaleString('ja-JP');
    setMode('clear');
  }

  function showEnding() {
    S.bgm(0);
    const box = $('#endFaces');
    box.replaceChildren(...[lead(), ...mates()].map((id) => {
      const im = document.createElement('img');
      im.src = `assets/chars/${id}-bust.jpg`;
      im.alt = CHARS[id].name;
      im.width = 90;
      im.height = 124;
      return im;
    }));
    $('#endText').textContent = `${CHARS[lead()].name}たち 4 人が屋上に立つと、街に音が戻ってきた。今夜のライブは、予定どおり幕が上がる。`;
    $('#endScore').textContent = score.toLocaleString('ja-JP');
    setMode('ending');
  }

  function toTitle() {
    S.bgm(-1);
    SAVE.best = Math.max(SAVE.best, score);
    save();
    stage = null;
    P = null;
    setMode('title');
  }

  function newGame(from) {
    S.unlock();
    score = 0;
    P = null;
    cpIndex = -1;
    startStage(from || 0, false);
  }

  $('#btnStart').addEventListener('click', () => newGame(0));
  $('#btnCont').addEventListener('click', () => newGame(SAVE.reached[lead()] || 0));
  $('#btnHowto').addEventListener('click', () => setMode('howto'));
  $('#btnHowtoBack').addEventListener('click', () => setMode('title'));
  $('#btnPause').addEventListener('click', () => togglePause());
  $('#btnResume').addEventListener('click', () => togglePause());
  $('#btnQuit').addEventListener('click', toTitle);
  $('#btnRetry').addEventListener('click', () => startStage(stageNo, cpIndex >= 0, true));
  $('#btnOverTitle').addEventListener('click', toTitle);
  $('#btnNext').addEventListener('click', () => startStage(stageNo + 1, false));
  $('#btnClearTitle').addEventListener('click', toTitle);
  $('#btnEndTitle').addEventListener('click', toTitle);
  const muteBtn = $('#btnMute');
  function renderMute() {
    muteBtn.setAttribute('aria-pressed', String(SAVE.mute));
    muteBtn.textContent = SAVE.mute ? '消音' : '音あり';
    muteBtn.setAttribute('aria-label', SAVE.mute ? '音を出す' : '音を消す');
  }
  muteBtn.addEventListener('click', () => {
    SAVE.mute = !SAVE.mute;
    S.setMuted(SAVE.mute);
    save();
    renderMute();
  });

  function togglePause() {
    if (mode === 'play') {
      setMode('pause');
      S.setMuted(true);
    } else if (mode === 'pause') {
      setMode('play');
      S.setMuted(SAVE.mute);
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') togglePause(); });

  // ---------- ループ ----------
  let acc = 0;
  let lastT = 0;
  const STEP = 1000 / 60;
  function loop(now) {
    requestAnimationFrame(loop);
    if (!lastT) lastT = now;
    acc += Math.min(100, now - lastT);
    lastT = now;
    while (acc >= STEP) {
      acc -= STEP;
      pollInput();
      if (pressed.pause && (mode === 'play' || mode === 'pause')) togglePause();
      if (mode === 'story' && (pressed.jump || pressed.attack || pressed.ok)) nextLine();
      else if (mode === 'play') update();
    }
    // 重ねる画面の後ろにもゲーム画面を描く（大きさが変わると消えるため）
    if (stage && P) render();
  }

  // ---------- 始める ----------
  S.setMuted(SAVE.mute);
  renderMute();
  resize();
  loadImages().then(() => {
    resize();
    if (DEBUG && params.has('stage')) {
      const n = clamp(parseInt(params.get('stage'), 10) || 0, 0, STAGES.length - 1);
      newGame(n);
    } else setMode('title');
    requestAnimationFrame(loop);
  });

  // テスト用（?debug のときだけ）: 画面を描いて確かめるために中を見せる
  if (DEBUG) window.NeonDebug = { get P() { return P; }, get enemies() { return enemies; }, get boss() { return boss; }, get mode() { return mode; }, startStage, update, render, setMode, nextLine, showClear: () => showClear(1000), showEnding, cutIn, input: (a) => tapped.add(a), hold: (a, on) => (on ? held.add(a) : held.delete(a)) };
})();
