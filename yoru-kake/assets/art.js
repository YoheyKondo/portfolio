// ヨルカケ: 絵。背景（遠景・中景の視差）、地形のマス、敵（enemies.js）、主人公（シートから切り出した画像）、技の光。
// 画面は 270×324px。CSS で拡大し、image-rendering: pixelated で点のまま見せる
(function (root) {
  'use strict';
  const P = root.Yoru.Pixel;
  const E = root.Yoru.Enemies;
  const H = root.Yoru.Heroes;
  const W = 270;
  const HGT = 324;
  const T = 18;
  const LINE = '#2a1838';

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    return [c, g];
  }
  // pixel.js の絵を canvas に写す
  function toCanvas(img) {
    const [c, g] = canvas(img.w, img.h);
    const d = g.createImageData(img.w, img.h);
    d.data.set(img.data);
    g.putImageData(d, 0, 0);
    return c;
  }
  const frames = (list) => list.map((img) => ({ r: toCanvas(img), l: toCanvas(P.mirror(img)), w: img.w, h: img.h }));

  // ---------- 主人公の画像 ----------
  const images = {};
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error(src));
      im.src = src;
    });
  }
  // 影の分身の絵は、相棒の画像の色を影の紫に置き換えて作る（線と塗りの形はシートのまま）
  function makeShadow(im) {
    const [c, g] = canvas(im.width, im.height);
    g.drawImage(im, 0, 0);
    try {
      const d = g.getImageData(0, 0, im.width, im.height);
      d.data.set(P.shadowize(d.data));
      g.putImageData(d, 0, 0);
    } catch (e) {
      // 読み出せない環境（file:// で開いたときなど）では、半透明の紫を重ねて代える
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(48,26,80,0.78)';
      g.fillRect(0, 0, im.width, im.height);
    }
    return c;
  }
  async function loadHeroes() {
    await Promise.all(Object.entries(H.SPRITES).map(async ([id, s]) => {
      const im = await loadImage(s.img);
      images[id] = im;
      images[id + ':shadow'] = makeShadow(im);
      images[id + ':hair'] = makeHair(im, s.frames);
    }));
  }
  // 髪のなびき用に、揺らす髪の点だけを残した画像を作る（pixel.js の hairMask）
  function makeHair(im, frames) {
    const [c, g] = canvas(im.width, im.height);
    g.drawImage(im, 0, 0);
    try {
      const d = g.getImageData(0, 0, im.width, im.height);
      const m = P.hairMask(d.data, im.width, frames);
      for (let k = 0; k < m.length; k++) if (!m[k]) d.data[k * 4 + 3] = 0;
      g.putImageData(d, 0, 0);
      return c;
    } catch (e) {
      // 読み出せない環境では揺らさない
      return null;
    }
  }
  // 体が動いているこま（毛先をうしろへ流す）
  const MOVING = new Set(['walk', 'run', 'dash', 'jumpUp', 'jumpTop', 'jumpDown', 'atk1', 'atk2', 'atk3', 'fin', 'sk1', 'sk2', 'sk3', 'hurtL']);
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.06;
  // x は足もとの中心、y は足もと。facing が -1 なら左右反転
  function drawHero(g, id, frame, x, y, facing, alpha = 1, shadow = false) {
    const im = images[shadow ? id + ':shadow' : id];
    const f = H.SPRITES[id].frames[frame] || H.SPRITES[id].frames.idleA;
    if (!im) return;
    const [sx, sy, w, h, ax, ay] = f;
    // 正面の絵は向きで反転しない
    if (frame === 'front') facing = 1;
    if (alpha < 1) g.globalAlpha = alpha;
    g.save();
    if (facing < 0) { g.scale(-1, 1); x = -x; }
    const dx = Math.round(x - ax);
    const dy = Math.round(y - ay);
    g.drawImage(im, sx, sy, w, h, dx, dy, w, h);
    // 髪のなびき: 揺らす髪の点を、行ごとに左右へ 1 点ほどずらして重ねる（毛先ほど大きく）
    const hair = !shadow && alpha >= 1 && images[id + ':hair'];
    if (hair) {
      const t = now();
      const moving = MOVING.has(frame);
      for (let yy = Math.floor(h * P.HAIR.top); yy < Math.ceil(h * P.HAIR.bottom); yy += 2) {
        const off = P.hairOffset(yy, h, t, moving);
        if (off) g.drawImage(hair, sx, sy + yy, w, 2, dx + off, dy + yy, w, 2);
      }
    }
    g.restore();
    if (alpha < 1) g.globalAlpha = 1;
  }

  // ---------- 敵と拾い物 ----------
  let SPR = null;
  function makeSprites() {
    SPR = {
      slime: frames(E.slime()),
      bat: frames(E.bat()),
      ghost: frames(E.ghost()),
      plush: frames(E.plush()),
      heart: frames(E.heart()),
      shard: frames(E.shard()),
      star: frames(E.star()),
      aqua: frames(E.aqua()),
      fire: frames(E.fire()),
      bell: frames(E.bell()),
      batShot: frames(E.batShot()),
      crystal: frames(E.crystal()),
      ink: frames(E.ink()),
      tassel: frames(E.tassel()),
      pearl: frames(E.pearl()),
      fan: frames(E.fan()),
      beat: frames(E.beat()),
      spark: frames(E.spark()),
      punch: frames(E.punch()),
      rose: frames(E.rose()),
      ring: frames(E.ring()),
      impact: frames(E.impact()),
      bigHeart: frames(E.bigHeart()),
      orb: frames([orb(['#fffbe0', '#ffe08a', '#ffb35a'])]),
      dark: frames([orb(['#e8d2ff', '#a57ce0', '#5b3a8e'])]),
      link: frames([chainLink()]),
    };
    // 通常攻撃の弧はキャラごとの色（heroes.js の FX）
    for (const [id, c] of Object.entries(H.FX)) {
      SPR['slash_' + id] = frames([crescent(20, 6, c.slash)]);
      SPR['fin_' + id] = frames([crescent(30, 9, c.fin)]);
    }
    return SPR;
  }
  // 三日月の太刀筋（通常攻撃の光）。右向き
  function crescent(r, th, ramp) {
    const img = P.create(r + 4, r * 2 + 4);
    const cols = ramp.map(P.hex);
    const cy = r + 2;
    for (let y = 0; y < img.h; y++) {
      for (let x = 0; x < img.w; x++) {
        const d1 = Math.hypot(x + 0.5, y + 0.5 - cy);
        const d2 = Math.hypot(x + 0.5 + th, y + 0.5 - cy);
        if (d1 <= r && d2 > r - 1 && x > 0) {
          const t = Math.abs(y + 0.5 - cy) / r;
          set(img, x, y, cols[Math.min(cols.length - 1, Math.floor(t * cols.length))]);
        }
      }
    }
    return img;
  }
  function set(img, x, y, c) { P.set(img, x, y, c); }
  function orb(ramp) {
    const img = P.create(10, 10);
    P.ball(img, 5, 5, 3.6, 3.6, ramp, 1);
    return P.outline(img, LINE, null, false);
  }
  function chainLink() {
    const img = P.create(6, 5);
    P.dots(img, 0, 0, ['.kkkk.', 'kwsswk', 'ks..sk', 'kwsswk', '.kkkk.'], { k: LINE, w: '#ffffff', s: '#b9b2cc' });
    return img;
  }
  function drawSpr(g, list, i, x, y, facing = 1) {
    const f = list[i % list.length];
    g.drawImage(facing > 0 ? f.r : f.l, Math.round(x), Math.round(y));
  }

  // ---------- 背景 ----------
  const THEMES = {
    town: { sky: ['#1c1233', '#3b2560', '#6b3f8c'], moon: [196, 64, 26], far: '#2f1f4f', mid: '#3e2865', lit: '#ffd27a', top: '#8a6bc0', fill: '#4e3478', dark: '#33224f' },
    forest: { sky: ['#131029', '#2a1d4d', '#4b3175'], moon: [60, 52, 16], far: '#241a40', mid: '#2f2252', lit: '#b9ffd9', top: '#88cfb7', fill: '#4a3466', dark: '#2f2145' },
    tower: { sky: ['#140e24', '#21173c', '#33245a'], moon: [210, 70, 18], far: '#2a1d48', mid: '#382760', lit: '#d9c2ff', top: '#a294c4', fill: '#5c4f80', dark: '#3a3058' },
    roof: { sky: ['#1a1030', '#3a2462', '#7a4a98'], moon: [135, 96, 44], far: '#2b1c48', mid: '#3a2862', lit: '#ffe6a8', top: '#a294c4', fill: '#5c4f80', dark: '#3a3058' },
  };
  // 決まった並びの乱数（毎回同じ星・同じ家並みにする）
  function rng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  function makeBackground(theme) {
    const th = THEMES[theme];
    const r = rng(theme.length * 977 + 13);
    // 空（動かない）
    const [sky, gs] = canvas(W, HGT);
    const grad = gs.createLinearGradient(0, 0, 0, HGT);
    grad.addColorStop(0, th.sky[0]);
    grad.addColorStop(0.55, th.sky[1]);
    grad.addColorStop(1, th.sky[2]);
    gs.fillStyle = grad;
    gs.fillRect(0, 0, W, HGT);
    for (let i = 0; i < 70; i++) {
      gs.fillStyle = r() < 0.2 ? '#fff1b8' : '#e9dcff';
      const s = r() < 0.15 ? 2 : 1;
      gs.fillRect(Math.floor(r() * W), Math.floor(r() * HGT * 0.6), s, s);
    }
    const [mx, my, mr] = th.moon;
    const moon = P.create(mr * 2 + 4, mr * 2 + 4);
    P.ball(moon, mr + 2, mr + 2, mr, mr, ['#fffdf0', '#fff6d6', '#f8e8bc', '#efd9a2'], 1);
    gs.globalAlpha = 0.25;
    gs.fillStyle = '#fff1c4';
    gs.beginPath();
    gs.arc(mx, my, mr * 1.7, 0, Math.PI * 2);
    gs.fill();
    gs.globalAlpha = 1;
    gs.drawImage(toCanvas(moon), mx - mr - 2, my - mr - 2);
    // 遠景・中景（横につないで繰り返す）
    const far = layer(theme, th, r, 0.5);
    const mid = layer(theme, th, r, 1);
    return { theme, sky, far, mid, flies: Array.from({ length: 14 }, () => [r() * 600, r() * HGT * 0.8, r() * 6.28]) };
  }
  function layer(theme, th, r, depth) {
    const LW = 540;
    const [c, g] = canvas(LW, HGT);
    const base = depth < 1 ? 196 : 232;
    g.fillStyle = depth < 1 ? th.far : th.mid;
    if (theme === 'town' || theme === 'roof') {
      let x = 0;
      while (x < LW) {
        const w = 22 + Math.floor(r() * 30);
        const h = (depth < 1 ? 40 : 30) + Math.floor(r() * (depth < 1 ? 70 : 50));
        g.fillRect(x, base - h, w, HGT);
        // 三角屋根と窓
        g.beginPath();
        g.moveTo(x - 2, base - h);
        g.lineTo(x + w / 2, base - h - 10);
        g.lineTo(x + w + 2, base - h);
        g.fill();
        g.fillStyle = th.lit;
        for (let wy = base - h + 8; wy < base - 4; wy += 10) {
          for (let wx = x + 4; wx < x + w - 4; wx += 8) if (r() < (depth < 1 ? 0.25 : 0.35)) g.fillRect(wx, wy, 3, 4);
        }
        g.fillStyle = depth < 1 ? th.far : th.mid;
        x += w + Math.floor(r() * 6);
      }
    } else if (theme === 'forest') {
      for (let x = 0; x < LW; x += 14 + Math.floor(r() * 16)) {
        const h = (depth < 1 ? 70 : 50) + Math.floor(r() * 60);
        const w = 16 + Math.floor(r() * 14);
        for (let i = 0; i < 4; i++) {
          const y = base - h + i * (h / 5);
          const ww = w * (0.35 + i * 0.22);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x - ww, y + h / 4);
          g.lineTo(x + ww, y + h / 4);
          g.fill();
        }
        g.fillRect(x - 2, base - 10, 4, HGT);
      }
      g.fillRect(0, base, LW, HGT);
    } else {
      // 塔の内側: 柱と、月明かりの入るアーチの窓
      for (let x = 0; x < LW; x += 90) {
        g.fillRect(x, 0, 16, HGT);
        if (depth < 1) continue;
        g.fillStyle = th.lit;
        g.globalAlpha = 0.18;
        g.fillRect(x + 36, 80, 26, 70);
        g.beginPath();
        g.arc(x + 49, 80, 13, Math.PI, 0);
        g.fill();
        g.globalAlpha = 1;
        g.fillStyle = th.mid;
        g.fillRect(x + 48, 66, 2, 84);
        g.fillRect(x + 36, 110, 26, 2);
      }
    }
    if (theme !== 'forest' && theme !== 'tower') g.fillRect(0, base, LW, HGT);
    return c;
  }
  function drawBackground(g, bg, cam, tick) {
    g.drawImage(bg.sky, 0, 0);
    for (const [L, k] of [[bg.far, 0.25], [bg.mid, 0.5]]) {
      const off = Math.floor(cam * k) % L.width;
      g.drawImage(L, -off, 0);
      g.drawImage(L, L.width - off, 0);
    }
    if (bg.theme === 'forest') {
      for (const [fx, fy, ph] of bg.flies) {
        const x = Math.round(((fx - cam * 0.6) % 600 + 600) % 600 - 40);
        const y = Math.round(fy + Math.sin(tick / 40 + ph) * 6);
        g.globalAlpha = 0.5 + 0.5 * Math.sin(tick / 20 + ph);
        g.fillStyle = '#d6ffe9';
        g.fillRect(x, y, 2, 2);
      }
      g.globalAlpha = 1;
    }
  }

  // ---------- 地形のマス ----------
  function makeTiles(theme) {
    const th = THEMES[theme];
    const tiles = {};
    const tile = (draw) => {
      const [c, g] = canvas(T, T);
      draw(g);
      return c;
    };
    const px = (g, c, x, y, w = 1, h = 1) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    tiles['#top'] = tile((g) => {
      px(g, th.fill, 0, 0, T, T);
      px(g, th.dark, 0, 9, T, 1);
      px(g, th.dark, 6, 13, 1, 1); px(g, th.dark, 13, 15, 2, 1);
      px(g, th.top, 0, 0, T, 6);
      px(g, '#ffffff', 2, 1, 3, 1); px(g, '#ffffff', 11, 1, 2, 1);
      px(g, LINE, 0, 6, T, 1);
      for (let x = 1; x < T; x += 4) px(g, th.top, x, 7, 2, 1);
    });
    tiles['#'] = tile((g) => {
      px(g, th.fill, 0, 0, T, T);
      px(g, th.dark, 3, 4, 2, 1); px(g, th.dark, 12, 9, 2, 1); px(g, th.dark, 7, 14, 1, 1);
    });
    const brick = (g, top) => {
      px(g, th.fill, 0, 0, T, T);
      px(g, th.top, 0, 0, T, 1);
      px(g, LINE, 0, 8, T, 1); px(g, LINE, 0, 17, T, 1);
      px(g, LINE, 8, 0, 1, 8); px(g, LINE, 3, 9, 1, 8); px(g, LINE, 14, 9, 1, 8);
      px(g, th.top, 1, 1, 6, 1); px(g, th.top, 10, 1, 6, 1); px(g, th.top, 5, 10, 8, 1);
      px(g, th.dark, 1, 7, 7, 1); px(g, th.dark, 9, 7, 8, 1);
      if (top) { px(g, LINE, 0, 0, T, 1); px(g, '#ffffff', 2, 1, 2, 1); }
    };
    tiles['=top'] = tile((g) => brick(g, true));
    tiles['='] = tile((g) => brick(g, false));
    tiles['-'] = tile((g) => {
      px(g, LINE, 0, 0, T, 6);
      px(g, th.top, 1, 1, T - 2, 2);
      px(g, th.dark, 1, 3, T - 2, 2);
      px(g, '#ffffff', 3, 1, 3, 1);
      px(g, LINE, 3, 6, 2, 3); px(g, LINE, 13, 6, 2, 3);
    });
    tiles['^'] = tile((g) => {
      for (let i = 0; i < 3; i++) {
        const x0 = i * 6;
        for (let y = 0; y < 8; y++) {
          const w = Math.max(1, Math.floor((y + 1) * 0.75));
          px(g, LINE, x0 + 3 - w, 10 + y, w * 2, 1);
          if (y > 1 && w > 1) px(g, y < 4 ? '#ffd6ec' : '#d77bb5', x0 + 4 - w, 10 + y, w * 2 - 2, 1);
        }
      }
    });
    return tiles;
  }

  // ---------- 置物（月の灯・門・扉・立て札） ----------
  function drawLamp(g, x, y, lit, tick) {
    // x, y はマスの左上。柱の先に月の形の灯
    g.fillStyle = LINE;
    g.fillRect(x + 7, y - 22, 4, 40);
    g.fillStyle = '#6c5a8e';
    g.fillRect(x + 8, y - 22, 2, 39);
    g.fillStyle = LINE;
    g.fillRect(x + 2, y - 34, 14, 13);
    g.fillStyle = lit ? '#fff1b8' : '#4b3e66';
    g.fillRect(x + 4, y - 32, 10, 9);
    if (lit) {
      g.fillStyle = '#ffd27a';
      g.fillRect(x + 4, y - 26, 10, 3);
      g.globalAlpha = 0.25 + 0.1 * Math.sin(tick / 15);
      g.fillStyle = '#fff1b8';
      g.beginPath();
      g.arc(x + 9, y - 28, 14, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
  }
  function drawGate(g, x, y, tick) {
    // 月の門。地面から 3 マス半の高さ
    g.fillStyle = LINE;
    g.fillRect(x - 12, y - 58, 6, 76);
    g.fillRect(x + 24, y - 58, 6, 76);
    g.fillRect(x - 16, y - 64, 50, 8);
    g.fillStyle = '#c9b2ef';
    g.fillRect(x - 11, y - 57, 4, 75);
    g.fillRect(x + 25, y - 57, 4, 75);
    g.fillRect(x - 15, y - 63, 48, 5);
    g.globalAlpha = 0.35 + 0.15 * Math.sin(tick / 12);
    g.fillStyle = '#ffe6a8';
    g.fillRect(x - 6, y - 56, 30, 74);
    g.globalAlpha = 1;
    g.fillStyle = '#fff1c4';
    g.beginPath();
    g.arc(x + 9, y - 74, 7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c9b2ef';
    g.beginPath();
    g.arc(x + 12, y - 76, 6, 0, Math.PI * 2);
    g.fill();
  }
  function drawDoor(g, x, y) {
    g.fillStyle = LINE;
    g.fillRect(x - 2, y - 40, 22, 58);
    g.beginPath();
    g.arc(x + 9, y - 40, 11, Math.PI, 0);
    g.fill();
    g.fillStyle = '#7a4a98';
    g.fillRect(x + 1, y - 38, 16, 56);
    g.beginPath();
    g.arc(x + 9, y - 38, 8, Math.PI, 0);
    g.fill();
    g.fillStyle = '#ffd27a';
    g.fillRect(x + 13, y - 8, 2, 3);
  }
  function drawSign(g, x, y) {
    g.fillStyle = LINE;
    g.fillRect(x + 7, y + 4, 4, 14);
    g.fillRect(x - 1, y - 6, 20, 12);
    g.fillStyle = '#f3e6ff';
    g.fillRect(x, y - 5, 18, 10);
    g.fillStyle = '#8f63c9';
    g.fillRect(x + 3, y - 2, 12, 1);
    g.fillRect(x + 3, y + 1, 8, 1);
  }

  root.Yoru = root.Yoru || {};
  root.Yoru.Art = {
    W, H: HGT, T, LINE, THEMES, images, loadHeroes, drawHero, makeSprites, get SPR() { return SPR; }, drawSpr,
    makeBackground, drawBackground, makeTiles, drawLamp, drawGate, drawDoor, drawSign, canvas,
  };
})(window);
