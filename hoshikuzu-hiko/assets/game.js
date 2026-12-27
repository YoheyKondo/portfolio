// 星屑飛行: 横スクロールのシューティング。
// 画面は 320x180 の Canvas に描き、CSS で拡大する（ドット絵をくっきり見せるため、描画側では拡大しない）。
// 更新は 1/60 秒の固定刻み。requestAnimationFrame の間隔そのままで動かすと、
// 120Hz の画面で敵や弾が倍速になり、遅い端末では当たり判定をすり抜けるため。
(function () {
  'use strict';

  var S = window.HOSHIKUZU_SPRITES;
  var W = 320, H = 180, STEP = 1 / 60;
  var STORE_KEY = 'hoshikuzu-hiko:v1';
  var MAX_POWER = 4, MAX_STOCK = 5;
  var FIRST_EXTEND = 20000, NEXT_EXTEND = 30000;
  var FIRST_BOSS = 70, BOSS_INTERVAL = 90;

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');

  var $ = function (id) { return document.getElementById(id); };
  var stage = $('stage');
  var canvas = $('screen');
  var ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  var ui = {
    score: $('hud-score'), hi: $('hud-hi'), lives: $('hud-lives'), power: $('hud-power'),
    lifeIcon: $('hud-life-icon'), warn: $('warn'), status: $('status'),
    ovTitle: $('ov-title'), ovPause: $('ov-pause'), ovOver: $('ov-over'),
    titleHi: $('title-hi'), overScore: $('over-score'), overNew: $('over-new'),
    start: $('btn-start'), resume: $('btn-resume'), quit: $('btn-quit'), retry: $('btn-retry'),
    pause: $('btn-pause'), sound: $('btn-sound'), full: $('btn-full')
  };

  // ---------- ドット絵を Canvas に焼く ----------

  function bake(rows, solid) {
    var c = document.createElement('canvas');
    c.width = rows[0].length;
    c.height = rows.length;
    var g = c.getContext('2d');
    for (var y = 0; y < rows.length; y++) {
      for (var x = 0; x < rows[y].length; x++) {
        var ch = rows[y][x];
        if (ch === '.') continue;
        g.fillStyle = solid || S.PALETTE[ch];
        g.fillRect(x, y, 1, 1);
      }
    }
    return c;
  }
  function pair(rows) { return { n: bake(rows), f: bake(rows, '#ffffff') }; }

  var IMG = {
    player: pair(S.PLAYER),
    saucer: S.SAUCER.map(pair),
    turret: S.TURRET.map(pair),
    dasher: pair(S.DASHER),
    rock: pair(S.ROCK),
    rockSmall: pair(S.ROCK_SMALL),
    boss: pair(S.BOSS),
    power: pair(S.POWER),
    ebullet: pair(S.ENEMY_BULLET),
    planet: bake(S.PLANET)
  };

  // ---------- 保存（ハイスコアと音の設定だけ） ----------

  function loadStore() {
    var def = { hi: 0, sound: true };
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return def;
      var v = JSON.parse(raw);
      if (!v || typeof v !== 'object') return def;
      return {
        hi: typeof v.hi === 'number' && isFinite(v.hi) && v.hi >= 0 && v.hi < 1e9 ? Math.floor(v.hi) : 0,
        sound: typeof v.sound === 'boolean' ? v.sound : true
      };
    } catch (e) {
      return def;
    }
  }
  function saveStore() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ hi: store.hi, sound: store.sound })); } catch (e) { /* 保存できなくても遊べる */ }
  }
  var store = loadStore();

  // ---------- 効果音（Web Audio で合成。音声ファイルは持たない） ----------

  var audio = { ctx: null, master: null, shotCount: 0 };

  function ensureAudio() {
    if (!audio.ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        audio.ctx = new AC();
        audio.master = audio.ctx.createGain();
        audio.master.gain.value = 0.22;
        audio.master.connect(audio.ctx.destination);
      } catch (e) {
        audio.ctx = null;
        return;
      }
    }
    if (audio.ctx.state === 'suspended') audio.ctx.resume();
  }

  function tone(type, f0, f1, dur, vol, delay) {
    if (!store.sound || !audio.ctx) return;
    var t = audio.ctx.currentTime + (delay || 0);
    var o = audio.ctx.createOscillator();
    var g = audio.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(audio.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  var noiseBuf = null;
  function noise(dur, vol, cut0, cut1) {
    if (!store.sound || !audio.ctx) return;
    var ac = audio.ctx;
    if (!noiseBuf) {
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var t = ac.currentTime;
    var src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    var f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cut0, t);
    f.frequency.exponentialRampToValueAtTime(cut1, t + dur);
    var g = ac.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(audio.master);
    src.start(t); src.stop(t + dur + 0.02);
  }

  var sfx = {
    // 連射のたびに鳴らすとうるさいので 2 発に 1 回
    shot: function () { if (audio.shotCount++ % 2 === 0) tone('square', 1100, 700, 0.035, 0.04); },
    hit: function () { tone('square', 260, 180, 0.04, 0.05); },
    boom: function () { noise(0.3, 0.45, 2400, 180); },
    bigBoom: function () { noise(1.1, 0.7, 1800, 60); tone('sawtooth', 160, 40, 0.9, 0.18); },
    power: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone('square', f, f, 0.07, 0.07, i * 0.06); }); },
    extend: function () { [784, 988, 1175, 1568].forEach(function (f, i) { tone('triangle', f, f, 0.12, 0.12, i * 0.09); }); },
    die: function () { tone('sawtooth', 700, 50, 0.7, 0.2); noise(0.6, 0.5, 3000, 100); },
    warn: function () { for (var i = 0; i < 4; i++) { tone('square', 440, 440, 0.18, 0.08, i * 0.5); tone('square', 330, 330, 0.18, 0.08, i * 0.5 + 0.25); } }
  };

  // ---------- 入力 ----------

  var keys = {};
  var drag = { id: null, x: 0, y: 0, dx: 0, dy: 0 };
  var KEYMAP = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right'
  };

  window.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return; // Ctrl+F（検索）などブラウザの操作と重ねない
    var onButton = e.target && e.target.tagName === 'BUTTON';
    var dir = KEYMAP[e.code];
    if (dir) {
      keys[dir] = true;
      if (state === 'play') e.preventDefault();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter') {
      if (onButton) return; // フォーカス中のボタンの押下に任せる（二重に動かないように）
      if (state === 'title' || (state === 'over' && overReady())) { e.preventDefault(); startGame(); }
      else if (state === 'pause') { e.preventDefault(); resume(); }
      else if (state === 'play') e.preventDefault();
      return;
    }
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state === 'play') pause();
      else if (state === 'pause' && e.code === 'KeyP') resume();
      return;
    }
    if (e.code === 'KeyM') toggleSound();
    if (e.code === 'KeyF') toggleFull();
  });
  window.addEventListener('keyup', function (e) {
    var dir = KEYMAP[e.code];
    if (dir) keys[dir] = false;
  });

  // スマホは画面をなぞった分だけ自機を動かす。指の位置へ瞬間移動させると、指で自機が隠れて見えないため
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'play' || drag.id !== null) return;
    drag.id = e.pointerId;
    drag.x = e.clientX;
    drag.y = e.clientY;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 古いブラウザ */ }
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (e.pointerId !== drag.id) return;
    var scale = W / canvas.getBoundingClientRect().width;
    drag.dx += (e.clientX - drag.x) * scale;
    drag.dy += (e.clientY - drag.y) * scale;
    drag.x = e.clientX;
    drag.y = e.clientY;
    e.preventDefault();
  });
  function endDrag(e) { if (e.pointerId === drag.id) drag.id = null; }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);
  // 指を離した通知が届かなかったときに、次のタッチを受け付けなくならないよう、場面が変わるたびに捨てる
  function resetInput() {
    keys = {};
    drag.id = null;
    drag.dx = drag.dy = 0;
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
    var TAPPABLE = 'button, a, input, label, select, textarea';
    var viewport = document.querySelector('meta[name="viewport"]');
    var viewportBase = viewport ? viewport.content : '';
    var fixing = 0;
    function resetZoom() {
      var vv = window.visualViewport;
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
      var t = e.target instanceof Element ? e.target : null;
      if (t && t.closest(TAPPABLE) && !t.closest('[data-act]')) return;
      e.preventDefault();
    }
    areas.forEach(function (el) {
      ['touchstart', 'touchmove', 'touchend'].forEach(function (type) { el.addEventListener(type, stopTouch, { passive: false }); });
      el.addEventListener('pointerdown', resetZoom);
    });
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (type) {
      zone.addEventListener(type, function (e) { if (isPlaying()) e.preventDefault(); }, { passive: false });
    });
    var lastTouchEnd = 0;
    zone.addEventListener('touchend', function (e) {
      var now = performance.now();
      var quick = now - lastTouchEnd < 350;
      lastTouchEnd = now;
      if (!quick || !e.cancelable || !isPlaying()) return;
      var t = e.target instanceof Element ? e.target : null;
      if (t && t.closest(TAPPABLE)) return;
      e.preventDefault();
    }, { passive: false });
    if (keepScale && window.visualViewport) {
      window.visualViewport.addEventListener('resize', function () { if (isPlaying()) resetZoom(); });
    }
  }
  guardZoom([canvas], stage, function () { return state === 'play'; }, false);

  // ---------- 状態 ----------

  var state = 'title'; // title / play / pause / over
  var g = null;
  var overShownAt = 0;
  function overReady() { return performance.now() - overShownAt > 700; }

  function newGame() {
    return {
      t: 0, score: 0, stock: 2, power: 1, nextExtend: FIRST_EXTEND,
      p: { x: 44, y: H / 2, w: 16, h: 10, alive: true, inv: 2, respawn: 0, fireT: 0, anim: 0 },
      shots: [], enemies: [], ebullets: [], items: [], parts: [], pops: [],
      spawnT: 1.2, bossNext: FIRST_BOSS, warnT: 0, boss: null, loop: 0,
      shake: 0, flash: 0, overT: 0, newHi: false
    };
  }

  // 難しさ。時間と、倒した母艦の数で上がる
  function diff() { return g.t / 25 + g.loop * 1.5; }

  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function overlap(a, b, inset) {
    var i = inset || 0;
    return Math.abs(a.x - b.x) * 2 < a.w + b.w - i && Math.abs(a.y - b.y) * 2 < a.h + b.h - i;
  }

  // ---------- 敵の出現 ----------

  function enemy(type, x, y, img, hp, score, extra) {
    var e = { type: type, x: x, y: y, w: img[0] ? img[0].n.width : img.n.width, h: img[0] ? img[0].n.height : img.n.height,
      img: img, hp: hp, score: score, t: 0, flash: 0, form: null };
    for (var k in extra) e[k] = extra[k];
    g.enemies.push(e);
    return e;
  }

  function waveLine() {
    var d = diff();
    var y0 = rand(30, H - 30);
    var form = { total: 5, killed: 0 };
    for (var i = 0; i < 5; i++) {
      enemy('saucer', W + 10 + i * 17, y0, IMG.saucer, 1, 100,
        { baseY: y0, amp: 18, freq: 3, phase: i * 0.55, speed: 58 + d * 4, form: form });
    }
  }
  function waveVee() {
    var d = diff();
    var y0 = rand(50, H - 50);
    var form = { total: 5, killed: 0 };
    for (var k = -2; k <= 2; k++) {
      enemy('saucer', W + 10 + Math.abs(k) * 14, y0 + k * 14, IMG.saucer, 1, 100,
        { baseY: y0 + k * 14, amp: 5, freq: 2, phase: 0, speed: 72 + d * 4, form: form });
    }
  }
  function waveTurrets() {
    var d = diff();
    var ys = d > 1.6 ? [rand(28, 60), rand(H - 60, H - 28)] : [rand(30, H - 30)];
    ys.forEach(function (y) {
      enemy('turret', W + 12, y, IMG.turret, 3 + Math.floor(d / 3), 300,
        { stopX: W - rand(30, 70), hold: 4.5, fireT: 0.8, interval: Math.max(0.8, 1.8 - d * 0.1), baseY: y });
    });
  }
  function waveDashers() {
    var n = diff() > 3 ? 4 : 3;
    for (var i = 0; i < n; i++) {
      enemy('dasher', W + 10, rand(20, H - 20), IMG.dasher, 2, 200,
        { wait: i * 0.45, phase: 'enter', vx: 0, vy: 0 });
    }
  }
  function waveRock() {
    var y = rand(30, H - 30);
    enemy('rock', W + 12, y, IMG.rock, 8 + Math.floor(diff()), 500,
      { vx: -rand(26, 38), vy: rand(-8, 8) });
  }

  function spawnWave() {
    var d = diff();
    var table = [
      [4, waveLine],
      [d > 0.8 ? 3 : 1, waveVee],
      [d > 0.5 ? 2.5 : 0, waveTurrets],
      [d > 1 ? 2.5 : 0, waveDashers],
      [1.5, waveRock]
    ];
    var sum = table.reduce(function (s, t) { return s + t[0]; }, 0);
    var r = Math.random() * sum;
    for (var i = 0; i < table.length; i++) {
      r -= table[i][0];
      if (r <= 0) { table[i][1](); return; }
    }
    waveLine();
  }

  function spawnBoss() {
    var hp = 320 + g.loop * 160;
    g.boss = enemy('boss', W + 34, H / 2, IMG.boss, hp, 5000 * (g.loop + 1),
      { maxHp: hp, phase: 'enter', atk: 0, atkT: 2 });
    g.boss.w -= 6; g.boss.h -= 6; // 楕円の角に当たって理不尽に感じないよう、判定を少し小さく
  }

  // ---------- 弾 ----------

  function aimAt(x, y, speed, spread) {
    var a = Math.atan2(g.p.y - y, g.p.x - x) + (spread || 0);
    g.ebullets.push({ x: x, y: y, w: 3, h: 3, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed });
  }
  function bulletSpeed() { return Math.min(140, 72 + diff() * 8); }

  function fire() {
    var p = g.p, x = p.x + 8, y = p.y;
    var add = function (dy, vy) { g.shots.push({ x: x, y: y + dy, w: 8, h: 3, vx: 300, vy: vy }); };
    if (g.power === 1) add(0, 0);
    else { add(-3, 0); add(3, 0); }
    if (g.power >= 3) { add(-2, -70); add(2, 70); }
    sfx.shot();
  }

  // ---------- 演出 ----------

  function explode(x, y, n, colors, speed) {
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2;
      var s = Math.random() * speed;
      g.parts.push({ x: x, y: y, vx: Math.cos(a) * s - 20, vy: Math.sin(a) * s,
        life: rand(0.3, 0.8), color: colors[i % colors.length], size: Math.random() < 0.3 ? 2 : 1 });
    }
  }
  function popup(text, x, y, color) { g.pops.push({ text: text, x: x, y: y, life: 0.9, color: color || '#ffe14d' }); }
  function shake(v) { if (!(reduceMotion && reduceMotion.matches)) g.shake = Math.max(g.shake, v); }
  function flash(v) { if (!(reduceMotion && reduceMotion.matches)) g.flash = Math.max(g.flash, v); }

  function addScore(n) {
    g.score += n;
    if (g.score >= g.nextExtend) {
      g.nextExtend += NEXT_EXTEND;
      if (g.stock < MAX_STOCK) {
        g.stock++;
        popup('1UP', g.p.x, g.p.y - 10, '#5ef2ff');
        sfx.extend();
      }
    }
  }

  function dropPower(x, y) { g.items.push({ x: x, y: y, w: 11, h: 11, t: 0, baseY: y }); }

  // ---------- 撃破・被弾 ----------

  function killEnemy(e) {
    e.dead = true;
    addScore(e.score);
    var big = e.type === 'rock' || e.type === 'turret';
    explode(e.x, e.y, big ? 26 : 14, ['#ffe14d', '#ff9b3d', '#ff4d5e', '#ffffff'], big ? 70 : 55);
    if (e.score >= 300) popup(String(e.score), e.x, e.y - 6);
    sfx.boom();
    if (e.form) {
      e.form.killed++;
      // 編隊を全部落としたらパワーアップ（取りこぼしたら出ない）
      if (e.form.killed === e.form.total) dropPower(e.x, e.y);
    } else if (e.type === 'rock') {
      [-1, 1].forEach(function (s) {
        enemy('rockSmall', e.x, e.y + s * 4, IMG.rockSmall, 2, 100, { vx: -rand(45, 60), vy: s * rand(25, 40) });
      });
      if (Math.random() < 0.3) dropPower(e.x, e.y);
    } else if (e.type === 'turret' && Math.random() < 0.15) {
      dropPower(e.x, e.y);
    }
  }

  function killBoss(b) {
    b.dead = true;
    addScore(b.score);
    popup(String(b.score), b.x - 10, b.y - 20);
    for (var i = 0; i < 6; i++) {
      explode(b.x + rand(-22, 22), b.y + rand(-12, 12), 24, ['#ffe14d', '#ff9b3d', '#ff4d5e', '#ffffff', '#9aa3b8'], 90);
    }
    sfx.bigBoom();
    shake(6); flash(0.5);
    g.ebullets.length = 0;
    dropPower(b.x - 10, b.y - 10);
    dropPower(b.x - 10, b.y + 10);
    g.boss = null;
    g.loop++;
    g.bossNext = g.t + BOSS_INTERVAL;
    g.spawnT = 2.5;
    announce('母艦を撃破しました');
  }

  function killPlayer() {
    var p = g.p;
    p.alive = false;
    explode(p.x, p.y, 40, ['#5ef2ff', '#2a6df4', '#ffffff', '#ffe14d'], 90);
    sfx.die();
    shake(5); flash(0.35);
    g.power = Math.max(1, g.power - 1);
    if (g.stock === 0) {
      g.overT = 1.6;
    } else {
      g.stock--;
      p.respawn = 1.2;
    }
  }

  // ---------- 更新 ----------

  var stars = [];
  var STAR_LAYERS = [
    { n: 40, speed: 8, color: '#2e3858' },
    { n: 26, speed: 22, color: '#7f8bb3' },
    { n: 12, speed: 60, color: '#ffffff' }
  ];
  STAR_LAYERS.forEach(function (L, li) {
    for (var i = 0; i < L.n; i++) stars.push({ x: Math.random() * W, y: Math.random() * H, layer: li });
  });
  var planet = { x: 210, y: 18 };

  function updateBackdrop(dt, speedMul) {
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      s.x -= STAR_LAYERS[s.layer].speed * dt * speedMul;
      if (s.x < 0) { s.x += W; s.y = Math.random() * H; }
    }
    planet.x -= 2.5 * dt * speedMul;
    if (planet.x < -IMG.planet.width) { planet.x = W + 20; planet.y = rand(4, H - IMG.planet.height - 4); }
  }

  function updatePlayer(dt) {
    var p = g.p;
    if (!p.alive) {
      drag.dx = drag.dy = 0; // やられている間になぞった分で、復活した瞬間に飛ばないように
      if (g.overT > 0) return;
      p.respawn -= dt;
      if (p.respawn <= 0) {
        p.alive = true;
        p.x = 44; p.y = H / 2; p.inv = 2.5;
        g.ebullets.length = 0; // 復活の直後に弾が重なっていて即死、を防ぐ
      }
      return;
    }
    var ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    var iy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);
    if (ix && iy) { ix *= 0.7071; iy *= 0.7071; }
    p.x += ix * 115 * dt + drag.dx;
    p.y += iy * 115 * dt + drag.dy;
    drag.dx = 0; drag.dy = 0;
    p.x = clamp(p.x, 10, W - 12);
    p.y = clamp(p.y, 7, H - 7);
    p.inv = Math.max(0, p.inv - dt);
    p.anim += dt;
    p.fireT -= dt;
    if (p.fireT <= 0) {
      p.fireT = g.power >= MAX_POWER ? 0.085 : 0.115;
      fire();
    }
  }

  function updateEnemy(e, dt) {
    var d = diff();
    e.t += dt;
    if (e.flash > 0) e.flash -= dt;
    switch (e.type) {
      case 'saucer':
        e.x -= e.speed * dt;
        e.y = e.baseY + Math.sin(e.t * e.freq + e.phase) * e.amp;
        if (d > 0.8 && e.x < W - 20 && e.x > g.p.x + 40 && Math.random() < Math.min(0.6, (d - 0.6) * 0.12) * dt) aimAt(e.x, e.y, bulletSpeed());
        break;
      case 'turret':
        if (e.x > e.stopX && e.hold > 0) e.x -= 70 * dt;
        else if (e.hold > 0) {
          e.hold -= dt;
          e.fireT -= dt;
          if (e.fireT <= 0) {
            e.fireT = e.interval;
            aimAt(e.x - 7, e.y, bulletSpeed());
            if (d > 4) { aimAt(e.x - 7, e.y, bulletSpeed(), 0.25); aimAt(e.x - 7, e.y, bulletSpeed(), -0.25); }
          }
        } else e.x -= 45 * dt;
        e.y = e.baseY + Math.sin(e.t * 1.5) * 4;
        break;
      case 'dasher':
        if (e.wait > 0) { e.wait -= dt; e.t = 0; break; }
        if (e.phase === 'enter') {
          e.x -= 120 * dt;
          if (e.x < W - 22) { e.phase = 'aim'; e.t = 0; }
        } else if (e.phase === 'aim') {
          if (e.t > 0.5) {
            var a = Math.atan2(g.p.y - e.y, g.p.x - e.x);
            var sp = 170 + d * 10;
            e.vx = Math.cos(a) * sp; e.vy = Math.sin(a) * sp;
            if (e.vx > -60) { e.vx = -60; } // 後ろ向きには突っ込まない
            e.phase = 'dash';
          }
        } else {
          e.x += e.vx * dt; e.y += e.vy * dt;
        }
        break;
      case 'rock':
      case 'rockSmall':
        e.x += e.vx * dt; e.y += e.vy * dt;
        // 符号を反転するだけだと、端の外で生まれた破片が毎コマ反転して端に張り付く
        if (e.y < 8) e.vy = Math.abs(e.vy);
        else if (e.y > H - 8) e.vy = -Math.abs(e.vy);
        break;
      case 'boss':
        updateBoss(e, dt);
        break;
    }
    if (e.x < -40 || e.x > W + 80 || e.y < -40 || e.y > H + 40) e.gone = true;
  }

  function updateBoss(b, dt) {
    if (b.phase === 'enter') {
      b.x -= 28 * dt;
      if (b.x <= W - 60) { b.phase = 'fight'; b.t = 0; }
      return;
    }
    b.y = H / 2 + Math.sin(b.t * 0.7) * 44;
    b.atkT -= dt;
    if (b.atkT > 0) return;
    var d = diff();
    b.atkT = Math.max(0.9, 1.9 - d * 0.07);
    var kind = b.atk++ % 3;
    var cx = b.x - 16, cy = b.y;
    if (kind === 0) {
      var n = 7 + g.loop * 2;
      for (var i = 0; i < n; i++) {
        var a = Math.PI + (i / (n - 1) - 0.5) * 1.3;
        g.ebullets.push({ x: cx, y: cy, w: 3, h: 3, vx: Math.cos(a) * 70, vy: Math.sin(a) * 70 });
      }
    } else if (kind === 1) {
      [[-4, -12], [10, -12], [-4, 12], [10, 12]].forEach(function (o) { aimAt(b.x + o[0], b.y + o[1], bulletSpeed()); });
    } else {
      for (var k = 0; k < 3; k++) {
        enemy('saucer', b.x - 10, b.y + (k - 1) * 14, IMG.saucer, 1, 100,
          { baseY: b.y + (k - 1) * 14, amp: 12, freq: 3, phase: k, speed: 75 });
      }
    }
  }

  function updateGame(dt) {
    g.t += dt;
    var p = g.p;

    updatePlayer(dt);

    // 母艦の予告 → 出現。予告のあいだと戦闘中は雑魚の編隊を止める
    if (!g.boss && g.warnT <= 0 && g.t >= g.bossNext) {
      g.warnT = 2.6;
      ui.warn.hidden = false;
      announce('警告。巨大母艦が接近しています');
      sfx.warn();
    }
    if (g.warnT > 0) {
      g.warnT -= dt;
      if (g.warnT <= 0) { ui.warn.hidden = true; spawnBoss(); }
    } else if (!g.boss) {
      g.spawnT -= dt;
      if (g.spawnT <= 0) {
        spawnWave();
        g.spawnT = Math.max(0.7, 2.0 - diff() * 0.22) * rand(0.8, 1.2);
      }
    }

    var i, j, e, s, b;
    for (i = 0; i < g.shots.length; i++) {
      s = g.shots[i];
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.x > W + 10 || s.y < -10 || s.y > H + 10) s.gone = true;
    }
    for (i = 0; i < g.enemies.length; i++) updateEnemy(g.enemies[i], dt);
    for (i = 0; i < g.ebullets.length; i++) {
      b = g.ebullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < -8 || b.x > W + 8 || b.y < -8 || b.y > H + 8) b.gone = true;
    }
    for (i = 0; i < g.items.length; i++) {
      var it = g.items[i];
      it.t += dt;
      it.x -= 28 * dt;
      it.y = it.baseY + Math.sin(it.t * 3) * 6;
      if (it.x < -10) it.gone = true;
    }

    // 自機の弾 × 敵
    for (i = 0; i < g.shots.length; i++) {
      s = g.shots[i];
      if (s.gone) continue;
      for (j = 0; j < g.enemies.length; j++) {
        e = g.enemies[j];
        if (e.dead || e.gone || e.wait > 0 || e.x > W + 4) continue;
        if (!overlap(s, e)) continue;
        s.gone = true;
        e.hp--;
        e.flash = 0.06;
        if (e.hp <= 0) {
          if (e.type === 'boss') killBoss(e); else killEnemy(e);
        } else {
          sfx.hit();
          explode(s.x + 4, s.y, 2, ['#ffffff', '#ffe14d'], 30);
        }
        break;
      }
    }

    // 敵・敵弾・アイテム × 自機。当たり判定は機体の中心の小さな四角だけ（見た目より小さいほうが理不尽に感じない）
    if (p.alive) {
      var core = { x: p.x + 1, y: p.y, w: 6, h: 4 };
      var hit = false;
      if (p.inv <= 0) {
        for (i = 0; i < g.ebullets.length && !hit; i++) if (!g.ebullets[i].gone && overlap(core, g.ebullets[i])) hit = true;
        for (i = 0; i < g.enemies.length && !hit; i++) {
          e = g.enemies[i];
          if (!e.dead && !e.gone && !(e.wait > 0) && overlap(core, e, 4)) hit = true;
        }
      }
      if (hit) killPlayer();
      var body = { x: p.x, y: p.y, w: 18, h: 14 };
      for (i = 0; i < g.items.length; i++) {
        var item = g.items[i];
        if (item.gone || !overlap(body, item)) continue;
        item.gone = true;
        if (g.power < MAX_POWER) {
          g.power++;
          popup(g.power === MAX_POWER ? 'MAX' : 'UP', p.x, p.y - 10, '#5ef2ff');
        } else {
          addScore(1000);
          popup('1000', p.x, p.y - 10);
        }
        sfx.power();
      }
    }

    for (i = 0; i < g.parts.length; i++) {
      var pt = g.parts[i];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      pt.vx *= 0.97; pt.vy *= 0.97;
      pt.life -= dt;
    }
    for (i = 0; i < g.pops.length; i++) { g.pops[i].y -= 14 * dt; g.pops[i].life -= dt; }

    g.shots = g.shots.filter(alive);
    g.enemies = g.enemies.filter(function (x) { return !x.dead && !x.gone; });
    if (g.boss && (g.boss.dead || g.boss.gone)) g.boss = null;
    g.ebullets = g.ebullets.filter(alive);
    g.items = g.items.filter(alive);
    g.parts = g.parts.filter(function (x) { return x.life > 0; });
    g.pops = g.pops.filter(function (x) { return x.life > 0; });

    g.shake = Math.max(0, g.shake - dt * 12);
    g.flash = Math.max(0, g.flash - dt * 2);

    if (g.overT > 0) {
      g.overT -= dt;
      if (g.overT <= 0) gameOver();
    }
  }
  function alive(x) { return !x.gone; }

  // パーティクルと得点表示だけを動かす（ゲームオーバー後の余韻）
  function updateAfterglow(dt) {
    for (var i = 0; i < g.parts.length; i++) {
      var pt = g.parts[i];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.life -= dt;
    }
    for (var j = 0; j < g.pops.length; j++) { g.pops[j].y -= 14 * dt; g.pops[j].life -= dt; }
    g.parts = g.parts.filter(function (x) { return x.life > 0; });
    g.pops = g.pops.filter(function (x) { return x.life > 0; });
    g.shake = Math.max(0, g.shake - dt * 12);
    g.flash = Math.max(0, g.flash - dt * 2);
  }

  // ---------- 描画 ----------

  function drawSprite(pairImg, x, y, white) {
    var img = white ? pairImg.f : pairImg.n;
    ctx.drawImage(img, Math.round(x - img.width / 2), Math.round(y - img.height / 2));
  }

  function drawText(str, x, y, color) {
    var cw = 4;
    var left = Math.round(x - (str.length * cw - 1) / 2);
    ctx.fillStyle = color;
    for (var i = 0; i < str.length; i++) {
      var glyph = S.FONT[str[i]];
      if (!glyph) continue;
      for (var gy = 0; gy < 5; gy++) {
        for (var gx = 0; gx < 3; gx++) {
          if (glyph[gy][gx] === '#') ctx.fillRect(left + i * cw + gx, Math.round(y) + gy, 1, 1);
        }
      }
    }
  }

  function render(time) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = S.PALETTE.k;
    ctx.fillRect(0, 0, W, H);

    if (g && g.shake > 0) ctx.translate(Math.round(rand(-g.shake, g.shake)), Math.round(rand(-g.shake, g.shake)));

    ctx.drawImage(IMG.planet, Math.round(planet.x), Math.round(planet.y));
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      ctx.fillStyle = STAR_LAYERS[s.layer].color;
      ctx.fillRect(Math.round(s.x), Math.round(s.y), s.layer === 2 ? 2 : 1, 1);
    }

    if (!g) return;

    var frame = Math.floor(time / 180) % 2;

    g.items.forEach(function (it) { drawSprite(IMG.power, it.x, it.y, Math.floor(it.t * 6) % 4 === 0); });

    g.enemies.forEach(function (e) {
      if (e.wait > 0) return;
      var white = e.flash > 0;
      if (e.type === 'dasher' && e.phase === 'aim' && Math.floor(e.t * 16) % 2 === 0) white = true;
      var im = e.img[0] ? e.img[frame] : e.img;
      drawSprite(im, e.x, e.y, white);
    });

    var p = g.p;
    if (p.alive && !(p.inv > 0 && Math.floor(p.inv * 15) % 2 === 0)) {
      // 噴射の炎（2 コマ）
      var fl = Math.floor(p.anim * 20) % 2;
      ctx.fillStyle = S.PALETTE.o;
      ctx.fillRect(Math.round(p.x - 8 - 3 - fl), Math.round(p.y - 1), 3 + fl, 2);
      ctx.fillStyle = S.PALETTE.y;
      ctx.fillRect(Math.round(p.x - 8 - 2), Math.round(p.y - 1), 2, 2);
      drawSprite(IMG.player, p.x, p.y, false);
    }

    g.shots.forEach(function (s2) {
      ctx.fillStyle = S.PALETTE.c;
      ctx.fillRect(Math.round(s2.x - 4), Math.round(s2.y - 1), 8, 2);
      ctx.fillStyle = S.PALETTE.w;
      ctx.fillRect(Math.round(s2.x + 1), Math.round(s2.y - 1), 3, 2);
    });

    g.ebullets.forEach(function (b) { drawSprite(IMG.ebullet, b.x, b.y, frame === 1); });

    g.parts.forEach(function (pt) {
      ctx.fillStyle = pt.color;
      ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
    });

    g.pops.forEach(function (pp) { drawText(pp.text, pp.x, pp.y, pp.color); });

    if (g.boss && g.boss.phase === 'fight') {
      var bw = 120, ratio = g.boss.hp / g.boss.maxHp;
      ctx.fillStyle = S.PALETTE.e;
      ctx.fillRect(W / 2 - bw / 2, H - 6, bw, 3);
      ctx.fillStyle = S.PALETTE.r;
      ctx.fillRect(W / 2 - bw / 2, H - 6, Math.ceil(bw * ratio), 3);
    }

    if (g.flash > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = 'rgba(255,255,255,' + (g.flash * 0.6).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  // ---------- 画面の文字（HUD） ----------

  var hudCache = {};
  function pad(n) { return String(n).padStart(7, '0'); }
  function setText(el, key, v) {
    if (hudCache[key] === v) return;
    hudCache[key] = v;
    el.textContent = v;
  }
  function updateHud() {
    var score = g ? g.score : 0;
    setText(ui.score, 'score', pad(score));
    setText(ui.hi, 'hi', pad(Math.max(store.hi, score)));
    setText(ui.lives, 'lives', String(g ? g.stock : 2));
    var pw = g ? g.power : 1;
    if (hudCache.power !== pw) {
      hudCache.power = pw;
      var cells = ui.power.children;
      for (var i = 0; i < cells.length; i++) cells[i].classList.toggle('on', i < pw);
      ui.power.setAttribute('aria-label', 'パワー ' + pw + ' / ' + MAX_POWER);
    }
  }

  function announce(text) { ui.status.textContent = text; }

  // ---------- 画面の切り替え ----------

  function showOnly(el) {
    [ui.ovTitle, ui.ovPause, ui.ovOver].forEach(function (o) { o.hidden = o !== el; });
  }

  function startGame() {
    ensureAudio();
    g = newGame();
    resetInput();
    hudCache = {};
    state = 'play';
    showOnly(null);
    ui.warn.hidden = true;
    ui.pause.disabled = false;
    stage.classList.add('playing');
    announce('ゲーム開始');
    // スマホの縦持ちで画面が途中で切れていると遊べないので、見える位置へ寄せる
    var r = stage.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) {
      stage.scrollIntoView({ block: 'nearest', behavior: reduceMotion && reduceMotion.matches ? 'auto' : 'smooth' });
    }
    canvas.focus({ preventScroll: true });
  }

  function pause() {
    if (state !== 'play') return;
    state = 'pause';
    resetInput();
    showOnly(ui.ovPause);
    ui.resume.focus({ preventScroll: true });
    announce('一時停止中');
  }

  function resume() {
    if (state !== 'pause') return;
    ensureAudio();
    resetInput();
    state = 'play';
    showOnly(null);
    canvas.focus({ preventScroll: true });
    announce('再開');
  }

  function toTitle(initial) {
    // 途中でやめても、そこまでの得点がハイスコアなら残す
    if (g && g.score > store.hi) { store.hi = g.score; saveStore(); }
    state = 'title';
    g = null;
    hudCache = {};
    ui.warn.hidden = true;
    ui.pause.disabled = true;
    stage.classList.remove('playing');
    ui.titleHi.textContent = pad(store.hi);
    showOnly(ui.ovTitle);
    // 開いた直後にフォーカスを奪うと、読み上げが見出しより先にボタンへ飛ぶので、やめたときだけ移す
    if (!initial) ui.start.focus({ preventScroll: true });
  }

  function gameOver() {
    state = 'over';
    ui.pause.disabled = true;
    ui.warn.hidden = true;
    stage.classList.remove('playing');
    g.newHi = g.score > store.hi;
    if (g.newHi) { store.hi = g.score; saveStore(); }
    ui.overScore.textContent = pad(g.score);
    ui.overNew.hidden = !g.newHi;
    showOnly(ui.ovOver);
    overShownAt = performance.now();
    ui.retry.focus({ preventScroll: true });
    announce('ゲームオーバー。スコア ' + g.score + ' 点' + (g.newHi ? '。ハイスコア更新' : ''));
  }

  function toggleSound() {
    store.sound = !store.sound;
    saveStore();
    if (store.sound) ensureAudio();
    renderSoundButton();
  }
  function renderSoundButton() {
    ui.sound.setAttribute('aria-pressed', store.sound ? 'true' : 'false');
    ui.sound.querySelector('b').textContent = store.sound ? 'オン' : 'オフ';
  }

  ui.start.addEventListener('click', startGame);
  ui.retry.addEventListener('click', function () { if (overReady()) startGame(); });
  ui.resume.addEventListener('click', resume);
  ui.quit.addEventListener('click', function () { toTitle(false); });
  ui.pause.addEventListener('click', function () { if (state === 'play') pause(); else if (state === 'pause') resume(); });
  ui.sound.addEventListener('click', toggleSound);

  // 全画面。画面だけでなく操作パネルごと全画面にする。キーボードのないスマホで一時停止できなくならないように。
  // iPhone の Safari は要素の全画面（Fullscreen API）に対応しないので、そのときは筐体を画面いっぱいに固定する（.is-full）。
  // アドレスバーまでは消せないため、ホーム画面に追加して開いたとき（manifest.json）に、ブラウザの枠のない全画面になる
  var fsTarget = $('bezel');
  var fullLabel = ui.full.querySelector('.full-label');
  function nativeFull() { return document.fullscreenElement || document.webkitFullscreenElement; }
  function syncFull() {
    var on = !!nativeFull() || fsTarget.classList.contains('is-full');
    fullLabel.textContent = on ? '全画面を終える' : '全画面';
  }
  function setPseudoFull(on) {
    fsTarget.classList.toggle('is-full', on);
    document.documentElement.classList.toggle('is-full', on);
    syncFull();
  }
  ui.full.addEventListener('click', toggleFull);
  document.addEventListener('fullscreenchange', syncFull);
  document.addEventListener('webkitfullscreenchange', syncFull);
  function toggleFull() {
    if (fsTarget.classList.contains('is-full')) { setPseudoFull(false); return; }
    if (nativeFull()) {
      var r0 = (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      if (r0 && r0.catch) r0.catch(function () { /* 失敗したらそのまま */ });
      return;
    }
    var req = fsTarget.requestFullscreen || fsTarget.webkitRequestFullscreen;
    if (!req) { setPseudoFull(true); return; }
    var r;
    try { r = req.call(fsTarget); } catch (err) { setPseudoFull(true); return; }
    if (r && r.catch) r.catch(function () { setPseudoFull(true); }); // 断られたら画面いっぱいの表示で代える
  }

  // 別のタブやアプリに移ったら止める（戻ったときに知らない間にやられていないように）
  document.addEventListener('visibilitychange', function () { if (document.hidden) pause(); });
  window.addEventListener('blur', function () { pause(); });

  // 操作説明の欄の小さなドット絵
  Array.prototype.forEach.call(document.querySelectorAll('canvas[data-sprite]'), function (c) {
    var rows = S[c.getAttribute('data-sprite')];
    if (!rows) return;
    if (typeof rows[0] !== 'string') rows = rows[0];
    var img = bake(rows);
    c.width = img.width;
    c.height = img.height;
    var cx = c.getContext('2d');
    cx.imageSmoothingEnabled = false;
    cx.drawImage(img, 0, 0);
  });
  ui.lifeIcon.src = IMG.player.n.toDataURL();

  // ---------- ループ ----------

  var last = performance.now();
  var acc = 0;
  function loop(now) {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= STEP) {
      if (state === 'play') { updateBackdrop(STEP, 1); updateGame(STEP); }
      else if (state === 'title') updateBackdrop(STEP, 1);
      else if (state === 'over') { updateBackdrop(STEP, 0.4); updateAfterglow(STEP); }
      acc -= STEP;
    }
    render(now);
    updateHud();
    requestAnimationFrame(loop);
  }

  renderSoundButton();
  toTitle(true);
  requestAnimationFrame(loop);
})();
