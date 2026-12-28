// カガリウチの本体: 入力（ローマ字のキー・かなの入力）、狙いと射撃、隠れる・弾を込める、敵の波と溜め、主人公の動き、描画、画面の切り替え。
// 決まりと計算は rules.js・kana.js、絵は art.js（背景と敵）と hero.js（主人公。ウゴキで動かす）にある。
(function () {
  'use strict';

  const U = window.Ugoki, K = window.KUKana, R = window.KURules, A = window.KUArt, H = window.KUHero, S = window.KUAudio;
  const $ = (id) => document.getElementById(id);
  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const touchUi = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  if (touchUi) document.body.classList.add('touch-ui');

  // ---- 保存 -------------------------------------------------------------------
  let save = R.normalizeSave(readStore());
  function readStore() {
    try {
      return localStorage.getItem(R.STORE);
    } catch (e) {
      return null;
    }
  }
  function writeStore() {
    try { localStorage.setItem(R.STORE, JSON.stringify(save)); } catch (e) { /* 保存できない端末では、その場かぎり */ }
  }

  // ---- 画面の大きさ ---------------------------------------------------------------
  const canvas = $('screen'), g = canvas.getContext('2d'), frame = $('frame');
  let dpr = 1, cssScale = 1;
  // スマホで画面のキーボードが出ると見える高さが減るので、アプリ全体をその高さに合わせる
  function fitApp() {
    const vv = window.visualViewport;
    const h = vv ? vv.height : window.innerHeight;
    document.documentElement.style.setProperty('--app-h', `${Math.round(h)}px`);
    if (vv && vv.offsetTop) window.scrollTo(0, 0);
    fitCanvas();
  }
  // ゲーム画面は 16:9 のまま、枠に収まる大きさで描く
  function fitCanvas() {
    const fw = frame.clientWidth, fh = frame.clientHeight;
    if (!fw || !fh) return;
    const w = Math.min(fw, (fh * 16) / 9), h = (w * 9) / 16;
    canvas.style.width = `${Math.floor(w)}px`;
    canvas.style.height = `${Math.floor(h)}px`;
    dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    cssScale = w / A.W;
  }
  window.addEventListener('resize', fitApp);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', fitApp);

  // 札の文字の倍率。小さな画面ほど大きくして、画面上で 11px 以上に見えるようにする
  const textK = () => U.clamp(1.25 / cssScale, 1, 1.7);

  // ---- 主人公の絵（ウゴキのリグ） ------------------------------------------------------
  const rigs = {};
  function rigFor(hero) {
    if (!rigs[hero]) {
      rigs[hero] = H.buildRig(U, hero);
      rigs[hero].state.scale = HERO_SCALE;
    }
    return rigs[hero];
  }
  const HERO_SCALE = 0.42, HERO_X = 112, HERO_Y = 268, COVER_DROP = 128;
  // 銃口（gun の部位の素材の座標）。腕と一緒に回る
  const MUZZLE = { momiji: [380, 281], rin: [398, 255] };
  const GUN_BASE_ANGLE = -0.95;

  // ---- 敵の出る場所 -----------------------------------------------------------------
  // 主人公と石垣の上には出さない（札が主人公に重ならないように）
  const SLOTS = [
    { x: 205, z: 0.08 }, { x: 278, z: 0.06 }, { x: 350, z: 0.09 }, { x: 420, z: 0.06 },
    { x: 238, z: 0.42 }, { x: 322, z: 0.46 }, { x: 404, z: 0.42 },
    { x: 282, z: 0.8 }, { x: 372, z: 0.82 }, { x: 452, z: 0.78 },
  ];
  const BOSS_SLOT = { x: 336, z: 0.3 };

  // ---- 遊びの状態 -------------------------------------------------------------------
  let G = null; // 遊んでいるステージ
  let mode = 'title'; // title / play / pause / result
  let last = 0;
  let nextId = 1;
  const AUTO_HIDE = 0.9; // 手を止めてから隠れるまでの秒数

  function newRun(stage) {
    const hero = R.HEROES[save.hero];
    const diff = R.DIFFS[save.diff];
    return {
      hero: hero.id, heroDef: hero, diff: diff.id, diffDef: diff, stage, stageDef: R.STAGES[stage - 1],
      time: 0, waveIdx: -1, queue: [], spawnT: 0, waveGap: 0, minionT: 6, enemies: [], target: null, rand: R.rng(Date.now() & 0xffff),
      hp: diff.hp, hpMax: diff.hp, coverHp: 12, coverMax: 12,
      ammo: hero.mag, reloadT: 0, exposed: false, lastKeyAt: -9, manualHideAt: null, emptyAt: null,
      burst: 0, burstT: 0, score: 0, combo: 0, maxCombo: 0, keys: 0, keysEq: 0, misses: 0, missMap: {}, hpLost: 0, mikiri: 0,
      fx: [], shake: 0, hurt: 0, flashT: 0, lit: false, over: false, endT: 0,
      pose: { expo: 0, aim: 0.6, recoil: 0, flinch: 0, stress: 0, reload: 0, gun: [0, 0] },
    };
  }

  // ---- 波と敵 -----------------------------------------------------------------------
  function startWave(i) {
    G.waveIdx = i;
    const w = G.stageDef.waves[i];
    G.queue = w.list.slice();
    G.spawnT = 1.2;
    G.coverHp = Math.min(G.coverMax, G.coverHp + (i ? 4 : 0));
    const boss = w.list.includes('boss');
    banner(boss ? '霧の主' : `波 ${i + 1} / ${G.stageDef.waves.length}`, boss ? '長い言葉を打ち切って、仮面を割る' : (i ? '' : G.stageDef.lead));
    S.play('wave');
    updateHud();
  }

  function usedKeys(except) {
    const keys = new Set(), words = new Set();
    G.enemies.forEach((e) => {
      if (!e.alive || e === except) return;
      const w = e.words[e.wordIndex];
      words.add(w);
      K.firstKeys(w).forEach((k) => keys.add(k));
    });
    return { keys, words };
  }

  function spawn(kind) {
    const def = R.ENEMIES[kind];
    let slot;
    if (def.boss) slot = BOSS_SLOT;
    else if (def.rush) slot = { x: 220 + G.rand() * 230, z: 0.02 };
    else {
      const taken = new Set(G.enemies.filter((e) => e.alive && e.slot).map((e) => e.slot));
      const free = SLOTS.filter((s) => !taken.has(s));
      if (!free.length) return false;
      slot = free[Math.floor(G.rand() * free.length)];
    }
    const tier = R.tierFor(kind, G.diff);
    const used = usedKeys(null);
    const words = [];
    for (let i = 0; i < def.words; i++) words.push(i ? null : R.pickWord(tier, used.keys, used.words, G.rand, save.focus));
    const e = {
      id: nextId++, kind, def, tier, slot: def.rush ? null : slot, x: slot.x, z: slot.z, y: A.depthY(slot.z), scale: A.depthScale(slot.z),
      words, wordIndex: 0, st: K.start(words[0]), clean: true, charge: -0.1 - G.rand() * 0.35, warned: false,
      alive: true, dying: 0, age: 0, hitFlash: 0, seed: G.rand() * 10, danger: 0, driftX: (G.rand() - 0.5) * 30,
    };
    if (def.boss) e.scale *= 1.05;
    G.enemies.push(e);
    return true;
  }

  // 次の言葉へ（石の番人の盾・霧の主の言い回し）
  function nextWord(e) {
    e.wordIndex++;
    const used = usedKeys(e);
    e.words.slice(0, e.wordIndex).forEach((w) => used.words.add(w));
    const tier = e.kind === 'banjin' ? Math.min(3, e.tier + (G.diff === 'easy' ? 0 : 1)) : e.tier;
    e.words[e.wordIndex] = R.pickWord(tier, used.keys, used.words, G.rand, save.focus);
    e.st = K.start(e.words[e.wordIndex]);
    e.clean = true;
  }

  function chargeTime(e) { return e.def.charge / G.diffDef.charge; }

  function updateEnemies(dt) {
    const frozen = G.burstT > 0 && G.heroDef.burst === 'rapid';
    G.enemies.forEach((e) => {
      e.age += dt;
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (!e.alive) {
        e.dying += dt;
        return;
      }
      // ステージが終わったら、もう攻撃しない
      if (G.over) return;
      if (e.def.rush) {
        const sp = (G.diffDef.charge / e.def.approach) * (frozen ? 0.35 : 1);
        e.z = Math.min(0.95, e.z + dt * sp);
        e.y = A.depthY(e.z) - 30 * (1 - e.z) - Math.sin(e.age * 3 + e.seed) * 6 * (1 - e.z);
        e.x += (HERO_X + 70 - e.x) * dt * sp * 0.9 + Math.sin(e.age * 2 + e.seed) * 10 * dt;
        e.scale = A.depthScale(e.z);
        e.danger = e.z;
        if (e.z >= 0.95) {
          enemyAttack(e, e.def.dmg);
          e.alive = false;
          e.dying = 0.001;
          e.rushed = true;
          if (G.target === e) G.target = null;
        }
        return;
      }
      // ゆらゆら漂う（出た場所から大きくは離れない）
      e.x = e.slot.x + Math.sin(e.age * 0.6 + e.seed) * 8 + e.driftX * Math.sin(e.age * 0.21);
      if (frozen) return;
      const ct = chargeTime(e);
      e.charge += dt / ct;
      e.danger = U.clamp(e.charge, 0, 1);
      const warn = (1 - e.charge) * ct <= G.diffDef.warn;
      if (warn && !e.warned && e.charge > 0) {
        e.warned = true;
        S.play('warn');
      }
      if (e.charge >= 1) {
        enemyAttack(e, e.def.dmg);
        e.charge = -G.rand() * 0.15;
        e.warned = false;
      }
    });
    G.enemies = G.enemies.filter((e) => e.alive || e.dying < 0.5);
  }

  // 敵の攻撃が届いた
  function enemyAttack(e, dmg) {
    // 隠れると決めた瞬間（体が下がり切る前）も隠れていることにする。身を出し始めたばかりで体がまだ下にあるときも同じ
    const heroState = { cover: !G.exposed || G.pose.expo < 0.5, coverHp: G.coverHp, manualHideAt: G.manualHideAt };
    const res = R.hitResult(heroState, G.time);
    const to = res === 'hero' ? [HERO_X + 10, 190] : [100 + G.rand() * 120, A.COVER_TOP + 4];
    G.fx.push({ type: 'enemyShot', x1: e.x, y1: A.enemyTop(e) + 10 * e.scale, x2: to[0], y2: to[1], t: 0, life: 0.18 });
    if (res === 'mikiri') {
      G.mikiri++;
      G.burst = Math.min(100, G.burst + 15);
      G.ammo = G.heroDef.mag;
      G.reloadT = 0;
      G.manualHideAt = null;
      floatText(HERO_X + 30, 180, '見切り', '#9fe7ff', 1.3);
      S.play('mikiri');
    } else if (res === 'cover') {
      G.coverHp = Math.max(0, G.coverHp - dmg);
      G.shake = Math.max(G.shake, 2.5);
      S.play('coverHit');
      if (G.coverHp === 0) {
        hint('石垣が崩れた。次の波で少し直る');
        floatText(120, 214, '石垣が崩れた', '#c8cde0', 1.1);
      }
    } else {
      G.hp = Math.max(0, G.hp - dmg);
      G.hpLost += dmg;
      G.hurt = 1;
      G.shake = Math.max(G.shake, 5);
      G.pose.flinch = 1;
      G.pose.stress = 1;
      S.play('hurt');
      if (G.hp <= 0) endStage(false);
    }
    updateHud();
  }

  // ---- 入力: 1 文字を打った -------------------------------------------------------------
  function typeKey(ch) {
    if (mode !== 'play' || !G || G.over) return;
    const rapid = G.burstT > 0 && G.heroDef.burst === 'rapid';
    if (G.ammo <= 0 && !rapid) {
      S.play('empty');
      hint(touchUi ? '弾切れ。「隠れる」か手を止めて、込め直す' : '弾切れ。スペースか手を止めて隠れると込め直す');
      return;
    }
    let e = G.target;
    if (e && !e.alive) e = G.target = null;
    if (!e) {
      const pool = G.enemies.filter((x) => x.alive);
      e = R.selectTarget(pool, ch);
      if (!e) {
        // どの敵の打ち始めでもない。打つべきキーが決まっていないので、苦手なキーには数えない
        miss(null, null);
        return;
      }
      G.target = e;
    }
    const expected = K.expected(e.st);
    if (!K.feed(e.st, ch)) {
      if (K.pendingBase(e.st, ch)) return;
      miss(e, expected);
      return;
    }
    // 撃つ
    G.exposed = true;
    G.lastKeyAt = G.time;
    G.manualHideAt = null;
    if (!rapid) G.ammo--;
    G.keys++;
    G.keysEq += K.kanaKeys(ch);
    G.combo++;
    G.maxCombo = Math.max(G.maxCombo, G.combo);
    G.score += R.keyScore(G.hero, G.combo, rapid);
    G.pose.recoil = Math.min(1.6, G.pose.recoil + (G.hero === 'rin' ? 1 : 0.6));
    e.hitFlash = 0.06;
    const top = A.enemyTop(e);
    const hx = e.x + (G.rand() - 0.5) * 10 * e.scale, hy = (top + e.y) / 2 + (G.rand() - 0.5) * 10 * e.scale;
    G.fx.push({ type: 'shot', x2: hx, y2: hy, t: 0, life: 0.09 });
    G.fx.push({ type: 'spark', x: hx, y: hy, t: 0, life: 0.12, r: 5 * e.scale + 2 });
    S.play(G.hero === 'rin' ? 'shotRin' : 'shotMomiji');
    if (e.st.done) wordDone(e);
    if (G.ammo === 0 && !rapid) G.emptyAt = G.time;
    updateHud();
  }

  function miss(e, expected) {
    G.misses++;
    G.combo = 0;
    if (expected) G.missMap[expected] = (G.missMap[expected] || 0) + 1;
    if (e) {
      e.clean = false;
      G.exposed = true;
      G.lastKeyAt = G.time;
      G.manualHideAt = null;
      floatText(e.x, A.enemyTop(e) - 26, 'ミス', '#ff8a96', 0.6);
    } else hint('その文字で始まる敵はいない');
    S.play('miss');
    updateHud();
  }

  function wordDone(e) {
    // 得点は打ち方によらず、言葉のローマ字の長さで決める（かなで打っても同じ得点）
    const ws = R.wordScore(G.hero, R.keysOf(e.words[e.wordIndex]), G.combo, e.clean);
    G.score += ws.score;
    G.burst = Math.min(100, G.burst + 6 + 2 * Math.min(3, e.tier));
    G.target = null;
    const top = A.enemyTop(e);
    if (ws.crit) {
      floatText(e.x, top - 30, '会心', '#ffdf9a', 1);
      S.play('crit');
      // 会心は、いちばん危ない別の敵の溜めを押し戻す（リンの狙撃）
      const other = G.enemies.filter((x) => x.alive && x !== e && !x.def.rush).sort((a, b) => b.danger - a.danger)[0];
      if (other) {
        other.charge = Math.max(-0.1, other.charge - 0.35);
        other.warned = false;
        other.hitFlash = 0.15;
      }
    }
    if (e.wordIndex + 1 < e.words.length) {
      nextWord(e);
      G.fx.push({ type: 'burstRing', x: e.x, y: (top + e.y) / 2, t: 0, life: 0.35, r: 30 * e.scale });
      floatText(e.x, top - 16, e.kind === 'banjin' ? '盾を割った' : `あと ${e.words.length - e.wordIndex}`, '#f7f1ea', 0.9);
      S.play('kill');
      return;
    }
    kill(e);
  }

  function kill(e) {
    e.alive = false;
    e.dying = 0.001;
    if (G.target === e) G.target = null;
    G.score += 50 * e.def.score;
    const top = A.enemyTop(e);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      G.fx.push({ type: 'puff', x: e.x, y: (top + e.y) / 2, vx: Math.cos(a) * 40 * e.scale, vy: Math.sin(a) * 30 * e.scale, t: 0, life: 0.5 });
    }
    S.play('kill');
  }

  // スペース・「隠れる」
  function hide() {
    if (mode !== 'play' || !G || G.over) return;
    if (G.exposed) G.manualHideAt = G.time;
    G.exposed = false;
    G.lastKeyAt = -9;
  }

  function releaseTarget() {
    if (!G || !G.target) return;
    G.target.st = K.start(G.target.words[G.target.wordIndex]);
    G.target = null;
    updateHud();
  }

  function useBurst() {
    if (mode !== 'play' || !G || G.over || G.burst < 100) return;
    // リンのバーストは払う敵がいないと空振りになるので、ためたまま残す
    if (G.heroDef.burst === 'pierce' && !G.enemies.some((e) => e.alive)) {
      hint('払う敵がいない。敵が出てから使う');
      return;
    }
    G.burst = 0;
    G.flashT = 1;
    S.play('burst');
    floatText(250, 130, G.heroDef.burstName, '#ffdf9a', 1.4);
    if (G.heroDef.burst === 'rapid') {
      G.burstT = G.heroDef.burstTime;
      G.ammo = G.heroDef.mag;
    } else {
      // 狙っている敵（なければいちばん危ない敵）と、その近くの 2 体を払う。霧の主は言葉を 1 つ進める
      const alive = G.enemies.filter((e) => e.alive);
      const first = G.target && G.target.alive ? G.target : alive.slice().sort((a, b) => b.danger - a.danger)[0];
      if (first) {
        const near = alive.filter((e) => e !== first).sort((a, b) => Math.hypot(a.x - first.x, a.y - first.y) - Math.hypot(b.x - first.x, b.y - first.y)).slice(0, 2);
        [first].concat(near).forEach((e) => {
          G.fx.push({ type: 'shot', x2: e.x, y2: (A.enemyTop(e) + e.y) / 2, t: 0, life: 0.25, wide: true });
          if (e.def.boss) {
            if (e.wordIndex + 1 < e.words.length) nextWord(e);
            else kill(e);
          } else kill(e);
        });
      }
      G.target = null;
    }
    updateHud();
  }

  // ---- 1 刻みの更新 -------------------------------------------------------------------
  function update(dt) {
    G.time += dt;
    // 自動で隠れる（手を止めたとき・弾切れのとき）
    if (G.exposed && G.time - G.lastKeyAt > AUTO_HIDE) G.exposed = false;
    if (G.exposed && G.emptyAt !== null && G.time - G.emptyAt > 0.25 && G.ammo === 0) G.exposed = false;
    // 隠れているあいだに弾を込める
    if (!G.exposed && G.pose.expo < 0.3 && G.ammo < G.heroDef.mag) {
      G.reloadT += dt;
      if (G.reloadT >= G.heroDef.reload) {
        G.ammo = G.heroDef.mag;
        G.reloadT = 0;
        G.emptyAt = null;
        S.play('reload');
      }
    } else if (G.exposed) G.reloadT = 0;
    if (G.burstT > 0) G.burstT = Math.max(0, G.burstT - dt);

    // 撃たれそうなのに身を出している（帯を赤くし、主人公の上に印を出す）
    const warnNow = G.enemies.some((e) => e.alive && ((!e.def.rush && e.charge > 0 && (1 - e.charge) * chargeTime(e) <= G.diffDef.warn) || (e.def.rush && e.z > 0.8)));
    G.danger = warnNow && G.exposed;
    typebar.classList.toggle('danger', G.danger);
    if (G.danger) teach('warn', touchUi ? '赤い「!」は撃つ直前。「隠れる」を押すと見切り' : '赤い「!」は撃つ直前。スペースで隠れると見切り');
    else if (G.time > 1.6 && G.stage === 1 && G.keys === 0) teach('aim', '札の言葉を打ち始めると、その敵を狙って 1 文字ごとに撃つ');
    else if (!G.exposed && G.reloadT > 0) teach('reload', '隠れているあいだに弾を込め直す');
    else if (G.burst >= 100) teach('burst', touchUi ? `バーストがたまった。「${G.heroDef.burstName}」を押す` : `バーストがたまった。Enter で「${G.heroDef.burstName}」`);

    // 波の進行
    if (!G.over) {
      const wave = G.stageDef.waves[G.waveIdx];
      const alive = G.enemies.filter((e) => e.alive);
      G.spawnT -= dt;
      if (G.queue.length && alive.length < wave.max && G.spawnT <= 0) {
        if (spawn(G.queue[0])) G.queue.shift();
        G.spawnT = 1.1 + G.rand() * 0.9;
      }
      if (wave.minions && alive.some((e) => e.def.boss)) {
        G.minionT -= dt;
        if (G.minionT <= 0 && alive.length < 3) {
          spawn(wave.minions[Math.floor(G.rand() * wave.minions.length)]);
          G.minionT = 7 + G.rand() * 3;
        }
      }
      if (!G.queue.length && !alive.length) {
        G.waveGap += dt;
        if (G.waveGap > 1.2) {
          G.waveGap = 0;
          if (G.waveIdx + 1 < G.stageDef.waves.length) startWave(G.waveIdx + 1);
          else endStage(true);
        }
      }
    } else {
      G.endT += dt;
    }

    updateEnemies(dt);
    updateFx(dt);
    updateHero(dt);
    G.shake = Math.max(0, G.shake - dt * 18);
    G.hurt = Math.max(0, G.hurt - dt * 2.2);
    G.flashT = Math.max(0, G.flashT - dt * 2.5);
    if (G.over && G.endT > 1.6 && mode === 'play') showResult();
  }

  function updateFx(dt) {
    G.fx.forEach((f) => {
      f.t += dt;
      if (f.type === 'puff') {
        f.x += f.vx * dt;
        f.y += f.vy * dt;
      } else if (f.type === 'text') f.y -= 14 * dt;
    });
    G.fx = G.fx.filter((f) => f.t < f.life);
  }

  // 主人公の姿勢: 隠れる・出る、狙う向き、撃った反動、痛がる、弾を込める、呼吸の速さ
  function updateHero(dt) {
    const rig = rigFor(G.hero), p = G.pose;
    const ease = (v, to, rate) => v + (to - v) * (1 - Math.exp(-dt * rate));
    p.expo = ease(p.expo, G.exposed ? 1 : 0, 16);
    p.recoil *= Math.exp(-dt * (reduce ? 30 : 16));
    p.flinch *= Math.exp(-dt * 6);
    p.stress = Math.max(0, p.stress - dt * 0.12);
    const reloading = !G.exposed && G.ammo < G.heroDef.mag && G.reloadT > 0;
    p.reload = ease(p.reload, reloading ? 1 : 0, 10);

    // 狙う向き（銃の根元から敵へ）。隠れているときは銃を下げる
    let want = 0.55;
    const t = G.target && G.target.alive ? G.target : null;
    if (p.expo > 0.4) {
      const aimAt = t ? [t.x, (A.enemyTop(t) + t.y) / 2] : [330, 150];
      const ang = Math.atan2(aimAt[1] - p.gun[1], aimAt[0] - p.gun[0]);
      want = U.clamp(ang - GUN_BASE_ANGLE, -0.6, 0.75);
    }
    p.aim = ease(p.aim, want, 14);

    const st = rig.state;
    st.scale = HERO_SCALE;
    st.x = HERO_X - H.WAIST[0] * HERO_SCALE + 6 * p.expo - 4 * p.flinch;
    st.y = HERO_Y - H.WAIST[1] * HERO_SCALE + (1 - p.expo) * COVER_DROP + 2 * p.flinch;
    st.rot = 0.035 * p.expo - 0.02 * (1 - p.expo);
    st.breathPerMinute = 16 + 16 * p.stress;
    st.breathAmount = reduce ? 0.3 : 1;
    st.idleAmount = reduce ? 0 : 1;
    st.stiffnessScale = reduce ? 2.5 : 1;
    st.wind = G.stage === 2 ? [3 + 2 * U.noise1(G.time * 0.6, 3), 0] : [1.2 * U.noise1(G.time * 0.4, 9), 0];
    const r = p.recoil * (reduce ? 0.5 : 1);
    st.offsets = {
      body: { y: 4 * r, rot: 0.018 * r + 0.07 * p.flinch },
      arm_r: { rot: p.aim - 0.14 * r + 0.3 * p.reload, x: -3 * r },
      arm_l: { rot: -0.12 * p.reload + 0.05 * p.flinch },
      head: { rot: -0.035 * r + 0.05 * p.flinch + 0.06 * (p.aim - 0.3) * p.expo },
    };
    rig.update(dt);
    const gunPart = rig.part('gun');
    if (gunPart) p.gun = U.apply(gunPart.world, 0, 0);
  }

  // ---- 描画 -----------------------------------------------------------------------
  function draw() {
    const W = A.W;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#07050d';
    g.fillRect(0, 0, canvas.width, canvas.height);
    const k = canvas.width / W;
    const sh = !reduce && G ? G.shake : 0;
    const ox = sh ? (Math.random() - 0.5) * sh : 0, oy = sh ? (Math.random() - 0.5) * sh : 0;
    g.setTransform(k, 0, 0, k, ox * k, oy * k);
    const stage = G ? G.stage : save.cleared[save.diff] ? Math.min(3, save.cleared[save.diff]) : 1;
    const t = G ? G.time : performance.now() / 1000;
    A.background(g, stage, t, G ? G.lit : false);
    if (!G) return;

    const list = G.enemies.slice().sort((a, b) => a.z - b.z);
    list.forEach((e) => A.enemy(g, e, t));

    // 敵の弾
    G.fx.forEach((f) => {
      if (f.type === 'enemyShot') {
        const q = f.t / f.life;
        A.tracer(g, f.x1, f.y1, f.x1 + (f.x2 - f.x1) * q, f.y1 + (f.y2 - f.y1) * q, 1, '#ff5a6a');
      }
    });

    // 主人公（ウゴキ）と、銃口から敵への弾
    const rig = rigFor(G.hero);
    rig.draw(g, [k, 0, 0, k, ox * k, oy * k]);
    g.setTransform(k, 0, 0, k, ox * k, oy * k);
    const m = MUZZLE[G.hero];
    const muzzle = rig.sheetPoint('gun', m[0], m[1]);
    G.fx.forEach((f) => {
      if (f.type === 'shot') {
        const a = 1 - f.t / f.life;
        A.tracer(g, muzzle[0], muzzle[1], f.x2, f.y2, a, G.hero === 'rin' ? '#d9c8ff' : '#ffd27a');
        if (f.wide) A.tracer(g, muzzle[0], muzzle[1] - 1, f.x2, f.y2 - 1, a * 0.6, '#ffffff');
        if (f.t < 0.05) A.spark(g, muzzle[0], muzzle[1], G.hero === 'rin' ? 7 : 5, 1, '#fff1c2');
      }
    });

    const coverTop = A.cover(g, G.coverHp / G.coverMax, reduce ? 0 : Math.min(2, G.shake));

    // 札・溜めの合図・照準（いちばん上に重ねる）
    const kk = textK();
    list.forEach((e) => {
      if (!e.alive) return;
      const top = A.enemyTop(e);
      if (!e.def.rush) A.chargeMark(g, e.x, top - 8, U.clamp(e.charge, 0, 1), (1 - e.charge) * chargeTime(e) <= G.diffDef.warn && e.charge > 0, t, e.scale);
      else if (e.z > 0.7) A.chargeMark(g, e.x, top - 8, (e.z - 0.7) / 0.25, true, t, e.scale);
    });
    list.forEach((e) => {
      if (!e.alive || e === G.target) return;
      A.plate(g, e.x, A.enemyTop(e) - 20, e.words[e.wordIndex], K.guide(e.st), false, kk);
    });
    if (G.target && G.target.alive) {
      const e = G.target, top = A.enemyTop(e);
      A.reticle(g, e.x, (top + e.y) / 2, 16 * e.scale + 6, t);
      A.plate(g, e.x, top - 20, e.words[e.wordIndex], K.guide(e.st), true, kk);
    }

    // 火花・霧の散り・文字
    G.fx.forEach((f) => {
      const a = 1 - f.t / f.life;
      if (f.type === 'spark') A.spark(g, f.x, f.y, f.r, a, '#ffe2a8');
      else if (f.type === 'puff') {
        g.globalAlpha = a * 0.7;
        g.fillStyle = '#d8d0f0';
        g.beginPath(); g.arc(f.x, f.y, 3 + f.t * 10, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1;
      } else if (f.type === 'burstRing') {
        g.globalAlpha = a;
        g.strokeStyle = '#ffdf9a';
        g.lineWidth = 2;
        g.beginPath(); g.arc(f.x, f.y, f.r * (0.6 + f.t * 2), 0, Math.PI * 2); g.stroke();
        g.globalAlpha = 1;
      } else if (f.type === 'text') {
        g.globalAlpha = Math.min(1, a * 2);
        g.font = `700 ${Math.round(11 * kk * (f.size || 1))}px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif`;
        g.textAlign = 'center';
        g.lineWidth = 3;
        g.strokeStyle = '#120e1c';
        g.strokeText(f.text, f.x, f.y);
        g.fillStyle = f.color;
        g.fillText(f.text, f.x, f.y);
        g.globalAlpha = 1;
      }
    });

    // 撃たれそうなのに身を出しているときの印（主人公の頭の上）
    if (G.danger) {
      const head = rig.sheetPoint('hair_top', 200, 120);
      if (head) A.chargeMark(g, head[0], head[1] - 4, 1, true, t, 1);
    }

    // 隠れている合図（石垣の上の小さな印）と弾込め
    if (G.pose.expo < 0.3) {
      g.font = `700 ${Math.round(9 * kk)}px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif`;
      g.textAlign = 'center';
      g.fillStyle = '#c8cde0';
      const label = G.ammo < G.heroDef.mag ? '込め直し中' : '隠れている';
      g.fillText(label, HERO_X, coverTop - 4);
    }

    // バースト（モミジ）の光と、痛いときの赤いふち
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (G.burstT > 0 || G.flashT > 0) {
      const a = G.burstT > 0 ? 0.25 + 0.1 * Math.sin(t * 10) : G.flashT * 0.5;
      edge(G.hero === 'rin' ? `rgba(185,139,255,${a})` : `rgba(255,154,60,${a})`);
    }
    if (G.hurt > 0) edge(`rgba(255,40,60,${G.hurt * 0.55})`);
    if (G.hp > 0 && G.hp <= G.hpMax * 0.3) edge(`rgba(255,40,60,${0.12 + 0.08 * Math.sin(t * 6)})`);
  }

  function edge(color) {
    const w = canvas.width, h = canvas.height;
    const grd = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.7);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, color);
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  }

  function floatText(x, y, text, color, size) {
    if (!G) return;
    G.fx.push({ type: 'text', x, y, text, color, size, t: 0, life: 1 });
  }

  // ---- 状態の表示（DOM） ----------------------------------------------------------------
  const hud = {
    face: $('hudFace'), name: $('hudName'), stage: $('hudStage'), wave: $('hudWave'), hp: $('hudHp'), cover: $('hudCover'),
    score: $('hudScore'), combo: $('hudCombo'), kana: $('tbKana'), done: $('tbDone'), rest: $('tbRest'),
    ammo: $('ammo'), ammoNum: $('ammoNum'), ammoReload: $('ammoReload'), burst: $('btnBurst'), burstName: $('burstName'), burstFill: $('burstFill'),
  };
  let lastWord = '';
  function updateHud() {
    if (!G) return;
    hud.hp.style.setProperty('--v', `${(G.hp / G.hpMax) * 100}%`);
    hud.hp.setAttribute('aria-label', `体力 ${G.hp} / ${G.hpMax}`);
    hud.hp.classList.toggle('low', G.hp <= G.hpMax * 0.3);
    hud.cover.style.setProperty('--v', `${(G.coverHp / G.coverMax) * 100}%`);
    hud.cover.setAttribute('aria-label', `石垣 ${G.coverHp} / ${G.coverMax}`);
    hud.wave.textContent = `波 ${Math.max(1, G.waveIdx + 1)}/${G.stageDef.waves.length}`;
    hud.score.textContent = G.score.toLocaleString('ja-JP');
    hud.combo.textContent = `${G.combo} つながり`;
    hud.ammoNum.textContent = String(G.ammo);
    hud.ammo.classList.toggle('empty', G.ammo === 0);
    hud.ammo.setAttribute('aria-label', `弾 ${G.ammo} / ${G.heroDef.mag}`);
    const ready = G.burst >= 100;
    hud.burst.disabled = !ready;
    hud.burst.classList.toggle('ready', ready);
    hud.burstFill.style.setProperty('--g', String(G.burst / 100));
    const e = G.target && G.target.alive ? G.target : null;
    if (e) {
      const word = e.words[e.wordIndex];
      if (word !== lastWord) {
        hud.kana.textContent = word;
        hud.kana.classList.remove('idle');
        lastWord = word;
      }
      const gd = K.guide(e.st);
      hud.done.textContent = gd.done;
      hud.rest.textContent = gd.rest;
    } else if (lastWord !== '') {
      lastWord = '';
      hud.kana.textContent = touchUi ? '打ち始めると狙う（キーボードで打つ）' : '札の言葉を打ち始めると狙う';
      hud.kana.classList.add('idle');
      hud.done.textContent = '';
      hud.rest.textContent = '';
    }
  }
  // 弾込めの進みは毎刻み変わるので、描画のたびに更新する
  function updateReloadBar() {
    if (!G) return;
    hud.ammoReload.style.setProperty('--r', G.reloadT > 0 ? String(G.reloadT / G.heroDef.reload) : '0');
  }

  function setHeroHud() {
    const hero = R.HEROES[save.hero];
    hud.face.src = hero.id === 'rin' ? 'assets/chars/rin-face.webp' : 'assets/chars/face.webp';
    hud.face.alt = hero.name;
    hud.name.textContent = hero.name;
    hud.burstName.textContent = hero.burstName;
  }

  let hintTimer = 0;
  const hintEl = $('hint');
  const typebar = $('typebar');
  function hint(text, ms) {
    hintEl.textContent = text;
    hintEl.classList.add('on');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hintEl.classList.remove('on'), ms || 1800);
  }
  // 初めての場面で一度だけ出す案内（改善点「遊びながら覚える」。遊び方の画面を読まなくても始められるように）
  const taught = new Set();
  function teach(key, text) {
    if (taught.has(key)) return;
    taught.add(key);
    hint(text, 3600);
  }

  const bannerEl = $('banner');
  function banner(big, small) {
    $('bannerBig').textContent = big;
    $('bannerSmall').textContent = small || '';
    bannerEl.hidden = false;
    bannerEl.classList.remove('go');
    void bannerEl.offsetWidth;
    bannerEl.classList.add('go');
  }

  // ---- 画面の切り替え ---------------------------------------------------------------
  const ov = { title: $('title'), howto: $('howto'), pause: $('pause'), result: $('result') };
  function showOnly(name) {
    Object.keys(ov).forEach((k) => { ov[k].hidden = k !== name; });
    document.body.classList.toggle('playing', name === null || name === 'pause');
  }

  let pickedStage = 1;
  function renderTitle() {
    document.querySelectorAll('.hero-card').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hero === save.hero)));
    document.querySelectorAll('.chip[data-diff]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.diff === save.diff)));
    $('leadMomiji').textContent = R.HEROES.momiji.lead;
    $('leadRin').textContent = R.HEROES.rin.lead;
    const focusNote = $('focusNote');
    focusNote.hidden = !save.focus.length;
    focusNote.textContent = save.focus.length ? `前回打ち間違えの多かった ${save.focus.map((k) => k.toUpperCase()).join('・')} を含む言葉が、少し多めに出ます` : '';
    const box = $('stagePick');
    box.querySelectorAll('.stage-btn').forEach((b) => b.remove());
    if (!R.stageOpen(save, save.diff, pickedStage)) pickedStage = 1;
    R.STAGES.forEach((s) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'stage-btn';
      const open = R.stageOpen(save, save.diff, s.id);
      b.disabled = !open;
      b.setAttribute('aria-pressed', String(s.id === pickedStage));
      const name = document.createElement('span');
      name.textContent = `${s.id}. ${s.name}`;
      const best = save.best[`${save.diff}:${s.id}`];
      const sub = document.createElement('small');
      sub.textContent = !open ? '前のステージをクリアすると選べる' : best ? `最高 ${best.score.toLocaleString('ja-JP')}・${best.rank}` : 'まだ遊んでいない';
      b.append(name, sub);
      b.addEventListener('click', () => {
        pickedStage = s.id;
        S.play('select');
        renderTitle();
      });
      box.appendChild(b);
    });
  }

  function toTitle() {
    mode = 'title';
    G = null;
    S.stopBgm();
    showOnly('title');
    renderTitle();
    const start = $('btnStart');
    // パスワードの画面が出ているあいだは、その入力欄からフォーカスを奪わない（後ろのボタンを押せてしまう）
    if (start && !document.getElementById('gate') && !touchUi) start.focus({ preventScroll: true });
  }

  function startStage(stage) {
    if (document.getElementById('gate')) return;
    S.ensure();
    S.setMuted(save.muted);
    pickedStage = stage;
    setHeroHud();
    G = newRun(stage);
    const rig = rigFor(G.hero);
    G.pose.expo = 0;
    updateHero(0);
    rig.resetPhysics();
    mode = 'play';
    showOnly(null);
    fitApp();
    hud.stage.textContent = `${stage}. ${G.stageDef.name}`;
    lastWord = null;
    startWave(0);
    updateHud();
    S.bgm(stage);
    focusKb();
  }

  function pause() {
    if (mode !== 'play') return;
    mode = 'pause';
    S.stopBgm();
    showOnly('pause');
    $('btnResume').focus({ preventScroll: true });
  }
  function resume() {
    if (mode !== 'pause') return;
    mode = 'play';
    showOnly(null);
    last = performance.now();
    S.bgm(G.stage);
    focusKb();
  }

  function endStage(cleared) {
    if (G.over) return;
    G.over = true;
    G.cleared = cleared;
    G.endT = 0;
    G.exposed = false;
    G.target = null;
    if (cleared) {
      G.lit = true;
      banner('灯りが戻った', G.stageDef.name);
      S.play('clear');
    } else {
      banner('倒れてしまった', '');
      S.play('fail');
    }
    S.stopBgm();
  }

  function showResult() {
    mode = 'result';
    const minutes = Math.max(G.time, 1) / 60;
    const kpm = Math.round(G.keysEq / minutes);
    const r = { cleared: G.cleared, diff: G.diff, keys: G.keys, misses: G.misses, kpm, hpLost: G.hpLost };
    const rank = R.rankOf(r);
    const isBest = R.record(save, G.diff, G.stage, { cleared: G.cleared, score: G.score, rank });
    writeStore();
    $('resStage').textContent = `${G.stage}. ${G.stageDef.name}・${G.diffDef.label}・${G.heroDef.name}`;
    $('resHead').textContent = G.cleared ? '灯りが戻った' : '倒れてしまった';
    $('resRank').textContent = rank;
    $('resRank').setAttribute('aria-label', `評価 ${rank}`);
    $('resScore').textContent = G.score.toLocaleString('ja-JP');
    const acc = G.keys + G.misses ? Math.round((G.keys / (G.keys + G.misses)) * 1000) / 10 : 0;
    $('resAcc').textContent = `${acc}%`;
    $('resKpm').textContent = `${kpm} 打/分`;
    $('resCombo').textContent = String(G.maxCombo);
    $('resMikiri').textContent = `${G.mikiri} 回`;
    $('resHurt').textContent = String(G.hpLost);
    const weak = R.weakKeys(G.missMap);
    save.focus = weak.map((w) => w.key).filter((k) => /^[a-z-]$/.test(k));
    writeStore();
    $('resWeak').textContent = weak.length
      ? `打ち間違えの多かったキー: ${weak.map((w) => `${w.key.toUpperCase()}（${w.count} 回）`).join('・')}。次はこのキーを含む言葉が少し多めに出る`
      : '打ち間違えの偏りはなかった';
    $('resBest').hidden = !isBest;
    const next = $('btnNext');
    next.hidden = !(G.cleared && G.stage < R.STAGES.length);
    showOnly('result');
    blurKb();
    (next.hidden ? $('btnRetry') : next).focus({ preventScroll: true });
  }

  // ---- 入力の受け口 -----------------------------------------------------------------
  // 見えない入力欄にフォーカスを置いて、ローマ字のキーも、かな（フリック入力・日本語入力の変換前のかな）も受ける。
  // Why not keydown だけで受ける: スマホの画面のキーボードは入力欄がないと出ない。日本語入力が on のままだと
  //   keydown には「Process」しか来ず、何を打ったか分からない。入力欄の変換前の文字（かな）を差分で読めば打てる。
  const kb = $('kb');
  let composing = false, compDone = '';
  function focusKb() {
    try { kb.focus({ preventScroll: true }); } catch (e) { /* フォーカスできなくても keydown で受ける */ }
  }
  function blurKb() { kb.blur(); }
  const hiraOnly = (s) => K.toHira(s).replace(/[^\u3041-\u3096\u30fc]/g, '');

  function feedString(s) {
    for (const ch of s) {
      if (ch === ' ' || ch === '\u3000') hide();
      else if (K.isHira(ch)) typeKey(ch);
      else if (/^[a-zA-Z0-9\-,.'!?/]$/.test(ch)) typeKey(ch.toLowerCase());
    }
  }

  kb.addEventListener('compositionstart', () => {
    composing = true;
    compDone = '';
  });
  kb.addEventListener('compositionend', (e) => {
    composing = false;
    feedString(K.compositionDelta(compDone, hiraOnly(e.data || kb.value)));
    compDone = '';
    // Safari では compositionend の中で値を消すと、確定した文字が残ることがあるので、次の刻みで消す
    setTimeout(() => { if (!composing) kb.value = ''; }, 0);
  });
  kb.addEventListener('input', (e) => {
    if (composing || e.isComposing) {
      // 変換前のかなが増えた分だけ打ったことにする（ローマ字入力の途中の英字は、かなになったときに数える）
      // フリック入力の濁点・小さい字は、最後の字の置き換えとして来るので、それも数える（compositionDelta）
      const h = hiraOnly(kb.value);
      feedString(K.compositionDelta(compDone, h));
      compDone = h;
      return;
    }
    const v = kb.value;
    kb.value = '';
    feedString(v);
  });

  document.addEventListener('keydown', (e) => {
    if (mode === 'play') {
      // 日本語入力の変換中のキー（確定の Enter・変換のスペースを含む）は、入力欄の input で受ける
      if (e.isComposing || e.key === 'Process') {
        if (e.target !== kb) imeHint();
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); pause(); return; }
      if (e.key === 'Enter') { e.preventDefault(); useBurst(); return; }
      if (e.key === 'Tab' || (e.key === 'Backspace' && !kb.value)) { e.preventDefault(); releaseTarget(); return; }
      // 入力欄にフォーカスがあるときは、文字は input のほうで受ける（二重に数えない）
      if (e.target === kb) return;
      if (e.key === ' ') { e.preventDefault(); hide(); return; }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        feedString(e.key);
        focusKb();
      }
      return;
    }
    if (mode === 'pause' && e.key === 'Escape') { e.preventDefault(); resume(); }
  });
  let imeHintAt = 0;
  function imeHint() {
    const now = performance.now();
    if (now - imeHintAt < 4000) return;
    imeHintAt = now;
    hint('日本語入力のままでも打てるよう、入力欄に切り替えた');
    focusKb();
  }

  // ゲーム画面に触れたら入力欄に戻す（スマホでは画面のキーボードが出る）
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (mode === 'play') focusKb();
  });
  // 押しても入力欄のフォーカスを奪わないボタン（押した瞬間に動く。キーボードで押したときは click で動く）
  function holdFocusButton(el, act) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      act();
    });
    el.addEventListener('click', (e) => { if (e.detail === 0) act(); });
  }
  holdFocusButton($('btnHide'), hide);
  holdFocusButton($('btnBurst'), useBurst);
  $('btnKb').addEventListener('click', focusKb);

  // ---- ボタン ------------------------------------------------------------------------
  document.querySelectorAll('.hero-card').forEach((b) => b.addEventListener('click', () => {
    save.hero = R.HEROES[b.dataset.hero] ? b.dataset.hero : 'momiji';
    writeStore();
    S.play('select');
    renderTitle();
  }));
  document.querySelectorAll('.chip[data-diff]').forEach((b) => b.addEventListener('click', () => {
    save.diff = R.DIFFS[b.dataset.diff] ? b.dataset.diff : 'normal';
    writeStore();
    S.play('select');
    renderTitle();
  }));
  $('btnStart').addEventListener('click', () => startStage(pickedStage));
  $('btnHowto').addEventListener('click', () => { showOnly('howto'); $('btnHowtoBack').focus({ preventScroll: true }); });
  $('btnHowtoBack').addEventListener('click', toTitle);
  $('btnPause').addEventListener('click', () => (mode === 'play' ? pause() : resume()));
  $('btnResume').addEventListener('click', resume);
  $('btnRetryPause').addEventListener('click', () => startStage(G.stage));
  $('btnQuit').addEventListener('click', toTitle);
  $('btnNext').addEventListener('click', () => startStage(Math.min(R.STAGES.length, G.stage + 1)));
  $('btnRetry').addEventListener('click', () => startStage(G.stage));
  $('btnResTitle').addEventListener('click', toTitle);
  const muteBtn = $('btnMute');
  function renderMute() {
    muteBtn.textContent = save.muted ? '音なし' : '音あり';
    muteBtn.setAttribute('aria-pressed', String(save.muted));
    muteBtn.setAttribute('aria-label', save.muted ? '音を出す' : '音を消す');
  }
  muteBtn.addEventListener('click', () => {
    save.muted = !save.muted;
    S.setMuted(save.muted);
    writeStore();
    renderMute();
    focusKb();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

  // ---- 動かす ----------------------------------------------------------------------
  function loop(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (mode === 'play' && G) update(dt);
    draw();
    updateReloadBar();
    requestAnimationFrame(loop);
  }

  renderMute();
  setHeroHud();
  fitApp();
  toTitle();
  last = performance.now();
  requestAnimationFrame(loop);
})();
