/* ウゴキの動作確認用のデモ。素材がまだないので、図形で描いた仮のキャラを部位ごとのレイヤーに分けて使う。
   本番の素材と同じく「全部位を同じ大きさのキャンバス（400×600）に描き、読み込み時に余白を切り詰める」流れを通す。 */
(function () {
  'use strict';
  const U = window.Ugoki;
  const SHEET = [400, 600];
  const C = {
    line: '#2a2320', skin: '#f4dccb', cheek: '#eaa48f', hair: '#2d315e', hairHi: '#4a5190', hairDark: '#1d2044',
    coat: '#2f5d62', coatDark: '#234548', coatHi: '#3f777c', scarf: '#d0482e', scarfDark: '#a63622', boot: '#4a3226',
    leg: '#3a3446', eye: '#2a2320', eyeHi: '#ffffff', iris: '#4a6fa5', button: '#e3b558',
  };

  // --- 仮のキャラの部位（素材のキャンバスの座標で描く） ----------------------------------

  function shape(g, fill, build, stroke) {
    g.beginPath();
    build(g);
    g.fillStyle = fill;
    g.fill();
    if (stroke !== false) { g.lineWidth = 2.2; g.lineJoin = 'round'; g.strokeStyle = C.line; g.stroke(); }
  }

  // 根元 (x, y) から下へ垂れる房。w は根元の幅、len は長さ、bend は先の横へのずれ
  function lock(g, x, y, w, len, bend, fill) {
    shape(g, fill || C.hair, (p) => {
      p.moveTo(x - w / 2, y);
      p.quadraticCurveTo(x - w / 2 + bend * 0.3, y + len * 0.6, x + bend, y + len);
      p.quadraticCurveTo(x + w / 2 + bend * 0.3, y + len * 0.55, x + w / 2, y);
      p.closePath();
    });
    shape(g, C.hairHi, (p) => {
      p.moveTo(x - w * 0.12, y + len * 0.12);
      p.quadraticCurveTo(x - w * 0.05 + bend * 0.2, y + len * 0.45, x + bend * 0.55, y + len * 0.7);
      p.quadraticCurveTo(x + w * 0.08 + bend * 0.2, y + len * 0.4, x + w * 0.1, y + len * 0.12);
      p.closePath();
    }, false);
  }

  const LAYERS = {
    hair_back: (i) => (g) => {
      const xs = [170, 190, 212, 232];
      lock(g, xs[i], 150, 46, 250 + (i % 2) * 22, (i - 1.5) * 9, i % 2 ? C.hair : C.hairDark);
    },
    legs: (g) => {
      [180, 220].forEach((x) => {
        shape(g, C.leg, (p) => { p.rect(x - 13, 470, 26, 92); });
        shape(g, C.boot, (p) => {
          p.moveTo(x - 15, 530); p.lineTo(x + 15, 530); p.lineTo(x + 16, 578);
          p.quadraticCurveTo(x + 24, 580, x + 26, 590); p.lineTo(x - 16, 590); p.closePath();
        });
      });
    },
    coat_hem: (g) => {
      shape(g, C.coat, (p) => {
        p.moveTo(152, 372); p.lineTo(248, 372);
        p.quadraticCurveTo(268, 450, 286, 532);
        p.quadraticCurveTo(200, 552, 114, 532);
        p.quadraticCurveTo(132, 450, 152, 372); p.closePath();
      });
      shape(g, C.coatDark, (p) => { p.moveTo(200, 380); p.lineTo(204, 545); p.lineTo(196, 545); p.closePath(); }, false);
      shape(g, C.coatHi, (p) => { p.moveTo(160, 390); p.quadraticCurveTo(150, 460, 134, 522); p.lineTo(146, 524); p.quadraticCurveTo(160, 460, 168, 392); p.closePath(); }, false);
    },
    body: (g) => {
      shape(g, C.skin, (p) => { p.rect(188, 222, 24, 44); });
      shape(g, C.coat, (p) => {
        p.moveTo(162, 256); p.quadraticCurveTo(200, 246, 238, 256);
        p.quadraticCurveTo(256, 262, 254, 296); p.lineTo(250, 388); p.lineTo(150, 388);
        p.lineTo(146, 296); p.quadraticCurveTo(144, 262, 162, 256); p.closePath();
      });
      shape(g, C.coatDark, (p) => { p.rect(150, 372, 100, 14); });
      [300, 330, 360].forEach((y) => shape(g, C.button, (p) => { p.arc(208, y, 4, 0, Math.PI * 2); }, false));
    },
    arm: (side) => (g) => {
      const x = side < 0 ? 150 : 250;
      shape(g, C.coat, (p) => {
        p.moveTo(x - side * 6, 254); p.quadraticCurveTo(x + side * 16, 260, x + side * 15, 300);
        p.lineTo(x + side * 13, 372); p.lineTo(x - side * 9, 374); p.lineTo(x - side * 10, 290);
        p.quadraticCurveTo(x - side * 10, 262, x - side * 6, 254); p.closePath();
      });
      shape(g, C.skin, (p) => { p.arc(x + side * 2, 384, 11, 0, Math.PI * 2); });
    },
    scarf: (g) => {
      shape(g, C.scarf, (p) => {
        p.moveTo(172, 248); p.quadraticCurveTo(200, 270, 228, 248);
        p.lineTo(232, 264); p.quadraticCurveTo(200, 286, 168, 264); p.closePath();
      });
    },
    scarf_tail: (g) => {
      shape(g, C.scarf, (p) => {
        p.moveTo(214, 262); p.lineTo(236, 262); p.quadraticCurveTo(246, 310, 252, 352);
        p.lineTo(226, 356); p.quadraticCurveTo(222, 310, 214, 262); p.closePath();
      });
      shape(g, C.scarfDark, (p) => { p.moveTo(228, 344); p.lineTo(252, 340); p.lineTo(252, 352); p.lineTo(226, 356); p.closePath(); }, false);
    },
    head: (g) => {
      shape(g, C.skin, (p) => { p.ellipse(158, 186, 10, 15, 0, 0, Math.PI * 2); });
      shape(g, C.skin, (p) => { p.ellipse(242, 186, 10, 15, 0, 0, Math.PI * 2); });
      shape(g, C.skin, (p) => {
        p.moveTo(156, 160); p.quadraticCurveTo(156, 236, 200, 246);
        p.quadraticCurveTo(244, 236, 244, 160); p.quadraticCurveTo(200, 100, 156, 160); p.closePath();
      });
      g.fillStyle = C.cheek; g.globalAlpha = 0.45;
      g.beginPath(); g.ellipse(173, 212, 9, 5, 0, 0, Math.PI * 2); g.ellipse(227, 212, 9, 5, 0, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = C.line; g.lineWidth = 2.2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(194, 226); g.quadraticCurveTo(200, 230, 206, 226); g.stroke();
      g.beginPath(); g.moveTo(168, 170); g.lineTo(186, 168); g.moveTo(214, 168); g.lineTo(232, 170); g.stroke();
    },
    eyes: (state) => (g) => {
      [180, 220].forEach((x) => {
        if (state === 'closed') {
          g.strokeStyle = C.eye; g.lineWidth = 3; g.lineCap = 'round';
          g.beginPath(); g.moveTo(x - 10, 194); g.quadraticCurveTo(x, 200, x + 10, 194); g.stroke();
          return;
        }
        const h = state === 'half' ? 6 : 12;
        shape(g, C.eyeHi, (p) => { p.ellipse(x, 194, 9, h, 0, 0, Math.PI * 2); }, false);
        g.save();
        g.beginPath(); g.ellipse(x, 194, 9, h, 0, 0, Math.PI * 2); g.clip();
        shape(g, C.iris, (p) => { p.ellipse(x, 196, 7, 10, 0, 0, Math.PI * 2); }, false);
        shape(g, C.eye, (p) => { p.ellipse(x, 197, 3.5, 5.5, 0, 0, Math.PI * 2); }, false);
        shape(g, C.eyeHi, (p) => { p.arc(x + 2.5, 190, 2.4, 0, Math.PI * 2); }, false);
        g.restore();
        g.strokeStyle = C.eye; g.lineWidth = 3; g.lineCap = 'round';
        g.beginPath(); g.moveTo(x - 10, 194 - h + 1); g.quadraticCurveTo(x, 194 - h - 3, x + 10, 194 - h + 1); g.stroke();
      });
    },
    hair_top: (g) => {
      shape(g, C.hair, (p) => {
        p.moveTo(150, 176); p.quadraticCurveTo(144, 96, 200, 92);
        p.quadraticCurveTo(256, 96, 250, 176); p.quadraticCurveTo(236, 134, 200, 128);
        p.quadraticCurveTo(164, 134, 150, 176); p.closePath();
      });
      shape(g, C.hairHi, (p) => { p.moveTo(170, 112); p.quadraticCurveTo(200, 100, 230, 112); p.quadraticCurveTo(200, 108, 170, 118); p.closePath(); }, false);
    },
    side: (side) => (g) => lock(g, side < 0 ? 158 : 242, 168, 20, 134, side * 4),
    bang: (i) => (g) => {
      const xs = [170, 189, 209, 229], lens = [50, 58, 56, 48], bends = [-6, -3, 4, 7];
      lock(g, xs[i], 122, 30, lens[i], bends[i]);
    },
    ahoge: (g) => {
      shape(g, C.hair, (p) => {
        p.moveTo(196, 96); p.quadraticCurveTo(204, 70, 222, 62);
        p.quadraticCurveTo(210, 76, 206, 96); p.closePath();
      });
    },
  };

  function layer(draw) {
    const cv = document.createElement('canvas');
    cv.width = SHEET[0]; cv.height = SHEET[1];
    draw(cv.getContext('2d'));
    return U.trimImage(cv);
  }

  // rig.json に書く内容と同じ形の表（図形で描いたので file の代わりに image を直接渡す）
  function buildDefs() {
    const defs = [
      { id: 'base', pivot: [200, 585], z: 12, image: layer(LAYERS.legs) },
      { id: 'body', parent: 'base', pivot: [200, 386], z: 20, image: layer(LAYERS.body), breath: { sy: 0.025 }, idle: { rot: 0.012, speed: 0.18 } },
      { id: 'coat_hem', parent: 'body', pivot: [200, 374], z: 18, image: layer(LAYERS.coat_hem), strand: { points: [[200, 374], [200, 454], [200, 540]], stiffness: [0.22, 0.1], damping: 0.1 } },
      { id: 'arm_l', parent: 'body', pivot: [152, 262], z: 34, image: layer(LAYERS.arm(-1)), breath: { y: -2, rot: 0.03 }, idle: { rot: 0.03, speed: 0.22 } },
      { id: 'arm_r', parent: 'body', pivot: [248, 262], z: 34, image: layer(LAYERS.arm(1)), breath: { y: -2, rot: -0.03 }, idle: { rot: 0.03, speed: 0.2 } },
      { id: 'scarf', parent: 'body', pivot: [200, 258], z: 36, image: layer(LAYERS.scarf) },
      { id: 'scarf_tail', parent: 'scarf', pivot: [225, 262], z: 37, image: layer(LAYERS.scarf_tail), strand: { points: [[225, 262], [232, 310], [240, 354]], stiffness: [0.12, 0.05], damping: 0.08 } },
      { id: 'head', parent: 'body', pivot: [200, 248], z: 40, image: layer(LAYERS.head), breath: { y: -1.2 }, idle: { rot: 0.05, x: 1.5, speed: 0.15 } },
      { id: 'eyes', parent: 'head', pivot: [200, 194], z: 45, blink: true, frames: { open: layer(LAYERS.eyes('open')), half: layer(LAYERS.eyes('half')), closed: layer(LAYERS.eyes('closed')) } },
      { id: 'hair_top', parent: 'head', pivot: [200, 150], z: 52, image: layer(LAYERS.hair_top) },
      { id: 'ahoge', parent: 'hair_top', pivot: [201, 96], z: 51, image: layer(LAYERS.ahoge), strand: { points: [[201, 96], [208, 79], [220, 63]], stiffness: [0.25, 0.12], damping: 0.06 } },
    ];
    for (let i = 0; i < 4; i++) {
      const xs = [170, 190, 212, 232], len = 250 + (i % 2) * 22, bend = (i - 1.5) * 9;
      defs.push({
        id: `hair_back_${i + 1}`, parent: 'head', pivot: [xs[i], 150], z: 5, image: layer(LAYERS.hair_back(i)),
        strand: { points: [[xs[i], 150], [xs[i] + bend * 0.2, 150 + len * 0.35], [xs[i] + bend * 0.6, 150 + len * 0.7], [xs[i] + bend, 150 + len]], stiffness: [0.3, 0.06], damping: 0.1 },
      });
    }
    [-1, 1].forEach((side, i) => {
      const x = side < 0 ? 158 : 242;
      defs.push({ id: `hair_side_${i ? 'r' : 'l'}`, parent: 'head', pivot: [x, 168], z: 50, image: layer(LAYERS.side(side)), strand: { points: [[x, 168], [x + side, 235], [x + side * 4, 302]], stiffness: [0.3, 0.1] } });
    });
    for (let i = 0; i < 4; i++) {
      const xs = [170, 189, 209, 229], lens = [50, 58, 56, 48], bends = [-6, -3, 4, 7];
      defs.push({ id: `bang_${i + 1}`, parent: 'hair_top', pivot: [xs[i], 122], z: 55 + i, image: layer(LAYERS.bang(i)), strand: { points: [[xs[i], 122], [xs[i] + bends[i] * 0.4, 122 + lens[i] * 0.5], [xs[i] + bends[i], 122 + lens[i]]], stiffness: [0.45, 0.2] } });
    }
    return defs;
  }

  // --- 画面 -------------------------------------------------------------------------------

  const $ = (id) => document.getElementById(id);
  const canvas = $('stage');
  const ctx = canvas.getContext('2d');
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rig = U.createRig(buildDefs(), { seed: 7 });
  rig.resetPhysics();

  const ui = {
    play: $('play'), breath: $('breath'), soft: $('soft'), wind: $('wind'), debug: $('debug'),
    tilt: $('tilt'), hop: $('hop'), blink: $('blink'), readout: $('readout'),
    breathOut: $('breath-out'), softOut: $('soft-out'), windOut: $('wind-out'),
  };

  const MOVES = {
    tilt: U.createTimeline([
      { t: 0, pose: { head: { rot: 0 }, body: { rot: 0 } } },
      { t: 0.35, pose: { head: { rot: -0.2 }, body: { rot: -0.03 } }, ease: 'outCubic' },
      { t: 0.9, pose: { head: { rot: 0.16 }, body: { rot: 0.025 } } },
      { t: 1.5, pose: { head: { rot: 0 }, body: { rot: 0 } } },
    ]),
    hop: U.createTimeline([
      { t: 0, pose: { base: { y: 0 }, body: { sy: 1 } } },
      { t: 0.12, pose: { base: { y: 0 }, body: { sy: 0.94 } } },
      { t: 0.42, pose: { base: { y: -70 }, body: { sy: 1.03 } }, ease: 'outCubic' },
      { t: 0.72, pose: { base: { y: 0 }, body: { sy: 1 } }, ease: 'inCubic' },
      { t: 0.84, pose: { base: { y: 0 }, body: { sy: 0.95 } } },
      { t: 1.05, pose: { base: { y: 0 }, body: { sy: 1 } } },
    ]),
  };
  let move = null; // { tl, start }
  let playing = !reduce, last = 0, time = 0;
  const home = { x: U.createSpring({ stiffness: 60, damping: 9 }), y: U.createSpring({ stiffness: 60, damping: 9 }) };
  let drag = null;

  function view() {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const k = Math.min(w / SHEET[0], h / SHEET[1]) * 0.94;
    return { m: [dpr * k, 0, 0, dpr * k, dpr * (w - SHEET[0] * k) / 2, dpr * (h - SHEET[1] * k) / 2], k };
  }

  function step(dt) {
    time += dt;
    rig.state.breathPerMinute = Number(ui.breath.value);
    rig.state.stiffnessScale = Number(ui.soft.value);
    const wind = Number(ui.wind.value);
    // 風は一定ではなく、ゆっくり強弱を付ける
    rig.state.wind = [wind * (0.65 + 0.35 * U.noise1(time * 0.7, 11)), wind * 0.12 * U.noise1(time * 1.3, 5)];
    const offsets = {};
    if (move) {
      const t = time - move.start;
      Object.assign(offsets, move.tl.sample(t));
      if (t > move.tl.duration) move = null;
    }
    if (!drag) {
      rig.state.x = home.x.step(0, dt);
      rig.state.y = home.y.step(0, dt);
    }
    rig.state.offsets = offsets;
    rig.update(dt);
  }

  function render() {
    const v = view();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    rig.draw(ctx, v.m, ui.debug.checked);
    const eye = { open: '開', half: '半', closed: '閉' }[rig.part('eyes').frame];
    ui.readout.textContent = `呼吸 ${rig.state.breath.toFixed(2)}  目 ${eye}`;
  }

  function frame(now) {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    last = now;
    step(dt);
    render();
    if (playing) requestAnimationFrame(frame);
    else last = 0;
  }

  function setPlaying(on) {
    playing = on;
    ui.play.setAttribute('aria-pressed', String(on));
    ui.play.textContent = on ? '止める' : '動かす';
    if (on) requestAnimationFrame(frame);
  }

  // 止めているときに操作したら、その動きが終わるまでだけ進める
  function nudge(seconds) {
    if (playing) return;
    let left = seconds;
    const tick = () => { step(1 / 60); render(); left -= 1 / 60; if (left > 0 && !playing) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  function startMove(name) {
    move = { tl: MOVES[name], start: time };
    nudge(MOVES[name].duration + 1.2);
  }

  ui.play.addEventListener('click', () => setPlaying(!playing));
  ui.tilt.addEventListener('click', () => startMove('tilt'));
  ui.hop.addEventListener('click', () => startMove('hop'));
  ui.blink.addEventListener('click', () => { rig.blinker.blink(); nudge(0.4); });
  [['breath', 'breathOut', (v) => `${v} 回/分`], ['soft', 'softOut', (v) => `${Number(v).toFixed(1)} 倍`], ['wind', 'windOut', (v) => (Number(v) ? `${v}` : 'なし')]].forEach(([key, out, fmt]) => {
    const sync = () => { ui[out].textContent = fmt(ui[key].value); };
    ui[key].addEventListener('input', () => { sync(); if (!playing) render(); });
    sync();
  });
  ui.debug.addEventListener('change', render);

  // キャラをつかんで動かすと、髪や裾が遅れてついてくる。放すと元の場所へ戻る
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: rig.state.x, sy: rig.state.y };
    if (!playing) setPlaying(true);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const k = view().k;
    rig.state.x = U.clamp(drag.sx + (e.clientX - drag.x) / k, -160, 160);
    rig.state.y = U.clamp(drag.sy + (e.clientY - drag.y) / k, -120, 120);
  });
  const release = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    home.x.value = rig.state.x;
    home.y.value = rig.state.y;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  // キーボードでは矢印キーで押して動かす（放すと戻る）
  canvas.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -30], ArrowDown: [0, 30] }[e.key];
    if (!d) return;
    e.preventDefault();
    home.x.value = U.clamp(rig.state.x + d[0], -160, 160);
    home.y.value = U.clamp(rig.state.y + d[1], -120, 120);
    nudge(2.5);
  });
  window.addEventListener('resize', () => { if (!playing) render(); });

  setPlaying(playing);
  if (!playing) { step(0); render(); }
})();
