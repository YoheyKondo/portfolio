/* ハシリモタリ：計算部分（画面に依存しない。Node からも読み込める）
   時刻はすべて AudioContext の時刻（秒）、ズレはミリ秒。
   ズレの符号：マイナス＝拍より早い（走り）、プラス＝拍より遅い（もたり）。 */
(function (root) {
'use strict';

const INSTRUMENTS = [
  {id: 'kick', name: 'キック', short: 'BD', key: 'f'},
  {id: 'snare', name: 'スネア', short: 'SD', key: 'j'},
  {id: 'hihat', name: 'ハイハット', short: 'HH', key: 'k'},
  {id: 'tom', name: 'タム', short: 'TM', key: 'd'},
  {id: 'cymbal', name: 'シンバル', short: 'CY', key: 'l'},
  {id: 'mic', name: 'マイク入力', short: 'MIC', key: ''}
];
const INST_IDS = INSTRUMENTS.map(i => i.id);
const DRUM_IDS = INST_IDS.filter(i => i !== 'mic');
const instName = id => (INSTRUMENTS.find(i => i.id === id) || {name: id}).name;

/* General MIDI のドラムの音番号（チャンネル10の割り当て）から、5つの楽器への既定の対応 */
const GM_DRUMS = {
  35: 'kick', 36: 'kick',
  37: 'snare', 38: 'snare', 40: 'snare',
  42: 'hihat', 44: 'hihat', 46: 'hihat',
  41: 'tom', 43: 'tom', 45: 'tom', 47: 'tom', 48: 'tom', 50: 'tom',
  49: 'cymbal', 51: 'cymbal', 52: 'cymbal', 53: 'cymbal', 55: 'cymbal', 57: 'cymbal', 59: 'cymbal'
};
const GM_NAMES = {
  35: 'バスドラム（低）', 36: 'バスドラム', 37: 'サイドスティック', 38: 'スネア', 39: 'ハンドクラップ',
  40: 'スネア（エレクトリック）', 41: 'フロアタム（低）', 42: 'ハイハット（クローズ）', 43: 'フロアタム（高）',
  44: 'ハイハット（ペダル）', 45: 'タム（低）', 46: 'ハイハット（オープン）', 47: 'タム（中低）', 48: 'タム（中高）',
  49: 'クラッシュ1', 50: 'タム（高）', 51: 'ライド1', 52: 'チャイナ', 53: 'ライドのカップ', 55: 'スプラッシュ',
  57: 'クラッシュ2', 59: 'ライド2'
};
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/* 中央ド（60）を C4 とする表記 */
const noteLabel = n => NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 1);

const DRILLS = [
  {id: '8beat', name: '8ビート', desc: 'HH 8分 / SD 2・4拍 / BD 1・3拍', sub: 2},
  {id: '16hh', name: '16分ハイハット', desc: '片手16分の均一さ', sub: 4},
  {id: 'four', name: '4つ打ち', desc: 'BD 4分 / HH 裏拍', sub: 2},
  {id: 'shuffle', name: 'シャッフル', desc: '3連の1つ目と3つ目で跳ねる', sub: 3},
  {id: 'free', name: '自由に叩く', desc: 'グリッドだけ決めて好きなフレーズで', sub: 4}
];
const SUBS = [
  {v: 1, name: '4分音符'}, {v: 2, name: '8分音符'}, {v: 3, name: '3連符'}, {v: 4, name: '16分音符'}
];
const BPM_MIN = 40, BPM_MAX = 240, LAT_MIN = -200, LAT_MAX = 400;
const EPS = 1e-9;

/* ---- MIDI ---- */
function parseMidi(data) {
  if (!data || typeof data.length !== 'number' || data.length < 1) return null;
  const status = data[0];
  if (!(status >= 0x80 && status <= 0xEF)) return null;
  const type = status & 0xF0, ch = (status & 0x0F) + 1;
  if ((type === 0x90 || type === 0x80) && data.length >= 3) {
    const note = data[1] & 0x7F, vel = data[2] & 0x7F;
    if (type === 0x90 && vel > 0) return {type: 'on', note, vel, ch};
    return {type: 'off', note, vel, ch};
  }
  return null;
}
/* overrides: {"38":"snare","26":"ignore"} のような上書き。無ければ GM の既定 */
function noteToInst(note, overrides) {
  const k = String(note);
  if (overrides && Object.prototype.hasOwnProperty.call(overrides, k)) {
    const v = overrides[k];
    return v === 'ignore' ? null : (DRUM_IDS.includes(v) ? v : null);
  }
  return GM_DRUMS[note] || null;
}
function normalizeMap(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const k of Object.keys(v)) {
    const n = Number(k);
    if (!Number.isInteger(n) || n < 0 || n > 127 || String(n) !== k) continue;
    if (v[k] === 'ignore' || DRUM_IDS.includes(v[k])) out[k] = v[k];
  }
  return out;
}
/* 楽器ごとに、いま割り当てられているノート番号の一覧 */
function notesFor(inst, overrides) {
  const out = [];
  for (let n = 0; n < 128; n++) if (noteToInst(n, overrides) === inst) out.push(n);
  return out;
}

/* ---- テンポの地図（テンポが途中で変わっても拍⇔時刻を行き来できる） ---- */
function makeTempoMap(t0, changes) {
  if (!Number.isFinite(t0)) throw new Error('t0');
  const list = (changes || []).filter(c => c && Number.isFinite(c.beat) && Number.isFinite(c.bpm) && c.bpm >= 10 && c.bpm <= 1000)
    .slice().sort((a, b) => a.beat - b.beat);
  if (!list.length || list[0].beat !== 0) throw new Error('最初のテンポは拍0から');
  const segs = [];
  list.forEach((c, i) => {
    if (i && c.beat === list[i - 1].beat) { segs[segs.length - 1].bpm = c.bpm; return; }
    const prev = segs[segs.length - 1];
    const time = prev ? prev.time + (c.beat - prev.beat) * 60 / prev.bpm : t0;
    segs.push({beat: c.beat, bpm: c.bpm, time});
  });
  return {t0, segs};
}
function segAtTime(map, t) {
  const s = map.segs;
  let i = s.length - 1;
  while (i > 0 && s[i].time > t) i--;
  return s[i];
}
function segAtBeat(map, b) {
  const s = map.segs;
  let i = s.length - 1;
  while (i > 0 && s[i].beat > b) i--;
  return s[i];
}
const timeToBeat = (map, t) => { const s = segAtTime(map, t); return s.beat + (t - s.time) * s.bpm / 60; };
const beatToTime = (map, b) => { const s = segAtBeat(map, b); return s.time + (b - s.beat) * 60 / s.bpm; };
const bpmAt = (map, b) => segAtBeat(map, b).bpm;

/* だんだん速くする練習：startBeat から everyBeats 拍ごとに step BPM ずつ上げる */
function rampMap(t0, bpm, o) {
  o = o || {};
  const changes = [{beat: 0, bpm}];
  const step = o.step || 0, every = o.everyBeats || 16, start = o.startBeat || 0;
  const maxBpm = o.maxBpm || BPM_MAX, until = Number.isFinite(o.untilBeat) ? o.untilBeat : start + every * 64;
  if (step) {
    for (let k = 1, b = start + every; b < until; k++, b += every) {
      const v = Math.min(maxBpm, Math.max(BPM_MIN, bpm + step * k));
      changes.push({beat: b, bpm: v});
      if (v === maxBpm || v === BPM_MIN) break;
    }
  }
  return makeTempoMap(t0, changes);
}
/* 計測の終わり：startBeat から durSec 秒たった位置を、小節の頭まで切り上げる */
function computeEndBeat(map, startBeat, durSec, beatsPerBar) {
  const bpb = beatsPerBar || 4;
  const tEnd = beatToTime(map, startBeat) + Math.max(0, durSec);
  const span = timeToBeat(map, tEnd) - startBeat;
  return startBeat + Math.max(1, Math.ceil(span / bpb - EPS)) * bpb;
}

/* ---- グリッドとズレ ---- */
/* 時刻 t にいちばん近いグリッド（1拍を sub 分割）。ちょうど真ん中のときは前のグリッドにつける（＝もたり側） */
function nearestGrid(map, t, sub) {
  sub = sub > 0 ? sub : 1;
  const b = timeToBeat(map, t);
  const k = Math.floor(b * sub + EPS);
  const tLo = beatToTime(map, k / sub), tHi = beatToTime(map, (k + 1) / sub);
  const useLo = (t - tLo) <= (tHi - t) + EPS;
  const idx = useLo ? k : k + 1;
  const tGrid = useLo ? tLo : tHi;
  const gridMs = useLo ? (tHi - tLo) * 1000 : (beatToTime(map, (k + 2) / sub) - tHi) * 1000;
  const offsetMs = (t - tGrid) * 1000;
  return {index: idx, beat: idx / sub, time: tGrid, offsetMs, gridMs, ratio: offsetMs / gridMs};
}
/* 打点1つを判定する。latencyMs だけ早めた時刻で測る */
function classifyHit(map, tRaw, o) {
  o = o || {};
  if (!Number.isFinite(tRaw)) return {valid: false, reason: 'bad-time', offsetMs: NaN, beat: NaN};
  const lat = Number.isFinite(o.latencyMs) ? o.latencyMs : 0;
  const t = tRaw - lat / 1000;
  const g = nearestGrid(map, t, o.sub || 1);
  const maxRatio = Number.isFinite(o.maxRatio) ? o.maxRatio : 0.4;
  const startBeat = Number.isFinite(o.startBeat) ? o.startBeat : -Infinity;
  const endBeat = Number.isFinite(o.endBeat) ? o.endBeat : Infinity;
  let reason = '';
  if (g.beat < startBeat - EPS) reason = 'count-in';
  else if (g.beat > endBeat + EPS) reason = 'after-end';
  else if (Math.abs(g.ratio) > maxRatio + EPS) reason = 'between';
  return Object.assign(g, {valid: !reason, reason, t});
}

/* ---- 集計 ---- */
function stats(values) {
  const a = (values || []).filter(Number.isFinite);
  const n = a.length;
  if (!n) return {n: 0, mean: 0, sd: 0, median: 0, min: 0, max: 0};
  const mean = a.reduce((s, v) => s + v, 0) / n;
  const sd = n > 1 ? Math.sqrt(a.reduce((s, v) => s + (v - mean) * (v - mean), 0) / (n - 1)) : 0;
  const sorted = a.slice().sort((x, y) => x - y);
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  return {n, mean, sd, median, min: sorted[0], max: sorted[n - 1]};
}
const isOnBeat = b => Math.abs(b - Math.round(b)) < 1e-6;
const short = s => ({n: s.n, mean: s.mean});

/* hits: [{inst, offsetMs, beat, valid}] */
function summarize(hits, o) {
  o = o || {};
  const valid = (hits || []).filter(h => h && h.valid && Number.isFinite(h.offsetMs) && INST_IDS.includes(h.inst));
  const startBeat = Number.isFinite(o.startBeat) ? o.startBeat : 0;
  const endBeat = Number.isFinite(o.endBeat) ? o.endBeat : (valid.length ? Math.max.apply(null, valid.map(h => h.beat)) : 0);
  const mid = (startBeat + endBeat) / 2;
  const insts = {}, order = [];
  for (const id of INST_IDS) {
    const hs = valid.filter(h => h.inst === id);
    if (!hs.length) continue;
    order.push(id);
    const s = stats(hs.map(h => h.offsetMs));
    s.on = short(stats(hs.filter(h => isOnBeat(h.beat)).map(h => h.offsetMs)));
    s.off = short(stats(hs.filter(h => !isOnBeat(h.beat)).map(h => h.offsetMs)));
    s.first = short(stats(hs.filter(h => h.beat < mid).map(h => h.offsetMs)));
    s.second = short(stats(hs.filter(h => h.beat >= mid).map(h => h.offsetMs)));
    insts[id] = s;
  }
  return {insts, order, all: stats(valid.map(h => h.offsetMs)), valid: valid.length, invalid: (hits || []).length - valid.length};
}

const LEAN_MS = 5;      // 平均がこれ以上ずれていれば「走り」「もたり」と書く（このツールの目安）
const SPREAD_OK = 8, SPREAD_WIDE = 15;
function lean(mean) { return mean <= -LEAN_MS ? 'early' : mean >= LEAN_MS ? 'late' : 'even'; }
function leanJa(mean) { const l = lean(mean); return l === 'early' ? '走り気味' : l === 'late' ? 'もたり気味' : 'ほぼ拍どおり'; }
function spreadJa(sd) { return sd <= SPREAD_OK ? 'まとまっている' : sd <= SPREAD_WIDE ? 'ややばらつく' : 'ばらつきが大きい'; }

function fmtMs(v, digits) {
  if (!Number.isFinite(v)) return '–';
  const r = digits ? Math.round(Math.abs(v) * 10) / 10 : Math.round(Math.abs(v));
  if (r === 0) return '±0ms';
  return (v > 0 ? '+' : '−') + r + 'ms';
}

function worst(sum, min) {
  let best = null;
  for (const id of sum.order) {
    const s = sum.insts[id];
    if (s.n < (min || 4)) continue;
    if (!best || Math.abs(s.mean) > Math.abs(sum.insts[best].mean)) best = id;
  }
  return best;
}
function headline(sum) {
  if (!sum || !sum.valid) return '判定できる打点がありませんでした';
  const w = worst(sum, 4);
  if (!w) return `打点 ${sum.valid}個。楽器ごとの傾向を見るには、もう少し長く叩いてください`;
  const s = sum.insts[w];
  if (lean(s.mean) === 'even') return `どの楽器も平均 ±${LEAN_MS}ms 以内に収まっています`;
  return `${instName(w)}が平均 ${fmtMs(s.mean)} ${s.mean < 0 ? '走って' : 'もたって'}います`;
}
function leadLine(sum) {
  if (!sum || !sum.valid) return '';
  return sum.order.map(id => `${instName(id)}は${leanJa(sum.insts[id].mean)}`).join('、') + '。';
}
/* 次の練習の提案（目安）。最大3つ */
function tips(sum, ctx) {
  ctx = ctx || {};
  const out = [];
  if (!sum || !sum.valid) return out;
  const w = worst(sum, 4);
  const bpm = ctx.bpm || 90;
  if (w && lean(sum.insts[w].mean) !== 'even') {
    const s = sum.insts[w], slow = Math.max(BPM_MIN, Math.round((bpm - 12) / 2) * 2);
    out.push(s.mean > 0
      ? {title: `${instName(w)}だけを ${slow} BPM で2分`, body: `平均 ${fmtMs(s.mean)} のもたり。テンポを落とし、${instName(w)}だけでクリックに重ねる練習から。平均が ±${LEAN_MS}ms 以内になったら元のテンポへ戻す、を目安に。`}
      : {title: `${instName(w)}は「待つ」意識で`, body: `平均 ${fmtMs(s.mean)} の走り。クリックを聞き切ってから叩くつもりで、${slow} BPM 前後で確かめてみてください。`});
  }
  let wide = null;
  for (const id of sum.order) { const s = sum.insts[id]; if (s.n >= 6 && s.sd > SPREAD_WIDE && (!wide || s.sd > sum.insts[wide].sd)) wide = id; }
  if (wide) out.push({title: `${instName(wide)}のばらつきを小さく`, body: `ばらつき（標準偏差）が ±${Math.round(sum.insts[wide].sd)}ms。平均よりも先に、毎回同じ位置で鳴らすことを優先すると、平均のズレも読みやすくなります。`});
  for (const id of sum.order) {
    const s = sum.insts[id];
    if (out.length >= 3) break;
    if (s.first.n >= 4 && s.second.n >= 4 && Math.abs(s.second.mean - s.first.mean) >= 6) {
      const faster = s.second.mean < s.first.mean;
      out.push({title: `${instName(id)}は後半ほど${faster ? '走る' : 'もたる'}`, body: `前半 ${fmtMs(s.first.mean)} → 後半 ${fmtMs(s.second.mean)}。疲れや気持ちの焦りが出ていないか、計測時間を延ばして確かめてみてください。`});
      break;
    }
  }
  for (const id of sum.order) {
    const s = sum.insts[id];
    if (out.length >= 3) break;
    if (s.on.n >= 4 && s.off.n >= 4 && Math.abs(s.off.mean - s.on.mean) >= 6) {
      out.push({title: `${instName(id)}の裏拍は${s.off.mean < s.on.mean ? '早め' : '遅め'}`, body: `表拍 ${fmtMs(s.on.mean)}・裏拍 ${fmtMs(s.off.mean)}。裏拍だけのクリックを鳴らして合わせると、差が分かりやすくなります。`});
      break;
    }
  }
  if (!out.length) out.push({title: 'テンポを上げて試す', body: `どの楽器も平均 ±${LEAN_MS}ms 以内でした。テンポを8ほど上げるか、細かいグリッドで同じように測ってみてください。`});
  return out.slice(0, 3);
}

/* ---- 遅れの補正（キャリブレーション） ----
   補正なしで測ったズレの列から、真ん中あたりの値を「遅れ」とみなす。最初の数打は捨てる */
function calibrate(offsets, o) {
  o = o || {};
  const discard = Number.isFinite(o.discard) ? o.discard : 4;
  const min = Number.isFinite(o.min) ? o.min : 8;
  const maxSpread = Number.isFinite(o.maxSpread) ? o.maxSpread : 30;
  const a = (offsets || []).filter(Number.isFinite).slice(discard);
  if (a.length < min) return {ok: false, reason: 'few', n: a.length};
  const med = stats(a).median;
  const mad = stats(a.map(v => Math.abs(v - med))).median;
  const lim = Math.max(15, 3 * 1.4826 * mad);
  const kept = a.filter(v => Math.abs(v - med) <= lim);
  const s = stats(kept);
  const latencyMs = Math.round(s.median * 10) / 10;
  if (latencyMs < LAT_MIN || latencyMs > LAT_MAX) return {ok: false, reason: 'range', n: kept.length, latencyMs, spread: s.sd};
  if (s.sd > maxSpread) return {ok: false, reason: 'spread', n: kept.length, latencyMs, spread: s.sd};
  return {ok: true, n: kept.length, latencyMs, spread: s.sd};
}

/* ---- メトロノームの予約（先読み） ----
   pull(until) を呼ぶたびに、まだ予約していない until より前のクリックを返す */
function makeScheduler(map, o) {
  o = o || {};
  const sub = o.sub || 1, bpb = o.beatsPerBar || 4;
  const endBeat = Number.isFinite(o.endBeat) ? o.endBeat : Infinity;
  let i = Math.ceil((o.fromBeat || 0) * sub - EPS);
  return {
    pull(until) {
      const out = [];
      for (;;) {
        const beat = i / sub;
        if (beat > endBeat + EPS) break;
        const time = beatToTime(map, beat);
        if (time >= until) break;
        const kind = i % (sub * bpb) === 0 ? 'bar' : i % sub === 0 ? 'beat' : 'sub';
        if (kind !== 'sub' || o.clickSub) out.push({beat, time, kind, index: i});
        i++;
      }
      return out;
    },
    get next() { return i / sub; }
  };
}

/* performance.now() の時刻（ms）を AudioContext の時刻（秒）に直す */
function perfToCtx(perfMs, anchor) {
  return anchor.contextTime + (perfMs - anchor.performanceTime) / 1000;
}
/* 2つの時計の差を見張る。AudioContext.currentTime は処理の区切りごとにしか進まないため、
   直近 windowMs の間で「差がいちばん大きかった値」を本当の差とみなす */
function makeClock(windowMs) {
  const win = windowMs || 2000;
  let samples = [];
  return {
    reset() { samples = []; },
    sample(ctxSec, perfMs) {
      if (!Number.isFinite(ctxSec) || !Number.isFinite(perfMs)) return;
      samples.push([perfMs, ctxSec - perfMs / 1000]);
      const cut = perfMs - win;
      while (samples.length > 1 && samples[0][0] < cut) samples.shift();
      if (samples.length > 500) samples.shift();
    },
    get offset() {
      if (!samples.length) return null;
      let m = -Infinity;
      for (const s of samples) if (s[1] > m) m = s[1];
      return m;
    },
    toCtx(perfMs) { const o = this.offset; return o === null ? NaN : perfMs / 1000 + o; }
  };
}

/* ---- 保存値の読み直し（壊れていたら既定値） ---- */
const DEFAULTS = {
  src: 'key', bpm: 96, drill: '8beat', sub: 2, dur: 60, ramp: 0, clickSub: false, vol: 0.7, sens: 2,
  lat: {midi: 0, mic: 0, key: 0}, latSet: {midi: false, mic: false, key: false}, map: {}
};
const SRCS = ['midi', 'mic', 'key'];
const DURS = [30, 60, 120, 180];
const RAMPS = [0, 2, 4];
function clampNum(v, lo, hi, d) { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; }
function normalizeSettings(v) {
  const d = JSON.parse(JSON.stringify(DEFAULTS));
  if (!v || typeof v !== 'object' || Array.isArray(v)) return d;
  if (SRCS.includes(v.src)) d.src = v.src;
  d.bpm = Math.round(clampNum(v.bpm, BPM_MIN, BPM_MAX, d.bpm));
  if (DRILLS.some(x => x.id === v.drill)) d.drill = v.drill;
  if (SUBS.some(x => x.v === v.sub)) d.sub = v.sub;
  if (DURS.includes(v.dur)) d.dur = v.dur;
  if (RAMPS.includes(v.ramp)) d.ramp = v.ramp;
  d.clickSub = v.clickSub === true;
  d.vol = clampNum(v.vol, 0, 1, d.vol);
  d.sens = Math.round(clampNum(v.sens, 1, 3, d.sens));
  if (v.lat && typeof v.lat === 'object') for (const s of SRCS) d.lat[s] = Math.round(clampNum(v.lat[s], LAT_MIN, LAT_MAX, 0) * 10) / 10;
  if (v.latSet && typeof v.latSet === 'object') for (const s of SRCS) d.latSet[s] = v.latSet[s] === true;
  d.map = normalizeMap(v.map);
  return d;
}
const HIST_MAX = 20;
function normalizeHistory(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const e of v) {
    if (!e || typeof e !== 'object') continue;
    if (typeof e.d !== 'string' || !Number.isFinite(Date.parse(e.d))) continue;
    if (!DRILLS.some(x => x.id === e.drill) || !SRCS.includes(e.src)) continue;
    const bpm = Number(e.bpm), n = Number(e.n);
    if (!Number.isFinite(bpm) || bpm < BPM_MIN || bpm > BPM_MAX || !Number.isInteger(n) || n < 0) continue;
    const per = {};
    if (e.per && typeof e.per === 'object') {
      for (const id of INST_IDS) {
        const p = e.per[id];
        if (p && Number.isFinite(p.mean) && Number.isFinite(p.sd) && Number.isInteger(p.n) && p.n > 0) per[id] = {n: p.n, mean: p.mean, sd: p.sd};
      }
    }
    /* bpmEnd は古い保存値に無いことがあるので、無ければ bpm。あるなら bpm と同じ範囲の数値だけを受け取る */
    let bpmEnd = bpm;
    if (e.bpmEnd !== undefined && e.bpmEnd !== null) {
      bpmEnd = Number(e.bpmEnd);
      if (!Number.isFinite(bpmEnd) || bpmEnd < BPM_MIN || bpmEnd > BPM_MAX) continue;
    }
    out.push({d: e.d, drill: e.drill, src: e.src, bpm, bpmEnd, sub: SUBS.some(x => x.v === e.sub) ? e.sub : 2, n, per});
    if (out.length >= HIST_MAX) break;
  }
  return out;
}
const LAST_MAX_HITS = 4000;
/* 前回の計測が取りうる最長の拍数。いちばん長い計測（DURS の最大秒数）を最速の BPM_MAX で叩き、
   小節の切り上げ（＋1小節）を足した値の 2 倍を上限にする。180秒 × 240BPM なら 724 拍 → 1448 拍。
   グリッドの細かさ（16分＝1拍4つ）は拍数を増やさないが、目盛りの数は最大でこの 4 倍に収まる */
const LAST_MAX_SPAN = (Math.ceil(Math.max(...DURS) * BPM_MAX / 60) + 4) * 2;
/* 前回の計測：打点は [楽器番号, 拍位置, ズレms] の配列で軽く持つ */
function normalizeLast(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const meta = normalizeHistory([v.meta])[0];
  if (!meta || !Array.isArray(v.hits)) return null;
  const startBeat = Number(v.startBeat), endBeat = Number(v.endBeat);
  if (!Number.isFinite(startBeat) || !Number.isFinite(endBeat) || endBeat < startBeat) return null;
  if (endBeat - startBeat > LAST_MAX_SPAN) return null;
  const hits = [];
  /* 保存される打点は LAST_MAX_HITS 個までなので、それより長い配列は先頭だけを見る */
  for (const h of v.hits.slice(0, LAST_MAX_HITS)) {
    if (!Array.isArray(h) || h.length < 3) continue;
    const i = h[0], b = h[1], off = h[2];
    if (!Number.isInteger(i) || i < 0 || i >= INST_IDS.length || typeof b !== 'number' || typeof off !== 'number' || !Number.isFinite(b) || !Number.isFinite(off)) continue;
    hits.push({inst: INST_IDS[i], beat: b, offsetMs: off, valid: true});
    if (hits.length >= LAST_MAX_HITS) break;
  }
  return {meta, startBeat, endBeat, hits};
}
function packLast(meta, hits, startBeat, endBeat) {
  return {
    meta, startBeat, endBeat,
    hits: hits.filter(h => h.valid).slice(0, LAST_MAX_HITS)
      .map(h => [INST_IDS.indexOf(h.inst), Math.round(h.beat * 1000) / 1000, Math.round(h.offsetMs * 10) / 10])
  };
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

const api = {
  INSTRUMENTS, INST_IDS, DRUM_IDS, instName, GM_DRUMS, GM_NAMES, noteLabel, DRILLS, SUBS, DURS, RAMPS, SRCS,
  BPM_MIN, BPM_MAX, LAT_MIN, LAT_MAX, LEAN_MS, DEFAULTS, HIST_MAX, LAST_MAX_HITS, LAST_MAX_SPAN,
  parseMidi, noteToInst, normalizeMap, notesFor,
  makeTempoMap, timeToBeat, beatToTime, bpmAt, rampMap, computeEndBeat,
  nearestGrid, classifyHit, stats, summarize, lean, leanJa, spreadJa, fmtMs, headline, leadLine, tips,
  calibrate, makeScheduler, perfToCtx, makeClock,
  normalizeSettings, normalizeHistory, normalizeLast, packLast, esc
};
if (typeof module === 'object' && module.exports) module.exports = api;
else root.HashiriTiming = api;
})(typeof window !== 'undefined' ? window : globalThis);
