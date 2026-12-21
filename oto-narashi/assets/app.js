(() => {
'use strict';
/* 画面の操作。測る計算は loudness.js（window.Loudness）、重い部分は worker.js で行う。
   選んだファイルと測った結果は保存しない。目標・ピークの上限・モノラルの扱いだけを localStorage に保存する */
const L = window.Loudness;
const $ = (s) => document.querySelector(s);
const KEY = 'oto-narashi:v1';
const TARGETS = ['-16', '-14', '-23', '-24', 'median', 'custom'];
const DEFAULTS = { target: '-16', custom: -16, ceiling: -1, monoAsStereo: false };
/* 音に戻すときのサンプリング周波数。BS.1770 の係数表とトゥルーピークの 4 倍補間はどちらも 48kHz を前提にしている */
const FS = 48000;
/* 測る前に確かめる長さ（秒）。48kHz・ステレオで約 1.6GB を音に戻すことになり、端末によってはタブが落ちる */
const LONG_SEC = 70 * 60;
const MAX_BYTES = 2 * 1024 * 1024 * 1024;
const SVGNS = 'http://www.w3.org/2000/svg';

document.documentElement.classList.add('js');

function sanitize(v) {
  const o = Object.assign({}, DEFAULTS);
  if (!v || typeof v !== 'object') return o;
  if (TARGETS.includes(v.target)) o.target = v.target;
  if (typeof v.custom === 'number' && Number.isFinite(v.custom)) o.custom = Math.min(-5, Math.max(-40, v.custom));
  if (v.ceiling === -1 || v.ceiling === -2) o.ceiling = v.ceiling;
  if (typeof v.monoAsStereo === 'boolean') o.monoAsStereo = v.monoAsStereo;
  return o;
}
function load() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { v = null; }
  return sanitize(v);
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* 保存できなくても使える */ }
}
let st = load();

/* ---------- 1 チャンネルずつの解析（Worker が使えなければこのスレッドで） ---------- */
let worker = null;
let workerBroken = false;
let jobSeq = 0;
const jobs = new Map();

function workerFailed() {
  workerBroken = true;
  if (worker) { worker.terminate(); worker = null; }
  const pending = Array.from(jobs.values());
  jobs.clear();
  pending.forEach((j) => j.local());
}
function getWorker() {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker('assets/worker.js');
  } catch (e) {
    workerBroken = true;
    return null;
  }
  worker.onmessage = (e) => {
    const d = e.data || {};
    const j = jobs.get(d.id);
    if (!j) return;
    jobs.delete(d.id);
    if (d.error) j.reject(new Error(d.error)); else j.resolve(d.result);
  };
  worker.onerror = (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); workerFailed(); };
  return worker;
}
/* ab: AudioBuffer、ch: チャンネルの番号。Worker には複製を渡し（渡した複製は向こうへ移る）、
   Worker が使えなくなったら元の AudioBuffer の値をこのスレッドで読む */
function analyze(ab, ch) {
  return new Promise((resolve, reject) => {
    const local = () => setTimeout(() => {
      try { resolve(L.analyzeChannel(ab.getChannelData(ch), ab.sampleRate)); } catch (e) { reject(e); }
    }, 0);
    const w = getWorker();
    if (!w) { local(); return; }
    const id = ++jobSeq;
    jobs.set(id, { resolve: resolve, reject: reject, local: local });
    const copy = ab.getChannelData(ch).slice();
    try { w.postMessage({ id: id, data: copy, fs: ab.sampleRate }, [copy.buffer]); } catch (e) { jobs.delete(id); local(); }
  });
}

/* ---------- ファイルを音に戻す ---------- */
function decode(buf) {
  const ctx = new OfflineAudioContext(1, 1, FS);
  return new Promise((resolve, reject) => {
    // 古い Safari はコールバックの形だけを持つので、両方の形で受ける
    const p = ctx.decodeAudioData(buf, resolve, reject);
    if (p && typeof p.then === 'function') p.then(resolve, reject);
  });
}
/* 長さだけを先に読む（読めなければ NaN。そのまま測りに進む） */
function probeDuration(file) {
  return new Promise((resolve) => {
    const media = document.createElement(/^video\//.test(file.type) ? 'video' : 'audio');
    const url = URL.createObjectURL(file);
    let done = false;
    const fin = (v) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      media.removeAttribute('src');
      try { media.load(); } catch (e) { /* 片付けに失敗しても構わない */ }
      resolve(Number.isFinite(v) && v > 0 ? v : NaN);
    };
    media.preload = 'metadata';
    media.muted = true;
    media.onloadedmetadata = () => fin(media.duration);
    media.onerror = () => fin(NaN);
    setTimeout(() => fin(NaN), 8000);
    media.src = url;
  });
}

/* ---------- 一覧 ---------- */
let rows = [];
let rowSeq = 0;
let running = false;

function addFiles(list) {
  const files = Array.from(list || []);
  if (!files.length) return;
  files.forEach((f) => rows.push({ id: ++rowSeq, file: f, name: f.name, size: f.size, status: 'wait', chans: null, fs: FS, result: null, error: '', note: '', open: false, force: false }));
  setMsg($('#fileMsg'), files.length + ' 本を一覧に足しました。上から順に測ります。', false);
  render();
  run();
}

async function measureRow(r) {
  if (r.size > MAX_BYTES) throw new Error('2GB を超えるファイルは読めません。音声だけを書き出してから選んでください。');
  if (!r.force) {
    r.status = 'probe'; render();
    const d = await probeDuration(r.file);
    if (d > LONG_SEC) { r.status = 'long'; r.note = L.fmtTime(d); return; }
  }
  r.status = 'decode'; render();
  let ab;
  try {
    ab = await decode(await r.file.arrayBuffer());
  } catch (e) {
    throw new Error('この形式はブラウザで読めませんでした。WAV・MP3・M4A などに書き出すか、別のブラウザで試してください。', { cause: e });
  }
  const chans = [];
  for (let c = 0; c < ab.numberOfChannels; c++) {
    r.status = 'measure'; r.note = ab.numberOfChannels > 1 ? (c + 1) + '/' + ab.numberOfChannels : ''; render();
    chans.push(await analyze(ab, c));
  }
  r.chans = chans;
  r.fs = ab.sampleRate;
  r.result = L.combine(chans, r.fs, { monoAsStereo: st.monoAsStereo });
  r.status = 'done'; r.note = '';
}

async function run() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const r = rows.find((x) => x.status === 'wait');
      if (!r) break;
      try {
        await measureRow(r);
      } catch (e) {
        r.status = 'error';
        r.error = (e && e.message) || '測れませんでした';
      }
      r.file = r.status === 'long' ? r.file : null;  // 測り終えたファイルの参照は手放す
      render();
    }
  } finally {
    running = false;
  }
  const done = rows.filter((x) => x.status === 'done').length;
  if (rows.length) setMsg($('#fileMsg'), done + ' 本を測りました。', false);
  render();  // 測っている間は押せなかった「一覧を空にする」を戻す
}

function recombine() {
  rows.forEach((r) => { if (r.chans) r.result = L.combine(r.chans, r.fs, { monoAsStereo: st.monoAsStereo }); });
}

/* ---------- 目標 ---------- */
function targetValue() {
  if (st.target === 'median') return L.summarize(doneResults()).median;
  if (st.target === 'custom') return st.custom;
  return Number(st.target);
}
const doneResults = () => rows.filter((r) => r.status === 'done' && r.result).map((r) => r.result);

/* ---------- 表示 ---------- */
function setMsg(box, text, warn) {
  box.textContent = text;
  box.classList.toggle('is-warn', !!warn);
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function svg(tag, attrs, text) {
  const e = document.createElementNS(SVGNS, tag);
  Object.keys(attrs || {}).forEach((k) => e.setAttribute(k, attrs[k]));
  if (text !== undefined) e.textContent = text;
  return e;
}
const fmt = L.fmt;
function fmtSize(n) {
  if (n >= 1024 * 1024 * 1024) return (n / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
  return Math.max(1, Math.round(n / 1024)) + ' KB';
}

function render() {
  const target = targetValue();
  const ceiling = st.ceiling;
  const results = doneResults();
  const sum = L.summarize(results);
  $('#goalNow').textContent = Number.isFinite(target) ? fmt(target) + ' LUFS' : '—（測ったファイルがまだありません）';
  $('#clearAll').disabled = !rows.length || running;
  $('#emptyMsg').hidden = rows.length > 0;
  $('#tableWrap').hidden = !rows.length;
  $('#copyRow').hidden = !rows.some((r) => r.status === 'done' || r.status === 'error');
  $('#kCount').textContent = String(sum.count);
  $('#kMedian').textContent = sum.count ? fmt(sum.median) + ' LUFS' : '—';
  $('#kSpread').textContent = sum.count > 1 ? fmt(sum.spread) + ' LU' : '—';
  $('#kRange').textContent = sum.count > 1 ? fmt(sum.min) + ' 〜 ' + fmt(sum.max) : '';
  const overCount = results.filter((r) => { const p = L.plan(r, target, ceiling); return p && p.over; }).length;
  $('#kOver').textContent = sum.count && Number.isFinite(target) ? overCount + ' 本' : '—';
  $('#kOver').classList.toggle('is-warn', overCount > 0);

  const tb = $('#rows');
  tb.textContent = '';
  rows.forEach((r, i) => {
    const tr = el('tr');
    tr.appendChild(el('td', 'n', String(i + 1)));
    const name = el('td', 'name', r.name);
    name.appendChild(el('small', '', fmtSize(r.size) + (r.result ? '・' + chLabel(r.result.channels) : '')));
    tr.appendChild(name);
    const res = r.result;
    const p = res ? L.plan(res, target, ceiling) : null;
    tr.appendChild(el('td', 'n', res ? L.fmtTime(res.duration) : ''));
    tr.appendChild(el('td', 'n big', res ? fmt(res.integrated) : ''));
    tr.appendChild(el('td', 'n', res ? fmt(res.truePeak) : ''));
    tr.appendChild(el('td', 'n big' + (p && p.gain > 0.05 ? ' plus' : ''), p ? fmt(p.gain, true) : ''));
    tr.appendChild(el('td', 'n' + (p && p.over ? ' over' : ''), p ? fmt(p.peakAfter, p.peakAfter > 0) : ''));
    tr.appendChild(stateCell(r, p, ceiling));
    tb.appendChild(tr);
    if (r.open && res) tb.appendChild(detailRow(r, target));
  });
  renderSpread(rows, target, ceiling);
}

const chLabel = (n) => (n === 1 ? 'モノラル' : n === 2 ? 'ステレオ' : n === 6 ? '5.1ch' : n + 'ch');

function stateCell(r, p, ceiling) {
  const td = el('td', 'state');
  const tag = (cls, text) => td.appendChild(el('span', 'tag ' + cls, text));
  if (r.status === 'wait') tag('wait', '待ち');
  else if (r.status === 'probe') tag('wait', '長さを確かめています');
  else if (r.status === 'decode') tag('wait', '読み込み中');
  else if (r.status === 'measure') tag('wait', '測っています' + (r.note ? '（' + r.note + '）' : ''));
  else if (r.status === 'error') { tag('warn', '測れませんでした'); td.appendChild(el('div', 'over-text', r.error)); }
  else if (r.status === 'long') {
    tag('warn', '長いファイル（' + r.note + '）');
    td.appendChild(el('div', '', '音に戻すとメモリを多く使い、ブラウザが止まることがあります。'));
    const b = el('button', 'sec tiny', 'それでも測る');
    b.type = 'button';
    b.addEventListener('click', () => { r.force = true; r.status = 'wait'; render(); run(); });
    td.appendChild(b);
  } else if (r.status === 'done') {
    const res = r.result;
    if (res.tooShort) tag('warn', '短すぎます（0.4 秒未満）');
    else if (!Number.isFinite(res.integrated)) tag('warn', 'ほぼ無音です');
    else if (p && p.over) {
      tag('warn', 'ピークが ' + fmt(ceiling) + ' dBTP を超える');
      td.appendChild(el('div', 'over-text', 'リミッターなしで上げられるのは ' + fmt(p.headroom, true) + ' dB まで'));
    } else tag('ok', 'そろえられます');
    if (res.samplePeak > -0.1) td.appendChild(el('div', 'over-text', '元のファイルの音が 0 dBFS に届いています（割れているおそれ）'));
    if (Number.isFinite(res.integrated)) {
      const b = el('button', 'sec tiny', r.open ? '推移を閉じる' : '推移を見る');
      b.type = 'button';
      b.setAttribute('aria-expanded', r.open ? 'true' : 'false');
      b.dataset.toggle = String(r.id);
      b.addEventListener('click', () => {
        r.open = !r.open;
        render();
        // 表を描き直すとボタンも作り直されるので、キーボードで操作していた人のフォーカスを戻す
        const again = document.querySelector('button[data-toggle="' + r.id + '"]');
        if (again) again.focus();
      });
      td.appendChild(b);
    }
  }
  return td;
}

function detailRow(r, target) {
  const res = r.result;
  const tr = el('tr', 'detail');
  const td = el('td');
  td.colSpan = 8;
  const dl = el('dl', 'facts');
  [['ラウドネスレンジ', fmt(res.lra) + ' LU'], ['短時間（3 秒）の最大', fmt(res.shortTermMax) + ' LUFS'],
    ['瞬時（0.4 秒）の最大', fmt(res.momentaryMax) + ' LUFS'], ['サンプルピーク', fmt(res.samplePeak) + ' dBFS']].forEach(([k, v]) => {
    const d = el('div');
    d.appendChild(el('dt', '', k));
    d.appendChild(el('dd', '', v));
    dl.appendChild(d);
  });
  td.appendChild(dl);
  td.appendChild(trendChart(res, target, r.name));
  td.appendChild(el('p', 'sub', '線は 1 秒ごとの短時間ラウドネス（3 秒の平均）。青い破線が目標、黒い点線がこのファイルの統合ラウドネスです。'));
  tr.appendChild(td);
  return tr;
}

/* 時間の推移のグラフ（SVG） */
function trendChart(res, target, name) {
  const W = 720, H = 200, padL = 44, padR = 10, padT = 10, padB = 26;
  let pts = res.series.filter(([, v]) => Number.isFinite(v));
  if (pts.length > 900) { const step = Math.ceil(pts.length / 900); pts = pts.filter((_, i) => i % step === 0); }
  const vals = pts.map(([, v]) => v).concat([res.integrated]);
  if (Number.isFinite(target)) vals.push(target);
  let lo = Math.floor((Math.min.apply(null, vals) - 3) / 6) * 6;
  let hi = Math.ceil((Math.max.apply(null, vals) + 3) / 6) * 6;
  lo = Math.max(lo, -72); hi = Math.min(Math.max(hi, lo + 12), 0);
  const dur = Math.max(res.duration, 1);
  const x = (t) => padL + (W - padL - padR) * (t / dur);
  const y = (v) => padT + (H - padT - padB) * (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo));
  const s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'plot', role: 'img',
    'aria-label': name + ' の短時間ラウドネスの推移。統合ラウドネス ' + fmt(res.integrated) + ' LUFS' });
  for (let v = lo; v <= hi; v += 6) {
    s.appendChild(svg('line', { x1: padL, x2: W - padR, y1: y(v), y2: y(v), class: 'ax' }));
    s.appendChild(svg('text', { x: padL - 6, y: y(v) + 4, 'text-anchor': 'end' }, fmt(v)));
  }
  const ticks = niceTimeStep(dur);
  for (let t = 0; t <= dur + 0.01; t += ticks) {
    s.appendChild(svg('text', { x: x(t), y: H - 6, 'text-anchor': t === 0 ? 'start' : 'middle' }, L.fmtTime(t)));
  }
  s.appendChild(svg('line', { x1: padL, x2: W - padR, y1: H - padB, y2: H - padB, class: 'ax-strong' }));
  if (Number.isFinite(target)) {
    s.appendChild(svg('line', { x1: padL, x2: W - padR, y1: y(target), y2: y(target), class: 'goal-line' }));
    s.appendChild(svg('text', { x: W - padR, y: y(target) - 5, 'text-anchor': 'end', class: 't-blue' }, '目標 ' + fmt(target)));
  }
  s.appendChild(svg('line', { x1: padL, x2: W - padR, y1: y(res.integrated), y2: y(res.integrated), class: 'int-line' }));
  if (pts.length > 1) {
    s.appendChild(svg('polyline', { class: 'trace', points: pts.map(([t, v]) => x(t).toFixed(1) + ',' + y(v).toFixed(1)).join(' ') }));
  }
  return s;
}
function niceTimeStep(dur) {
  const steps = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
  for (const step of steps) if (dur / step <= 6) return step;
  return 7200;
}

/* シリーズ全体の並び（横軸が LUFS、1 本 1 点、青い破線が目標） */
function renderSpread(list, target, ceiling) {
  const box = $('#spread');
  box.textContent = '';
  const items = list.map((r, i) => ({ no: i + 1, r: r })).filter((o) => o.r.status === 'done' && Number.isFinite(o.r.result.integrated));
  $('#spreadCard').hidden = items.length === 0;
  if (!items.length) return;
  const vals = items.map((o) => o.r.result.integrated);
  if (Number.isFinite(target)) vals.push(target);
  let lo = Math.floor(Math.min.apply(null, vals) - 2), hi = Math.ceil(Math.max.apply(null, vals) + 2);
  if (hi - lo < 8) { const m = (hi + lo) / 2; lo = Math.floor(m - 4); hi = Math.ceil(m + 4); }
  // 狭い画面で文字が小さくなりすぎないよう、図の幅を表示する幅に合わせる
  const W = Math.max(320, Math.min(720, Math.round(box.clientWidth || 720))), padL = 16, padR = 16, rowH = 18;
  // 近い値の点が重ならないよう、段をずらして置く
  const placed = [];
  const x = (v) => padL + (W - padL - padR) * ((v - lo) / (hi - lo));
  items.sort((a, b) => a.r.result.integrated - b.r.result.integrated).forEach((o) => {
    const px = x(o.r.result.integrated);
    let lane = 0;
    while (placed.some((p) => p.lane === lane && Math.abs(p.x - px) < 22)) lane++;
    placed.push({ x: px, lane: lane, o: o });
  });
  const lanes = Math.max.apply(null, placed.map((p) => p.lane)) + 1;
  const top = 22, H = top + lanes * rowH + 34;
  const sum = L.summarize(items.map((o) => o.r.result));
  const s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'plot', role: 'img',
    'aria-label': 'ファイルごとの統合ラウドネス。' + items.length + ' 本、' + fmt(sum.min) + ' から ' + fmt(sum.max) + ' LUFS まで、中央値 ' + fmt(sum.median) + ' LUFS' });
  s.appendChild(svg('rect', { x: x(sum.min), y: top - 6, width: Math.max(2, x(sum.max) - x(sum.min)), height: lanes * rowH + 8, class: 'band' }));
  const axisY = top + lanes * rowH + 8;
  s.appendChild(svg('line', { x1: padL, x2: W - padR, y1: axisY, y2: axisY, class: 'ax-strong' }));
  const step = hi - lo > 24 ? 6 : hi - lo > 12 ? 3 : 1;
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    s.appendChild(svg('line', { x1: x(v), x2: x(v), y1: axisY, y2: axisY + 5, class: 'ax-strong' }));
    s.appendChild(svg('text', { x: x(v), y: axisY + 18, 'text-anchor': 'middle' }, fmt(v)));
  }
  if (Number.isFinite(target)) {
    s.appendChild(svg('line', { x1: x(target), x2: x(target), y1: 4, y2: axisY, class: 'goal-line' }));
    s.appendChild(svg('text', { x: x(target), y: 12, 'text-anchor': 'middle', class: 't-blue' }, '目標 ' + fmt(target)));
  }
  placed.forEach((p) => {
    const cy = top + p.lane * rowH + rowH / 2;
    const pl = L.plan(p.o.r.result, target, ceiling);
    const g = svg('g');
    g.appendChild(svg('title', {}, 'No.' + p.o.no + ' ' + p.o.r.name + '：' + fmt(p.o.r.result.integrated) + ' LUFS'));
    g.appendChild(svg('circle', { cx: p.x, cy: cy, r: 8, class: 'dot' + (pl && pl.over ? ' is-over' : '') }));
    g.appendChild(svg('text', { x: p.x + 11, y: cy + 4, class: 'dot-no' }, String(p.o.no)));
    s.appendChild(g);
  });
  box.appendChild(s);
}

/* ---------- 操作 ---------- */
function syncControls() {
  document.querySelectorAll('input[name=target]').forEach((r) => { r.checked = r.value === st.target; });
  $('#customBox').hidden = st.target !== 'custom';
  $('#customTarget').value = String(st.custom);
  $('#ceiling').value = String(st.ceiling);
  $('#monoAsStereo').checked = st.monoAsStereo;
}

document.querySelectorAll('input[name=target]').forEach((r) => r.addEventListener('change', () => {
  if (!r.checked) return;
  st.target = r.value; save(); syncControls(); render();
}));
$('#customTarget').addEventListener('input', () => {
  const v = Number($('#customTarget').value);
  if ($('#customTarget').value === '' || !Number.isFinite(v)) return;
  st.custom = Math.min(-5, Math.max(-40, v)); save(); render();
});
$('#ceiling').addEventListener('change', () => {
  st.ceiling = Number($('#ceiling').value) === -2 ? -2 : -1; save(); render();
});
$('#monoAsStereo').addEventListener('change', () => {
  st.monoAsStereo = $('#monoAsStereo').checked; save(); recombine(); render();
});

const input = $('#fileInput');
input.addEventListener('change', () => { addFiles(input.files); input.value = ''; });
const drop = $('#drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('is-over')));
drop.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer) addFiles(e.dataTransfer.files); });
// 置き場所の外に落としたとき、ブラウザがファイルを開いてページを離れないようにする
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

$('#clearAll').addEventListener('click', () => {
  if (running) return;
  rows = [];
  setMsg($('#fileMsg'), '一覧を空にしました。', false);
  $('#copyFallback').hidden = true;
  render();
});

$('#copyText').addEventListener('click', async () => {
  const list = rows.filter((r) => r.status === 'done' || r.status === 'error');
  const text = L.toText(list, targetValue(), st.ceiling);
  const area = $('#copyFallback');
  try {
    await navigator.clipboard.writeText(text);
    setMsg($('#copyMsg'), list.length + ' 本分をコピーしました。', false);
    area.hidden = true;
  } catch (e) {
    area.value = text;
    area.hidden = false;
    area.focus();
    area.select();
    setMsg($('#copyMsg'), 'コピーできなかったので、下の欄を選んでコピーしてください。', true);
  }
});

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => renderSpread(rows, targetValue(), st.ceiling), 150);
});

if (typeof OfflineAudioContext === 'undefined') {
  setMsg($('#fileMsg'), 'このブラウザは音声を読む機能（Web Audio API）に対応していないため、測れません。', true);
  input.disabled = true;
}
syncControls();
render();
})();
