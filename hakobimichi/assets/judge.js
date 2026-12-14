/* ハコビミチ：判定ロジック（ブラウザと Node の両方で動く。DOM に依存しない）
 *
 * 曲がり角の座標（真上から見た図、単位 cm）
 *   手前の通路：幅 A。左から右へ進む。外側の壁は y = 0
 *   曲がった先：幅 B。上へ進む。外側の壁は x = B
 *   内側の角（出隅）は (0, A)
 * 荷物は「奥行 w × 長さ L」（w ≤ L）の長方形として平面で動かす。θ は長辺と手前の通路の向きのなす角。
 * 外側の長辺が2つの外壁に届き、内側の長辺が出隅に触れるときの長さ
 *   f(θ) = A / sinθ + B / cosθ − w / (sinθ cosθ)
 * の最小値が、水平のまま回して通せる長さの上限（2次元の簡略計算）。
 */
(function (root) {
'use strict';

function cornerLen(A, B, w, t) {
  const s = Math.sin(t), c = Math.cos(t);
  return A / s + B / c - w / (s * c);
}

// 水平に回して通せる長さの上限。通せない太さなら L = -Infinity
function maxTurnLength(A, B, w) {
  if (!(A > 0) || !(B > 0) || !(w >= 0) || w >= Math.min(A, B)) return {L: -Infinity, t: Math.PI / 4};
  const N = 720, h = (Math.PI / 2) / N;
  let bi = 1, bv = Infinity;
  for (let i = 1; i < N; i++) { const v = cornerLen(A, B, w, i * h); if (v < bv) { bv = v; bi = i; } }
  // 黄金分割で詰める
  let lo = Math.max(1e-9, (bi - 1) * h), hi = Math.min(Math.PI / 2 - 1e-9, (bi + 1) * h);
  const g = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo), f1 = cornerLen(A, B, w, x1), f2 = cornerLen(A, B, w, x2);
  for (let k = 0; k < 80; k++) {
    if (f1 < f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - g * (hi - lo); f1 = cornerLen(A, B, w, x1); }
    else { lo = x1; x1 = x2; f1 = f2; x2 = lo + g * (hi - lo); f2 = cornerLen(A, B, w, x2); }
  }
  const t = (lo + hi) / 2;
  return {L: Math.min(bv, cornerLen(A, B, w, t)), t};
}

// 平面の寸法 2つ（順不同）が、幅 A → B の直角の角を通るか
function cornerFit(A, B, p, q) {
  const w = Math.min(p, q), L = Math.max(p, q);
  const opts = [];
  // 回さずに通せる場合（短いものはそのまま横へずらして曲がれる）
  if (w <= A && L <= B) opts.push({mode: 'slide1', slack: Math.min(A - w, B - L)});
  if (L <= A && w <= B) opts.push({mode: 'slide2', slack: Math.min(A - L, B - w)});
  const turn = maxTurnLength(A, B, w);
  if (turn.L > -Infinity) opts.push({mode: 'turn', slack: turn.L - L, t: turn.t});
  let best = null;
  for (const o of opts) if (!best || o.slack > best.slack) best = o;
  if (!best) best = {mode: 'thick', slack: Math.min(A, B) - w};
  return Object.assign({ok: best.slack >= 0, w, L, A, B, maxL: turn.L, tTurn: turn.t}, best);
}

// 図に描く位置：荷物の4隅（外側の長辺→内側の長辺の順）
function placeInCorner(fit) {
  const {A, B, w, L} = fit;
  if (fit.mode === 'turn') {
    const t = fit.t, s = Math.sin(t), c = Math.cos(t);
    const f = cornerLen(A, B, w, t), d = (f - L) / 2;
    const x1 = (w - A * c) / s;
    const o1 = [x1 + d * c, d * s], o2 = [o1[0] + L * c, o1[1] + L * s];
    return [o1, o2, [o2[0] - w * s, o2[1] + w * c], [o1[0] - w * s, o1[1] + w * c]];
  }
  if (fit.mode === 'slide2') {
    const x0 = (B - w) / 2, y0 = (A - L) / 2;
    return [[x0, y0], [x0 + w, y0], [x0 + w, y0 + L], [x0, y0 + L]];
  }
  // slide1 と、太すぎて回せない場合は角の中にそのまま置いて描く
  const x0 = (B - L) / 2, y0 = (A - w) / 2;
  return [[x0, y0], [x0 + L, y0], [x0 + L, y0 + w], [x0, y0 + w]];
}

// 点が L 字の通路の中にあるか（壁の上は中とみなす）
function inCorridor(A, B, x, y, tol) {
  tol = tol || 0;
  if (x > B + tol || y < -tol) return false;
  return y <= A + tol || x >= -tol;
}

const ORI_LABEL = {H: 'ふだんの向き', W: '幅を上下にして立てる', D: '奥行を上下にして寝かせる'};
const KEYS = ['W', 'D', 'H'];

function itemDims(st, legsOff) {
  const H = (legsOff && st.legs && st.legH > 0 && st.legH < st.H) ? st.legH : st.H;
  return {W: st.W, D: st.D, H};
}

// 候補から1つ選ぶ：ふだんの向き（高さが上下）で十分な余裕があればそれを、なければ余裕がいちばん大きいもの
const TIGHT = 5; // 余裕がこれ未満なら「ギリギリ」
function pick(opts) {
  let best = null;
  for (const o of opts) if (!best || o.slack > best.slack) best = o;
  const natural = opts.filter(o => o.v === 'H').sort((a, b) => b.slack - a.slack)[0];
  if (natural && natural.slack >= TIGHT) return natural;
  return best;
}

// ドア・開口：進む向きと直角な断面が、有効幅 × 高さに収まるか
function checkOpening(dims, seg, upright, m) {
  const Wd = seg.w - 2 * m, Hd = seg.h - m;
  const opts = [];
  const verts = upright ? ['H'] : KEYS;
  for (const v of verts) {
    for (const hz of KEYS) {
      if (hz === v) continue;
      const p = dims[hz], q = dims[v];
      opts.push({slack: Math.min(Wd - p, Hd - q), hz, v, p, q});
    }
  }
  const best = pick(opts);
  return {kind: 'open', ok: best.slack >= 0, slack: best.slack, v: best.v, hz: best.hz, p: best.p, q: best.q, Wd, Hd,
    short: best.slack < 0 ? (best.p > Wd ? 'width' : 'height') : null};
}

// 曲がり角：上下にする寸法を選び、残り2つを平面で回す
function checkCorner(dims, seg, upright, m) {
  const A = seg.a - 2 * m, B = seg.b - 2 * m, Hc = seg.h - m;
  const opts = [];
  const verts = upright ? ['H'] : KEYS;
  for (const v of verts) {
    if (dims[v] > Hc) continue;
    const others = KEYS.filter(k => k !== v);
    const fit = cornerFit(A, B, dims[others[0]], dims[others[1]]);
    fit.v = v;
    opts.push(fit);
  }
  const best = opts.length ? pick(opts) : null;
  if (!best) {
    const lowest = Math.min(...verts.map(v => dims[v]));
    return {kind: 'corner', ok: false, slack: Hc - lowest, v: null, ceiling: true, A, B, Hc};
  }
  return Object.assign({kind: 'corner', ceiling: false, Hc}, best);
}

function checkSeg(dims, seg, upright, m) {
  if (!segValid(seg)) return {kind: seg.k, invalid: true, ok: false, slack: NaN};
  return seg.k === 'open' ? checkOpening(dims, seg, upright, m) : checkCorner(dims, seg, upright, m);
}

function segValid(s) {
  if (!s) return false;
  if (s.k === 'open') return s.w > 0 && s.h > 0;
  if (s.k === 'corner') return s.a > 0 && s.b > 0 && s.h > 0;
  return false;
}
function itemValid(st) { return st.W > 0 && st.D > 0 && st.H > 0; }

function grade(r) { if (r.invalid) return 'na'; if (!r.ok) return 'ng'; return r.slack < TIGHT ? 'tight' : 'ok'; }

function evaluate(st) {
  const upright = st.type === 'upright', m = st.m;
  const base = st.segs.map(s => checkSeg(itemDims(st, false), s, upright, m));
  const canLegs = st.legs && st.legH > 0 && st.legH < st.H;
  const legs = canLegs ? st.segs.map(s => checkSeg(itemDims(st, true), s, upright, m)) : null;
  const valid = base.filter(r => !r.invalid);
  const allOk = rs => rs.filter(r => !r.invalid).every(r => r.ok);
  let verdict;
  if (!itemValid(st)) verdict = 'noitem';
  else if (!valid.length) verdict = 'noseg';
  else if (allOk(base)) verdict = base.some(r => grade(r) === 'tight') ? 'tight' : 'ok';
  else if (legs && allOk(legs)) verdict = 'legs';
  else verdict = 'ng';
  return {base, legs, verdict, use: (verdict === 'legs' ? legs : base)};
}

// 保存データを検証して、壊れていても安全な形にする
const DEFAULT = {type: 'free', W: 180, D: 85, H: 80, legs: true, legH: 66, m: 3, segs: [
  {k: 'open', name: '玄関ドア', w: 90, h: 200},
  {k: 'corner', name: '廊下の曲がり角', a: 95, b: 90, h: 240},
  {k: 'open', name: 'リビングのドア', w: 78, h: 200}
]};
const num = (v, d, max) => { v = Number(v); return Number.isFinite(v) && v >= 0 ? Math.min(v, max || 2000) : d; };
function sanitize(raw) {
  const d = JSON.parse(JSON.stringify(DEFAULT));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return d;
  const st = {
    type: raw.type === 'upright' ? 'upright' : 'free',
    W: num(raw.W, d.W), D: num(raw.D, d.D), H: num(raw.H, d.H),
    legs: raw.legs === true || raw.legs === false ? raw.legs : d.legs,
    legH: num(raw.legH, d.legH), m: num(raw.m, d.m, 30), segs: []
  };
  if (Array.isArray(raw.segs)) {
    for (const s of raw.segs.slice(0, 20)) {
      if (!s || typeof s !== 'object') continue;
      const name = typeof s.name === 'string' ? s.name.slice(0, 30) : '';
      if (s.k === 'open') st.segs.push({k: 'open', name: name || 'ドア・開口', w: num(s.w, 0), h: num(s.h, 0)});
      else if (s.k === 'corner') st.segs.push({k: 'corner', name: name || '曲がり角', a: num(s.a, 0), b: num(s.b, 0), h: num(s.h, 0)});
    }
  } else st.segs = d.segs;
  return st;
}

const HK = {cornerLen, maxTurnLength, cornerFit, placeInCorner, inCorridor, checkOpening, checkCorner, checkSeg,
  evaluate, sanitize, grade, itemDims, segValid, DEFAULT, ORI_LABEL, TIGHT};
if (typeof module !== 'undefined' && module.exports) module.exports = HK;
else root.HK = HK;
})(typeof self !== 'undefined' ? self : this);
