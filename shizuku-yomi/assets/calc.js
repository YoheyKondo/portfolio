/* シズクヨミ 計算ロジック（ブラウザと Node の両方で読み込める）
   - 飽和水蒸気圧：Magnus 型の近似式 es = 6.112·exp(17.62·t / (243.12 + t)) [hPa]（水面上）
   - 窓ガラス室内側の表面温度：定常の一次元計算 Ts = Ti − U·Rsi·(Ti − To)
   - Rsi（室内側表面熱伝達抵抗）は 0.13 m²K/W と仮定（窓の熱貫流率の計算規格で使われる値）
   - U値は種類ごとの目安の範囲の「大きいほう（冷えやすい側）」を使う */
(function (root) {
  'use strict';
  const A = 17.62, B = 243.12, E0 = 6.112;
  const RSI = 0.13;     // 室内側表面熱伝達抵抗 [m²K/W]（≒ 室内側熱伝達率 7.7 W/m²K）
  const MARGIN = 2;     // 表面温度と露点の差がこれ未満なら「注意」[℃]

  // 窓ガラスの種類（ガラス中央部の熱貫流率の一般的な目安。計算には範囲の上側を使う）
  const GLASS = [
    {id: 'single', s: '単板', n: '単板ガラス（1枚）', range: '約6', u: 6.0},
    {id: 'double', s: '複層', n: '複層ガラス（透明のペアガラス）', range: '約2.6〜3.1', u: 3.1},
    {id: 'lowe', s: 'Low-E複層', n: 'Low-E複層ガラス', range: '約1.5〜2.0', u: 2.0},
    {id: 'triple', s: 'トリプル・真空', n: 'トリプル・真空ガラス', range: '約0.7〜1.2', u: 1.2}
  ];
  const glass = id => GLASS.find(g => g.id === id) || GLASS[0];

  const es = t => E0 * Math.exp(A * t / (B + t));
  function dewPoint(t, rh) {
    const g = Math.log(rh / 100) + A * t / (B + t);
    return B * g / (A - g);
  }
  const surfaceTemp = (ti, to, u, rsi = RSI) => ti - u * rsi * (ti - to);
  // 室温 ti の空気が、温度 ts の面で結露しはじめる相対湿度（%）
  const rhLimit = (ti, ts) => Math.max(0, Math.min(100, 100 * es(ts) / es(ti)));

  function judge(ti, rh, to, winId) {
    const g = glass(winId);
    const ts = surfaceTemp(ti, to, g.u);
    const td = dewPoint(ti, rh);
    const gap = ts - td;
    const onset = rhLimit(ti, ts);            // これ以上で結露しはじめる目安
    const safe = rhLimit(ti, ts - MARGIN);    // 露点を表面温度より2℃下に保てる湿度
    const lv = gap <= 0 ? 'warn' : gap < MARGIN ? 'mid' : 'safe';
    return {ts, td, gap, onset, safe, lv, glass: g};
  }

  // 全角数字・全角記号・単位を許して数値にする。数値でなければ NaN
  function parseNum(s) {
    if (typeof s === 'number') return s;
    let t = String(s == null ? '' : s).trim()
      .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[．。]/g, '.').replace(/[－ー−―‐]/g, '-').replace(/＋/g, '+')
      .replace(/\s+/g, '').replace(/(℃|°C|°|%|％)$/, '');
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return NaN;
    return parseFloat(t);
  }

  const LIMITS = {ti: [0, 40], rh: [1, 100], to: [-30, 30]};

  const api = {A, B, E0, RSI, MARGIN, GLASS, glass, es, dewPoint, surfaceTemp, rhLimit, judge, parseNum, LIMITS};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SZ = api;
})(typeof window !== 'undefined' ? window : globalThis);
