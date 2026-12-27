(() => {
'use strict';
const T = window.HashiriTiming, O = window.HashiriOnset;
const KEY = 'hashiri-motari-v1';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = T.esc;
const VIEWS = ['top', 'setup', 'map', 'calib', 'play', 'result'];
const SRC_NAME = {midi: '電子ドラム・MIDI', mic: 'マイク', key: 'キーボード・画面のボタン'};
const KEYMAP = {};
T.INSTRUMENTS.forEach(i => { if (i.key) KEYMAP[i.key] = i.id; });

/* ---- 保存した状態（壊れた値なら既定値に戻す） ---- */
let S = T.normalizeSettings(null), H = [], L = null;
try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    S = T.normalizeSettings(v.s);
    H = T.normalizeHistory(v.h);
    L = T.normalizeLast(v.last);
  }
} catch (e) { /* 読めないときは既定値のまま */ }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({s: S, h: H, last: L ? T.packLast(L.meta, L.hits, L.startBeat, L.endBeat) : null})); } catch (e) { /* 保存できない環境でも動かす */ }
}

/* ---- できること ---- */
const AC = window.AudioContext || window.webkitAudioContext;
const hasMidi = typeof navigator.requestMIDIAccess === 'function';
const hasMic = !!(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
/* AudioWorklet がないと、マイクは精度の低い予備の方法（ScriptProcessor）で調べる */
const hasWorklet = typeof window.AudioWorkletNode === 'function';
if ((S.src === 'midi' && !hasMidi) || (S.src === 'mic' && !hasMic)) S.src = 'key';
const perfNow = () => (window.performance && performance.now) ? performance.now() : Date.now();
/* イベントの時刻（performance.now と同じ基準のはず。違えば今の時刻を使う） */
const evTime = e => { const p = perfNow(), t = e && e.timeStamp; return (typeof t === 'number' && t > 0 && Math.abs(p - t) < 1000) ? t : p; };

/* ---- 音 ---- */
let ctx = null;
const clock = T.makeClock(2000);
function getCtx() {
  if (!AC) return null;
  if (!ctx) {
    try { ctx = new AC({latencyHint: 'interactive'}); } catch (e) { try { ctx = new AC(); } catch (e2) { return null; } }
  }
  if (ctx.state === 'suspended' && ctx.resume) { try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* 何もしない */ } }
  return ctx;
}
function tickClock() { if (ctx) clock.sample(ctx.currentTime, perfNow()); }
function estLat() {
  if (!ctx) return 0;
  const v = ((Number(ctx.outputLatency) || 0) + (Number(ctx.baseLatency) || 0)) * 1000;
  return Math.max(0, Math.min(200, Math.round(v)));
}
const effLat = src => S.latSet[src] ? S.lat[src] : estLat();
function playClick(ev, loud) {
  const vol = loud ? 1 : S.vol * (ev.kind === 'sub' ? 0.35 : ev.kind === 'bar' ? 1 : 0.75);
  if (!ctx || vol <= 0) return;
  try {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ev.time;
    o.type = loud ? 'square' : 'triangle';
    o.frequency.value = ev.kind === 'bar' ? 1700 : ev.kind === 'beat' ? 1150 : 800;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol * 0.6, t + 0.001);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g); g.connect(ctx.destination);
    o.start(t); o.stop(t + 0.06);
  } catch (e) { /* 鳴らせなくても計測は続ける */ }
}

/* ---- 計測のひと続き（本番・補正で共通） ---- */
let sess = null;
function startSession(kind) {
  const c = getCtx();
  if (!c) return null;
  abortSession();
  const play = kind === 'play';
  const bpm = play ? S.bpm : kind === 'loop' ? 80 : 90;
  const startBeat = 4;
  const t0 = c.currentTime + 0.3;
  const map = play ? T.rampMap(t0, bpm, {startBeat, everyBeats: 16, step: S.ramp}) : T.makeTempoMap(t0, [{beat: 0, bpm}]);
  const endBeat = play ? T.computeEndBeat(map, startBeat, S.dur, 4) : startBeat + (kind === 'loop' ? 11 : 15);
  const sub = play ? S.sub : 1;
  const src = kind === 'loop' ? 'mic' : S.src;
  sess = {
    kind, src, map, sub, startBeat, endBeat, bpm, hits: [], vis: [], done: false, timer: 0, raf: 0,
    lat: play ? effLat(src) : 0, maxRatio: play ? 0.4 : 0.45,
    sched: T.makeScheduler(map, {sub, endBeat, clickSub: play && S.clickSub})
  };
  clock.reset(); tickClock();
  pump();
  loop();
  return sess;
}
function pump() {
  if (!sess || sess.done) return;
  const now = ctx.currentTime;
  tickClock();
  for (const ev of sess.sched.pull(now + 0.12)) { playClick(ev, sess.kind === 'loop'); sess.vis.push(ev); }
  if (now > T.beatToTime(sess.map, sess.endBeat) + 0.5) { finishSession(); return; }
  sess.timer = setTimeout(pump, 25);
}
const raf = window.requestAnimationFrame ? f => window.requestAnimationFrame(f) : f => setTimeout(f, 16);
const caf = id => { if (window.cancelAnimationFrame) window.cancelAnimationFrame(id); clearTimeout(id); };
function loop() {
  if (!sess || sess.done) return;
  tickClock();
  const now = ctx.currentTime;
  let cur = null;
  while (sess.vis.length && sess.vis[0].time <= now) cur = sess.vis.shift();
  if (cur && cur.kind !== 'sub') onBeat(cur);
  if (sess.kind === 'play') {
    const left = T.beatToTime(sess.map, sess.endBeat) - now;
    $('#left').textContent = fmtTime(left);
  }
  sess.raf = raf(loop);
}
function onBeat(ev) {
  const b = Math.round(ev.beat);
  if (sess.kind === 'play') {
    $$('#beats i').forEach((d, i) => d.classList.toggle('on', i === b % 4));
    $('#phase').textContent = b < sess.startBeat ? `カウント ${b + 1}` : `計測中 · ${Math.round(T.bpmAt(sess.map, ev.beat))} BPM`;
  } else {
    $$('#calDots i').forEach((d, i) => d.classList.toggle('on', i === b));
  }
}
function fmtTime(sec) {
  if (!Number.isFinite(sec)) return '–';
  const s = Math.max(0, Math.ceil(sec));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function stopTimers() {
  if (!sess) return;
  clearTimeout(sess.timer); caf(sess.raf);
}
function abortSession() {
  if (!sess) return;
  stopTimers(); sess.done = true; sess = null;
  stopMic();
  resetPlayUi(); resetCalUi();
}
function addHit(inst, t) {
  if (!sess || sess.done) return;
  const h = T.classifyHit(sess.map, t, {sub: sess.sub, latencyMs: sess.lat, startBeat: sess.startBeat, endBeat: sess.endBeat, maxRatio: sess.maxRatio});
  h.inst = inst;
  sess.hits.push(h);
  if (sess.kind === 'play') onPlayHit(h); else onCalHit(h);
}
function finishSession() {
  const s = sess;
  if (!s || s.done) return;
  stopTimers(); s.done = true;
  stopMic();
  if (s.kind === 'play') finishPlay(s); else finishCal(s);
  sess = null;
}

/* ---- マイク（音声はこの端末の中で打点の時刻を探すだけ。録音・保存・送信しない） ---- */
let mic = null, workletReady = false;
async function startMic() {
  const c = getCtx();
  if (!c || !hasMic) throw new Error('nomic');
  stopMic();
  const stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}});
  const srcNode = c.createMediaStreamSource(stream);
  const mute = c.createGain(); mute.gain.value = 0;
  let node;
  if (c.audioWorklet && hasWorklet) {
    if (!workletReady) { await c.audioWorklet.addModule('assets/onset.js'); workletReady = true; }
    node = new window.AudioWorkletNode(c, 'hashiri-onset', {numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1]});
    node.port.postMessage({sens: S.sens});
    node.port.onmessage = e => { const d = e.data; if (d && Array.isArray(d.onsets)) d.onsets.forEach(f => onMicOnset(f / d.sampleRate)); };
  } else {
    /* 予備：AudioWorklet がないブラウザ（時刻の精度は下がる） */
    const det = new O.OnsetDetector(c.sampleRate, S.sens);
    node = c.createScriptProcessor(1024, 1, 1);
    node.onaudioprocess = e => {
      const buf = e.inputBuffer.getChannelData(0);
      const start = Math.round((e.playbackTime - buf.length / c.sampleRate) * c.sampleRate);
      det.process(buf, start).forEach(f => onMicOnset(f / c.sampleRate));
    };
  }
  srcNode.connect(node); node.connect(mute); mute.connect(c.destination);
  mic = {stream, srcNode, node, mute};
}
function stopMic() {
  if (!mic) return;
  try { mic.stream.getTracks().forEach(t => t.stop()); } catch (e) { /* 何もしない */ }
  try { mic.srcNode.disconnect(); mic.node.disconnect(); mic.mute.disconnect(); } catch (e) { /* 何もしない */ }
  mic = null;
}
function onMicOnset(t) {
  if (sess && !sess.done && sess.src === 'mic') addHit('mic', t);
}

/* ---- MIDI ---- */
let midiAccess = null, learn = null;
const recent = new Map();
async function findMidi() {
  const st = $('#midiStatus');
  if (!hasMidi) { st.textContent = 'このブラウザは Web MIDI に対応していません。マイクか、キーボード・画面のボタンで計測できます。'; return false; }
  st.textContent = 'MIDI 機器を探しています…';
  try {
    midiAccess = await navigator.requestMIDIAccess();
    midiAccess.onstatechange = bindMidi;
    bindMidi();
    return true;
  } catch (e) {
    st.textContent = 'MIDI を使う許可が得られませんでした。ブラウザのサイト設定で MIDI を許可してから、もう一度押してください。';
    return false;
  }
}
function bindMidi() {
  if (!midiAccess) return;
  const ins = [];
  midiAccess.inputs.forEach(inp => { inp.onmidimessage = onMidi; ins.push(inp); });
  $('#midiStatus').textContent = ins.length ? `入力 ${ins.length}台を受け付けています。パッドを叩くと下に番号が出ます。` : 'MIDI 機器が見つかりません。USB でつないで電源を入れてから、もう一度押してください。';
  $('#devList').innerHTML = ins.map(i => `<li>${esc(i.name || '名前のない機器')}${i.manufacturer ? `<span class="sub">（${esc(i.manufacturer)}）</span>` : ''}</li>`).join('');
  $('#mapNoMidi').hidden = ins.length > 0;
}
let recentQueued = false;
function onMidi(e) {
  const p = T.parseMidi(e.data);
  if (!p || p.type !== 'on') return;
  const t = ctx ? (tickClock(), clock.toCtx(evTime(e))) : NaN;
  recent.set(p.note, (recent.get(p.note) || 0) + 1);
  if (learn) {
    setNote(p.note, learn);
    $('#learnMsg').textContent = `${p.note}（${T.noteLabel(p.note)}）を${T.instName(learn)}に割り当てました。`;
    learn = null; renderMapList();
  }
  const inst = T.noteToInst(p.note, S.map);
  $('#midiMon').textContent = `受信：${p.note}（${T.noteLabel(p.note)}）→ ${inst ? T.instName(inst) : '数えない'}`;
  if (!recentQueued) { recentQueued = true; raf(() => { recentQueued = false; renderRecent(); }); }
  if (sess && !sess.done && sess.src === 'midi') {
    if (sess.kind === 'cal') addHit(inst || 'snare', t);
    else if (inst) addHit(inst, t);
  }
}
function setNote(note, inst) {
  const def = T.GM_DRUMS[note] || 'ignore';
  if (inst === def) delete S.map[String(note)]; else S.map[String(note)] = inst;
  S.map = T.normalizeMap(S.map);
  save();
}

/* ---- キーボード・画面のボタン ---- */
document.addEventListener('keydown', e => {
  if (!sess || sess.done || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (sess.src !== 'key') return;
  const tag = (e.target && e.target.tagName) || '';
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(tag)) return;
  const k = (e.key || '').toLowerCase();
  const inst = KEYMAP[k] || (k === ' ' ? 'snare' : null);
  if (!inst) return;
  e.preventDefault();
  tickClock();
  addHit(sess.kind === 'cal' ? 'snare' : inst, clock.toCtx(evTime(e)));
});
function padDown(e) {
  const b = e.target.closest('[data-inst]');
  if (!b || !sess || sess.done || sess.src !== 'key') return;
  e.preventDefault();
  tickClock();
  addHit(b.dataset.inst, clock.toCtx(evTime(e)));
}
$('#pads').innerHTML = T.DRUM_IDS.map(id => {
  const i = T.INSTRUMENTS.find(x => x.id === id);
  return `<button class="pad" type="button" data-inst="${id}">${esc(i.name)}<small>${esc(i.key.toUpperCase())} キー</small></button>`;
}).join('');
$('#pads').addEventListener('pointerdown', padDown);
$('#calPads').addEventListener('pointerdown', padDown);
// iPhone の Safari は、ボタンを素早く続けて叩くと二度目を拡大と受け取ることがある（2026-12-27 本人の報告。カガリタビ #162 と同じ対策）。
// パッドの上では、指を離したときの既定の動き（ダブルタップの拡大・クリックへの読み替え）を止める。叩いた判定は pointerdown で取っている。
// それでも拡大されていたら、パッドに触れたときに viewport の指定を一度だけ書き換える。書き換えると Safari は倍率を 1 に戻す。
// Why not touchstart も止める: パッドの上から指を滑らせてページをスクロールできなくなり、押した見た目（:active）も出なくなる。
// Why not viewport の user-scalable=no だけ: iPhone の Safari は無視する。
const viewportMeta = document.querySelector('meta[name="viewport"]');
const viewportBase = viewportMeta ? viewportMeta.content : '';
let zoomFix = 0;
function resetZoom(e) {
  const vv = window.visualViewport;
  if (!viewportMeta || !vv || vv.scale <= 1.01 || zoomFix) return;
  viewportMeta.content = viewportBase + ',maximum-scale=1';
  zoomFix = setTimeout(() => { viewportMeta.content = viewportBase; zoomFix = 0; }, 300);
  e.currentTarget.scrollIntoView({ block: 'nearest' });
}
for (const el of [$('#pads'), $('#calPads')]) {
  el.addEventListener('touchend', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  el.addEventListener('pointerdown', resetZoom);
}

/* ---- 準備 ---- */
function renderSetup() {
  $$('input[name=src]').forEach(r => { r.checked = r.value === S.src; });
  $('#srcMidi').disabled = !hasMidi;
  $('#srcMic').disabled = !hasMic;
  if (!hasMidi && !midiAccess) $('#midiStatus').textContent = 'このブラウザは Web MIDI に対応していません（Safari など）。マイクか、キーボード・画面のボタンで計測できます。';
  $('#midiBtn').disabled = !hasMidi;
  if (!hasMic) $('#micStatus').textContent = 'このブラウザではマイクを使えません。';
  $('#micFallback').hidden = !(AC && hasMic && !hasWorklet);
  $('#midiBox').hidden = S.src !== 'midi';
  $('#micBox').hidden = S.src !== 'mic';
  $('#sens').value = String(S.sens);
  $('#drills').innerHTML = T.DRILLS.map(d => `<button class="drill" type="button" data-d="${esc(d.id)}" aria-pressed="${d.id === S.drill}"><b>${esc(d.name)}</b><small>${esc(d.desc)}</small></button>`).join('');
  $('#sub').value = String(S.sub);
  $('#dur').value = String(S.dur);
  $('#bpm').value = String(S.bpm); $('#bpmOut').textContent = String(S.bpm);
  $('#ramp').value = String(S.ramp);
  $('#vol').value = String(S.vol);
  $('#clickSub').checked = S.clickSub;
  renderLat();
}
function renderLat() {
  const v = effLat(S.src);
  const txt = T.fmtMs(v);
  const state = S.latSet[S.src] ? '（補正済み）' : '（推定値。補正すると正確になります）';
  $('#latNow').textContent = txt; $('#latState').textContent = state;
  $('#calNow').textContent = txt; $('#calState').textContent = state;
  $('#calSrc').textContent = SRC_NAME[S.src];
}
$('#sub').innerHTML = T.SUBS.map(s => `<option value="${s.v}">${esc(s.name)}</option>`).join('');
$$('input[name=src]').forEach(r => r.addEventListener('change', () => { if (r.checked) { S.src = r.value; save(); renderSetup(); } }));
$('#drills').addEventListener('click', e => {
  const b = e.target.closest('[data-d]');
  if (!b) return;
  const d = T.DRILLS.find(x => x.id === b.dataset.d);
  if (!d) return;
  S.drill = d.id; S.sub = d.sub; save(); renderSetup();
});
$('#sub').addEventListener('change', e => { const v = +e.target.value; if (T.SUBS.some(s => s.v === v)) { S.sub = v; save(); } });
$('#dur').addEventListener('change', e => { const v = +e.target.value; if (T.DURS.includes(v)) { S.dur = v; save(); } });
$('#ramp').addEventListener('change', e => { const v = +e.target.value; if (T.RAMPS.includes(v)) { S.ramp = v; save(); } });
$('#sens').addEventListener('change', e => { S.sens = Math.min(3, Math.max(1, +e.target.value || 2)); save(); });
$('#vol').addEventListener('input', e => { S.vol = Math.min(1, Math.max(0, +e.target.value)); save(); });
$('#clickSub').addEventListener('change', e => { S.clickSub = e.target.checked; save(); });
function setBpm(v) { S.bpm = Math.round(Math.min(T.BPM_MAX, Math.max(T.BPM_MIN, v))); $('#bpm').value = String(S.bpm); $('#bpmOut').textContent = String(S.bpm); save(); }
$('#bpm').addEventListener('input', e => setBpm(+e.target.value));
$$('[data-bpm]').forEach(b => b.addEventListener('click', () => setBpm(S.bpm + Number(b.dataset.bpm))));
$('#midiBtn').addEventListener('click', () => { findMidi(); });

/* ---- 割り当て ---- */
function renderMapList() {
  $('#mapList').innerHTML = T.DRUM_IDS.map(id => {
    const notes = T.notesFor(id, S.map);
    const txt = notes.length ? notes.map(n => `${n}（${T.noteLabel(n)}）`).join('、') : 'なし';
    return `<div class="maprow"><b>${esc(T.instName(id))}</b><span class="notes">${esc(txt)}</span><button class="btn small alt" type="button" data-learn="${id}" aria-pressed="${learn === id}">${learn === id ? 'パッドを叩いてください' : '叩いて追加'}</button></div>`;
  }).join('');
  $('#mapNoMidi').hidden = !!(midiAccess && midiAccess.inputs && midiAccess.inputs.size);
}
function renderRecent() {
  const rows = [...recent.entries()].sort((a, b) => a[0] - b[0]);
  if (!rows.length) { $('#recent').innerHTML = '<tr><td colspan="3" class="sub">まだ受け取っていません。</td></tr>'; return; }
  const opts = cur => T.DRUM_IDS.map(id => `<option value="${id}"${cur === id ? ' selected' : ''}>${esc(T.instName(id))}</option>`).join('') + `<option value="ignore"${cur === null ? ' selected' : ''}>数えない</option>`;
  $('#recent').innerHTML = rows.map(([n, c]) => {
    const gm = T.GM_NAMES[n] ? `<br><small class="sub">${esc(T.GM_NAMES[n])}</small>` : '';
    return `<tr><td>${n}（${esc(T.noteLabel(n))}）${gm}</td><td class="n">${c}</td><td><select data-note="${n}" aria-label="${n}番を数える楽器">${opts(T.noteToInst(n, S.map))}</select></td></tr>`;
  }).join('');
}
$('#mapList').addEventListener('click', e => {
  const b = e.target.closest('[data-learn]');
  if (!b) return;
  learn = learn === b.dataset.learn ? null : b.dataset.learn;
  $('#learnMsg').textContent = learn ? `${T.instName(learn)}にしたいパッドを叩いてください。` : '';
  renderMapList();
});
$('#recent').addEventListener('change', e => {
  const s = e.target.closest('select[data-note]');
  if (!s) return;
  setNote(+s.dataset.note, s.value);
  renderMapList();
});
$('#mapReset').addEventListener('click', () => { S.map = {}; save(); learn = null; $('#learnMsg').textContent = '最初の割り当て（General MIDI のドラムの並び）に戻しました。'; renderMapList(); renderRecent(); });

/* ---- 計測の画面 ---- */
const liveRows = () => (sess && sess.src === 'mic') || (!sess && S.src === 'mic') ? ['mic'] : T.DRUM_IDS;
const LIVE_RANGE = 60;
let liveQueued = false;
function renderLive() {
  const el = $('#live');
  const rows = liveRows();
  const W = Math.max(320, Math.min(1000, el.clientWidth || 640));
  const rowH = 52, top = 14, H = rows.length * rowH + top + 34;
  const ml = W < 520 ? 52 : 110, mr = 18, cx = ml + (W - ml - mr) / 2, half = (W - ml - mr) / 2;
  const x = ms => cx + Math.max(-1, Math.min(1, ms / LIVE_RANGE)) * half;
  let g = '';
  rows.forEach((id, r) => {
    const y = top + r * rowH + rowH / 2;
    const i = T.INSTRUMENTS.find(v => v.id === id);
    g += `<line class="ln" x1="${ml}" x2="${W - mr}" y1="${y}" y2="${y}"/><text x="10" y="${y + 5}" font-weight="700">${esc(W < 520 ? i.short : i.name)}</text>`;
    const hs = sess ? sess.hits.filter(h => h.valid && h.inst === id).slice(-10) : [];
    hs.forEach((h, k) => {
      const cls = Math.abs(h.offsetMs) < 1.5 ? 'pt-z' : h.offsetMs < 0 ? 'pt-e' : 'pt-l';
      const op = (0.25 + 0.75 * (k + 1) / hs.length).toFixed(2);
      g += `<circle class="${cls}" cx="${x(h.offsetMs).toFixed(1)}" cy="${y}" r="${k === hs.length - 1 ? 10 : 7}" opacity="${op}"/>`;
    });
  });
  const yb = top + rows.length * rowH;
  g += `<line class="ctr" x1="${cx}" x2="${cx}" y1="${top - 4}" y2="${yb}"/>`;
  g += `<text x="${ml}" y="${yb + 22}">← 走り −${LIVE_RANGE}ms</text><text x="${cx}" y="${yb + 22}" text-anchor="middle">0</text><text x="${W - mr}" y="${yb + 22}" text-anchor="end">+${LIVE_RANGE}ms もたり →</text>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${g}</svg>`;
}
function queueLive() { if (liveQueued) return; liveQueued = true; raf(() => { liveQueued = false; renderLive(); }); }
function onPlayHit(h) {
  if (!h.valid) {
    if (h.reason === 'between') $('#playMsg').textContent = 'グリッドの中間あたりの打点は数えていません（グリッドの設定を確かめてください）。';
    return;
  }
  const v = sess.hits.filter(x => x.valid);
  $('#cnt').textContent = String(v.length);
  $('#avg').textContent = T.fmtMs(T.stats(v.map(x => x.offsetMs)).mean);
  queueLive();
}
function renderPlay() {
  const d = T.DRILLS.find(x => x.id === S.drill);
  const sub = T.SUBS.find(x => x.v === S.sub);
  $('#playTitle').textContent = `${d.name} · ${S.bpm} BPM`;
  $('#playSub').textContent = `入力：${SRC_NAME[S.src]} · グリッド：${sub.name} · ${S.dur}秒${S.ramp ? ` · 4小節ごとに +${S.ramp} BPM` : ''} · 補正 ${T.fmtMs(effLat(S.src))}`;
  $('#pads').hidden = S.src !== 'key';
  if (!sess) resetPlayUi();
  renderLive();
}
function resetPlayUi() {
  $('#go').disabled = !AC; $('#stop').disabled = true;
  $('#phase').textContent = '待機中'; $('#left').textContent = fmtTime(S.dur);
  $('#avg').textContent = '–'; $('#cnt').textContent = '0';
  $$('#beats i').forEach(d => d.classList.remove('on'));
}
$('#go').addEventListener('click', async () => {
  const msg = $('#playMsg');
  if (!getCtx()) { msg.textContent = 'このブラウザでは音を鳴らせないため、計測できません。'; return; }
  $('#go').disabled = true;
  msg.textContent = '';
  if (S.src === 'mic') {
    try { await startMic(); } catch (e) { msg.textContent = 'マイクを使えませんでした。ブラウザのサイト設定でマイクを許可するか、ほかの入力を選んでください。'; $('#go').disabled = false; return; }
  }
  if (S.src === 'midi' && !midiAccess) {
    const ok = await findMidi();
    if (!ok) msg.textContent = 'MIDI を使えません。準備の画面で入力を確かめてください。';
  }
  if (location.hash.slice(1) !== 'play') { stopMic(); $('#go').disabled = false; return; }
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  const s = startSession('play');
  if (!s) { $('#go').disabled = false; return; }
  $('#stop').disabled = false;
  if (S.src === 'key') msg.textContent = 'F・J・K・D・L キー、または下のボタンで叩いてください。';
  renderLive();
});
$('#stop').addEventListener('click', () => { if (sess && sess.kind === 'play') finishSession(); });
function finishPlay(s) {
  const sum = T.summarize(s.hits, {startBeat: s.startBeat, endBeat: s.endBeat});
  resetPlayUi();
  if (!sum.valid) { $('#playMsg').textContent = '判定できる打点がありませんでした。入力のしかたと、パッドの割り当てを確かめてください。'; return; }
  const per = {};
  for (const id of sum.order) { const x = sum.insts[id]; per[id] = {n: x.n, mean: Math.round(x.mean * 10) / 10, sd: Math.round(x.sd * 10) / 10}; }
  const meta = {d: new Date().toISOString(), drill: S.drill, src: s.src, bpm: s.bpm, bpmEnd: Math.round(T.bpmAt(s.map, s.endBeat)), sub: s.sub, n: sum.valid, per};
  H.unshift(meta); H = H.slice(0, T.HIST_MAX);
  L = {meta, startBeat: s.startBeat, endBeat: s.endBeat, hits: s.hits.filter(h => h.valid).map(h => ({inst: h.inst, beat: h.beat, offsetMs: h.offsetMs, valid: true}))};
  save();
  tlSel = null;
  if (location.hash.slice(1) === 'result') show(); else location.hash = 'result';
}

/* ---- 補正 ---- */
function renderCalib() {
  renderLat();
  $('#latIn').value = String(effLat(S.src));
  const isMic = S.src === 'mic';
  $('#loopBox').hidden = !isMic;
  $('#loopNote').hidden = isMic;
  $('#calStart').disabled = !AC;
  $('#calMic').disabled = !AC || !hasMic;
  $('#calDots').innerHTML = Array.from({length: 20}, () => '<i></i>').join('');
  if (!sess) resetCalUi();
}
function resetCalUi() {
  $('#calStart').hidden = false; $('#calStop').hidden = true; $('#calPads').hidden = true;
  $$('#calDots i').forEach(d => d.classList.remove('on', 'hit'));
}
async function startCal(kind) {
  const msg = $('#calMsg');
  if (!getCtx()) { msg.textContent = 'このブラウザでは音を鳴らせません。'; return; }
  if (kind === 'loop' || S.src === 'mic') {
    try { await startMic(); } catch (e) { msg.textContent = 'マイクを使えませんでした。ブラウザのサイト設定でマイクを許可してください。'; return; }
  } else if (S.src === 'midi' && !midiAccess) {
    await findMidi();
  }
  if (location.hash.slice(1) !== 'calib') { stopMic(); return; }
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  const s = startSession(kind);
  if (!s) return;
  $('#calDots').innerHTML = Array.from({length: s.endBeat + 1}, () => '<i></i>').join('');
  $('#calStart').hidden = true; $('#calStop').hidden = false;
  $('#calPads').hidden = !(kind === 'cal' && S.src === 'key');
  msg.textContent = kind === 'loop' ? 'クリックを鳴らしています。静かにお待ちください…' : '1小節のカウントのあと、クリックに合わせて叩いてください。';
}
function onCalHit(h) {
  if (!h.valid) return;
  const d = $$('#calDots i')[Math.round(h.beat)];
  if (d) d.classList.add('hit');
}
function finishCal(s) {
  resetCalUi();
  const offs = s.hits.filter(h => h.valid).sort((a, b) => a.beat - b.beat).map(h => h.offsetMs);
  const r = T.calibrate(offs, s.kind === 'loop' ? {discard: 1, min: 6, maxSpread: 12} : {discard: 4, min: 8, maxSpread: 30});
  const msg = $('#calMsg');
  if (!r.ok) {
    msg.textContent = r.reason === 'few' ? `数えられた打点が少なすぎました（${r.n}打）。もう一度お試しください。`
      : r.reason === 'range' ? `測った値（${T.fmtMs(r.latencyMs)}）が大きすぎるため、使いませんでした。もう一度お試しください。`
      : `打点のばらつきが大きすぎました（±${Math.round(r.spread)}ms）。もう一度お試しください。`;
    return;
  }
  S.lat[s.src] = r.latencyMs; S.latSet[s.src] = true; save();
  msg.textContent = `補正を ${T.fmtMs(r.latencyMs, true)} にしました（${r.n}打、ばらつき ±${Math.round(r.spread)}ms）。`;
  renderCalib();
}
$('#calStart').addEventListener('click', () => startCal('cal'));
$('#calMic').addEventListener('click', () => startCal('loop'));
$('#calStop').addEventListener('click', () => { abortSession(); $('#calMsg').textContent = 'やめました。'; });
$('#latSave').addEventListener('click', () => {
  const v = Number($('#latIn').value);
  if (!Number.isFinite(v) || v < T.LAT_MIN || v > T.LAT_MAX) { $('#calMsg').textContent = `${T.LAT_MIN}〜${T.LAT_MAX} の数で入れてください。`; return; }
  S.lat[S.src] = Math.round(v * 10) / 10; S.latSet[S.src] = true; save();
  $('#calMsg').textContent = `補正を ${T.fmtMs(S.lat[S.src], true)} にしました。`;
  renderLat();
});

/* ---- 結果 ---- */
let tlSel = null;
const drillName = id => (T.DRILLS.find(d => d.id === id) || {name: id}).name;
const subName = v => (T.SUBS.find(s => s.v === v) || {name: ''}).name;
function niceRange(v, steps) { for (const s of steps) if (v <= s) return s; return steps[steps.length - 1]; }
function renderResult() {
  renderHist();
  $('#resEmpty').hidden = !!L;
  $('#resBody').hidden = !L;
  if (!L) return;
  const sum = T.summarize(L.hits, {startBeat: L.startBeat, endBeat: L.endBeat});
  const m = L.meta;
  $('#resTitle').textContent = T.headline(sum);
  const bpmTxt = m.bpmEnd !== m.bpm ? `${m.bpm}→${m.bpmEnd}` : String(m.bpm);
  $('#resLead').textContent = `${T.leadLine(sum)} ${drillName(m.drill)} · ${bpmTxt} BPM · ${subName(m.sub)} · ${SRC_NAME[m.src]} · 打点 ${sum.valid}個。`;
  let mx = 0;
  sum.order.forEach(id => { const s = sum.insts[id]; mx = Math.max(mx, Math.abs(s.mean) + s.sd); });
  const R = niceRange(mx, [30, 60, 120]);
  const pct = v => 50 + Math.max(-1, Math.min(1, v / R)) * 50;
  $('#bars').innerHTML = `<div class="scale"><span></span><div><span>← 走り −${R}ms</span><span>0</span><span>+${R}ms もたり →</span></div><span></span></div>` +
    sum.order.map(id => {
      const s = sum.insts[id], l = T.lean(s.mean);
      const a = pct(Math.min(0, s.mean)), b = pct(Math.max(0, s.mean));
      const w = Math.max(b - a, 0.8), left = w > b - a ? 50 - w / 2 : a;
      const sl = pct(s.mean - s.sd), sr = pct(s.mean + s.sd);
      return `<div class="bar"><span>${esc(T.instName(id))}<br><small>${s.n}打</small></span><div class="track"><div class="fill ${l === 'early' ? 'e' : l === 'late' ? 'l' : 'z'}" style="left:${left.toFixed(2)}%;width:${w.toFixed(2)}%"></div><div class="spread" style="left:${sl.toFixed(2)}%;width:${(sr - sl).toFixed(2)}%"></div></div><b>${esc(T.fmtMs(s.mean))}<small>±${Math.round(s.sd)}ms</small></b></div>`;
    }).join('') +
    '<div class="scale"><span></span><div><span>太い棒＝平均のズレ　細い線＝ばらつき（標準偏差）</span></div><span></span></div>';
  $('#tips').innerHTML = T.tips(sum, {bpm: m.bpm}).map(t => `<li><b>${esc(t.title)}</b><span>${esc(t.body)}</span></li>`).join('');
  if (!tlSel || !sum.order.includes(tlSel)) tlSel = sum.order[0];
  $('#tlInst').innerHTML = sum.order.map(id => `<button class="chip" type="button" data-tl="${id}" aria-pressed="${id === tlSel}">${esc(T.instName(id))}</button>`).join('');
  renderTimeline();
}
function renderTimeline() {
  const el = $('#timeline');
  if (!L || !tlSel) { el.innerHTML = ''; return; }
  const hs = L.hits.filter(h => h.inst === tlSel).sort((a, b) => a.beat - b.beat);
  const W = Math.max(320, Math.min(1100, el.clientWidth || 720)), Hh = 220, ml = 54, mr = 12, mt = 12, mb = 28;
  const abs = hs.map(h => Math.abs(h.offsetMs)).sort((a, b) => a - b);
  const p95 = abs.length ? abs[Math.min(abs.length - 1, Math.floor(abs.length * 0.95))] : 0;
  const R = niceRange(p95, [20, 40, 80, 160]);
  const span = Math.max(1, L.endBeat - L.startBeat);
  const x = b => ml + (b - L.startBeat) / span * (W - ml - mr);
  const y = v => mt + (1 - (Math.max(-R, Math.min(R, v)) + R) / (2 * R)) * (Hh - mt - mb);
  let g = '';
  const bars = span / 4;
  /* 読み込み時に長さは確かめているが、念のため目盛りは最大 40 本程度に間引く */
  const stepBars = Math.max(bars <= 16 ? 4 : bars <= 48 ? 8 : 16, Math.ceil(bars / 40));
  for (let k = 0; k <= bars && k <= stepBars * 40; k += stepBars) {
    const xx = x(L.startBeat + k * 4).toFixed(1);
    g += `<line class="ln" x1="${xx}" x2="${xx}" y1="${mt}" y2="${Hh - mb}"/><text x="${xx}" y="${Hh - 8}" text-anchor="middle">${k + 1}小節</text>`;
  }
  [R, 0, -R].forEach(v => { g += `<line class="${v ? 'ln' : 'ctr'}" x1="${ml}" x2="${W - mr}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${ml - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}ms</text>`; });
  hs.forEach(h => {
    const cls = Math.abs(h.offsetMs) < 1.5 ? 'pt-z' : h.offsetMs < 0 ? 'pt-e' : 'pt-l';
    g += `<circle class="${cls}" cx="${x(h.beat).toFixed(1)}" cy="${y(h.offsetMs).toFixed(1)}" r="3.5"/>`;
  });
  if (hs.length >= 2) {
    const pts = hs.map((h, i) => {
      const w = hs.slice(Math.max(0, i - 7), i + 1);
      return `${x(h.beat).toFixed(1)},${y(w.reduce((s, v) => s + v.offsetMs, 0) / w.length).toFixed(1)}`;
    });
    g += `<polyline class="avg" points="${pts.join(' ')}"/>`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" aria-hidden="true">${g}</svg>`;
}
$('#tlInst').addEventListener('click', e => {
  const b = e.target.closest('[data-tl]');
  if (!b) return;
  tlSel = b.dataset.tl;
  $$('#tlInst [data-tl]').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.tl === tlSel)));
  renderTimeline();
});
function fmtDate(iso) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function renderHist() {
  const cell = p => p ? `<td class="n ${T.lean(p.mean) === 'early' ? 'e' : T.lean(p.mean) === 'late' ? 'l' : ''}">${esc(T.fmtMs(p.mean))}</td>` : '<td class="n">–</td>';
  $('#hist').innerHTML = H.length ? H.map(r => `<tr><td>${esc(fmtDate(r.d))}</td><td>${esc(drillName(r.drill))}</td><td class="n">${r.bpmEnd !== r.bpm ? `${esc(r.bpm)}→${esc(r.bpmEnd)}` : esc(r.bpm)}</td>${T.INST_IDS.map(id => cell(r.per[id])).join('')}</tr>`).join('')
    : '<tr><td colspan="9" class="sub">まだ履歴はありません。</td></tr>';
  $('#clearHist').hidden = !H.length && !L;
}
let clearArmed = false;
$('#clearHist').addEventListener('click', () => {
  const b = $('#clearHist');
  if (!clearArmed) { clearArmed = true; b.textContent = 'もう一度押すと消します'; setTimeout(() => { clearArmed = false; b.textContent = '履歴を消す'; }, 4000); return; }
  clearArmed = false; b.textContent = '履歴を消す';
  H = []; L = null; save(); renderResult();
});

/* ---- 画面の切り替え ---- */
function show() {
  let v = location.hash.slice(1) || 'top';
  if (!VIEWS.includes(v)) v = 'top';
  if (sess && !sess.done) {
    const home = sess.kind === 'play' ? 'play' : 'calib';
    if (v !== home) abortSession();
  }
  if (v !== 'map') learn = null;
  VIEWS.forEach(x => { $('#v-' + x).hidden = x !== v; });
  $$('nav.steps a').forEach(a => { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v === 'setup') renderSetup();
  if (v === 'map') { renderMapList(); renderRecent(); }
  if (v === 'calib') renderCalib();
  if (v === 'play') renderPlay();
  if (v === 'result') renderResult();
  if (window.scrollTo) window.scrollTo(0, 0);
}
$$('[data-back]').forEach(b => b.addEventListener('click', () => { if (history.length > 1) history.back(); else location.hash = 'top'; }));
window.addEventListener('hashchange', show);
let rz = 0;
window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { const v = location.hash.slice(1); if (v === 'play') renderLive(); if (v === 'result') renderTimeline(); }, 150); });
$('#noAudio').hidden = !!AC;
show();
})();
