// ガクヤメグリ: 本体。入力（タッチ・キー・ゲームパッド）、体の動き、技、敵、部屋の行き来、会話、描画。
// 決まりは rules.js、部屋は map.js、こまの位置は sprites.js、音は audio.js。
(function () {
  'use strict';
  const NS = window.Gakuya;
  const R = NS;
  const { T, PHYS, CHARS, ORDER, MAX_HP } = R;
  const { ROOMS, START, ITEMS, STORY, SPRITES } = NS;
  const S = NS.Audio;
  const $ = (s) => document.querySelector(s);

  const VW = 288; // ゲーム画面（18 × 12 マス）
  const VH = 192;
  const SAVE_KEY = 'gakuya-meguri-v1';
  const DEBUG = new URLSearchParams(location.search).has('debug');

  const canvas = $('#screen');
  canvas.width = VW;
  canvas.height = VH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // ---------- 保存 ----------
  let SAVE = R.defaultSave();
  try { SAVE = R.loadSave(localStorage.getItem(SAVE_KEY), ROOMS); } catch (e) { SAVE = R.defaultSave(); }
  function save() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(SAVE)); } catch (e) { /* 保存できなくても遊べる */ }
  }
  const flag = (k) => SAVE.flags[k] === true;
  const setFlag = (k) => { SAVE.flags[k] = true; save(); };

  // ---------- 入力 ----------
  const KEYS = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    KeyZ: 'jump', Space: 'jump', KeyK: 'jump', KeyX: 'attack', KeyJ: 'attack',
    KeyC: 'skill', KeyL: 'skill', ArrowUp: 'look', KeyW: 'look', KeyE: 'look', KeyV: 'look',
    KeyQ: 'swap', KeyU: 'swap', Escape: 'pause', KeyP: 'pause', Enter: 'ok',
  };
  const ACTIONS = ['left', 'right', 'jump', 'attack', 'skill', 'look', 'swap', 'pause', 'ok'];
  const held = new Set();
  const tapped = new Set();
  const touchHeld = new Map();
  let prev = {};
  let btn = {};
  let pressed = {};
  let forced = null;
  let frozen = false;

  window.addEventListener('keydown', (e) => {
    const act = KEYS[e.code];
    if (!act) return;
    const onButton = e.target instanceof HTMLElement && e.target.closest('button, a, input');
    if (onButton && (e.code === 'Enter' || e.code === 'Space')) return;
    if (mode === 'loading' || mode === 'title' || mode === 'menu') return;
    e.preventDefault();
    if (!e.repeat) tapped.add(act);
    held.add(act);
  });
  window.addEventListener('keyup', (e) => { const act = KEYS[e.code]; if (act) held.delete(act); });
  window.addEventListener('blur', () => { held.clear(); touchHeld.clear(); });

  function bindPad() {
    const clearSelection = () => {
      const sel = window.getSelection && window.getSelection();
      if (sel && sel.rangeCount) sel.removeAllRanges();
    };
    // iPhone の Safari で、操作盤の連打が文字の選択や拡大と受け取られないようにする（ヨルカケと同じ）
    $('.pad').addEventListener('touchstart', (e) => { e.preventDefault(); clearSelection(); }, { passive: false });
    $('#app').addEventListener('selectstart', (e) => e.preventDefault());
    $('#app').addEventListener('dblclick', (e) => e.preventDefault());
    const release = (e) => touchHeld.delete(e.pointerId);
    for (const b of document.querySelectorAll('[data-act]')) {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        touchHeld.set(e.pointerId, b.dataset.act);
        tapped.add(b.dataset.act);
        b.classList.add('on');
        S.init();
      });
      const up = (e) => { release(e); b.classList.remove('on'); };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    // 十字キーは 1 つの要素にして、指を滑らせて左右を切り替えられるようにする
    const dpad = $('#dpad');
    const dirAt = (e) => {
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
      if ((gp.axes[1] || 0) < -0.6 || b(12)) now.look = true;
      if (b(0)) now.jump = true;
      if (b(2)) now.attack = true;
      if (b(1)) now.skill = true;
      if (b(3)) now.look = true;
      if (b(4) || b(5)) now.swap = true;
      if (b(9)) now.pause = true;
    }
    for (const a of ACTIONS) pressed[a] = (now[a] && !prev[a]) || tapped.has(a);
    tapped.clear();
    btn = now;
    prev = now;
  }

  // ---------- 絵 ----------
  const IMG = {};
  function loadImages() {
    return Promise.all(ORDER.map((id) => new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => { IMG[id] = im; resolve(); };
      im.onerror = reject;
      im.src = 'assets/chars/' + id + '.png';
    })));
  }

  // ---------- 状態 ----------
  let mode = 'loading';
  let L = null; // 今の部屋
  let P = null; // 動かしているキャラ
  let hp = MAX_HP;
  let cur = 'sora';
  let tick = 0;
  let cool = 0; // 技を続けて出せるまでの刻み
  let fade = 0;
  let shake = 0;
  let talkQ = null; // 会話の残り
  let talkDone = null;
  let lastCutin = -9999;
  let deadT = 0;
  let hintRoom = new Set();

  function newPlayer(x, y) {
    return {
      x, y, w: 12, h: 30, vx: 0, vy: 0, dir: 1, onGround: false, jumps: 0,
      atk: 0, atkT: 0, atkSince: 99, hit: new Set(), skillT: 0, skillKind: '', hurtT: 0, invT: 0,
      gotT: 0, lookT: 0, push: 0, pushHold: 0, pull: 0, idle: 0, walkT: 0, killT: 0,
    };
  }

  // 部屋に入る。spawn は { door } / { mirror } / { edge: 'left'|'right', y } / { x, y }（マス）
  function enterRoom(id, spawn) {
    const room = R.parseRoom(id, ROOMS[id]);
    // 崩した壁・払った幕・拾った物・仲間になったキャラは、入り直しても戻さない
    for (let y = 0; y < room.h; y++) {
      for (let x = 0; x < room.w; x++) {
        const c = room.grid[y][x];
        if ((c === 'X' || c === 'C') && flag(`t:${id}:${x},${y}`)) room.grid[y][x] = '.';
      }
    }
    room.items = room.items.filter((it) => !flag(`item:${id}:${it.idx}`));
    if (room.npc && SAVE.joined.includes(room.npc.id)) room.npc = null;
    room.foes = room.enemies.map(makeFoe);
    room.parts = [];
    room.shots = [];
    room.boss = room.def.boss && !SAVE.cleared ? makeBoss(room) : null;
    room.layer = null;
    L = room;
    hintRoom = new Set();
    let x = START.x * T + 2;
    let y = (START.y + 1) * T - 30;
    if (spawn.door) {
      const d = room.doors.find((o) => o.id === spawn.door);
      if (d) { x = d.x * T + 2; y = (d.y + 1) * T - 30; }
    } else if (spawn.mirror !== undefined && room.mirrors[spawn.mirror]) {
      const m = room.mirrors[spawn.mirror];
      x = m.x * T + 2 + T;
      y = (m.y + 1) * T - 30;
    } else if (spawn.edge) {
      x = spawn.edge === 'left' ? 1 : room.w * T - 13;
      y = spawn.y;
    } else if (spawn.x !== undefined) {
      x = spawn.x * T + 2;
      y = (spawn.y + 1) * T - 30;
    }
    const dir = P ? P.dir : 1;
    P = newPlayer(x, y);
    P.dir = spawn.edge === 'right' ? -1 : spawn.edge === 'left' ? 1 : dir;
    fade = 14;
    updateCamera(true);
    $('#hudRoom').textContent = room.def.name;
    if (mode !== 'loading') S.music(room.boss ? 'boss' : room.def.music);
    if (room.boss && !flag('story:boss')) {
      setFlag('story:boss');
      talk(STORY.boss);
    }
  }

  function respawn() {
    hp = MAX_HP;
    const mirror = SAVE.mirror;
    if (mirror >= 0) enterRoom(SAVE.room, { mirror });
    else enterRoom(START.room, { x: START.x, y: START.y });
  }

  // ---------- 敵 ----------
  function makeFoe(e) {
    if (e.kind === 'bat') return { kind: 'bat', x: e.x * T, y: e.y * T, w: 14, h: 10, hp: 1, by: e.y * T, t: Math.random() * 6, vx: 0.6, stun: 0, flash: 0 };
    return { kind: 'dust', x: e.x * T + 1, y: e.y * T + 4, w: 14, h: 12, hp: 2, vx: -0.45, vy: 0, stun: 0, flash: 0 };
  }

  function makeBoss(room) {
    return { kind: 'boss', x: (room.w - 6) * T, y: 7 * T, w: 40, h: 48, hp: 24, max: 24, vx: 0, vy: 0, t: 0, phase: 0, flash: 0, stun: 0, onGround: false, dir: -1 };
  }

  function hurtFoe(f, dmg, kx) {
    if (f.dead) return;
    f.hp -= dmg;
    f.flash = 8;
    if (f.kind !== 'boss') f.x += kx;
    if (f.kind === 'boss') { f.vx = kx * 0.3; }
    S.sfx('hit');
    burst(f.x + f.w / 2, f.y + f.h / 2, '#fff2b0', 5);
    if (f.hp <= 0) {
      f.dead = true;
      S.sfx('kill');
      burst(f.x + f.w / 2, f.y + f.h / 2, '#6b4a8a', 12);
      P.killT = 40;
      if (f.kind === 'boss') bossDown(f);
      else if (Math.random() < 0.2 && hp < MAX_HP) L.items.push({ x: Math.floor((f.x + f.w / 2) / T), y: Math.floor((f.y + f.h / 2) / T), kind: 'candy', drop: true, idx: -1 });
    }
  }

  function updateFoes() {
    for (const f of L.foes) {
      if (f.dead) continue;
      if (f.flash > 0) f.flash--;
      if (f.stun > 0) { f.stun--; continue; }
      if (f.kind === 'dust') {
        f.vy = Math.min(PHYS.maxFall, f.vy + PHYS.g);
        R.moveY(L, f, f.vy, L.boxes);
        const ok = R.moveX(L, f, f.vx, L.boxes);
        // 壁か、足もとが切れる所で向きを変える
        const ahead = f.vx > 0 ? f.x + f.w + 1 : f.x - 1;
        const below = R.tileAt(L, Math.floor(ahead / T), Math.floor((f.y + f.h + 2) / T));
        if (!ok || (f.onGround && below === '.')) f.vx = -f.vx;
      } else if (f.kind === 'bat') {
        f.t += 0.05;
        const dx = P.x - f.x;
        if (Math.abs(dx) < 120) f.vx += Math.sign(dx) * 0.02;
        f.vx = Math.max(-0.9, Math.min(0.9, f.vx));
        if (!R.moveX(L, f, f.vx)) f.vx = -f.vx;
        f.y = f.by + Math.sin(f.t) * 14;
      }
      if (P.invT <= 0 && P.skillKind !== 'dash' && R.overlaps(P, f)) hurtPlayer(f);
    }
    L.foes = L.foes.filter((f) => !f.dead);
  }

  // ---------- ボス（影の座長） ----------
  function updateBoss(b) {
    if (b.dead) return;
    if (b.flash > 0) b.flash--;
    b.t++;
    b.vy = Math.min(PHYS.maxFall, b.vy + PHYS.g * 0.8);
    R.moveY(L, b, b.vy, null);
    if (!R.moveX(L, b, b.vx)) b.vx = 0;
    if (b.onGround) b.vx *= 0.85;
    b.dir = P.x < b.x ? -1 : 1;
    const half = b.hp <= b.max / 2;
    const cycle = half ? 150 : 190;
    const t = b.t % cycle;
    if (t === 40 && b.onGround) {
      // 跳んで近づく
      b.vy = -6.2;
      b.vx = b.dir * (half ? 2.2 : 1.6);
      S.sfx('jump');
    }
    if (t === 100 || (half && t === 120)) {
      // 音符を 3 つ投げる
      for (let i = -1; i <= 1; i++) {
        const ang = Math.atan2(P.y + 15 - (b.y + 16), P.x + 6 - (b.x + b.w / 2)) + i * 0.28;
        L.shots.push({ x: b.x + b.w / 2, y: b.y + 16, vx: Math.cos(ang) * 1.8, vy: Math.sin(ang) * 1.8, life: 200 });
      }
      S.sfx('note');
    }
    if (half && t === 60 && L.foes.length < 3) {
      L.foes.push(makeFoe({ kind: 'dust', x: Math.floor((b.x + b.w / 2) / T), y: 9 }));
    }
    if (P.invT <= 0 && P.skillKind !== 'dash' && R.overlaps(P, b)) hurtPlayer(b);
    const fill = $('#bossFill');
    fill.style.transform = `scaleX(${Math.max(0, b.hp / b.max)})`;
  }

  function updateShots() {
    for (const s of L.shots) {
      s.x += s.vx;
      s.y += s.vy;
      s.life--;
      if (R.blocks(L, R.tileAt(L, Math.floor(s.x / T), Math.floor(s.y / T)))) s.life = 0;
      if (s.life > 0 && P.invT <= 0 && R.overlaps(P, { x: s.x - 4, y: s.y - 4, w: 8, h: 8 })) {
        s.life = 0;
        hurtPlayer({ x: s.x - 4, w: 8 });
      }
    }
    L.shots = L.shots.filter((s) => s.life > 0);
  }

  function bossDown(b) {
    shake = 30;
    for (let i = 0; i < 4; i++) burst(b.x + Math.random() * b.w, b.y + Math.random() * b.h, '#ffe9a8', 14);
    $('#bossBar').hidden = true;
    S.stopMusic();
    S.sfx('clear');
    SAVE.cleared = true;
    save();
    L.foes = [];
    L.shots = [];
    setTimeout(() => talk(STORY.ending, showEnding), 900);
  }

  // ---------- キャラ ----------
  function hurtPlayer(src) {
    if (mode !== 'play') return;
    hp--;
    P.hurtT = 26;
    P.invT = 80;
    P.vx = (P.x + P.w / 2 < src.x + src.w / 2 ? -1 : 1) * 2.2;
    P.vy = -3;
    P.atk = 0;
    P.skillT = 0;
    P.skillKind = '';
    shake = 8;
    S.sfx('hurt');
    if (hp <= 0) {
      hp = 0;
      mode = 'dying';
      deadT = 0;
      S.stopMusic();
      S.sfx('down');
    }
  }

  function swapChar() {
    const team = SAVE.joined;
    if (team.length < 2) {
      hint('ほかの 2 人を見つけると、替えて進めます');
      return;
    }
    cur = team[(team.indexOf(cur) + 1) % team.length];
    P.atk = 0;
    P.skillT = 0;
    P.skillKind = '';
    burst(P.x + 6, P.y + 15, '#ffd6f2', 10);
    S.sfx('swap');
    refreshHud();
  }

  // 箱が、キャラの dir 側にくっついているか
  function boxBeside(dir) {
    const r = { x: dir > 0 ? P.x + P.w : P.x - 2, y: P.y + 8, w: 2, h: P.h - 10 };
    return L.boxes.find((b) => R.overlaps(r, b) && Math.abs(b.y + b.h - (P.y + P.h)) < 4);
  }

  function updatePlayer() {
    const ch = CHARS[cur];
    P.atkSince++;
    if (P.hurtT > 0) P.hurtT--;
    if (P.invT > 0) P.invT--;
    if (P.gotT > 0) P.gotT--;
    if (P.lookT > 0) P.lookT--;
    if (P.killT > 0) P.killT--;
    if (cool > 0) cool--;
    const busy = P.hurtT > 0 || P.gotT > 0;
    let move = 0;
    if (!busy) move = (btn.right ? 1 : 0) - (btn.left ? 1 : 0);

    // 技
    if (pressed.skill && !busy && cool <= 0 && P.skillT <= 0) startSkill(ch.skill);
    if (P.skillT > 0) updateSkill();

    // 攻撃（3 段）
    if (pressed.attack && !busy && P.skillT <= 0 && (P.atkT <= 6)) {
      P.atk = R.nextCombo(P.atk, P.atkSince);
      P.atkT = P.atk === 3 ? 20 : 15;
      P.atkSince = 0;
      P.hit = new Set();
      S.sfx(P.atk === 3 ? 'fin' : 'swing');
    }
    if (P.atkT > 0) {
      P.atkT--;
      const age = (P.atk === 3 ? 20 : 15) - P.atkT;
      if (age >= 3 && age <= 9) attackHits();
      if (P.atkT === 0) P.atk = P.atkSince > R.COMBO_WINDOW ? 0 : P.atk;
    } else if (P.atkSince > R.COMBO_WINDOW) {
      P.atk = 0;
    }

    // 押す・引く
    P.push = 0;
    P.pull = 0;
    const dashing = P.skillKind === 'dash';
    if (!dashing) {
      let speed = move * PHYS.walk;
      if (P.atkT > 0 && P.onGround) speed *= 0.35;
      if (move && P.onGround && P.atkT <= 0) {
        const ahead = boxBeside(move);
        const behind = btn.look ? boxBeside(-move) : null;
        const ps = cur === 'kanade' ? PHYS.push * 1.4 : PHYS.push;
        if (behind && !ahead) {
          // 引く: 調べるを押したまま、箱と反対へ歩く。向きは箱の方のまま
          const others = L.boxes.filter((b) => b !== behind);
          const moved = R.moveX(L, P, move * ps, L.boxes);
          if (moved) R.slideBox(L, behind, move * ps, others);
          P.pull = 1;
          P.dir = -move;
          speed = 0;
        } else if (ahead && ++P.pushHold < 10) {
          // 箱に触れてすぐには押さない（跳び越えるつもりで近づいたときに、押してずらさないように）
          P.push = 1;
          speed = 0;
        } else if (ahead) {
          const others = L.boxes.filter((b) => b !== ahead);
          const moved = R.slideBox(L, ahead, move * ps, others);
          R.moveX(L, P, moved, L.boxes);
          P.push = 1;
          speed = 0;
        }
      }
      if (!P.push) P.pushHold = 0;
      if (speed) R.moveX(L, P, speed, L.boxes);
      if (move && !P.pull) P.dir = move;
      if (P.vx) {
        R.moveX(L, P, P.vx, L.boxes);
        P.vx *= 0.82;
        if (Math.abs(P.vx) < 0.1) P.vx = 0;
      }
    }
    P.walkT = move && P.onGround ? P.walkT + 1 : 0;

    // 跳ぶ
    if (pressed.jump && !busy && !dashing) {
      if (P.onGround) {
        P.vy = PHYS.jump;
        P.jumps = 1;
        S.sfx('jump');
      } else if (P.jumps < ch.jumps) {
        P.vy = PHYS.jump2;
        P.jumps = ch.jumps;
        S.sfx('jump2');
        for (let i = 0; i < 6; i++) L.parts.push({ x: P.x + 6, y: P.y + P.h, vx: (Math.random() - 0.5) * 2, vy: Math.random(), life: 18, c: '#ff9ad8' });
      }
    }
    if (!btn.jump && P.vy < -2) P.vy = -2; // 早く離すと低く跳ぶ
    if (!dashing) P.vy = Math.min(PHYS.maxFall, P.vy + PHYS.g);
    R.moveY(L, P, P.vy, L.boxes);
    if (P.onGround) P.jumps = 0;
    else if (P.jumps === 0) P.jumps = 1; // 足を踏み外したら 1 段目は使ったことにする

    if (move || P.atkT || P.skillT || !P.onGround) P.idle = 0;
    else P.idle++;

    // 調べる
    if (pressed.look && !busy && P.onGround) look();

    // 拾う
    for (const it of L.items) {
      if (it.got) continue;
      const r = { x: it.x * T + 3, y: it.y * T + 3, w: 10, h: 10 };
      if (R.overlaps(P, r)) pickUp(it);
    }
    L.items = L.items.filter((it) => !it.got);

    // 鏡に触れたら記録して体力を戻す
    L.mirrors.forEach((m, i) => {
      const r = { x: m.x * T, y: m.y * T - T, w: T, h: T * 2 };
      const on = R.overlaps(P, r);
      if (on && !m.touched) {
        m.touched = true;
        SAVE.room = L.id;
        SAVE.mirror = i;
        save();
        if (hp < MAX_HP) S.sfx('heal');
        else S.sfx('save');
        hp = MAX_HP;
        hint('楽屋の鏡に、ここまでを記録した。体力も戻った');
        burst(m.x * T + 8, m.y * T, '#cfe8ff', 10);
      }
      if (!on) m.touched = false;
    });

    // 地形のヒント（部屋に入るたびに 1 回）
    const ahead = { x: P.x + (P.dir > 0 ? P.w : -3), y: P.y + 4, w: 3, h: P.h - 8 };
    if (R.tilesInRect(L, ahead, 'X').length && !hintRoom.has('X')) {
      hintRoom.add('X');
      hint(SAVE.joined.includes('kanade') ? 'ひびの入った壁。カナデに替えて、技のダッシュブレイクで崩せる' : 'ひびの入った壁。勢いよくぶつかれば崩れそう');
    }
    if (R.tilesInRect(L, ahead, 'C').length && !hintRoom.has('C')) {
      hintRoom.add('C');
      hint(SAVE.joined.includes('akari') ? '影の幕。アカリに替えて、技のボーカルバーストで払える' : '影の幕。冷たくて通れない。澄んだ声なら払えそう');
    }

    // 部屋の端から出る
    const cx = P.x + P.w / 2;
    if (cx > L.w * T && L.def.right) enterRoom(L.def.right, { edge: 'left', y: P.y });
    else if (cx < 0 && L.def.left) enterRoom(L.def.left, { edge: 'right', y: P.y });
  }

  function reachOf() {
    return cur === 'akari' ? 30 : cur === 'sora' ? 24 : 22;
  }

  function attackHits() {
    const reach = reachOf();
    const r = { x: P.dir > 0 ? P.x + P.w - 2 : P.x - reach + 2, y: P.y + 4, w: reach, h: 22 };
    const dmg = P.atk === 3 ? 2 : 1;
    const targets = L.foes.concat(L.boss && !L.boss.dead ? [L.boss] : []);
    for (const f of targets) {
      if (P.hit.has(f) || !R.overlaps(r, f)) continue;
      P.hit.add(f);
      hurtFoe(f, dmg, P.dir * (P.atk === 3 ? 10 : 4));
    }
  }

  // ---------- 技 ----------
  const SKILL_T = { star: 30, dash: 20, burst: 40 };
  function startSkill(kind) {
    P.skillKind = kind;
    P.skillT = SKILL_T[kind];
    P.atk = 0;
    P.atkT = 0;
    P.hit = new Set();
    cool = kind === 'burst' ? 70 : kind === 'dash' ? 46 : 54;
    S.sfx(kind);
    cutin(cur);
    if (kind === 'dash') P.vy = 0;
  }

  function updateSkill() {
    const kind = P.skillKind;
    const age = SKILL_T[kind] - P.skillT;
    P.skillT--;
    const cx = P.x + P.w / 2;
    const cy = P.y + P.h / 2;
    const targets = L.foes.concat(L.boss && !L.boss.dead ? [L.boss] : []);
    if (kind === 'star') {
      if (age === 6) {
        for (const f of targets) {
          const fx = f.x + f.w / 2;
          const fy = f.y + f.h / 2;
          if ((fx - cx) ** 2 + (fy - cy) ** 2 < 44 * 44) hurtFoe(f, 2, Math.sign(fx - cx) * 8);
        }
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          L.parts.push({ x: cx, y: cy, vx: Math.cos(a) * 2.4, vy: Math.sin(a) * 2.4, life: 22, c: i % 2 ? '#ffe36b' : '#ff9ad8', star: true });
        }
      }
    } else if (kind === 'dash') {
      const moved = R.moveX(L, P, P.dir * 4.2, L.boxes);
      const front = { x: P.dir > 0 ? P.x + P.w : P.x - 6, y: P.y + 2, w: 6, h: P.h - 4 };
      const walls = R.tilesInRect(L, front, 'X');
      if (walls.length) breakTiles(walls[0][0], walls[0][1], 'X');
      for (const f of targets) {
        if (P.hit.has(f) || !R.overlaps({ x: P.x - 4, y: P.y, w: P.w + 8, h: P.h }, f)) continue;
        P.hit.add(f);
        hurtFoe(f, 2, P.dir * 12);
      }
      if (tick % 2 === 0) L.parts.push({ x: cx - P.dir * 8, y: P.y + 10 + Math.random() * 14, vx: -P.dir, vy: 0, life: 12, c: '#ff6f8f' });
      if (!moved && !walls.length) P.skillT = Math.min(P.skillT, 2);
    } else if (kind === 'burst') {
      const r = Math.min(64, age * 2.4);
      L.ring = { x: cx, y: cy, r, life: P.skillT };
      for (const f of targets) {
        if (P.hit.has(f)) continue;
        const fx = f.x + f.w / 2;
        const fy = f.y + f.h / 2;
        if ((fx - cx) ** 2 + (fy - cy) ** 2 < r * r) {
          P.hit.add(f);
          hurtFoe(f, 1, 0);
          if (!f.dead && f.kind !== 'boss') f.stun = 150;
          else if (!f.dead) f.stun = 40;
        }
      }
      const cs = R.tilesInCircle(L, cx, cy, r, 'C');
      if (cs.length) breakTiles(cs[0][0], cs[0][1], 'C');
    }
    if (P.skillT <= 0) {
      P.skillKind = '';
      L.ring = null;
    }
  }

  // ひびの壁・影の幕を、つながった分まとめて消す（崩したことは保存して、入り直しても戻さない）
  function breakTiles(tx, ty, ch) {
    const cells = R.connected(L, tx, ty, ch);
    for (const [x, y] of cells) {
      L.grid[y][x] = '.';
      SAVE.flags[`t:${L.id}:${x},${y}`] = true;
      for (let i = 0; i < 5; i++) {
        L.parts.push({ x: x * T + 8, y: y * T + 8, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 3, life: 30, c: ch === 'X' ? '#b48a68' : '#8a5bd0', grav: ch === 'X' });
      }
    }
    save();
    L.layer = null;
    shake = ch === 'X' ? 12 : 4;
    S.sfx(ch === 'X' ? 'break' : 'dispel');
    hint(ch === 'X' ? 'ひびの入った壁が崩れた' : '影の幕が消えた');
  }

  function cutin(id) {
    if (tick - lastCutin < 300 && !DEBUG) return;
    lastCutin = tick;
    const box = $('#cutin');
    box.dataset.char = id;
    $('#cutinImg').src = `assets/chars/${id}-half.jpg`;
    $('#cutinName').textContent = CHARS[id].skillName;
    box.hidden = false;
    box.classList.remove('go');
    void box.offsetWidth;
    box.classList.add('go');
    clearTimeout(cutin.t);
    cutin.t = setTimeout(() => { box.hidden = true; }, 850);
  }

  // ---------- 調べる・拾う ----------
  // 調べられる範囲。キャラの体が、相手のマスの左右 10 点以内にかかっていればよい
  // （ぴったり重ならないと反応しないと、人や扉の前で押しても何も起きないように見える）
  function near(o) {
    const r = { x: o.x * T - 10, y: o.y * T - T, w: T + 20, h: T * 2 };
    return R.overlaps(P, r);
  }

  // 調べられる物が近くにあるか（キャラの頭の上に印を出す）
  function canLook() {
    if (!P || !P.onGround) return false;
    if (L.npc && near(L.npc)) return true;
    return L.doors.some((d) => near(d)) || L.signs.some((s) => near(s));
  }

  function look() {
    P.lookT = 20;
    if (L.npc && near(L.npc)) {
      const id = L.npc.id;
      talk(STORY[id], () => {
        if (!SAVE.joined.includes(id)) SAVE.joined = ORDER.filter((c) => c === id || SAVE.joined.includes(c));
        save();
        L.npc = null;
        cur = id;
        burst(P.x + 6, P.y + 10, '#ffd6f2', 16);
        S.sfx('shard');
        cutin(id);
        refreshHud();
        hint(`${CHARS[id].name}が仲間になった。「替」で替えられる。技は${CHARS[id].skillName}`);
      });
      return;
    }
    for (const d of L.doors) {
      if (!near(d)) continue;
      if (L.boss && !L.boss.dead) { hint('影がいて、扉にもどれない'); S.sfx('locked'); return; }
      const st = R.doorState(d, SAVE);
      if (st === 'key') { S.sfx('locked'); hint('鍵がかかっている。鍵はどこかにあるはず'); return; }
      if (st === 'shards') {
        S.sfx('locked');
        hint(`舞台への扉。欠片をはめるくぼみが 3 つある（いま ${R.shardCount(SAVE)} / 3）`);
        return;
      }
      S.sfx('door');
      enterRoom(d.to, { door: d.toDoor });
      return;
    }
    for (const s of L.signs) {
      if (near(s)) { talk([[null, null, s.text]]); return; }
    }
  }

  function pickUp(it) {
    it.got = true;
    const def = ITEMS[it.kind];
    if (it.kind === 'candy') {
      hp = Math.min(MAX_HP, hp + 2);
      S.sfx('heal');
    } else {
      S.sfx(it.kind === 'shard' ? 'shard' : 'item');
      P.gotT = 36;
    }
    if (it.idx >= 0) setFlag(`item:${L.id}:${it.idx}`);
    burst(it.x * T + 8, it.y * T + 8, it.kind === 'shard' ? '#fff3a0' : '#ffc4e6', 12);
    let line = def.line;
    if (it.kind === 'shard') line += `（${R.shardCount(SAVE)} / 3）`;
    hint(line);
    refreshHud();
    if (it.kind === 'shard' && R.shardCount(SAVE) === 3 && !flag('story:shards')) {
      setFlag('story:shards');
      setTimeout(() => talk(STORY.allShards), 600);
    }
  }

  // ---------- 会話 ----------
  function talk(lines, done) {
    talkQ = lines.slice();
    talkDone = done || null;
    mode = 'talk';
    nextLine();
  }

  function nextLine() {
    const box = $('#talk');
    const line = talkQ.shift();
    if (!line) {
      box.hidden = true;
      mode = 'play';
      const d = talkDone;
      talkDone = null;
      if (d) d();
      return;
    }
    const [who, face, text] = line;
    box.hidden = false;
    const f = $('#talkFace');
    f.hidden = !who;
    if (who) {
      f.dataset.char = who;
      f.style.setProperty('--x', faceX(face));
      $('#talkName').textContent = CHARS[who].name;
    } else {
      $('#talkName').textContent = '';
    }
    $('#talkText').textContent = text;
    S.sfx('talk');
  }

  function faceX(face) {
    const i = Math.max(0, R.FACES.indexOf(face));
    return (i / (R.FACES.length - 1)) * 100 + '%';
  }

  let hintT = 0;
  function hint(text) {
    const h = $('#hint');
    h.textContent = text;
    h.classList.add('on');
    hintT = 200;
  }

  // ---------- 粒 ----------
  function burst(x, y, c, n) {
    if (!L) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 0.6 + Math.random() * 1.8;
      L.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 18 + Math.random() * 12, c });
    }
  }

  function updateParts() {
    for (const p of L.parts) {
      p.x += p.vx;
      p.y += p.vy;
      if (p.grav) p.vy += 0.2;
      else { p.vx *= 0.94; p.vy *= 0.94; }
      p.life--;
    }
    L.parts = L.parts.filter((p) => p.life > 0);
  }

  // ---------- 箱 ----------
  function updateBoxes() {
    for (const b of L.boxes) {
      b.vy = Math.min(PHYS.maxFall, (b.vy || 0) + PHYS.g);
      R.moveY(L, b, b.vy, L.boxes.concat([P]));
    }
    const open = R.platePressed(L, L.boxes.concat([P]));
    if (open !== L.gateOpen) {
      // 格子の中に体や箱がいる間は閉めない
      const gateCells = [];
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.grid[y][x] === 'G') gateCells.push({ x: x * T, y: y * T, w: T, h: T });
      const blocked = !open && gateCells.some((g) => R.overlaps(g, P) || L.boxes.some((b) => R.overlaps(g, b)));
      if (!blocked) {
        L.gateOpen = open;
        L.layer = null;
        S.sfx('gate');
      }
    }
  }

  // ---------- カメラ ----------
  let camX = 0;
  function updateCamera(snap) {
    const target = Math.max(0, Math.min(L.w * T - VW, P.x + P.w / 2 - VW / 2));
    camX = snap ? target : camX + (target - camX) * 0.2;
  }

  // ---------- 進行 ----------
  function step() {
    readInput();
    if (pressed.pause && (mode === 'play' || mode === 'pause')) { togglePause(); return; }
    if (mode === 'play') {
      if (pressed.swap) swapChar();
      updatePlayer();
      if (mode === 'play') {
        updateBoxes();
        updateFoes();
        if (L.boss) updateBoss(L.boss);
        updateShots();
      }
      updateCamera(false);
    } else if (mode === 'talk') {
      if (pressed.attack || pressed.jump || pressed.look || pressed.ok) nextLine();
    } else if (mode === 'dying') {
      deadT++;
      if (deadT > 110) {
        mode = 'play';
        respawn();
        hint('楽屋の鏡のところからやり直す');
      }
    }
    if (L) {
      updateParts();
      if (fade > 0) fade--;
      if (shake > 0) shake--;
    }
    if (hintT > 0 && --hintT === 0) $('#hint').classList.remove('on');
    if (tick % 6 === 0) refreshHudFast();
    tick++;
  }

  // ---------- 描画 ----------
  const THEME = {
    lobby: { back: '#3a1424', back2: '#52203a', pat: '#7a3a4e', wall: '#6b3a2a', top: '#c08a4a', edge: '#2a120e' },
    hall: { back: '#24183a', back2: '#33224f', pat: '#4a3470', wall: '#4b2f2a', top: '#a87a52', edge: '#1c0f0c' },
    gakuya: { back: '#3b2a24', back2: '#4d382e', pat: '#6a4d3c', wall: '#5a3a28', top: '#d6a46a', edge: '#21140c' },
    storage: { back: '#1f1a16', back2: '#2c241d', pat: '#3d3227', wall: '#5c4430', top: '#9c7b55', edge: '#18110b' },
    balcony: { back: '#2a0f1c', back2: '#3f1528', pat: '#6e1f3a', wall: '#5b2034', top: '#d9a35a', edge: '#1a0610' },
    naraku: { back: '#121824', back2: '#1b2434', pat: '#263248', wall: '#3a4456', top: '#7f8ea8', edge: '#0c1018' },
    stage: { back: '#0d0a14', back2: '#1a1326', pat: '#2a1f3a', wall: '#3b2618', top: '#c89254', edge: '#120a06' },
  };

  // 地形は部屋ごとに 1 枚の絵にしておき、壁が崩れたときなどに描き直す
  function buildLayer() {
    const th = THEME[L.def.theme];
    const c = document.createElement('canvas');
    c.width = L.w * T;
    c.height = L.h * T;
    const g = c.getContext('2d');
    for (let y = 0; y < L.h; y++) {
      for (let x = 0; x < L.w; x++) {
        const ch = L.grid[y][x];
        const px = x * T;
        const py = y * T;
        if (ch === '#') {
          g.fillStyle = th.wall;
          g.fillRect(px, py, T, T);
          g.fillStyle = th.edge;
          g.fillRect(px, py + T - 1, T, 1);
          g.fillRect(px + ((y % 2) ? 0 : 8), py, 1, T);
          if (R.tileAt(L, x, y - 1) !== '#') {
            g.fillStyle = th.top;
            g.fillRect(px, py, T, 3);
            g.fillStyle = th.edge;
            g.fillRect(px, py + 3, T, 1);
          }
        } else if (ch === 'X') {
          g.fillStyle = '#7a5a44';
          g.fillRect(px, py, T, T);
          g.fillStyle = '#3a2418';
          g.fillRect(px, py + T - 1, T, 1);
          // ひび
          g.fillRect(px + 7, py + 1, 1, 5);
          g.fillRect(px + 8, py + 5, 1, 4);
          g.fillRect(px + 5, py + 9, 3, 1);
          g.fillRect(px + 4, py + 10, 1, 5);
          g.fillRect(px + 9, py + 9, 1, 1);
          g.fillRect(px + 10, py + 10, 3, 1);
          g.fillStyle = '#a07c5e';
          g.fillRect(px + 1, py + 1, 4, 2);
          g.fillRect(px + 11, py + 3, 3, 2);
        } else if (ch === '=') {
          g.fillStyle = th.top;
          g.fillRect(px, py, T, 4);
          g.fillStyle = th.edge;
          g.fillRect(px, py + 4, T, 1);
          g.fillRect(px + 3, py + 5, 2, 4);
          g.fillRect(px + 11, py + 5, 2, 4);
        } else if (ch === 'G') {
          if (L.gateOpen) {
            g.fillStyle = '#5c6270';
            g.fillRect(px + 2, py, 2, 3);
            g.fillRect(px + 12, py, 2, 3);
          } else {
            g.fillStyle = '#9aa3b5';
            for (let i = 1; i < T; i += 5) g.fillRect(px + i, py, 2, T);
            g.fillStyle = '#5c6270';
            g.fillRect(px, py + 7, T, 2);
          }
        } else if (ch === 'P') {
          g.fillStyle = '#8f96a8';
          g.fillRect(px + 2, py + T - 3, T - 4, 3);
          g.fillStyle = '#ffd36b';
          g.fillRect(px + 6, py + T - 3, 4, 1);
        }
      }
    }
    L.layer = c;
  }

  function drawBack(th) {
    ctx.fillStyle = th.back;
    ctx.fillRect(0, 0, VW, VH);
    // 壁紙のひし形（奥は少し遅く動かす）
    const off = -(camX * 0.5) % 24;
    ctx.fillStyle = th.back2;
    for (let y = 0; y < VH; y += 24) {
      for (let x = off - 24; x < VW + 24; x += 24) {
        const sx = x + ((y / 24) % 2 ? 12 : 0);
        ctx.beginPath();
        ctx.moveTo(sx, y);
        ctx.lineTo(sx + 8, y + 12);
        ctx.lineTo(sx, y + 24);
        ctx.lineTo(sx - 8, y + 12);
        ctx.fill();
      }
    }
    ctx.fillStyle = th.pat;
    for (let x = off - 24; x < VW + 24; x += 24) ctx.fillRect(x + 11, 0, 2, VH);
    if (L.def.theme === 'stage' || L.def.theme === 'lobby') {
      // 天井から垂れる幕
      ctx.fillStyle = '#7a1630';
      for (let x = -((camX * 0.8) % 32) - 32; x < VW + 32; x += 32) {
        ctx.fillRect(x, 0, 30, 14);
        ctx.beginPath();
        ctx.ellipse(x + 15, 14, 15, 6, 0, 0, Math.PI);
        ctx.fill();
      }
    }
  }

  function drawCurtainTiles() {
    for (let y = 0; y < L.h; y++) {
      for (let x = 0; x < L.w; x++) {
        if (L.grid[y][x] !== 'C') continue;
        const px = x * T - Math.round(camX);
        if (px < -T || px > VW) continue;
        const py = y * T;
        ctx.fillStyle = '#2b1446';
        ctx.fillRect(px, py, T, T);
        ctx.fillStyle = '#4b2a7a';
        for (let i = 0; i < 4; i++) {
          const wave = Math.round(Math.sin((tick * 0.06) + y * 0.9 + i) * 1.5);
          ctx.fillRect(px + i * 4 + 1 + wave, py, 2, T);
        }
        if ((x + y) % 3 === 0) {
          ctx.fillStyle = '#c6a0ff';
          const blink = (tick + x * 13) % 150 < 6;
          if (!blink) {
            ctx.fillRect(px + 4, py + 6, 2, 2);
            ctx.fillRect(px + 10, py + 6, 2, 2);
          }
        }
      }
    }
  }

  function sx(x) { return Math.round(x - camX); }

  function drawObjects() {
    const bob = Math.round(Math.sin(tick * 0.08) * 1.5);
    for (const m of L.mirrors) {
      const x = sx(m.x * T);
      const y = m.y * T - T;
      ctx.fillStyle = '#c89a4a';
      ctx.fillRect(x + 2, y + 2, 12, 28);
      ctx.fillStyle = '#9fc6e8';
      ctx.fillRect(x + 4, y + 4, 8, 24);
      ctx.fillStyle = '#e8f6ff';
      ctx.fillRect(x + 5, y + 6 + ((tick >> 3) % 16), 2, 4);
    }
    for (const s of L.signs) {
      const x = sx(s.x * T);
      const y = s.y * T;
      ctx.fillStyle = '#5a3a22';
      ctx.fillRect(x + 7, y + 6, 2, 10);
      ctx.fillStyle = '#c8a06a';
      ctx.fillRect(x + 1, y, 14, 9);
      ctx.fillStyle = '#5a3a22';
      ctx.fillRect(x + 3, y + 3, 10, 1);
      ctx.fillRect(x + 3, y + 5, 7, 1);
    }
    for (const d of L.doors) {
      const x = sx(d.x * T);
      const y = d.y * T - T;
      const locked = R.doorState(d, SAVE) !== 'open';
      ctx.fillStyle = d.lock === 'shards' ? '#3a2350' : '#5a3020';
      ctx.fillRect(x, y, T, T * 2);
      ctx.fillStyle = d.lock === 'shards' ? '#6b45a0' : '#8a5236';
      ctx.fillRect(x + 2, y + 2, 12, 28);
      ctx.fillStyle = '#ffd36b';
      ctx.fillRect(x + 11, y + 16, 2, 2);
      if (d.lock === 'shards') {
        const n = R.shardCount(SAVE);
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = i < n ? '#fff3a0' : '#2a1838';
          ctx.fillRect(x + 4 + i * 3, y + 6, 2, 2);
        }
      } else if (locked) {
        ctx.fillStyle = '#c0c6d4';
        ctx.fillRect(x + 6, y + 12, 4, 4);
      }
    }
    for (const it of L.items) {
      const x = sx(it.x * T);
      const y = it.y * T + bob;
      if (it.kind === 'candy') {
        ctx.fillStyle = '#ff8fc8';
        ctx.fillRect(x + 5, y + 6, 6, 5);
        ctx.fillStyle = '#ffd6ec';
        ctx.fillRect(x + 2, y + 7, 3, 3);
        ctx.fillRect(x + 11, y + 7, 3, 3);
        ctx.fillStyle = '#fff';
        ctx.fillRect(x + 6, y + 7, 2, 1);
      } else if (it.kind === 'key') {
        ctx.fillStyle = '#ffd36b';
        ctx.fillRect(x + 3, y + 5, 5, 5);
        ctx.fillRect(x + 8, y + 7, 6, 2);
        ctx.fillRect(x + 12, y + 9, 2, 2);
        ctx.fillStyle = '#7a5a1a';
        ctx.fillRect(x + 5, y + 7, 1, 1);
      } else {
        // スポットライトの欠片: 光る結晶と、上から差す光
        ctx.fillStyle = 'rgba(255,240,170,0.18)';
        ctx.beginPath();
        ctx.moveTo(x + 8, y - 30);
        ctx.lineTo(x + 16, y + 14);
        ctx.lineTo(x, y + 14);
        ctx.fill();
        ctx.fillStyle = '#fff3a0';
        ctx.beginPath();
        ctx.moveTo(x + 8, y + 1);
        ctx.lineTo(x + 13, y + 8);
        ctx.lineTo(x + 8, y + 15);
        ctx.lineTo(x + 3, y + 8);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x + 7, y + 4, 2, 4);
      }
    }
    for (const b of L.boxes) {
      const x = sx(b.x);
      const y = Math.round(b.y);
      ctx.fillStyle = '#8a5a32';
      ctx.fillRect(x, y, T, T);
      ctx.fillStyle = '#c08a52';
      ctx.fillRect(x + 1, y + 1, T - 2, T - 2);
      ctx.fillStyle = '#8a5a32';
      ctx.fillRect(x + 1, y + 7, T - 2, 2);
      ctx.fillRect(x + 7, y + 1, 2, T - 2);
      ctx.fillStyle = '#5a3418';
      ctx.fillRect(x, y + T - 1, T, 1);
    }
    if (L.npc) {
      const n = L.npc;
      drawSprite(n.id, frameOf(n.id, 'idle', tick >> 4), n.x * T + 8, (n.y + 1) * T, P.x < n.x * T ? -1 : 1, 1);
      if ((tick >> 4) % 2 === 0) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(sx(n.x * T + 7), n.y * T - 30, 3, 7);
        ctx.fillRect(sx(n.x * T + 7), n.y * T - 21, 3, 3);
      }
    }
  }

  function drawFoes() {
    for (const f of L.foes) {
      const x = sx(f.x);
      const y = Math.round(f.y);
      const lit = f.flash > 0 && f.flash % 2;
      if (f.kind === 'dust') {
        const sq = Math.round(Math.sin(tick * 0.2 + f.x) * 1);
        ctx.fillStyle = lit ? '#ffffff' : '#2a1a3a';
        ctx.beginPath();
        ctx.ellipse(x + 7, y + 7 - sq, 8, 6 + sq, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = lit ? '#ffffff' : '#7a5aa8';
        for (let i = 0; i < 6; i++) ctx.fillRect(x + i * 2 + 1, y + (i % 2 ? 0 : 1) - sq, 1, 2);
        ctx.fillStyle = f.stun ? '#9fd0ff' : '#ffe36b';
        const ex = f.vx > 0 ? 2 : -2;
        ctx.fillRect(x + 4 + ex, y + 5, 2, 2);
        ctx.fillRect(x + 9 + ex, y + 5, 2, 2);
      } else {
        const flap = (tick >> 3) % 2;
        ctx.fillStyle = lit ? '#ffffff' : '#7a5aa8';
        ctx.fillRect(x + 3, y + 1, 8, 8);
        ctx.fillRect(x - 1, y + (flap ? -1 : 3), 6, 5);
        ctx.fillRect(x + 9, y + (flap ? -1 : 3), 6, 5);
        ctx.fillStyle = lit ? '#ffffff' : '#2a1a3a';
        ctx.fillRect(x + 4, y + 2, 6, 6);
        ctx.fillRect(x, y + (flap ? 0 : 4), 4, 3);
        ctx.fillRect(x + 10, y + (flap ? 0 : 4), 4, 3);
        ctx.fillStyle = f.stun ? '#9fd0ff' : '#ff6f8f';
        ctx.fillRect(x + 5, y + 4, 1, 1);
        ctx.fillRect(x + 8, y + 4, 1, 1);
      }
      if (f.stun) {
        ctx.fillStyle = '#ffe36b';
        ctx.fillRect(x + 3 + ((tick >> 2) % 8), y - 4, 2, 2);
      }
    }
    for (const s of L.shots) {
      const x = sx(s.x);
      const y = Math.round(s.y);
      ctx.fillStyle = '#c6a0ff';
      ctx.fillRect(x - 3, y - 1, 4, 4);
      ctx.fillRect(x, y - 6, 1, 6);
      ctx.fillRect(x, y - 6, 3, 1);
    }
  }

  function drawBoss(b) {
    if (b.dead) return;
    const x = sx(b.x);
    const y = Math.round(b.y);
    const lit = b.flash > 0 && b.flash % 2;
    const wob = Math.sin(tick * 0.1) * 2;
    ctx.fillStyle = lit ? '#ffffff' : '#1c1028';
    ctx.beginPath();
    ctx.ellipse(x + 20, y + 30, 22 + wob, 19, 0, 0, Math.PI * 2);
    ctx.fill();
    // ふちのもや
    ctx.fillStyle = lit ? '#ffffff' : '#3a2456';
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + tick * 0.03;
      ctx.fillRect(x + 20 + Math.cos(a) * (21 + wob) - 2, y + 30 + Math.sin(a) * 18 - 2, 4, 4);
    }
    // シルクハット
    ctx.fillStyle = lit ? '#ffffff' : '#0e0816';
    ctx.fillRect(x + 8, y + 10, 24, 3);
    ctx.fillRect(x + 12, y - 4, 16, 14);
    ctx.fillStyle = '#8a1a3a';
    ctx.fillRect(x + 12, y + 6, 16, 2);
    // 目
    ctx.fillStyle = b.stun ? '#9fd0ff' : '#ffe36b';
    const ex = b.dir > 0 ? 3 : -3;
    ctx.fillRect(x + 12 + ex, y + 24, 4, 3);
    ctx.fillRect(x + 24 + ex, y + 24, 4, 3);
    ctx.fillStyle = '#ff6f8f';
    ctx.fillRect(x + 16 + ex, y + 34, 8, 2);
  }

  // 動きの名前と刻みから、こまの番号を選ぶ
  function frameOf(id, motion, n) {
    const m = SPRITES[id].motions;
    const list = m[motion] || m.idle;
    return list[((n % list.length) + list.length) % list.length];
  }

  function walkCycle(id) {
    const m = SPRITES[id].motions;
    // シートのドットが 1 こまだけの動きは、待機・歩き・走りを順に回して足を運ぶ（ヨルカケと同じ）
    return m.walk.length >= 3 ? m.walk : [m.idle[0], m.walk[0], m.run[0], m.walk[0]];
  }

  // 足もと（x は体の中央、footY は床）に合わせて、こまを描く
  function drawSprite(id, fi, x, footY, dir, alpha) {
    const [fx, fy, fw, fh] = SPRITES[id].frames[fi];
    const flip = dir !== CHARS[id].facing;
    const dx = Math.round(x - camX - fw / 2);
    const dy = Math.round(footY - fh + 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    if (flip) {
      ctx.translate(dx + fw, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(IMG[id], fx, fy, fw, fh, 0, 0, fw, fh);
    } else {
      ctx.drawImage(IMG[id], fx, fy, fw, fh, dx, dy, fw, fh);
    }
    ctx.restore();
  }

  function playerFrame() {
    const m = SPRITES[cur].motions;
    if (mode === 'dying') return frameOf(cur, 'down', Math.min(m.down.length - 1, deadT >> 4));
    if (P.hurtT > 0) return frameOf(cur, 'damage', P.hurtT >> 3);
    if (P.gotT > 0) return frameOf(cur, m.item ? 'item' : 'skill', 0);
    if (P.skillT > 0) return P.skillKind === 'dash' && cur === 'kanade' ? frameOf(cur, 'run', tick >> 2) : frameOf(cur, 'skill', 0);
    if (P.atkT > 0) return frameOf(cur, 'attack', P.atk - 1);
    if (!P.onGround) {
      const j = m.jump;
      const i = P.vy < -1.5 ? 0 : P.vy > 1.5 ? j.length - 1 : Math.floor((j.length - 1) / 2);
      return j[i];
    }
    if (P.push && m.push) return m.push[0];
    if (P.pull && m.pull) return m.pull[0];
    if (P.lookT > 0 && m.examine) return m.examine[0];
    if (P.walkT > 0 || P.push || P.pull) {
      const cyc = walkCycle(cur);
      return cyc[Math.floor(P.walkT / 8) % cyc.length];
    }
    return frameOf(cur, 'idle', tick >> 5);
  }

  function render() {
    if (!L) return;
    const th = THEME[L.def.theme];
    ctx.save();
    if (shake > 0) ctx.translate(Math.round((Math.random() - 0.5) * 3), Math.round((Math.random() - 0.5) * 3));
    drawBack(th);
    if (!L.layer) buildLayer();
    ctx.drawImage(L.layer, -Math.round(camX), 0);
    drawCurtainTiles();
    drawObjects();
    drawFoes();
    if (L.boss) drawBoss(L.boss);
    if (L.ring) {
      ctx.strokeStyle = 'rgba(255,190,90,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx(L.ring.x), L.ring.y, L.ring.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,240,180,0.5)';
      ctx.beginPath();
      ctx.arc(sx(L.ring.x), L.ring.y, Math.max(1, L.ring.r - 6), 0, Math.PI * 2);
      ctx.stroke();
    }
    if (P && (mode !== 'ending')) {
      const blink = P.invT > 0 && mode !== 'dying' && (P.invT >> 2) % 2;
      const fi = playerFrame();
      if (P.skillKind === 'dash') {
        // 突進の残像
        drawSprite(cur, fi, P.x + P.w / 2 - P.dir * 14, P.y + P.h, P.dir, 0.25);
        drawSprite(cur, fi, P.x + P.w / 2 - P.dir * 7, P.y + P.h, P.dir, 0.45);
      }
      if (!blink) drawSprite(cur, fi, P.x + P.w / 2, P.y + P.h, P.dir, 1);
      if (P.atkT > 0) drawSlash();
      if (mode === 'play' && canLook()) {
        // 「調」で何かできる印
        const mx = sx(P.x + P.w / 2);
        const my = Math.round(P.y) - 12 + ((tick >> 4) % 2);
        ctx.fillStyle = '#160a12';
        ctx.fillRect(mx - 5, my - 1, 11, 9);
        ctx.fillStyle = '#e8b84a';
        ctx.fillRect(mx - 4, my, 9, 7);
        ctx.fillStyle = '#160a12';
        ctx.fillRect(mx, my + 1, 1, 1);
        ctx.fillRect(mx - 1, my + 2, 3, 1);
        ctx.fillRect(mx - 2, my + 3, 5, 1);
        ctx.fillRect(mx, my + 4, 1, 2);
      }
    }
    for (const p of L.parts) {
      ctx.fillStyle = p.c;
      const s = p.star ? 3 : 2;
      ctx.fillRect(sx(p.x) - 1, Math.round(p.y) - 1, s, s);
    }
    // 部屋の奈落・倉庫は暗く、キャラのまわりだけ明るい
    if (L.def.theme === 'naraku' || L.def.theme === 'storage') {
      const g = ctx.createRadialGradient(sx(P.x + 6), P.y + 15, 30, sx(P.x + 6), P.y + 15, 150);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.55)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VW, VH);
    }
    if (fade > 0) {
      ctx.fillStyle = `rgba(10,6,16,${fade / 14})`;
      ctx.fillRect(0, 0, VW, VH);
    }
    ctx.restore();
  }

  function drawSlash() {
    const age = (P.atk === 3 ? 20 : 15) - P.atkT;
    if (age < 2 || age > 10) return;
    const reach = reachOf();
    const cx = sx(P.x + P.w / 2 + P.dir * 6);
    const cy = P.y + 15;
    const col = cur === 'sora' ? '255,170,230' : cur === 'kanade' ? '255,110,140' : '255,190,80';
    ctx.strokeStyle = `rgba(${col},${1 - age / 11})`;
    ctx.lineWidth = P.atk === 3 ? 3 : 2;
    ctx.beginPath();
    const a0 = P.dir > 0 ? -1.2 : Math.PI + 1.2;
    const a1 = P.dir > 0 ? 1.0 : Math.PI - 1.0;
    ctx.arc(cx, cy, reach - 4, Math.min(a0, a1), Math.max(a0, a1), P.dir < 0);
    ctx.stroke();
  }

  // ---------- 表示（HTML の部分） ----------
  let hudSig = '';
  function refreshHud() {
    hudSig = '';
    refreshHudFast();
  }

  function refreshHudFast() {
    if (!P) return;
    const face = mode === 'dying' ? 'troubled' : R.pickFace({ down: mode === 'dying', hurt: P.hurtT > 0, got: P.gotT > 0, skill: P.skillT > 0, kill: P.killT > 0, hp, idle: P.idle });
    const sig = [cur, hp, face, R.shardCount(SAVE), flag('item:storage:0'), SAVE.joined.join()].join('|');
    if (sig === hudSig) return;
    hudSig = sig;
    const ch = CHARS[cur];
    const f = $('#hudFace');
    f.dataset.char = cur;
    f.style.setProperty('--x', faceX(face));
    f.setAttribute('aria-label', ch.full);
    $('#hudName').textContent = ch.name;
    $('#hudSkill').textContent = '技 ' + ch.skillName;
    const hearts = $('#hudHp');
    hearts.textContent = '';
    for (let i = 0; i < MAX_HP; i++) {
      const el = document.createElement('i');
      if (i < hp) el.className = 'on';
      hearts.appendChild(el);
    }
    hearts.setAttribute('aria-label', `体力 ${hp} / ${MAX_HP}`);
    $('#hudShards').textContent = R.shardCount(SAVE);
    $('#hudKey').hidden = !flag('item:storage:0');
    const team = $('#hudTeam');
    team.textContent = '';
    for (const id of SAVE.joined) {
      const el = document.createElement('span');
      el.className = 'mate' + (id === cur ? ' cur' : '');
      el.dataset.char = id;
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', CHARS[id].name + (id === cur ? '（いま）' : ''));
      team.appendChild(el);
    }
    $('#bossBar').hidden = !(L && L.boss && !L.boss.dead);
  }

  // ---------- 画面の切り替え ----------
  function showOverlay(id) {
    for (const el of document.querySelectorAll('.ov')) el.hidden = el.id !== id;
    document.body.classList.toggle('in-menu', !!id);
    document.body.classList.toggle('playing', !id);
    if (id) {
      const first = $('#' + id + ' button, #' + id + ' a');
      if (first && id !== 'loading') first.focus({ preventScroll: true });
    }
  }

  function togglePause() {
    if (mode === 'play') {
      mode = 'pause';
      showOverlay('pause');
      S.suspend();
    } else if (mode === 'pause') {
      mode = 'play';
      showOverlay(null);
      S.resume();
    }
  }

  function begin(fresh) {
    S.init();
    S.setMuted(SAVE.muted);
    if (fresh) {
      const muted = SAVE.muted;
      SAVE = R.defaultSave();
      SAVE.muted = muted;
    }
    SAVE.started = true;
    save();
    cur = 'sora';
    hp = MAX_HP;
    hintRoom = new Set();
    mode = 'play';
    showOverlay(null);
    respawn();
    refreshHud();
    if (fresh || !flag('story:intro')) {
      setFlag('story:intro');
      talk(STORY.intro, () => hint('右の廊下へ。立て札や扉の前で「調」を押すと、読んだり入ったりできる'));
    }
  }

  function toTitle() {
    S.stopMusic();
    mode = 'title';
    $('#talk').hidden = true;
    refreshTitle();
    showOverlay('title');
  }

  let resetArmed = false;
  function refreshTitle() {
    resetArmed = false;
    $('#btnCont').hidden = !SAVE.started;
    $('#btnStart').textContent = 'はじめから';
    $('#titleNote').textContent = SAVE.cleared ? '物語をクリアした記録があります' : '';
  }

  function showEnding() {
    mode = 'ending';
    showOverlay('ending');
  }

  function setMuteButton() {
    const b = $('#btnMute');
    b.setAttribute('aria-pressed', String(SAVE.muted));
    b.setAttribute('aria-label', SAVE.muted ? '音を出す' : '音を消す');
    b.textContent = SAVE.muted ? '音なし' : '音あり';
  }

  // ---------- 1 秒 60 回の刻み ----------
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

  async function init() {
    bindPad();
    $('#btnStart').addEventListener('click', () => {
      if (SAVE.started && !resetArmed) {
        resetArmed = true;
        $('#btnStart').textContent = 'もう一度押すと、記録を消してはじめから';
        return;
      }
      begin(true);
    });
    $('#btnCont').addEventListener('click', () => begin(false));
    $('#btnHowto').addEventListener('click', () => showOverlay('howto'));
    $('#btnChars').addEventListener('click', () => showOverlay('chars'));
    for (const b of document.querySelectorAll('[data-back]')) b.addEventListener('click', () => { refreshTitle(); showOverlay('title'); });
    $('#btnResume').addEventListener('click', togglePause);
    $('#btnQuit').addEventListener('click', toTitle);
    $('#btnEndTitle').addEventListener('click', toTitle);
    $('#btnTalk').addEventListener('click', () => { if (mode === 'talk') nextLine(); });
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
      } else if (mode !== 'pause') {
        S.resume();
      }
    });
    setMuteButton();
    showOverlay('loading');
    requestAnimationFrame(frame);
    try {
      await loadImages();
    } catch (e) {
      $('#loadingText').textContent = 'キャラの絵を読み込めませんでした。電波のよい所で開き直してください';
      return;
    }
    enterRoom('lobby', { x: START.x, y: START.y });
    mode = 'title';
    refreshTitle();
    refreshHud();
    showOverlay('title');
  }

  // 動作確認用（URL に ?debug を付けたときだけ）
  if (DEBUG) {
    window.gakuyaDebug = {
      get mode() { return mode; },
      get L() { return L; },
      get P() { return P; },
      get hp() { return hp; },
      get save() { return SAVE; },
      get cur() { return cur; },
      begin(fresh = true) { begin(fresh); if (mode === 'talk') { talkQ = []; nextLine(); } },
      run(frames, input) {
        frozen = true;
        forced = input || {};
        for (let i = 0; i < frames; i++) step();
        forced = null;
      },
      thaw() { frozen = false; },
      room(id, x, y) { enterRoom(id, { x, y }); },
      join(ids) { SAVE.joined = ORDER.filter((c) => c === 'sora' || ids.includes(c)); refreshHud(); },
      use(id) { cur = id; refreshHud(); },
      flag(k) { setFlag(k); },
      skipTalk() { while (mode === 'talk') nextLine(); },
    };
  }

  init();
})();
