/* ハコビミチ：曲がり角の平面図（SVG 文字列を作る。DOM に依存しない） */
(function (root) {
'use strict';
const HK = (typeof module !== 'undefined' && module.exports) ? require('./judge.js') : root.HK;
const r1 = v => Math.round(v * 10) / 10;
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// fit: cornerFit の結果（A, B, w, L, mode, t, ok）。A・B は余裕を引いた後の幅
// opt.rawA, opt.rawB: 入力した幅（ラベル用）
function cornerSVG(fit, opt) {
  opt = opt || {};
  const A = fit.A, B = fit.B;
  const pts = HK.placeInCorner(fit);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const span = Math.max(A, B, fit.L);
  const pad = span * 0.12 + 10;
  const xmin = Math.min(-span * 0.45, ...xs) - pad, xmax = B + pad;
  const ymin = -pad, ymax = Math.max(A + span * 0.45, ...ys) + pad;
  const vw = xmax - xmin, vh = ymax - ymin;
  const X = x => r1(x - xmin), Y = y => r1(ymax - y);
  const P = p => X(p[0]) + ',' + Y(p[1]);
  const fs = r1(Math.max(vw, vh) / 24), sw = r1(Math.max(vw, vh) / 160);
  const L0 = xmin - 5, T0 = ymax + 5;
  let g = '';
  g += `<rect x="0" y="0" width="${r1(vw)}" height="${r1(vh)}" fill="var(--wallbg)"/>`;
  // 床（L字）
  g += `<path d="M${X(L0)} ${Y(0)}L${X(B)} ${Y(0)}L${X(B)} ${Y(T0)}L${X(0)} ${Y(T0)}L${X(0)} ${Y(A)}L${X(L0)} ${Y(A)}Z" fill="var(--floor)"/>`;
  // 壁
  g += `<path d="M${X(L0)} ${Y(0)}L${X(B)} ${Y(0)}L${X(B)} ${Y(T0)}" fill="none" stroke="var(--wall)" stroke-width="${sw * 2}"/>`;
  g += `<path d="M${X(L0)} ${Y(A)}L${X(0)} ${Y(A)}L${X(0)} ${Y(T0)}" fill="none" stroke="var(--wall)" stroke-width="${sw * 2}"/>`;
  // 進む向き
  const ay = A / 2, ax0 = xmin + pad * 0.6, ax1 = ax0 + Math.min(span * 0.18, 40);
  g += `<path d="M${X(ax0)} ${Y(ay)}L${X(ax1)} ${Y(ay)}M${X(ax1 - 6)} ${Y(ay + 5)}L${X(ax1)} ${Y(ay)}L${X(ax1 - 6)} ${Y(ay - 5)}" fill="none" stroke="var(--sub)" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const bx = B / 2, by1 = ymax - fs * 2.2, by0 = by1 - Math.min(span * 0.18, 40);
  if (by0 > Math.max(A, ...ys) + 4) g += `<path d="M${X(bx)} ${Y(by0)}L${X(bx)} ${Y(by1)}M${X(bx - 5)} ${Y(by1 - 6)}L${X(bx)} ${Y(by1)}L${X(bx + 5)} ${Y(by1 - 6)}" fill="none" stroke="var(--sub)" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  // 荷物
  const fill = fit.ok ? 'var(--kraft)' : 'color-mix(in srgb,var(--ng) 60%,var(--kraft))';
  g += `<polygon points="${pts.map(P).join(' ')}" fill="${fill}" fill-opacity=".92" stroke="var(--ink)" stroke-width="${sw}" stroke-linejoin="round"/>`;
  // 荷物の長辺に沿ったテープ
  const c = [(pts[0][0] + pts[2][0]) / 2, (pts[0][1] + pts[2][1]) / 2];
  const ux = (pts[1][0] - pts[0][0]) / fit.L, uy = (pts[1][1] - pts[0][1]) / fit.L, k = fit.L * 0.22;
  g += `<line x1="${X(c[0] - ux * k)}" y1="${Y(c[1] - uy * k)}" x2="${X(c[0] + ux * k)}" y2="${Y(c[1] + uy * k)}" stroke="var(--tape)" stroke-width="${r1(Math.max(sw * 2, fit.w * 0.28))}" stroke-opacity=".9"/>`;
  // 出隅
  g += `<circle cx="${X(0)}" cy="${Y(A)}" r="${sw * 1.6}" fill="var(--ink)"/>`;
  // 寸法
  const la = opt.rawA != null ? opt.rawA : A, lb = opt.rawB != null ? opt.rawB : B;
  g += `<text x="${X(xmin + pad * 0.6)}" y="${Y(A) - fs * 0.5}" font-size="${fs}" fill="var(--ink)">手前 ${esc(la)}cm</text>`;
  g += `<text x="${X(B / 2)}" y="${Y(ymax) + fs * 1.3}" font-size="${fs}" fill="var(--ink)" text-anchor="middle">先 ${esc(lb)}cm</text>`;
  g += `<text x="${X(c[0])}" y="${Y(c[1]) + fs * 0.35}" font-size="${r1(fs * 0.9)}" fill="var(--ink)" text-anchor="middle" font-weight="700">${esc(r1(fit.w))}×${esc(r1(fit.L))}</text>`;
  if (opt.label) g += `<text x="${r1(vw - fs * 0.5)}" y="${r1(vh - fs * 0.6)}" font-size="${fs}" fill="var(--ink)" text-anchor="end" font-weight="700">${esc(opt.label)}</text>`;
  return `<svg viewBox="0 0 ${r1(vw)} ${r1(vh)}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${g}</svg>`;
}

const HKDraw = {cornerSVG};
if (typeof module !== 'undefined' && module.exports) module.exports = HKDraw;
else root.HKDraw = HKDraw;
})(typeof self !== 'undefined' ? self : this);
