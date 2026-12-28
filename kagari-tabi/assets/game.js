// カガリタビ: 本体。入力（タッチ・キー・ゲームパッド）、体の動き、動作のこま送り、攻撃と技、敵とボス、
// レベルと休憩所、進行、描画、画面の切り替え。
// 決まりは rules.js、ステージは levels.js、こまの位置は sprites.js、背景と敵の絵は art.js、音は audio.js。
(function () {
  'use strict';
  const NS = window.Kagari;
  const R = NS;
  const { VIEW, PHYS, DRAW_S, HURT, ATTACKS, AIR_KICK, UNLOCK, SKILL_COST, KNEE_COST, EXP, SHOP } = R;
  const { STAGES, STORY, BOSS, SPRITE } = NS;
  const CL = { ...SPRITE.clips, knee: R.kneeClip(SPRITE.clips) };
  const S = NS.Audio;
  const $ = (s) => document.querySelector(s);
  const W = VIEW.w;
  const H = VIEW.h;
  const SAVE_KEY = 'kagari-tabi-v1';
  const params = new URLSearchParams(location.search);
  const DEBUG = params.has('debug');

  // 古いブラウザ向け: roundRect がなければ角の丸くない四角で代わりに描く
  if (!CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); };
  }

  const canvas = $('#screen');
  const ctx = canvas.getContext('2d');
  let scale = 1;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let heldShot = null;

  // 画面の大きさに合わせて、キャンバスの実際の点の数を決める（端末の画素の細かさまで使い、絵をにじませない）
  function resize() {
    const r = canvas.getBoundingClientRect();
    // 横持ちで object-fit: contain が作る左右の余白には技名を置かない。
    $('#frame').style.setProperty('--scene-width', Math.min(r.width, r.height * W / H) + 'px');
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.max(W, Math.round(r.width * dpr));
    canvas.width = w;
    canvas.height = Math.round((w * H) / W);
    scale = canvas.width / W;
    heldShot = null;
  }
  window.addEventListener('resize', resize);

  // ---------- 保存 ----------
  let SAVE = R.defaultSave();
  try { SAVE = R.loadSave(localStorage.getItem(SAVE_KEY), STAGES.length); } catch (e) { SAVE = R.defaultSave(); }
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(SAVE)); } catch (e) { /* 保存できなくても遊べる */ }
  }

  // ---------- 絵の読み込み ----------
  // どの主人公も同じこま番号と打点を使う。絵と座標は主人公ごとにまとめて替える。
  // files は読み込む絵（sheet はこまを並べた絵、motion・sweep はモミジとリンだけにある、新たに描いた移動としゃがみの絵）。
  // front は止まっているときにこちらを向く、向き替えの何こま目か
  const heroes = {
    momiji: {
      id: 'momiji', cutinSrc: 'assets/chars/momiji-cutin.webp',
      name: 'モミジ', frames: SPRITE.frames, front: R.STAND.front, face: 'assets/chars/face.webp', stand: 'assets/chars/stand.webp',
      files: { sheet: 'assets/chars/hero.webp', motion: 'assets/chars/motion.webp', sweep: 'assets/chars/sweep.webp' },
    },
    rin: {
      id: 'rin',
      name: 'リン', frames: NS.RIN_FRAMES, front: R.STAND.front, face: 'assets/chars/rin-face.webp', stand: 'assets/chars/rin-stand.webp',
      files: { sheet: 'assets/chars/rin-hero.webp', motion: 'assets/chars/rin-motion.webp', sweep: 'assets/chars/rin-sweep.webp' },
    },
  };
  let hero = heroes.momiji;
  const choices = document.querySelectorAll('input[name="hero"]');
  // 絵は選んだ主人公の分だけ、選んだときに読み込む（全員分を最初に読むと、スマホでは始まるまで待たされる）
  function loadHero(h) {
    if (!h.ready) {
      // 追加の表情がなくても開始を待たせない。
      if (h.cutinSrc) {
        h.cutin = new Image();
        h.cutin.src = h.cutinSrc;
      }
      h.ready = Promise.all(Object.entries(h.files).map(([key, src]) => new Promise((resolve) => {
        const image = new Image();
        h[key] = image;
        image.onload = image.onerror = () => resolve();
        image.src = src;
      }))).then(() => {
        h.ok = !!(h.frames && h.sheet.naturalWidth);
        return h.ok;
      });
    }
    return h.ready;
  }
  const heroLoaded = (h) => !!h.ok;

  function selectHero(id) {
    hero = heroes[id];
    document.body.dataset.hero = id;
    for (const input of choices) input.checked = input.value === id;
    for (const img of document.querySelectorAll('.title-art img, .end-art')) {
      img.src = hero.stand;
      img.alt = '主人公' + hero.name + 'の立ち姿';
    }
    $('.hud-face').src = hero.face;
    $('.hud-face').alt = hero.name;
    $('.hud-name').textContent = hero.name;
    $('.clear-say b').textContent = hero.name;
    // 絵が届くまでは旅を始められないようにする
    const startBtns = [$('#btnStart'), $('#btnCont')];
    const note = $('#heroNote');
    const wait = !heroLoaded(hero);
    for (const b of startBtns) b.disabled = wait;
    if (wait) note.textContent = hero.name + 'の絵を読み込んでいます';
    const h = hero;
    loadHero(h).then((ok) => {
      if (hero !== h) return;
      for (const b of startBtns) b.disabled = !ok;
      note.textContent = ok ? '進行とレベルは二人で共有' : h.name + 'の絵を読み込めません。再読み込みしてください。';
    });
  }

  for (const input of choices) {
    input.addEventListener('change', () => {
      if (mode !== 'title' || !input.checked || input.disabled) return;
      selectHero(input.value);
      SAVE.hero = input.value;
      save();
      renderTitle(); // 「はじめから」の確認中でも、主人公を替えたら確認し直す。
    });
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
  window.addEventListener('blur', () => { held.clear(); touchHeld.clear(); stickReset(); });

  // 操作盤: 指の下にある部品を、指ごとに覚える（指を滑らせても追いかける）。移動は左のスティック、右は跳ぶ・攻撃・技・駆
  const pad = $('#pad');
  const stickEl = $('#stick');
  const stickBase = $('#stickBase');
  const stickKnob = $('#stickKnob');
  // stick.id: スティックを押さえている指。ox, oy: 指を置いた所（スティックの土台の中心）。inp: R.stickInput の結果
  const stick = { id: null, ox: 0, oy: 0, inp: null };
  function actAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const a = el && el.closest('[data-act]');
    return a && pad.contains(a) ? a.dataset.act : null;
  }
  function touchSet(e) {
    const act = actAt(e.clientX, e.clientY);
    const before = touchHeld.get(e.pointerId);
    if (act && act !== before) tapped.add(act);
    if (act) touchHeld.set(e.pointerId, act);
    else touchHeld.delete(e.pointerId);
    S.unlock();
  }
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    resetZoom();
    if (stickEl.contains(e.target)) return;
    try { pad.setPointerCapture(e.pointerId); } catch (err) { /* 古い端末 */ }
    touchSet(e);
  });
  pad.addEventListener('pointermove', (e) => { if (touchHeld.has(e.pointerId)) touchSet(e); });
  const lift = (e) => touchHeld.delete(e.pointerId);
  pad.addEventListener('pointerup', lift);
  pad.addEventListener('pointercancel', lift);
  pad.addEventListener('contextmenu', (e) => e.preventDefault());

  // スティック: 押さえた所に土台を出し、そこからのずれで動く（土台の場所を探さなくてよいように）
  function stickMove(e) {
    const dx = e.clientX - stick.ox;
    const dy = e.clientY - stick.oy;
    stick.inp = R.stickInput(dx, dy);
    const r = R.STICK.radius;
    stickKnob.style.transform = `translate(${(stick.inp.nx * r).toFixed(1)}px,${(stick.inp.ny * r).toFixed(1)}px)`;
  }
  function stickEnd(e) {
    if (e.pointerId === stick.id) stickReset();
  }
  function stickReset() {
    stick.id = null;
    stick.inp = null;
    stickEl.classList.remove('on');
    stickBase.style.left = '';
    stickBase.style.top = '';
    stickKnob.style.transform = '';
  }
  stickEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    // 前の指を見失っていても、新しく押さえた指で取り直す。
    // Why not 押さえている間は新しい指を無視する: 離した合図を取りこぼすと、二度とスティックが効かなくなる（2026-12-27 本人の報告）
    try { stickEl.setPointerCapture(e.pointerId); } catch (err) { /* 古い端末 */ }
    const box = stickEl.getBoundingClientRect();
    const half = stickBase.offsetWidth / 2 || 48;
    // 土台がスティックの枠からはみ出さないよう、置く所を枠の内側に寄せる
    const cx = clamp(e.clientX - box.left, Math.min(half, box.width / 2), Math.max(box.width - half, box.width / 2));
    const cy = clamp(e.clientY - box.top, Math.min(half, box.height / 2), Math.max(box.height - half, box.height / 2));
    stick.id = e.pointerId;
    stick.ox = box.left + cx;
    stick.oy = box.top + cy;
    stickBase.style.left = `${cx}px`;
    stickBase.style.top = `${cy}px`;
    stickEl.classList.add('on');
    stickMove(e);
    S.unlock();
  });
  // 指を追う・離すは window で受ける。iPhone の Safari では、押さえている間に pointer capture が外れることがあり、
  // そのまま別の部品の上で指を離すと、スティックには離した合図が届かない
  window.addEventListener('pointermove', (e) => { if (e.pointerId === stick.id) stickMove(e); });
  window.addEventListener('pointerup', stickEnd);
  window.addEventListener('pointercancel', stickEnd);
  // 念のため、タッチの側でも確かめる。スティックの上に置いた指が 1 本もなくなったら離したことにし、
  // 画面から指がすべて離れたら操作盤のボタンも離したことにする（どちらも押されたまま残らないように）
  const touchEnded = (e) => {
    const rest = Array.from(e.touches || []);
    if (stick.id !== null && !rest.some((t) => t.target instanceof Node && stickEl.contains(t.target))) stickReset();
    if (!rest.length) touchHeld.clear();
  };
  document.addEventListener('touchend', touchEnded);
  document.addEventListener('touchcancel', touchEnded);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { stickReset(); touchHeld.clear(); } });

  // iPhone の Safari は、touch-action: none を付けていても、操作盤を素早く続けて叩くと画面を拡大することがある。
  // 拡大されると操作盤とゲーム画面の上では 2 本指でも戻せない（どちらも touch-action: none）ので、
  // タッチそのものの既定の動き（拡大・スクロール・クリックへの読み替え）を止める。押した判定は pointer のほうで取っている。
  // Why not viewport の user-scalable=no だけ: iPhone の Safari は無視する。
  const stopTouch = (e) => { if (e.cancelable) e.preventDefault(); };
  for (const el of [pad, canvas]) {
    for (const type of ['touchstart', 'touchmove', 'touchend']) el.addEventListener(type, stopTouch, { passive: false });
  }
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, (e) => { if (document.body.classList.contains('playing')) e.preventDefault(); }, { passive: false });
  }
  // 遊んでいる間に続けて叩いたときは、ボタンと入力欄以外ではダブルタップを読み替えさせない（上の帯や余白での拡大を止める）
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = performance.now();
    const quick = now - lastTouchEnd < 350;
    lastTouchEnd = now;
    if (!quick || !e.cancelable || !document.body.classList.contains('playing')) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t && t.closest('button, a, input, label, select, textarea')) return;
    e.preventDefault();
  }, { passive: false });

  // それでも拡大されたら、遊んでいる間は元の倍率に戻す。viewport の指定を一度だけ書き換えると、Safari は倍率を 1 に戻す
  const viewportMeta = document.querySelector('meta[name="viewport"]');
  const viewportBase = viewportMeta ? viewportMeta.content : '';
  let zoomFix = 0;
  function resetZoom() {
    const vv = window.visualViewport;
    if (!viewportMeta || !vv || vv.scale <= 1.01 || zoomFix) return;
    viewportMeta.content = `${viewportBase},maximum-scale=1`;
    zoomFix = setTimeout(() => {
      viewportMeta.content = viewportBase;
      zoomFix = 0;
    }, 300);
    window.scrollTo(0, 0);
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => { if (document.body.classList.contains('playing')) resetZoom(); });
  }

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
    const si = stick.inp;
    if (si) {
      if (si.left) now.left = true;
      if (si.right) now.right = true;
      if (si.down) now.down = true;
    }
    // スティックは倒し方で歩きと走りを分ける（null: キーやゲームパッドのように、押し続けると走る）
    now.stick = si && (si.left || si.right) ? (si.run ? 'run' : 'walk') : null;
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
  let P = null; // 主人公
  let RUN = null; // 旅の間のレベル・経験値・紫晶・強化（ステージをクリアすると SAVE に書く）
  let ST = null; // RUN から出した最大体力・攻撃力・最大魔力
  let enemies = [];
  let items = [];
  let shots = [];
  let orbs = [];
  let fx = [];
  let boss = null;
  let camX = 0;
  let tick = 0;
  let cpIndex = -1;
  let overTimer = 0;
  let bossLock = false;
  let shake = 0;
  let hitStop = 0;
  let stageGems = 0;
  let actId = 0;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function newPlayer(x) {
    return {
      x, y: VIEW.ground, w: 18, h: 70, vx: 0, vy: 0, onGround: true, facing: 1,
      hp: ST.maxHp, mp: 0, jumpBuf: 0, coyote: 0, cut: false, airDash: true,
      act: null, lastAtk: '', sinceAtk: 99, inv: 0, hurt: 0,
      moveT: 0, stride: R.MOTION.step / 2, stopT: 0, landT: 0, jumping: false, drop: 0, down: false, safeX: x, trail: [], ghosts: [], lastPose: null,
      anim: { key: '', t: 0 }, regen: 0, joy: 0,
      turn: null, sway: null,
      // crouch: しゃがんでいる。downAgo: 下を離してからの刻み（コマンド技の受け付け）。idleT: 止まっている刻み。combo: 続けて当てた回数
      crouch: false, downAgo: 99, idleT: 0, combo: 0, lastHitT: -999,
    };
  }

  function refreshStats() {
    ST = R.statsFor(RUN.lv, RUN.upHp, RUN.upAtk);
  }

  function makeEnemy(def, k) {
    const hpUp = 1 + stageNo * 0.4;
    const base = { type: def.type, x: def.x, y: def.y, vx: 0, vy: 0, w: 24, h: 28, face: -1, t: k * 17, flash: 0, kb: 0, dying: 0, seed: k * 7, onGround: false };
    if (def.type === 'kiri') return { ...base, hp: Math.round(3 * hpUp), speed: 0.5 + stageNo * 0.1 };
    if (def.type === 'hibana') return { ...base, hp: Math.round(2 * hpUp), w: 26, h: 20, baseY: def.y - 10, baseX: def.x, dive: 0, dec: 0, cool: 60 };
    return { ...base, type: 'ishi', hp: Math.round(5 * hpUp), w: 30, h: 44, cool: 90 + (k % 3) * 30, charge: 0 };
  }

  const touchDmg = () => (stageNo >= 2 ? 2 : 1);

  // fromCp: 篝火からやり直す。retry: 倒れてやり直す（体力を満たし、会話を飛ばし、起き上がりの動作から始める）
  function startStage(n, fromCp, retry) {
    stageNo = n;
    stage = STAGES[n];
    backdrop = NS.makeBackdrop(stage.theme);
    refreshStats();
    const keepMp = P && !retry ? P.mp : 0;
    const startX = fromCp && cpIndex >= 0 ? stage.checkpoints[cpIndex] : 40;
    P = newPlayer(startX);
    P.mp = Math.min(ST.maxMp, keepMp);
    if (!fromCp) cpIndex = -1;
    if (!fromCp || !retry) stageGems = 0;
    enemies = stage.enemies.filter((e) => !fromCp || e.x > startX + 160).map(makeEnemy);
    // 篝火からやり直すときは、倒れる前に拾った物を拾ったままにする（同じ紫晶を 2 度数えないように）
    if (!(fromCp && retry && items.length)) items = stage.items.map((i) => ({ ...i, got: fromCp && i.x < startX }));
    shots = [];
    orbs = [];
    fx = [];
    boss = null;
    bossLock = false;
    camX = clamp(P.x - 180, 0, stage.length - W);
    tick = 0;
    overTimer = 0;
    $('#bossBar').hidden = true;
    S.bgm(stage.bgm);
    if (retry) startAct('rise');
    updateHud(true);
    if (!fromCp) showBanner(stage.name, `ステージ ${n + 1}`);
    if (!retry && STORY[n]) showStory(STORY[n], () => setMode('play'));
    else setMode('play');
  }

  // ---------- 動作 ----------
  // act は今している動作: attack（name で ATTACKS を引く）・counter・skill・dash・air（跳び蹴り）・pickup・rise・win
  function startAct(kind, name) {
    P.act = { kind, name: name || kind, t: 0, id: ++actId, hits: [], done: new Set(), buf: false, cast: false, got: false };
    if (kind === 'skill' || kind === 'knee') P.act.cutinRight = P.x - camX < W / 2;
    return P.act;
  }

  function actClip(a) {
    if (a.kind === 'attack') return ATTACKS[a.name].clip;
    return a.kind;
  }

  // 動けない動作（このあいだは左右・跳ぶ・攻撃を受け付けない）
  const LOCKED = new Set(['counter', 'skill', 'knee', 'pickup', 'rise', 'win']);

  // ---------- 主人公の動き ----------
  function invincible() {
    if (P.inv > 0 || P.down) return true;
    const a = P.act;
    if (!a) return false;
    if (a.kind === 'dash' || a.kind === 'pickup' || a.kind === 'rise' || a.kind === 'win') return true;
    // かわして反撃: かわす姿勢（素材の「かわす」の合図）のあいだは当たらない
    if (a.kind === 'counter') return a.t <= R.eventTimes(CL.counter, 'evade')[0].to;
    // 昇り膝: 膝を突き上げるまでは当たらない（飛び込んで来た敵を返せる）
    if (a.kind === 'knee') return a.t <= R.eventTimes(CL.knee, 'strike')[0].to;
    return false;
  }

  function hurtPlayer(dmg, fromX) {
    if (mode !== 'play' || invincible()) return;
    // しゃがんで構えていれば、正面からの攻撃を防ぐ（痛さが半分、1 なら受けない）
    const left = R.guardedDamage(dmg, P.crouch, P.facing, P.x, fromX);
    if (left < dmg) {
      addFx({ kind: 'spark', x: P.x + P.facing * 16, y: P.y - 40, life: 12, seed: tick, color: '#ffe08a' });
      addFx({ kind: 'pop', x: P.x, y: P.y - R.DRAW_H - 6, text: 'ガード', life: 30, color: '#ffe08a' });
      P.vx = (P.x < fromX ? -1 : 1) * 2;
      if (left <= 0) {
        P.inv = 24;
        S.play('cancel');
        return;
      }
      dmg = left;
    }
    P.combo = 0;
    P.hp -= dmg;
    P.hurt = 34;
    P.inv = 90;
    P.act = null;
    const dir = P.x < fromX ? -1 : 1;
    P.vx = dir * 2.6;
    P.vy = P.onGround ? -3 : P.vy;
    S.play('hurt');
    shake = 6;
    if (P.hp <= 0) {
      P.hp = 0;
      P.down = true;
      P.vx = dir * 1.5;
      overTimer = 110;
      S.stop();
      S.play('over');
    }
  }

  function updatePlayer() {
    if (P.down) {
      P.vx *= 0.9;
      P.vy = Math.min(P.vy + PHYS.g, PHYS.maxFall);
      R.moveBody(P, stage.solids, false);
      advanceAnim();
      return;
    }
    const dir = (btn.right ? 1 : 0) - (btn.left ? 1 : 0);
    const a = P.act;
    const locked = (a && LOCKED.has(a.kind)) || P.hurt > 14;
    if (P.hurt > 0) P.hurt--;
    if (P.inv > 0) P.inv--;
    if (P.joy > 0) P.joy--;
    P.sinceAtk++;
    // 魔力はゆっくり戻る
    if (++P.regen >= 90) {
      P.regen = 0;
      P.mp = Math.min(ST.maxMp, P.mp + 1);
    }

    // 下を離してからの刻み（下 → 前 → 攻 のコマンド技に使う）
    if (btn.down) P.downAgo = 0;
    else if (P.downAgo < 99) P.downAgo++;
    // しゃがむ: 地面で下を押している間。しゃがみ攻撃の間もしゃがんだまま
    P.crouch = P.onGround && btn.down && !locked && (!a || (a.kind === 'attack' && ATTACKS[a.name].crouch));

    const busyAtk = a && (a.kind === 'attack' || a.kind === 'dash');
    // 向き
    const from = P.facing;
    const idleBefore = P.idleT;
    if (dir && !locked && !busyAtk && dir !== P.facing) {
      P.facing = dir;
      P.moveT = Math.min(P.moveT, 4);
    }

    // 駆: 左右に倒しながらならダッシュ。何も押さずに地面にいれば「かわして反撃」（レベル 2 から）
    if (pressed.dash && !locked && !(a && a.kind === 'dash')) {
      if (!dir && P.onGround && RUN.lv >= UNLOCK.counter) {
        startAct('counter');
        P.vx = 0;
        S.play('evade');
      } else if (P.onGround || P.airDash) {
        if (dir) P.facing = dir;
        if (!P.onGround) P.airDash = false;
        startAct('dash');
        S.play('dash');
        addFx({ kind: 'dust', x: P.x, y: P.y, life: 16, dir: -P.facing });
      }
    }

    const cur = P.act;
    if (cur && cur.kind === 'dash') {
      // 素材のダッシュ（ため・飛び出し・制動）に合わせて、飛び出しの間だけ速く進む
      const len = R.clipLength(CL.dash);
      P.vx = cur.t >= 4 && cur.t < len - 6 ? P.facing * PHYS.dash : P.vx * 0.8;
      if (!P.onGround) P.vy = Math.min(P.vy, 0.5);
      if (tick % 3 === 0 && cur.t >= 4 && cur.t < len - 6) P.trail.push({ x: P.x, y: P.y, facing: P.facing, life: 10, fi: currentFrame().fi });
      if (cur.t >= len) P.act = null;
    } else if (locked || P.crouch || (cur && cur.kind === 'attack')) {
      P.vx *= P.onGround ? 0.7 : 0.95;
      P.moveT = 0;
    } else {
      // 歩き → 走り
      if (dir) {
        P.moveT++;
        if (btn.stick === 'run') P.moveT = Math.max(P.moveT, PHYS.runAfter);
        else if (btn.stick === 'walk') P.moveT = Math.min(P.moveT, PHYS.runAfter - 1);
      } else {
        if (P.moveT > 0 && P.onGround) {
          P.stopT = 6;
        }
        P.moveT = 0;
      }
      const speed = P.moveT >= PHYS.runAfter ? PHYS.run : PHYS.walk;
      if (dir) P.vx += clamp(dir * speed - P.vx, -PHYS.accel, PHYS.accel);
      else P.vx *= P.onGround ? PHYS.friction : 0.92;
      if (Math.abs(P.vx) < 0.05) P.vx = 0;
    }
    if (P.stopT > 0) P.stopT--;
    if (dir) P.stopT = 0;

    // 跳ぶ（押した少し後に着地しても受け付ける。足場を出た直後も跳べる）
    if (pressed.jump) P.jumpBuf = PHYS.jumpBuffer;
    else if (P.jumpBuf > 0) P.jumpBuf--;
    const canJump = !locked && !(P.act && (P.act.kind === 'attack' || P.act.kind === 'dash'));
    if (P.jumpBuf > 0 && canJump) {
      if (btn.down && P.onGround && onOneway()) {
        P.drop = 12;
        P.jumpBuf = 0;
        P.onGround = false;
      } else if (P.onGround || P.coyote > 0) {
        P.vy = -PHYS.jump;
        P.jumping = true;
        P.coyote = 0;
        P.jumpBuf = 0;
        P.cut = false;
        P.onGround = false;
        P.stopT = 0;
        S.play('jump');
      }
    }
    if (!btn.jump && P.vy < -3 && !P.cut) {
      P.vy *= 0.55;
      P.cut = true;
    }
    if (!(P.act && P.act.kind === 'dash' && !P.onGround)) P.vy = Math.min(P.vy + PHYS.g, PHYS.maxFall);
    if (P.drop > 0) P.drop--;

    const wasGround = P.onGround;
    const prevX = P.x;
    R.moveBody(P, stage.solids, P.drop > 0);
    if (P.onGround) {
      P.coyote = PHYS.coyote;
      P.airDash = true;
      P.jumping = false;
      if (P.landT > 0) P.landT--;
      if (!wasGround) {
        P.landT = R.MOTION.landing;
        P.stride = 0;
        addFx({ kind: 'dust', x: P.x, y: P.y, life: 14, dir: 1 });
        if (P.act && P.act.kind === 'air') P.act = null;
      }
      if (P.moveT && R.landingFrame(P.landT, true) == null) P.landT = 0;
      if (!onOneway()) P.safeX = P.x;
    } else if (P.coyote > 0) P.coyote--;
    if (!P.onGround) P.landT = 0;

    // 止まっている刻み（しばらく止まると立ち絵に近い姿でこちらを向く）
    P.idleT = P.onGround && !P.act && !P.crouch && !P.hurt && !P.moveT && Math.abs(P.vx) < 0.05 && !P.stopT ? P.idleT + 1 : 0;

    // 端
    const minX = bossLock ? stage.boss.arena[0] + 12 : 10;
    const maxX = bossLock ? stage.boss.arena[1] - 12 : stage.length - 10;
    if (P.x < minX) { P.x = minX; P.vx = 0; }
    if (P.x > maxX) { P.x = maxX; P.vx = 0; }

    if (P.onGround && wasGround && !P.act) {
      if (!P.moveT) P.stride = R.MOTION.step / 2;
      else P.stride = (P.stride + Math.abs(P.x - prevX)) % (2 * R.MOTION.step);
    }

    // 穴に落ちた
    if (P.y > H + 40) {
      S.play('fall');
      P.x = safeSpot(P.safeX - P.facing * 30);
      P.y = VIEW.ground - 120;
      P.vx = 0;
      P.vy = 0;
      P.inv = 0;
      P.act = null;
      hurtPlayer(2, P.x + P.facing);
      P.vx = 0;
      P.vy = 0;
      P.inv = 90;
    }

    // 攻撃
    if (pressed.attack && !locked) {
      const c = P.act;
      if (c && c.kind === 'attack') c.buf = true;
      else if (!c || c.kind !== 'dash') {
        if (P.onGround) {
          if (R.isCommand(P.downAgo, dir, P.facing)) startAttack('rising');
          else if (btn.down) startAttack('low');
          else startAttack(R.nextAttack(P.lastAtk, P.sinceAtk));
        }
        else if (!c || c.kind !== 'air') {
          startAct('air');
          S.play('kick');
        }
      }
    }
    // 技
    if (pressed.skill && !locked && !(P.act && P.act.kind === 'dash')) {
      if (btn.down && P.onGround && RUN.lv >= UNLOCK.knee) {
        if (P.mp < KNEE_COST) setHint('魔力が足りない（敵に当てる・紫晶を拾うとたまる）', 90);
        else startKnee();
      } else if (RUN.lv < UNLOCK.skill) setHint(`技はレベル ${UNLOCK.skill} で覚える`, 90);
      else if (P.mp < SKILL_COST) setHint('魔力が足りない（敵に当てる・紫晶を拾うとたまる）', 90);
      else startSkill();
    }

    actTick();
    const free = !reduced.matches && P.onGround && !P.act && !P.hurt && !P.crouch && !P.landT && !P.down;
    P.turn = free ? R.nextTurn(P.turn, from, P.facing, idleBefore, dir) : null;
    P.sway = free && !P.turn ? R.idleMotion(P.idleT, P.sway) : null;
    for (const t of P.trail) t.life--;
    P.trail = P.trail.filter((t) => t.life > 0);
    advanceAnim();
  }

  function startAttack(name) {
    startAct('attack', name);
    P.vx *= 0.3;
    if (name === 'rising') {
      P.vx = P.facing * 2.4;
      P.downAgo = 99;
      setHint('灯し突き', 50);
    }
    S.play(name === 'kick' || name === 'rising' || name === 'low' ? 'kick' : 'punch');
  }

  function startKnee() {
    P.mp -= KNEE_COST;
    startAct('knee');
    P.vx = P.facing * R.KNEE_HOP.vx;
    P.vy = R.KNEE_HOP.vy;
    P.onGround = false;
    P.crouch = false;
    P.cut = true; // 跳ボタンを押していなくても、跳び上がりを途中で弱めない
    S.play('kick');
    addFx({ kind: 'dust', x: P.x, y: P.y, life: 14, dir: -P.facing });
    showBanner('昇り膝', '技', P.act.cutinRight);
  }

  function startSkill() {
    P.mp -= SKILL_COST;
    startAct('skill');
    P.vx = 0;
    showBanner('シオンショット', '技', P.act.cutinRight);
  }

  // 動作ごとの時間の進みと、打点・発動の合図
  function actTick() {
    const a = P.act;
    if (!a) return;
    a.t++;
    if (a.kind === 'attack' || a.kind === 'counter' || a.kind === 'knee') {
      const def = ATTACKS[a.kind === 'attack' ? a.name : a.kind];
      if (def.command && a.t > 6) P.vx *= 0.85;
      const clip = def.clip === 'low' ? R.SWEEP : CL[def.clip];
      const wins = R.eventTimes(clip, 'strike');
      wins.forEach((w, i) => {
        if (a.t >= w.from && a.t <= w.to) {
          if (!a.hits[i]) {
            a.hits[i] = new Set();
            if (i > 0) S.play(def.hits[i].strong || i === 2 ? 'kick' : 'punch');
            swing(def.hits[Math.min(i, def.hits.length - 1)]);
          }
          doHits(def.hits[Math.min(i, def.hits.length - 1)], a.hits[i]);
        }
      });
      const len = R.clipLength(clip);
      const lastTo = wins.length ? wins[wins.length - 1].to : len;
      // 次の攻撃を早めに押していれば、最後の打点のあと少しで次へつなぐ
      // しゃがみ攻撃は、下を押したままならしゃがみ攻撃を続ける。コマンド技のあとは続けない
      if (a.kind === 'attack' && a.buf && !def.command && a.t >= lastTo + 4) {
        P.lastAtk = a.name;
        P.sinceAtk = 0;
        startAttack(def.crouch && btn.down ? 'low' : R.nextAttack(a.name, 0));
        return;
      }
      if (a.t >= len) {
        if (a.kind === 'attack') {
          P.lastAtk = a.name;
          P.sinceAtk = 0;
        }
        P.act = null;
      }
    } else if (a.kind === 'air') {
      if (a.t >= 2 && a.t <= 14) {
        if (!a.hits[0]) {
          a.hits[0] = new Set();
          swing(AIR_KICK);
        }
        doHits(AIR_KICK, a.hits[0]);
      }
      if (a.t >= AIR_KICK.dur) P.act = null;
    } else if (a.kind === 'skill') {
      const cast = R.eventTimes(CL.skill, 'cast')[0].from;
      if (!a.cast && a.t >= cast) {
        a.cast = true;
        S.play('skill');
        shots.push({ x: P.x + P.facing * 40, y: P.y - 77, vx: P.facing * 6, dir: P.facing, life: 80, hit: new Set(), w: 34, h: 26, dmg: 3 * ST.atk, pierce: RUN.lv >= UNLOCK.pierce });
        addFx({ kind: 'ring', x: P.x + P.facing * 34, y: P.y - 77, r: 30, life: 16, color: '#b98bff' });
      }
      if (a.t >= R.clipLength(CL.skill)) P.act = null;
    } else if (a.kind === 'pickup') {
      const at = R.eventTimes(CL.pickup, 'pickup')[0].from;
      if (!a.got && a.t >= at) {
        a.got = true;
        S.play('crystal');
        P.mp = ST.maxMp;
        RUN.gems += 10;
        stageGems += 10;
        addFx({ kind: 'ring', x: P.x, y: P.y - 40, r: 80, life: 30, color: '#c8a0ff' });
        addFx({ kind: 'pop', x: P.x, y: P.y - 90, text: '魔力が満ちた・紫晶 +10', life: 60 });
        giveExp(EXP.crystal, P.x, P.y - 104);
      }
      if (a.t >= R.clipLength(CL.pickup) + 6) P.act = null;
    } else if (a.kind === 'rise') {
      if (a.t >= R.clipLength(CL.rise)) P.act = null;
    } else if (a.kind === 'win') {
      if (a.t === R.clipLength(CL.win) + 40) {
        if (stage.boss) bossStory();
        else showClear();
      }
    }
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

  function hitBoxOf(e) {
    return { x: e.x - e.w / 2, y: e.y - e.h, w: e.w, h: e.h };
  }

  function countHit() {
    P.combo = R.comboAfterHit(P.combo, P.lastHitT, tick);
    P.lastHitT = tick;
  }

  function doHits(h, done) {
    const box = R.hitBox(h, P.x, P.y, P.facing);
    const dmg = h.dmg * ST.atk;
    for (const e of enemies) {
      if (e.dying || done.has(e)) continue;
      if (R.overlap(box, hitBoxOf(e))) {
        done.add(e);
        countHit();
        damageEnemy(e, dmg, P.facing * h.kb, h.up || -1);
        impact(box, e.x, e.y - e.h / 2, h.strong);
      }
    }
    if (boss && !boss.dying && !done.has(boss) && R.overlap(box, bossBox())) {
      done.add(boss);
      countHit();
      damageBoss(dmg);
      impact(box, boss.x - P.facing * 40, P.y - 80, h.strong);
    }
    // 強い蹴りと反撃は、霧の玉を打ち消す
    if (h.strong || h === AIR_KICK) {
      for (const o of orbs) {
        if (!o.dead && R.overlap(box, { x: o.x - o.r, y: o.y - o.r, w: o.r * 2, h: o.r * 2 })) {
          o.dead = true;
          S.play('cancel');
          addFx({ kind: 'spark', x: o.x, y: o.y, life: 12, seed: tick, color: '#e8d8ff' });
        }
      }
    }
  }

  // 振り抜きの光（打点のこまが出たとき）
  function swing(h) {
    const path = R.kickPath(h);
    if (path && !reduced.matches && (h !== ATTACKS.low.hits[0] || hero.sweep?.naturalWidth)) {
      addFx({ kind: 'kick', x: P.x, y: P.y, dir: P.facing, life: 15, path, color: h.strong ? '#e8d0ff' : '#ffcb85' });
      return;
    }
    const w = R.swingOf(h);
    addFx({ kind: 'swing', x: P.x + P.facing * w.dx, y: P.y + w.dy, r: w.r, low: w.low, dir: P.facing, life: 9, color: h.strong ? '#e8d0ff' : '#fff4e0' });
  }

  function impact(box, tx, ty, strong) {
    const x = clamp(tx, box.x, box.x + box.w);
    const y = clamp(ty, box.y, box.y + box.h);
    addFx({ kind: 'impact', x, y, life: strong ? 16 : 11, r: strong ? 22 : 14, seed: tick, color: strong ? '#e8d0ff' : '#ffffff' });
  }

  // ---------- 経験値・レベル ----------
  function giveExp(n, x, y) {
    const before = RUN.lv;
    const up = R.gainExp(RUN, n);
    addFx({ kind: 'pop', x, y, text: `経験値 +${n}`, life: 40, color: '#ffe08a' });
    if (up > 0) {
      refreshStats();
      P.hp = ST.maxHp;
      P.joy = 120;
      S.play('level');
      const learned = [];
      for (let lv = before + 1; lv <= RUN.lv; lv++) learned.push(...R.learnedAt(lv));
      const NAMES = { counter: '駆 で「かわして反撃」を覚えた', skill: '技「シオンショット」を覚えた', knee: '下を押しながら技で「昇り膝」を覚えた', pierce: 'シオンショットが敵を貫くようになった' };
      showBanner(`レベル ${RUN.lv}`, learned.length ? NAMES[learned[0]] : '体力が満ちた');
      if (learned.length) setHint(NAMES[learned[learned.length - 1]], 200);
      addFx({ kind: 'ring', x: P.x, y: P.y - 2, r: 70, life: 30, color: '#ffe08a' });
    }
  }

  // ---------- 敵 ----------
  function damageEnemy(e, dmg, kb, up) {
    e.hp -= dmg;
    e.flash = 10;
    P.mp = R.gainMp(P.mp, ST.maxMp, 'hit');
    if (e.type !== 'ishi') {
      e.vx = kb;
      e.kb = 14;
      if (e.type === 'kiri') e.vy = up;
    }
    hitStop = 3;
    if (e.hp <= 0) {
      e.dying = 20;
      S.play('kill');
      P.mp = R.gainMp(P.mp, ST.maxMp, 'kill');
      giveExp(EXP[e.type] || 3, e.x, e.y - e.h);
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
      if (e.type === 'kiri') {
        if (e.kb > 0) {
          e.kb--;
          e.vx *= 0.9;
        } else if (near && !P.down) {
          e.face = Math.sign(dx) || e.face;
          e.vx = e.face * e.speed;
        } else e.vx = 0;
        e.vy = Math.min(e.vy + PHYS.g, PHYS.maxFall);
        const ahead = e.x + Math.sign(e.vx) * 12;
        if (e.kb === 0 && e.onGround && !R.groundAt(stage.solids, ahead, e.y)) e.vx = 0;
        R.moveBody(e, stage.solids, false);
        // 蹴り飛ばして穴に落としても、倒したことにする
        if (e.y > H + 40) {
          e.hp = 0;
          e.dying = 1;
          P.mp = R.gainMp(P.mp, ST.maxMp, 'kill');
          giveExp(EXP[e.type] || 3, clamp(e.x, camX + 30, camX + W - 30), VIEW.ground - 40);
        }
      } else if (e.type === 'hibana') {
        if (e.kb > 0) {
          e.kb--;
          e.x += e.vx;
          e.vx *= 0.88;
        } else if (e.dive > 0) {
          e.dive--;
          e.x += e.vx;
          e.y += e.vy;
          e.vy -= e.dec;
          e.y = Math.min(e.y, VIEW.ground - 10);
          if (e.dive === 0) e.cool = 90;
        } else {
          e.face = Math.sign(dx) || e.face;
          e.x += clamp((e.baseX + Math.sin(e.t * 0.02) * 30) - e.x, -0.8, 0.8);
          e.y += clamp(e.baseY + Math.sin(e.t * 0.06) * 6 - e.y, -1, 1);
          if (e.cool > 0) e.cool--;
          e.alert = Math.abs(dx) < 130 && e.cool < 20;
          if (e.cool === 0 && Math.abs(dx) < 130 && P.y > e.y && !P.down) {
            // 主人公の胸の高さまで急降下し、弧を描いて元の高さへ戻る（40 刻みで深さ d なら、初めの速さは約 d / 10）
            e.dive = 40;
            e.vx = dx / 40;
            e.vy = clamp((P.y - 48 - e.y) / 10, 0.5, 6);
            e.dec = (e.vy * 2) / 40;
          }
        }
      } else if (e.type === 'ishi') {
        e.face = Math.sign(dx) || e.face;
        if (near && e.cool > 0) e.cool--;
        if (near && e.cool === 0 && !P.down) {
          e.charge = Math.min(1, e.charge + 1 / 40);
          if (e.charge >= 1) {
            e.charge = 0;
            e.cool = 150;
            orbs.push({ x: e.x + e.face * 16, y: e.y - 32, vx: e.face * 2.4, r: 8, life: 220, dmg: touchDmg() });
            S.play('orb');
          }
        }
      }
      // ぶつかったら、敵を少し押し戻して離す（重なったまま何度も当たらないように）
      if (!e.dying && R.overlap(hitBoxOf(e), playerBox())) {
        const hit = !invincible();
        hurtPlayer(touchDmg(), e.x);
        if (hit && e.type === 'kiri') {
          e.vx = (e.x < P.x ? -1 : 1) * 2.5;
          e.kb = 24;
        }
      }
    }
    enemies = enemies.filter((e) => !(e.hp <= 0 && e.dying <= 0));
  }

  // 敵や霧の玉と当たる四角。絵の大きさに合わせ、地形と当たる四角（P.w・P.h）より大きい。しゃがむと低くなる
  function playerBox() {
    // 足払いの途中で下を離すと防御は解けるが、構えに戻るまでは姿勢が低い。
    const sweeping = P.act && P.act.kind === 'attack' && ATTACKS[P.act.name].crouch;
    const h = P.crouch || sweeping ? HURT.crouchH : HURT.h;
    return { x: P.x - HURT.w / 2, y: P.y - h, w: HURT.w, h };
  }

  function updateShots() {
    for (const s of shots) {
      s.x += s.vx;
      s.life--;
      const box = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
      for (const e of enemies) {
        if (e.dying || s.hit.has(e)) continue;
        if (R.overlap(box, hitBoxOf(e))) {
          s.hit.add(e);
          countHit();
          damageEnemy(e, s.dmg, s.dir * 4, -3);
          if (!s.pierce) s.life = 0;
        }
      }
      if (s.life > 0 && boss && !boss.dying && !s.hit.has(boss) && R.overlap(box, bossBox())) {
        s.hit.add(boss);
        countHit();
        damageBoss(s.dmg * 1.5);
        if (!s.pierce) s.life = 0;
      }
      for (const o of orbs) if (!o.dead && Math.abs(o.x - s.x) < 20 && Math.abs(o.y - s.y) < 26) o.dead = true;
    }
    shots = shots.filter((s) => s.life > 0 && s.x > camX - 60 && s.x < camX + W + 60);

    for (const o of orbs) {
      o.x += o.vx;
      if (o.vy) o.y += o.vy;
      o.life--;
      if (!o.dead && R.overlap({ x: o.x - o.r * 0.7, y: o.y - o.r * 0.7, w: o.r * 1.4, h: o.r * 1.4 }, playerBox())) {
        if (!invincible()) o.dead = true;
        hurtPlayer(o.dmg, o.x);
      }
    }
    orbs = orbs.filter((o) => !o.dead && o.life > 0);
  }

  function updateItems() {
    const pb = playerBox();
    for (const it of items) {
      if (it.got) continue;
      const box = it.type === 'crystal' ? { x: it.x - 14, y: it.y - 40, w: 28, h: 40 } : { x: it.x - 8, y: it.y - 20, w: 16, h: 20 };
      if (!R.overlap(pb, box)) continue;
      if (it.type === 'crystal') {
        if (!P.onGround || P.act) continue;
        it.got = true;
        P.vx = 0;
        startAct('pickup');
        continue;
      }
      it.got = true;
      if (it.type === 'gem') {
        S.play('gem');
        RUN.gems++;
        stageGems++;
        P.mp = R.gainMp(P.mp, ST.maxMp, 'gem');
      } else {
        S.play('heart');
        P.hp = Math.min(ST.maxHp, P.hp + 3);
        P.joy = 40;
        addFx({ kind: 'pop', x: it.x, y: it.y - 20, text: '体力 +3', life: 40, color: '#ffb0c0' });
      }
    }
    // 篝火
    stage.checkpoints.forEach((cx, i) => {
      if (i > cpIndex && P.x > cx) {
        cpIndex = i;
        S.play('fire');
        P.hp = Math.max(P.hp, Math.ceil(ST.maxHp / 2));
        addFx({ kind: 'pop', x: cx, y: 180, text: '篝火がともった', life: 60, color: '#ffd59a' });
      }
    });
  }

  // ---------- ボス ----------
  function bossBox() {
    return { x: boss.x - 46, y: boss.y - 130, w: 92, h: 130 };
  }

  function startBoss() {
    bossLock = true;
    boss = { x: stage.boss.x + 120, y: VIEW.ground, vy: 0, hp: BOSS.hp, max: BOSS.hp, t: 0, act: 'enter', at: 0, flash: 0, phase: 1, dying: 0, shake: 0, charge: 0, roar: 0, face: -1, air: false };
    $('#bossName').textContent = BOSS.name;
    $('#bossBar').hidden = false;
    S.play('boss');
    shake = 10;
    showBanner(BOSS.name, '霧の主');
  }

  function damageBoss(dmg) {
    if (!boss || boss.dying || boss.act === 'enter') return;
    boss.hp -= dmg;
    boss.flash = 10;
    P.mp = R.gainMp(P.mp, ST.maxMp, 'hit');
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
      orbs = [];
      enemies.forEach((e) => { if (!e.dying) e.dying = 20; e.hp = 0; });
      S.stop();
      S.play('boss');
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
      if (b.dying % 8 === 0) addFx({ kind: 'spark', x: b.x - 40 + Math.random() * 80, y: b.y - 120 + Math.random() * 110, life: 16, seed: b.dying, color: '#e8d8ff' });
      if (b.dying === 0) {
        boss = null;
        $('#bossBar').hidden = true;
        bossWon();
      }
      return;
    }
    const fast = b.phase === 2 ? 0.7 : 1;
    const dmg = 2;
    b.at++;
    const [a0, a1] = stage.boss.arena;
    if (b.act === 'enter') {
      b.x += (stage.boss.x - b.x) * 0.05;
      if (b.at > 60) setBossAct('idle');
    } else if (b.act === 'idle') {
      b.face = P.x < b.x ? -1 : 1;
      b.x += clamp((P.x + (P.x < b.x ? 140 : -140)) - b.x, -0.6, 0.6);
      if (b.at > 50 * fast) setBossAct(['orbs', 'slam', b.phase === 2 ? 'orbs' : 'summon', 'slam'][Math.floor(b.t / 7) % 4]);
    } else if (b.act === 'orbs') {
      b.charge = Math.min(1, b.at / 30);
      const n = b.phase === 2 ? 5 : 3;
      const gap = Math.round(22 * fast);
      if (b.at > 30 && (b.at - 30) % gap === 0 && (b.at - 30) / gap < n) {
        const i = (b.at - 30) / gap;
        const high = i % 2 === 1;
        // 低い玉は跳んでかわし、高い玉はかがまず歩いてくぐる
        orbs.push({ x: b.x + b.face * 44, y: b.y - (high ? 84 : 22), vx: b.face * (2.6 + (b.phase === 2 ? 0.8 : 0)), r: 10, life: 260, dmg, color: high ? '#9ad8ff' : '#c8a0ff' });
        S.play('orb');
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
          // 地をはう霧の波（跳んでかわす）
          for (const d of [-1, 1]) orbs.push({ x: b.x + d * 50, y: VIEW.ground - 9, vx: d * (3 + (b.phase === 2 ? 0.8 : 0)), r: 9, life: 120, dmg, color: '#ffe08a' });
          addFx({ kind: 'ring', x: b.x, y: VIEW.ground, r: 140, life: 24, color: '#c8a0ff' });
        }
      } else if (b.at > 40) setBossAct('idle');
    } else if (b.act === 'summon') {
      b.roar = 20;
      if (b.at === 20) {
        for (const d of [-1, 1]) {
          const x = clamp(b.x + d * 90, a0 + 30, a1 - 30);
          enemies.push(makeEnemy({ type: 'kiri', x, y: VIEW.ground }, enemies.length + b.t));
          addFx({ kind: 'spark', x, y: VIEW.ground - 16, life: 16, seed: d, color: '#c8a0ff' });
        }
      }
      if (b.at > 60) setBossAct('idle');
    }
    b.x = clamp(b.x, a0 + 50, a1 - 50);
    if (R.overlap(bossBox(), playerBox())) hurtPlayer(dmg, b.x);
  }

  function setBossAct(a) {
    boss.act = a;
    boss.at = 0;
  }

  // ---------- 進行 ----------
  function addFx(f) {
    fx.push({ t: 0, ...f });
  }

  function updateFx() {
    for (const f of fx) f.t++;
    fx = fx.filter((f) => f.t < f.life);
  }

  function update() {
    tick++;
    if (hitStop > 0) {
      hitStop--;
      return;
    }
    const winning = P.act && P.act.kind === 'win';
    updatePlayer();
    if (!winning) {
      updateEnemies();
      if (boss) updateBoss();
      updateShots();
      updateItems();
    }
    updateFx();
    if (shake > 0) shake *= 0.85;

    // ボスの部屋へ
    if (stage.boss && !bossLock && P.x > stage.boss.arena[0] + 40) startBoss();

    // カメラ
    let target = P.x - 200 + P.facing * 20;
    if (bossLock) target = stage.boss.arena[0];
    camX += (clamp(target, 0, stage.length - W) - camX) * 0.12;

    // ゴールの門
    if (!stage.boss && P.x > stage.length - 90 && !P.down && !winning && P.onGround) {
      startAct('win');
      P.vx = 0;
      P.facing = 1;
      S.stop();
      S.play('clear');
    }

    if (overTimer > 0) {
      overTimer--;
      if (overTimer === 0) gameOver();
    }

    if (hintTimer > 0) {
      hintTimer--;
      if (hintTimer === 0) setHint('');
    } else {
      const sign = stage.signs.find((s) => Math.abs(s.x - P.x) < 70);
      setHint(sign ? sign.text : '');
    }
    updateHud(false);
  }

  function syncSave() {
    SAVE.lv = RUN.lv;
    SAVE.exp = RUN.exp;
    SAVE.gems = RUN.gems;
    SAVE.upHp = RUN.upHp;
    SAVE.upAtk = RUN.upAtk;
    SAVE.best = Math.max(SAVE.best, RUN.gems);
  }

  function bossWon() {
    startAct('win');
    P.vx = 0;
    P.facing = 1;
    S.play('clear');
  }

  function bossStory() {
    showStory(STORY.boss, () => {
      SAVE.cleared++;
      SAVE.stage = 0;
      syncSave();
      save();
      showEnding();
    });
  }

  function gameOver() {
    syncSave();
    save();
    $('#retryLabel').textContent = cpIndex >= 0 ? '篝火' : 'ステージのはじめ';
    setMode('over');
  }

  // ---------- 描画 ----------
  function finish() {
    const a = P.act;
    if (reduced.matches || P.down || P.hurt || !a || (a.kind !== 'skill' && a.kind !== 'knee')) return null;
    return R.finishShot(CL[a.kind], a.t);
  }

  // 今の動作から、出すこまと足もとのそろえ方を決める。key が変わったら動作の時間を 0 に戻す
  function chooseAnim() {
    if (P.down) return { key: 'down', clip: 'down' };
    const a = P.act;
    if (a) {
      if (a.kind === 'air') return { key: 'air' + a.id, clip: 'kick', fixed: 4, bottom: true };
      const glance = finish()?.frame;
      if (glance != null && P.onGround) return { key: 'act' + a.id, clip: 'turn', fixed: glance };
      if (a.kind === 'win' && !reduced.matches) {
        const frame = R.victoryFrame(a.t - R.clipLength(CL.win));
        if (frame != null) return { key: 'act' + a.id, clip: 'turn', fixed: frame };
      }
      return { key: 'act' + a.id, clip: actClip(a), t: a.t, bottom: a.kind === 'dash' && !P.onGround };
    }
    if (P.hurt > 0) return { key: 'hurt', clip: 'hurt', bottom: !P.onGround };
    if (P.crouch) return { key: 'crouch', clip: 'crouch', fixed: 0 };
    if (!P.onGround) {
      const frame = R.jumpFrame(P.vy, P.jumping);
      return { key: 'air', motion: frame, clip: 'jump', fixed: Math.min(6, 3 + frame - 16), bottom: true };
    }
    const landing = R.landingFrame(P.landT, P.moveT > 0);
    if (landing != null) return { key: 'land', motion: landing, clip: 'jump', start: 7 };
    if (P.turn) return { key: 'turn', clip: 'turn', fixed: P.turn.frame, facing: P.turn.from };
    if (P.moveT > 0 && P.vx * P.facing > 0) {
      const running = Math.abs(P.vx) > PHYS.walk;
      const key = running ? 'run' : 'walk';
      return { key, motion: R.strideFrame(P.stride, running), clip: key, start: running ? 3 : 1 };
    }
    if (P.stopT > 0) return { key: 'stop', clip: 'walk', fixed: 13 };
    return { key: 'stand', clip: 'turn', fixed: R.standFrame(P.idleT, hero.front) };
  }

  function advanceAnim() {
    const c = chooseAnim();
    if (c.key !== P.anim.key) P.anim = { key: c.key, t: 0 };
    else P.anim.t++;
    trackGhost();
  }

  // 攻撃の間と、攻撃から戻るときは、こまが替わったら前のこまを残像として少しのあいだ残す（R.GHOST）
  const FIGHT = new Set(['attack', 'counter', 'knee', 'air']);
  function trackGhost() {
    for (const g of P.ghosts) g.age++;
    P.ghosts = P.ghosts.filter((g) => g.age < R.GHOST.life);
    const f = currentFrame();
    const id = f.motion != null ? 'm' + f.motion : f.sweep != null ? 's' + f.sweep : 'f' + f.fi;
    const fighting = !!(P.act && FIGHT.has(P.act.kind));
    const last = P.lastPose;
    if (last && last.id !== id && (fighting || last.fighting) && !P.down && !P.hurt) {
      P.ghosts.push({ f: last.f, x: last.x, y: last.y, facing: last.facing, age: 0 });
    }
    P.lastPose = { id, f, x: P.x, y: P.y, facing: f.facing ?? P.facing, fighting };
  }

  function currentFrame() {
    const c = chooseAnim();
    // 更新時に新しい画像だけがまだ端末にない場合は、従来の絵で続けられるようにする。
    if (c.motion != null && hero.motion && hero.motion.naturalWidth) return { motion: c.motion };
    if (hero.sweep && hero.sweep.naturalWidth && (c.clip === 'low' || c.clip === 'crouch')) {
      return { sweep: R.SWEEP.seq[R.seqIndexAt(R.SWEEP, c.t || 0)][0] };
    }
    const clip = CL[c.clip];
    const t = c.t != null ? c.t : P.anim.t;
    const si = c.fixed != null ? c.fixed : R.seqIndexAt(clip, t, c.start || 0);
    const pose = { fi: clip.seq[si][0], bottom: !!c.bottom };
    if (c.facing) pose.facing = c.facing;
    if (c.key === 'stand' && P.sway && (si === 0 || si === hero.front)) pose.idle = true;
    return pose;
  }

  function drawFrame(fi, x, y, facing, alpha, bottom) {
    if (!heroLoaded(hero)) return; // 選び直した主人公の絵がまだ届いていない
    const [sx, sy, fw, fh, ax, ay] = hero.frames[fi];
    const s = DRAW_S;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(facing, 1);
    ctx.drawImage(hero.sheet, sx, sy, fw, fh, -ax * s, -(bottom ? fh : ay) * s, fw * s, fh * s);
    ctx.restore();
  }

  // 1 つの姿を描く（素材のアトラス・移動用の絵・足払いの絵のどれか）
  function drawPose(f, x, y, facing, alpha) {
    if (f.sweep != null) {
      const { width, height, originX, originY } = R.SWEEP;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(facing * DRAW_S, DRAW_S);
      ctx.globalAlpha = alpha;
      ctx.drawImage(hero.sweep, f.sweep * width, 0, width, height, -originX, -originY, width, height);
      ctx.restore();
      return;
    }
    if (f.motion == null) {
      if (f.idle && P.sway && heroLoaded(hero) && !reduced.matches) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(x, y);
        ctx.scale(facing * DRAW_S, DRAW_S);
        NS.drawIdle(ctx, hero, f.fi, f.fi === CL.turn.seq[hero.front][0], P.sway);
        ctx.restore();
        return;
      }
      drawFrame(f.fi, x, y, facing, alpha, f.bottom);
      return;
    }
    const { cell, columns, originY, artH } = R.MOTION;
    const ms = R.DRAW_H / artH;
    const size = cell * ms;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing, 1);
    ctx.globalAlpha = alpha;
    ctx.drawImage(hero.motion, (f.motion % columns) * cell, Math.floor(f.motion / columns) * cell,
      cell, cell, -size / 2, -originY * ms, size, size);
    ctx.restore();
  }

  function drawPlayer(shot) {
    const x = P.x - camX;
    if (P.onGround || P.y > VIEW.ground - 120) {
      ctx.fillStyle = '#00000044';
      ctx.beginPath();
      ctx.ellipse(x, P.onGround ? P.y : groundBelow(P.x, P.y), 21, 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const tr of P.trail) drawFrame(tr.fi, tr.x - camX, tr.y, tr.facing, tr.life / 30, false);
    // 決めで前のこままで静止させると、主人公が二重に見える。
    if (shot?.frame == null) {
      for (const g of P.ghosts) drawPose(g.f, g.x - camX, g.y, g.facing, R.ghostAlpha(g.age));
    }
    const blink = P.inv > 0 && !P.down && Math.floor(P.inv / 4) % 2 === 0;
    const frame = currentFrame();
    drawPose(frame, x, P.y, frame.facing ?? P.facing, blink ? 0.45 : 1);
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
      ctx.fillStyle = '#0d0a18';
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const shot = finish();
    // こまを保持する間も update は通常どおり。被弾・別動作・リサイズでは描き直す。
    if (shot?.hold && heldShot === P.act) return;
    heldShot = shot?.hold ? P.act : null;
    ctx.save();
    if (shot) {
      const x = P.x - camX;
      const y = P.y - R.DRAW_H * 0.72;
      ctx.translate(x, y);
      ctx.scale(shot.zoom, shot.zoom);
      ctx.translate(-x, -y);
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
    stage.checkpoints.forEach((cx, i) => NS.drawCheckpoint(ctx, cx, cam, i <= cpIndex, tick));
    if (!stage.boss) NS.drawGoal(ctx, stage.length - 60, cam, tick, T.accent);
    for (const it of items) if (!it.got) NS.drawItem(ctx, it, cam, tick);
    if (boss) NS.drawBoss(ctx, boss, cam, tick);
    for (const e of enemies) NS.drawEnemy(ctx, e, cam, tick);
    for (const f of fx) if (f.kind === 'ring' || f.kind === 'kick') NS.drawFx(ctx, f, cam);
    drawPlayer(shot);
    for (const s of shots) NS.drawShot(ctx, s, cam, tick);
    for (const o of orbs) NS.drawOrb(ctx, o, cam, tick);
    for (const f of fx) if (f.kind !== 'ring' && f.kind !== 'kick') NS.drawFx(ctx, f, cam);
    ctx.restore();
    backdrop.front(ctx, tick);
    ctx.restore();
    if (!reduced.matches && P.act?.cutinRight != null) {
      NS.drawCutin(ctx, hero.cutin, P.act.kind === 'knee', P.act.t, P.act.cutinRight);
    }
    drawCombo();
    if (DEBUG) {
      ctx.fillStyle = '#fff';
      ctx.font = '10px monospace';
      ctx.fillText(`x${P.x.toFixed(0)} y${P.y.toFixed(0)} ${P.anim.key}`, 4, 12);
    }
  }

  // 続けて当てた回数（2 回から、最後に当ててしばらくのあいだ出す）
  function drawCombo() {
    if (!P || P.combo < R.COMBO.show || tick - P.lastHitT > R.COMBO.gap + 20) return;
    const k = Math.min(1, (tick - P.lastHitT) / 6);
    ctx.save();
    ctx.textAlign = 'right';
    ctx.font = `700 ${Math.round(22 - k * 4)}px "Space Grotesk", system-ui, sans-serif`;
    ctx.fillStyle = '#00000099';
    ctx.fillText(`${P.combo} HIT`, W - 11, 37);
    ctx.fillStyle = '#ffd36a';
    ctx.fillText(`${P.combo} HIT`, W - 12, 36);
    ctx.restore();
  }

  // ---------- 画面の部品 ----------
  const hudEl = { lv: $('#hudLv'), hp: $('#hudHp'), hpText: $('#hudHpText'), mp: $('#hudMp'), stage: $('#hudStage'), gems: $('#hudGems'), exp: $('#hudExp') };
  const last = {};
  function updateHud(force) {
    if (!P) return;
    const vals = { lv: RUN.lv, hp: P.hp, max: ST.maxHp, mp: Math.floor(P.mp), mmax: ST.maxMp, stage: stageNo, gems: RUN.gems, exp: RUN.exp };
    if (force || vals.lv !== last.lv || vals.exp !== last.exp) {
      hudEl.lv.textContent = `Lv ${RUN.lv}`;
      const need = RUN.lv >= R.LV_MAX ? 1 : R.expNeed(RUN.lv);
      hudEl.exp.style.setProperty('--e', (RUN.lv >= R.LV_MAX ? 100 : (RUN.exp / need) * 100) + '%');
      hudEl.exp.setAttribute('aria-label', RUN.lv >= R.LV_MAX ? '経験値 最大' : `経験値 ${RUN.exp} / ${need}`);
    }
    if (force || vals.hp !== last.hp || vals.max !== last.max) {
      hudEl.hp.style.setProperty('--v', (P.hp / ST.maxHp) * 100 + '%');
      hudEl.hp.classList.toggle('low', P.hp <= 2);
      hudEl.hpText.textContent = `${P.hp}/${ST.maxHp}`;
      hudEl.hp.setAttribute('aria-label', `体力 ${P.hp} / ${ST.maxHp}`);
    }
    if (force || vals.mp !== last.mp || vals.mmax !== last.mmax || vals.lv !== last.lv) {
      hudEl.mp.style.setProperty('--v', (vals.mp / ST.maxMp) * 100 + '%');
      hudEl.mp.style.setProperty('--cost', (SKILL_COST / ST.maxMp) * 100 + '%');
      hudEl.mp.classList.toggle('ready', RUN.lv >= UNLOCK.skill && vals.mp >= SKILL_COST);
      hudEl.mp.setAttribute('aria-label', `魔力 ${vals.mp} / ${ST.maxMp}`);
    }
    if (force || vals.stage !== last.stage) hudEl.stage.textContent = `${stageNo + 1}. ${stage.name}`;
    if (force || vals.gems !== last.gems) hudEl.gems.textContent = String(RUN.gems);
    if (boss) $('#bossFill').style.setProperty('--b', (boss.hp / boss.max) * 100 + '%');
    Object.assign(last, vals);
  }

  let hintText = '';
  let hintTimer = 0;
  function setHint(t, hold) {
    if (hold) hintTimer = hold;
    if (t === hintText) return;
    hintText = t;
    const el = $('#hint');
    el.textContent = t;
    el.classList.toggle('on', !!t);
  }

  let bannerTimer = 0;
  function showBanner(big, small, right) {
    $('#bannerBig').textContent = big;
    $('#bannerSmall').textContent = small;
    const b = $('#banner');
    b.classList.toggle('tech', right != null);
    b.classList.toggle('right', !!right);
    b.hidden = false;
    b.classList.remove('go');
    void b.offsetWidth;
    b.classList.add('go');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { b.hidden = true; }, 2200);
  }

  // 物語の会話
  let storyLines = [];
  let storyAt = 0;
  let storyDone = null;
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
    const self = l.who === 'self';
    $('#storyFace').dataset.who = self ? 'self' : 'hino';
    $('#storyName').textContent = self ? hero.name : 'ヒノコ';
    $('#storyText').textContent = l.text.replace('{hero}', hero.name);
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
    // 操作盤が隠れる画面に移るときは、押さえていた指を忘れる（隠れた部品の上で離した合図は届かないことがある）
    if (m !== 'play' && m !== 'story' && m !== 'pause') { stickReset(); touchHeld.clear(); }
    $('#upd').classList.toggle('show', OVERLAYS.includes(m) && m !== 'loading');
    if (m === 'title') renderTitle();
    held.clear();
    tapped.clear();
    const first = m !== 'play' && m !== 'story' && $('#' + m) && $('#' + m).querySelector('.b-hot:not([hidden])');
    // 合言葉の入力画面が出ている間は、入力欄から注目を奪わない
    if (first && !document.getElementById('gate') && !matchMedia('(pointer: coarse)').matches) first.focus({ preventScroll: true });
  }

  let resetArmed = false;
  function hasProgress() {
    // 最初のステージで拾った紫晶や、レベルが上がる前の経験値も引き継ぐ。
    return SAVE.stage > 0 || SAVE.lv > 1 || SAVE.exp > 0 || SAVE.gems > 0 ||
      SAVE.upHp > 0 || SAVE.upAtk > 0 || SAVE.cleared > 0;
  }
  function renderTitle() {
    const has = hasProgress();
    $('#btnCont').hidden = !has;
    $('#contLabel').textContent = `${SAVE.stage + 1}. ${STAGES[SAVE.stage].name}・Lv ${SAVE.lv}`;
    resetArmed = false;
    $('#btnStart').textContent = has ? 'はじめから' : '旅に出る';
    $('#btnStart').classList.toggle('b-hot', !has);
    $('#titleBest').textContent = String(SAVE.best);
    $('#titleCleared').hidden = SAVE.cleared === 0;
    $('#titleClearedN').textContent = String(SAVE.cleared);
  }

  // 休憩所（ステージのクリアの画面）: 紫晶で強化を買う
  function renderShop() {
    $('#shopGems').textContent = String(RUN.gems);
    for (const kind of ['hp', 'atk']) {
      const b = $(kind === 'hp' ? '#buyHp' : '#buyAtk');
      const bought = kind === 'hp' ? RUN.upHp : RUN.upAtk;
      const cost = R.shopCost(kind, bought);
      b.querySelector('.shop-cost').textContent = cost == null ? 'もう買えない' : `紫晶 ${cost}`;
      b.disabled = cost == null || RUN.gems < cost;
      b.querySelector('.shop-have').textContent = `${bought} / ${SHOP[kind].max}`;
    }
  }
  function buy(kind) {
    const bought = kind === 'hp' ? RUN.upHp : RUN.upAtk;
    const cost = R.shopCost(kind, bought);
    if (cost == null || RUN.gems < cost) return;
    RUN.gems -= cost;
    if (kind === 'hp') RUN.upHp++;
    else RUN.upAtk++;
    refreshStats();
    S.play('level');
    syncSave();
    save();
    renderShop();
  }
  $('#buyHp').addEventListener('click', () => buy('hp'));
  $('#buyAtk').addEventListener('click', () => buy('atk'));

  function showClear() {
    if (mode !== 'play') return;
    SAVE.stage = Math.min(stageNo + 1, STAGES.length - 1);
    syncSave();
    save();
    const lines = ['ひとつ灯りが戻った。次へ行こう', 'まだ歩ける。霧の出どころはもうすぐ', '塔が見えた。あと少し'];
    $('#clearStage').textContent = stage.name;
    $('#clearLine').textContent = lines[stageNo % lines.length];
    $('#clearGems').textContent = String(stageGems);
    $('#clearLv').textContent = String(RUN.lv);
    renderShop();
    setMode('clear');
  }

  function showEnding() {
    S.bgm(0);
    $('#endText').textContent = `${hero.name}とヒノコが塔のてっぺんの火をともすと、霧は朝の光に溶けていった。野原にも森にも、篝火の灯りが戻った。`;
    $('#endLv').textContent = String(RUN.lv);
    $('#endGems').textContent = String(RUN.gems);
    setMode('ending');
  }

  function toTitle() {
    // 一時停止から来たときは音を止めたままなので、設定どおりに戻す
    S.setMuted(SAVE.mute);
    S.bgm(-1);
    if (RUN) {
      syncSave();
      save();
    }
    stage = null;
    P = null;
    setMode('title');
  }

  function beginRun(fresh) {
    S.unlock();
    if (fresh) {
      const keep = { hero: SAVE.hero, best: SAVE.best, cleared: SAVE.cleared, mute: SAVE.mute };
      SAVE = { ...R.defaultSave(), ...keep };
      save();
    }
    RUN = { lv: SAVE.lv, exp: SAVE.exp, gems: SAVE.gems, upHp: SAVE.upHp, upAtk: SAVE.upAtk };
    P = null;
    cpIndex = -1;
    startStage(fresh ? 0 : SAVE.stage, false);
  }

  $('#btnStart').addEventListener('click', () => {
    if (hasProgress() && !resetArmed) {
      resetArmed = true;
      $('#btnStart').textContent = 'もう一度押すと、育てた分を消して最初から';
      return;
    }
    beginRun(true);
  });
  $('#btnCont').addEventListener('click', () => beginRun(false));
  $('#btnHowto').addEventListener('click', () => setMode('howto'));
  $('#btnHowtoBack').addEventListener('click', () => setMode('title'));
  $('#btnPause').addEventListener('click', () => togglePause());
  $('#btnResume').addEventListener('click', () => togglePause());
  $('#btnQuit').addEventListener('click', toTitle);
  $('#btnRetry').addEventListener('click', () => startStage(stageNo, cpIndex >= 0, true));
  $('#btnOverTitle').addEventListener('click', toTitle);
  $('#btnNext').addEventListener('click', () => {
    P = null;
    startStage(stageNo + 1, false);
  });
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
  // 保存した主人公の絵を先に読み込む。届かなければモミジで始める（保存した選択は消さない）
  const firstId = heroes[SAVE.hero] ? SAVE.hero : 'momiji';
  loadHero(heroes[firstId]).then((ok) => (ok ? firstId : loadHero(heroes.momiji).then((m) => (m ? 'momiji' : null)))).then((id) => {
    if (!id) {
      $('#loading').textContent = '主人公の絵を読み込めません。通信を確認して再読み込みしてください。';
      return;
    }
    selectHero(id);
    resize();
    if (DEBUG && params.has('stage')) {
      RUN = { lv: SAVE.lv, exp: SAVE.exp, gems: SAVE.gems, upHp: SAVE.upHp, upAtk: SAVE.upAtk };
      startStage(clamp(parseInt(params.get('stage'), 10) || 0, 0, STAGES.length - 1), false);
    } else setMode('title');
    requestAnimationFrame(loop);
  });

  // テスト用（?debug のときだけ）: 画面を描いて確かめるために中を見せる
  if (DEBUG) {
    window.KagariDebug = {
      get P() { return P; }, get RUN() { return RUN; }, get enemies() { return enemies; }, get boss() { return boss; }, get mode() { return mode; },
      begin: () => beginRun(false), startStage, update: () => { pollInput(); if (mode === 'play') update(); }, render, setMode, nextLine, showClear, showEnding, giveExp: (n) => giveExp(n, P.x, P.y - 80),
      input: (a) => tapped.add(a), hold: (a, on) => (on ? held.add(a) : held.delete(a)), frame: () => currentFrame(),
    };
  }
})();
