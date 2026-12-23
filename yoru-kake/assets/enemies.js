// ヨルカケ: 敵と拾い物の絵。pixel.js で 1 点ずつ塗る（シートのチビキャラと同じ、太い暗い輪郭・紫の柔らかい塗り）。
// どれも右向きで描き、左を向くときは描くときに反転する。返すのは pixel.js の絵（w・h・data）の配列（こま）
(function (root) {
  'use strict';
  const P = root.Yoru.Pixel;
  const LINE = '#2a1838';
  const SEAM = '#5b3a7e';
  const LILAC = ['#f6e6ff', '#dcb8f7', '#b98be6', '#9064cc', '#6c47a3'];

  // 目（白い光が 1 点入ったチビ目）と頬
  const EYE = { k: LINE, w: '#ffffff' };
  function face(img, lx, rx, y, mouth = 'smile') {
    P.dots(img, lx, y, ['wk', 'kk', 'kk'], EYE);
    P.dots(img, rx, y, ['wk', 'kk', 'kk'], EYE);
    P.dots(img, lx - 2, y + 3, ['pp'], { p: '#ff9ccf' });
    P.dots(img, rx + 2, y + 3, ['pp'], { p: '#ff9ccf' });
    const mx = Math.round((lx + rx) / 2);
    if (mouth === 'smile') P.dots(img, mx, y + 4, ['k.k', '.k.'], EYE);
    else if (mouth === 'o') P.dots(img, mx, y + 4, ['.k.', 'k.k', '.k.'], EYE);
    else if (mouth === 'grr') P.dots(img, mx, y + 4, ['kkk'], EYE);
  }

  // ぷにゅ: はねて寄ってくるスライム。こま 0 = 普通、1 = 縮む（はねる前）、2 = 伸びる（空中）
  function slime() {
    return [
      { cx: 14, cy: 15.5, rx: 12.5, ry: 8.5, ey: 12 },
      { cx: 14, cy: 17, rx: 13.5, ry: 7, ey: 14 },
      { cx: 14, cy: 13.5, rx: 11, ry: 10, ey: 10 },
    ].map((s) => {
      const img = P.create(30, 26);
      P.poly(img, [[s.cx - 2, s.cy - s.ry + 1], [s.cx + 1, s.cy - s.ry - 4], [s.cx + 4, s.cy - s.ry - 3], [s.cx + 2, s.cy - s.ry + 2]], ['#dcb8f7', '#b98be6'], 2);
      P.ball(img, s.cx, s.cy, s.rx, s.ry, LILAC, 1);
      P.dots(img, Math.round(s.cx - s.rx * 0.55), Math.round(s.cy - s.ry * 0.55), ['ww', 'w.'], { w: '#ffffff' });
      face(img, Math.round(s.cx - 4), Math.round(s.cx + 3), s.ey + 2);
      return P.outline(img, LINE, SEAM);
    });
  }

  // ヨルバ: 波を描いて飛び、真上に来ると急降下するコウモリ。こま 0 = 翼が上、1 = 翼が下
  function bat() {
    const BODY = ['#a07ad6', '#7d58b8', '#5d3f96', '#432c73'];
    const WING = ['#c3a6ee', '#9b7bd6', '#7a59bd'];
    const wings = [
      [[13, 12], [3, 2], [5, 8], [1, 11], [6, 13], [9, 17]],
      [[13, 13], [2, 15], [5, 18], [4, 22], [9, 20], [11, 18]],
    ];
    return wings.map((lw) => {
      const img = P.create(36, 26);
      const rw = lw.map(([x, y]) => [35 - x, y]);
      P.poly(img, lw, WING, 2);
      P.poly(img, rw, WING, 2);
      P.poly(img, [[12, 9], [13, 2], [17, 8]], BODY, 3);
      P.poly(img, [[19, 8], [23, 2], [24, 9]], BODY, 3);
      P.ball(img, 18, 13, 7.5, 7, BODY, 4);
      P.ball(img, 18, 16, 4, 2.6, ['#e2ccff', '#c2a3ef'], 5);
      P.dots(img, 14, 11, ['wp', 'pp'], { w: '#ffffff', p: '#ff6fd0' });
      P.dots(img, 20, 11, ['wp', 'pp'], { w: '#ffffff', p: '#ff6fd0' });
      P.dots(img, 16, 15, ['kkkk', 'w..w'], { k: LINE, w: '#ffffff' });
      return P.outline(img, LINE, SEAM);
    });
  }

  // ともしび: 灯りを提げてただよい、ゆっくりした光の玉を撃つおばけ。こま 0・1 = すその揺れ
  function ghost() {
    const SHEET = ['#fff8ff', '#efe2fc', '#d6c0f3', '#b597e3'];
    const LAMP = ['#fff4c2', '#ffd27a', '#f2a24e'];
    const skirts = [
      [[5, 17], [25, 17], [25, 27], [22, 31], [19, 28], [16, 32], [13, 28], [10, 31], [7, 28], [5, 29]],
      [[5, 17], [25, 17], [25, 29], [23, 27], [20, 31], [17, 28], [14, 31], [11, 28], [8, 31], [5, 27]],
    ];
    return skirts.map((sk) => {
      const img = P.create(36, 36);
      P.poly(img, [[9, 8], [20, 5], [27, 1], [26, 6], [21, 9]], ['#8f63c9', '#6c47a3'], 2);
      P.ball(img, 28, 2.5, 2.4, 2.4, ['#fff4c2', '#ffd27a'], 3);
      P.poly(img, sk, SHEET, 4);
      P.ball(img, 15, 15, 10.5, 9.5, SHEET, 5);
      face(img, 11, 17, 13, 'o');
      // 灯り（右手に提げる）
      P.rect(img, 29, 18, 1, 4, '#5a3a2a', 6);
      P.poly(img, [[26, 22], [33, 22], [34, 26], [33, 31], [26, 31], [25, 26]], LAMP, 7);
      P.rect(img, 26, 21, 8, 1, '#5a3a2a', 6);
      P.rect(img, 26, 31, 8, 1, '#5a3a2a', 6);
      P.ball(img, 22, 21, 2.2, 2, SHEET, 6);
      return P.outline(img, LINE, SEAM);
    });
  }

  // ぬいぐるみ兵: 針の槍を持って歩き、近づくと突進するくまのぬいぐるみ。こま 0・1 = 歩き、2 = 突進
  function plush() {
    const FUR = ['#f0d7ff', '#d4aef2', '#b386e0', '#8c60c4'];
    const SCARF = ['#ff8a9b', '#d94a62', '#a8304a'];
    const poses = [
      { lean: 0, legs: [[11, 33], [20, 33]], lance: [[23, 23], [33, 17]] },
      { lean: 0, legs: [[12, 32], [19, 34]], lance: [[23, 24], [33, 19]] },
      { lean: 2, legs: [[9, 33], [20, 32]], lance: [[24, 24], [35, 24]] },
    ];
    return poses.map((p) => {
      const img = P.create(38, 38);
      const L = p.lean;
      for (const [x, y] of p.legs) P.ball(img, x, y, 3.4, 2.8, FUR, 1);
      P.ball(img, 15 + L, 26, 8.5, 7.5, FUR, 2);
      P.ball(img, 15 + L, 27, 4.6, 4, ['#fbeeff', '#ead2fb'], 3);
      P.dots(img, 11 + L, 27, ['k.........'.slice(0, 1), '', 'k'], { k: '#8c60c4' });
      P.dots(img, 19 + L, 27, ['k', '', 'k'], { k: '#8c60c4' });
      // 針の槍
      const [a, b] = p.lance;
      P.poly(img, [[a[0], a[1] - 1], [b[0], b[1] - 0.5], [b[0], b[1] + 0.5], [a[0], a[1] + 1]], ['#ffffff', '#d7d2e6', '#a69fbd'], 4);
      P.ball(img, 23 + L, 23, 2.6, 2.4, FUR, 5);
      P.ball(img, 7 + L, 24, 2.6, 2.4, FUR, 5);
      P.ball(img, 8 + L, 4.5, 3.4, 3.4, FUR, 6);
      P.ball(img, 22 + L, 4.5, 3.4, 3.4, FUR, 6);
      P.ball(img, 15 + L, 11.5, 9.5, 8.5, FUR, 7);
      P.dots(img, 7 + L, 3, ['.p', 'pp'], { p: '#ffb3dc' });
      P.dots(img, 21 + L, 3, ['p.', 'pp'], { p: '#ffb3dc' });
      P.ball(img, 16 + L, 14.5, 3.6, 2.6, ['#fff3fb', '#f1d8ee'], 8);
      P.dots(img, 11 + L, 9, ['ww', 'kk', 'kk'], { k: LINE, w: '#ffffff' });
      P.dots(img, 18 + L, 9, ['k.k', '.k.', 'k.k'], { k: LINE });
      P.dots(img, 15 + L, 13, ['kk', '.k'], { k: LINE });
      P.dots(img, 9 + L, 13, ['pp'], { p: '#ff9ccf' });
      P.dots(img, 21 + L, 13, ['pp'], { p: '#ff9ccf' });
      // 赤い首巻き（ツバキの差し色とそろえる）
      P.poly(img, [[7 + L, 18], [23 + L, 18], [23 + L, 21], [7 + L, 21]], SCARF, 8);
      P.poly(img, [[7 + L, 19], [1 + L, 23], [3 + L, 25], [9 + L, 21]], SCARF, 8);
      return P.outline(img, LINE, SEAM);
    });
  }

  // 拾い物: ハート（体力が 2 戻る）、星のかけら（得点。50 個で必殺のゲージが満ちる）
  function heart() {
    const img = P.create(16, 15);
    const R = ['#ffd6ec', '#ff8fc8', '#e85aa4', '#b8327c'];
    P.ball(img, 5, 5.5, 4.3, 4.3, R, 1);
    P.ball(img, 10.5, 5.5, 4.3, 4.3, R, 1);
    P.poly(img, [[1, 6], [15, 6], [8, 14]], R.slice(1), 1);
    P.dots(img, 3, 3, ['ww', 'w.'], { w: '#ffffff' });
    return [P.outline(img, LINE, null, false)];
  }
  // ライバル 4 人の弾（シートの「スキル例」の 1 つ目）とコウモリの群れ。右へ飛ぶ向きで描く
  function star() {
    const img = P.create(15, 15);
    const C = ['#fffbe0', '#ffe27a', '#ffb43c', '#c76a1a'];
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? 2.8 : 6.8;
      pts.push([7.5 + Math.cos(a) * r, 7.8 + Math.sin(a) * r]);
    }
    P.poly(img, pts, C, 1);
    P.dots(img, 6, 5, ['w'], { w: '#ffffff' });
    return [P.outline(img, LINE, null, false)];
  }
  function aqua() {
    const img = P.create(17, 12);
    const C = ['#e8fbff', '#9ae4fa', '#4bb8e6', '#2a74b8'];
    P.ball(img, 11, 6, 4.6, 4.2, C, 1);
    P.poly(img, [[1, 6], [9, 2.4], [9, 9.6]], C.slice(1), 1);
    P.dots(img, 10, 4, ['ww', 'w.'], { w: '#ffffff' });
    return [P.outline(img, LINE, null, false)];
  }
  function fire() {
    const img = P.create(17, 13);
    const C = ['#fff1b0', '#ffc24a', '#ff7a3c', '#b33a2a'];
    P.ball(img, 11, 6.5, 4.6, 4.6, C, 1);
    P.poly(img, [[1, 3], [9, 3.4], [9, 9.6], [2, 10]], C.slice(1), 1);
    P.dots(img, 11, 5, ['ww', 'w.'], { w: '#fffbe0' });
    return [P.outline(img, LINE, null, false)];
  }
  function bell() {
    const img = P.create(14, 15);
    const C = ['#fff3c4', '#ffd25a', '#e4a12a', '#a8681a'];
    P.ball(img, 7, 8, 5.6, 5.4, C, 1);
    P.rect(img, 6, 1, 2, 2, C[2]);
    P.rect(img, 2, 9, 10, 1, C[3]);
    P.dots(img, 6, 11, ['kk'], { k: LINE });
    P.dots(img, 5, 5, ['ww'], { w: '#ffffff' });
    return [P.outline(img, LINE, null, false)];
  }
  function batShot() {
    return [0, 1].map((f) => {
      const img = P.create(18, 12);
      const C = ['#b98be6', '#7a4cb4', '#4a2a78', '#2c1a45'];
      P.ball(img, 9, 6.5, 3.2, 3, C, 1);
      const up = f ? 0 : 3;
      P.poly(img, [[8, 6], [1, 2 + up], [3, 9]], C.slice(1), 1);
      P.poly(img, [[10, 6], [17, 2 + up], [15, 9]], C.slice(1), 1);
      P.dots(img, 8, 6, ['r.r'], { r: '#ff6a7a' });
      return P.outline(img, LINE, null, false);
    });
  }
  // リン・スミレ・トウカの弾。ホノカはマオの火の玉と同じ絵を使う
  function crystal() {
    const img = P.create(18, 9);
    const C = ['#ffffff', '#e2f0ff', '#a8c4e8', '#4a5a78'];
    P.poly(img, [[1, 4.5], [6, 1.2], [17, 4.5], [6, 7.8]], C, 1);
    P.rect(img, 6, 4, 9, 1, '#ffffff');
    return [P.outline(img, LINE, null, false)];
  }
  // トウカのタッセルピアース: 銀の穂先と、うしろになびく薄紫の房
  function tassel() {
    return [0, 1].map((f) => {
      const img = P.create(22, 11);
      const S = ['#ffffff', '#e4e8f0', '#a8b0c4', '#4a5068'];
      P.poly(img, [[9, 5.5], [13, 2], [21, 5.5], [13, 9]], S, 1);
      P.rect(img, 6, 5, 5, 1, '#c89a3a');
      const T = ['#f0e4ff', '#c8a8f0', '#9070c8', '#5a3a8a'];
      P.ball(img, 4, f ? 4.5 : 6.5, 2.6, 2, T, 1);
      P.ball(img, 1.8, f ? 6.5 : 4.5, 1.4, 1.4, T.slice(1), 1);
      return P.outline(img, LINE, null, false);
    });
  }
  // 2026-12-23 に足した 7 人の弾。どれも右向きに描く
  // カノン: 真珠 2 粒と音符
  function pearl() {
    return [0, 1].map((f) => {
      const img = P.create(18, 13);
      const C = ['#ffffff', '#f4eee0', '#d8ccb0', '#8a7a5a'];
      P.ball(img, 13, 7, 3.6, 3.6, C, 1);
      P.ball(img, 6, f ? 5 : 8, 2.4, 2.4, C, 1);
      P.rect(img, 2, f ? 2 : 4, 1, 6, '#e8c870');
      P.ball(img, 1.6, f ? 8 : 10, 1.4, 1.2, ['#fff4d0', '#e8c870', '#8a6a2a'], 1);
      P.dots(img, 12, 5, ['w'], { w: '#ffffff' });
      return P.outline(img, LINE, null, false);
    });
  }
  // マイ: 開いた扇
  function fan() {
    return [0, 1].map((f) => {
      const img = P.create(18, 16);
      const C = ['#ffffff', '#e8f4ff', '#a8d0f0', '#4a6a90'];
      const pts = [[3, 8]];
      for (let i = 0; i <= 6; i++) {
        const a = (-0.95 + (i * 1.9) / 6) + (f ? 0.15 : -0.15);
        pts.push([3 + Math.cos(a) * 14, 8 + Math.sin(a) * 7.2]);
      }
      P.poly(img, pts, C, 1);
      P.rect(img, 2, 7, 3, 2, '#4a6a90');
      return P.outline(img, LINE, null, false);
    });
  }
  // ヒビキ: 音の輪（右へふくらむ 2 本の弧）
  function arcs(w, h, C, n) {
    const img = P.create(w, h);
    for (let k = 0; k < n; k++) {
      const pts = [];
      const r = h / 2 - 1;
      for (let i = 0; i <= 10; i++) {
        const a = -1.2 + (i * 2.4) / 10;
        pts.push([2 + k * 4 + Math.cos(a) * r * 0.55, h / 2 + Math.sin(a) * r]);
      }
      for (let i = 10; i >= 0; i--) {
        const a = -1.2 + (i * 2.4) / 10;
        pts.push([2 + k * 4 + Math.cos(a) * r * 0.55 - 2.4, h / 2 + Math.sin(a) * r * 0.86]);
      }
      P.poly(img, pts, C, 1);
    }
    return P.outline(img, LINE, null, false);
  }
  function beat() {
    return [arcs(14, 15, ['#ffffff', '#ffd8ec', '#ff8ac4', '#c04a8a'], 2), arcs(14, 15, ['#ffffff', '#ffe4f2', '#ff9ccf', '#c8508f'], 2)];
  }
  // ケイ: 光る青い星
  function spark() {
    return [0, 1].map((f) => {
      const img = P.create(16, 15);
      const C = ['#ffffff', '#d8f4ff', '#6ad0ff', '#2a78c8'];
      const pts = [];
      for (let i = 0; i < 8; i++) {
        const a = (f ? 0.4 : 0) - Math.PI / 2 + (i * Math.PI) / 4;
        const r = i % 2 ? 2.6 : 6.8;
        pts.push([9 + Math.cos(a) * r, 7.5 + Math.sin(a) * r]);
      }
      P.poly(img, pts, C, 1);
      P.rect(img, 0, 7, 3, 1, '#a8e4ff');
      return P.outline(img, LINE, null, false);
    });
  }
  // アキラ: 白い拳圧（小さな三日月）
  function punch() {
    return [arcs(12, 14, ['#ffffff', '#f4f4f8', '#c8c8d8', '#6a6a80'], 1), arcs(12, 14, ['#ffffff', '#ffffff', '#d8d8e4', '#7a7a90'], 1)];
  }
  // ハナ: バラと花びら
  function rose() {
    return [0, 1].map((f) => {
      const img = P.create(17, 13);
      const C = ['#ffe0ea', '#ff7aa0', '#d83a64', '#8a1a38'];
      P.ball(img, 11.5, 6.5, 4.6, 4.4, C, 1);
      P.dots(img, 10, 5, ['.k.', 'k.k'], { k: C[3] });
      P.ball(img, 4, f ? 3.5 : 9.5, 1.8, 1.5, C.slice(1), 1);
      P.ball(img, 1.8, f ? 9 : 4, 1.3, 1.1, C.slice(1), 1);
      return P.outline(img, LINE, null, false);
    });
  }
  // 必殺の大きな弾（ヒビキ・ケイの衝撃波、アキラの拳の衝撃、ハナの大きなハート）
  function ring() {
    return [arcs(24, 34, ['#ffffff', '#eef4ff', '#a8c8ff', '#5a6ab8'], 3), arcs(24, 34, ['#ffffff', '#f4f0ff', '#c0b0ff', '#6a5ab8'], 3)];
  }
  function impact() {
    return [0, 1].map((f) => {
      const img = P.create(26, 28);
      const C = ['#ffffff', '#fff6e0', '#ffd890', '#b8803a'];
      const pts = [];
      for (let i = 0; i < 16; i++) {
        const a = (f ? 0.2 : 0) + (i * Math.PI) / 8;
        const r = i % 2 ? 6 : 12.5;
        pts.push([13 + Math.cos(a) * r, 14 + Math.sin(a) * r]);
      }
      P.poly(img, pts, C, 1);
      P.ball(img, 13, 14, 4.5, 4.5, ['#ffffff', '#ffffff', '#fff6e0'], 1);
      return P.outline(img, LINE, null, false);
    });
  }
  function bigHeart() {
    return [0, 1].map((f) => {
      const img = P.create(24, 22);
      const C = ['#ffe4ee', '#ff9cc0', '#ff5a8c', '#b02a5a'];
      const s = f ? 1 : 0.92;
      P.ball(img, 12 - 5 * s, 8, 5.6 * s, 5.4 * s, C, 1);
      P.ball(img, 12 + 5 * s, 8, 5.6 * s, 5.4 * s, C, 1);
      P.poly(img, [[12 - 10.6 * s, 9], [12 + 10.6 * s, 9], [12, 9 + 11 * s]], C, 1);
      P.dots(img, 6, 5, ['ww', 'w.'], { w: '#ffffff' });
      return P.outline(img, LINE, null, false);
    });
  }
  function ink() {
    return [0, 1].map((f) => {
      const img = P.create(17, 13);
      const C = ['#8a8a9e', '#4a4a5c', '#26262f', '#101016'];
      P.ball(img, 11, 6.5, 4.8, 4.6, C, 1);
      P.ball(img, 4, f ? 4 : 9, 2, 2, C.slice(1), 1);
      P.ball(img, 2, f ? 9 : 5, 1.4, 1.4, C.slice(2), 1);
      P.dots(img, 10, 4, ['w'], { w: '#c8c8d8' });
      return P.outline(img, LINE, null, false);
    });
  }
  function shard() {
    return [0, 1].map((f) => {
      const img = P.create(12, 15);
      const C = f ? ['#fff7c9', '#ffe27a', '#e9b44c'] : ['#f7ecff', '#d8b8ff', '#a77ee6'];
      P.poly(img, [[6, 1], [10, 7], [6, 13], [2, 7]], C, 1);
      P.dots(img, 5, 4, ['w', 'w'], { w: '#ffffff' });
      return P.outline(img, LINE, null, false);
    });
  }

  root.Yoru = root.Yoru || {};
  root.Yoru.Enemies = { slime, bat, ghost, plush, heart, star, aqua, fire, bell, batShot, crystal, ink, tassel, pearl, fan, beat, spark, punch, rose, ring, impact, bigHeart, shard, LINE };
  if (typeof module === 'object' && module.exports) module.exports = root.Yoru.Enemies;
})(typeof window !== 'undefined' ? window : globalThis);
