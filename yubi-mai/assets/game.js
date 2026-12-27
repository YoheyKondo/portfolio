// ユビマイ本体: 入力（タッチのスワイプ・タップ・長押し、キー）、キャラと敵の動き、技、戦いの進め方、描画。
// 決まりの計算は rules.js、動きの見せ方の計算は fx.js、こまの位置は sprites.js にある。
//
// 見せ方の方針（モーションが主役）: シートのこまは動きごとに 1〜4 枚しかないので、こまの間を
//   ・前のこまを薄く重ねて切り替える（crossfade）・つぶれと伸び（ばね）・進む向きへの傾き
//   ・ダッシュと技の残像・攻撃の弧（スミア）・当たった瞬間の一時停止とカメラの揺れと寄り
//   ・見切りと最後の一撃のスローモーション
//   でつないで、少ないこまでも大きく滑らかに見せる。
// Why not こまを描き足す: 原画は補正や描き足しをせず、切り出しと背景抜きだけにする方針（作者のシートのまま見せる）。
(function () {
  'use strict';
  const S = window.YM_SPRITES;
  const R = window.YM_RULES;
  const FX = window.YM_FX;
  const A = window.YM_AUDIO;
  const $ = (id) => document.getElementById(id);
  const { clamp, lerp, ease } = FX;
  const DEBUG = /[?&]debug\b/.test(location.search);
  // 端末で「視差効果を減らす」を選んでいる人には、画面の揺れを止め、光る演出を弱くする
  const reduced = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  // ---------- 画面の大きさ ----------
  // 中の座標は高さ 640 に固定し、幅は端末の縦横比に合わせる（細い端末ほど狭い）
  const H = 640;
  let W = 360;
  let viewScale = 1;
  let viewX = 0;
  let viewY = 0;
  const FLOOR = H * 0.84;
  const HC = H * 0.37; // キャラの背の高さ（画面の 4 割弱。大きく見せる）
  const EDGE = HC * 0.17; // キャラが画面の端からはみ出さない幅
  const canvas = $('screen');
  const ctx = canvas.getContext('2d');
  const stage = $('stage');
  function resize() {
    const r = stage.getBoundingClientRect();
    const cw = Math.max(1, r.width);
    const ch = Math.max(1, r.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    W = clamp((H * cw) / ch, 280, 520);
    viewScale = Math.min(cw / W, ch / H) * dpr;
    viewX = (canvas.width - W * viewScale) / 2;
    viewY = (canvas.height - H * viewScale) / 2;
  }

  // ---------- 絵 ----------
  // キャラごとに、元のこまの画像と、残像用にキャラの色で塗りつぶした画像、当たったとき用の白い画像を作る
  const IMG = {};
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error(src));
      im.src = src;
    });
  }
  function tinted(im, color) {
    const c = document.createElement('canvas');
    c.width = im.width;
    c.height = im.height;
    const g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    return c;
  }
  async function loadAll() {
    await Promise.all(R.ORDER.map(async (id) => {
      const im = await loadImage(`assets/chars/${id}.webp`);
      IMG[id] = { atlas: im, tint: tinted(im, R.CHARS[id].color), white: tinted(im, '#ffffff') };
    }));
  }

  // こまを 1 枚描く。足もとが (x, y)。facing が -1 なら左右を反転する。sx・sy はつぶれと伸び、rot は傾き（足もとを中心に回す）
  function drawFrame(g, id, fi, x, y, facing, o) {
    const fr = S[id].frames[fi];
    if (!fr) return;
    const [fx, fy, fw, fh, ax, u] = fr;
    const k = HC / u;
    const src = o && o.src ? IMG[id][o.src] : IMG[id].atlas;
    g.save();
    g.translate(x, y);
    if (o && o.rot) g.rotate(o.rot * facing);
    g.scale(facing * k * ((o && o.sx) || 1), k * ((o && o.sy) || 1));
    if (o && o.alpha !== undefined) g.globalAlpha *= o.alpha;
    g.drawImage(src, fx, fy, fw, fh, -ax, -fh, fw, fh);
    g.restore();
  }
  function poseFrame(id, pose, t, fps, loop) {
    const list = S[id].poses[pose] || S[id].poses.idle;
    const n = list.length;
    let i = Math.floor(t * fps);
    i = loop ? i % n : Math.min(n - 1, i);
    return list[i];
  }

  // ---------- 保存 ----------
  let save = R.defaultSave();
  try { save = R.parseSave(localStorage.getItem(R.STORE)); } catch (e) { /* 保存できない端末では既定値で遊ぶ */ }
  function writeSave() {
    try { localStorage.setItem(R.STORE, JSON.stringify(save)); } catch (e) { /* 保存できなくても遊べる */ }
  }
  A.setMuted(save.muted);

  // ---------- 状態 ----------
  let mode = 'menu'; // menu | play | pause
  let G = null; // 1 回の遊び
  let P = null; // 自分のキャラ
  let now = 0; // ゲームの中の時刻（スローで遅くなる）
  let realNow = 0;
  const fx = { parts: [], smears: [], rings: [], texts: [], trail: [], bursts: [], trauma: 0, flash: 0, flashColor: '#fff', hitstop: 0, slowLeft: 0, slowDur: 1, slowFloor: 0.25,
    zoom: { v: 1, vel: 0 }, zoomTarget: 1, focus: null, enemyFreeze: 0 };

  function newGame(charId) {
    const c = R.CHARS[charId];
    G = { charId, hp: c.hp, maxHp: c.hp, gauge: 0, score: 0, combo: 0, comboT: 0, maxCombo: 0, perfects: 0,
      battle: -1, btime: 0, total: 0, spawned: 0, enemies: [], shots: [], phase: 'intro', phaseT: 0, damaged: false, battleDamaged: false, cleared: false, hintsShown: {} };
    P = { id: charId, x: W / 2, y: FLOOR, vx: 0, vy: 0, facing: 1, ground: true, state: 'idle', st: 0, pose: 'idle', frame: S[charId].poses.idle[0],
      prev: -1, changedAt: -1, step: -1, atkEnd: -9, hitDone: false, queue: null, inv: 0, crit: false, airAtk: 0, airDash: 0, target: null,
      sq: { v: 0, vel: 0 }, lean: 0, dashDir: 1, dashFrom: 0, dashTo: 0, dashHit: new Set(), skillT: 0, skillKind: '', skillStep: 0, trailT: 0, atkId: 0 };
    fx.parts.length = 0; fx.smears.length = 0; fx.rings.length = 0; fx.texts.length = 0; fx.trail.length = 0; fx.bursts.length = 0;
    fx.trauma = 0; fx.flash = 0; fx.hitstop = 0; fx.slowLeft = 0; fx.zoom.v = 1; fx.zoomTarget = 1; fx.focus = null; fx.enemyFreeze = 0;
    startBattle(0);
  }

  function startBattle(i) {
    G.battle = i;
    G.btime = 0;
    G.spawned = 0;
    G.enemies.length = 0;
    G.shots.length = 0;
    G.phase = 'intro';
    G.phaseT = 0;
    G.battleDamaged = false;
    fx.zoomTarget = 1;
    fx.focus = null;
    fx.slowLeft = 0;
    fx.trail.length = 0;
    setPlayer('idle');
    P.x = W / 2;
    P.y = FLOOR;
    P.vy = 0;
    P.ground = true;
    const b = R.BATTLES[i];
    banner(`<small>戦い ${i + 1} / ${R.BATTLES.length}</small>${b.name}`, 'go');
    A.play('warn');
    updateHud(true);
  }

  // ---------- 自分のキャラの動き ----------
  const GRAV = 2700;
  const JUMP_V = 980;
  function setPlayer(state, pose) {
    P.state = state;
    P.st = 0;
    P.pose = pose || state;
  }
  function busy() {
    return ['atk', 'dash', 'hurt', 'skill', 'down', 'win', 'dodge', 'dive', 'air', 'pre'].includes(P.state);
  }
  function enemiesAlive() {
    return G.enemies.filter((e) => !e.dead);
  }
  // タップの向かう先: いちばん近い敵（高すぎる所にいる敵は、地上からは狙わない）
  function nearestEnemy(fromAir) {
    let best = null;
    let bd = Infinity;
    for (const e of G.enemies) {
      if (e.dead || e.spawnT < 0.2) continue;
      if (!fromAir && e.y < FLOOR - HC * 1.35) continue;
      const d = Math.abs(e.x - P.x) + Math.abs(e.y - (P.y - HC * 0.5)) * 0.3;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function act(kind) {
    if (mode !== 'play' || !G || !P) return;
    if (G.phase !== 'fight' && G.phase !== 'intro') return;
    if (P.state === 'down' || P.state === 'win') return;
    if (busy()) {
      // 攻撃の後半・着地の間に入った操作は、少しの間とっておいて、空いたらすぐ出す
      P.queue = { kind, t: now };
      if (kind === 'up' && P.state === 'atk' && P.hitDone) return doAct(kind);
      if ((kind === 'left' || kind === 'right') && (P.state === 'atk' && P.hitDone)) return doAct(kind);
      if (kind === 'down' && P.state === 'atk' && P.hitDone) return doAct(kind);
      if (kind === 'hold' && P.state !== 'skill') return doAct(kind);
      return;
    }
    doAct(kind);
  }
  function doAct(kind) {
    P.queue = null;
    const c = R.CHARS[P.id];
    if (kind === 'hold') {
      if (G.gauge >= 100) startSkill();
      else coach('ゲージが満タンになると、長押しで技が出せます', 2);
      return;
    }
    if (kind === 'left' || kind === 'right') {
      if (!P.ground && P.airDash >= 1) return;
      if (!P.ground) P.airDash++;
      const dir = kind === 'left' ? -1 : 1;
      P.facing = dir;
      P.dashDir = dir;
      P.dashFrom = P.x;
      P.dashTo = clamp(P.x + dir * c.dash, EDGE, W - EDGE);
      P.dashHit = new Set();
      P.inv = Math.max(P.inv, 0.22);
      if (!P.ground) P.vy = Math.min(P.vy, 0) * 0.2;
      setPlayer('dash');
      fx.zoomTarget = 1.04;
      A.play('dash');
      for (let i = 0; i < 8; i++) dust(P.x - dir * 10, FLOOR, -dir);
      return;
    }
    if (kind === 'up') {
      if (!P.ground) return;
      setPlayer('pre', 'land');
      P.sq.vel = 6;
      return;
    }
    if (kind === 'down') {
      if (!P.ground) {
        setPlayer('dive', 'fall');
        P.vy = 1500;
        P.inv = Math.max(P.inv, 0.3);
        A.play('dash');
        return;
      }
      setPlayer('dodge', 'turn');
      P.perfectUsed = false;
      P.inv = Math.max(P.inv, R.DODGE);
      P.vx = -P.facing * 190;
      A.play('dodge');
      return;
    }
    if (kind === 'tap') {
      if (!P.ground) {
        if (P.airAtk >= 2) return;
        P.airAtk++;
        const t = nearestEnemy(true);
        if (t) P.facing = t.x < P.x ? -1 : 1;
        P.atkId++;
        P.hitDone = false;
        P.vy = Math.min(P.vy, 0) * 0.3 - 120;
        setPlayer('air', 'atk1');
        A.play('swing');
        smear(1);
        return;
      }
      const t = nearestEnemy(false);
      if (t) {
        P.facing = t.x < P.x ? -1 : 1;
        if (Math.abs(t.x - P.x) > c.reach * 0.9 + t.r && t.y > FLOOR - HC * 1.35) {
          P.target = t;
          setPlayer('run');
          return;
        }
      }
      startAttack();
    }
  }
  function startAttack() {
    const step = R.nextComboStep(P.step, now - P.atkEnd);
    P.step = step;
    P.atkId++;
    P.hitDone = false;
    setPlayer('atk', R.COMBO[step].pose);
    P.sq.vel = -3;
    A.play('swing');
  }

  function startSkill() {
    G.gauge = 0;
    const c = R.CHARS[P.id];
    P.skillKind = c.skill.kind;
    P.skillStep = 0;
    P.skillT = 0;
    P.inv = Math.max(P.inv, 1.3);
    setPlayer('skill');
    fx.enemyFreeze = 0.6;
    fx.zoomTarget = 1.16;
    fx.focus = 'player';
    flash(c.glow, 0.5);
    cutin(P.id);
    A.play('skill');
    updateHud(true);
  }

  function updatePlayer(dt) {
    const c = R.CHARS[P.id];
    P.st += dt;
    P.inv = Math.max(0, P.inv - dt);
    // 重さ: 宙にいれば落ちる
    if (!P.ground && P.state !== 'dash' && !(P.state === 'skill' && P.skillKind === 'tripledash')) {
      P.vy += GRAV * dt * (P.state === 'air' ? 0.45 : 1);
      P.y += P.vy * dt;
      if (P.y >= FLOOR) {
        P.y = FLOOR;
        P.ground = true;
        P.airAtk = 0;
        P.airDash = 0;
        const hard = P.vy > 1200 || P.state === 'dive';
        P.sq.vel = hard ? 9 : 5;
        if (P.state === 'dive') diveImpact();
        if (P.state !== 'skill' && P.state !== 'hurt' && P.state !== 'down') setPlayer('land');
        A.play('land');
        for (let i = 0; i < (hard ? 14 : 7); i++) dust(P.x, FLOOR, i % 2 ? 1 : -1);
        ring(P.x, FLOOR - 2, 10, hard ? 90 : 50, 0.35, '#ffffff', 2, 0.35);
      }
    }
    if (P.vx) {
      P.x += P.vx * dt;
      P.vx *= Math.pow(0.0008, dt);
      if (Math.abs(P.vx) < 4) P.vx = 0;
    }

    switch (P.state) {
      case 'idle':
        P.pose = 'idle';
        break;
      case 'run': {
        const t = P.target;
        if (!t || t.dead || P.st > 0.9) { setPlayer('idle'); break; }
        P.facing = t.x < P.x ? -1 : 1;
        P.x += P.facing * 380 * dt;
        if (Math.abs(t.x - P.x) <= c.reach * 0.75 + t.r) startAttack();
        break;
      }
      case 'pre':
        if (P.st >= 0.06) {
          P.ground = false;
          P.vy = -JUMP_V;
          setPlayer('jump', 'up');
          P.sq.vel = -7;
          A.play('jump');
          for (let i = 0; i < 6; i++) dust(P.x, FLOOR, i % 2 ? 1 : -1);
        }
        break;
      case 'jump':
        P.pose = P.vy < -260 ? 'up' : P.vy < 220 ? 'apex' : 'fall';
        break;
      case 'land':
        if (P.st >= 0.13) setPlayer('idle');
        break;
      case 'dash': {
        const p = ease.outCubic(P.st / 0.2);
        P.x = lerp(P.dashFrom, P.dashTo, p);
        dashHits(1, P.dashHit);
        if (P.st >= 0.22) {
          if (P.ground) setPlayer('idle');
          else setPlayer('jump', 'fall');
          fx.zoomTarget = 1;
        }
        break;
      }
      case 'dodge':
        if (P.st >= R.DODGE + 0.06) setPlayer('idle');
        break;
      case 'dive':
        break;
      case 'atk': {
        const st = R.COMBO[P.step];
        const k = P.st / st.dur;
        if (P.st < st.dur * 0.5) P.x += P.facing * st.step * 4 * dt;
        if (!P.hitDone && k >= st.hitAt) {
          P.hitDone = true;
          smear(P.step === 2 ? 3 : P.step + 1);
          attackHit(P.step, false);
        }
        if (k >= 1) {
          P.atkEnd = now;
          setPlayer('idle');
        }
        break;
      }
      case 'air': {
        if (!P.hitDone && P.st >= 0.08) {
          P.hitDone = true;
          attackHit(0, true);
        }
        if (P.st >= 0.26) setPlayer(P.ground ? 'idle' : 'jump', P.ground ? 'idle' : 'fall');
        break;
      }
      case 'hurt':
        if (P.st >= 0.38) setPlayer(P.ground ? 'idle' : 'jump', P.ground ? 'idle' : 'fall');
        break;
      case 'skill':
        updateSkill(dt);
        break;
      case 'down':
      case 'win':
        break;
    }
    P.x = clamp(P.x, EDGE, W - EDGE);
    // とっておいた操作を出す
    if (P.queue && !busy() && now - P.queue.t < 0.28) doAct(P.queue.kind);
    else if (P.queue && now - P.queue.t >= 0.28) P.queue = null;

    // こま
    let fi;
    const pose = P.pose;
    if (pose === 'idle') fi = poseFrame(P.id, 'idle', now, 3, true);
    else if (pose === 'run') fi = poseFrame(P.id, 'run', P.st, 11, true);
    else if (pose === 'turn') fi = poseFrame(P.id, 'turn', P.st, 10, true);
    else fi = poseFrame(P.id, pose, P.st, 8, false);
    if (fi !== P.frame) {
      P.prev = P.frame;
      P.frame = fi;
      P.changedAt = realNow;
    }
    // つぶれと伸び・傾き
    FX.spring(P.sq, 0, dt, 260, 16);
    const leanTarget = P.state === 'dash' ? 0.16 : P.state === 'run' ? 0.08 : P.state === 'hurt' ? -0.14 : 0;
    P.lean = lerp(P.lean, leanTarget, 1 - Math.pow(0.0001, dt));
    // 残像
    const trailing = P.state === 'dash' || P.state === 'dive' || (P.state === 'skill' && P.st > 0.3) || fx.slowLeft > 0;
    P.trailT -= dt;
    if (trailing && P.trailT <= 0) {
      P.trailT = 0.028;
      fx.trail.unshift({ x: P.x, y: P.y, frame: P.frame, facing: P.facing, rot: P.lean, t: realNow });
      if (fx.trail.length > 9) fx.trail.pop();
    }
  }

  // ---------- 技 ----------
  function updateSkill(dt) {
    const c = R.CHARS[P.id];
    P.skillT += dt;
    const t = P.skillT;
    const pw = c.power;
    if (t < 0.5) { P.pose = 'skill'; return; }
    switch (P.skillKind) {
      case 'wave':
        if (P.skillStep === 0) {
          P.skillStep = 1;
          for (const d of [-1, 1]) G.shots.push({ kind: 'pwave', x: P.x, y: FLOOR, vx: d * 560, r: 34, life: 1.2, mine: true, hit: new Set(), dmg: 4 * pw, color: c.color });
          ring(P.x, FLOOR - HC * 0.5, 20, 200, 0.5, c.glow, 4, 0.8);
          shake(0.5);
          A.play('boom');
        }
        if (t > 1.0) endSkill();
        break;
      case 'tripledash': {
        const seg = Math.floor((t - 0.5) / 0.26);
        if (seg >= 3) { endSkill(); break; }
        if (seg !== P.skillStep - 1) {
          P.skillStep = seg + 1;
          P.dashDir = seg % 2 === 0 ? (P.x < W / 2 ? 1 : -1) : -P.dashDir;
          P.facing = P.dashDir;
          P.dashFrom = P.x;
          P.dashTo = P.dashDir > 0 ? W - EDGE : EDGE;
          P.dashHit = new Set();
          A.play('dash');
        }
        const k = ease.outExpo(((t - 0.5) % 0.26) / 0.2);
        P.x = lerp(P.dashFrom, P.dashTo, Math.min(1, k));
        P.pose = 'dash';
        dashHits(2.5 * pw, P.dashHit, true);
        break;
      }
      case 'spin': {
        P.pose = 'skill';
        if (Math.floor(t * 7) !== P.skillStep) {
          P.skillStep = Math.floor(t * 7);
          for (const e of enemiesAlive()) {
            const d = Math.hypot(e.x - P.x, e.y - (P.y - HC * 0.45));
            if (d < 230 && e.type !== 'boss') e.x += Math.sign(P.x - e.x) * Math.min(30, d * 0.2);
            if (d < 170 + e.r) damageEnemy(e, 0.8 * pw, Math.sign(e.x - P.x) || 1, false, 'spin');
          }
          ring(P.x, P.y - HC * 0.45, 30, 160, 0.3, c.color, 6, 0.7);
        }
        for (let i = 0; i < 3; i++) ember(P.x, P.y - HC * 0.45, c.color);
        if (t > 1.7) endSkill();
        break;
      }
      case 'heal':
        P.pose = 'skill';
        if (P.skillStep === 0) {
          P.skillStep = 1;
          G.hp = Math.min(G.maxHp, G.hp + 2);
          for (let i = 0; i < 14; i++) heart(P.x, P.y - HC * 0.6);
          updateHud(true);
        }
        if (P.skillStep < 12 && t > 0.55 + P.skillStep * 0.06) {
          P.skillStep++;
          const x = 20 + Math.random() * (W - 40);
          fx.parts.push({ kind: 'star', x, y: -20, vx: (Math.random() - 0.5) * 40, vy: 760, life: 0.8, max: 0.8, size: 16, color: '#fff2a8', rot: 0, vr: 8, g: 0 });
        }
        if (P.skillStep === 12) {
          P.skillStep = 13;
          for (const e of enemiesAlive()) damageEnemy(e, 3 * pw, 1, false, 'star');
          shake(0.4);
          A.play('boom');
        }
        if (t > 1.3) endSkill();
        break;
      case 'claw':
        P.pose = 'skill';
        if (P.skillStep === 0) {
          P.skillStep = 1;
          P.clawTargets = enemiesAlive().sort((a, b) => Math.abs(a.x - P.x) - Math.abs(b.x - P.x)).slice(0, 3);
        }
        if (P.skillStep <= 3 && t > 0.5 + P.skillStep * 0.16) {
          const e = P.clawTargets[P.skillStep - 1];
          P.skillStep++;
          if (e && !e.dead) {
            fx.bursts.push({ kind: 'claw', x: e.x, y: e.y, t: 0, dur: 0.45, color: c.color, r: Math.max(60, e.r * 1.6) });
            damageEnemy(e, 6 * pw, e.x < P.x ? -1 : 1, true, 'claw');
          }
        }
        if (t > 1.2) endSkill();
        break;
      case 'storm':
        P.pose = 'skill';
        for (let i = 0; i < 4; i++) petal(c.color);
        if (P.skillStep === 0 && t > 0.7) {
          P.skillStep = 1;
          for (const e of enemiesAlive()) damageEnemy(e, 3 * pw, e.x < P.x ? -1 : 1, false, 'petal');
          P.inv = Math.max(P.inv, 2.2);
          shake(0.4);
        }
        if (t > 1.3) endSkill();
        break;
    }
  }
  function endSkill() {
    setPlayer(P.ground ? 'idle' : 'jump', P.ground ? 'idle' : 'fall');
    fx.zoomTarget = 1;
    fx.focus = null;
  }

  // ---------- 当たり ----------
  function attackHit(step, air) {
    const c = R.CHARS[P.id];
    const crit = P.crit;
    let any = false;
    for (const e of G.enemies) {
      if (e.dead || e.spawnT < 0.15) continue;
      const reach = air ? c.reach * 0.9 : c.reach + (step === 2 ? 14 : 0);
      if (!R.inAttackRange(P.x, P.y, P.facing, reach, HC, e.x, e.y, e.r)) continue;
      const dmg = R.attackDamage(P.id, air ? 0 : step, crit);
      damageEnemy(e, dmg, P.facing, crit || step === 2, air ? 'air' : 'atk', step === 2 && !air);
      any = true;
    }
    if (any && crit) P.crit = false;
  }
  function dashHits(dmg, set, heavy) {
    for (const e of G.enemies) {
      if (e.dead || set.has(e) || e.spawnT < 0.15) continue;
      if (Math.abs(e.x - P.x) < e.r + 30 && e.y > P.y - HC * 1.1 - e.r && e.y < P.y + e.r) {
        set.add(e);
        damageEnemy(e, dmg, P.dashDir, !!heavy, 'dash');
      }
    }
  }
  function diveImpact() {
    shake(0.55);
    A.play('boom');
    ring(P.x, FLOOR - 4, 20, 150, 0.4, R.CHARS[P.id].glow, 5, 0.8);
    for (const e of G.enemies) {
      if (e.dead) continue;
      if (Math.abs(e.x - P.x) < 120 + e.r && e.y > FLOOR - 160) damageEnemy(e, 2 * R.CHARS[P.id].power, e.x < P.x ? -1 : 1, true, 'dive');
    }
  }

  function damageEnemy(e, dmg, dir, heavy, src, launch) {
    if (e.dead) return;
    e.hp -= dmg;
    e.flash = 0.12;
    if (e.type !== 'boss' && e.type !== 'big') {
      e.vx = dir * (heavy ? 340 : 160);
      if (launch && e.type !== 'dive') { e.vy = -620; e.air = true; }
      e.stun = Math.max(e.stun, heavy ? 0.5 : 0.28);
      e.st = 'stun';
    } else {
      e.stun = Math.max(e.stun, 0.08);
    }
    G.combo++;
    G.comboT = 2;
    G.maxCombo = Math.max(G.maxCombo, G.combo);
    G.score += R.hitScore(G.combo) * (P.crit || heavy ? 2 : 1);
    G.gauge = Math.min(100, G.gauge + R.gaugeGain(P.id, 'hit'));
    const hx = e.x - dir * e.r * 0.5;
    const hy = e.y;
    sparks(hx, hy, dir, heavy ? 16 : 9, heavy ? '#ffffff' : R.CHARS[P.id].glow);
    fx.bursts.push({ kind: 'impact', x: hx, y: hy, t: 0, dur: heavy ? 0.22 : 0.15, r: heavy ? 70 : 46, color: R.CHARS[P.id].color });
    text(e.x, e.y - e.r - 8, String(Math.round(dmg * 10)), heavy);
    if (src !== 'spin') fx.hitstop = Math.max(fx.hitstop, heavy ? 0.085 : 0.045);
    shake(heavy ? 0.42 : 0.24);
    if (heavy) { fx.zoom.vel += 0.9; }
    A.play(heavy ? 'crit' : 'hit');
    if (e.hp <= 0) killEnemy(e, dir);
    updateHud(false);
  }
  function killEnemy(e, dir) {
    e.dead = true;
    e.deathT = 0;
    G.score += R.ENEMY[e.type].score;
    G.gauge = Math.min(100, G.gauge + R.gaugeGain(P.id, 'kill'));
    for (let i = 0; i < (e.type === 'boss' ? 60 : e.type === 'big' ? 30 : 16); i++) shard(e.x, e.y, dir, e.r);
    ring(e.x, e.y, e.r * 0.5, e.r * 2.6, 0.45, '#c9b8ff', 3, 0.9);
    A.play('kill');
    const b = R.BATTLES[G.battle];
    const last = G.spawned >= b.list.length && enemiesAlive().length === 0;
    if (last) {
      slow(1.1, 0.18);
      fx.zoomTarget = 1.14;
      fx.focus = 'player';
      flash('#ffffff', 0.35);
    }
  }

  // 敵の攻撃が自分に届いたとき。見切りの間なら見切り、よけている間なら空振り、そうでなければ当たる
  function hitPlayer(src, dmg) {
    if (P.state === 'down' || P.state === 'win' || G.phase !== 'fight') return 'none';
    if (P.state === 'dodge') {
      const r = R.dodgeResult(P.st);
      if (r === 'perfect' && !P.perfectUsed) { P.perfectUsed = true; perfect(src); return 'perfect'; }
      return 'miss';
    }
    if (P.inv > 0) return 'miss';
    G.hp -= dmg;
    G.damaged = true;
    G.battleDamaged = true;
    G.combo = 0;
    G.gauge = Math.min(100, G.gauge + R.gaugeGain(P.id, 'hurt'));
    P.inv = 1.1;
    P.vx = (src && src.x > P.x ? -1 : 1) * 260;
    P.facing = src && src.x > P.x ? 1 : -1;
    setPlayer('hurt');
    flash('#ff3d6a', 0.35);
    shake(0.6);
    fx.hitstop = 0.06;
    A.play('hurt');
    sparks(P.x, P.y - HC * 0.5, -P.facing, 12, '#ff8aa8');
    if (G.hp <= 0) {
      G.hp = 0;
      setPlayer('down');
      G.phase = 'dead';
      G.phaseT = 0;
      slow(1.4, 0.2);
      fx.zoomTarget = 1.12;
      fx.focus = 'player';
      A.music(false);
      A.play('lose');
    }
    updateHud(true);
    return 'hit';
  }
  function perfect(src) {
    G.perfects++;
    P.crit = true;
    P.inv = Math.max(P.inv, 0.5);
    G.gauge = Math.min(100, G.gauge + R.gaugeGain(P.id, 'perfect'));
    G.score += 200;
    slow(0.9, 0.22);
    fx.zoomTarget = 1.1;
    fx.focus = 'player';
    flash(R.CHARS[P.id].glow, 0.3);
    ring(P.x, P.y - HC * 0.5, 30, 260, 0.6, R.CHARS[P.id].glow, 3, 0.9);
    if (src && src.stun !== undefined) { src.stun = Math.max(src.stun, 0.9); src.st = 'stun'; }
    banner('見切り', 'quick');
    A.play('perfect');
    updateHud(true);
  }

  // ---------- 敵 ----------
  function spawnEnemy(type, side) {
    const def = R.ENEMY[type];
    const e = { type, hp: def.hp, max: def.hp, r: def.r, x: side > 0 ? W + def.r + 10 : -def.r - 10, y: FLOOR - def.r, vx: 0, vy: 0, face: -side,
      st: 'move', t: 0, spawnT: 0, flash: 0, stun: 0, dead: false, deathT: 0, air: false, phase: Math.random() * 6, cool: 1 + Math.random(), aim: null, pattern: 0 };
    if (type === 'puff') e.y = FLOOR - HC * (0.5 + Math.random() * 0.35);
    if (type === 'dive') { e.y = H * 0.2 + Math.random() * 40; e.x = side > 0 ? W - 50 : 50; }
    if (type === 'boss') { e.x = W / 2; e.y = -120; e.st = 'enter'; e.cool = 2; }
    G.enemies.push(e);
  }

  function updateEnemies(dt) {
    const edt = fx.enemyFreeze > 0 ? 0 : dt;
    for (const e of G.enemies) {
      if (e.dead) { e.deathT += dt; continue; }
      e.spawnT += edt;
      e.t += edt;
      e.flash = Math.max(0, e.flash - dt);
      if (!edt) continue;
      if (e.stun > 0) {
        e.stun -= edt;
        e.x += e.vx * edt;
        e.vx *= Math.pow(0.004, edt);
        if (e.air) {
          e.vy += GRAV * 0.8 * edt;
          e.y += e.vy * edt;
          const ground = e.type === 'puff' ? FLOOR - HC * 0.55 : FLOOR - e.r;
          if (e.y >= ground && e.vy > 0) { e.y = ground; e.air = false; e.vy = 0; }
        }
        if (e.stun <= 0) { e.st = 'move'; e.t = 0; }
        e.x = clamp(e.x, -e.r, W + e.r);
        continue;
      }
      const dx = P.x - e.x;
      const dir = Math.sign(dx) || 1;
      const near = Math.abs(dx);
      const touch = Math.hypot(dx, (P.y - HC * 0.5) - e.y) < e.r + HC * 0.22;
      switch (e.type) {
        case 'puff': {
          const hy = FLOOR - HC * (0.55 + 0.25 * Math.sin(e.phase + e.spawnT * 1.3));
          if (e.st === 'move') {
            e.face = dir;
            e.x += dir * 60 * edt;
            e.y = lerp(e.y, hy, 1 - Math.pow(0.05, edt));
            e.cool -= edt;
            if (near < 120 && e.cool <= 0) { e.st = 'tell'; e.t = 0; }
          } else if (e.st === 'tell') {
            if (e.t > 0.45) { e.st = 'go'; e.t = 0; e.vx = e.face * 300; e.vy = ((P.y - HC * 0.55) - e.y) * 2; }
          } else if (e.st === 'go') {
            e.x += e.vx * edt;
            e.y += e.vy * edt;
            if (touch) { const r = hitPlayer(e, 1); if (r !== 'none') { e.st = 'back'; e.t = 0; } }
            if (e.t > 0.4) { e.st = 'back'; e.t = 0; }
          } else if (e.st === 'back') {
            e.x -= e.face * 80 * edt;
            if (e.t > 0.5) { e.st = 'move'; e.cool = 1.2 + Math.random(); }
          }
          break;
        }
        case 'hop': {
          if (e.st === 'move') {
            e.face = dir;
            e.x += dir * 95 * edt;
            e.y = FLOOR - e.r - Math.abs(Math.sin(e.t * 7)) * 16;
            e.cool -= edt;
            if (near < 150 && e.cool <= 0) { e.st = 'tell'; e.t = 0; e.y = FLOOR - e.r; A.play('warn'); }
          } else if (e.st === 'tell') {
            if (e.t > 0.5) { e.st = 'go'; e.t = 0; e.vx = e.face * 470; e.vy = -420; }
          } else if (e.st === 'go') {
            e.x += e.vx * edt;
            e.vy += GRAV * 0.7 * edt;
            e.y = Math.min(FLOOR - e.r, e.y + e.vy * edt);
            if (touch) { const r = hitPlayer(e, 1); if (r !== 'none') { e.st = 'back'; e.t = 0; } }
            if (e.t > 0.45) { e.st = 'back'; e.t = 0; }
          } else if (e.st === 'back') {
            e.y = FLOOR - e.r;
            if (e.t > 0.6) { e.st = 'move'; e.cool = 0.8 + Math.random() * 0.8; }
          }
          break;
        }
        case 'dive': {
          if (e.st === 'move') {
            e.x = lerp(e.x, clamp(P.x + (e.phase > 3 ? 70 : -70), 30, W - 30), 1 - Math.pow(0.2, edt));
            e.y = lerp(e.y, H * 0.22 + Math.sin(e.t * 3) * 12, 1 - Math.pow(0.1, edt));
            if (e.t > 1.1) { e.st = 'tell'; e.t = 0; e.aim = { x: P.x, y: P.y - HC * 0.45 }; A.play('warn'); }
          } else if (e.st === 'tell') {
            if (e.t > 0.6) {
              e.st = 'go';
              e.t = 0;
              const ax = e.aim.x - e.x;
              const ay = e.aim.y - e.y;
              const l = Math.hypot(ax, ay) || 1;
              e.vx = (ax / l) * 700;
              e.vy = (ay / l) * 700;
            }
          } else if (e.st === 'go') {
            e.x += e.vx * edt;
            e.y += e.vy * edt;
            if (touch) { const r = hitPlayer(e, 1); if (r === 'hit' || r === 'perfect') { e.st = 'move'; e.t = 0; e.y -= 40; } }
            if (e.y >= FLOOR - e.r) {
              e.y = FLOOR - e.r;
              e.st = 'stuck';
              e.t = 0;
              for (let i = 0; i < 8; i++) dust(e.x, FLOOR, i % 2 ? 1 : -1);
            }
          } else if (e.st === 'stuck') {
            if (e.t > 1.2) { e.st = 'move'; e.t = 0; }
          }
          break;
        }
        case 'big': {
          if (e.st === 'move') {
            e.face = dir;
            if (near > 110) e.x += dir * 42 * edt;
            e.y = FLOOR - e.r;
            e.cool -= edt;
            if (touch) hitPlayer(e, 1);
            if (e.cool <= 0 && e.spawnT > 1.5) { e.st = 'tell'; e.t = 0; A.play('warn'); }
          } else if (e.st === 'tell') {
            if (e.t > 0.7) {
              e.st = 'back';
              e.t = 0;
              shake(0.5);
              A.play('boom');
              for (const d of [-1, 1]) G.shots.push({ kind: 'wave', x: e.x + d * e.r, y: FLOOR, vx: d * 300, r: 22, life: 2.4, src: e });
            }
          } else if (e.st === 'back') {
            if (e.t > 0.8) { e.st = 'move'; e.cool = 2.6 + Math.random(); }
          }
          break;
        }
        case 'boss':
          updateBoss(e, edt);
          break;
      }
      if (e.type !== 'dive' && e.type !== 'boss' && e.spawnT > 1) e.x = clamp(e.x, e.r * 0.6, W - e.r * 0.6);
    }
    // 消え終わった敵を除く
    for (let i = G.enemies.length - 1; i >= 0; i--) if (G.enemies[i].dead && G.enemies[i].deathT > 1) G.enemies.splice(i, 1);
  }

  // ざわめきの主: 光の玉を扇に撃つ → 床の衝撃波 → 真上から落ちてくる（見切りの好機）→ ふわ影を呼ぶ、をくり返す
  function updateBoss(e, edt) {
    const homeY = FLOOR - HC * 0.95;
    if (e.st === 'enter') {
      e.y = lerp(e.y, homeY, 1 - Math.pow(0.08, edt));
      if (e.t > 1.4) { e.st = 'move'; e.t = 0; }
      return;
    }
    // 体に触れただけでは当たらない（宙に浮く大きな体なので、触れて当たると近づけない）。当たるのは玉・衝撃波・落下
    if (e.st === 'move') {
      // 自分の左右どちらかに、少し離れて浮く
      const side = Math.sin(e.t * 0.7) >= 0 ? 1 : -1;
      e.x = lerp(e.x, clamp(P.x + side * 150, 70, W - 70), 1 - Math.pow(0.35, edt));
      e.y = lerp(e.y, homeY + Math.sin(e.t * 2) * 14, 1 - Math.pow(0.1, edt));
      e.cool -= edt;
      if (e.cool <= 0) { e.st = 'tell'; e.t = 0; e.pattern = (e.pattern + 1) % 4; A.play('warn'); }
      return;
    }
    if (e.st === 'tell') {
      if (e.pattern === 2) {
        e.x = lerp(e.x, P.x, 1 - Math.pow(0.02, edt));
        e.y = lerp(e.y, FLOOR - HC * 1.9, 1 - Math.pow(0.05, edt));
      }
      if (e.t > 0.75) {
        e.st = 'act';
        e.t = 0;
        if (e.pattern === 0) {
          for (let i = -2; i <= 2; i++) {
            const a = Math.atan2(P.y - HC * 0.5 - e.y, P.x - e.x) + i * 0.22;
            G.shots.push({ kind: 'orb', x: e.x, y: e.y, vx: Math.cos(a) * 230, vy: Math.sin(a) * 230, r: 12, life: 3, src: e });
          }
          A.play('swing');
        } else if (e.pattern === 1) {
          shake(0.5);
          A.play('boom');
          for (const d of [-1, 1]) G.shots.push({ kind: 'wave', x: e.x, y: FLOOR, vx: d * 330, r: 24, life: 2.4, src: e });
        } else if (e.pattern === 2) {
          e.vy = 1600;
        } else {
          if (enemiesAlive().length < 4) { spawnEnemy('puff', 1); spawnEnemy('puff', -1); }
        }
      }
      return;
    }
    if (e.st === 'act') {
      if (e.pattern === 2) {
        if (e.y < FLOOR - e.r * 0.8) {
          e.y += e.vy * edt;
        } else {
          if (e.t < 0.5) { e.t = 0.5; shake(0.7); A.play('boom'); ring(e.x, FLOOR, 30, 220, 0.5, '#c9b8ff', 5, 0.9); }
          if (Math.abs(P.x - e.x) < e.r + 30 && P.y > FLOOR - 60 && e.t < 0.62) hitPlayer(e, 2);
        }
        if (e.t > 1.6) { e.st = 'move'; e.t = 0; e.cool = 2.2; }
      } else if (e.t > 0.9) {
        e.st = 'move';
        e.t = 0;
        e.cool = 2 + Math.random();
      }
    }
  }

  function updateShots(dt) {
    const edt = fx.enemyFreeze > 0 ? 0 : dt;
    for (let i = G.shots.length - 1; i >= 0; i--) {
      const s = G.shots[i];
      const d = s.mine ? dt : edt;
      s.life -= d;
      s.x += s.vx * d;
      if (s.vy) s.y += s.vy * d;
      if (s.mine) {
        for (const e of G.enemies) {
          if (e.dead || s.hit.has(e)) continue;
          if (Math.abs(e.x - s.x) < e.r + s.r && e.y > FLOOR - HC * 1.4) { s.hit.add(e); damageEnemy(e, s.dmg, Math.sign(s.vx), true, 'wave'); }
        }
      } else if (s.kind === 'wave') {
        if (Math.abs(P.x - s.x) < s.r + 18 && P.y > FLOOR - 36) { const r = hitPlayer(s.src, 1); if (r === 'hit') s.life = 0; }
      } else if (s.kind === 'orb') {
        if (Math.hypot(P.x - s.x, P.y - HC * 0.5 - s.y) < s.r + HC * 0.2) { const r = hitPlayer(s.src, 1); if (r === 'hit') s.life = 0; }
        if (s.y > FLOOR) s.life = 0;
      }
      if (s.life <= 0 || s.x < -80 || s.x > W + 80) G.shots.splice(i, 1);
    }
  }

  // ---------- 戦いの進め方 ----------
  function updateBattle(dt) {
    G.phaseT += dt;
    const b = R.BATTLES[G.battle];
    if (G.phase === 'intro') {
      if (G.phaseT > 1.3) {
        G.phase = 'fight';
        G.phaseT = 0;
        showHint(b.hint);
      }
      return;
    }
    if (G.phase === 'fight') {
      G.btime += dt;
      G.total += dt;
      for (const i of R.dueSpawns(b.list, G.spawned, G.btime, enemiesAlive().length)) {
        spawnEnemy(b.list[i][1], b.list[i][2]);
        G.spawned = i + 1;
      }
      if (G.comboT > 0) { G.comboT -= dt; if (G.comboT <= 0) G.combo = 0; }
      if (G.spawned >= b.list.length && enemiesAlive().length === 0) {
        G.phase = 'clear';
        G.phaseT = 0;
        const bonus = R.clearBonus(b.par, G.btime, G.battleDamaged);
        G.score += bonus;
        // 次の戦いへ向けて、体力を 1 つ戻す（短い戦いを重ねるので、1 回の被弾を最後まで引きずらないように）
        G.hp = Math.min(G.maxHp, G.hp + 1);
        setPlayer('win');
        banner(`<small>${bonus ? '+' + bonus : ''}</small>クリア`, 'go');
        A.play('clear');
        coach('', 0);
        updateHud(true);
      }
      if (G.gauge >= 100 && !G.hintsShown.full) { G.hintsShown.full = true; coach('ゲージが満タン。長押しで技', 3); }
      return;
    }
    if (G.phase === 'clear') {
      if (G.phaseT > 2.3) {
        if (G.battle + 1 < R.BATTLES.length) startBattle(G.battle + 1);
        else finish(true);
      }
      return;
    }
    if (G.phase === 'dead' && G.phaseT > 2.4) finish(false);
  }
  const HINTS = {
    tap: 'タップで、いちばん近い敵へ攻撃',
    dash: '左右にスワイプでダッシュ。通り道の敵も打つ',
    jump: '上にスワイプでジャンプ。宙でタップすると空中攻撃',
    dodge: '光ったら下にスワイプ。ぎりぎりでよけると「見切り」',
    skill: 'ゲージが満タンなら、長押しで技',
  };
  function showHint(kind) {
    if (!kind || G.hintsShown[kind]) return;
    G.hintsShown[kind] = true;
    coach(HINTS[kind], 4);
  }

  function finish(cleared) {
    G.cleared = cleared;
    G.phase = 'done';
    mode = 'menu';
    document.body.classList.remove('playing');
    A.music(false);
    const id = G.charId;
    const prevBest = save.best[id] || 0;
    if (G.score > prevBest) save.best[id] = G.score;
    save.lastChar = id;
    writeSave();
    const face = $('resFace');
    face.dataset.char = id;
    face.style.setProperty('--x', cleared ? '0%' : '100%');
    face.setAttribute('aria-label', `${R.CHARS[id].name}の${cleared ? 'よろこぶ' : '困った'}顔`);
    $('resHead').textContent = cleared ? 'ステージクリア' : 'ここまで';
    $('resRank').textContent = R.rankOf(G.score, cleared);
    $('resScore').textContent = G.score.toLocaleString('ja-JP');
    $('resCombo').textContent = String(G.maxCombo);
    $('resPerfect').textContent = String(G.perfects);
    $('resBest').textContent = Math.max(prevBest, G.score).toLocaleString('ja-JP');
    $('resNote').textContent = G.score > prevBest && prevBest > 0 ? '自己ベストを更新しました' : cleared ? `戦い 6 回を ${G.total.toFixed(1)} 秒で終えました` : `戦い ${G.battle + 1} で力尽きました`;
    show('result');
  }

  // ---------- 見せ方 ----------
  function shake(a) { if (!reduced.matches) fx.trauma = Math.min(1, fx.trauma + a); }
  function flash(color, a) { fx.flash = Math.max(fx.flash, reduced.matches ? a * 0.3 : a); fx.flashColor = color; }
  function slow(dur, floor) { fx.slowLeft = dur; fx.slowDur = dur; fx.slowFloor = floor; }
  function ring(x, y, r0, r1, dur, color, w, a) { fx.rings.push({ x, y, r0, r1, t: 0, dur, color, w, a }); }
  function text(x, y, s, big) { fx.texts.push({ x, y, s, big, t: 0 }); }
  function smear(level) {
    const c = R.CHARS[P.id];
    fx.smears.push({ x: P.x + P.facing * HC * 0.1, y: P.y - HC * (level === 3 ? 0.42 : 0.55), facing: P.facing, level, t: 0, dur: level === 3 ? 0.3 : 0.2,
      color: c.color, glow: c.glow, r: c.reach * (level === 3 ? 1.05 : 0.9), up: level === 2 });
  }
  function sparks(x, y, dir, n, color) {
    for (let i = 0; i < n; i++) {
      const a = (Math.random() - 0.5) * 2.2 + (dir < 0 ? Math.PI : 0);
      const sp = 260 + Math.random() * 520;
      fx.parts.push({ kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.28 + Math.random() * 0.2, max: 0.48, size: 2 + Math.random() * 2, color, g: 600 });
    }
  }
  function shard(x, y, dir, r) {
    const a = Math.random() * Math.PI * 2;
    const sp = 120 + Math.random() * 380;
    fx.parts.push({ kind: 'shard', x: x + Math.cos(a) * r * 0.4, y: y + Math.sin(a) * r * 0.4, vx: Math.cos(a) * sp + dir * 120, vy: Math.sin(a) * sp - 160,
      life: 0.6 + Math.random() * 0.5, max: 1.1, size: 4 + Math.random() * 8, color: Math.random() < 0.3 ? '#9d7bff' : '#1c1838', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14, g: 900 });
  }
  function dust(x, y, dir) {
    fx.parts.push({ kind: 'dust', x: x + (Math.random() - 0.5) * 20, y: y - 2, vx: dir * (40 + Math.random() * 140), vy: -20 - Math.random() * 60,
      life: 0.4 + Math.random() * 0.3, max: 0.7, size: 6 + Math.random() * 10, color: '#d8d2ff', g: -20 });
  }
  function ember(x, y, color) {
    const a = Math.random() * Math.PI * 2;
    const r = 60 + Math.random() * 110;
    fx.parts.push({ kind: 'spark', x: x + Math.cos(a) * r, y: y + Math.sin(a) * r * 0.6, vx: -Math.sin(a) * 300, vy: Math.cos(a) * 180 - 80, life: 0.4, max: 0.4, size: 3, color, g: -200 });
  }
  function heart(x, y) {
    fx.parts.push({ kind: 'heart', x: x + (Math.random() - 0.5) * 60, y: y + (Math.random() - 0.5) * 40, vx: (Math.random() - 0.5) * 160, vy: -160 - Math.random() * 160,
      life: 1, max: 1, size: 8 + Math.random() * 6, color: '#ff8fc8', rot: 0, vr: 0, g: -40 });
  }
  function petal(color) {
    fx.parts.push({ kind: 'petal', x: Math.random() * W, y: -10, vx: 60 + Math.random() * 120, vy: 220 + Math.random() * 220,
      life: 1.4, max: 1.4, size: 5 + Math.random() * 5, color: Math.random() < 0.5 ? color : '#ffe4ee', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10, g: 0 });
  }

  function updateFx(dt, rdt) {
    for (let i = fx.parts.length - 1; i >= 0; i--) {
      const p = fx.parts[i];
      p.life -= dt;
      p.vy += (p.g || 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.vr) p.rot += p.vr * dt;
      if (p.kind === 'spark') { p.vx *= Math.pow(0.02, dt); p.vy *= Math.pow(0.02, dt); }
      if (p.kind === 'shard' && p.y > FLOOR) { p.y = FLOOR; p.vy *= -0.3; p.vx *= 0.6; }
      if (p.life <= 0) fx.parts.splice(i, 1);
    }
    if (fx.parts.length > 400) fx.parts.splice(0, fx.parts.length - 400);
    for (const list of [fx.smears, fx.rings, fx.bursts]) {
      for (let i = list.length - 1; i >= 0; i--) { list[i].t += dt; if (list[i].t >= list[i].dur) list.splice(i, 1); }
    }
    for (let i = fx.texts.length - 1; i >= 0; i--) { fx.texts[i].t += dt; if (fx.texts[i].t > 0.7) fx.texts.splice(i, 1); }
    while (fx.trail.length && realNow - fx.trail[fx.trail.length - 1].t > 0.25) fx.trail.pop();
    fx.trauma = FX.decayTrauma(fx.trauma, rdt);
    fx.flash = Math.max(0, fx.flash - rdt * 2.2);
    fx.enemyFreeze = Math.max(0, fx.enemyFreeze - rdt);
    if (fx.slowLeft > 0) {
      fx.slowLeft -= rdt;
      if (fx.slowLeft <= 0 && G && G.phase === 'fight' && P.state !== 'skill') { fx.zoomTarget = 1; fx.focus = null; }
    }
    FX.spring(fx.zoom, fx.zoomTarget, rdt, 90, 13);
  }

  // ---------- 描画 ----------
  const bgDots = [];
  for (let i = 0; i < 40; i++) bgDots.push({ x: Math.random(), y: Math.random(), s: 0.5 + Math.random() * 1.5, v: 4 + Math.random() * 10 });
  function drawBackground(g, t, camX) {
    const sky = g.createLinearGradient(0, 0, 0, FLOOR);
    sky.addColorStop(0, '#07061a');
    sky.addColorStop(0.55, '#171040');
    sky.addColorStop(1, '#2b1650');
    g.fillStyle = sky;
    g.fillRect(-40, -40, W + 80, FLOOR + 40);
    // 奥の LED の壁: 点の明るさの波がゆっくり流れる
    const cols = Math.ceil(W / 22) + 2;
    const off = (camX * 0.3) % 22;
    for (let j = 0; j < 13; j++) {
      for (let i = 0; i < cols; i++) {
        const x = i * 22 - off;
        const y = 70 + j * 22;
        const w = Math.sin(i * 0.45 + t * 1.6 - j * 0.3) * 0.5 + Math.sin(j * 0.7 - t * 0.9 + i * 0.2) * 0.5;
        const a = 0.05 + Math.max(0, w) * 0.22;
        g.fillStyle = j % 3 === 0 ? `rgba(124,243,255,${a})` : `rgba(255,61,139,${a})`;
        g.fillRect(x, y, 3, 3);
      }
    }
    // 照明の帯（上から差しこんで、左右にゆっくり振れる）
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 4; k++) {
      const ox = W * (0.12 + k * 0.25);
      const ang = Math.sin(t * 0.5 + k * 1.7) * 0.35;
      const len = FLOOR + 40;
      const gr = g.createLinearGradient(ox, -20, ox, len);
      gr.addColorStop(0, k % 2 ? 'rgba(124,243,255,0.22)' : 'rgba(255,61,139,0.2)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(ox - 6, -20);
      g.lineTo(ox + 6, -20);
      g.lineTo(ox + Math.sin(ang) * len + 60, len);
      g.lineTo(ox + Math.sin(ang) * len - 60, len);
      g.closePath();
      g.fill();
    }
    g.restore();
    // ただよう光の粒
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (const d of bgDots) {
      const y = ((d.y * FLOOR - t * d.v) % FLOOR + FLOOR) % FLOOR;
      g.fillRect(d.x * W, y, d.s, d.s);
    }
  }
  function drawFloor(g, t) {
    const fl = g.createLinearGradient(0, FLOOR, 0, H);
    fl.addColorStop(0, '#2a1c55');
    fl.addColorStop(1, '#0a0818');
    g.fillStyle = fl;
    g.fillRect(-40, FLOOR, W + 80, H - FLOOR + 40);
    // 床の線（遠近）
    g.strokeStyle = 'rgba(160,140,255,0.18)';
    g.lineWidth = 1;
    const vx = W / 2;
    const vy = FLOOR - 220;
    g.beginPath();
    for (let i = -8; i <= 8; i++) {
      const x = W / 2 + i * 70;
      const k = (FLOOR - vy) / (H - vy);
      g.moveTo(vx + (x - vx) * k, FLOOR);
      g.lineTo(x, H);
    }
    for (let j = 0; j < 6; j++) {
      const y = FLOOR + Math.pow(j / 6 + ((t * 0.15) % (1 / 6)), 2) * (H - FLOOR);
      g.moveTo(-40, y);
      g.lineTo(W + 40, y);
    }
    g.stroke();
    // 舞台の縁の光
    const edge = g.createLinearGradient(0, FLOOR - 3, 0, FLOOR + 5);
    edge.addColorStop(0, 'rgba(255,61,139,0)');
    edge.addColorStop(0.5, 'rgba(255,120,190,0.9)');
    edge.addColorStop(1, 'rgba(255,61,139,0)');
    g.fillStyle = edge;
    g.fillRect(-40, FLOOR - 3, W + 80, 8);
  }

  function drawEnemy(g, e, t) {
    const a = e.dead ? Math.max(0, 1 - e.deathT * 3) : Math.min(1, e.spawnT * 4);
    if (a <= 0) return;
    g.save();
    g.globalAlpha = a;
    g.translate(e.x, e.y);
    const tell = e.st === 'tell';
    // 光のにじみ
    const glowR = e.r * (tell ? 2.4 + Math.sin(t * 30) * 0.2 : 1.9);
    const gl = g.createRadialGradient(0, 0, e.r * 0.3, 0, 0, glowR);
    gl.addColorStop(0, tell ? 'rgba(255,70,120,0.55)' : 'rgba(150,110,255,0.4)');
    gl.addColorStop(1, 'rgba(150,110,255,0)');
    g.fillStyle = gl;
    g.beginPath();
    g.arc(0, 0, glowR, 0, Math.PI * 2);
    g.fill();
    const body = g.createRadialGradient(-e.r * 0.3, -e.r * 0.4, e.r * 0.1, 0, 0, e.r);
    body.addColorStop(0, '#3a2e6e');
    body.addColorStop(1, '#0c0a1c');
    g.fillStyle = body;
    g.strokeStyle = tell ? '#ff5d8f' : '#9d7bff';
    g.lineWidth = 2.5;
    if (e.type === 'puff') {
      const wob = Math.sin(t * 6 + e.phase) * 0.08;
      g.scale(1 + wob, 1 - wob);
      g.beginPath();
      for (let i = 0; i <= 16; i++) {
        const an = (i / 16) * Math.PI * 2;
        const rr = e.r * (1 + Math.sin(an * 5 + t * 4 + e.phase) * 0.1);
        if (i === 0) g.moveTo(Math.cos(an) * rr, Math.sin(an) * rr);
        else g.lineTo(Math.cos(an) * rr, Math.sin(an) * rr);
      }
      g.closePath();
      g.fill();
      g.stroke();
    } else if (e.type === 'hop') {
      const sq = e.st === 'tell' ? 0.75 : e.st === 'go' ? 1.2 : 1 + Math.sin(e.t * 14) * 0.06;
      g.scale(1 / Math.sqrt(sq), sq);
      g.beginPath();
      g.ellipse(0, 0, e.r, e.r, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.fillStyle = '#9d7bff';
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * e.r * 0.5, -e.r * 0.8); g.lineTo(s * e.r * 0.85, -e.r * 1.35); g.lineTo(s * e.r * 0.15, -e.r * 0.95); g.fill(); }
    } else if (e.type === 'dive') {
      g.rotate(e.st === 'go' ? Math.atan2(e.vy, e.vx) + Math.PI / 4 : t * 3);
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const an = (i / 8) * Math.PI * 2;
        const rr = i % 2 ? e.r * 0.45 : e.r * 1.2;
        if (i === 0) g.moveTo(Math.cos(an) * rr, Math.sin(an) * rr);
        else g.lineTo(Math.cos(an) * rr, Math.sin(an) * rr);
      }
      g.closePath();
      g.fill();
      g.strokeStyle = tell ? '#ff5d8f' : '#7cf3ff';
      g.stroke();
    } else if (e.type === 'big' || e.type === 'boss') {
      const breathe = 1 + Math.sin(t * 2.4 + e.phase) * 0.03 + (tell ? 0.06 : 0);
      g.scale(breathe, 1 / breathe);
      g.beginPath();
      for (let i = 0; i <= 24; i++) {
        const an = (i / 24) * Math.PI * 2;
        const rr = e.r * (1 + Math.sin(an * 7 + t * 2) * 0.06 + (i % 2 ? 0.04 : 0));
        if (i === 0) g.moveTo(Math.cos(an) * rr, Math.sin(an) * rr);
        else g.lineTo(Math.cos(an) * rr, Math.sin(an) * rr);
      }
      g.closePath();
      g.fill();
      g.stroke();
      // ひびのような光の筋
      g.strokeStyle = tell ? 'rgba(255,93,143,0.9)' : 'rgba(157,123,255,0.7)';
      g.lineWidth = 2;
      g.beginPath();
      for (let i = 0; i < 5; i++) {
        const an = i * 1.3 + e.phase;
        g.moveTo(Math.cos(an) * e.r * 0.2, Math.sin(an) * e.r * 0.2);
        g.lineTo(Math.cos(an + 0.3) * e.r * 0.85, Math.sin(an + 0.3) * e.r * 0.85);
      }
      g.stroke();
      if (e.type === 'boss') {
        for (let i = 0; i < 8; i++) {
          const an = (i / 8) * Math.PI * 2 + t * 0.8;
          g.save();
          g.rotate(an);
          g.translate(e.r * 1.35, 0);
          g.fillStyle = i % 2 ? '#7cf3ff' : '#ff3d8b';
          g.beginPath();
          g.moveTo(10, 0);
          g.lineTo(-6, 6);
          g.lineTo(-6, -6);
          g.closePath();
          g.fill();
          g.restore();
        }
      }
    }
    // 目
    if (e.type !== 'dive') {
      const lx = clamp((P.x - e.x) / 200, -1, 1) * e.r * 0.15;
      g.fillStyle = tell ? '#ff8ab0' : '#ffffff';
      const er = e.r * (e.type === 'boss' ? 0.14 : 0.18);
      for (const s of [-1, 1]) {
        g.beginPath();
        g.ellipse(lx + s * e.r * 0.32, -e.r * 0.12, er * 0.75, e.stun > 0 ? er * 0.25 : er, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    if (e.flash > 0) {
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = `rgba(255,255,255,${e.flash * 6})`;
      g.beginPath();
      g.arc(0, 0, e.r * 1.1, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    // 突っこむ先の線
    if (e.type === 'dive' && e.st === 'tell' && e.aim && !e.dead) {
      g.save();
      g.setLineDash([10, 8]);
      g.lineDashOffset = -t * 60;
      g.strokeStyle = `rgba(255,93,143,${0.4 + Math.sin(t * 25) * 0.3})`;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(e.x, e.y);
      g.lineTo(e.aim.x, e.aim.y);
      g.stroke();
      g.restore();
    }
    // 落ちてくる前の床の影
    if (e.type === 'boss' && e.st === 'tell' && e.pattern === 2) {
      g.fillStyle = `rgba(255,61,139,${0.25 + Math.sin(t * 20) * 0.1})`;
      g.beginPath();
      g.ellipse(e.x, FLOOR + 4, e.r * 1.1, 12, 0, 0, Math.PI * 2);
      g.fill();
    }
  }

  function drawShots(g, t) {
    for (const s of G.shots) {
      if (s.kind === 'wave' || s.kind === 'pwave') {
        const mine = s.kind === 'pwave';
        const h = mine ? HC * 0.9 : 46;
        const gr = g.createLinearGradient(0, FLOOR - h, 0, FLOOR);
        gr.addColorStop(0, 'rgba(255,255,255,0)');
        gr.addColorStop(1, mine ? s.color : 'rgba(255,61,139,0.95)');
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = gr;
        g.beginPath();
        const dir = Math.sign(s.vx);
        g.moveTo(s.x - dir * s.r * 2, FLOOR);
        g.quadraticCurveTo(s.x - dir * s.r * 0.2, FLOOR - h * (1 + Math.sin(t * 30) * 0.08), s.x + dir * s.r, FLOOR);
        g.closePath();
        g.fill();
        g.restore();
      } else if (s.kind === 'orb') {
        const gr = g.createRadialGradient(s.x, s.y, 2, s.x, s.y, s.r * 2.2);
        gr.addColorStop(0, '#ffffff');
        gr.addColorStop(0.4, '#ff5d8f');
        gr.addColorStop(1, 'rgba(255,61,139,0)');
        g.fillStyle = gr;
        g.beginPath();
        g.arc(s.x, s.y, s.r * 2.2, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  function drawPlayer(g, t) {
    const c = R.CHARS[P.id];
    // 床の影（高く跳ぶほど小さく薄く）
    const hgt = clamp((FLOOR - P.y) / 200, 0, 1);
    g.fillStyle = `rgba(0,0,0,${0.45 - hgt * 0.25})`;
    g.beginPath();
    g.ellipse(P.x, FLOOR + 2, HC * 0.2 * (1 - hgt * 0.4), 8 * (1 - hgt * 0.4), 0, 0, Math.PI * 2);
    g.fill();
    // 残像（キャラの色。新しいほど濃い）
    g.save();
    g.globalCompositeOperation = 'lighter';
    fx.trail.forEach((tr, i) => {
      drawFrame(g, P.id, tr.frame, tr.x, tr.y, tr.facing, { src: 'tint', alpha: FX.trailAlpha(i, fx.trail.length, 0.55), rot: tr.rot });
    });
    g.restore();
    // 本体: つぶれと伸び、傾き、前のこまの重ね
    const sqa = clamp(P.sq.v * 0.018, -0.16, 0.16);
    const [sx, sy] = FX.squash(sqa);
    let breathe = 1;
    if (P.state === 'idle') breathe = 1 + Math.sin(t * 2.2) * 0.008;
    const blink = P.inv > 0 && P.state !== 'dash' && P.state !== 'skill' && P.state !== 'dodge' && Math.floor(t * 20) % 2 === 0;
    const alpha = blink ? 0.45 : 1;
    const o = { sx, sy: sy * breathe, rot: P.lean, alpha };
    drawFrame(g, P.id, P.frame, P.x, P.y, P.facing, o);
    const fade = FX.crossfade(realNow - P.changedAt);
    if (fade > 0 && P.prev >= 0) drawFrame(g, P.id, P.prev, P.x, P.y, P.facing, { sx, sy, rot: P.lean, alpha: fade * 0.6 * alpha });
    // 当たった瞬間の赤、技と見切りの白い縁取り
    if (P.state === 'hurt' && P.st < 0.12) drawFrame(g, P.id, P.frame, P.x, P.y, P.facing, { src: 'white', sx, sy, rot: P.lean, alpha: 0.7 });
    if (P.crit) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      drawFrame(g, P.id, P.frame, P.x, P.y, P.facing, { src: 'tint', sx: sx * 1.02, sy: sy * 1.02, rot: P.lean, alpha: 0.25 + Math.sin(t * 12) * 0.1 });
      g.restore();
    }
    if (P.state === 'skill' && P.skillT < 0.5) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      const gr = g.createRadialGradient(P.x, P.y - HC * 0.5, 10, P.x, P.y - HC * 0.5, HC * 0.9);
      gr.addColorStop(0, c.glow);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.5 * (1 - P.skillT / 0.5);
      g.fillStyle = gr;
      g.fillRect(P.x - HC, P.y - HC * 1.4, HC * 2, HC * 1.6);
      g.restore();
    }
  }

  function drawReflection(g) {
    // 床に映るキャラ（上下を反転して薄く）
    g.save();
    g.beginPath();
    g.rect(-40, FLOOR, W + 80, H - FLOOR + 40);
    g.clip();
    g.translate(0, FLOOR * 2);
    g.scale(1, -1);
    g.globalAlpha = 0.16;
    drawFrame(g, P.id, P.frame, P.x, P.y, P.facing, { rot: P.lean });
    g.restore();
    const fade = g.createLinearGradient(0, FLOOR, 0, FLOOR + HC * 0.6);
    fade.addColorStop(0, 'rgba(10,8,24,0)');
    fade.addColorStop(1, 'rgba(10,8,24,0.9)');
    g.fillStyle = fade;
    g.fillRect(-40, FLOOR, W + 80, HC * 0.6);
  }

  function drawSmear(g, s) {
    const p = s.t / s.dur;
    const sweep = ease.outCubic(Math.min(1, p * 1.6));
    const fadeOut = 1 - ease.inCubic(p);
    const a0 = s.up ? 1.2 : -1.25;
    const a1 = s.up ? -1.1 : 1.0;
    const end = lerp(a0, a1, sweep);
    const tail = lerp(a0, end, clamp((p - 0.15) * 1.8, 0, 1));
    g.save();
    g.translate(s.x, s.y);
    g.scale(s.facing, 1);
    g.globalCompositeOperation = 'lighter';
    const R1 = s.r;
    const R0 = s.r * (s.level === 3 ? 0.55 : 0.7);
    g.globalAlpha = fadeOut;
    const grd = g.createRadialGradient(0, 0, R0, 0, 0, R1);
    grd.addColorStop(0, 'rgba(255,255,255,0)');
    grd.addColorStop(0.7, s.color);
    grd.addColorStop(1, '#ffffff');
    g.fillStyle = grd;
    g.beginPath();
    const dir = end < a0 ? -1 : 1;
    g.arc(0, 0, R1, tail, end, dir < 0);
    g.arc(0, 0, R0 + (R1 - R0) * 0.6, end, tail, dir > 0);
    g.closePath();
    g.fill();
    g.restore();
  }

  function drawParticle(g, p) {
    const k = clamp(p.life / p.max, 0, 1);
    g.globalAlpha = k;
    if (p.kind === 'spark') {
      g.strokeStyle = p.color;
      g.lineWidth = p.size;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      g.stroke();
    } else if (p.kind === 'shard') {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.color;
      g.beginPath();
      g.moveTo(0, -p.size);
      g.lineTo(p.size * 0.6, p.size * 0.6);
      g.lineTo(-p.size * 0.6, p.size * 0.4);
      g.closePath();
      g.fill();
      g.restore();
    } else if (p.kind === 'dust') {
      g.globalAlpha = k * 0.35;
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, p.size * (1.6 - k * 0.6), 0, Math.PI * 2);
      g.fill();
    } else if (p.kind === 'star' || p.kind === 'heart' || p.kind === 'petal') {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot || 0);
      g.fillStyle = p.color;
      g.beginPath();
      if (p.kind === 'star') {
        for (let i = 0; i < 8; i++) {
          const r = i % 2 ? p.size * 0.35 : p.size;
          const an = (i / 8) * Math.PI * 2;
          if (i === 0) g.moveTo(Math.cos(an) * r, Math.sin(an) * r);
          else g.lineTo(Math.cos(an) * r, Math.sin(an) * r);
        }
      } else if (p.kind === 'heart') {
        const s = p.size;
        g.moveTo(0, s * 0.35);
        g.bezierCurveTo(-s, -s * 0.3, -s * 0.4, -s, 0, -s * 0.4);
        g.bezierCurveTo(s * 0.4, -s, s, -s * 0.3, 0, s * 0.35);
      } else {
        g.ellipse(0, 0, p.size, p.size * 0.5, 0, 0, Math.PI * 2);
      }
      g.closePath();
      g.fill();
      g.restore();
    }
    g.globalAlpha = 1;
  }

  function drawBursts(g) {
    for (const b of fx.bursts) {
      const p = b.t / b.dur;
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.translate(b.x, b.y);
      if (b.kind === 'impact') {
        // 当たった所から放射状に伸びる光の線
        g.strokeStyle = '#ffffff';
        g.globalAlpha = 1 - p;
        g.lineWidth = 3 * (1 - p) + 1;
        g.beginPath();
        for (let i = 0; i < 10; i++) {
          const an = (i / 10) * Math.PI * 2 + b.x;
          const r0 = b.r * (0.2 + p * 0.6);
          const r1 = b.r * (0.5 + ease.outCubic(p) * 0.7);
          g.moveTo(Math.cos(an) * r0, Math.sin(an) * r0);
          g.lineTo(Math.cos(an) * r1, Math.sin(an) * r1);
        }
        g.stroke();
        g.fillStyle = b.color;
        g.globalAlpha = (1 - p) * 0.8;
        g.beginPath();
        g.arc(0, 0, b.r * 0.35 * (1 - p * 0.5), 0, Math.PI * 2);
        g.fill();
      } else if (b.kind === 'claw') {
        // かぎ爪の跡: 3 本の斜めの線が順に走る
        g.rotate(-0.7);
        for (let i = 0; i < 3; i++) {
          const q = clamp(p * 2.2 - i * 0.18, 0, 1);
          if (q <= 0) continue;
          g.globalAlpha = 1 - clamp((p - 0.5) * 2, 0, 1);
          g.strokeStyle = i === 1 ? '#ffffff' : b.color;
          g.lineWidth = 9 * (1 - p) + 2;
          g.lineCap = 'round';
          g.beginPath();
          const y = (i - 1) * b.r * 0.3;
          g.moveTo(-b.r, y);
          g.lineTo(-b.r + b.r * 2 * ease.outExpo(q), y + Math.sin(q * 3) * 6);
          g.stroke();
        }
      }
      g.restore();
    }
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#05040c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!G) return;
    const [shx, shy] = FX.shakeOffset(fx.trauma, realNow, 16);
    const z = fx.zoom.v;
    let fxp = W / 2;
    let fyp = H / 2;
    if (fx.focus === 'player') { fxp = lerp(W / 2, P.x, 0.6); fyp = lerp(H / 2, P.y - HC * 0.5, 0.5); }
    ctx.setTransform(viewScale, 0, 0, viewScale, viewX, viewY);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    // 背景はカメラの寄りを半分だけ受ける（奥行き）
    ctx.save();
    ctx.translate(W / 2 + shx * 0.4, H / 2 + shy * 0.4);
    ctx.scale(1 + (z - 1) * 0.4, 1 + (z - 1) * 0.4);
    ctx.translate(-W / 2, -H / 2);
    drawBackground(ctx, realNow, 0);
    ctx.restore();
    ctx.save();
    ctx.translate(W / 2 + shx, H / 2 + shy);
    ctx.scale(z, z);
    ctx.translate(-fxp, -fyp);
    drawFloor(ctx, realNow);
    drawReflection(ctx);
    drawShots(ctx, realNow);
    for (const e of G.enemies) if (e.type === 'boss' || e.type === 'big') drawEnemy(ctx, e, realNow);
    for (const e of G.enemies) if (e.type !== 'boss' && e.type !== 'big') drawEnemy(ctx, e, realNow);
    drawPlayer(ctx, realNow);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of fx.smears) drawSmear(ctx, s);
    ctx.restore();
    drawBursts(ctx);
    ctx.save();
    for (const p of fx.parts) {
      ctx.globalCompositeOperation = p.kind === 'spark' || p.kind === 'star' ? 'lighter' : 'source-over';
      drawParticle(ctx, p);
    }
    ctx.restore();
    for (const r of fx.rings) {
      const p = r.t / r.dur;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = (1 - p) * r.a;
      ctx.lineWidth = r.w * (1 - p) + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, lerp(r.r0, r.r1, ease.outCubic(p)), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // 数字
    ctx.textAlign = 'center';
    for (const tx of fx.texts) {
      const p = tx.t / 0.7;
      const s = tx.big ? 26 : 18;
      ctx.font = `700 ${Math.round(s * (p < 0.15 ? 1.4 - p * 2.6 : 1))}px "Space Grotesk", sans-serif`;
      ctx.globalAlpha = 1 - ease.inCubic(p);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#07060f';
      ctx.fillStyle = tx.big ? '#ffd66b' : '#ffffff';
      const y = tx.y - ease.outCubic(p) * 30;
      ctx.strokeText(tx.s, tx.x, y);
      ctx.fillText(tx.s, tx.x, y);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // ボスの体力
    const boss = G.enemies.find((e) => e.type === 'boss' && !e.dead);
    if (boss) {
      const bw = W * 0.7;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect((W - bw) / 2, H - 44, bw, 10);
      ctx.fillStyle = '#ff3d8b';
      ctx.fillRect((W - bw) / 2, H - 44, bw * clamp(boss.hp / boss.max, 0, 1), 10);
      ctx.fillStyle = '#f6f3ff';
      ctx.font = '700 12px "Hiragino Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ざわめきの主', W / 2, H - 50);
    }
    // 連続攻撃の数
    if (G.combo >= 2) {
      const k = clamp(G.comboT / 2, 0, 1);
      ctx.save();
      ctx.globalAlpha = Math.min(1, k * 2);
      ctx.textAlign = 'right';
      ctx.font = '700 40px "Space Grotesk", sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#07060f';
      ctx.fillStyle = '#ffffff';
      ctx.strokeText(String(G.combo), W - 14, H * 0.3);
      ctx.fillText(String(G.combo), W - 14, H * 0.3);
      ctx.font = '700 13px "Hiragino Sans", sans-serif';
      ctx.fillStyle = '#7cf3ff';
      ctx.fillText('連続', W - 14, H * 0.3 + 20);
      ctx.restore();
    }
    // スローの間は四隅を暗く、色を少し冷たく
    const sl = fx.slowLeft > 0 ? clamp(fx.slowLeft / fx.slowDur, 0, 1) : 0;
    if (sl > 0) {
      const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.75);
      vg.addColorStop(0, 'rgba(10,8,30,0)');
      vg.addColorStop(1, `rgba(10,8,30,${0.7 * sl})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }
    if (fx.flash > 0) {
      ctx.globalAlpha = clamp(fx.flash, 0, 0.8);
      ctx.fillStyle = fx.flashColor;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  // ---------- 状態表示 ----------
  let hudCache = '';
  function updateHud(force) {
    if (!G) return;
    const key = [G.hp, G.maxHp, Math.floor(G.gauge), G.score, G.battle].join(',');
    if (!force && key === hudCache) return;
    hudCache = key;
    const c = R.CHARS[G.charId];
    $('hudName').textContent = c.name;
    $('hudRound').textContent = `戦い ${G.battle + 1} / ${R.BATTLES.length}`;
    const hp = $('hudHp');
    if (hp.childElementCount !== G.maxHp) { hp.textContent = ''; for (let i = 0; i < G.maxHp; i++) hp.appendChild(document.createElement('i')); }
    [...hp.children].forEach((el, i) => el.classList.toggle('on', i < G.hp));
    hp.setAttribute('aria-label', `体力 ${G.hp} / ${G.maxHp}`);
    $('hudGaugeFill').style.transform = `scaleX(${G.gauge / 100})`;
    $('hudGauge').classList.toggle('full', G.gauge >= 100);
    $('hudGauge').setAttribute('aria-label', `技のゲージ ${Math.floor(G.gauge)}%`);
    $('hudScore').textContent = G.score.toLocaleString('ja-JP');
  }
  let lastTimeText = '';
  function updateTime() {
    const s = G ? G.total.toFixed(1) : '0.0';
    if (s !== lastTimeText) { $('hudTime').textContent = `${s} 秒`; lastTimeText = s; }
  }

  let bannerTimer = 0;
  function banner(html, kind) {
    const el = $('banner');
    el.classList.remove('go', 'quick');
    // 中身はこのファイルに書いた決まった文字と数だけで、利用者の入力は入れない
    el.innerHTML = html;
    void el.offsetWidth;
    el.classList.add(kind);
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => el.classList.remove('go', 'quick'), kind === 'go' ? 1300 : 800);
  }
  let coachTimer = 0;
  function coach(msg, sec) {
    const el = $('coach');
    el.textContent = msg;
    clearTimeout(coachTimer);
    if (msg && sec) coachTimer = setTimeout(() => { el.textContent = ''; }, sec * 1000);
  }
  function cutin(id) {
    const el = $('cutin');
    const c = R.CHARS[id];
    $('cutinImg').src = `assets/chars/${id}-bust.jpg`;
    $('cutinImg').width = S[id].bust[0];
    $('cutinImg').height = S[id].bust[1];
    $('cutinWho').textContent = c.name;
    $('cutinName').textContent = c.skill.name;
    el.style.setProperty('--cut', c.color);
    el.hidden = false;
    el.classList.remove('go');
    void el.offsetWidth;
    el.classList.add('go');
    setTimeout(() => { el.hidden = true; el.classList.remove('go'); }, 950);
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
  // 指の操作はゲーム画面のどこでも受けるので、守る場所はゲーム画面全体
  guardZoom([stage], $('app'), () => document.body.classList.contains('playing'), true);

  // ---------- 入力 ----------
  const touch = { id: null, x0: 0, y0: 0, t0: 0, fired: false, held: false, timer: 0, lastFire: 0 };
  function toLogical(dx) {
    const r = stage.getBoundingClientRect();
    return (dx * W) / Math.max(1, r.width);
  }
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    A.unlock();
    if (mode !== 'play') return;
    if (touch.id !== null && touch.id !== e.pointerId) return;
    e.preventDefault();
    touch.id = e.pointerId;
    touch.x0 = e.clientX;
    touch.y0 = e.clientY;
    touch.t0 = performance.now();
    touch.fired = false;
    touch.held = false;
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* 古いブラウザ */ }
    clearTimeout(touch.timer);
    touch.timer = setTimeout(() => {
      if (touch.id === e.pointerId && !touch.fired) { touch.held = true; act('hold'); }
    }, R.HOLD * 1000);
  });
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerId !== touch.id) return;
    const dx = toLogical(e.clientX - touch.x0);
    const dy = toLogical(e.clientY - touch.y0);
    const dir = R.classifySwipe(dx, dy);
    if (!dir || touch.held) return;
    if (performance.now() - touch.lastFire < 110) return;
    touch.fired = true;
    touch.lastFire = performance.now();
    clearTimeout(touch.timer);
    act(dir);
    // 指を離さずに続けて別の向きへ動かしても、もう一度スワイプとして受ける
    touch.x0 = e.clientX;
    touch.y0 = e.clientY;
  });
  function endTouch(e) {
    if (e.pointerId !== touch.id) return;
    clearTimeout(touch.timer);
    const dist = Math.hypot(toLogical(e.clientX - touch.x0), toLogical(e.clientY - touch.y0));
    if (!touch.fired) {
      const r = R.classifyRelease(dist, (performance.now() - touch.t0) / 1000);
      if (r === 'tap' && !touch.held) act('tap');
    }
    touch.id = null;
  }
  stage.addEventListener('pointerup', endTouch);
  stage.addEventListener('pointercancel', (e) => { if (e.pointerId === touch.id) { clearTimeout(touch.timer); touch.id = null; } });
  stage.addEventListener('contextmenu', (e) => e.preventDefault());

  const KEYS = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', z: 'tap', ' ': 'tap', x: 'hold' };
  addEventListener('keydown', (e) => {
    if (document.getElementById('gate')) return;
    if (e.key === 'p' || e.key === 'Escape') {
      if (mode === 'play') { pause(); e.preventDefault(); } else if (mode === 'pause') { resume(); e.preventDefault(); }
      return;
    }
    const k = KEYS[e.key] || KEYS[e.key.toLowerCase && e.key.toLowerCase()];
    if (!k || mode !== 'play') return;
    e.preventDefault();
    if (e.repeat) return;
    A.unlock();
    act(k);
  });

  // ---------- 画面の切り替え ----------
  const OVS = ['loading', 'title', 'select', 'howto', 'pause', 'result'];
  let backTo = 'title';
  function show(id) {
    for (const o of OVS) $(o).hidden = o !== id;
    document.body.classList.toggle('in-menu', !!id && id !== 'loading');
    const first = id && $(id).querySelector('button:not([hidden])');
    // 合言葉の入力画面（gate.js）が出ている間は、入力欄から選択を動かさない
    if (first && !document.getElementById('gate')) first.focus({ preventScroll: true });
  }
  function startPlay(id) {
    newGame(id);
    mode = 'play';
    document.body.classList.add('playing');
    show(null);
    A.unlock();
    A.music(true);
  }
  function pause() {
    if (mode !== 'play') return;
    mode = 'pause';
    A.music(false);
    show('pause');
  }
  function resume() {
    if (mode !== 'pause') return;
    mode = 'play';
    show(null);
    A.music(true);
  }

  // キャラ選び
  let picked = save.lastChar;
  const picks = $('picks');
  for (const id of R.ORDER) {
    const c = R.CHARS[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pick';
    b.setAttribute('role', 'radio');
    b.dataset.char = id;
    b.style.setProperty('--pc', c.color);
    const im = document.createElement('img');
    im.src = `assets/chars/${id}-bust.jpg`;
    im.alt = '';
    im.width = S[id].bust[0];
    im.height = S[id].bust[1];
    const nm = document.createElement('b');
    nm.textContent = c.name;
    b.append(im, nm);
    b.addEventListener('click', () => { pick(id); A.unlock(); A.play('pick'); });
    picks.appendChild(b);
  }
  picks.addEventListener('keydown', (e) => {
    const i = R.ORDER.indexOf(picked);
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    pick(R.ORDER[(i + d + R.ORDER.length) % R.ORDER.length]);
    picks.querySelector(`[data-char="${picked}"]`).focus();
  });
  let previewT = 0;
  function pick(id) {
    picked = id;
    previewT = 0;
    const c = R.CHARS[id];
    for (const b of picks.children) {
      const on = b.dataset.char === id;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    $('pickName').textContent = c.name;
    $('pickLook').textContent = c.look;
    $('pickSkill').textContent = `技 ${c.skill.name}`;
    $('pickSkillText').textContent = c.skill.text;
    $('pickTrait').textContent = `体力 ${c.hp}・${c.trait}`;
    $('pickBest').textContent = save.best[id] ? `自己ベスト ${save.best[id].toLocaleString('ja-JP')}` : '';
  }
  // 選んだキャラの動きを順に見せる（待機 → 走り → 3 段攻撃 → 跳ぶ → 技 → 決めポーズ）
  const PREVIEW = [['idle', 1.2, 3, true], ['run', 0.6, 11, true], ['atk1', 0.25], ['atk2', 0.27], ['atk3', 0.42], ['up', 0.2], ['apex', 0.22], ['fall', 0.2], ['land', 0.14], ['skill', 0.8], ['win', 1.1]];
  const pctx = $('preview').getContext('2d');
  const pv = { frame: -1, prev: -1, changedAt: 0, sq: { v: 0, vel: 0 } };
  function renderPreview(dt) {
    if ($('select').hidden || !IMG[picked]) return;
    previewT += dt;
    const total = PREVIEW.reduce((s, p) => s + p[1], 0);
    let t = previewT % total;
    let cur = PREVIEW[0];
    for (const p of PREVIEW) { if (t < p[1]) { cur = p; break; } t -= p[1]; }
    const fi = poseFrame(picked, cur[0], t, cur[2] || 8, !!cur[3]);
    if (fi !== pv.frame) {
      pv.prev = pv.frame;
      pv.frame = fi;
      pv.changedAt = realNow;
      if (cur[0] === 'land' || cur[0] === 'atk3') pv.sq.vel = 6;
      if (cur[0] === 'up') pv.sq.vel = -6;
    }
    FX.spring(pv.sq, 0, dt, 260, 16);
    const g = pctx;
    const cw = 220;
    const ch = 300;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cw, ch);
    const c = R.CHARS[picked];
    const sc = (ch * 0.78) / HC;
    const gl = g.createRadialGradient(cw / 2, ch * 0.92, 4, cw / 2, ch * 0.92, cw * 0.6);
    gl.addColorStop(0, c.color);
    gl.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.5;
    g.fillStyle = gl;
    g.fillRect(0, ch * 0.6, cw, ch * 0.4);
    g.globalAlpha = 1;
    g.setTransform(sc, 0, 0, sc, 0, 0);
    let y = ch * 0.93 / sc;
    const x = cw / 2 / sc;
    if (cur[0] === 'up' || cur[0] === 'apex' || cur[0] === 'fall') y -= [60, 80, 40][['up', 'apex', 'fall'].indexOf(cur[0])];
    const [sx, sy] = FX.squash(clamp(pv.sq.v * 0.018, -0.16, 0.16));
    drawFrame(g, picked, fi, x, y, 1, { sx, sy });
    const fade = FX.crossfade(realNow - pv.changedAt);
    if (fade > 0 && pv.prev >= 0) drawFrame(g, picked, pv.prev, x, y, 1, { sx, sy, alpha: fade * 0.6 });
  }

  function buildTitleCast() {
    const box = $('titleCast');
    const rot = [-14, -8, -3, 3, 8, 14];
    R.ORDER.forEach((id, i) => {
      const im = document.createElement('img');
      im.src = `assets/chars/${id}-bust.jpg`;
      im.alt = R.CHARS[id].name;
      im.width = S[id].bust[0];
      im.height = S[id].bust[1];
      im.style.setProperty('--r', `${rot[i]}deg`);
      im.style.setProperty('--y', `${Math.abs(i - 2.5) * 6}px`);
      im.style.setProperty('--d', `${i * 0.06}s`);
      box.appendChild(im);
    });
  }

  $('btnStart').addEventListener('click', () => { A.unlock(); A.play('pick'); pick(picked); backTo = 'title'; show('select'); });
  $('btnHowto').addEventListener('click', () => { backTo = 'title'; show('howto'); });
  $('btnGo').addEventListener('click', () => startPlay(picked));
  for (const b of document.querySelectorAll('[data-back]')) b.addEventListener('click', () => show(backTo));
  $('btnPause').addEventListener('click', pause);
  $('btnResume').addEventListener('click', resume);
  $('btnRetry').addEventListener('click', () => startPlay(G.charId));
  $('btnQuit').addEventListener('click', () => { mode = 'menu'; document.body.classList.remove('playing'); show('title'); });
  $('btnAgain').addEventListener('click', () => startPlay(G.charId));
  $('btnChange').addEventListener('click', () => { pick(G.charId); backTo = 'title'; show('select'); });
  $('btnResTitle').addEventListener('click', () => show('title'));
  function syncMute() {
    const b = $('btnMute');
    b.textContent = save.muted ? '音なし' : '音あり';
    b.setAttribute('aria-pressed', String(save.muted));
    b.setAttribute('aria-label', save.muted ? '音を出す' : '音を消す');
  }
  $('btnMute').addEventListener('click', () => { save.muted = !save.muted; A.setMuted(save.muted); syncMute(); writeSave(); });
  syncMute();
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  addEventListener('resize', resize);

  // ---------- 繰り返し ----------
  let last = 0;
  function frame(ts) {
    const rdt = Math.min(1 / 30, last ? (ts - last) / 1000 : 0);
    last = ts;
    realNow += rdt;
    if (mode === 'play' && G) step(rdt);
    renderPreview(rdt);
    render();
    requestAnimationFrame(frame);
  }
  function step(rdt) {
    if (fx.hitstop > 0) {
      fx.hitstop -= rdt;
      updateFx(0, rdt);
      return;
    }
    const ts = FX.timeScale(fx.slowLeft, fx.slowDur, fx.slowFloor);
    const dt = rdt * ts;
    now += dt;
    updateBattle(dt);
    updatePlayer(dt);
    updateEnemies(dt);
    updateShots(dt);
    updateFx(dt, rdt);
    updateHud(false);
    updateTime();
  }

  resize();
  buildTitleCast();
  pick(picked);
  loadAll()
    .then(() => { show('title'); requestAnimationFrame(frame); })
    .catch(() => { $('loadingText').textContent = '絵を読み込めませんでした。電波のよい所で開き直してください'; });

  // 動作確認用（?debug を付けたときだけ）: 入力の差し替えとコマ送り
  if (DEBUG) {
    window.yubiDebug = {
      get G() { return G; }, get P() { return P; }, get fx() { return fx; },
      start: (id) => startPlay(id || 'a'), act, step: (n, dt) => { for (let i = 0; i < n; i++) { realNow += dt || 1 / 60; step(dt || 1 / 60); } },
      render: () => render(), battle: (i) => startBattle(i), spawn: spawnEnemy, show, preview: (id, n) => { pick(id); show('select'); for (let i = 0; i < n; i++) { realNow += 1 / 60; renderPreview(1 / 60); } },
    };
  }
})();
