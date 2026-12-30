/* ハコイリ算：ローカルで動かす言語モデルが、手元のメモリに載るかを試算する
   ブラウザでは window.Hakoiri、Node では module.exports として使う。画面に依存しない計算だけを置く。
   ここの数値はこのツールが決めた概算式による目安で、実際の使用量や速度を保証するものではない（画面と解説にもそう書く） */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Hakoiri = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const GB = 1e9;

// 量子化の段階。bits は「1パラメータあたりの実効ビット数」。
// 4ビット量子化でも、まとまりごとの倍率や一部の層を高い精度で残す分があり、実際は4ビットより少し大きくなる。
// 名目のビット数（4・8）で計算すると小さく見積もりすぎて、載ると出たのに載らないことが起きるため、実効の値を使う
const QUANTS = [
  { id: 'q2', label: '2ビット前後', bits: 2.7 },
  { id: 'q3', label: '3ビット前後', bits: 3.9 },
  { id: 'q4', label: '4ビット前後', bits: 4.8 },
  { id: 'q5', label: '5ビット前後', bits: 5.7 },
  { id: 'q6', label: '6ビット前後', bits: 6.6 },
  { id: 'q8', label: '8ビット', bits: 8.5 },
  { id: 'f16', label: '16ビット（量子化なし）', bits: 16 },
];

// KV キャッシュを置く精度（1要素あたりのバイト数）。8ビット・4ビットはまとまりごとの倍率の分を含む
const KV_TYPES = [
  { id: 'f16', label: '16ビット（ふつう）', bytes: 2 },
  { id: 'q8', label: '8ビット', bytes: 1.0625 },
  { id: 'q4', label: '4ビット', bytes: 0.5625 },
];

// メモリの種類ごとに、モデルに使える上限を決める。
// 統合メモリは OS とほかのアプリの分を残すため、GPU が使えるのは容量の約75%を目安にする（設定で変えられる機械もある）。
// GPU 専用メモリは画面の表示や制御の分として 0.5GB を引く。CPU だけで動かすときは OS の分として 20% を残す
const MEMORY_TYPES = [
  { id: 'unified', label: '統合メモリ（CPU と GPU で共有）', short: '統合メモリ', usable: gb => gb * 0.75, rule: '容量の約75%' },
  { id: 'gpu', label: 'GPU 専用メモリ（VRAM）', short: 'GPU 専用メモリ', usable: gb => gb - 0.5, rule: '容量から 0.5GB を引いた分' },
  { id: 'cpu', label: 'メインメモリだけ（CPU で動かす）', short: 'メインメモリ', usable: gb => gb * 0.8, rule: '容量の約80%' },
];

// 実行ソフトの本体・計算用の一時領域など、重みと KV キャッシュのほかに要る分（GB）
const OVERHEAD_FIXED = 1.0;
const OVERHEAD_RATIO = 0.05;
// 生成の速さは、1トークンごとにメモリから読む量で決まる（メモリの帯域が詰まりどころ）。
// 帯域を使い切れることはないので、上限の6割を目安にする。実測は実行ソフト・設定・機械で大きく変わる
const SPEED_EFFICIENCY = 0.6;
// 上限の9割を超えたら「ぎりぎり」（ほかのアプリを開くとあふれる）
const TIGHT_RATIO = 0.9;

// 大きさの区分。製品名は使わず、層の数・KV ヘッドの数・ヘッドの次元は、その大きさによくある代表値にしている
const SIZE_CLASSES = [
  { id: 'd3', label: '小型（3B級）', kind: 'dense', total: 3, active: 3, layers: 28, kvHeads: 8, headDim: 128 },
  { id: 'd8', label: '小型（8B級）', kind: 'dense', total: 8, active: 8, layers: 32, kvHeads: 8, headDim: 128 },
  { id: 'd14', label: '中型（14B級）', kind: 'dense', total: 14, active: 14, layers: 40, kvHeads: 8, headDim: 128 },
  { id: 'm30', label: '中型 MoE（総30B・稼働3B級）', kind: 'moe', total: 30, active: 3, layers: 48, kvHeads: 4, headDim: 128 },
  { id: 'd32', label: '大型（32B級）', kind: 'dense', total: 32, active: 32, layers: 64, kvHeads: 8, headDim: 128 },
  { id: 'd70', label: '特大（70B級）', kind: 'dense', total: 70, active: 70, layers: 80, kvHeads: 8, headDim: 128 },
  { id: 'm120', label: '大型 MoE（総120B・稼働5B級）', kind: 'moe', total: 120, active: 5, layers: 36, kvHeads: 8, headDim: 64 },
  { id: 'm230', label: '特大 MoE（総230B・稼働22B級）', kind: 'moe', total: 230, active: 22, layers: 94, kvHeads: 4, headDim: 128 },
];

// 文脈の長さのスライダーの目盛り（k トークン。1k = 1024 トークン）
const CTX_STEPS = [1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256];

// 帯域の目安（GB/秒）。機械の名前ではなく、メモリの作りの一般的な区分で示す
const BANDWIDTH_HINTS = [
  { label: 'ノート・デスクトップのメインメモリ（2チャネル）', value: 80 },
  { label: '統合メモリ（標準的な機械）', value: 120 },
  { label: '統合メモリ（上位の機械）', value: 270 },
  { label: '統合メモリ（最上位の機械）', value: 550 },
  { label: 'GPU 専用メモリ（普及帯）', value: 350 },
  { label: 'GPU 専用メモリ（上位）', value: 1000 },
];

const DEFAULTS = {
  classId: 'm30', total: 30, active: 3, moe: true, quant: 'q4',
  layers: 48, kvHeads: 4, headDim: 128, kvType: 'f16', ctxK: 32,
  memType: 'unified', memGB: 32, bandwidth: 120,
};

const LIMITS = {
  total: [0.1, 2000], active: [0.1, 2000], layers: [1, 400], kvHeads: [1, 256], headDim: [8, 1024],
  ctxK: [1, 1024], memGB: [1, 4096], bandwidth: [1, 20000],
};

function byId(list, id) { return list.find(x => x.id === id) || null; }
function quantOf(id) { return byId(QUANTS, id) || byId(QUANTS, DEFAULTS.quant); }
function kvTypeOf(id) { return byId(KV_TYPES, id) || byId(KV_TYPES, DEFAULTS.kvType); }
function memTypeOf(id) { return byId(MEMORY_TYPES, id) || byId(MEMORY_TYPES, DEFAULTS.memType); }

function num(v, key) {
  const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
  if (!Number.isFinite(n)) return DEFAULTS[key];
  const [lo, hi] = LIMITS[key];
  return Math.min(hi, Math.max(lo, n));
}

// 入力をそろえる。おかしな値は既定値か範囲の端に寄せる（壊れた値で画面が止まらないように）
function normalize(input) {
  const s = input && typeof input === 'object' ? input : {};
  const out = {
    classId: byId(SIZE_CLASSES, s.classId) ? s.classId : 'custom',
    total: num(s.total, 'total'),
    moe: s.moe === true || s.moe === '1' || s.moe === 'true',
    quant: quantOf(s.quant).id,
    layers: Math.round(num(s.layers, 'layers')),
    kvHeads: Math.round(num(s.kvHeads, 'kvHeads')),
    headDim: Math.round(num(s.headDim, 'headDim')),
    kvType: kvTypeOf(s.kvType).id,
    ctxK: num(s.ctxK, 'ctxK'),
    memType: memTypeOf(s.memType).id,
    memGB: num(s.memGB, 'memGB'),
    bandwidth: num(s.bandwidth, 'bandwidth'),
  };
  // MoE でなければ稼働パラメータは総数と同じ。MoE でも総数を超えない
  out.active = out.moe ? Math.min(num(s.active, 'active'), out.total) : out.total;
  return out;
}

// 1トークンあたりの KV キャッシュ（バイト）＝ K と V の2つ × 層 × KV ヘッド × ヘッドの次元 × 1要素のバイト数
function kvBytesPerToken(layers, kvHeads, headDim, kvBytes) {
  return 2 * layers * kvHeads * headDim * kvBytes;
}

function ctxTokens(ctxK) { return Math.round(ctxK * 1024); }

function usableGB(memType, memGB) { return Math.max(0, memTypeOf(memType).usable(memGB)); }

function weightsGB(totalB, bits) { return totalB * bits / 8; }

function overheadGB(weights) { return OVERHEAD_FIXED + weights * OVERHEAD_RATIO; }

function stateOf(used, cap) {
  if (used <= cap * TIGHT_RATIO) return 'fit';
  if (used <= cap) return 'tight';
  return 'over';
}

// 1秒あたりのトークン数の目安。readGB は1トークンごとに読む量
function tokensPerSec(bandwidth, readGB) {
  if (!(readGB > 0)) return 0;
  return bandwidth * SPEED_EFFICIENCY / readGB;
}

// 試算の本体。重み・KV キャッシュ・余裕分の内訳と、上限・判定・速度・最大の文脈長を返す
function estimate(input) {
  const s = normalize(input);
  const q = quantOf(s.quant);
  const kvT = kvTypeOf(s.kvType);
  const perToken = kvBytesPerToken(s.layers, s.kvHeads, s.headDim, kvT.bytes);
  const tokens = ctxTokens(s.ctxK);
  const weights = weightsGB(s.total, q.bits);
  const kv = perToken * tokens / GB;
  const overhead = overheadGB(weights);
  const used = weights + kv + overhead;
  const cap = usableGB(s.memType, s.memGB);
  const state = stateOf(used, cap);
  const activeRead = weightsGB(s.active, q.bits);
  const speed = {
    empty: tokensPerSec(s.bandwidth, activeRead),
    full: tokensPerSec(s.bandwidth, activeRead + kv),
  };
  const room = cap - weights - overhead;
  const maxCtxTokens = room > 0 ? Math.floor(room * GB / perToken) : 0;
  return {
    input: s, quant: q, kvType: kvT, perToken, tokens,
    weights, kv, overhead, used, cap, state, speed, maxCtxTokens,
    ratio: cap > 0 ? used / cap : Infinity,
  };
}

// 載らない・ぎりぎりのときの打ち手。量子化を下げる・文脈を縮める・KV キャッシュを8ビットにする、の順に試す
function suggestions(input) {
  const base = estimate(input);
  const out = [];
  if (base.state === 'fit') return out;
  const s = base.input;
  const idx = QUANTS.findIndex(q => q.id === s.quant);
  for (let i = idx - 1; i >= 0; i--) {
    const r = estimate({ ...s, quant: QUANTS[i].id });
    if (r.state === 'fit') { out.push({ kind: 'quant', quant: QUANTS[i], result: r }); break; }
  }
  // 「載る」にするには上限の9割に収める。重みと余裕分は文脈で変わらないので、残りを KV キャッシュに回せる長さを出す
  const room = base.cap * TIGHT_RATIO - base.weights - base.overhead;
  const fitTokens = room > 0 ? Math.floor(room * GB / base.perToken) : 0;
  if (fitTokens >= 1024 && fitTokens < base.tokens) {
    const ctxK = Math.floor(fitTokens / 1024);
    const r = estimate({ ...s, ctxK });
    if (r.state === 'fit') out.push({ kind: 'ctx', ctxK, result: r });
  }
  if (s.kvType === 'f16') {
    const r = estimate({ ...s, kvType: 'q8' });
    if (r.used < base.used) out.push({ kind: 'kv', kvType: kvTypeOf('q8'), result: r });
  }
  return out;
}

// 密なモデル（MoE でない）の大きさから、層・KV ヘッド・次元の積をおおまかに決める。
// 区分の代表値のあいだを直線でつなぎ、範囲の外は端の区分の形をパラメータ数の平方根で伸ばす
// （層と幅がどちらも大きくなるので、KV キャッシュはパラメータ数ほどは増えない）
const DENSE_POINTS = SIZE_CLASSES.filter(c => c.kind === 'dense')
  .map(c => ({ p: c.total, shape: c.layers * c.kvHeads * c.headDim }))
  .sort((a, b) => a.p - b.p);

function denseShape(totalB) {
  const pts = DENSE_POINTS;
  if (totalB <= pts[0].p) return pts[0].shape * Math.sqrt(totalB / pts[0].p);
  const last = pts[pts.length - 1];
  if (totalB >= last.p) return last.shape * Math.sqrt(totalB / last.p);
  for (let i = 1; i < pts.length; i++) {
    if (totalB <= pts[i].p) {
      const a = pts[i - 1], b = pts[i];
      return a.shape + (b.shape - a.shape) * (totalB - a.p) / (b.p - a.p);
    }
  }
  return last.shape;
}

function denseUsed(totalB, bits, kvBytes, tokens) {
  const w = weightsGB(totalB, bits);
  return w + overheadGB(w) + 2 * denseShape(totalB) * kvBytes * tokens / GB;
}

// 手元の機械で、密なモデルならどこまでの大きさ（B）が上限に収まるか。収まらなければ 0
function maxDenseB(machine, quantId) {
  const s = normalize(machine);
  const q = quantOf(quantId);
  const kvB = kvTypeOf(s.kvType).bytes;
  const tokens = ctxTokens(s.ctxK);
  const cap = usableGB(s.memType, s.memGB);
  let lo = 0.1, hi = LIMITS.total[1];
  if (denseUsed(lo, q.bits, kvB, tokens) > cap) return 0;
  if (denseUsed(hi, q.bits, kvB, tokens) <= cap) return hi;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (denseUsed(mid, q.bits, kvB, tokens) <= cap) lo = mid; else hi = mid;
  }
  return lo;
}

// 逆算の表で見せる量子化の段階
const REVERSE_QUANTS = ['q3', 'q4', 'q5', 'q8', 'f16'];

// 手持ちの機械から逆算する。区分ごと・量子化ごとの判定と、密なモデルで載る大きさの上限
function reverse(machine) {
  const s = normalize(machine);
  const rows = SIZE_CLASSES.map(c => {
    const cells = REVERSE_QUANTS.map(qid => estimate({
      ...s, classId: c.id, total: c.total, active: c.active, moe: c.kind === 'moe',
      layers: c.layers, kvHeads: c.kvHeads, headDim: c.headDim, quant: qid,
    }));
    return { cls: c, cells };
  });
  const limits = ['q4', 'q5', 'q8'].map(qid => ({ quant: quantOf(qid), maxB: maxDenseB(s, qid) }));
  return { input: s, cap: usableGB(s.memType, s.memGB), rows, limits };
}

// 速さの言い方。読む速さ（日本語でおよそ毎秒10〜15トークン）を基準に分ける
function speedWord(tps) {
  if (tps >= 30) return '快適';
  if (tps >= 10) return '読む速さ程度';
  if (tps >= 3) return '遅め';
  return 'とても遅い';
}

function fmtGB(n) {
  if (!Number.isFinite(n)) return '—';
  if (n >= 100) return String(Math.round(n));
  return (Math.round(n * 10) / 10).toFixed(1);
}

function fmtCtx(tokens) {
  if (!(tokens > 0)) return '0';
  if (tokens < 1024) return String(tokens);
  const k = tokens / 1024;
  return k >= 10 ? `${Math.floor(k)}k` : `${Math.floor(k * 10) / 10}k`;
}

function fmtTps(tps) {
  if (!(tps > 0)) return '—';
  if (tps < 10) return (Math.round(tps * 10) / 10).toFixed(1);
  return String(Math.round(tps));
}

function fmtB(b) {
  if (!(b > 0)) return '0';
  if (b < 10) return (Math.floor(b * 10) / 10).toFixed(1);
  return String(Math.floor(b));
}

// 条件を URL のクエリにする（コピーしたリンクから同じ条件で開けるように）。送信や保存には使わない
const QUERY_KEYS = {
  c: 'classId', t: 'total', a: 'active', moe: 'moe', q: 'quant', l: 'layers', h: 'kvHeads', d: 'headDim',
  kv: 'kvType', ctx: 'ctxK', m: 'memType', g: 'memGB', bw: 'bandwidth',
};

function toQuery(input) {
  const s = normalize(input);
  const p = [];
  for (const [k, key] of Object.entries(QUERY_KEYS)) {
    let v = s[key];
    if (key === 'moe') v = v ? '1' : '0';
    p.push(`${k}=${encodeURIComponent(String(v))}`);
  }
  return p.join('&');
}

// クエリから条件を読む。知らないキーは無視し、値は normalize で範囲に収める。何もなければ null
function fromQuery(search) {
  const str = String(search || '').replace(/^\?/, '');
  if (!str) return null;
  const raw = {};
  let found = false;
  for (const part of str.split('&')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i);
    if (!Object.prototype.hasOwnProperty.call(QUERY_KEYS, k)) continue;
    let v;
    try { v = decodeURIComponent(part.slice(i + 1)); } catch (e) { continue; }
    raw[QUERY_KEYS[k]] = v;
    found = true;
  }
  if (!found) return null;
  return normalize({ ...DEFAULTS, ...raw });
}

const STATE_WORDS = { fit: '載る', tight: 'ぎりぎり', over: '載らない' };

// コピー用の条件と結果の文
function summary(input) {
  const r = estimate(input);
  const s = r.input;
  const model = s.moe ? `総${s.total}B・稼働${s.active}B（MoE）` : `${s.total}B`;
  return [
    `【ハコイリ算の試算】${STATE_WORDS[r.state]}`,
    `モデル: ${model}／${r.quant.label}／文脈 ${fmtCtx(r.tokens)} トークン（KV キャッシュ ${r.kvType.label}）`,
    `機械: ${memTypeOf(s.memType).short} ${s.memGB}GB／帯域 ${s.bandwidth}GB/秒`,
    `使用 ${fmtGB(r.used)}GB ／ 上限 ${fmtGB(r.cap)}GB（重み ${fmtGB(r.weights)}・KV ${fmtGB(r.kv)}・余裕 ${fmtGB(r.overhead)}）`,
    `生成速度の目安: 約${fmtTps(r.speed.full)}〜${fmtTps(r.speed.empty)} トークン/秒`,
    '※概算式による目安で、実際の使用量や速度を保証するものではありません。',
  ].join('\n');
}

return {
  GB, QUANTS, KV_TYPES, MEMORY_TYPES, SIZE_CLASSES, CTX_STEPS, BANDWIDTH_HINTS, DEFAULTS, LIMITS,
  OVERHEAD_FIXED, OVERHEAD_RATIO, SPEED_EFFICIENCY, TIGHT_RATIO, REVERSE_QUANTS, STATE_WORDS,
  normalize, kvBytesPerToken, usableGB, weightsGB, overheadGB, estimate, suggestions,
  denseShape, maxDenseB, reverse, speedWord, fmtGB, fmtCtx, fmtTps, fmtB, toQuery, fromQuery, summary,
  quantOf, kvTypeOf, memTypeOf,
};
});
