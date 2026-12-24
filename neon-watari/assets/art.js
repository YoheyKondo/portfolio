// ネオンワタリ: 絵（ドット絵にしない）。背景の重ね絵・地形・敵・ボス・拾い物・技の光を、
// キャンバスのグラデーションと曲線で描く。背景の遠景と中景はステージを始めるときに 1 度だけ別のキャンバスに描いておき、
// 毎回はそれを横にずらして貼るだけにする（ぼかしの光を毎回描くとスマホで重いため）。
(function () {
  'use strict';
  const NS = window.Neon;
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
  function wrap(g, tw, x, fn) {
    fn(x);
    if (x < 60) fn(x + tw);
    if (x > tw - 60) fn(x - tw);
  }

  function glow(g, color, blur, fn) {
    g.save();
    g.shadowColor = color;
    g.shadowBlur = blur;
    fn();
    g.restore();
  }

  function buildings(g, tw, r, o) {
    let x = 0;
    while (x < tw) {
      const bw = o.minW + r() * (o.maxW - o.minW);
      const bh = o.minH + r() * (o.maxH - o.minH);
      const bx = x;
      wrap(g, tw, bx, (xx) => {
        g.fillStyle = o.fill;
        g.fillRect(xx, o.base - bh, bw - o.gap, bh + 40);
        if (o.roof) {
          g.fillStyle = o.roof;
          g.fillRect(xx, o.base - bh, bw - o.gap, 2);
        }
      });
      if (o.windows) {
        const rr = rng(Math.floor(bx * 13 + bh));
        for (let wy = o.base - bh + 8; wy < o.base - 6; wy += o.wy) {
          for (let wx = 5; wx < bw - o.gap - 5; wx += o.wx) {
            if (rr() < o.lit) {
              const col = o.windows[Math.floor(rr() * o.windows.length)];
              wrap(g, tw, bx + wx, (xx) => {
                g.fillStyle = col;
                g.fillRect(xx, wy, o.ww, o.wh);
              });
            }
          }
        }
      }
      x += bw;
    }
  }

  // ---------- 背景（テーマごと） ----------
  const THEMES = {
    dusk: {
      sky: [[0, '#241a4a'], [0.45, '#7c3a78'], [0.75, '#e0697a'], [1, '#ffc27a']],
      ground: ['#6b4a52', '#3a2532'],
      edge: '#ffd9a0',
      plat: ['#ff6f61', '#c2364a'],
      accent: '#ffb35c',
      far(g, tw) {
        const r = rng(11);
        glow(g, '#ffcf8a', 30, () => {
          g.fillStyle = '#ffe2a8';
          g.beginPath();
          g.arc(tw * 0.3, 150, 26, 0, TAU);
          g.fill();
        });
        buildings(g, tw, r, { minW: 30, maxW: 70, minH: 40, maxH: 110, base: 200, gap: 0, fill: '#5a2d63cc' });
        buildings(g, tw, r, { minW: 40, maxW: 80, minH: 20, maxH: 70, base: 212, gap: 2, fill: '#3d1f4a', windows: ['#ffd38a88'], lit: 0.25, wx: 9, wy: 10, ww: 3, wh: 4 });
      },
      mid(g, tw) {
        const r = rng(21);
        let x = 0;
        while (x < tw) {
          const bw = 90 + r() * 70;
          const bh = 90 + r() * 50;
          const awn = r() < 0.5 ? ['#e04a4a', '#fff1dc'] : ['#2f8f7a', '#f4ecd8'];
          const bx = x;
          wrap(g, tw, bx, (xx) => {
            g.fillStyle = vgrad(g, 230 - bh, 230, [[0, '#2c1a35'], [1, '#1c1024']]);
            g.fillRect(xx, 230 - bh, bw - 4, bh);
            // 店の明かり
            g.fillStyle = vgrad(g, 190, 230, [[0, '#ffcf7a'], [1, '#ff9a4a']]);
            g.fillRect(xx + 10, 192, bw - 24, 38);
            g.fillStyle = '#2c1a3599';
            for (let k = xx + 10 + 18; k < xx + bw - 14; k += 18) g.fillRect(k, 192, 2, 38);
            // 日よけ（しま模様）
            for (let k = 0; k < bw - 4; k += 12) {
              g.fillStyle = awn[(k / 12) % 2 ? 1 : 0];
              g.beginPath();
              g.moveTo(xx + k, 180);
              g.lineTo(xx + k + 12, 180);
              g.lineTo(xx + k + 12, 190);
              g.quadraticCurveTo(xx + k + 6, 196, xx + k, 190);
              g.fill();
            }
            // 2 階の窓
            g.fillStyle = '#ffd99a';
            for (let k = xx + 14; k < xx + bw - 20; k += 26) g.fillRect(k, 230 - bh + 16, 12, 16);
          });
          // ちょうちん
          for (let k = 0; k < 3; k++) {
            const lx = bx + 18 + k * ((bw - 30) / 2);
            wrap(g, tw, lx, (xx) => glow(g, '#ffae4a', 12, () => {
              g.fillStyle = vgrad(g, 160, 176, [[0, '#ffd27a'], [1, '#ff7a3a']]);
              g.beginPath();
              g.ellipse(xx, 168, 6, 8, 0, 0, TAU);
              g.fill();
            }));
          }
          x += bw;
        }
        // 電線
        g.strokeStyle = '#1a0f2299';
        g.lineWidth = 1;
        for (let k = 0; k < 2; k++) {
          g.beginPath();
          for (let px = 0; px <= tw; px += 8) g.lineTo(px, 120 + k * 8 + Math.sin((px / tw) * TAU * 3) * 6);
          g.stroke();
        }
      },
    },
    neon: {
      sky: [[0, '#05061a'], [0.6, '#1a1146'], [1, '#3a1458']],
      ground: ['#1b1830', '#0c0a1a'],
      edge: '#7ef9ff',
      plat: ['#2de2e6', '#167f9a'],
      accent: '#ff4fb8',
      far(g, tw) {
        const r = rng(5);
        buildings(g, tw, r, { minW: 26, maxW: 60, minH: 80, maxH: 190, base: 215, gap: 2, fill: '#120f30', roof: '#3b2f7a', windows: ['#5fe1ff66', '#b98bff55', '#ff7ad966'], lit: 0.18, wx: 7, wy: 9, ww: 2, wh: 3 });
      },
      mid(g, tw) {
        const r = rng(9);
        let x = 0;
        const cols = ['#ff4fb8', '#2de2e6', '#ffe14f', '#9b6bff'];
        while (x < tw) {
          const bw = 70 + r() * 70;
          const bh = 110 + r() * 80;
          const bx = x;
          const col = cols[Math.floor(r() * cols.length)];
          const sw = 20 + r() * 30;
          const sy = 230 - bh + 20 + r() * 40;
          wrap(g, tw, bx, (xx) => {
            g.fillStyle = vgrad(g, 230 - bh, 230, [[0, '#1e1840'], [1, '#100c22']]);
            g.fillRect(xx, 230 - bh, bw - 6, bh);
            // 縦長の看板
            glow(g, col, 14, () => {
              g.strokeStyle = col;
              g.lineWidth = 2;
              g.strokeRect(xx + 8, sy, 14, sw * 2);
              for (let k = 0; k < 3; k++) g.fillRect(xx + 12, sy + 6 + k * (sw * 0.6), 6, 3);
            });
            // 横の看板
            const c2 = cols[(cols.indexOf(col) + 1) % cols.length];
            glow(g, c2, 12, () => {
              g.strokeStyle = c2;
              g.lineWidth = 2;
              g.beginPath();
              g.roundRect(xx + 30, 230 - bh + 12, Math.max(20, bw - 50), 16, 6);
              g.stroke();
            });
          });
          x += bw;
        }
      },
    },
    rain: {
      sky: [[0, '#151c2a'], [0.7, '#2d3a4f'], [1, '#4a5a70']],
      ground: ['#3a4250', '#1d222c'],
      edge: '#cfe3ff',
      plat: ['#9aa8bd', '#5a6678'],
      accent: '#9fd0ff',
      rain: true,
      far(g, tw) {
        const r = rng(3);
        buildings(g, tw, r, { minW: 30, maxW: 70, minH: 60, maxH: 150, base: 210, gap: 3, fill: '#26303f', windows: ['#ffe9a855', '#cfe3ff44'], lit: 0.2, wx: 8, wy: 10, ww: 3, wh: 3 });
        g.fillStyle = vgrad(g, 120, 220, [[0, '#4a5a7000'], [1, '#4a5a70cc']]);
        g.fillRect(0, 120, tw, 100);
      },
      mid(g, tw) {
        // 高架の橋げたと街灯
        g.fillStyle = '#1d2430';
        g.fillRect(0, 96, tw, 14);
        g.fillStyle = '#2c3646';
        g.fillRect(0, 92, tw, 4);
        for (let x = 40; x < tw; x += 160) {
          g.fillStyle = vgrad(g, 110, 230, [[0, '#262f3d'], [1, '#161b24']]);
          g.fillRect(x, 110, 22, 120);
          glow(g, '#ffe7a0', 18, () => {
            g.fillStyle = '#fff0c2';
            g.beginPath();
            g.arc(x + 11 + 50, 132, 3, 0, TAU);
            g.fill();
          });
          g.strokeStyle = '#3a4556';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(x + 61, 132);
          g.lineTo(x + 61, 230);
          g.stroke();
          g.fillStyle = '#ffe7a01a';
          g.beginPath();
          g.moveTo(x + 61, 134);
          g.lineTo(x + 35, 230);
          g.lineTo(x + 87, 230);
          g.fill();
        }
      },
    },
    roof: {
      sky: [[0, '#04050f'], [0.6, '#151441'], [1, '#2e1d5c']],
      ground: ['#2a2844', '#14132a'],
      edge: '#ffd86b',
      plat: ['#c9b06a', '#7a6431'],
      accent: '#ffd86b',
      far(g, tw) {
        const r = rng(7);
        for (let i = 0; i < 90; i++) {
          g.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.6})`;
          g.fillRect(r() * tw, r() * 140, r() < 0.15 ? 2 : 1, r() < 0.15 ? 2 : 1);
        }
        glow(g, '#fff6d0', 24, () => {
          g.fillStyle = '#fff6d8';
          g.beginPath();
          g.arc(tw * 0.7, 46, 14, 0, TAU);
          g.fill();
        });
        buildings(g, tw, r, { minW: 20, maxW: 50, minH: 20, maxH: 80, base: 222, gap: 1, fill: '#121130', windows: ['#ffe08a99', '#8ad8ff88', '#ff8ad899'], lit: 0.35, wx: 6, wy: 7, ww: 2, wh: 2 });
      },
      mid(g, tw) {
        const r = rng(17);
        for (let x = 0; x < tw; x += 120 + r() * 60) {
          // 給水塔
          g.fillStyle = '#1b1a36';
          g.fillRect(x + 20, 150, 40, 36);
          g.fillRect(x + 24, 186, 4, 44);
          g.fillRect(x + 52, 186, 4, 44);
          g.fillStyle = '#2a2850';
          g.fillRect(x + 20, 150, 40, 4);
        }
        // 手すり
        g.strokeStyle = '#3a3866';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(0, 204);
        g.lineTo(tw, 204);
        g.stroke();
        for (let x = 0; x < tw; x += 16) {
          g.beginPath();
          g.moveTo(x, 204);
          g.lineTo(x, 230);
          g.stroke();
        }
      },
    },
  };

  function makeBackdrop(theme) {
    const T = THEMES[theme] || THEMES.dusk;
    const farW = 960;
    const midW = 960;
    const far = layer(farW, H, (g) => T.far(g, farW));
    const mid = layer(midW, H, (g) => T.mid(g, midW));
    let skyGrad = null;
    const drops = [];
    if (T.rain) {
      const r = rng(1);
      for (let i = 0; i < 70; i++) drops.push({ x: r() * W, y: r() * H, s: 5 + r() * 4, l: 8 + r() * 8 });
    }
    function tile(ctx, img, tw, off) {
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
        tile(ctx, far, farW, camX * 0.15);
        tile(ctx, mid, midW, camX * 0.45);
      },
      // 雨は体や地形の手前に描く
      front(ctx, t) {
        if (!drops.length) return;
        ctx.strokeStyle = '#cfe3ff55';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const d of drops) {
          const y = (d.y + t * d.s) % (H + 20) - 20;
          const x = (d.x - t * d.s * 0.25) % W;
          const xx = x < 0 ? x + W : x;
          ctx.moveTo(xx, y);
          ctx.lineTo(xx - d.l * 0.25, y + d.l);
        }
        ctx.stroke();
      },
    };
  }

  // ---------- 地形 ----------
  function drawSolid(ctx, s, T, camX) {
    const x = s.x - camX;
    if (x > W || x + s.w < 0) return;
    if (s.oneway) {
      ctx.fillStyle = vgrad(ctx, s.y, s.y + s.h, [[0, T.plat[0]], [1, T.plat[1]]]);
      ctx.beginPath();
      ctx.roundRect(x, s.y, s.w, s.h, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff55';
      ctx.fillRect(x + 3, s.y + 1, s.w - 6, 2);
      ctx.fillStyle = '#00000033';
      ctx.fillRect(x + 6, s.y + s.h, s.w - 12, 3);
      return;
    }
    ctx.fillStyle = vgrad(ctx, s.y, s.y + s.h, [[0, T.ground[0]], [1, T.ground[1]]]);
    ctx.fillRect(x, s.y, s.w, s.h);
    // 上のふち
    ctx.fillStyle = T.edge;
    ctx.globalAlpha = 0.85;
    ctx.fillRect(x, s.y, s.w, 2);
    ctx.globalAlpha = 0.25;
    ctx.fillRect(x, s.y + 2, s.w, 3);
    ctx.globalAlpha = 1;
    // 石畳・つなぎ目
    ctx.fillStyle = '#00000022';
    const start = Math.ceil(s.x / 32) * 32;
    for (let k = start; k < s.x + s.w; k += 32) ctx.fillRect(k - camX, s.y + 6, 1, s.h - 6);
    if (s.kind === 'step') {
      ctx.fillStyle = '#ffffff14';
      ctx.fillRect(x, s.y, 2, s.h);
      ctx.fillRect(x + s.w - 2, s.y, 2, s.h);
    }
  }

  // ---------- 敵 ----------
  function blob(ctx, cx, cy, r, t, wob) {
    ctx.beginPath();
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * TAU;
      const rr = r * (1 + Math.sin(a * 3 + t * 0.15) * wob + Math.sin(a * 5 - t * 0.21) * wob * 0.6);
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr * 0.9;
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }

  function eyes(ctx, cx, cy, face, gap, size, color) {
    for (const s of [-1, 1]) {
      ctx.fillStyle = color || '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx + s * gap + face * 2, cy, size, size * 1.3, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#120a24';
      ctx.beginPath();
      ctx.arc(cx + s * gap + face * 3, cy + 1, size * 0.45, 0, TAU);
      ctx.fill();
    }
  }

  function drawEnemy(ctx, e, camX, t) {
    const x = e.x - camX;
    if (x < -60 || x > W + 60) return;
    const blink = e.flash > 0 && (e.flash >> 1) % 2 === 0;
    ctx.save();
    if (e.dying) ctx.globalAlpha = Math.max(0, e.dying / 20);
    if (e.type === 'noise') {
      const hop = Math.abs(Math.sin(e.t * 0.12)) * 4;
      const cy = e.y - 15 - hop;
      // 色ずれ（ノイズらしさ）
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = '#ff2fa055';
      blob(ctx, x - 2, cy, 15, t, 0.08);
      ctx.fill();
      ctx.fillStyle = '#2ff6ff55';
      blob(ctx, x + 2, cy, 15, t + 9, 0.08);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      const gr = ctx.createRadialGradient(x - 4, cy - 6, 2, x, cy, 16);
      gr.addColorStop(0, blink ? '#ffffff' : '#8a6bff');
      gr.addColorStop(1, blink ? '#ffd0f0' : '#24124f');
      ctx.fillStyle = gr;
      blob(ctx, x, cy, 14, t, 0.07);
      ctx.fill();
      // 走査線のゆがみ
      ctx.fillStyle = '#c9f7ff66';
      const k = Math.floor(t / 4 + e.seed) % 3;
      ctx.fillRect(x - 13 + k * 2, cy - 4 + k * 4, 20, 1.5);
      eyes(ctx, x, cy - 2, e.face, 5, 3);
      ctx.fillStyle = '#00000033';
      ctx.beginPath();
      ctx.ellipse(x, e.y, 12 - hop, 3, 0, 0, TAU);
      ctx.fill();
    } else if (e.type === 'drone') {
      const cy = e.y - 12;
      ctx.fillStyle = '#00000022';
      ctx.beginPath();
      ctx.ellipse(x, e.baseY != null ? Math.min(e.baseY + 40, 230) : 230, 10, 2.5, 0, 0, TAU);
      ctx.fill();
      // 羽の回転
      ctx.fillStyle = '#d9e6ff44';
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(x + s * 12, cy - 9, 9 + Math.sin(t * 0.9) * 2, 2, 0, 0, TAU);
        ctx.fill();
      }
      ctx.strokeStyle = '#5a6488';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 12, cy - 8);
      ctx.lineTo(x + 12, cy - 8);
      ctx.stroke();
      const gr = ctx.createLinearGradient(0, cy - 8, 0, cy + 8);
      gr.addColorStop(0, blink ? '#ffffff' : '#c7d2f0');
      gr.addColorStop(1, blink ? '#ffd0f0' : '#4a5274');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.ellipse(x, cy, 13, 8, 0, 0, TAU);
      ctx.fill();
      glow(ctx, '#ff4fb8', 10, () => {
        ctx.fillStyle = e.alert ? '#ff2f6a' : '#ff7ad1';
        ctx.beginPath();
        ctx.arc(x + e.face * 5, cy + 1, 3.5, 0, TAU);
        ctx.fill();
      });
    } else if (e.type === 'speaker') {
      const top = e.y - 40;
      const charge = e.charge || 0;
      const gr = ctx.createLinearGradient(x - 16, 0, x + 16, 0);
      gr.addColorStop(0, blink ? '#ffffff' : '#2a2540');
      gr.addColorStop(0.5, blink ? '#ffe0f4' : '#463d6a');
      gr.addColorStop(1, blink ? '#ffffff' : '#221d36');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.roundRect(x - 16, top, 32, 40, 4);
      ctx.fill();
      ctx.strokeStyle = '#8a7cd6';
      ctx.lineWidth = 1;
      ctx.stroke();
      // コーン（震える）
      const pulse = 1 + Math.sin(t * 0.6) * 0.04 + charge * 0.15;
      for (const [cy, r] of [[top + 11, 6], [top + 27, 10]]) {
        const cg = ctx.createRadialGradient(x, cy, 1, x, cy, r * pulse);
        cg.addColorStop(0, charge > 0.5 ? '#ff7ad1' : '#7d74b8');
        cg.addColorStop(1, '#100c20');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(x, cy, r * pulse, 0, TAU);
        ctx.fill();
      }
      if (charge > 0) {
        glow(ctx, '#ff4fb8', 14, () => {
          ctx.strokeStyle = `rgba(255,79,184,${charge})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, top + 27, 13 + charge * 4, 0, TAU);
          ctx.stroke();
        });
      }
    }
    ctx.restore();
  }

  // 音の輪（スピーカーとボスの弾）
  function drawRing(ctx, p, camX) {
    const x = p.x - camX;
    const r = p.r;
    glow(ctx, p.color || '#ff4fb8', 10, () => {
      ctx.strokeStyle = p.color || '#ff6fc8';
      ctx.lineWidth = 3;
      for (let k = 0; k < 3; k++) {
        ctx.globalAlpha = 1 - k * 0.3;
        ctx.beginPath();
        ctx.ellipse(x - p.vx * k * 2.5, p.y, r * 0.55, r, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
  }

  // ---------- ボス ----------
  function drawBoss(ctx, b, camX, t) {
    const x = b.x - camX;
    const y = b.y;
    const blink = b.flash > 0 && (b.flash >> 1) % 2 === 0;
    const sh = b.shake ? Math.sin(t * 2) * b.shake : 0;
    ctx.save();
    if (b.dying) ctx.globalAlpha = Math.max(0, b.dying / 90);
    ctx.translate(x + sh, y);
    // 影
    ctx.fillStyle = '#00000044';
    ctx.beginPath();
    ctx.ellipse(0, 0, 56, 8, 0, 0, TAU);
    ctx.fill();
    // 体（積み上げたスピーカー）
    const body = ctx.createLinearGradient(-50, 0, 50, 0);
    body.addColorStop(0, blink ? '#ffffff' : '#1d1832');
    body.addColorStop(0.5, blink ? '#ffe0f4' : '#3b3160');
    body.addColorStop(1, blink ? '#ffffff' : '#18142a');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(-48, -128, 96, 128, 10);
    ctx.fill();
    glow(ctx, b.phase === 2 ? '#ff3b6b' : '#2de2e6', 16, () => {
      ctx.strokeStyle = b.phase === 2 ? '#ff6b8f' : '#7ef9ff';
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    // 目（大きなコーン 2 つ）
    const pulse = 1 + Math.sin(t * 0.3) * 0.05 + (b.charge || 0) * 0.2;
    for (const s of [-1, 1]) {
      const cg = ctx.createRadialGradient(s * 22, -92, 2, s * 22, -92, 18 * pulse);
      cg.addColorStop(0, b.phase === 2 ? '#ff5a7a' : '#ff9ad8');
      cg.addColorStop(0.35, '#6b2a6a');
      cg.addColorStop(1, '#0c0818');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(s * 22, -92, 18 * pulse, 0, TAU);
      ctx.fill();
    }
    // 口（イコライザー）
    for (let i = 0; i < 9; i++) {
      const hgt = 6 + Math.abs(Math.sin(t * 0.25 + i * 0.9)) * (b.roar ? 30 : 16);
      ctx.fillStyle = i % 2 ? '#ff4fb8' : '#7ef9ff';
      ctx.fillRect(-36 + i * 8, -40 - hgt / 2, 5, hgt);
    }
    // 腕のケーブル
    ctx.strokeStyle = '#4a3f7a';
    ctx.lineWidth = 4;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 48, -70);
      ctx.quadraticCurveTo(s * 72, -60 + Math.sin(t * 0.1 + s) * 8, s * 66, -18);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------- 拾い物・置物 ----------
  function drawItem(ctx, it, camX, t) {
    const x = it.x - camX;
    if (x < -20 || x > W + 20) return;
    const y = it.y - 8 + Math.sin(t * 0.08 + it.x) * 2;
    if (it.type === 'note') {
      glow(ctx, '#ffd86b', 8, () => {
        ctx.fillStyle = '#ffe08a';
        ctx.beginPath();
        ctx.ellipse(x - 3, y + 4, 4.5, 3.5, -0.4, 0, TAU);
        ctx.fill();
        ctx.fillRect(x + 0.5, y - 9, 2, 13);
        ctx.beginPath();
        ctx.moveTo(x + 2.5, y - 9);
        ctx.quadraticCurveTo(x + 9, y - 6, x + 7, y);
        ctx.quadraticCurveTo(x + 6, y - 4, x + 2.5, y - 5);
        ctx.fill();
      });
    } else if (it.type === 'heart') {
      glow(ctx, '#ff4f8a', 10, () => {
        ctx.fillStyle = '#ff6f9f';
        ctx.beginPath();
        ctx.moveTo(x, y + 6);
        ctx.bezierCurveTo(x - 12, y - 2, x - 6, y - 12, x, y - 5);
        ctx.bezierCurveTo(x + 6, y - 12, x + 12, y - 2, x, y + 6);
        ctx.fill();
      });
    }
  }

  // 中間の灯り（スポットライト）
  function drawCheckpoint(ctx, cx, camX, on) {
    const x = cx - camX;
    if (x < -40 || x > W + 40) return;
    ctx.fillStyle = '#2a2640';
    ctx.fillRect(x - 2, 196, 4, 34);
    ctx.fillRect(x - 8, 228, 16, 3);
    ctx.fillStyle = on ? '#fff3c0' : '#6a6688';
    ctx.beginPath();
    ctx.roundRect(x - 7, 188, 14, 10, 3);
    ctx.fill();
    if (on) {
      const gr = ctx.createLinearGradient(0, 196, 0, 230);
      gr.addColorStop(0, '#fff3c066');
      gr.addColorStop(1, '#fff3c000');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(x - 5, 198);
      ctx.lineTo(x + 5, 198);
      ctx.lineTo(x + 22, 230);
      ctx.lineTo(x - 22, 230);
      ctx.fill();
    }
  }

  function drawSign(ctx, sx, camX) {
    const x = sx - camX;
    if (x < -30 || x > W + 30) return;
    ctx.fillStyle = '#3a3050';
    ctx.fillRect(x - 1.5, 208, 3, 22);
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath();
    ctx.roundRect(x - 9, 196, 18, 14, 3);
    ctx.fill();
    ctx.fillStyle = '#c2364a';
    ctx.fillRect(x - 1, 199, 2, 5);
    ctx.fillRect(x - 1, 206, 2, 2);
  }

  // ゴール（光の門）
  function drawGoal(ctx, gx, camX, t, color) {
    const x = gx - camX;
    if (x < -60 || x > W + 60) return;
    const gr = ctx.createLinearGradient(0, 120, 0, 230);
    gr.addColorStop(0, color + '00');
    gr.addColorStop(1, color + '88');
    ctx.fillStyle = gr;
    ctx.fillRect(x - 18, 120, 36, 110);
    glow(ctx, color, 16, () => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 22, 230);
      ctx.lineTo(x - 22, 150);
      ctx.arc(x, 150, 22, Math.PI, 0);
      ctx.lineTo(x + 22, 230);
      ctx.stroke();
    });
    for (let i = 0; i < 5; i++) {
      const py = 230 - ((t * 1.2 + i * 22) % 110);
      ctx.fillStyle = '#ffffffaa';
      ctx.fillRect(x - 12 + ((i * 7) % 24), py, 2, 2);
    }
  }

  // ---------- 技の光 ----------
  function drawFx(ctx, f, camX) {
    const x = f.x - camX;
    const k = f.t / f.life; // 0 → 1
    ctx.save();
    if (f.kind === 'slash') {
      // 三日月の弧（キャラの色から白へ）
      ctx.globalAlpha = 1 - k;
      ctx.translate(x, f.y);
      ctx.scale(f.dir, 1);
      const r = f.r;
      const gr = ctx.createLinearGradient(0, -r, r, r);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(1, f.color);
      ctx.fillStyle = gr;
      ctx.beginPath();
      const a0 = f.a0 + (f.a1 - f.a0) * Math.min(1, k * 2.2);
      ctx.arc(0, 0, r, f.a0, a0, f.a1 < f.a0);
      ctx.arc(r * 0.1, 0, r * 0.86, a0, f.a0, f.a1 >= f.a0);
      ctx.fill();
      // 細い光の筋
      ctx.strokeStyle = '#ffffffcc';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.06, f.a0, a0, f.a1 < f.a0);
      ctx.stroke();
    } else if (f.kind === 'ring') {
      ctx.globalAlpha = 1 - k;
      glow(ctx, f.color, 14, () => {
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 6 * (1 - k) + 1;
        ctx.beginPath();
        ctx.ellipse(x, f.y, f.r * (0.3 + k), f.r * (0.3 + k) * 0.45, 0, 0, TAU);
        ctx.stroke();
        ctx.strokeStyle = '#fff4c8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x, f.y, f.r * (0.2 + k * 0.8), f.r * (0.2 + k * 0.8) * 0.45, 0, 0, TAU);
        ctx.stroke();
      });
    } else if (f.kind === 'swirl') {
      ctx.globalAlpha = Math.min(1, (1 - k) * 2);
      for (let i = 0; i < 14; i++) {
        const a = i * 0.9 + f.t * 0.25;
        const rr = 18 + (i % 4) * 9 + Math.sin(f.t * 0.1 + i) * 4;
        ctx.fillStyle = i % 2 ? '#ff9ad8' : '#ffd6ef';
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(a) * rr * 1.4, f.y + Math.sin(a) * rr * 0.6, 4, 2, a, 0, TAU);
        ctx.fill();
      }
      glow(ctx, '#ff7ad1', 18, () => {
        ctx.strokeStyle = '#ffb3e3aa';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(x, f.y, 52, 22, 0, 0, TAU);
        ctx.stroke();
      });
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
      ctx.fillStyle = '#e8e2f0';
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
      ctx.fillStyle = f.color || '#ffe08a';
      ctx.fillText(f.text, x, f.y - k * 16);
    }
    ctx.restore();
  }

  // 飛ぶ技（ザクロの三日月・ミナモの波）
  function drawShot(ctx, p, camX, t) {
    const x = p.x - camX;
    ctx.save();
    if (p.kind === 'crimson') {
      ctx.translate(x, p.y);
      ctx.scale(p.dir, 1);
      glow(ctx, '#ff3b5c', 16, () => {
        const gr = ctx.createLinearGradient(-10, -24, 16, 24);
        gr.addColorStop(0, '#ffffff');
        gr.addColorStop(0.4, '#ff6b86');
        gr.addColorStop(1, '#a3102e');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(0, 0, 26, -1.25, 1.25);
        ctx.arc(-9, 0, 22, 1.15, -1.15, true);
        ctx.fill();
      });
    } else if (p.kind === 'wave') {
      ctx.translate(x, p.y);
      ctx.scale(p.dir, 1);
      glow(ctx, '#6fa8ff', 14, () => {
        const gr = ctx.createLinearGradient(0, -34, 0, 0);
        gr.addColorStop(0, '#ffffffdd');
        gr.addColorStop(0.5, '#8fb6ff');
        gr.addColorStop(1, '#3a52c8');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.moveTo(-26, 0);
        ctx.quadraticCurveTo(-10, -6 - Math.sin(t * 0.3) * 3, 0, -30);
        ctx.quadraticCurveTo(8, -36, 14, -26);
        ctx.quadraticCurveTo(6, -24, 8, -14);
        ctx.quadraticCurveTo(12, -4, 22, 0);
        ctx.closePath();
        ctx.fill();
      });
      ctx.fillStyle = '#dfe9ff99';
      for (let i = 0; i < 4; i++) ctx.fillRect(-20 - i * 7, -2 - ((t + i * 5) % 10), 2, 2);
    }
    ctx.restore();
  }

  Object.assign(NS, { THEMES, makeBackdrop, drawSolid, drawEnemy, drawRing, drawBoss, drawItem, drawCheckpoint, drawSign, drawGoal, drawFx, drawShot });
})();
