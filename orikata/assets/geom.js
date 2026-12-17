// おりかたの折り紙の計算：一枚の正方形の紙を「面（facet）」の集まりとして持ち、折り線で面を切り分け、
// 動く側の面を折り線で裏返す。画面には触れない。
//
// 紙の座標は 0〜1 の正方形（y は下向き）。面ごとに「紙の座標 → 折ったあとの平面の座標」の
// 等長変換 m = [a, b, c, d, e, f]（x' = a x + c y + e, y' = b x + d y + f）と、重なりの順番 z を持つ。
// z が大きいほど手前（見る人の側）。det(m) > 0 の面は、はじめに上を向いていた面（表 A）が見えている。
//
// Why 手順をデータで持って毎回計算する: 図を手で描くと、折り線や重なりが手順のあいだで食い違っても気づけない。
//   面の切り分けと裏返しを計算し、隣り合う面が折り目の上で同じ場所に来るか（紙が破れていないか）を
//   一手ごとに確かめられるようにしている。
(function () {
  'use strict';

  const EPS = 1e-7;
  const ID = [1, 0, 0, 1, 0, 0];

  // ---- 2 次元の計算 ----
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
  const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
  const mul = (p, k) => [p[0] * k, p[1] * k];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1];
  const cross = (p, q) => p[0] * q[1] - p[1] * q[0];
  const len = (p) => Math.hypot(p[0], p[1]);
  const norm = (p) => { const l = len(p); return l < 1e-12 ? [0, 0] : [p[0] / l, p[1] / l]; };
  const dist = (p, q) => len(sub(p, q));

  function apply(m, p) { return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]; }
  function applyLin(m, v) { return [m[0] * v[0] + m[2] * v[1], m[1] * v[0] + m[3] * v[1]]; }
  function compose(m2, m1) { // m2 ∘ m1
    return [
      m2[0] * m1[0] + m2[2] * m1[1], m2[1] * m1[0] + m2[3] * m1[1],
      m2[0] * m1[2] + m2[2] * m1[3], m2[1] * m1[2] + m2[3] * m1[3],
      m2[0] * m1[4] + m2[2] * m1[5] + m2[4], m2[1] * m1[4] + m2[3] * m1[5] + m2[5]
    ];
  }
  function invert(m) {
    const det = m[0] * m[3] - m[1] * m[2];
    const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
    return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
  }
  const det = (m) => m[0] * m[3] - m[1] * m[2];

  // 直線は { p: 通る点, d: 向き（長さ 1） }
  function lineThrough(p, q) { return { p, d: norm(sub(q, p)) }; }
  function side(line, q) { return cross(line.d, sub(q, line.p)); }
  function reflection(line) {
    const [dx, dy] = line.d;
    const a = 2 * dx * dx - 1, b = 2 * dx * dy, d = 2 * dy * dy - 1;
    const lin = [a, b, b, d, 0, 0];
    const rp = applyLin(lin, line.p);
    return [a, b, b, d, line.p[0] - rp[0], line.p[1] - rp[1]];
  }
  function rotation(center, ang) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const lin = [c, s, -s, c, 0, 0];
    const rp = applyLin(lin, center);
    return [c, s, -s, c, center[0] - rp[0], center[1] - rp[1]];
  }
  // 折ったあとの平面の直線を、ある面の紙の座標の直線に戻す
  function lineToPaper(m, line) {
    const inv = invert(m);
    return { p: apply(inv, line.p), d: norm(applyLin(inv, line.d)) };
  }

  // 凸多角形を直線で二つに分ける（左 = side > 0）
  function splitPoly(poly, line) {
    const ds = poly.map((q) => side(line, q));
    if (ds.every((v) => v > -EPS)) return { pos: poly, neg: null };
    if (ds.every((v) => v < EPS)) return { pos: null, neg: poly };
    const pos = [], neg = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const dp = ds[i], dq = ds[(i + 1) % poly.length];
      if (dp > EPS) pos.push(p);
      else if (dp < -EPS) neg.push(p);
      else { pos.push(p); neg.push(p); }
      if ((dp > EPS && dq < -EPS) || (dp < -EPS && dq > EPS)) {
        const t = dp / (dp - dq);
        const x = add(p, mul(sub(q, p), t));
        pos.push(x); neg.push(x);
      }
    }
    if (polyArea(pos) < 1e-10) return { pos: null, neg: poly };
    if (polyArea(neg) < 1e-10) return { pos: poly, neg: null };
    return { pos: dedupe(pos), neg: dedupe(neg) };
  }
  // ほとんど同じ場所にある隣どうしの頂点を一つにする（細い切れ端が誤って隣と判定されないように）
  function dedupe(poly) {
    const out = [];
    for (const q of poly) if (!out.length || dist(out[out.length - 1], q) > 1e-7) out.push(q);
    while (out.length > 1 && dist(out[0], out[out.length - 1]) <= 1e-7) out.pop();
    return out;
  }
  function polyArea(poly) {
    let s = 0;
    for (let i = 0; i < poly.length; i++) s += cross(poly[i], poly[(i + 1) % poly.length]);
    return Math.abs(s) / 2;
  }
  function centroid(poly) {
    let x = 0, y = 0;
    for (const p of poly) { x += p[0]; y += p[1]; }
    return [x / poly.length, y / poly.length];
  }
  function inPoly(poly, q, eps) {
    const e = eps == null ? 1e-6 : eps;
    let sgn = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const l = len(sub(b, a));
      if (l < 1e-12) continue;
      const c = cross(sub(b, a), sub(q, a)) / l;
      if (Math.abs(c) <= e) continue;
      const s = c > 0 ? 1 : -1;
      if (sgn === 0) sgn = s;
      else if (s !== sgn) return false;
    }
    return true;
  }

  // ---- 紙の状態 ----
  // rot: はじめの向き（度、時計回り）。45 なら紙の (0, 0) の角が上に来るひし形
  function newPaper(rot) {
    const m = rot ? rotation([0.5, 0.5], rot * Math.PI / 180) : ID.slice();
    return { facets: [{ id: 0, poly: [[0, 0], [1, 0], [1, 1], [0, 1]], m, z: 0 }], nextId: 1 };
  }
  function cloneState(st) {
    return { facets: st.facets.map((f) => ({ id: f.id, poly: f.poly.map((p) => p.slice()), m: f.m.slice(), z: f.z })), nextId: st.nextId };
  }
  function image(f) { return f.poly.map((p) => apply(f.m, p)); }

  // 紙の上の点 p がいま折ったあとの平面のどこにあるか。p を含む面のどれでも（破れていなければ）同じ場所になる
  function facetAt(st, p) {
    let best = null, bestD = Infinity;
    for (const f of st.facets) {
      if (inPoly(f.poly, p, 1e-7)) {
        const d = dist(centroid(f.poly), p);
        if (d < bestD) { best = f; bestD = d; }
      }
    }
    return best;
  }
  // 折ったあとの平面の点 q に重なっている面のうち、上から k 番目
  function facetUnder(st, q, k) {
    const hits = st.facets.filter((f) => inPoly(image(f), q, 1e-9)).sort((a, b) => b.z - a.z);
    return (k < 0 ? hits[hits.length + k] : hits[k]) || null;
  }
  function where(st, p) {
    const f = facetAt(st, p);
    if (!f) throw new Error('紙の外の点です: ' + JSON.stringify(p));
    return apply(f.m, p);
  }

  // 点の指定: [x, y] は紙の上の点、{ f: [x, y] } は折ったあとの平面の点、{ mid: [A, B] }、{ lerp: [A, B, t] }
  function resolvePoint(st, spec) {
    if (Array.isArray(spec)) return where(st, spec);
    if (spec.f) return spec.f.slice();
    if (spec.mid) return mul(add(resolvePoint(st, spec.mid[0]), resolvePoint(st, spec.mid[1])), 0.5);
    if (spec.lerp) {
      const a = resolvePoint(st, spec.lerp[0]), b = resolvePoint(st, spec.lerp[1]);
      return add(a, mul(sub(b, a), spec.lerp[2]));
    }
    throw new Error('点の指定が読めません');
  }
  // 線の指定: { thru: [A, B] } A と B を通る、{ onto: [A, B] } A を B に重ねる、{ bis: [V, A, B] } 辺 VA を辺 VB に重ねる
  function resolveLine(st, spec) {
    if (spec.thru) return lineThrough(resolvePoint(st, spec.thru[0]), resolvePoint(st, spec.thru[1]));
    if (spec.onto) {
      const a = resolvePoint(st, spec.onto[0]), b = resolvePoint(st, spec.onto[1]);
      const mid = mul(add(a, b), 0.5), v = norm(sub(b, a));
      return { p: mid, d: [-v[1], v[0]] };
    }
    if (spec.bis) {
      const v = resolvePoint(st, spec.bis[0]);
      const a = norm(sub(resolvePoint(st, spec.bis[1]), v)), b = norm(sub(resolvePoint(st, spec.bis[2]), v));
      return { p: v, d: norm(add(a, b)) };
    }
    throw new Error('線の指定が読めません');
  }
  function defaultMove(spec) {
    if (spec.onto) return spec.onto[0];
    if (spec.bis) return spec.bis[1];
    return null;
  }

  // 二つの面が紙の上で辺を共有している区間（なければ null）
  function sharedSegment(f, g) {
    for (let i = 0; i < f.poly.length; i++) {
      const a = f.poly[i], b = f.poly[(i + 1) % f.poly.length];
      const ab = sub(b, a), l = len(ab);
      if (l < 1e-9) continue;
      const u = mul(ab, 1 / l);
      for (let j = 0; j < g.poly.length; j++) {
        const c = g.poly[j], d = g.poly[(j + 1) % g.poly.length];
        if (Math.abs(cross(u, sub(c, a))) > 1e-7 || Math.abs(cross(u, sub(d, a))) > 1e-7) continue;
        const tc = dot(sub(c, a), u), td = dot(sub(d, a), u);
        const lo = Math.max(0, Math.min(tc, td)), hi = Math.min(l, Math.max(tc, td));
        if (hi - lo > 1e-7) return [add(a, mul(u, lo)), add(a, mul(u, hi))];
      }
    }
    return null;
  }
  function neighbors(st, f) {
    const out = [];
    for (const g of st.facets) {
      if (g === f) continue;
      const seg = sharedSegment(f, g);
      if (seg) out.push({ g, seg });
    }
    return out;
  }

  // 紙が破れていないか: 隣り合う面が、共有する辺の上で同じ場所に来ているか。面が伸び縮みしていないか
  function check(st) {
    const errs = [];
    for (const f of st.facets) {
      const m = f.m;
      if (Math.abs(Math.abs(det(m)) - 1) > 1e-6 || Math.abs(m[0] * m[2] + m[1] * m[3]) > 1e-6) errs.push('面 ' + f.id + ' が伸び縮みしている');
    }
    let area = 0;
    for (let i = 0; i < st.facets.length; i++) {
      const f = st.facets[i];
      area += polyArea(f.poly);
      for (let j = i + 1; j < st.facets.length; j++) {
        const g = st.facets[j];
        const seg = sharedSegment(f, g);
        if (!seg) continue;
        for (const q of seg) {
          if (dist(apply(f.m, q), apply(g.m, q)) > 1e-6) { errs.push('面 ' + f.id + ' と ' + g.id + ' のあいだで紙が破れている'); break; }
        }
      }
    }
    if (Math.abs(area - 1) > 1e-6) errs.push('紙の面積が 1 になっていない: ' + area);
    return errs;
  }

  function splitFacet(st, f, line) {
    const pl = lineToPaper(f.m, line);
    const r = splitPoly(f.poly, pl);
    if (!r.pos || !r.neg) return [f];
    const i = st.facets.indexOf(f);
    const a = { id: st.nextId++, poly: r.pos, m: f.m.slice(), z: f.z, src: f.src, moves: f.moves && f.moves.slice() };
    const b = { id: st.nextId++, poly: r.neg, m: f.m.slice(), z: f.z, src: f.src, moves: f.moves && f.moves.slice() };
    st.facets.splice(i, 1, a, b);
    return [a, b];
  }
  function sideOfFacet(f, line) {
    const ds = image(f).map((q) => side(line, q));
    if (ds.every((v) => v > -1e-6)) return 1;
    if (ds.every((v) => v < 1e-6)) return -1;
    return 0;
  }
  function normalizeZ(st) {
    const order = st.facets.slice().sort((a, b) => a.z - b.z);
    order.forEach((f, i) => { f.z = i; });
  }

  // 一回の折り。sf = { line, move, mode, pick, barrier, under, over, only }
  //   pick なし: 線の動く側にある面を全部（重なりを全部まとめて）折る
  //   pick あり: pick の紙の点を含む面から、動く側でつながっている面だけを折る（barrier の線の上の辺は越えない）
  //   mode: 'v' 谷折り（手前に重ねる）, 'm' 山折り（うしろへ）, 'in' 中へ（中割り折り・差し込み）
  function subFold(st, sf) {
    const line = resolveLine(st, sf.line);
    const mv = resolvePoint(st, sf.move || defaultMove(sf.line));
    const s = side(line, mv);
    if (Math.abs(s) < 1e-9) throw new Error('動かす点が折り線の上にあります');
    const want = s > 0 ? 1 : -1;
    const barriers = (sf.barrier || []).map((b) => resolveLine(st, b));
    let moving = [];
    if (!sf.pick) {
      for (const f of st.facets.slice()) splitFacet(st, f, line);
      moving = st.facets.filter((f) => sideOfFacet(f, line) === want);
    } else {
      const seen = new Set();
      const queue = [];
      for (const p of sf.pick) {
        const f = Array.isArray(p) ? facetAt(st, p) : facetUnder(st, p.f, p.k || 0);
        if (!f) throw new Error('pick の点が紙の外です');
        queue.push(f);
      }
      while (queue.length) {
        let f = queue.shift();
        if (seen.has(f) || st.facets.indexOf(f) < 0) continue;
        const parts = splitFacet(st, f, line);
        f = parts.find((g) => sideOfFacet(g, line) === want);
        for (const g of parts) seen.add(g);
        if (!f) continue;
        moving.push(f);
        for (const { g, seg } of neighbors(st, f)) {
          if (seen.has(g)) continue;
          const a = apply(f.m, seg[0]), b = apply(f.m, seg[1]);
          // 折り線の上にある辺（すでに折れている縁）は越えない。越えなくても紙は破れない
          if ([line, ...barriers].some((bl) => Math.abs(side(bl, a)) < 1e-6 && Math.abs(side(bl, b)) < 1e-6)) continue;
          queue.push(g);
        }
      }
    }
    if (!moving.length) throw new Error('動く面がありません');
    const R = reflection(line);
    const zs = moving.map((f) => f.z);
    const zmax = Math.max(...zs), zmin = Math.min(...zs);
    const all = st.facets.map((f) => f.z);
    const top = Math.max(...all), bottom = Math.min(...all);
    const mode = sf.mode || 'v';
    let newZ;
    if (sf.under || sf.over) {
      // 差し込み: 指定した点の面のすぐ下（under）かすぐ上（over）に、裏返った順で入れる
      const ref = sf.under || sf.over;
      const base = (Array.isArray(ref) ? facetAt(st, ref) : facetUnder(st, ref.f, ref.k || 0)).z;
      if (sf.under) newZ = (f) => base - 0.1 - 0.8 * (f.z - zmin + 1) / (zmax - zmin + 2);
      else newZ = (f) => base + 0.1 + 0.8 * (zmax - f.z + 1) / (zmax - zmin + 2);
    } else if (mode === 'v') newZ = (f) => top + 1 + (zmax - f.z);
    else if (mode === 'm') newZ = (f) => bottom - 1 - (f.z - zmin);
    else if (mode === 'in') {
      const vals = [...new Set(zs)].sort((a, b) => b - a);
      const half = Math.ceil(vals.length / 2);
      const upper = vals.slice(0, half), lower = vals.slice(half);
      const order = upper.slice().reverse().concat(lower.slice().reverse());
      const hi = Math.min(...upper), lo = lower.length ? Math.max(...lower) : hi - 1;
      const rank = new Map(order.map((v, i) => [v, i]));
      newZ = (f) => hi - (hi - lo) * (rank.get(f.z) + 1) / (order.length + 1);
    } else throw new Error('mode が読めません: ' + mode);
    const nz = new Map(moving.map((f) => [f, newZ(f)]));
    for (const f of moving) {
      f.m = compose(R, f.m);
      f.z = nz.get(f);
      f.moves.push({ line, mode: sf.under ? 'in' : (sf.over ? 'v' : mode) });
    }
    normalizeZ(st);
    return { line, moved: moving.length };
  }

  function bbox(st) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const f of st.facets) for (const q of image(f)) {
      x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
    }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }

  // 一手を進める。返り値 { state, anim }。anim はアニメーションに使う、一手のまえとあとの面の対応
  //   step.kind: 'fold'（既定）| 'crease'（折って戻す）| 'turn'（裏返す）| 'rotate'（向きを変える）| 'note'（形は変えない）| 'form'（平らな形はそのままで、ここから立体にする。立体は solid.js）
  //   step.folds: 同時に行う折り（スカッシュ・花弁折りなど）。一つなら step.line などをそのまま書いてよい
  function applyStep(state, step) {
    const st = cloneState(state);
    st.facets.forEach((f) => { f.src = { m: f.m.slice(), z: f.z }; f.moves = []; });
    const kind = step.kind || 'fold';
    const lines = [];
    let pivot = null;
    if (kind === 'fold' || kind === 'crease') {
      const folds = step.folds || [step];
      for (const sf of folds) {
        const r = subFold(st, sf);
        lines.push({ line: r.line, mode: sf.under ? 'in' : (sf.mode || 'v') });
      }
      if (kind === 'crease') {
        // 折って戻す: 面の分かれ目（折り筋）だけを残し、位置と重なりはまえのまま
        for (const f of st.facets) { f.m = f.src.m.slice(); f.z = f.src.z; }
        normalizeZ(st);
      }
    } else if (kind === 'turn') {
      const b = bbox(st);
      const R = reflection({ p: [b.cx, b.cy], d: [0, 1] });
      for (const f of st.facets) { f.m = compose(R, f.m); f.z = -f.z; f.moves.push({ line: { p: [b.cx, b.cy], d: [0, 1] }, mode: 'turn' }); }
      normalizeZ(st);
      pivot = [b.cx, b.cy];
    } else if (kind === 'rotate') {
      const b = bbox(st);
      const R = rotation([b.cx, b.cy], (step.angle || 0) * Math.PI / 180);
      for (const f of st.facets) f.m = compose(R, f.m);
      pivot = [b.cx, b.cy];
    } else if (kind !== 'note' && kind !== 'form') throw new Error('kind が読めません: ' + kind);
    const anim = {
      kind,
      angle: step.angle || 0,
      pivot,
      lines,
      facets: st.facets.map((f) => ({
        poly: f.poly,
        m0: f.src.m, z0: f.src.z, m1: f.m.slice(), z1: f.z,
        rots: kind === 'crease' ? f.moves.map((mv) => ({ line: mv.line, mode: mv.mode })) : f.moves
      }))
    };
    st.facets.forEach((f) => { delete f.src; delete f.moves; });
    return { state: st, anim };
  }
  // 手順を最初から通して、各手のまえの状態とアニメーションを作る
  function build(model) {
    const states = [newPaper(model.rot || 0)];
    const anims = [];
    for (let i = 0; i < model.steps.length; i++) {
      let r;
      try { r = applyStep(states[i], model.steps[i]); } catch (e) { throw new Error(model.id + ' の ' + (i + 1) + ' 手目: ' + e.message, { cause: e }); }
      states.push(r.state);
      anims.push(r.anim);
    }
    return { states, anims };
  }

  const GEOM = {
    EPS, apply, compose, invert, det, reflection, rotation, lineThrough, side, splitPoly, polyArea, centroid, inPoly,
    newPaper, cloneState, image, facetAt, where, resolvePoint, resolveLine, sharedSegment, check, applyStep, build, bbox
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = GEOM;
  else window.OrikataGeom = GEOM;
})();
