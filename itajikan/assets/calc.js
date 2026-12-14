/* イタジカン 計算ロジック（画面に依存しない部分）
 * 金額は BigInt の分数で正確に計算し、丸めたあとの合計が会計とぴったり合うようにする。
 * ブラウザでは window.ITJ、Node では module.exports で使う。 */
(function (root) {
'use strict';

const MODES = ['kanji', 'even', 'pool'];
const DIRS = ['round', 'ceil', 'floor'];
const UNITS = [1, 10, 50, 100, 500, 1000];
const KS = [5, 8, 10, 12, 15, 20];          // 傾斜（10分の1単位：5 = ×0.5）
const SOFTS = [100, 80, 70, 60, 50];        // 飲まない人の時間分の割合（%）
const BASES = [0, 10, 20, 30, 40, 50, 100]; // 全員で均等に持つ割合（%）
const MAX_TOTAL = 99999999;
const MAX_PEOPLE = 60;

// "18:30" → 1110（分）。不正なら null
function toM(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t == null ? '' : t).trim());
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}
const clock = m => { const x = ((m % 1440) + 1440) % 1440; return Math.floor(x / 60) + ':' + String(x % 60).padStart(2, '0'); };
// 分 → 「2時間30分」
function hm(m) {
  if (m <= 0) return '0分';
  const h = Math.floor(m / 60), r = m % 60;
  return (h ? h + '時間' : '') + (r ? r + '分' : '');
}
const yen = n => Number(n).toLocaleString('ja-JP') + '円';
const kLabel = k => '×' + (k / 10).toFixed(1).replace(/\.0$/, '');

// 会の時間帯。終了が開始以前なら日付をまたいだとみなす
function windowOf(st, en) {
  const s = toM(st), e0 = toM(en);
  if (s == null || e0 == null || s === e0) return null;
  const e = e0 > s ? e0 : e0 + 1440;
  return { s, e, dur: e - s };
}
// 時刻を、会の時間帯にいちばん近い日付の側に置く（日付をまたぐ会のため）
function place(m, w) {
  let best = m, bd = Infinity;
  for (const c of [m - 1440, m, m + 1440, m + 2880]) {
    const d = c < w.s ? w.s - c : c > w.e ? c - w.e : 0;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
// 一人の居た時間（分）と、時間帯の中の位置
function stayOf(p, w) {
  let a = toM(p.a), l = toM(p.l);
  a = a == null ? w.s : place(a, w);
  l = l == null ? w.e : place(l, w);
  const inv = l < a;
  a = Math.min(w.e, Math.max(w.s, a));
  l = Math.min(w.e, Math.max(w.s, l));
  const stay = inv ? 0 : Math.max(0, l - a);
  return { stay, from: a, to: inv ? a : l, inv };
}

// 入力をきれいにする（壊れた保存値や範囲外の値を既定値に寄せる）
function normState(x) {
  const d = defaults();
  if (!x || typeof x !== 'object') return d;
  const pick = (v, list, def) => list.includes(Number(v)) ? Number(v) : def;
  const s = {
    title: typeof x.title === 'string' ? x.title.slice(0, 30) : d.title,
    total: Number.isFinite(Number(x.total)) ? Math.max(0, Math.min(MAX_TOTAL, Math.floor(Number(x.total)))) : d.total,
    st: toM(x.st) != null ? x.st : d.st,
    en: toM(x.en) != null ? x.en : d.en,
    base: pick(x.base, BASES, d.base),
    soft: pick(x.soft, SOFTS, d.soft),
    unit: pick(x.unit, UNITS, d.unit),
    mode: MODES.includes(x.mode) ? x.mode : d.mode,
    dir: DIRS.includes(x.dir) ? x.dir : d.dir,
    org: Number.isInteger(x.org) ? x.org : 0,
    P: []
  };
  if (Array.isArray(x.P)) {
    s.P = x.P.filter(p => p && typeof p === 'object').slice(0, MAX_PEOPLE).map(p => ({
      n: typeof p.n === 'string' ? p.n.slice(0, 20) : '',
      a: toM(p.a) != null ? p.a : s.st,
      l: toM(p.l) != null ? p.l : s.en,
      d: p.d !== false,
      k: pick(p.k, KS, 10)
    }));
  }
  if (!s.P.length) s.P = d.P;
  if (s.org < 0 || s.org >= s.P.length) s.org = 0;
  return s;
}
function defaults() {
  return {
    title: '飲み会', total: 30000, st: '18:30', en: '21:00', base: 20, soft: 70, unit: 100, mode: 'kanji', dir: 'round', org: 0,
    P: [
      { n: '幹事', a: '18:30', l: '21:00', d: true, k: 10 },
      { n: 'Aさん', a: '18:30', l: '21:00', d: true, k: 10 },
      { n: 'Bさん', a: '18:30', l: '21:00', d: false, k: 10 },
      { n: 'Cさん', a: '19:30', l: '21:00', d: true, k: 10 },
      { n: 'Dさん', a: '18:30', l: '20:00', d: true, k: 10 },
      { n: 'Eさん', a: '18:30', l: '21:00', d: true, k: 10 }
    ]
  };
}
const nameOf = (p, i) => (String(p.n || '').trim() || ('参加者' + (i + 1)));

// 丸め：num/D を u 円単位に
function rnd(num, D, u, dir) {
  const Du = D * BigInt(u), q = num / Du, r = num % Du;
  let v = q;
  if (dir === 'ceil' && r > 0n) v = q + 1n;
  if (dir === 'round' && 2n * r >= Du) v = q + 1n;
  return v * BigInt(u);
}

/* 計算本体
 * 各人の取り分 = 合計 × 均等割合 × (傾斜 / 傾斜の合計)
 *             + 合計 × (1 − 均等割合) × (居た分 × 飲む割合 × 傾斜) / その合計
 * 端数の扱い：
 *   kanji … 幹事以外を丸め、幹事が「合計 − ほかの人の合計」を払う（合計は会計と一致）
 *   even  … 1円単位。切り捨てた残りの数円を、端数の大きい人から1円ずつ（合計は会計と一致）
 *   pool  … 全員を丸め単位に切り上げ。多く集まった分（余り）を幹事が預かる（合計 = 会計 + 余り） */
function compute(input) {
  const S = normState(input);
  const errs = [];
  const w = windowOf(S.st, S.en);
  if (!w) errs.push('開始と終了の時刻を確かめてください（同じ時刻にはできません）。');
  if (!(S.total > 0)) errs.push('会計の合計を1円以上で入れてください。');
  if (!S.P.length) errs.push('参加者を1人以上入れてください。');
  if (errs.length) return { ok: false, errs, S };

  const T = BigInt(S.total);
  const rows = S.P.map((p, i) => {
    const st = stayOf(p, w);
    return { i, n: nameOf(p, i), d: p.d, k: p.k, stay: st.stay, inv: st.inv,
      startFrac: (st.from - w.s) / w.dur, lenFrac: (st.to - st.from) / w.dur, from: st.from, to: st.to };
  });
  const kw = rows.map(r => BigInt(r.k));
  let wt = rows.map((r, i) => BigInt(r.stay) * BigInt(r.d ? 100 : S.soft) * kw[i]);
  let Ksum = kw.reduce((a, b) => a + b, 0n);
  let Wsum = wt.reduce((a, b) => a + b, 0n);
  let noTime = false;
  if (Wsum === 0n) { wt = kw.map(k => k * 100n); Wsum = Ksum * 100n; noTime = true; }
  const base = BigInt(S.base);
  const D = 100n * Ksum * Wsum;
  const num = rows.map((r, i) => T * (base * kw[i] * Wsum + (100n - base) * wt[i] * Ksum));
  rows.forEach((r, i) => { r.raw = Number(num[i] * 100n / D) / 100; });

  const n = rows.length;
  let amt = new Array(n).fill(0n), surplus = 0n, fallback = false;
  const org = S.org;
  if (S.mode === 'even') {
    const rem = [];
    num.forEach((x, i) => { amt[i] = x / D; rem.push([x % D, i]); });
    let L = T - amt.reduce((a, b) => a + b, 0n);
    rem.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : a[1] - b[1]));
    for (let j = 0; L > 0n; j++, L--) amt[rem[j][1]] += 1n;
  } else if (S.mode === 'pool') {
    amt = num.map(x => rnd(x, D, S.unit, 'ceil'));
    surplus = amt.reduce((a, b) => a + b, 0n) - T;
  } else {
    const fill = dir => {
      let others = 0n;
      num.forEach((x, i) => { if (i !== org) { amt[i] = rnd(x, D, S.unit, dir); others += amt[i]; } });
      amt[org] = T - others;
    };
    fill(S.dir);
    if (amt[org] < 0n) { fallback = true; fill('floor'); }
  }
  rows.forEach((r, i) => {
    r.amt = Number(amt[i]);
    r.org = S.mode !== 'even' && i === org;
    r.isOrg = i === org; // 均等割りでも集金する側（幹事）は催促の対象にしない
    r.adj = S.mode === 'kanji' && i === org ? Math.round(r.amt - r.raw) : 0;
  });
  const sum = rows.reduce((a, r) => a + r.amt, 0);
  const warns = [];
  rows.forEach(r => {
    if (r.inv) warns.push('「' + r.n + '」の「帰った」が「来た」より前になっています。');
    else if (r.stay === 0) warns.push('「' + r.n + '」の居た時間が0分です（均等に持つ分だけを払う計算になります）。');
  });
  if (noTime) warns.push('全員の居た時間が0分のため、時間の按分は使わず傾斜だけで分けました。');
  if (fallback) warns.push('切り上げると幹事の負担がマイナスになるため、ほかの人は切り捨てで計算しました。');
  return { ok: true, S, w, rows, sum, surplus: Number(surplus), total: S.total, warns };
}

function why(r) {
  const parts = [hm(r.stay)];
  if (!r.d) parts.push('飲まない');
  if (r.k !== 10) parts.push('傾斜' + kLabel(r.k));
  if (r.adj) parts.push('端数調整' + (r.adj > 0 ? '+' : '−') + Math.abs(r.adj).toLocaleString('ja-JP') + '円');
  return parts.join('・');
}

function ruleText(S) {
  if (S.base === 100) return '全額を全員で均等に分けました（傾斜のある人はその分を調整）。';
  return (S.base > 0 ? '席・料理の分として' + S.base + '%を全員で均等にし、残りを' : '全額を') +
    '居た時間' + (S.soft < 100 ? '・飲む/飲まない（飲まない人は' + S.soft / 10 + '割）' : '') + '・傾斜で按分しました。';
}
function remText(x) {
  const S = x.S;
  if (S.mode === 'even') return '1円単位で計算し、合計は会計とぴったり同じです。';
  if (S.mode === 'pool') return x.surplus > 0
    ? '全員' + yen(S.unit) + '単位に切り上げたため、会計より' + yen(x.surplus) + '多く集まります。余りは幹事が預かり、次の会に回します。'
    : '全員' + yen(S.unit) + '単位に切り上げましたが、端数は出ず会計とぴったり同じです。';
  return yen(S.unit) + '単位に丸め、合計が会計とぴったり合うよう端数は幹事が持っています。';
}

// グループに貼る文章
function shareText(x) {
  const S = x.S, w = x.w;
  const L = [];
  L.push('【' + (String(S.title || '').trim() || '会') + 'の会費】' + clock(w.s) + '〜' + clock(w.e));
  L.push('会計 ' + yen(S.total) + '／' + x.rows.length + '人');
  L.push('');
  x.rows.forEach(r => L.push('・' + r.n + (r.org && !r.n.includes('幹事') ? '（幹事）' : '') + '：' + yen(r.amt) + '（' + why(r) + '）'));
  L.push('');
  L.push('※' + ruleText(S));
  L.push('※' + remText(x));
  return L.join('\n');
}
// 集金がまだの人への文章
function remindText(x, done) {
  const left = x.rows.filter((r, i) => !done[i] && !r.isOrg);
  if (!left.length) return '';
  return ['【' + (String(x.S.title || '').trim() || '会') + 'の会費・まだの方】',
    ...left.map(r => '・' + r.n + '：' + yen(r.amt)),
    '幹事まで、都合のよいときにお願いします。'].join('\n');
}
// 結果の同一性（集金チェックを結果ごとに覚えるため）
const sigOf = x => JSON.stringify([x.S.total, x.rows.map(r => [r.n, r.amt])]);

const api = { MODES, DIRS, UNITS, KS, SOFTS, BASES, MAX_PEOPLE, toM, clock, hm, yen, kLabel, windowOf, place, stayOf, normState, defaults, compute, why, ruleText, remText, shareText, remindText, sigOf };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.ITJ = api;
})(typeof window !== 'undefined' ? window : this);
