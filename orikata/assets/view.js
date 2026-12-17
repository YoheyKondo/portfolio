// おりかたの「見せ方」の計算：一手のあいだの紙の動き（立体の回転）、折り線と矢印の位置、画面の枠の決め方。
// 画面には触れず、描く図形の座標だけを返す。描くのは app.js。
//
// Why 立体で回す: 折り計算（geom.js）が出すのは「折るまえ」と「折ったあと」の平らな形だけ。
//   そのあいだを、折り線を軸にした回転で動かすと、どちらへ折るか（手前・うしろ）が目で追える。
(function () {
  'use strict';

  const G = (typeof module !== 'undefined' && module.exports) ? require('./geom.js') : window.OrikataGeom;

  const ease = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const clamp01 = (t) => Math.max(0, Math.min(1, t));
  const sign = (v) => v < 0 ? -1 : 1;

  // 点 p（[x, y, z]）を、平面上の直線 line（z = 0）を軸に角度 th だけ回す
  function rotAbout(p, line, th) {
    const [dx, dy] = line.d;
    const vx = p[0] - line.p[0], vy = p[1] - line.p[1], vz = p[2];
    const c = Math.cos(th), s = Math.sin(th);
    const kv = dx * vx + dy * vy; // 軸の向きの成分
    // ロドリゲスの回転公式（軸 k = (dx, dy, 0)）
    const cx = dy * vz, cy = -dx * vz, cz = dx * vy - dy * vx; // k × v
    return [
      line.p[0] + vx * c + cx * s + dx * kv * (1 - c),
      line.p[1] + vy * c + cy * s + dy * kv * (1 - c),
      vz * c + cz * s
    ];
  }
  function reflectLine(R, line) {
    const p = G.apply(R, line.p), q = G.apply(R, [line.p[0] + line.d[0], line.p[1] + line.d[1]]);
    return G.lineThrough(p, q);
  }

  // 一つの面の、一手の途中 e（0〜1、ゆるめたあと）での立体の頂点
  //   折りが何回か続く面（花弁折りなど）は、あとの折り線を最初の形の上に戻し（共役）、
  //   内側の折りから順に回す。e = 1 でちょうど m1 の形になる
  function facetPoints(anim, f, e) {
    const base = f.poly.map((q) => { const r = G.apply(f.m0, q); return [r[0], r[1], 0]; });
    if (anim.kind === 'rotate') {
      const R = G.rotation(anim.pivot, anim.angle * Math.PI / 180 * e);
      return base.map((q) => { const r = G.apply(R, q); return [r[0], r[1], 0]; });
    }
    if (anim.kind === 'turn') {
      const ax = { p: anim.pivot, d: [0, 1] };
      return base.map((q) => rotAbout(q, ax, Math.PI * e));
    }
    if (!f.rots.length || e === 0) return base;
    const amp = anim.kind === 'crease' ? 0.92 : 1;
    // 折り線を最初の形に戻す
    const lines = [];
    let acc = null;
    for (const r of f.rots) {
      const L = acc ? reflectLine(acc, r.line) : r.line;
      lines.push({ line: L, mode: r.mode });
      const R = G.reflection(r.line);
      acc = acc ? G.compose(acc, R) : R;
    }
    const c0 = G.centroid(base.map((q) => [q[0], q[1]]));
    let pts = base;
    for (let j = lines.length - 1; j >= 0; j--) {
      const { line, mode } = lines[j];
      const s = sign(G.side(line, c0));
      const dir = mode === 'm' ? -1 : 1;
      const th = s * dir * Math.PI * e * amp;
      pts = pts.map((q) => rotAbout(q, line, th));
    }
    if (lines.some((l) => l.mode === 'in')) pts = pts.map((q) => [q[0], q[1], q[2] * 0.3]);
    return pts;
  }

  // 一手の途中 t（0〜1）の絵：面ごとに { pts: 平面の座標, front: 表（A 面）が見えるか, shade, key: 重ね順 }
  function frame(anim, t) {
    const raw = clamp01(t);
    let e = ease(raw);
    if (anim.kind === 'crease') e = ease(raw < 0.5 ? raw * 2 : 2 - raw * 2);
    const out = [];
    if (!anim.center) {
      const b = bounds(anim.facets.map((f) => f.poly.map((q) => G.apply(f.m0, q))));
      anim.center = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
    }
    const [ox, oy] = anim.center;
    for (const f of anim.facets) {
      const p3 = facetPoints(anim, f, e);
      // 少しだけ遠近をつける（手前に来た所を大きく）
      const pts = p3.map((q) => [ox + (q[0] - ox) * (1 + 0.12 * q[2]), oy + (q[1] - oy) * (1 + 0.12 * q[2])]);
      const paperArea = signedArea(f.poly);
      const imgArea = signedArea(pts);
      const front = sign(imgArea) === sign(paperArea);
      const n = normalZ(p3);
      const moving = f.rots.length > 0 || anim.kind === 'turn';
      let key;
      if (anim.kind === 'crease') key = f.z0 + (moving ? (f.rots[0].mode === 'm' ? -1000 : 1000) : 0);
      else if (anim.kind === 'turn') key = raw < 0.5 ? f.z0 : f.z1;
      else if (raw < 0.5) {
        const mode = moving ? f.rots[0].mode : null;
        key = f.z0 + (mode === 'v' ? 1000 : mode === 'm' ? -1000 : 0);
      } else key = f.z1;
      out.push({ pts, front, shade: 0.72 + 0.28 * n, key });
    }
    out.sort((a, b) => a.key - b.key);
    return out;
  }
  // 向きの分かる面積（左回りで正）。G.polyArea は大きさだけを返す
  function signedArea(poly) {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      s += a[0] * b[1] - a[1] * b[0];
    }
    return s / 2;
  }
  function normalZ(p3) {
    // 面の向きの z 成分の大きさ（真横を向くと 0）
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < p3.length; i++) {
      const a = p3[i], b = p3[(i + 1) % p3.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz);
    return l < 1e-12 ? 1 : Math.abs(nz) / l;
  }

  // 止まっているときの絵
  function still(st) {
    return st.facets.slice().sort((a, b) => a.z - b.z).map((f) => ({ pts: G.image(f), front: G.det(f.m) > 0, shade: 1, key: f.z }));
  }

  // 次の一手の案内：折り線（動く面の上の部分だけ）と矢印
  function guide(anim) {
    const out = { lines: [], arrows: [], kind: anim.kind };
    if (anim.kind === 'turn' || anim.kind === 'rotate' || anim.kind === 'note' || anim.kind === 'form') return out;
    const moving = anim.facets.filter((f) => f.rots.length);
    if (!moving.length) return out;
    // 折り線（あとの折りは最初の形に戻して描く）
    const seen = [];
    for (const f of moving) {
      let acc = null;
      f.rots.forEach((r, j) => {
        const L = acc ? reflectLine(acc, r.line) : r.line;
        const R = G.reflection(r.line);
        acc = acc ? G.compose(acc, R) : R;
        if (!seen[j]) seen[j] = { line: L, mode: r.mode, segs: [] };
        const img = f.poly.map((q) => G.apply(f.m0, q));
        const seg = clipLine(seen[j].line, img);
        if (seg) seen[j].segs.push(seg);
      });
    }
    for (const s of seen) {
      if (!s) continue;
      const merged = mergeSegs(s.segs);
      for (const seg of merged) out.lines.push({ a: point(s.line, seg[0]), b: point(s.line, seg[1]), mode: s.mode });
    }
    // 矢印：動く面の重心から、折ったあとの重心へ
    const groups = new Map();
    const firstLines = [];
    for (const f of moving) {
      let li = firstLines.indexOf(f.rots[0].line);
      if (li < 0) { firstLines.push(f.rots[0].line); li = firstLines.length - 1; }
      const key = li + ':' + sideKey(f);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(f);
    }
    for (const fs of groups.values()) {
      const c0 = areaCentroid(fs.map((f) => f.poly.map((q) => G.apply(f.m0, q))));
      const c1 = areaCentroid(fs.map((f) => f.poly.map((q) => G.apply(f.m1, q))));
      const mode = fs[0].rots[0].mode;
      if (anim.kind === 'crease') {
        const R = G.reflection(fs[0].rots[0].line);
        out.arrows.push({ from: c0, to: G.apply(R, c0), mode, back: true });
      } else out.arrows.push({ from: c0, to: c1, mode, back: false });
    }
    return out;
  }
  function sideKey(f) {
    const c = G.centroid(f.poly.map((q) => G.apply(f.m0, q)));
    return sign(G.side(f.rots[0].line, c));
  }
  function areaCentroid(polys) {
    let A = 0, x = 0, y = 0;
    for (const p of polys) {
      const a = Math.abs(G.polyArea(p)), c = G.centroid(p);
      A += a; x += c[0] * a; y += c[1] * a;
    }
    return A > 0 ? [x / A, y / A] : polys[0][0];
  }
  const point = (line, t) => [line.p[0] + line.d[0] * t, line.p[1] + line.d[1] * t];
  // 直線が凸多角形（境界を含む）にかかる区間 [t0, t1]
  function clipLine(line, poly) {
    let t0 = -Infinity, t1 = Infinity;
    const area = signedArea(poly);
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      // 内側が正になる向きの距離
      const ex = b[0] - a[0], ey = b[1] - a[1];
      const s = area > 0 ? 1 : -1;
      const f0 = s * (ex * (line.p[1] - a[1]) - ey * (line.p[0] - a[0]));
      const fd = s * (ex * line.d[1] - ey * line.d[0]);
      const L = Math.hypot(ex, ey) || 1;
      const tol = 1e-6 * L;
      if (Math.abs(fd) < 1e-12) { if (f0 < -tol) return null; continue; }
      const t = (-tol - f0) / fd;
      if (fd > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    }
    return t1 - t0 > 1e-6 ? [t0, t1] : null;
  }
  function mergeSegs(segs) {
    const s = segs.slice().sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const g of s) {
      const last = out[out.length - 1];
      if (last && g[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], g[1]);
      else out.push(g.slice());
    }
    return out;
  }

  // 形の枠
  function bounds(polys) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of polys) for (const q of p) {
      x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
    }
    return { x0, y0, x1, y1 };
  }
  function union(a, b) {
    return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
  }
  // 枠 b を、幅 w・高さ h の画面に余白付きで収める。小さな形を大きくしすぎない（はじめの紙の maxZoom 倍まで）
  function fit(b, w, h, margin, maxScale) {
    const bw = Math.max(b.x1 - b.x0, 1e-3), bh = Math.max(b.y1 - b.y0, 1e-3);
    const s = Math.min(w * (1 - 2 * margin) / bw, h * (1 - 2 * margin) / bh, maxScale);
    return { s, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2 };
  }
  function lerpView(a, b, t) {
    return { s: a.s + (b.s - a.s) * t, cx: a.cx + (b.cx - a.cx) * t, cy: a.cy + (b.cy - a.cy) * t };
  }
  // 一手の途中で見せる枠：まえ → 両方が入る枠 → あと
  function viewAt(vBefore, vBoth, vAfter, t) {
    if (t < 0.2) return lerpView(vBefore, vBoth, ease(t / 0.2));
    if (t > 0.8) return lerpView(vBoth, vAfter, ease((t - 0.8) / 0.2));
    return vBoth;
  }
  // 一手のなかで紙を動かす時間（前後は枠の移動）
  function foldT(t) { return clamp01((t - 0.2) / 0.6); }

  const VIEW = { ease, rotAbout, facetPoints, frame, still, guide, clipLine, mergeSegs, bounds, union, fit, viewAt, foldT };
  if (typeof module !== 'undefined' && module.exports) module.exports = VIEW;
  else window.OrikataView = VIEW;
})();
