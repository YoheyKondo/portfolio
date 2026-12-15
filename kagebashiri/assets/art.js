// 影走り: 絵。画像ファイルを使わず、16px のマスに 1px 単位の矩形を並べて描く。
// 画像を同梱しないのは、外部の素材やライセンスを持ち込まないため。
(function () {
  'use strict';
  const T = 16;
  const W = 336;
  const H = 192;

  const C = {
    navy: '#25306a', navyDark: '#151b40', skin: '#f0c9a0', shu: '#e2462f', steel: '#dfe7f5',
    ink: '#0d0f1c', gold: '#f2c14e', goldDark: '#b5841f', wood: '#8a5a34', woodLight: '#b9824e',
    paper: '#efe6d2', grey: '#4a4e64', greyDark: '#2c2f40', purple: '#9b6fd0',
  };

  const THEMES = {
    town: {
      skyTop: '#0a0f2e', skyBot: '#3b2f5e', moon: '#f4e9c8', far: '#1d2350', mid: '#121735', window: '#f2c14e',
      top: '#7a6249', edge: '#5a4634', body: '#3b2e25', dot: '#2c221b',
    },
    bamboo: {
      skyTop: '#05131a', skyBot: '#1f4d47', moon: '#eef3d6', far: '#10302f', mid: '#0a2224', window: '#cfe8a0',
      top: '#5b8a45', edge: '#3d6531', body: '#2a2a1f', dot: '#1f1f17',
    },
    castle: {
      skyTop: '#180a1f', skyBot: '#6d2b3b', moon: '#f6b47c', far: '#2c1332', mid: '#1d0c22', window: '#ff9a52',
      top: '#8a8fa6', edge: '#666b82', body: '#4b4f63', dot: '#383b4c',
    },
    // 天守の屋上: 城下を見下ろす高さ。月を大きく出し、鴉天狗が月を背に降りてくるように見せる
    roof: {
      skyTop: '#05081f', skyBot: '#2e2552', moon: '#f6ecd0', moonR: 26, far: '#141a42', mid: '#0c1030', window: '#f2c14e',
      top: '#8a8fa6', edge: '#666b82', body: '#4b4f63', dot: '#383b4c',
    },
  };

  // 決まった並びの乱数（背景を毎回同じ形にする）
  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  // ---------- 背景 ----------
  const LAYER_W = 672;

  function makeBackground(themeName) {
    const th = THEMES[themeName];
    const far = canvas(LAYER_W, H);
    const mid = canvas(LAYER_W, H);
    const f = far.getContext('2d');
    const m = mid.getContext('2d');
    // 遠景の山並み: 周期が LAYER_W を割り切る正弦の和なので、継ぎ目なく並ぶ
    f.fillStyle = th.far;
    for (let x = 0; x < LAYER_W; x++) {
      const a = (x / LAYER_W) * Math.PI * 2;
      const y = 104 + Math.sin(a * 2) * 14 + Math.sin(a * 5 + 1) * 8 + Math.sin(a * 11 + 2) * 3;
      f.fillRect(x, Math.round(y), 1, H);
    }
    const r = rng(themeName.length * 977);
    if (themeName === 'town') {
      // 町家の屋根の連なりと、灯りのともった窓
      let x = 0;
      while (x < LAYER_W) {
        const w = Math.min(LAYER_W - x, 28 + Math.floor(r() * 40));
        const top = 116 + Math.floor(r() * 30);
        m.fillStyle = th.mid;
        m.fillRect(x, top, w, H - top);
        for (let i = 0; i < 6; i++) m.fillRect(x - 3 + i, top - 6 + i, w + 6 - i * 2, 1);
        m.fillRect(x + 2, top - 9, w - 4, 3);
        if (r() < 0.7) {
          m.fillStyle = th.window;
          m.globalAlpha = 0.55;
          const wx = x + 6 + Math.floor(r() * Math.max(1, w - 16));
          m.fillRect(wx, top + 10, 6, 5);
          m.globalAlpha = 1;
        }
        x += w + 4 + Math.floor(r() * 10);
      }
      // 遠くの天守
      m.fillStyle = th.mid;
      const cx = 420;
      m.fillRect(cx, 74, 46, 50);
      m.fillRect(cx - 8, 98, 62, 6);
      m.fillRect(cx - 4, 78, 54, 4);
      m.fillRect(cx + 8, 56, 30, 20);
      m.fillRect(cx + 2, 56, 42, 4);
      m.fillRect(cx + 14, 46, 18, 12);
    } else if (themeName === 'bamboo') {
      // 竹の幹の影
      for (let i = 0; i < 46; i++) {
        const x = Math.floor(r() * LAYER_W);
        const w = 3 + Math.floor(r() * 5);
        m.fillStyle = r() < 0.5 ? th.mid : th.far;
        m.fillRect(x, 0, w, H);
        m.fillStyle = th.skyTop;
        for (let y = Math.floor(r() * 20); y < H; y += 22 + Math.floor(r() * 10)) m.fillRect(x, y, w, 1);
        if (x + w > LAYER_W) {
          m.fillStyle = th.mid;
          m.fillRect(x - LAYER_W, 0, w, H);
        }
      }
      // 笹の葉
      m.fillStyle = th.mid;
      for (let i = 0; i < 120; i++) {
        const x = Math.floor(r() * LAYER_W);
        const y = Math.floor(r() * 90);
        m.fillRect(x, y, 6, 2);
        m.fillRect(x + 2, y + 1, 6, 1);
      }
    } else if (themeName === 'roof') {
      // はるか下の城下町: 低い屋根の連なりと、ぽつぽつ灯る窓
      let x = 0;
      while (x < LAYER_W) {
        const w = 10 + Math.floor(r() * 18);
        const top = 138 + Math.floor(r() * 10);
        m.fillStyle = th.mid;
        m.fillRect(x, top, w, H - top);
        m.fillRect(x - 1, top - 1, w + 2, 1);
        if (r() < 0.5) {
          m.fillStyle = th.window;
          m.globalAlpha = 0.6;
          m.fillRect(x + 2 + Math.floor(r() * Math.max(1, w - 4)), top + 4, 1, 1);
          m.globalAlpha = 1;
        }
        x += w + 1 + Math.floor(r() * 4);
      }
    } else {
      // 石垣と櫓
      m.fillStyle = th.mid;
      for (let x = 0; x < LAYER_W; x++) {
        const a = (x / LAYER_W) * Math.PI * 2;
        const y = 132 + Math.sin(a * 3) * 6;
        m.fillRect(x, Math.round(y), 1, H);
      }
      for (const cx of [80, 300, 520]) {
        m.fillRect(cx, 96, 40, 40);
        m.fillRect(cx - 8, 92, 56, 5);
        m.fillRect(cx + 6, 76, 28, 18);
        m.fillRect(cx, 72, 40, 5);
        m.fillStyle = th.window;
        m.globalAlpha = 0.5;
        m.fillRect(cx + 10, 104, 5, 6);
        m.fillRect(cx + 25, 104, 5, 6);
        m.globalAlpha = 1;
        m.fillStyle = th.mid;
      }
    }
    const stars = [];
    const rs = rng(31 + themeName.length);
    for (let i = 0; i < 60; i++) stars.push([Math.floor(rs() * LAYER_W), Math.floor(rs() * 100), rs() < 0.2 ? 2 : 1]);
    return { th, far, mid, stars };
  }

  function drawBackground(g, bg, camX, t) {
    const th = bg.th;
    const grad = bg.grad || (bg.grad = (() => {
      const gr = g.createLinearGradient(0, 0, 0, H);
      gr.addColorStop(0, th.skyTop);
      gr.addColorStop(1, th.skyBot);
      return gr;
    })());
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    // 星
    const so = Math.floor(camX * 0.03) % LAYER_W;
    g.fillStyle = th.moon;
    for (const [x, y, s] of bg.stars) {
      const sx = ((x - so) % LAYER_W + LAYER_W) % LAYER_W;
      if (sx > W) continue;
      g.globalAlpha = s === 2 ? 0.9 : 0.35 + 0.25 * Math.sin(t * 0.05 + x);
      g.fillRect(sx, y, s, s);
    }
    g.globalAlpha = 1;
    // 月と暈
    const mx = Math.round(W - 76 - camX * 0.01);
    const mr = th.moonR || 18;
    g.fillStyle = th.moon;
    g.globalAlpha = 0.12;
    g.beginPath(); g.arc(mx, 40, mr + 12, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
    g.beginPath(); g.arc(mx, 40, mr, 0, Math.PI * 2); g.fill();
    g.fillStyle = th.skyBot;
    g.globalAlpha = 0.25;
    g.fillRect(mx - 8, 34, 6, 3); g.fillRect(mx + 3, 44, 5, 3);
    g.globalAlpha = 1;
    const fo = Math.floor(camX * 0.15) % LAYER_W;
    g.drawImage(bg.far, -fo, 0);
    g.drawImage(bg.far, LAYER_W - fo, 0);
    const mo = Math.floor(camX * 0.4) % LAYER_W;
    g.drawImage(bg.mid, -mo, 0);
    g.drawImage(bg.mid, LAYER_W - mo, 0);
  }

  // ---------- 地形 ----------
  function makeTiles(themeName) {
    const th = THEMES[themeName];
    const out = {};
    const mk = (draw) => {
      const c = canvas(T, T);
      const g = c.getContext('2d');
      const r = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
      draw(r);
      return c;
    };
    const ground = (top) => (r) => {
      r(0, 0, 16, 16, th.body);
      if (themeName === 'castle') {
        // 石垣: 互い違いの切石
        r(0, 7, 16, 1, th.dot); r(0, 15, 16, 1, th.dot);
        r(5, 0, 1, 7, th.dot); r(12, 8, 1, 7, th.dot);
        r(1, 1, 3, 1, th.edge); r(7, 9, 4, 1, th.edge);
        if (top) { r(0, 0, 16, 3, th.top); r(0, 3, 16, 1, th.edge); }
      } else {
        const d = [[3, 6], [10, 4], [6, 11], [13, 13], [1, 14], [8, 8]];
        for (const [x, y] of d) r(x, y, 2, 1, th.dot);
        if (top) {
          r(0, 0, 16, 3, th.top);
          r(0, 3, 16, 1, th.edge);
          if (themeName === 'bamboo') { r(2, 0, 1, 1, th.body); r(9, 0, 1, 1, th.body); r(5, 3, 2, 1, th.top); r(12, 3, 2, 1, th.top); }
          else { r(4, 1, 3, 1, th.edge); r(11, 2, 2, 1, th.edge); }
        }
      }
    };
    out['#top'] = mk(ground(true));
    out['#'] = mk(ground(false));
    // 瓦屋根
    out['=top'] = mk((r) => {
      r(0, 0, 16, 16, '#2b3352');
      r(0, 0, 16, 3, '#5a6390'); r(0, 3, 16, 1, '#1b2038');
      for (let x = 0; x < 16; x += 4) { r(x, 4, 1, 12, '#1b2038'); r(x + 1, 5, 2, 1, '#3b4468'); }
      r(0, 9, 16, 1, '#1b2038');
    });
    out['='] = mk((r) => {
      r(0, 0, 16, 16, '#2b3352');
      for (let x = 0; x < 16; x += 4) { r(x, 0, 1, 16, '#1b2038'); r(x + 1, 1, 2, 1, '#3b4468'); r(x + 1, 9, 2, 1, '#3b4468'); }
      r(0, 8, 16, 1, '#1b2038');
    });
    // 足場（梁）
    out['-'] = mk((r) => {
      r(0, 0, 16, 5, C.wood); r(0, 0, 16, 1, C.woodLight); r(0, 5, 16, 1, '#4f3019');
      r(7, 1, 1, 4, '#5e3a1f'); r(2, 6, 2, 4, '#4f3019'); r(12, 6, 2, 4, '#4f3019');
    });
    // 竹
    out['|'] = mk((r) => {
      r(1, 0, 14, 16, '#4f8f3c'); r(3, 0, 2, 16, '#86c46a'); r(12, 0, 2, 16, '#336b28');
      r(1, 7, 14, 2, '#2e5f24'); r(3, 7, 2, 1, '#a8d98d');
    });
    // 木箱
    out.B = mk((r) => {
      r(0, 0, 16, 16, '#9a6b3c'); r(0, 0, 16, 1, '#c79563'); r(0, 15, 16, 1, '#4f3019');
      r(0, 0, 1, 16, '#c79563'); r(15, 0, 1, 16, '#4f3019');
      r(1, 5, 14, 1, '#6e4726'); r(1, 10, 14, 1, '#6e4726');
      for (let i = 0; i < 14; i++) r(1 + i, 1 + i, 1, 1, '#6e4726');
    });
    // 漆塗りの箱（中身あり）
    out['?'] = mk((r) => {
      r(0, 0, 16, 16, '#b8322a'); r(0, 0, 16, 1, C.gold); r(0, 15, 16, 1, C.goldDark);
      r(0, 0, 1, 16, C.gold); r(15, 0, 1, 16, C.goldDark); r(1, 1, 14, 1, '#d9523f');
      // 金の紋（輪に点）
      r(6, 4, 4, 1, C.gold); r(6, 11, 4, 1, C.gold); r(4, 6, 1, 4, C.gold); r(11, 6, 1, 4, C.gold);
      r(5, 5, 1, 1, C.gold); r(10, 5, 1, 1, C.gold); r(5, 10, 1, 1, C.gold); r(10, 10, 1, 1, C.gold);
      r(7, 7, 2, 2, C.gold);
    });
    out.U = mk((r) => {
      r(0, 0, 16, 16, '#4a2b28'); r(0, 0, 16, 1, '#6b4a3a'); r(0, 15, 16, 1, '#2a1816');
      r(0, 0, 1, 16, '#6b4a3a'); r(15, 0, 1, 16, '#2a1816');
      r(3, 3, 1, 1, '#2a1816'); r(12, 3, 1, 1, '#2a1816'); r(3, 12, 1, 1, '#2a1816'); r(12, 12, 1, 1, '#2a1816');
    });
    // 撒菱
    out['^'] = mk((r) => {
      for (const x of [1, 6, 11]) {
        r(x + 1, 9, 2, 7, '#9aa3b5'); r(x, 13, 4, 3, '#6c7488'); r(x + 1, 8, 1, 1, '#e6ebf5'); r(x + 2, 9, 1, 3, '#c4cad8');
      }
    });
    return out;
  }

  // ---------- 人物 ----------
  // 右向きで描き、左向きは左右を反転する。flash は被弾の点滅（全部を白で描く）
  function painter(g, ox, oy, w, flip, flash) {
    return (dx, dy, rw, rh, col) => {
      g.fillStyle = flash ? '#ffffff' : col;
      g.fillRect(flip ? ox + w - dx - rw : ox + dx, oy + dy, rw, rh);
    };
  }

  function drawPlayer(g, p, camX, t) {
    const ox = Math.round(p.x - camX) - 3;
    const oy = Math.round(p.y) - 2;
    const r = painter(g, ox, oy, 16, p.facing < 0, false);
    const moving = Math.min(1, Math.abs(p.vx) / 1.6 + (p.onGround ? 0 : 0.7));
    // 首巻き（走ると後ろへなびく）
    const w1 = Math.round(Math.sin(t * 0.35) * moving * 1.5);
    const w2 = Math.round(Math.sin(t * 0.35 + 1.4) * moving * 2);
    r(1, 7 + w1, 5, 2, C.shu);
    r(-2, 8 + w2, 3, 2, C.shu);
    if (moving > 0.6) r(-4, 9 + w2, 2, 1, C.shu);
    // 背中の刀
    if (p.slashT <= 0) { r(2, 4, 1, 1, C.steel); r(3, 5, 2, 1, '#6e4a2e'); r(4, 6, 2, 1, '#6e4a2e'); }
    // 頭巾と鉢巻
    r(6, 0, 5, 1, C.navy); r(5, 1, 7, 7, C.navy);
    r(5, 2, 7, 1, C.shu);
    r(8, 3, 4, 2, C.skin); r(10, 3, 1, 1, C.ink);
    // 胴
    r(5, 8, 6, 5, C.navy); r(5, 10, 6, 1, C.navyDark);
    // 足
    if (p.cling) {
      r(9, 12, 3, 2, C.navyDark); r(6, 13, 3, 3, C.navyDark);
    } else if (!p.onGround) {
      r(5, 12, 3, 3, C.navyDark); r(9, 12, 3, 2, C.navyDark);
    } else if (Math.abs(p.vx) > 0.3) {
      const ph = Math.floor(p.anim / 5) % 4;
      if (ph === 0) { r(3, 13, 3, 2, C.navyDark); r(9, 13, 3, 3, C.navyDark); }
      else if (ph === 1) { r(6, 13, 3, 3, C.navyDark); r(8, 13, 2, 3, C.navyDark); }
      else if (ph === 2) { r(9, 13, 3, 2, C.navyDark); r(4, 13, 3, 3, C.navyDark); }
      else { r(6, 13, 3, 3, C.navyDark); r(7, 13, 2, 3, C.navyDark); }
    } else {
      r(5, 13, 2, 3, C.navyDark); r(9, 13, 2, 3, C.navyDark);
    }
    // 腕
    if (p.slashT > 0) {
      r(10, 8, 4, 2, C.navy); r(14, 8, 2, 2, C.skin);
    } else if (p.cling) {
      r(10, 5, 2, 4, C.navy); r(10, 4, 2, 1, C.skin);
    } else if (p.throwT > 0) {
      r(10, 7, 5, 2, C.navy); r(15, 7, 1, 2, C.skin);
    } else {
      r(8, 9, 3, 3, C.navy); r(9, 12, 2, 1, C.skin);
    }
  }

  // 斬撃の弧
  function drawSlash(g, p, camX) {
    if (p.slashT <= 0) return;
    const prog = 1 - p.slashT / 16;
    const cx = Math.round(p.x - camX + p.w / 2 + p.facing * 3);
    const cy = Math.round(p.y + 7);
    const f = p.facing;
    const start = -1.9;
    const end = start + Math.min(1, prog * 1.6) * 3.0;
    g.save();
    g.translate(cx, cy);
    g.scale(f, 1);
    g.strokeStyle = 'rgba(223,231,245,0.95)';
    g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, 14, start, end); g.stroke();
    g.strokeStyle = 'rgba(126,208,255,0.55)';
    g.lineWidth = 2;
    g.beginPath(); g.arc(0, 0, 17, start + 0.2, end); g.stroke();
    // 刀身
    const a = end;
    g.fillStyle = C.steel;
    g.fillRect(Math.round(Math.cos(a) * 12) - 1, Math.round(Math.sin(a) * 12) - 1, 2, 2);
    g.restore();
  }

  function drawAshigaru(g, e, camX, t) {
    const r = painter(g, Math.round(e.x - camX) - 2, Math.round(e.y) - 1, 16, e.facing < 0, e.flash > 0);
    const hat = '#9a7a44'; const hatD = '#6b5229'; const armor = '#7a2e2a'; const armorD = '#4f1c1a';
    r(13, -7, 1, 22, C.wood); r(13, -10, 1, 1, C.steel); r(12, -9, 3, 2, C.steel);
    r(5, 0, 6, 1, hat); r(3, 1, 10, 1, hat); r(0, 2, 16, 1, hat); r(0, 3, 16, 1, hatD);
    r(5, 4, 6, 3, C.skin); r(9, 5, 1, 1, C.ink);
    r(4, 7, 8, 6, armor); r(4, 9, 8, 1, armorD); r(4, 11, 8, 1, armorD);
    r(11, 8, 2, 2, C.skin);
    const ph = Math.floor(t / 9) % 2;
    if (ph) { r(4, 13, 3, 3, C.ink); r(9, 13, 3, 3, C.ink); }
    else { r(5, 13, 3, 3, C.ink); r(8, 13, 3, 3, C.ink); }
  }

  function drawCrow(g, e, camX, t) {
    const r = painter(g, Math.round(e.x - camX) - 2, Math.round(e.y) - 1, 18, e.facing < 0, e.flash > 0);
    const b = '#0b0b16'; const b2 = '#262a44';
    r(1, 5, 3, 2, b); r(4, 4, 9, 4, b); r(12, 2, 4, 4, b);
    r(16, 3, 2, 2, '#e8b53a'); r(14, 3, 1, 1, '#ff4a3a');
    if (e.state === 'swoop') { r(5, 3, 7, 2, b2); }
    else if (Math.floor(t / 6) % 2) { r(5, 0, 3, 4, b); r(7, -2, 4, 3, b2); }
    else { r(5, 8, 3, 3, b); r(7, 10, 4, 2, b2); }
    r(8, 8, 1, 2, '#e8b53a'); r(10, 8, 1, 2, '#e8b53a');
  }

  function drawThrower(g, e, camX) {
    const r = painter(g, Math.round(e.x - camX) - 2, Math.round(e.y) - 2, 16, e.facing < 0, e.flash > 0);
    const body = '#3f4256'; const dark = '#24263a';
    r(1, 7, 4, 2, C.purple);
    r(6, 0, 5, 1, body); r(5, 1, 7, 7, body); r(5, 2, 7, 1, C.purple);
    r(8, 3, 4, 2, C.skin); r(10, 3, 1, 1, C.ink);
    r(5, 8, 6, 5, body); r(5, 10, 6, 1, dark);
    r(5, 13, 2, 3, dark); r(9, 13, 2, 3, dark);
    if (e.wind > 0) { r(9, 3, 2, 5, body); r(9, 2, 2, 1, C.skin); r(8, 0, 1, 2, C.steel); }
    else { r(10, 9, 3, 2, body); r(13, 9, 1, 2, C.skin); }
  }

  function drawOnibi(g, e, camX, t) {
    const cx = Math.round(e.x - camX + e.w / 2);
    const cy = Math.round(e.y + e.h / 2);
    const fl = Math.sin(t * 0.4) * 1.2;
    const flash = e.flash > 0;
    g.fillStyle = flash ? '#ffffff' : 'rgba(58,123,213,0.45)';
    g.beginPath(); g.arc(cx, cy, 8 + fl, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(cx - 6, cy - 2); g.lineTo(cx + Math.sin(t * 0.2) * 3, cy - 14 - fl); g.lineTo(cx + 6, cy - 2); g.fill();
    g.fillStyle = flash ? '#ffffff' : '#7fd0ff';
    g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(cx, cy + 1, 2.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0b1a40';
    g.fillRect(cx - 3, cy - 2, 1, 2); g.fillRect(cx + 2, cy - 2, 1, 2);
  }

  function drawBoss(g, e, camX, t) {
    const flash = e.flash > 0 && Math.floor(t / 2) % 2 === 0;
    const r = painter(g, Math.round(e.x - camX) - 8, Math.round(e.y) - 6, 40, e.facing < 0, flash);
    const blk = '#0b0b16'; const blk2 = '#2a2d48'; const robe = '#e8e2d0'; const robeD = '#b9ae92'; const pom = '#e2762f';
    const flap = e.state === 'land' ? 4 : Math.round(Math.sin(t * 0.25) * 4);
    // 翼
    r(0, 8 + flap, 12, 8, blk); r(2, 16 + flap, 8, 4, blk2); r(4, 4 + flap, 8, 4, blk2);
    r(28, 8 - flap, 12, 8, blk); r(30, 16 - flap, 8, 4, blk2); r(28, 4 - flap, 8, 4, blk2);
    // 胴（山伏の装束）
    r(12, 14, 16, 16, robe); r(12, 22, 16, 2, robeD); r(19, 14, 2, 16, robeD);
    r(14, 15, 3, 3, pom); r(23, 15, 3, 3, pom);
    // 足と一本歯の下駄
    r(15, 30, 3, 4, blk2); r(22, 30, 3, 4, blk2); r(14, 34, 5, 1, C.wood); r(21, 34, 5, 1, C.wood);
    r(16, 35, 1, 1, C.wood); r(23, 35, 1, 1, C.wood);
    // 頭（鴉の顔）と頭襟
    r(14, 4, 12, 10, blk); r(17, 1, 6, 3, '#111111'); r(19, 0, 2, 1, '#111111');
    r(26, 7, 5, 3, '#e8b53a'); r(26, 10, 3, 1, '#b5841f');
    r(22, 6, 2, 2, e.state === 'warn' ? '#ffffff' : '#ff3a2a');
    // 羽団扇
    r(30, 18, 2, 8, C.wood); r(29, 10, 6, 8, '#3f7a3a'); r(30, 9, 4, 1, '#3f7a3a'); r(31, 12, 2, 4, '#5f9e4a');
  }

  // ---------- 物 ----------
  function drawItem(g, it, camX, t) {
    const x = Math.round(it.x - camX);
    const y = Math.round(it.y + (it.bob ? Math.sin((t + it.x) * 0.08) * 1.5 : 0));
    const r = (dx, dy, w, h, col) => { g.fillStyle = col; g.fillRect(x + dx, y + dy, w, h); };
    if (it.type === 'koban') {
      const ph = Math.floor((t + it.x) / 8) % 4;
      const w = [8, 6, 2, 6][ph];
      const ox = (8 - w) / 2;
      r(ox, 1, w, 10, C.gold); r(ox + 1, 0, Math.max(1, w - 2), 12, C.gold);
      if (w > 4) { r(ox + 1, 3, w - 2, 1, C.goldDark); r(ox + 1, 6, w - 2, 1, C.goldDark); r(ox + 1, 9, w - 2, 1, C.goldDark); }
      r(ox + 1, 1, 1, 2, '#fff3c4');
    } else if (it.type === 'shuriken') {
      r(4, 0, 2, 10, '#9aa3b5'); r(0, 4, 10, 2, '#9aa3b5'); r(3, 3, 4, 4, '#c4cad8'); r(4, 4, 2, 2, C.greyDark);
      r(1, 1, 2, 2, '#6c7488'); r(7, 7, 2, 2, '#6c7488'); r(7, 1, 2, 2, '#6c7488'); r(1, 7, 2, 2, '#6c7488');
    } else if (it.type === 'onigiri') {
      r(4, 0, 2, 1, '#ffffff'); r(3, 1, 4, 2, '#ffffff'); r(2, 3, 6, 2, '#ffffff'); r(1, 5, 8, 4, '#ffffff');
      r(3, 6, 4, 3, '#1a2a1a'); r(4, 2, 1, 1, '#e8e2d0');
    }
  }

  function drawProjectile(g, pr, camX, t) {
    const x = Math.round(pr.x - camX);
    const y = Math.round(pr.y);
    const r = (dx, dy, w, h, col) => { g.fillStyle = col; g.fillRect(x + dx, y + dy, w, h); };
    if (pr.type === 'shuriken') {
      if (Math.floor(t / 3) % 2) { r(2, 0, 2, 6, C.steel); r(0, 2, 6, 2, C.steel); }
      else { r(0, 0, 2, 2, C.steel); r(4, 0, 2, 2, C.steel); r(0, 4, 2, 2, C.steel); r(4, 4, 2, 2, C.steel); r(2, 2, 2, 2, C.steel); }
    } else if (pr.type === 'kunai') {
      const f = pr.vx > 0;
      r(f ? 3 : 0, 1, 5, 1, '#c4cad8'); r(f ? 0 : 6, 0, 2, 3, '#3f4256');
      r(f ? 7 : 0, 1, 1, 1, '#ffffff');
    } else if (pr.type === 'feather') {
      r(0, 1, 7, 2, '#0b0b16'); r(1, 0, 4, 1, '#2a2d48'); r(6, 1, 1, 1, '#e8e2d0');
    }
  }

  function drawLantern(g, d, camX, t) {
    const x = Math.round(d.x - camX);
    const y = Math.round(d.y);
    const r = (dx, dy, w, h, col) => { g.fillStyle = col; g.fillRect(x + dx, y + dy, w, h); };
    const stone = '#7d8196'; const stoneD = '#4e5266';
    if (d.lit) {
      g.fillStyle = C.gold;
      g.globalAlpha = 0.18 + Math.sin(t * 0.1) * 0.05;
      g.beginPath(); g.arc(x + 8, y - 6, 18, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
    r(3, 13, 10, 3, stoneD); r(6, 4, 4, 9, stone); r(2, -2, 12, 2, stone);
    r(3, -9, 10, 7, stoneD); r(5, -8, 6, 5, d.lit ? C.gold : '#1d1f2c');
    r(1, -12, 14, 3, stone); r(4, -14, 8, 2, stone); r(7, -16, 2, 2, stone);
  }

  function drawSign(g, d, camX) {
    const x = Math.round(d.x - camX);
    const y = Math.round(d.y);
    const r = (dx, dy, w, h, col) => { g.fillStyle = col; g.fillRect(x + dx, y + dy, w, h); };
    r(3, 6, 2, 10, '#5e3a1f'); r(11, 6, 2, 10, '#5e3a1f');
    r(0, -2, 16, 9, '#d6b47a'); r(0, -3, 16, 1, '#5e3a1f'); r(0, 7, 16, 1, '#8a6a3a');
    for (const cx of [3, 6, 9, 12]) r(cx, -1, 1, 6, '#3b2a18');
  }

  function drawTorii(g, d, camX) {
    const x = Math.round(d.x - camX) - 16;
    const y = Math.round(d.y) + 16;
    const r = (dx, dy, w, h, col) => { g.fillStyle = col; g.fillRect(x + dx, y + dy, w, h); };
    const red = '#d8432c'; const redD = '#8a2a1e';
    r(8, -58, 5, 58, red); r(35, -58, 5, 58, red); r(11, -58, 2, 58, redD); r(38, -58, 2, 58, redD);
    r(4, -48, 40, 4, red); r(4, -45, 40, 1, redD);
    r(-2, -62, 52, 4, red); r(-4, -64, 56, 3, '#1b1b22'); r(-6, -66, 4, 3, '#1b1b22'); r(50, -66, 4, 3, '#1b1b22');
    r(22, -58, 4, 10, red); r(6, -2, 9, 2, '#1b1b22'); r(33, -2, 9, 2, '#1b1b22');
  }

  // 天守の入口と、そこへ上がる石段。d は石段の始まりのマス（地面の 1 マス上）。
  // 入口は右隣の石垣（2 マス先）に重ねて描く
  function drawStairs(g, d, camX) {
    const x = Math.round(d.x - camX);
    const gy = Math.round(d.y) + T;
    const r = (dx, dy, w, h, col) => { g.fillStyle = col; g.fillRect(x + dx, gy + dy, w, h); };
    // 入口（奥に灯り）
    r(30, -52, 16, 32, '#07040c');
    g.globalAlpha = 0.35;
    r(32, -50, 12, 6, '#ff9a52');
    g.globalAlpha = 1;
    r(27, -54, 3, 34, '#5e3a1f'); r(46, -54, 3, 34, '#5e3a1f'); r(26, -56, 24, 3, '#5e3a1f');
    // 入口の上の小さな瓦屋根
    r(20, -62, 36, 5, '#2b3352'); r(20, -63, 36, 1, '#5a6390'); r(18, -58, 40, 2, '#1b2038');
    // 石段（4 段で 20px 上がる）
    for (let i = 0; i < 4; i++) {
      const left = 2 + i * 7;
      const top = -5 * (i + 1);
      r(left, top, 30 - left, -top, '#4b4f63');
      r(left, top, 30 - left, 1, '#8a8fa6');
      r(left, top + 1, 1, 4, '#666b82');
    }
  }

  // 屋根の両端の金の鯱。flip で左右を反転する
  function drawShachi(g, d, camX) {
    const x = Math.round(d.x - camX);
    const y = Math.round(d.y);
    const r = (dx, dy, w, h, col) => {
      g.fillStyle = col;
      g.fillRect(d.flip ? x + 16 - dx - w : x + dx, y + dy, w, h);
    };
    r(3, 12, 10, 4, C.goldDark);
    r(5, 5, 5, 8, C.gold); r(4, 9, 2, 4, C.gold);
    r(8, 1, 4, 5, C.gold); r(10, 0, 4, 2, C.gold); r(12, 2, 2, 2, C.goldDark);
    r(6, 7, 1, 1, C.ink); r(9, 8, 1, 4, C.goldDark);
  }

  window.Kage = window.Kage || {};
  window.Kage.Art = {
    W, H, T, C, THEMES,
    makeBackground, drawBackground, makeTiles,
    drawPlayer, drawSlash, drawAshigaru, drawCrow, drawThrower, drawOnibi, drawBoss,
    drawItem, drawProjectile, drawLantern, drawSign, drawTorii, drawStairs, drawShachi,
  };
})();
