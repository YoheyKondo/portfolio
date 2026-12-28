// カガリタビ: 背景・地形・敵・ボス・拾い物・技の光を、キャンバスのグラデーションと曲線で描く（敵とマップは暫定）。
// 主人公だけは作者のキャラ素材（chars/hero.webp）を game.js が貼る。
// 背景の遠景と中景はステージを始めるときに 1 度だけ別のキャンバスに描いておき、毎回はそれを横にずらして貼るだけにする
// （Why not 毎回描く: ぼかしの光や木を毎回描くとスマホで重い）。
(function () {
  'use strict';
  const NS = window.Kagari;
  const { VIEW, rng } = NS;
  const W = VIEW.w;
  const H = VIEW.h;
  const RES = 2; // 先に描いておく背景の解像度（ゲーム画面の点の何倍か）
  const TAU = Math.PI * 2;

  function layer(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w * RES;
    c.height = h * RES;
    const g = c.getContext('2d');
    g.scale(RES, RES);
    draw(g, w, h);
    return c;
  }

  function vgrad(g, y0, y1, stops) {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    stops.forEach(([o, c]) => gr.addColorStop(o, c));
    return gr;
  }

  // 横につながる遠景: 幅 tw の中に描き、端からはみ出す物は反対側にも描く
  function wrap(tw, x, fn) {
    fn(x);
    if (x < 80) fn(x + tw);
    if (x > tw - 80) fn(x - tw);
  }

  function glow(g, color, blur, fn) {
    g.save();
    g.shadowColor = color;
    g.shadowBlur = blur;
    fn();
    g.restore();
  }

  // なだらかな丘の帯
  function hills(g, tw, base, amp, waves, fill, seed) {
    const r = rng(seed);
    const ph = [r() * TAU, r() * TAU];
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= tw; x += 6) {
      const k = (x / tw) * TAU;
      g.lineTo(x, base - Math.sin(k * waves + ph[0]) * amp - Math.sin(k * waves * 2.3 + ph[1]) * amp * 0.35);
    }
    g.lineTo(tw, H);
    g.fill();
  }

  // 針葉樹のかげ
  function pine(g, x, base, h, fill) {
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(x, base - h);
    for (let i = 0; i < 4; i++) {
      const y = base - h + (h * (i + 1)) / 4.4;
      const w = (h * (i + 1)) / 7;
      g.lineTo(x + w, y);
      g.lineTo(x + w * 0.45, y);
    }
    g.lineTo(x + h / 12, base);
    g.lineTo(x - h / 12, base);
    for (let i = 3; i >= 0; i--) {
      const y = base - h + (h * (i + 1)) / 4.4;
      const w = (h * (i + 1)) / 7;
      g.lineTo(x - w * 0.45, y);
      g.lineTo(x - w, y);
    }
    g.closePath();
    g.fill();
  }

  function stars(g, tw, n, maxY, seed) {
    const r = rng(seed);
    for (let i = 0; i < n; i++) {
      g.fillStyle = `rgba(255,248,230,${0.25 + r() * 0.6})`;
      const s = r() < 0.12 ? 2 : 1;
      g.fillRect(r() * tw, r() * maxY, s, s);
    }
  }

  // 遠くの篝火（消えた塔）
  function beaconTower(g, x, base, h, lit) {
    g.fillStyle = '#1a1424';
    g.fillRect(x - 4, base - h, 8, h);
    g.fillRect(x - 9, base - h - 4, 18, 5);
    if (lit) {
      glow(g, '#ffae4a', 12, () => {
        g.fillStyle = '#ffcf7a';
        g.beginPath();
        g.ellipse(x, base - h - 8, 3, 5, 0, 0, TAU);
        g.fill();
      });
    }
  }

  // ---------- 背景（テーマごと） ----------
  const THEMES = {
    field: {
      sky: [[0, '#1b1538'], [0.5, '#5a3462'], [0.8, '#c2625a'], [1, '#f2a35e']],
      ground: ['#5b4a3a', '#2c2219'],
      grass: '#8fae5a',
      plat: ['#a0784e', '#6a4a2c'],
      accent: '#b98bff',
      fog: '#f0c8b022',
      far(g, tw) {
        stars(g, tw, 40, 70, 3);
        glow(g, '#ffd59a', 24, () => {
          g.fillStyle = '#ffe6b8';
          g.beginPath();
          g.arc(tw * 0.62, 168, 22, 0, TAU);
          g.fill();
        });
        hills(g, tw, 186, 14, 3, '#6a3f5e', 11);
        for (const x of [120, 430, 760]) beaconTower(g, x, 184, 26, false);
        hills(g, tw, 204, 10, 4, '#4b2e48', 12);
      },
      mid(g, tw) {
        const r = rng(21);
        hills(g, tw, 218, 8, 5, '#3a2a30', 13);
        for (let x = 10; x < tw; x += 30 + r() * 70) {
          const bx = x;
          const h = 30 + r() * 40;
          wrap(tw, bx, (xx) => {
            // ひとりぼっちの木
            g.fillStyle = '#2a1d24';
            g.fillRect(xx - 2, 230 - h, 4, h);
            g.beginPath();
            g.ellipse(xx, 230 - h, 14 + h * 0.15, 10 + h * 0.1, 0, 0, TAU);
            g.fill();
          });
          x += 60;
        }
        // 草の穂
        g.strokeStyle = '#7a8a4a66';
        g.lineWidth = 1;
        for (let x = 0; x < tw; x += 5) {
          g.beginPath();
          g.moveTo(x, 230);
          g.lineTo(x + 2, 222 - r() * 6);
          g.stroke();
        }
      },
    },
    forest: {
      sky: [[0, '#0a1420'], [0.6, '#1c3440'], [1, '#3e5a5a']],
      ground: ['#3a4a36', '#1a2218'],
      grass: '#6f9a6a',
      plat: ['#7a6a4a', '#4a3e2a'],
      accent: '#b98bff',
      fog: '#d8f0ec2e',
      far(g, tw) {
        stars(g, tw, 30, 60, 5);
        const r = rng(5);
        for (let x = 0; x < tw; x += 14 + r() * 18) {
          const bx = x;
          const h = 70 + r() * 60;
          wrap(tw, bx, (xx) => pine(g, xx, 212, h, '#1e3238'));
        }
        g.fillStyle = vgrad(g, 150, 220, [[0, '#9fc8c000'], [1, '#9fc8c055']]);
        g.fillRect(0, 150, tw, 70);
      },
      mid(g, tw) {
        const r = rng(9);
        for (let x = 0; x < tw; x += 40 + r() * 50) {
          const bx = x;
          const h = 120 + r() * 70;
          wrap(tw, bx, (xx) => pine(g, xx, 236, h, '#0f1c1c'));
        }
        // ほたる
        for (let i = 0; i < 26; i++) {
          const x = r() * tw;
          const y = 120 + r() * 100;
          glow(g, '#d9ff9a', 6, () => {
            g.fillStyle = '#e8ffb8';
            g.fillRect(x, y, 1.5, 1.5);
          });
        }
      },
    },
    quarry: {
      sky: [[0, '#2a2240'], [0.55, '#6a5a7a'], [1, '#c8a88a']],
      ground: ['#7a6a5c', '#3a3028'],
      grass: '#b8a890',
      plat: ['#9a8a7a', '#5e5248'],
      accent: '#b98bff',
      fog: '#f4e8dc26',
      far(g, tw) {
        // 切り立った岩山
        const r = rng(3);
        g.fillStyle = '#5a4a62';
        g.beginPath();
        g.moveTo(0, H);
        let x = 0;
        while (x <= tw) {
          g.lineTo(x, 120 + r() * 60);
          x += 30 + r() * 40;
          g.lineTo(x, 110 + r() * 50);
        }
        g.lineTo(tw, H);
        g.fill();
        g.fillStyle = vgrad(g, 140, 220, [[0, '#c8a88a00'], [1, '#c8a88a88']]);
        g.fillRect(0, 140, tw, 80);
      },
      mid(g, tw) {
        const r = rng(17);
        for (let x = 0; x < tw; x += 90 + r() * 80) {
          const bx = x;
          const h = 60 + r() * 50;
          const w = 50 + r() * 40;
          wrap(tw, bx, (xx) => {
            // 切り出した石の段
            g.fillStyle = '#4a3e3a';
            for (let k = 0; k < 3; k++) g.fillRect(xx + k * 8, 230 - h + k * (h / 3), w - k * 16, h / 3 + 1);
            g.fillStyle = '#6a5a52';
            for (let k = 0; k < 3; k++) g.fillRect(xx + k * 8, 230 - h + k * (h / 3), w - k * 16, 2);
          });
        }
        // 古い木の足場（やぐら）
        g.strokeStyle = '#3a2c24';
        g.lineWidth = 2;
        for (let x = 40; x < tw; x += 240) {
          g.strokeRect(x, 150, 40, 80);
          g.beginPath();
          g.moveTo(x, 150);
          g.lineTo(x + 40, 230);
          g.moveTo(x + 40, 150);
          g.lineTo(x, 230);
          g.stroke();
        }
      },
    },
    tower: {
      sky: [[0, '#07060f'], [0.6, '#18122e'], [1, '#2c1c40']],
      ground: ['#3a3348', '#1a1622'],
      grass: '#8a7aa8',
      plat: ['#6a5a7a', '#3e3450'],
      accent: '#b98bff',
      fog: '#c8b8ff1c',
      far(g, tw) {
        stars(g, tw, 90, 150, 7);
        glow(g, '#e8e0ff', 20, () => {
          g.fillStyle = '#f0ecff';
          g.beginPath();
          g.arc(tw * 0.25, 50, 12, 0, TAU);
          g.fill();
        });
      },
      mid(g, tw) {
        // 塔の壁（石積み）と、消えた燭台の並ぶ窓
        g.fillStyle = vgrad(g, 60, 230, [[0, '#231c36'], [1, '#15111f']]);
        g.fillRect(0, 70, tw, 160);
        g.strokeStyle = '#2e2644';
        g.lineWidth = 1;
        for (let y = 80; y < 230; y += 14) {
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(tw, y);
          g.stroke();
          const off = (y / 14) % 2 ? 0 : 16;
          for (let x = off; x < tw; x += 32) {
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x, y + 14);
            g.stroke();
          }
        }
        for (let x = 60; x < tw; x += 160) {
          g.fillStyle = '#0a0812';
          g.beginPath();
          g.moveTo(x - 14, 170);
          g.lineTo(x - 14, 120);
          g.arc(x, 120, 14, Math.PI, 0);
          g.lineTo(x + 14, 170);
          g.fill();
          g.fillStyle = '#8a7aa833';
          g.fillRect(x - 10, 150, 20, 2);
        }
      },
    },
  };

  function makeBackdrop(theme) {
    const T = THEMES[theme] || THEMES.field;
    const tw = 960;
    const far = layer(tw, H, (g) => T.far(g, tw));
    const mid = layer(tw, H, (g) => T.mid(g, tw));
    let skyGrad = null;
    function tile(ctx, img, off) {
      const x = -(((off % tw) + tw) % tw);
      ctx.drawImage(img, x, 0, tw, H);
      ctx.drawImage(img, x + tw, 0, tw, H);
    }
    return {
      theme: T,
      draw(ctx, camX) {
        if (!skyGrad) skyGrad = vgrad(ctx, 0, H, T.sky);
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, W, H);
        tile(ctx, far, camX * 0.15);
        tile(ctx, mid, camX * 0.45);
      },
      // 霧の帯（体や地形の手前にうっすら流す）
      front(ctx, t) {
        ctx.fillStyle = T.fog;
        for (let k = 0; k < 3; k++) {
          const y = 196 + k * 16;
          const x = -((t * (0.3 + k * 0.15) + k * 140) % 320);
          for (let i = x; i < W; i += 320) {
            ctx.beginPath();
            ctx.ellipse(i + 160, y, 150, 9, 0, 0, TAU);
            ctx.fill();
          }
        }
      },
    };
  }

  // ---------- 地形 ----------
  function drawSolid(ctx, s, T, camX) {
    const x = s.x - camX;
    if (x > W || x + s.w < 0) return;
    if (s.oneway) {
      // 木の板の足場
      ctx.fillStyle = vgrad(ctx, s.y, s.y + s.h, [[0, T.plat[0]], [1, T.plat[1]]]);
      ctx.beginPath();
      ctx.roundRect(x, s.y, s.w, s.h, 3);
      ctx.fill();
      ctx.fillStyle = '#00000033';
      for (let k = 18; k < s.w; k += 18) ctx.fillRect(x + k, s.y + 1, 1, s.h - 2);
      ctx.fillStyle = '#ffffff33';
      ctx.fillRect(x + 2, s.y + 1, s.w - 4, 1.5);
      return;
    }
    ctx.fillStyle = vgrad(ctx, s.y, s.y + s.h, [[0, T.ground[0]], [1, T.ground[1]]]);
    ctx.fillRect(x, s.y, s.w, s.h);
    // 上のふちの草（または苔）
    ctx.fillStyle = T.grass;
    ctx.fillRect(x, s.y, s.w, 3);
    ctx.globalAlpha = 0.5;
    const start = Math.ceil(s.x / 7) * 7;
    for (let k = start; k < s.x + s.w - 2; k += 7) ctx.fillRect(k - camX, s.y - 2 + ((k / 7) % 2), 2, 3);
    ctx.globalAlpha = 1;
    // 土の中の小石
    ctx.fillStyle = '#00000026';
    const st = Math.ceil(s.x / 26) * 26;
    for (let k = st; k < s.x + s.w - 4; k += 26) ctx.fillRect(k - camX, s.y + 10 + ((k / 26) % 3) * 8, 4, 2);
    if (s.kind === 'step') {
      ctx.fillStyle = '#ffffff12';
      ctx.fillRect(x, s.y, 2, s.h);
      ctx.fillRect(x + s.w - 2, s.y, 2, s.h);
    }
  }

  // ---------- 敵（暫定） ----------
  function blob(ctx, cx, cy, r, t, wob) {
    ctx.beginPath();
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * TAU;
      const rr = r * (1 + Math.sin(a * 3 + t * 0.12) * wob + Math.sin(a * 5 - t * 0.17) * wob * 0.6);
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr * 0.85;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }

  function eyes(ctx, cx, cy, face, gap, size, color) {
    for (const s of [-1, 1]) {
      ctx.fillStyle = color || '#fff6e0';
      ctx.beginPath();
      ctx.ellipse(cx + s * gap + face * 2, cy, size, size * 0.8, 0, 0, TAU);
      ctx.fill();
    }
  }

  function drawEnemy(ctx, e, camX, t) {
    const x = e.x - camX;
    if (x < -60 || x > W + 60) return;
    const blink = e.flash > 0 && (e.flash >> 1) % 2 === 0;
    ctx.save();
    if (e.dying) ctx.globalAlpha = Math.max(0, e.dying / 20);
    if (e.type === 'kiri') {
      // 霧の子: 灰色の霧のかたまり。黄色い目
      const sway = Math.sin(e.t * 0.1) * 2;
      const cy = e.y - 14;
      ctx.fillStyle = '#00000033';
      ctx.beginPath();
      ctx.ellipse(x, e.y, 12, 3, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = blink ? '#ffffff' : '#9a94b4cc';
      blob(ctx, x + sway * 0.5, cy, 15, t + e.seed, 0.1);
      ctx.fill();
      ctx.fillStyle = blink ? '#ffeefa' : '#c8c2e0dd';
      blob(ctx, x - 3 + sway, cy - 4, 9, t + e.seed + 7, 0.12);
      ctx.fill();
      eyes(ctx, x, cy - 1, e.face, 5, 2.6, '#ffe46a');
    } else if (e.type === 'hibana') {
      // 火の粉こうもり: 羽ばたく紫の炎
      const cy = e.y - 10;
      const flap = Math.sin(t * 0.5 + e.seed);
      ctx.fillStyle = blink ? '#ffffff' : '#6a3a9a';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(x + s * 4, cy);
        ctx.quadraticCurveTo(x + s * 14, cy - 10 * flap - 4, x + s * 20, cy - 2 * flap);
        ctx.quadraticCurveTo(x + s * 12, cy + 2, x + s * 4, cy + 4);
        ctx.fill();
      }
      glow(ctx, '#c88aff', 10, () => {
        const gr = ctx.createRadialGradient(x, cy, 1, x, cy, 9);
        gr.addColorStop(0, blink ? '#ffffff' : '#ffd0ff');
        gr.addColorStop(1, '#8a3ac8');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.moveTo(x, cy - 12);
        ctx.quadraticCurveTo(x + 8, cy - 2, x + 6, cy + 5);
        ctx.quadraticCurveTo(x, cy + 9, x - 6, cy + 5);
        ctx.quadraticCurveTo(x - 8, cy - 2, x, cy - 12);
        ctx.fill();
      });
      ctx.fillStyle = e.alert ? '#ff4a6a' : '#2a0a3a';
      ctx.fillRect(x - 3 + e.face, cy, 2, 2);
      ctx.fillRect(x + 1 + e.face, cy, 2, 2);
    } else if (e.type === 'ishi') {
      // 石の番人: 積んだ石に霧の目。霧の玉を吐く
      const top = e.y - 44;
      const charge = e.charge || 0;
      const stones = [[0, 14, 16], [-1, 12, 30], [1, 9, 41]];
      for (const [dx, r, y] of stones) {
        const gr = ctx.createLinearGradient(x - r, 0, x + r, 0);
        gr.addColorStop(0, blink ? '#ffffff' : '#8a8090');
        gr.addColorStop(1, blink ? '#ffe0f4' : '#4a4252');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.ellipse(x + dx * 2, e.y - y + 8, r, r * 0.75, 0, 0, TAU);
        ctx.fill();
      }
      glow(ctx, '#b98bff', 8 + charge * 10, () => {
        ctx.fillStyle = charge > 0.5 ? '#f0d0ff' : '#b98bff';
        ctx.beginPath();
        ctx.ellipse(x + e.face * 4, top + 12, 3.5 + charge * 2, 2.5, 0, 0, TAU);
        ctx.fill();
      });
    }
    ctx.restore();
  }

  // 霧の玉（石の番人とボスの弾）
  function drawOrb(ctx, p, camX, t) {
    const x = p.x - camX;
    glow(ctx, p.color || '#b98bff', 10, () => {
      const gr = ctx.createRadialGradient(x - 2, p.y - 2, 1, x, p.y, p.r);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.4, p.color || '#c8a8ff');
      gr.addColorStop(1, '#3a2a5a00');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, p.y, p.r * (1 + Math.sin(t * 0.4) * 0.08), 0, TAU);
      ctx.fill();
    });
  }

  // ---------- ボス（霧の主クロギリ。暫定の姿） ----------
  function drawBoss(ctx, b, camX, t) {
    const x = b.x - camX;
    const y = b.y;
    const blink = b.flash > 0 && (b.flash >> 1) % 2 === 0;
    const sh = b.shake ? Math.sin(t * 2) * b.shake : 0;
    ctx.save();
    if (b.dying) ctx.globalAlpha = Math.max(0, b.dying / 90);
    ctx.translate(x + sh, y);
    ctx.fillStyle = '#00000055';
    ctx.beginPath();
    ctx.ellipse(0, 0, 60, 9, 0, 0, TAU);
    ctx.fill();
    // 体（渦を巻く黒い霧）
    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = blink ? '#ffffff' : ['#1a1428ee', '#2a2040dd', '#3a2e56cc', '#4a3c6ab0'][k];
      blob(ctx, Math.sin(t * 0.03 + k) * 4, -64 - k * 10, 52 - k * 9, t + k * 13, 0.09);
      ctx.fill();
    }
    // 腕
    ctx.strokeStyle = blink ? '#ffffff' : '#2a2040';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 40, -80);
      ctx.quadraticCurveTo(s * 74, -70 + Math.sin(t * 0.08 + s) * 10 - (b.roar ? 20 : 0), s * 64, -24);
      ctx.stroke();
    }
    // 目
    const col = b.phase === 2 ? '#ff5a7a' : '#ffe46a';
    glow(ctx, col, 14, () => {
      ctx.fillStyle = col;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(s * 16 + b.face * 4, -92, 7 + (b.charge || 0) * 3, 4, s * 0.2, 0, TAU);
        ctx.fill();
      }
    });
    // 口
    ctx.fillStyle = '#0a0612';
    ctx.beginPath();
    ctx.ellipse(b.face * 4, -64, 14, b.roar ? 10 : 4, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // ---------- 拾い物・置物 ----------
  function gemShape(ctx, x, y, s) {
    ctx.beginPath();
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + s * 0.8, y - s * 0.3);
    ctx.lineTo(x, y + s);
    ctx.lineTo(x - s * 0.8, y - s * 0.3);
    ctx.closePath();
  }

  function drawItem(ctx, it, camX, t) {
    const x = it.x - camX;
    if (x < -30 || x > W + 30) return;
    const y = it.y - 8 + Math.sin(t * 0.08 + it.x) * 2;
    if (it.type === 'gem') {
      glow(ctx, '#b98bff', 8, () => {
        ctx.fillStyle = '#a070e8';
        gemShape(ctx, x, y, 6);
        ctx.fill();
        ctx.fillStyle = '#e8d8ff';
        gemShape(ctx, x - 1, y - 2, 2.5);
        ctx.fill();
      });
    } else if (it.type === 'heart') {
      glow(ctx, '#ff4f6a', 10, () => {
        ctx.fillStyle = '#ff5a72';
        ctx.beginPath();
        ctx.moveTo(x, y + 6);
        ctx.bezierCurveTo(x - 12, y - 2, x - 6, y - 12, x, y - 5);
        ctx.bezierCurveTo(x + 6, y - 12, x + 12, y - 2, x, y + 6);
        ctx.fill();
      });
    } else if (it.type === 'crystal') {
      const yy = it.y - 18 + Math.sin(t * 0.05) * 3;
      glow(ctx, '#c8a0ff', 18, () => {
        const gr = ctx.createLinearGradient(x - 10, yy - 16, x + 10, yy + 16);
        gr.addColorStop(0, '#f4e8ff');
        gr.addColorStop(0.5, '#a070e8');
        gr.addColorStop(1, '#4a2a8a');
        ctx.fillStyle = gr;
        gemShape(ctx, x, yy, 15);
        ctx.fill();
      });
      ctx.fillStyle = '#ffffffaa';
      for (let i = 0; i < 4; i++) {
        const a = t * 0.04 + i * 1.57;
        ctx.fillRect(x + Math.cos(a) * 20, yy + Math.sin(a) * 8, 2, 2);
      }
    }
  }

  // 篝火（ともすと燃える）
  function drawCheckpoint(ctx, cx, camX, on, t) {
    const x = cx - camX;
    if (x < -40 || x > W + 40) return;
    ctx.fillStyle = '#3a2c24';
    ctx.fillRect(x - 2, 206, 4, 24);
    ctx.beginPath();
    ctx.moveTo(x - 12, 196);
    ctx.lineTo(x + 12, 196);
    ctx.lineTo(x + 7, 208);
    ctx.lineTo(x - 7, 208);
    ctx.fill();
    ctx.fillStyle = '#5a4a3a';
    ctx.fillRect(x - 12, 195, 24, 2);
    if (on) {
      glow(ctx, '#ffae4a', 16, () => {
        for (let k = 0; k < 3; k++) {
          const h = 14 + Math.sin(t * 0.3 + k * 2) * 3 - k * 3;
          ctx.fillStyle = ['#ff7a2a', '#ffb44a', '#fff0b0'][k];
          ctx.beginPath();
          ctx.moveTo(x - 8 + k * 3, 196);
          ctx.quadraticCurveTo(x - 6 + k * 2, 196 - h * 0.6, x + Math.sin(t * 0.2 + k) * 2, 196 - h);
          ctx.quadraticCurveTo(x + 6 - k * 2, 196 - h * 0.6, x + 8 - k * 3, 196);
          ctx.fill();
        }
      });
    } else {
      ctx.fillStyle = '#6a5a6a';
      ctx.fillRect(x - 6, 192, 12, 4);
    }
  }

  function drawSign(ctx, sx, camX) {
    const x = sx - camX;
    if (x < -30 || x > W + 30) return;
    ctx.fillStyle = '#4a3a2c';
    ctx.fillRect(x - 1.5, 208, 3, 22);
    ctx.fillStyle = '#e8d8b8';
    ctx.beginPath();
    ctx.roundRect(x - 10, 196, 20, 14, 2);
    ctx.fill();
    ctx.fillStyle = '#6a3a9a';
    ctx.fillRect(x - 1, 199, 2, 5);
    ctx.fillRect(x - 1, 206, 2, 2);
  }

  // ゴール（紫に光る石の門）
  function drawGoal(ctx, gx, camX, t, color) {
    const x = gx - camX;
    if (x < -60 || x > W + 60) return;
    const gr = ctx.createLinearGradient(0, 140, 0, 230);
    gr.addColorStop(0, color + '00');
    gr.addColorStop(1, color + '77');
    ctx.fillStyle = gr;
    ctx.fillRect(x - 18, 140, 36, 90);
    ctx.fillStyle = '#5a5060';
    ctx.fillRect(x - 28, 150, 10, 80);
    ctx.fillRect(x + 18, 150, 10, 80);
    ctx.fillRect(x - 32, 140, 64, 12);
    glow(ctx, color, 14, () => {
      ctx.fillStyle = color;
      gemShape(ctx, x, 146, 5);
      ctx.fill();
    });
    for (let i = 0; i < 5; i++) {
      const py = 230 - ((t * 1.1 + i * 18) % 88);
      ctx.fillStyle = '#ffffffaa';
      ctx.fillRect(x - 12 + ((i * 7) % 24), py, 2, 2);
    }
  }

  // ---------- 技の光 ----------
  // 待機の横姿と正面だけ、切り出したこまの左上から測った支点と輪郭を使う。
  // 髪型も裾の位置も主人公ごとに違うため、ほかの主人公の切り分けは使わない。
  const idleParts = {
    momiji: [
      [[12, 34, 'M0 32H16L21 91H0Z'], [43, 95, 'M44 94L60 105V156H48Z']],
      [[38, 30, 'M24 29L33 30L32 76H24Z M45 27L51 25L61 69H55Z'], [60, 95, 'M52 95L67 92L84 131L73 161H61Z']],
    ],
    rin: [
      [[30, 33, 'M25 34L32 31L49 55L45 60Z'], [32, 98, 'M0 100H13V130H0Z M42 98H60V130H44Z']],
      [[52, 28, 'M38 27H44L47 56H41Z M58 27H64L70 57H64Z'], [52, 96, 'M23 96H34L28 130H12Z M70 96H77L94 125H77Z']],
    ],
  };

  function idleLayers(hero, fi, front) {
    const [x, y, w, h] = hero.frames[fi];
    const make = () => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c.getContext('2d');
    };
    const base = make();
    base.drawImage(hero.sheet, x, y, w, h, 0, 0, w, h);
    const parts = idleParts[hero.id][front ? 1 : 0].map(([px, py, outline]) => {
      const path = new Path2D(outline);
      const g = make();
      // 回転時に継ぎ目が透けないよう、もとの絵を内側に数点重ねる。
      g.fill(path);
      g.lineWidth = 5;
      g.stroke(path);
      g.globalCompositeOperation = 'source-in';
      g.drawImage(hero.sheet, x, y, w, h, 0, 0, w, h);
      base.globalCompositeOperation = 'destination-out';
      base.fill(path);
      return { px, py, image: g.canvas };
    });
    return { body: base.canvas, parts };
  }

  function drawIdle(ctx, hero, fi, front, motion) {
    const [, , w, h, ax, ay] = hero.frames[fi];
    // 毎回輪郭を切り抜くとスマホで重くなる。絵は主人公・姿勢ごとに一度だけ分ける。
    hero.layers ??= {};
    const { body, parts } = hero.layers[fi] ??= idleLayers(hero, fi, front);
    const ankle = Math.round(ay * 0.82);
    ctx.translate(-ax, -ay);
    ctx.drawImage(body, 0, ankle - 3, w, h - ankle + 3, 0, ankle - 3, w, h - ankle + 3);
    ctx.translate(ax, ankle - motion.lift);
    ctx.rotate(motion.lean);
    ctx.translate(-ax, -ankle);
    ctx.drawImage(body, 0, 0, w, ankle, 0, 0, w, ankle);
    parts.forEach(({ px, py, image }, i) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(i ? motion.hem.pos * 0.023 : motion.hair.pos * 0.029);
      ctx.drawImage(image, -px, -py);
      ctx.restore();
    });
  }

  function drawCutin(ctx, image, knee, t, right) {
    if (!image?.naturalWidth || t < 1 || t >= 16) return;
    const reveal = Math.min(1, t / 4, (16 - t) / 5);
    ctx.save();
    ctx.translate(right ? W : 0, 12);
    ctx.scale(right ? -1 : 1, 1);
    ctx.translate(-175 * (1 - reveal) ** 2, 0);
    ctx.globalAlpha = reveal;
    ctx.beginPath();
    ctx.moveTo(0, 7);
    ctx.lineTo(177, 0);
    ctx.lineTo(140, 51);
    ctx.lineTo(0, 62);
    ctx.closePath();
    ctx.fillStyle = vgrad(ctx, 0, 62, [[0, '#201739'], [0.6, '#8652ae'], [1, '#281939']]);
    ctx.fill();
    ctx.strokeStyle = '#ffd494';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.clip();
    ctx.fillStyle = '#e1baff66';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(0, 10 + i * 8, 160 - i * 3, i % 2 ? 0.6 : 1.5);
    }
    ctx.drawImage(image, knee ? 176 : 0, 0, 176, 144, 17 + t * 0.55, -21, 132, 108);
    ctx.restore();
  }

  function drawFx(ctx, f, camX) {
    const x = f.x - camX;
    const k = f.t / f.life; // 0 → 1
    ctx.save();
    if (f.kind === 'impact') {
      // 拳や足が当たった所に広がる光
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = f.color || '#ffffff';
      ctx.lineWidth = 2.5 * (1 - k) + 0.5;
      ctx.beginPath();
      ctx.arc(x, f.y, 4 + k * (f.r || 14), 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = i * 0.785 + (f.seed || 0);
        ctx.moveTo(x + Math.cos(a) * (3 + k * 8), f.y + Math.sin(a) * (3 + k * 8));
        ctx.lineTo(x + Math.cos(a) * (8 + k * (f.r || 14)), f.y + Math.sin(a) * (8 + k * (f.r || 14)));
      }
      ctx.stroke();
    } else if (f.kind === 'ring') {
      ctx.globalAlpha = 1 - k;
      glow(ctx, f.color, 14, () => {
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 5 * (1 - k) + 1;
        ctx.beginPath();
        ctx.ellipse(x, f.y, f.r * (0.3 + k), f.r * (0.3 + k) * 0.4, 0, 0, TAU);
        ctx.stroke();
      });
    } else if (f.kind === 'kick') {
      const [x0, y0, x1, y1, x2, y2, x3, y3] = f.path;
      ctx.translate(x, f.y);
      ctx.scale(f.dir, 1);
      // 靴先が通った弧を細く残す。手前は淡く、伸ばし切った先だけ光らせる。
      const fade = ctx.createLinearGradient(x0, y0, x3, y3);
      fade.addColorStop(0, '#ffd39200');
      fade.addColorStop(0.65, f.color);
      fade.addColorStop(1, '#fff9df');
      ctx.strokeStyle = fade;
      ctx.lineCap = 'round';
      for (const width of [7, 2]) {
        ctx.globalAlpha = (width === 7 ? 0.28 : 0.92) * (1 - k);
        ctx.lineWidth = width * (1 - k);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(x1, y1, x2, y2, x3, y3);
        ctx.stroke();
      }
    } else if (f.kind === 'swing') {
      // 拳や足の振り抜きの弧。先が速く伸び、根もとから消える（こまの間の動きを目に補わせる）
      const head = -1.15 + 1.9 * Math.min(1, k * 2.2);
      const tail = -1.15 + 1.9 * Math.max(0, (k - 0.25) / 0.75);
      if (head > tail + 0.02) {
        ctx.translate(x, f.y);
        ctx.scale(f.dir, f.low ? 0.35 : 0.5);
        ctx.globalAlpha = 0.9 * (1 - k);
        ctx.strokeStyle = f.color || '#fff4e0';
        ctx.lineCap = 'round';
        for (let i = 0; i < 3; i++) {
          // 内側ほど細く薄く重ねて、刃のような三日月にする
          ctx.lineWidth = (4 - i * 1.2) * (1 - k * 0.6);
          ctx.globalAlpha = (0.9 - i * 0.25) * (1 - k);
          ctx.beginPath();
          ctx.arc(-f.r * 0.15 * i, 0, f.r * (1 - i * 0.12), tail, head);
          ctx.stroke();
        }
      }
    } else if (f.kind === 'spark') {
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = f.color || '#fff4c8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = i * 1.047 + f.seed;
        ctx.moveTo(x + Math.cos(a) * 3, f.y + Math.sin(a) * 3);
        ctx.lineTo(x + Math.cos(a) * (6 + k * 12), f.y + Math.sin(a) * (6 + k * 12));
      }
      ctx.stroke();
    } else if (f.kind === 'dust') {
      ctx.globalAlpha = (1 - k) * 0.6;
      ctx.fillStyle = '#e8e2d8';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(x + (i - 1.5) * 6 * (1 + k) * f.dir, f.y - 2 - k * 4, 3 + k * 3, 0, TAU);
        ctx.fill();
      }
    } else if (f.kind === 'pop') {
      ctx.globalAlpha = 1 - k;
      ctx.font = '700 11px "Space Grotesk", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#00000088';
      ctx.fillText(f.text, x + 1, f.y - k * 16 + 1);
      ctx.fillStyle = f.color || '#e8d8ff';
      ctx.fillText(f.text, x, f.y - k * 16);
    }
    ctx.restore();
  }

  // 技の弾（紫晶の光）
  function drawShot(ctx, p, camX, t) {
    const x = p.x - camX;
    ctx.save();
    ctx.translate(x, p.y);
    ctx.scale(p.dir, 1);
    glow(ctx, '#b98bff', 16, () => {
      const gr = ctx.createLinearGradient(-30, 0, 14, 0);
      gr.addColorStop(0, '#6a3ac800');
      gr.addColorStop(0.6, '#b98bff');
      gr.addColorStop(1, '#ffffff');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(-34, 0);
      ctx.quadraticCurveTo(-10, -10 - Math.sin(t * 0.5) * 2, 12, -4);
      ctx.quadraticCurveTo(18, 0, 12, 4);
      ctx.quadraticCurveTo(-10, 10 + Math.sin(t * 0.5) * 2, -34, 0);
      ctx.fill();
    });
    ctx.fillStyle = '#ffffff';
    gemShape(ctx, 10, 0, 4);
    ctx.fill();
    ctx.restore();
  }

  Object.assign(NS, { THEMES, makeBackdrop, drawSolid, drawEnemy, drawOrb, drawBoss, drawItem, drawCheckpoint, drawSign, drawGoal, drawFx, drawShot, drawIdle, drawCutin });
})();
