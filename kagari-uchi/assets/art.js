// カガリウチの絵: 背景・遮蔽物・敵・溜めの合図・言葉の札・弾と火花。
// 読み込み中や通信切れでも、図形で敵と地形を表示する。
// ゲーム画面は 480×270 点。奥行き z（0 が奥、1 が手前）から画面の高さと大きさを決める。
(function () {
  'use strict';

  const W = 480, H = 270, HORIZON = 112, NEAR_Y = 214;
  const TAU = Math.PI * 2;

  function depthY(z) { return HORIZON + 10 + z * (NEAR_Y - HORIZON - 10); }
  function depthScale(z) { return 0.45 + 0.6 * z; }

  // ---- 背景 -------------------------------------------------------------------
  const field = {};
  function preload(loadImage) {
    for (const name of ['mist', 'foes', 'wall']) {
      loadImage('assets/field/' + name + '.webp').then((image) => {
        field[name] = image;
      }).catch(() => { /* 未取得の絵だけ図形で表示する */ });
    }
  }

  const SKIES = [
    ['#0e0b1e', '#2a1d47', '#4a2c58'], // 野原
    ['#08120f', '#11302b', '#1d4440'], // 霧の森
    ['#120a14', '#2e1424', '#5a2430'], // 篝の塔
  ];

  function background(g, stage, t, lit) {
    if (field.mist) {
      g.drawImage(field.mist, 0, (stage - 1) * 557 + 3, 941, 549, 0, 0, W, H);
      if (lit) {
        flame(g, 185, 158, 1.4, t);
        flame(g, 434, 151, 1.1, t);
      }
    } else {
      landscape(g, stage, t, lit);
    }
    fogLayer(g, stage, t);
  }

  // 縦画面では動かない遠景と石垣を一度だけ合成する。霧・灯火・敵だけ毎コマ重ねる。
  let backdrop;
  function portrait(g, stage, t, lit, broken, k) {
    const width = Math.round(360 * k), height = Math.round(560 * k);
    if (!backdrop || backdrop.stage !== stage || backdrop.broken !== broken || backdrop.img.width !== width ||
        backdrop.mist !== field.mist || backdrop.wall !== field.wall) {
      const img = document.createElement('canvas');
      img.width = width;
      img.height = height;
      const pen = img.getContext('2d');
      pen.scale(width / 360, height / 560);
      if (field.mist) {
        // 月と塔、森の光の位置は各面で違う。下端を足場に残し、遠景をできるだけ広く取る。
        pen.drawImage(field.mist, [0, 282, 301, 108][stage], (stage - 1) * 557 + 3, 352, 548, 0, 0, 360, 560);
      } else {
        pen.save();
        pen.scale(2.08, 2.08);
        pen.translate(-136, 0);
        landscape(pen, stage, 0, false);
        pen.restore();
      }
      if (field.wall) {
        const step = (x, y, w, u) => {
          pen.drawImage(field.wall, u, 256, 818, 111, x, y + 45, w, 562 - y - 45);
          pen.drawImage(field.wall, u, broken ? 558 : 163, 818, 229, x, y, w, 77);
        };
        step(210, broken ? 499 : 454, 153, 945);
        step(110, broken ? 492 : 431, 124, 14);
        step(-6, broken ? 487 : 396, 134, 944);
      } else {
        pen.save();
        pen.translate(0, 188);
        pen.scale(1.6, 1.36);
        cover(pen, broken ? 0 : 1, 0, true);
        pen.restore();
      }
      const shade = pen.createLinearGradient(0, 387, 0, 560);
      shade.addColorStop(0, 'rgba(10,8,30,0)');
      shade.addColorStop(1, 'rgba(7,4,22,0.8)');
      pen.fillStyle = shade;
      pen.fillRect(0, 387, 360, 173);
      pen.fillStyle = '#0a071599';
      pen.beginPath(); pen.ellipse(69, 554, 65, 5, 0, 0, TAU); pen.fill();
      backdrop = { img, stage, broken, mist: field.mist, wall: field.wall };
    }
    g.drawImage(backdrop.img, 0, 0, 360, 560);
    g.save();
    g.translate(-50, 92);
    fogLayer(g, stage, t);
    g.restore();
    if (lit) flame(g, 286, 375, 1.25, t);
  }

  function crosshair(g, x, y, hero, scale, spread) {
    g.save();
    g.translate(x, y);
    g.scale(1 / scale, 1 / scale);
    const rin = hero === 'rin';
    const r = rin ? 16 : 14 + spread * 8;
    g.beginPath();
    if (!rin) g.arc(0, 0, r, 0, TAU);
    for (let i = 0; i < 4; i++) {
      g.moveTo(rin ? 4 : r - 4, 0);
      g.lineTo(rin ? 16 : r + 3, 0);
      g.rotate(Math.PI / 2);
    }
    g.lineWidth = 4;
    g.strokeStyle = '#171121';
    g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = hero === 'ginba_rino' ? '#97faff' : rin ? '#e1c0ff' : '#ffba69';
    g.stroke();
    g.restore();
  }

  function landscape(g, stage, t, lit) {
    const sky = SKIES[(stage - 1) % SKIES.length];
    const grd = g.createLinearGradient(0, 0, 0, HORIZON + 20);
    grd.addColorStop(0, sky[0]);
    grd.addColorStop(0.7, sky[1]);
    grd.addColorStop(1, sky[2]);
    g.fillStyle = grd;
    g.fillRect(0, 0, W, HORIZON + 20);
    // 星
    g.fillStyle = '#ffffff';
    for (let i = 0; i < 46; i++) {
      const x = (i * 97.3) % W, y = (i * 53.7) % (HORIZON - 20);
      g.globalAlpha = 0.25 + 0.35 * Math.abs(Math.sin(t * 0.8 + i));
      g.fillRect(x, y, 1, 1);
    }
    g.globalAlpha = 1;
    // 月
    g.fillStyle = '#fff3d6';
    g.globalAlpha = 0.9;
    g.beginPath(); g.arc(392, 34, 13, 0, TAU); g.fill();
    g.fillStyle = sky[0];
    g.beginPath(); g.arc(398, 30, 12, 0, TAU); g.fill();
    g.globalAlpha = 1;

    if (stage === 1) {
      silhouette(g, '#1a1430', [0, 96, 60, 84, 130, 92, 210, 80, 290, 90, 360, 78, 430, 88, 480, 82], HORIZON + 8);
      silhouette(g, '#211a38', [0, 104, 90, 98, 170, 106, 260, 96, 340, 104, 420, 98, 480, 104], HORIZON + 10);
    } else if (stage === 2) {
      for (let i = 0; i < 9; i++) tree(g, 20 + i * 56 + (i % 2) * 18, HORIZON + 10, 0.6 + (i % 3) * 0.18, '#0b1d19');
    } else {
      silhouette(g, '#1d0f19', [0, 100, 120, 94, 240, 100, 360, 92, 480, 100], HORIZON + 10);
      tower(g, 330, HORIZON + 10, lit, t);
    }

    // 地面
    const gnd = g.createLinearGradient(0, HORIZON, 0, H);
    const ground = stage === 2 ? ['#0f201c', '#18302a'] : stage === 3 ? ['#1d1418', '#2c1d22'] : ['#16142a', '#262036'];
    gnd.addColorStop(0, ground[0]);
    gnd.addColorStop(1, ground[1]);
    g.fillStyle = gnd;
    g.fillRect(0, HORIZON + 8, W, H - HORIZON);
    // 奥へ向かう道の線
    g.strokeStyle = '#ffffff14';
    g.lineWidth = 1;
    for (let i = -5; i <= 5; i++) {
      g.beginPath(); g.moveTo(300 + i * 12, HORIZON + 10); g.lineTo(300 + i * 90, H); g.stroke();
    }
    for (let k = 0; k < 7; k++) {
      const y = HORIZON + 10 + Math.pow(k / 7, 1.8) * (H - HORIZON);
      g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    }
    // 灯りの消えた篝の柱（奥と中ほど）
    [[220, 0.25], [440, 0.45], [150, 0.55]].forEach(([x, z]) => brazier(g, x, depthY(z), depthScale(z), lit, t));
  }

  function fogLayer(g, stage, t) {
    for (let i = 0; i < 4; i++) {
      const y = HORIZON + 6 + i * 22;
      const x = ((t * (8 + i * 3) + i * 140) % (W + 260)) - 130;
      const fog = g.createRadialGradient(x, y, 2, x, y, 120);
      fog.addColorStop(0, stage === 2 ? '#bfe6dc22' : '#d8d0f022');
      fog.addColorStop(1, '#00000000');
      g.fillStyle = fog;
      g.fillRect(x - 130, y - 40, 260, 80);
    }
  }

  function silhouette(g, color, pts, base) {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, base);
    for (let i = 0; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.lineTo(W, base);
    g.closePath();
    g.fill();
  }

  function tree(g, x, base, s, color) {
    g.fillStyle = color;
    g.fillRect(x - 3 * s, base - 70 * s, 6 * s, 70 * s);
    g.beginPath();
    g.moveTo(x, base - 120 * s); g.lineTo(x - 26 * s, base - 50 * s); g.lineTo(x + 26 * s, base - 50 * s);
    g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(x, base - 92 * s); g.lineTo(x - 32 * s, base - 30 * s); g.lineTo(x + 32 * s, base - 30 * s);
    g.closePath(); g.fill();
  }

  function tower(g, x, base, lit, t) {
    g.fillStyle = '#140a12';
    g.beginPath();
    g.moveTo(x - 26, base); g.lineTo(x - 18, base - 96); g.lineTo(x + 18, base - 96); g.lineTo(x + 26, base);
    g.closePath(); g.fill();
    g.fillRect(x - 24, base - 104, 48, 10);
    if (lit) flame(g, x, base - 106, 1.3, t);
  }

  function brazier(g, x, y, s, lit, t) {
    g.fillStyle = '#0a0810';
    g.fillRect(x - 2 * s, y - 30 * s, 4 * s, 30 * s);
    g.beginPath();
    g.moveTo(x - 9 * s, y - 34 * s); g.lineTo(x + 9 * s, y - 34 * s); g.lineTo(x + 5 * s, y - 28 * s); g.lineTo(x - 5 * s, y - 28 * s);
    g.closePath(); g.fill();
    if (lit) flame(g, x, y - 34 * s, s, t);
  }

  function flame(g, x, y, s, t) {
    const f = 1 + 0.15 * Math.sin(t * 12);
    const glow = g.createRadialGradient(x, y - 4 * s, 1, x, y - 4 * s, 26 * s);
    glow.addColorStop(0, '#ffcf7a88');
    glow.addColorStop(1, '#ff7a2a00');
    g.fillStyle = glow;
    g.beginPath(); g.arc(x, y - 4 * s, 26 * s, 0, TAU); g.fill();
    g.fillStyle = '#ffb347';
    g.beginPath();
    g.moveTo(x - 5 * s, y); g.quadraticCurveTo(x - 4 * s, y - 10 * s * f, x, y - 16 * s * f);
    g.quadraticCurveTo(x + 4 * s, y - 10 * s * f, x + 5 * s, y); g.closePath(); g.fill();
    g.fillStyle = '#fff1c2';
    g.beginPath(); g.ellipse(x, y - 4 * s, 2 * s, 4 * s, 0, 0, TAU); g.fill();
  }

  // ---- 遮蔽物（主人公の前の石垣） ------------------------------------------------------
  // hp01 は残りの割合（0 で壊れて低くなる）
  const COVER_TOP = 226;
  function cover(g, hp01, shake, stepped) {
    const broken = hp01 <= 0;
    const top = broken ? 250 : COVER_TOP;
    const dx = shake ? (Math.random() - 0.5) * shake : 0;
    g.save();
    g.translate(dx, 0);
    if (field.wall && stepped) {
      // 二段の石垣。左はしゃがんだ頭を守り、右は両腕の下に一段低い石を置く。
      const high = broken ? 221 : 88;
      const row = broken ? 558 : 163;
      g.drawImage(field.wall, 115, 255, 1178, 115, -8, 218, 225, 61);
      g.drawImage(field.wall, 585, 163, 1178, 232, -8, 160, 225, 82);
      if (!broken) {
        g.drawImage(field.wall, 115, 255, 760, 115, -10, high + 66, 136, 61);
        g.drawImage(field.wall, 211, 255, 766, 115, -10, high + 119, 136, 66);
      }
      g.drawImage(field.wall, 936, row, 837, 232, -13, high - 14, 141, 104);
      const shade = g.createLinearGradient(0, high, 0, 270);
      shade.addColorStop(0, 'rgba(8,9,26,0.1)');
      shade.addColorStop(1, 'rgba(5,3,19,0.63)');
      g.fillStyle = shade;
      g.fillRect(-2, high + 6, 125, 270 - high);
      g.fillRect(123, 179, 89, 92);
      g.fillStyle = 'rgba(8,5,16,0.45)';
      g.beginPath(); g.ellipse(65, 265, 63, 5, 0, 0, TAU); g.fill();
      g.restore();
      return high;
    }
    if (field.wall) {
      g.drawImage(field.wall, 0, broken ? 558 : 163, 1774, 232, -7, top - 9, 264, 60);
      g.restore();
      return top;
    }
    g.fillStyle = '#2b2733';
    g.beginPath();
    g.moveTo(-4, H); g.lineTo(-4, top + 4);
    const right = 232;
    for (let x = 0; x <= right; x += 16) g.lineTo(x, top + (broken ? ((x * 7) % 9) - 4 : (x % 32 ? 0 : 2)));
    g.lineTo(right + 8, top + 10); g.lineTo(right + 14, H); g.closePath(); g.fill();
    // 石の継ぎ目
    g.strokeStyle = '#4a4456';
    g.lineWidth = 1;
    for (let row = 0; row < 3; row++) {
      const y = top + 10 + row * 13;
      if (y > H) break;
      g.beginPath(); g.moveTo(0, y); g.lineTo(right + 8, y); g.stroke();
      for (let x = (row % 2) * 18; x < right; x += 36) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 13); g.stroke(); }
    }
    // 上の面の明かり
    g.fillStyle = '#5c5468';
    g.fillRect(0, top, right + 4, 3);
    // ひび（削れるほど増える）
    if (!broken && hp01 < 0.85) {
      g.strokeStyle = '#120f18';
      g.lineWidth = 1.4;
      const n = Math.ceil((1 - hp01) * 6);
      for (let i = 0; i < n; i++) {
        const x = 24 + i * 34;
        g.beginPath(); g.moveTo(x, top); g.lineTo(x + 6, top + 9); g.lineTo(x + 2, top + 18); g.lineTo(x + 9, top + 28); g.stroke();
      }
    }
    g.restore();
    return top;
  }

  // ---- 敵 ---------------------------------------------------------------------
  // 原画の矩形。盾は番人の前に別に重ねる。
  const sprites = {
    kiri: [78, 17, 375, 430], koumori: [510, 48, 516, 320],
    banjin: [1030, 23, 505, 406], kagerou: [511, 503, 500, 516],
    boss: [1021, 467, 515, 557], shield: [42, 530, 430, 433],
  };

  function sprite(g, e, t) {
    const rect = sprites[e.kind];
    const h = (e.y - enemyTop(e)) * 1.1, w = h * rect[2] / rect[3];
    const bob = e.kind === 'banjin' ? 0 : Math.sin(t * 2 + e.seed) * 1.6;
    g.drawImage(field.foes, ...rect, -w / 2, -h + bob, w, h);
    if (e.kind === 'banjin' && !e.wordIndex) {
      g.drawImage(field.foes, ...sprites.shield, -h * 0.31, -h * 0.69, h * 0.62, h * 0.62);
    }
  }

  function enemy(g, e, t) {
    const s = e.scale;
    g.save();
    g.translate(e.x, e.y);
    if (e.hitFlash > 0) g.filter = 'brightness(2.2)';
    g.globalAlpha = e.dying ? Math.max(0, 1 - e.dying * 2.5) : Math.min(1, e.age * 3);
    if (field.foes) sprite(g, e, t);
    else if (e.kind === 'kiri') drawKiri(g, s, t + e.seed);
    else if (e.kind === 'koumori') drawKoumori(g, s, t + e.seed);
    else if (e.kind === 'banjin') drawBanjin(g, s, t + e.seed, e.wordIndex === 0);
    else if (e.kind === 'kagerou') drawKagerou(g, s, t + e.seed);
    else drawBoss(g, s, t + e.seed, e.wordIndex / Math.max(1, e.words.length));
    g.restore();
  }

  // 敵の頭の上の点（溜めの合図と札の位置）
  function enemyTop(e) {
    const h = { kiri: 34, koumori: 22, banjin: 56, kagerou: 60, boss: 118 }[e.kind] || 40;
    return e.y - h * e.scale;
  }

  function drawKiri(g, s, t) {
    const bob = Math.sin(t * 2.2) * 2 * s;
    const body = g.createRadialGradient(0, -20 * s + bob, 2, 0, -18 * s + bob, 24 * s);
    body.addColorStop(0, '#e9e3ffdd');
    body.addColorStop(0.6, '#b9aee0aa');
    body.addColorStop(1, '#8a7fc000');
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(-16 * s, -6 * s + bob);
    g.quadraticCurveTo(-20 * s, -34 * s + bob, 0, -36 * s + bob);
    g.quadraticCurveTo(20 * s, -34 * s + bob, 16 * s, -6 * s + bob);
    for (let i = 0; i < 4; i++) g.quadraticCurveTo((12 - i * 8) * s, (2 + (i % 2) * 6) * s + bob, (8 - i * 8) * s, -4 * s + bob);
    g.closePath(); g.fill();
    eyes(g, s, -6, 6, -22 * s + bob, '#ff9a3c');
  }

  function eyes(g, s, x1, x2, y, color) {
    g.fillStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 6 * s;
    g.beginPath(); g.ellipse(x1 * s, y, 2.4 * s, 3.2 * s, 0, 0, TAU); g.ellipse(x2 * s, y, 2.4 * s, 3.2 * s, 0, 0, TAU); g.fill();
    g.shadowBlur = 0;
  }

  function drawKoumori(g, s, t) {
    const flap = Math.sin(t * 16) * 0.6;
    g.fillStyle = '#2a1c2c';
    g.strokeStyle = '#ff8a3a';
    g.lineWidth = 1.2 * s;
    [-1, 1].forEach((side) => {
      g.save();
      g.scale(side, 1);
      g.rotate(flap * 0.5);
      g.beginPath();
      g.moveTo(3 * s, -12 * s);
      g.quadraticCurveTo(16 * s, -26 * s, 26 * s, -14 * s);
      g.quadraticCurveTo(20 * s, -12 * s, 18 * s, -6 * s);
      g.quadraticCurveTo(12 * s, -10 * s, 3 * s, -6 * s);
      g.closePath(); g.fill(); g.stroke();
      g.restore();
    });
    g.fillStyle = '#3a2636';
    g.beginPath(); g.ellipse(0, -10 * s, 5 * s, 7 * s, 0, 0, TAU); g.fill();
    eyes(g, s, -2, 2, -12 * s, '#ffd27a');
  }

  function drawBanjin(g, s, t, shield) {
    const sway = Math.sin(t * 1.4) * 1.2 * s;
    g.fillStyle = '#4a4552';
    g.fillRect(-16 * s + sway, -50 * s, 32 * s, 40 * s);
    g.fillStyle = '#5d5767';
    g.fillRect(-12 * s + sway, -62 * s, 24 * s, 14 * s);
    g.fillStyle = '#3a3542';
    g.fillRect(-22 * s + sway, -46 * s, 7 * s, 28 * s);
    g.fillRect(15 * s + sway, -46 * s, 7 * s, 28 * s);
    g.fillRect(-12 * s, -12 * s, 9 * s, 12 * s);
    g.fillRect(3 * s, -12 * s, 9 * s, 12 * s);
    g.fillStyle = '#7ad7ff';
    g.shadowColor = '#7ad7ff';
    g.shadowBlur = 5 * s;
    g.fillRect(-6 * s + sway, -57 * s, 12 * s, 3 * s);
    g.fillRect(-2 * s + sway, -38 * s, 4 * s, 10 * s);
    g.shadowBlur = 0;
    if (shield) {
      g.fillStyle = '#6a6474';
      g.strokeStyle = '#9b93a8';
      g.lineWidth = 1.5 * s;
      g.beginPath();
      g.moveTo(-18 * s, -48 * s); g.lineTo(18 * s, -48 * s); g.lineTo(16 * s, -18 * s); g.lineTo(0, -8 * s); g.lineTo(-16 * s, -18 * s);
      g.closePath(); g.fill(); g.stroke();
    }
  }

  function drawKagerou(g, s, t) {
    const sway = Math.sin(t * 1.8) * 1.5 * s;
    g.fillStyle = '#120c1c';
    g.beginPath();
    g.moveTo(-12 * s, 0); g.quadraticCurveTo(-14 * s + sway, -34 * s, -8 * s + sway, -50 * s);
    g.quadraticCurveTo(0 + sway, -62 * s, 8 * s + sway, -50 * s);
    g.quadraticCurveTo(14 * s + sway, -34 * s, 12 * s, 0);
    g.closePath(); g.fill();
    g.strokeStyle = '#b98bff';
    g.lineWidth = 1.4 * s;
    g.beginPath(); g.arc(12 * s + sway, -34 * s, 14 * s, -1.2, 1.2); g.stroke();
    g.fillStyle = '#d9c2ff';
    g.shadowColor = '#b98bff';
    g.shadowBlur = 6 * s;
    g.fillRect(-5 * s + sway, -50 * s, 10 * s, 2 * s);
    g.shadowBlur = 0;
  }

  function drawBoss(g, s, t, done01) {
    const pulse = 1 + Math.sin(t * 1.6) * 0.03;
    const body = g.createRadialGradient(0, -64 * s, 6, 0, -60 * s, 70 * s * pulse);
    body.addColorStop(0, '#4a3a66ee');
    body.addColorStop(0.65, '#2a2040cc');
    body.addColorStop(1, '#1a142a00');
    g.fillStyle = body;
    g.beginPath(); g.ellipse(0, -60 * s, 62 * s * pulse, 64 * s * pulse, 0, 0, TAU); g.fill();
    // 霧の角
    g.fillStyle = '#3a2c55cc';
    [-1, 1].forEach((side) => {
      g.beginPath();
      g.moveTo(side * 20 * s, -100 * s); g.quadraticCurveTo(side * 40 * s, -128 * s, side * 30 * s, -142 * s);
      g.quadraticCurveTo(side * 30 * s, -118 * s, side * 10 * s, -104 * s); g.closePath(); g.fill();
    });
    // 仮面（倒すほどひびが入る）
    g.fillStyle = '#e8e2f2';
    g.beginPath(); g.ellipse(0, -78 * s, 20 * s, 26 * s, 0, 0, TAU); g.fill();
    g.fillStyle = '#1a1028';
    g.beginPath(); g.ellipse(-8 * s, -82 * s, 5 * s, 2.5 * s, -0.3, 0, TAU); g.ellipse(8 * s, -82 * s, 5 * s, 2.5 * s, 0.3, 0, TAU); g.fill();
    g.strokeStyle = '#1a1028';
    g.lineWidth = 1.5 * s;
    for (let i = 0; i < Math.round(done01 * 5); i++) {
      g.beginPath(); g.moveTo((-12 + i * 6) * s, -100 * s); g.lineTo((-8 + i * 5) * s, -86 * s); g.lineTo((-12 + i * 6) * s, -70 * s); g.stroke();
    }
    eyes(g, s, -8, 8, -82 * s, '#ff5a5a');
  }

  // 溜めの合図。charge01 は 0〜1（1 で撃つ）。warn は撃つ直前（色だけでなく、三角の印と点滅でも分かるように）
  function chargeMark(g, x, y, charge01, warn, t, s) {
    const r = 9 * Math.max(0.8, s);
    g.lineWidth = 2.5;
    g.strokeStyle = '#ffffff33';
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
    g.strokeStyle = warn ? '#ff4d5e' : '#ffc46b';
    g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * charge01); g.stroke();
    if (warn) {
      const on = Math.sin(t * 22) > -0.3;
      g.fillStyle = on ? '#ff4d5e' : '#ffd1d6';
      g.beginPath(); g.moveTo(x, y - r - 13); g.lineTo(x + 7, y - r - 1); g.lineTo(x - 7, y - r - 1); g.closePath(); g.fill();
      g.fillStyle = '#1a0a10';
      g.font = '700 9px system-ui,sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.fillText('!', x, y - r - 3);
    }
  }

  // 言葉の札。st は判定の状態、guide は { done, rest }。k は文字の大きさの倍率（小さな画面で読めるように大きくする）
  function plate(g, x, y, word, guide, target, k) {
    const kanaSize = Math.round(10 * k), romaSize = Math.round(8 * k);
    g.textBaseline = 'alphabetic';
    g.font = `700 ${kanaSize}px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif`;
    const kanaW = g.measureText(word).width;
    g.font = `600 ${romaSize}px ui-monospace,"JetBrains Mono",monospace`;
    const romaW = g.measureText(guide.done + guide.rest).width;
    const w = Math.max(kanaW, romaW) + 10 * k, h = kanaSize + romaSize + 9 * k;
    let px = Math.round(x - w / 2), py = Math.round(y - h);
    px = Math.max(2, Math.min(W - w - 2, px));
    py = Math.max(2, py);
    g.fillStyle = target ? '#1e1208f2' : '#120e1cd9';
    g.strokeStyle = target ? '#ffdf9a' : '#ffffff40';
    g.lineWidth = target ? 1.6 : 1;
    roundRect(g, px, py, w, h, 4 * k);
    g.fill(); g.stroke();
    g.textAlign = 'center';
    g.font = `700 ${kanaSize}px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif`;
    g.fillStyle = target ? '#ffdf9a' : '#f7f1ea';
    g.fillText(word, px + w / 2, py + 3 * k + kanaSize);
    g.font = `600 ${romaSize}px ui-monospace,"JetBrains Mono",monospace`;
    const total = g.measureText(guide.done + guide.rest).width;
    let rx = px + w / 2 - total / 2;
    g.textAlign = 'left';
    g.fillStyle = '#ff9a3c';
    g.fillText(guide.done, rx, py + 5 * k + kanaSize + romaSize);
    rx += g.measureText(guide.done).width;
    g.fillStyle = target ? '#ffffff' : '#d9cfe6';
    g.fillText(guide.rest, rx, py + 5 * k + kanaSize + romaSize);
    return { x: px, y: py, w, h };
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  // 狙っている敵の照準（四隅のかぎ）
  function reticle(g, x, y, r, t) {
    const k = r + Math.sin(t * 8) * 1.2;
    g.strokeStyle = '#ffdf9a';
    g.lineWidth = 1.6;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
      g.beginPath();
      g.moveTo(x + sx * k, y + sy * (k - 5)); g.lineTo(x + sx * k, y + sy * k); g.lineTo(x + sx * (k - 5), y + sy * k);
      g.stroke();
    });
  }

  // 弾の筋と、銃口・当たった所の火花
  function tracer(g, x1, y1, x2, y2, a, color) {
    g.globalAlpha = a;
    g.strokeStyle = color;
    g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.globalAlpha = 1;
  }

  function spark(g, x, y, r, a, color) {
    g.globalAlpha = a;
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * TAU, rr = i % 2 ? r * 0.35 : r;
      g.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
    }
    g.closePath(); g.fill();
    g.globalAlpha = 1;
  }

  // 銃身の向きから光の軸を決める。残光は反動よりも早く小さくする。
  function lantern(g, chamber, muzzle, hero, recoil) {
    const color = hero === 'ginba_rino' ? '#48eeff' : hero === 'rin' ? '#c488ff' : '#ff942e';
    const power = Math.min(1, recoil * recoil);
    g.save();
    g.globalCompositeOperation = 'lighter';
    function glow([x, y], radius, strength) {
      const fill = g.createRadialGradient(x, y, 0, x, y, radius);
      fill.addColorStop(0, color);
      fill.addColorStop(1, color + '00');
      g.fillStyle = fill;
      g.globalAlpha = strength;
      g.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
    }
    glow(chamber, 10 + power * 10, 0.32 + power * 0.5);
    if (power > 0.02) {
      glow(muzzle, 28 * power, 0.87 * power);
      g.translate(...muzzle);
      g.rotate(Math.atan2(muzzle[1] - chamber[1], muzzle[0] - chamber[0]));
      g.scale((hero === 'rin' ? 2.9 : 2) * power, power);
      spark(g, 3, 0, 9, power, '#fff1c2');
    }
    g.restore();
  }

  function lifeBar(g, e, y) {
    const width = e.def.boss ? 78 : 32;
    const left = e.x - width / 2;
    g.fillStyle = '#120e1c';
    g.fillRect(left - 1, y - 1, width + 2, 5);
    g.fillStyle = e.kind === 'banjin' && !e.wordIndex ? '#9fe7ff' : '#ffcc83';
    g.fillRect(left, y, width * Math.max(0, e.hp / e.hpMax), 3);
  }

  const KUArt = {
    preload, lantern, lifeBar, portrait, crosshair,
    W, H, HORIZON, NEAR_Y, COVER_TOP, depthY, depthScale,
    background, cover, enemy, enemyTop, chargeMark, plate, reticle, tracer, spark, flame, roundRect,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = KUArt;
  else window.KUArt = KUArt;
})();
