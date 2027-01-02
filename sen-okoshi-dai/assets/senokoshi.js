/* センオコシ台の処理本体。画像の白黒分け・仕上がり寸法（mm）での判定・輪郭の線起こし・SVG の組み立て。
   画面（app.js）と Web Worker（worker.js）の両方から読み、Node.js の単体テストからも require する。
   Why not imagetracerjs などの既存ライブラリ: このリポジトリは公開ページに外部ライブラリを入れない決まり。
   必要なのは白黒の輪郭追跡と、寸法で測るための距離変換・連結成分・細線化だけなので自前で書く。
   Why not Potrace: GPL なので同梱しない。曲線の当てはめは簡略版（折れ線の間引き＋角以外を 2 次ベジェで丸める）にした */
(function (root) {
  'use strict';

  /* 加工方法ごとの初期値（目安）。お使いの機械・業者の仕様があればそちらを優先する */
  const PRESETS = {
    cut: {
      name: 'カット', note: 'レーザーやカッティングマシンで切り抜く',
      minLineMm: 0.5, minAreaMm2: 1.0, speckMm2: 0.3, gapMm: 2,
      levels: 1, maxLevels: 1, oneBody: true, output: 'stroke',
    },
    engrave: {
      name: '刻印', note: 'レーザーで表面を彫る・焼く',
      minLineMm: 0.15, minAreaMm2: 0.05, speckMm2: 0.02, gapMm: 1,
      levels: 2, maxLevels: 3, oneBody: false, output: 'fill',
    },
    stamp: {
      name: 'スタンプ', note: 'ゴム印・消しゴムはんこの版',
      minLineMm: 0.3, minAreaMm2: 0.3, speckMm2: 0.05, gapMm: 1,
      levels: 1, maxLevels: 1, oneBody: false, output: 'fill',
    },
  };
  const PROCESSES = ['cut', 'engrave', 'stamp'];
  /* これより太い所は「線」ではなく「面」とみなし、閉じていない線の判定から外す */
  const MAX_STROKE_MM = 3;
  const SMOOTH_EPS = { fine: 0.6, normal: 1.0, smooth: 1.8 };
  const LEVEL_FILLS = { 1: ['#000000'], 2: ['#808080', '#000000'], 3: ['#b3b3b3', '#666666', '#000000'] };
  /* 画面の重ね表示の区分 */
  const CODE = { PAPER: 0, INK: 1, LIGHT: 2, THIN: 3, ISLAND: 4 };
  const INF = 1e20;
  const N8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const N4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];

  /* ---------- 画像の白黒分け ---------- */

  /* RGBA を灰色（0=黒〜255=白）にする。透明な所は白い紙の上に置いたとみなす */
  function toGray(rgba, w, h) {
    const n = w * h;
    const g = new Uint8Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const a = rgba[j + 3] / 255;
      const lum = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
      g[i] = Math.round(255 - a * (255 - lum));
    }
    return g;
  }

  /* 半径 r の箱形ぼかし（紙の目やスキャンのざらつきを均す） */
  function boxBlur(gray, w, h, r) {
    if (!r) return Uint8Array.from(gray);
    const tmp = new Float32Array(w * h);
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0, c = 0;
        for (let k = -r; k <= r; k++) {
          const xx = x + k;
          if (xx >= 0 && xx < w) { s += gray[y * w + xx]; c++; }
        }
        tmp[y * w + x] = s / c;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0, c = 0;
        for (let k = -r; k <= r; k++) {
          const yy = y + k;
          if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; c++; }
        }
        out[y * w + x] = Math.round(s / c);
      }
    }
    return out;
  }

  /* 大津の方法でしきい値を決める。戻り値 t は「灰色が t 未満なら線（インク）」 */
  function otsu(gray) {
    const hist = new Float64Array(256);
    for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
    const total = gray.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = -1, t = 128;
    for (let i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; t = i + 1; }
    }
    return t;
  }

  /* 明るい方から p（0〜1）の位置の灰色（紙の白さを知るのに使う） */
  function percentile(gray, p) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
    const want = gray.length * p;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= want) return v;
    }
    return 255;
  }

  function binarize(gray, t) {
    const m = new Uint8Array(gray.length);
    for (let i = 0; i < gray.length; i++) m[i] = gray[i] < t ? 1 : 0;
    return m;
  }

  /* 色数ぶんのしきい値（暗い順）。1 色なら [t]。2 色以上は t と紙の白さの間を分ける */
  function levelThresholds(t, paper, levels) {
    const out = [t];
    const top = Math.max(t + levels, paper - 8);
    for (let k = 1; k < levels; k++) out.push(Math.round(t + (top - t) * (k / levels)));
    return out;
  }

  /* ---------- 連結成分・ゴミ取り ---------- */

  /* mask の値が value の画素のかたまりに番号を付ける（conn8 なら斜めもつながりとみなす） */
  function labelComponents(mask, w, h, value, conn8) {
    const n = w * h;
    const labels = new Int32Array(n);
    const stack = new Int32Array(n);
    const areas = [0];
    const edges = [false];
    const nb = conn8 ? N8 : N4;
    let count = 0;
    for (let s = 0; s < n; s++) {
      if (mask[s] !== value || labels[s]) continue;
      count++;
      let top = 0, area = 0, edge = false;
      stack[top++] = s;
      labels[s] = count;
      while (top) {
        const p = stack[--top];
        area++;
        const x = p % w, y = (p - x) / w;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
        for (let k = 0; k < nb.length; k++) {
          const nx = x + nb[k][0], ny = y + nb[k][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (mask[q] === value && !labels[q]) { labels[q] = count; stack[top++] = q; }
        }
      }
      areas.push(area);
      edges.push(edge);
    }
    return { labels, count, areas, edges };
  }

  /* minPx 画素未満の点（インクのかたまり）を消し、線の中の小さな白い穴を埋める */
  function despeckle(mask, w, h, minPx) {
    const out = Uint8Array.from(mask);
    let dots = 0, holes = 0;
    if (minPx <= 1) return { mask: out, dots, holes };
    const ink = labelComponents(mask, w, h, 1, true);
    for (let i = 0; i < out.length; i++) {
      const l = ink.labels[i];
      if (l && ink.areas[l] < minPx) out[i] = 0;
    }
    for (let l = 1; l <= ink.count; l++) if (ink.areas[l] < minPx) dots++;
    const bg = labelComponents(out, w, h, 0, false);
    for (let i = 0; i < out.length; i++) {
      const l = bg.labels[i];
      if (l && !bg.edges[l] && bg.areas[l] < minPx) out[i] = 1;
    }
    for (let l = 1; l <= bg.count; l++) if (!bg.edges[l] && bg.areas[l] < minPx) holes++;
    return { mask: out, dots, holes };
  }

  /* ---------- 距離変換（Felzenszwalb と Huttenlocher の方法） ---------- */

  function dt1(f, n, d, v, z) {
    let k = 0;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const dq = q - v[k];
      d[q] = dq * dq + f[v[k]];
    }
  }

  /* 各画素から、feature が 1 の最も近い画素までの距離の 2 乗。
     borderIsFeature なら画像の外側（1 画素外）も feature とみなす（紙の外は白として測るため） */
  function sqDistTo(feature, w, h, borderIsFeature) {
    const pad = borderIsFeature ? 1 : 0;
    const W = w + pad * 2, H = h + pad * 2;
    const g = new Float64Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const ix = x - pad, iy = y - pad;
        const inside = ix >= 0 && iy >= 0 && ix < w && iy < h;
        const isF = inside ? feature[iy * w + ix] === 1 : true;
        g[y * W + x] = isF ? 0 : INF;
      }
    }
    const len = Math.max(W, H);
    const f = new Float64Array(len), d = new Float64Array(len);
    const v = new Int32Array(len), z = new Float64Array(len + 1);
    for (let x = 0; x < W; x++) {
      for (let y = 0; y < H; y++) f[y] = g[y * W + x];
      dt1(f, H, d, v, z);
      for (let y = 0; y < H; y++) g[y * W + x] = d[y];
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) f[x] = g[y * W + x];
      dt1(f, W, d, v, z);
      for (let x = 0; x < W; x++) g[y * W + x] = d[x];
    }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) out[y * w + x] = Math.min(g[(y + pad) * W + x + pad], INF);
    }
    return out;
  }

  /* 各インク画素から紙（白）までの距離の 2 乗 */
  function sqDistToPaper(mask, w, h) {
    const bg = new Uint8Array(mask.length);
    for (let i = 0; i < mask.length; i++) bg[i] = mask[i] ? 0 : 1;
    return sqDistTo(bg, w, h, true);
  }

  /* ---------- 細すぎる線 ---------- */

  /* 直径 minWpx の円が通れない所（円で開いた＝オープニングで消える所）を細すぎる線とする。
     Why not 骨格の太さだけで測る: 骨格は端や分かれ目で太さを読み違えやすい。オープニングなら面の角の削れも同じ規則で扱える。
     四角い角は円で少し削れるので、面積が (minWpx)^2 / 4 に満たない削れ残りは数えない */
  function findThin(mask, w, h, minWpx, d2paper) {
    const thin = new Uint8Array(mask.length);
    const r = minWpx / 2;
    if (r < 1) return { thin, parts: [], resolvable: false };
    const d2bg = d2paper || sqDistToPaper(mask, w, h);
    const eroded = new Uint8Array(mask.length);
    const r2 = r * r;
    for (let i = 0; i < mask.length; i++) eroded[i] = mask[i] && d2bg[i] >= r2 ? 1 : 0;
    const d2er = sqDistTo(eroded, w, h, false);
    for (let i = 0; i < mask.length; i++) thin[i] = mask[i] && d2er[i] > r2 ? 1 : 0;
    const comp = labelComponents(thin, w, h, 1, true);
    const minArea = Math.max(2, (minWpx * minWpx) / 4);
    const maxD = new Float64Array(comp.count + 1);
    const sumX = new Float64Array(comp.count + 1), sumY = new Float64Array(comp.count + 1);
    for (let i = 0; i < thin.length; i++) {
      const l = comp.labels[i];
      if (!l) continue;
      if (d2bg[i] > maxD[l]) maxD[l] = d2bg[i];
      sumX[l] += i % w; sumY[l] += (i - (i % w)) / w;
    }
    const keep = new Uint8Array(comp.count + 1);
    const parts = [];
    for (let l = 1; l <= comp.count; l++) {
      if (comp.areas[l] < minArea) continue;
      keep[l] = 1;
      parts.push({
        widthPx: Math.max(1, 2 * Math.sqrt(maxD[l]) - 0.5),
        areaPx: comp.areas[l],
        x: sumX[l] / comp.areas[l], y: sumY[l] / comp.areas[l],
      });
    }
    for (let i = 0; i < thin.length; i++) thin[i] = keep[comp.labels[i]] ? 1 : 0;
    return { thin, parts, resolvable: true };
  }

  /* ---------- 外れる小片・小さすぎる点 ---------- */

  /* oneBody（カットでひと続きに残す）なら、いちばん大きいかたまり以外を外れる小片とする。
     どの加工でも、面積が minAreaPx 未満のかたまりは小さすぎる点とする */
  function findIslands(mask, w, h, minAreaPx, oneBody) {
    const comp = labelComponents(mask, w, h, 1, true);
    let largest = 0;
    for (let l = 1; l <= comp.count; l++) if (!largest || comp.areas[l] > comp.areas[largest]) largest = l;
    const flag = new Uint8Array(comp.count + 1);
    const pieces = [];
    const sumX = new Float64Array(comp.count + 1), sumY = new Float64Array(comp.count + 1);
    for (let i = 0; i < comp.labels.length; i++) {
      const l = comp.labels[i];
      if (l) { sumX[l] += i % w; sumY[l] += (i - (i % w)) / w; }
    }
    for (let l = 1; l <= comp.count; l++) {
      const tiny = comp.areas[l] < minAreaPx;
      const detached = oneBody && l !== largest;
      if (!tiny && !detached) continue;
      flag[l] = 1;
      pieces.push({
        areaPx: comp.areas[l], tiny, detached,
        x: sumX[l] / comp.areas[l], y: sumY[l] / comp.areas[l],
      });
    }
    const island = new Uint8Array(mask.length);
    for (let i = 0; i < island.length; i++) island[i] = flag[comp.labels[i]] ? 1 : 0;
    return { island, pieces, count: comp.count };
  }

  /* ---------- 閉じていない線 ---------- */

  function zsDeletable(sk, w, h, p, pass) {
    const x = p % w, y = (p - x) / w;
    const at = (dx, dy) => {
      const nx = x + dx, ny = y + dy;
      return nx < 0 || ny < 0 || nx >= w || ny >= h ? 0 : sk[ny * w + nx];
    };
    const p2 = at(0, -1), p3 = at(1, -1), p4 = at(1, 0), p5 = at(1, 1);
    const p6 = at(0, 1), p7 = at(-1, 1), p8 = at(-1, 0), p9 = at(-1, -1);
    const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
    if (b < 2 || b > 6) return false;
    const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
    let a = 0;
    for (let i = 0; i < 8; i++) if (!seq[i] && seq[i + 1]) a++;
    if (a !== 1) return false;
    if (pass === 0) return !(p2 && p4 && p6) && !(p4 && p6 && p8);
    return !(p2 && p4 && p8) && !(p2 && p6 && p8);
  }

  /* Zhang-Suen の細線化。消せるのは紙に接する画素だけなので、候補を縁の画素に絞って進める
     （太い面でも画素数に比例した手間で済む） */
  function skeletonize(mask, w, h) {
    const sk = Uint8Array.from(mask);
    const mark = new Int32Array(w * h);
    let stamp = 1;
    let cand = [];
    for (let p = 0; p < sk.length; p++) {
      if (!sk[p]) continue;
      const x = p % w, y = (p - x) / w;
      for (let k = 0; k < 8; k++) {
        const nx = x + N8[k][0], ny = y + N8[k][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || !sk[ny * w + nx]) { cand.push(p); break; }
      }
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (let pass = 0; pass < 2; pass++) {
        const del = [];
        for (let i = 0; i < cand.length; i++) {
          const p = cand[i];
          if (sk[p] && zsDeletable(sk, w, h, p, pass)) del.push(p);
        }
        if (del.length) changed = true;
        for (let i = 0; i < del.length; i++) sk[del[i]] = 0;
        stamp++;
        const next = [];
        for (let i = 0; i < cand.length; i++) {
          const p = cand[i];
          if (sk[p] && mark[p] !== stamp) { mark[p] = stamp; next.push(p); }
        }
        for (let i = 0; i < del.length; i++) {
          const p = del[i];
          const x = p % w, y = (p - x) / w;
          for (let k = 0; k < 8; k++) {
            const nx = x + N8[k][0], ny = y + N8[k][1];
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const q = ny * w + nx;
            if (sk[q] && mark[q] !== stamp) { mark[q] = stamp; next.push(q); }
          }
        }
        cand = next;
      }
    }
    return sk;
  }

  function neighborCount(sk, w, h, p) {
    const x = p % w, y = (p - x) / w;
    let c = 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + N8[k][0], ny = y + N8[k][1];
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && sk[ny * w + nx]) c++;
    }
    return c;
  }

  /* 線の端（骨格の端点）のうち、近くに別の線があるもの＝途切れていそうな所を探す。
     「別の線」は、骨格をたどって geoPx 歩以内に届かない骨格の画素。自分の線の続きは数えない。
     端の近くが maxStrokePx より太い所（面の角から伸びた骨格のひげ）は線ではないので外す */
  function findGaps(mask, w, h, opt) {
    const d2bg = opt.d2paper || sqDistToPaper(mask, w, h);
    const sk = skeletonize(mask, w, h);
    const gapPx = opt.gapPx, maxStrokePx = opt.maxStrokePx;
    const geoMax = Math.max(Math.ceil((gapPx + maxStrokePx) * 2.5), 12);
    let searchR = 0;
    const limit = opt.maxEndpoints || 4000;
    const ends = [];
    for (let p = 0; p < sk.length && ends.length < limit; p++) {
      if (sk[p] && neighborCount(sk, w, h, p) === 1) ends.push(p);
    }
    const seen = new Int32Array(w * h);
    const stepOf = new Int32Array(w * h);
    let stamp = 0;
    const found = [];
    for (const e of ends) {
      stamp++;
      const queue = [e];
      seen[e] = stamp; stepOf[e] = 0;
      let maxD2 = 0;
      for (let qi = 0; qi < queue.length; qi++) {
        const p = queue[qi];
        const s = stepOf[p];
        if (s <= maxStrokePx * 2 && d2bg[p] > maxD2) maxD2 = d2bg[p];
        if (s >= geoMax) continue;
        const x = p % w, y = (p - x) / w;
        for (let k = 0; k < 8; k++) {
          const nx = x + N8[k][0], ny = y + N8[k][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (sk[q] && seen[q] !== stamp) { seen[q] = stamp; stepOf[q] = s + 1; queue.push(q); }
        }
      }
      if (2 * Math.sqrt(maxD2) - 1 > maxStrokePx) continue;
      const ex = e % w, ey = (e - ex) / w;
      /* 細線化で線の端は太さの半分ほど縮むので、端の近くの線の太さの半分を足し戻して測る */
      const re = Math.sqrt(maxD2);
      /* 自分の線の続きとみなす範囲は、この線の太さとすき間から決める（細い線の小さな輪も見逃さないように） */
      const geoOwn = Math.max(Math.ceil((gapPx + 2 * re) * 2.5), 8);
      searchR = Math.ceil(gapPx + re + maxStrokePx / 2);
      const halfAt = (qx, qy) => {
        let m = 0;
        for (let yy = qy - 2; yy <= qy + 2; yy++) {
          for (let xx = qx - 2; xx <= qx + 2; xx++) {
            if (xx >= 0 && yy >= 0 && xx < w && yy < h && d2bg[yy * w + xx] > m) m = d2bg[yy * w + xx];
          }
        }
        return Math.sqrt(m);
      };
      let best = null;
      for (let dy = -searchR; dy <= searchR; dy++) {
        const y = ey + dy;
        if (y < 0 || y >= h) continue;
        for (let dx = -searchR; dx <= searchR; dx++) {
          const x = ex + dx;
          if (x < 0 || x >= w) continue;
          const q = y * w + x;
          if (!sk[q] || (seen[q] === stamp && stepOf[q] <= geoOwn)) continue;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist > searchR) continue;
          if (dist - re > gapPx + maxStrokePx) continue;
          const gap = Math.max(0, dist - re - halfAt(x, y));
          if (gap > gapPx) continue;
          if (!best || gap < best.gapPx) best = { x: ex, y: ey, tx: x, ty: y, gapPx: gap };
        }
      }
      if (best) found.push(best);
    }
    /* 向かい合う 2 つの端は同じ途切れなので 1 つにまとめる */
    found.sort((a, b) => a.gapPx - b.gapPx);
    const gaps = [];
    const near = (ax, ay, bx, by, r) => (ax - bx) * (ax - bx) + (ay - by) * (ay - by) <= r * r;
    const dupR = gapPx + maxStrokePx / 2;
    for (const g of found) {
      const dup = gaps.some((o) => near(g.x, g.y, o.tx, o.ty, dupR) && near(g.tx, g.ty, o.x, o.y, dupR));
      if (!dup) gaps.push(g);
    }
    return { gaps, endpoints: ends.length, skeleton: sk };
  }

  /* ---------- 線起こし（輪郭の追跡） ---------- */

  /* 画素の境目をたどって輪郭の多角形を作る。インクを進行方向の右に見る向き（画面座標で外周は時計回り、穴は反時計回り）。
     斜めに接する画素の所（鞍点）では左に曲がり、斜めのインクをつながったものとして扱う（連結成分の 8 近傍とそろえる） */
  function traceContours(mask, w, h) {
    const W1 = w + 1;
    const out = new Uint8Array(W1 * (h + 1));
    const ink = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!ink(x, y)) continue;
        if (!ink(x, y - 1)) out[y * W1 + x] |= 1;            // 上の辺を東へ
        if (!ink(x + 1, y)) out[y * W1 + x + 1] |= 2;        // 右の辺を南へ
        if (!ink(x, y + 1)) out[(y + 1) * W1 + x + 1] |= 4;  // 下の辺を西へ
        if (!ink(x - 1, y)) out[(y + 1) * W1 + x] |= 8;      // 左の辺を北へ
      }
    }
    const used = new Uint8Array(out.length);
    const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];
    const polys = [];
    for (let v0 = 0; v0 < out.length; v0++) {
      while (out[v0] & ~used[v0]) {
        let d0 = 0;
        while (!((out[v0] & ~used[v0]) & (1 << d0))) d0++;
        const pts = [];
        let v = v0, d = d0, guard = 0;
        const maxSteps = out.length * 4 + 8;
        let prevD = -1;
        for (;;) {
          used[v] |= 1 << d;
          if (d !== prevD) { pts.push(v % W1, (v - (v % W1)) / W1); prevD = d; }
          const x = (v % W1) + DX[d], y = ((v - (v % W1)) / W1) + DY[d];
          v = y * W1 + x;
          const choices = [(d + 3) % 4, d, (d + 1) % 4];
          let nd = -1;
          for (const c of choices) if (out[v] & (1 << c)) { nd = c; break; }
          if (nd < 0) break;
          if (v === v0 && nd === d0) break;
          if (used[v] & (1 << nd)) break;
          d = nd;
          if (++guard > maxSteps) break;
        }
        /* 最初と最後が同じ向きなら、最初の点は角ではない */
        if (pts.length >= 4 && prevD === d0) { pts.splice(0, 2); }
        if (pts.length >= 6) polys.push(pts);
      }
    }
    return polys;
  }

  /* 閉じた多角形の面積（符号つき）。画面座標で時計回りが正 */
  function polyArea(pts) {
    let s = 0;
    const n = pts.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      s += pts[i * 2] * pts[j * 2 + 1] - pts[j * 2] * pts[i * 2 + 1];
    }
    return s / 2;
  }

  function rdp(pts, i0, i1, eps, keep) {
    const ax = pts[i0 * 2], ay = pts[i0 * 2 + 1], bx = pts[i1 * 2], by = pts[i1 * 2 + 1];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let best = -1, bi = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const d = Math.abs((pts[i * 2] - ax) * dy - (pts[i * 2 + 1] - ay) * dx) / len;
      if (d > best) { best = d; bi = i; }
    }
    if (best > eps) {
      keep[bi] = 1;
      rdp(pts, i0, bi, eps, keep);
      rdp(pts, bi, i1, eps, keep);
    }
  }

  /* 閉じた多角形を Ramer-Douglas-Peucker で間引く（画素の階段を直線にする） */
  function simplifyClosed(pts, eps) {
    const n = pts.length / 2;
    if (n <= 4) return pts.slice();
    let far = 0, fd = -1;
    for (let i = 1; i < n; i++) {
      const d = Math.hypot(pts[i * 2] - pts[0], pts[i * 2 + 1] - pts[1]);
      if (d > fd) { fd = d; far = i; }
    }
    const ring = pts.concat([pts[0], pts[1]]);
    const keep = new Uint8Array(n + 1);
    keep[0] = 1; keep[far] = 1; keep[n] = 1;
    rdp(ring, 0, far, eps, keep);
    rdp(ring, far, n, eps, keep);
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
    return out.length >= 6 ? out : pts.slice();
  }

  function fmt(v) {
    const r = Math.round(v * 1000) / 1000;
    return String(Object.is(r, -0) ? 0 : r);
  }

  /* 多角形を SVG の path の d にする。smooth なら、曲がりの小さい頂点は 2 次ベジェの制御点にして丸め、
     55 度以上曲がる頂点は角として残す。座標は scale 倍（画素 → mm）し、mirrorW があれば左右反転する */
  function polyToD(pts, scale, mirrorW, smooth) {
    const n = pts.length / 2;
    const X = (i) => {
      const x = pts[((i + n) % n) * 2] * scale;
      return mirrorW ? mirrorW - x : x;
    };
    const Y = (i) => pts[((i + n) % n) * 2 + 1] * scale;
    if (!smooth) {
      let d = 'M' + fmt(X(0)) + ' ' + fmt(Y(0));
      for (let i = 1; i < n; i++) d += 'L' + fmt(X(i)) + ' ' + fmt(Y(i));
      return d + 'Z';
    }
    const cornerCos = Math.cos((55 * Math.PI) / 180);
    const isCorner = (i) => {
      const ax = X(i) - X(i - 1), ay = Y(i) - Y(i - 1);
      const bx = X(i + 1) - X(i), by = Y(i + 1) - Y(i);
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (!la || !lb) return true;
      return (ax * bx + ay * by) / (la * lb) < cornerCos;
    };
    const mx = (i) => (X(i) + X(i + 1)) / 2, my = (i) => (Y(i) + Y(i + 1)) / 2;
    let d = 'M' + fmt(mx(-1)) + ' ' + fmt(my(-1));
    for (let i = 0; i < n; i++) {
      if (isCorner(i)) d += 'L' + fmt(X(i)) + ' ' + fmt(Y(i)) + 'L' + fmt(mx(i)) + ' ' + fmt(my(i));
      else d += 'Q' + fmt(X(i)) + ' ' + fmt(Y(i)) + ' ' + fmt(mx(i)) + ' ' + fmt(my(i));
    }
    return d + 'Z';
  }

  /* 1 色ぶんの輪郭を path の d にまとめる */
  function maskToPath(mask, w, h, o) {
    const polys = traceContours(mask, w, h);
    const eps = SMOOTH_EPS[o.smooth] || SMOOTH_EPS.normal;
    const parts = [];
    let nodes = 0;
    for (const p of polys) {
      if (Math.abs(polyArea(p)) < 1) continue;
      const s = simplifyClosed(p, eps);
      nodes += s.length / 2;
      parts.push(polyToD(s, o.scale, o.mirrorW, o.smooth !== 'fine'));
    }
    return { d: parts.join(''), contours: parts.length, nodes };
  }

  function buildSvg(layers, widthMm, heightMm, output) {
    const head = '<svg xmlns="http://www.w3.org/2000/svg" width="' + fmt(widthMm) + 'mm" height="' + fmt(heightMm) +
      'mm" viewBox="0 0 ' + fmt(widthMm) + ' ' + fmt(heightMm) + '">\n';
    let body = '';
    for (const L of layers) {
      if (!L.d) continue;
      if (output === 'stroke') {
        body += '  <path d="' + L.d + '" fill="none" stroke="' + L.color + '" stroke-width="0.1"/>\n';
      } else {
        body += '  <path d="' + L.d + '" fill="' + L.color + '" fill-rule="evenodd"/>\n';
      }
    }
    return head + body + '</svg>\n';
  }

  /* ---------- 全体 ---------- */

  function num(v, lo, hi, def) {
    const n = Number(v);
    return Number.isFinite(n) && n >= lo && n <= hi ? n : def;
  }

  /* 画面や Worker から渡された設定を、範囲の外れた値を初期値に戻しながらそろえる */
  function normalizeOptions(o) {
    o = o || {};
    const process = PROCESSES.includes(o.process) ? o.process : 'cut';
    const P = PRESETS[process];
    return {
      process,
      widthMm: num(o.widthMm, 1, 2000, 60),
      threshold: o.threshold === null || o.threshold === undefined || o.threshold === 'auto' ? null : num(o.threshold, 1, 255, null),
      invert: !!o.invert,
      levels: Math.round(num(o.levels, 1, P.maxLevels, P.levels)),
      minLineMm: num(o.minLineMm, 0.01, 20, P.minLineMm),
      minAreaMm2: num(o.minAreaMm2, 0, 1000, P.minAreaMm2),
      speckMm2: num(o.speckMm2, 0, 1000, P.speckMm2),
      gapMm: num(o.gapMm, 0, 50, P.gapMm),
      oneBody: o.oneBody === undefined ? P.oneBody : !!o.oneBody,
      smooth: Object.prototype.hasOwnProperty.call(SMOOTH_EPS, o.smooth) ? o.smooth : 'normal',
      mirror: !!o.mirror,
    };
  }

  /* 画像（RGBA）から、判定の結果と SVG を作る。progress(step) は段階ごとに呼ぶ */
  function run(rgba, w, h, options, progress) {
    const tick = typeof progress === 'function' ? progress : () => {};
    const o = normalizeOptions(options);
    const P = PRESETS[o.process];
    const mmPerPx = o.widthMm / w;
    const heightMm = h * mmPerPx;
    const px2 = 1 / (mmPerPx * mmPerPx);

    tick('白黒に分けています');
    let gray = boxBlur(toGray(rgba, w, h), w, h, 1);
    if (o.invert) for (let i = 0; i < gray.length; i++) gray[i] = 255 - gray[i];
    const auto = otsu(gray);
    const t = o.threshold === null ? auto : o.threshold;
    const paper = percentile(gray, 0.97);
    const thresholds = levelThresholds(t, paper, o.levels);
    const speckPx = o.speckMm2 * px2;
    /* 色ごとのマスク（暗い順）。いちばん薄い色のしきい値で分けたものが「加工される所」全体 */
    const masks = thresholds.map((th) => despeckle(binarize(gray, th), w, h, speckPx));
    const all = masks[masks.length - 1];
    const mask = all.mask;
    gray = null;

    tick('細すぎる線を測っています');
    const d2paper = sqDistToPaper(mask, w, h);
    const minWpx = o.minLineMm / mmPerPx;
    const thin = findThin(mask, w, h, minWpx, d2paper);

    tick('外れる小片を探しています');
    const isl = findIslands(mask, w, h, o.minAreaMm2 * px2, P.output === 'stroke' ? o.oneBody : false);

    tick('閉じていない線を探しています');
    const gapRes = o.gapMm > 0
      ? findGaps(mask, w, h, { gapPx: o.gapMm / mmPerPx, maxStrokePx: MAX_STROKE_MM / mmPerPx, d2paper })
      : { gaps: [], endpoints: 0 };

    tick('輪郭を線に起こしています');
    const overlay = new Uint8Array(w * h);
    const darkest = masks[0].mask;
    for (let i = 0; i < overlay.length; i++) {
      if (!mask[i]) continue;
      if (isl.island[i]) overlay[i] = CODE.ISLAND;
      else if (thin.thin[i]) overlay[i] = CODE.THIN;
      else overlay[i] = o.levels > 1 && !darkest[i] ? CODE.LIGHT : CODE.INK;
    }
    const mirrorW = o.mirror ? o.widthMm : 0;
    const fills = LEVEL_FILLS[o.levels] || LEVEL_FILLS[1];
    const layers = [];
    let contours = 0, nodes = 0;
    /* 薄い色から順に重ねる（濃い色が上）。カットは輪郭だけなので 1 色 */
    for (let k = masks.length - 1; k >= 0; k--) {
      const r = maskToPath(masks[k].mask, w, h, { scale: mmPerPx, mirrorW, smooth: o.smooth });
      contours += r.contours; nodes += r.nodes;
      layers.push({ d: r.d, color: P.output === 'stroke' ? '#000000' : fills[masks.length - 1 - k] });
    }
    const svg = buildSvg(layers, o.widthMm, heightMm, P.output);

    const mm = (px) => px * mmPerPx;
    const thinParts = thin.parts.map((p) => ({ widthMm: mm(p.widthPx), x: p.x, y: p.y }));
    const pieces = isl.pieces.map((p) => ({ areaMm2: p.areaPx / px2, tiny: p.tiny, detached: p.detached, x: p.x, y: p.y }));
    return {
      options: o, w, h, widthMm: o.widthMm, heightMm, mmPerPx,
      dpi: 25.4 / mmPerPx,
      threshold: t, autoThreshold: auto, thresholds,
      removed: { dots: all.dots, holes: all.holes },
      thin: { parts: thinParts, resolvable: thin.resolvable, minLinePx: minWpx },
      islands: { pieces, detached: pieces.filter((p) => p.detached).length, tiny: pieces.filter((p) => p.tiny).length, count: isl.count },
      gaps: gapRes.gaps.map((g) => ({ x: g.x, y: g.y, tx: g.tx, ty: g.ty, gapMm: mm(g.gapPx) })),
      endpoints: gapRes.endpoints,
      overlay, svg,
      stats: { contours, nodes, bytes: svg.length },
      empty: !mask.some((v) => v === 1),
    };
  }

  /* 仕上がり寸法から、画像を何画素で処理するかを決める（長い辺 maxSide 以下、1mm あたり maxPerMm 画素以下） */
  function workingSize(imgW, imgH, widthMm, maxSide, maxPerMm) {
    const ms = maxSide || 2000, mp = maxPerMm || 40;
    let s = Math.min(1, ms / Math.max(imgW, imgH));
    const perMm = (imgW * s) / widthMm;
    if (perMm > mp) s *= mp / perMm;
    return { w: Math.max(1, Math.round(imgW * s)), h: Math.max(1, Math.round(imgH * s)), scale: s };
  }

  const API = {
    PRESETS, PROCESSES, CODE, MAX_STROKE_MM, SMOOTH_EPS,
    toGray, boxBlur, otsu, percentile, binarize, levelThresholds,
    labelComponents, despeckle, sqDistTo, sqDistToPaper,
    findThin, findIslands, skeletonize, findGaps,
    traceContours, polyArea, simplifyClosed, polyToD, maskToPath, buildSvg,
    normalizeOptions, run, workingSize, fmt,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.Senokoshi = API;
})(typeof self !== 'undefined' ? self : this);
