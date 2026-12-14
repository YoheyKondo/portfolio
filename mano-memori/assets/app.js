(() => {
'use strict';
const C = window.ManoCore;
const KEY = 'mano-memori-v1';
const HIST_MAX = 20;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const now = () => (window.performance && performance.now ? performance.now() : Date.now()) / 1000;

const SAMPLE = 'おはようございます。先週、駅までの道で、毎朝すれ違う方に初めて挨拶をしてみました。／少し緊張しましたが、相手もすぐに笑顔で返してくれました。\n\n'
  + 'それから一週間、挨拶は毎朝の小さな楽しみになっています。／たった一言でも、知らない人が「顔見知り」に変わるのだと気づきました。\n\n'
  + '職場でも同じことが言えると思います。忙しい朝ほど、目を合わせて挨拶をするだけで、その日の話しやすさが変わります。\n\n'
  + '今日は、いつもより一人多く、自分から挨拶をしてみませんか。以上です。';

/* 保存した状態を読む（壊れた値でも既定値に戻す） */
let st = C.normalizeSettings(null), last = null, hist = [];
try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    st = C.normalizeSettings(v.st);
    last = C.normalizeRecord(v.last);
    if (Array.isArray(v.hist)) hist = v.hist.slice(0, HIST_MAX).map(C.normalizeRecord).filter(Boolean);
  }
} catch (e) { /* 読めないときは既定値のまま */ }
if (st.text === null) st.text = SAMPLE;
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify({st, last, hist})); } catch (e) { /* 保存できなくても動かす */ }
};

const parsed = () => C.parseScript(st.text, st.split);
const est = p => C.estimate(p, st);

/* ---- トップ：原稿用紙の図 ---- */
function drawHero() {
  let h = '';
  for (let i = 0; i < 400; i++) h += `<i class="${i < 300 ? 'f' : ''}${i === 299 ? ' m' : ''}"></i>`;
  $('#hero').innerHTML = h;
}

/* ---- 原稿 ---- */
function drawEstimate() {
  const p = parsed(), e = est(p);
  $('#estT').textContent = C.fmtTime(e.total);
  $('#estC').textContent = `${p.totalChars.toLocaleString()}字・${p.paras.length}段落`;
  $('#estB').textContent = p.paras.length ? `話す ${C.fmtTime(e.speak)} ＋ 間 ${C.fmtTime(e.gap)}（段落の切れ目 ${e.paraGaps}か所・「／」${e.marks}か所）` : '';
  $('#truncNote').hidden = !p.truncated;
  $('#sampleRow').hidden = st.text.trim() !== '';
  return p;
}
function drawGrid() {
  const p = parsed(), g = C.gridCells(p, 20, 2000), cpm = st.cpm;
  let h = '';
  for (const c of g.cells) {
    const m = c.n && c.n % cpm === 0;
    h += `<i class="${c.n ? 'f' : ''}${m ? ' m' : ''}"${m ? ` title="${esc(c.n / cpm)}分"` : ''}>${esc(c.ch)}</i>`;
  }
  $('#sg').innerHTML = h;
  $('#sgCap').textContent = g.cut ? `原稿をマスに流し込んだ図（最初の${g.counted.toLocaleString()}字まで表示）` : '原稿をマスに流し込んだ図（段落ごとに行を改めます）';
}
let gridTimer = 0;
function scheduleGrid() { clearTimeout(gridTimer); gridTimer = setTimeout(() => { drawGrid(); save(); }, 80); }
function syncScript() {
  if ($('#txt').value !== st.text) $('#txt').value = st.text;
  $$('#spd [data-s]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.s === st.cpm)));
  $('#pp').value = String(st.paraPause); $('#mp').value = String(st.markPause);
  $('#split').value = st.split; $('#mode').value = st.mode;
  $('#cueOver').checked = st.cueOver; $('#cueGap').checked = st.cueGap;
  $('#cueGap').disabled = st.mode !== 'two';
  drawEstimate(); drawGrid();
}

/* ---- 合図の音（Web Audio。端末で鳴らすだけ） ---- */
let actx = null;
function audio() {
  if (!(st.cueOver || st.cueGap)) return null;
  if (!actx) {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return null;
    try { actx = new A(); } catch (e) { actx = null; }
  }
  if (actx && actx.state === 'suspended' && actx.resume) { try { actx.resume(); } catch (e) {} }
  return actx;
}
function beep(freq, dur, times) {
  const a = audio();
  if (!a) return;
  try {
    for (let k = 0; k < (times || 1); k++) {
      const t0 = a.currentTime + k * (dur + 0.08);
      const o = a.createOscillator(), g = a.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(a.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    }
  } catch (e) { /* 鳴らせなくても計測は続ける */ }
}

/* ---- 計測 ---- */
let ses = null, sp = null, timer = 0, cued = '';
function chunksHtml(p) { return p.chunks.map(esc).join('<span class="mk" aria-label="間">／</span>'); }
function shortText(p) {
  const g = C.graphemes(p.chunks.join(' '));
  return g.length > 40 ? g.slice(0, 40).join('') + '…' : g.join('');
}
function startRec() {
  sp = parsed();
  ses = C.createSession(sp.paras.length, st.mode);
  cued = '';
  $('#recEmpty').hidden = !!sp.paras.length;
  $('#recBody').hidden = !sp.paras.length;
  drawRec();
}
function stopTimer() { clearInterval(timer); timer = 0; }
function since(i) { return ses.marks.length > i ? now() - ses.marks[i] : 0; }
function drawRec() {
  if (!ses || !sp || !sp.paras.length) return;
  const n = sp.paras.length, ph = ses.phase, i = ses.index;
  const cur = sp.paras[Math.min(i, n - 1)];
  let label, state, reader = cur, readerNote = '';
  if (ph === 'ready') {
    label = 'スタート（第1段落を読み始める）'; state = '準備ができたら「スタート」を押して、第1段落を読み始めてください';
  } else if (ph === 'reading') {
    const isLast = i === n - 1;
    label = isLast ? '読み終えた（結果を見る）' : st.mode === 'two' ? '段落を読み終えた' : '読み終えた・次の段落へ';
    state = `第${i + 1}段落を読んでいます`;
  } else if (ph === 'gap') {
    reader = sp.paras[i + 1]; readerNote = '次に読む段落';
    label = `第${i + 2}段落を読み始める`; state = `間をとっています（第${i + 1}段落のあと）`;
  } else { label = '結果を見る'; state = '読み終えました'; }
  $('#tapBtn').textContent = label;
  $('#recState').textContent = state;
  $('#recDot').className = 'dot' + (ph === 'reading' ? ' on' : ph === 'gap' ? ' gap' : '');
  $('#undoBtn').disabled = !ses.marks.length;
  $('#stopBtn').disabled = !ses.marks.length;
  $('#recPos').textContent = `第${Math.min((ph === 'gap' ? i + 2 : i + 1), n)}段落（全${n}段落）・${reader.chars}字`;
  $('#reader').className = 'reader' + (ph === 'gap' ? ' upcoming' : '');
  $('#reader').innerHTML = (readerNote ? `<small>${readerNote}</small>` : '') + `<p>${chunksHtml(reader)}</p>`;
  const nx = ph === 'gap' ? sp.paras[i + 2] : sp.paras[i + 1];
  $('#nextP').textContent = nx && ph !== 'done' ? `次：${shortText(nx)}` : '';
  const doneParas = st.mode === 'one' ? Math.max(0, ses.marks.length - 1) : Math.floor(ses.marks.length / 2);
  $('#progBar').style.width = (Math.min(1, doneParas / n) * 100).toFixed(1) + '%';
  tick();
  if ((ph === 'reading' || ph === 'gap') && !timer) timer = setInterval(tick, 100);
  if (!(ph === 'reading' || ph === 'gap')) stopTimer();
}
function tick() {
  if (!ses || !sp) return;
  const ph = ses.phase, i = ses.index, k = ses.marks.length;
  const total = k ? (ph === 'done' ? ses.marks[k - 1] - ses.marks[0] : now() - ses.marks[0]) : 0;
  $('#clock').textContent = C.fmtTime(Math.floor(total));
  const el = (ph === 'reading' || ph === 'gap') ? since(k - 1) : 0;
  $('#paraClockL').textContent = ph === 'gap' ? 'いまの間' : 'この段落';
  $('#paraClock').textContent = C.fmtSec1(el) + '秒';
  if (ph === 'reading') {
    const exp = C.expectedSec(sp.paras[i].chars, st.cpm);
    $('#paraExp').textContent = `目安 ${C.fmtSec1(exp)}秒`;
    $('#paraClock').classList.toggle('over', el > exp);
    if (st.cueOver && el > exp && cued !== 'r' + i) { cued = 'r' + i; beep(392, 0.18, 1); }
  } else if (ph === 'gap') {
    $('#paraExp').textContent = `設定の間 ${C.fmtSec1(st.paraPause)}秒`;
    $('#paraClock').classList.remove('over');
    if (st.cueGap && st.paraPause > 0 && el >= st.paraPause && cued !== 'g' + i) { cued = 'g' + i; beep(880, 0.07, 2); }
  } else { $('#paraExp').textContent = ''; $('#paraClock').classList.remove('over'); }
}
function doTap() {
  if (!ses || !sp || !sp.paras.length) return;
  if (ses.phase === 'done') { finish(); return; }
  if (ses.marks.length === 0) audio(); // ユーザーの操作のときに音の準備をする
  C.tap(ses, now());
  if (ses.phase === 'done') { finish(); return; }
  drawRec();
}
function doUndo() { if (!ses || !ses.marks.length) return; C.undo(ses); cued = ''; drawRec(); }
function finish() {
  if (!ses || !sp) return;
  const res = C.computeResult(sp.paras, ses, {cpm: st.cpm});
  if (!res.rows.length) {
    $('#recState').textContent = 'まだ読み終えた段落がありません。段落を読み終えたら押してください';
    return;
  }
  const rec = C.normalizeRecord(Object.assign({}, res, {at: Date.now(), estimate: est(sp).total}));
  stopTimer();
  ses = null;
  if (rec) { last = rec; hist.unshift(rec); hist = hist.slice(0, HIST_MAX); save(); }
  location.hash = 'result';
}

/* ---- 結果 ---- */
const pad = n => String(n).padStart(2, '0');
function fmtAt(ms) { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function drawResult() {
  const r = last;
  $('#resEmpty').hidden = !!r; $('#resBody').hidden = !r;
  if (!r) return;
  const adv = C.advice(r, {paraPause: st.paraPause, estimate: r.estimate});
  $('#resHead').textContent = adv.head;
  let lead = `全体は${C.fmtJa(r.total)}`;
  if (r.estimate != null && r.complete) lead += `（見積もりは${C.fmtJa(r.estimate)}）`;
  lead += r.avg != null ? `。間を除いた平均は${Math.round(r.avg)}字/分でした。` : '。';
  if (!r.complete) lead += `全${r.paraCount}段落のうち、読み終えた${r.rows.length}段落ぶんの結果です。`;
  $('#resLead').textContent = lead;
  const k3 = r.mode === 'two' ? `<div class="kpi"><small>間の数</small><b>${esc(r.gaps.length)}<span>回</span></b></div>` : `<div class="kpi"><small>段落</small><b>${esc(r.rows.length)}<span>段落</span></b></div>`;
  $('#kpis').innerHTML = `<div class="kpi"><small>合計時間</small><b>${esc(C.fmtTime(r.total))}</b></div>`
    + `<div class="kpi"><small>平均（間を除く）</small><b>${r.avg != null ? esc(Math.round(r.avg)) : '－'}<span>字/分</span></b></div>` + k3;
  const b = C.band(r.cpm), lo = Math.round(r.cpm * 0.6), hi = Math.round(r.cpm * 1.4);
  const pct = v => (Math.min(100, Math.max(0, (v - lo) / (hi - lo) * 100))).toFixed(1);
  $('#bars').innerHTML = r.rows.map(x => {
    const c = C.classify(x.cpm, r.cpm);
    const word = c === 'fast' ? '速い' : c === 'slow' ? 'ゆっくり' : c === 'ok' ? '目安内' : '測れず';
    return `<div class="br" style="--lo:${esc(pct(b.lo))}%;--hi:${esc(pct(b.hi))}%"><span>第${esc(x.index + 1)}段落<br><small>${esc(x.chars)}字・${esc(C.fmtSec1(x.sec))}秒</small></span>`
      + `<div class="tr" role="img" aria-label="第${esc(x.index + 1)}段落 ${x.cpm != null ? esc(Math.round(x.cpm)) + '字/分' : '測れず'}（${esc(word)}）"><i class="${esc(c)}" style="width:${x.cpm != null ? esc(pct(x.cpm)) : 0}%"></i></div>`
      + `<b>${x.cpm != null ? esc(Math.round(x.cpm)) : '－'}</b></div>`;
  }).join('');
  $('#axis').innerHTML = `<span>${esc(lo)}</span><span>${esc(r.cpm)}</span><span>${esc(hi)}</span>`;
  $('#barNote').textContent = `単位は字/分。緑の帯＝想定（${r.cpm}字/分）の前後1割（${b.lo}〜${b.hi}字/分）。1割以上速い段落は朱、1割以上ゆっくりな段落は藍。0.3秒未満の段落は押し間違いとみなして速さを出しません。`;
  $('#gapBox').hidden = r.mode !== 'two';
  $('#gaps').innerHTML = r.gaps.length ? r.gaps.map(g => `<li class="${g.sec < C.SHORT_GAP ? 'short' : ''}"><span>第${esc(g.after + 1)}段落 → 第${esc(g.after + 2)}段落</span><b>${esc(C.fmtSec1(g.sec))}秒</b>${g.sec < C.SHORT_GAP ? '<small>短め</small>' : ''}</li>`).join('')
    : '<li><span>段落が1つだけのため、間はありません</span></li>';
  $('#tips').innerHTML = adv.tips.map(t => `<li class="${t.k === 'gap' || t.k === 'slow' ? 'a' : ''}">${esc(t.t)}</li>`).join('');
  $('#hist').innerHTML = hist.map(h => `<tr><td>${esc(fmtAt(h.at))}</td><td class="n">${esc(C.fmtTime(h.total))}</td><td class="n">${h.avg != null ? esc(Math.round(h.avg)) + '字/分' : '－'}</td><td class="n">${esc(h.rows.length)}/${esc(h.paraCount)}</td></tr>`).join('')
    || '<tr><td colspan="4">記録はありません</td></tr>';
}

/* ---- 画面の切り替え ---- */
const VIEWS = ['top', 'script', 'rec', 'result'];
let curView = '';
function show() {
  let v = location.hash.slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  if (curView === 'rec' && v !== 'rec') { stopTimer(); ses = null; }
  if (v === 'script') syncScript();
  if (v === 'rec' && !(curView === 'rec' && ses)) startRec(); // 同じ画面への二重の切り替えでは計測を消さない
  if (v === 'result') drawResult();
  VIEWS.forEach(x => $('#v-' + x).classList.toggle('on', x === v));
  $$('nav a[data-v]').forEach(a => a.dataset.v === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  curView = v;
  try { window.scrollTo(0, 0); } catch (e) {}
  if (v === 'rec' && sp && sp.paras.length) { try { $('#tapBtn').focus({preventScroll: true}); } catch (e) {} }
}

/* ---- 操作 ---- */
$('#txt').addEventListener('input', () => { st.text = $('#txt').value.slice(0, C.MAX_INPUT); drawEstimate(); scheduleGrid(); });
$('#spd').addEventListener('click', e => {
  const b = e.target.closest('[data-s]'); if (!b) return;
  st.cpm = +b.dataset.s; save(); syncScript();
});
const numSel = (id, key) => $(id).addEventListener('change', () => { st = C.normalizeSettings(Object.assign({}, st, {[key]: +$(id).value})); save(); syncScript(); });
numSel('#pp', 'paraPause'); numSel('#mp', 'markPause');
['#split', '#mode'].forEach(id => $(id).addEventListener('change', () => { st = C.normalizeSettings(Object.assign({}, st, {[id.slice(1)]: $(id).value})); save(); syncScript(); }));
['#cueOver', '#cueGap'].forEach(id => $(id).addEventListener('change', () => { st[id.slice(1)] = $(id).checked; save(); }));
$('#sampleBtn').addEventListener('click', () => { st.text = SAMPLE; save(); syncScript(); $('#txt').focus(); });
$('#tapBtn').addEventListener('click', doTap);
$('#undoBtn').addEventListener('click', () => { doUndo(); $('#tapBtn').focus(); });
$('#stopBtn').addEventListener('click', finish);
$('#clearHist').addEventListener('click', () => { hist = []; last = null; save(); drawResult(); });
document.addEventListener('click', e => {
  if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = 'top'; }
});
document.addEventListener('keydown', e => {
  if (curView !== 'rec' || !ses || !ses.n || e.altKey || e.ctrlKey || e.metaKey) return;
  const t = e.target, tag = t && t.tagName;
  if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
  const onControl = tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY';
  if (e.key === 'ArrowRight' || ((e.key === ' ' || e.key === 'Spacebar' || e.key === 'Enter') && !onControl)) {
    if (e.repeat) { e.preventDefault(); return; }
    e.preventDefault(); doTap();
  } else if (e.key === 'ArrowLeft' || (e.key === 'Backspace' && !onControl)) {
    e.preventDefault(); doUndo();
  } else if (e.key === 'Escape') {
    e.preventDefault(); if (ses.marks.length) finish();
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stopTimer(); else if (ses && (ses.phase === 'reading' || ses.phase === 'gap') && !timer) timer = setInterval(tick, 100); });

drawHero();
window.addEventListener('hashchange', show);
show();
})();
