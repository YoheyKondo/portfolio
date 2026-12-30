/* ハコイリ算の画面。計算は hakoiri.js（window.Hakoiri）に任せ、ここでは入力・表示・画面の切り替えだけを行う。
   入力は保存しない（localStorage も使わない）。コピーしたリンクのクエリからだけ条件を読み込む */
(function () {
'use strict';
const H = window.Hakoiri;
const $ = id => document.getElementById(id);
const VIEWS = ['top', 'calc', 'reverse', 'guides'];

let st = H.fromQuery(location.search) || { ...H.DEFAULTS };
st = H.normalize(st);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function option(value, label) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = label;
  return o;
}

function ctxIndex(k) {
  let best = 0;
  H.CTX_STEPS.forEach((v, i) => { if (Math.abs(v - k) < Math.abs(H.CTX_STEPS[best] - k)) best = i; });
  return best;
}

function ctxLabel(k) { return `${H.fmtCtx(Math.round(k * 1024))} トークン`; }

/* ---------- 入力欄の準備 ---------- */
function fillSelects() {
  const cls = $('cls');
  H.SIZE_CLASSES.forEach(c => cls.append(option(c.id, c.label)));
  cls.append(option('custom', '自分で入れる'));
  H.QUANTS.forEach(q => $('quant').append(option(q.id, `${q.label}（実効 約${q.bits}ビット）`)));
  for (const id of ['kvType', 'rKvType']) H.KV_TYPES.forEach(k => $(id).append(option(k.id, k.label)));
  const hint = $('bwHint');
  hint.append(option('', '目安から選ぶ'));
  H.BANDWIDTH_HINTS.forEach(b => hint.append(option(String(b.value), `${b.label}：約${b.value}GB/秒`)));
  for (const [boxId, name] of [['memType', 'memType'], ['rMemType', 'rMemType']]) {
    const box = $(boxId);
    H.MEMORY_TYPES.forEach(m => {
      const lab = el('label');
      const inp = document.createElement('input');
      inp.type = 'radio';
      inp.name = name;
      inp.value = m.id;
      const span = el('span', '', m.short);
      lab.append(inp, span);
      box.append(lab);
    });
  }
  const chips = $('memChips');
  [8, 16, 24, 32, 48, 64, 96, 128, 192].forEach(g => {
    const b = el('button', 'chip', `${g}GB`);
    b.type = 'button';
    b.dataset.gb = String(g);
    chips.append(b);
  });
}

// st を入力欄に書き戻す。入力中の欄（focus があるもの）は、打ちかけの値を消さないように触らない
function syncForms() {
  const set = (id, v) => { const e = $(id); if (e && document.activeElement !== e) e.value = String(v); };
  set('cls', st.classId);
  set('total', st.total);
  set('active', st.active);
  set('quant', st.quant);
  $('moe').checked = st.moe;
  $('activeWrap').hidden = !st.moe;
  set('ctx', ctxIndex(st.ctxK));
  set('rCtx', ctxIndex(st.ctxK));
  $('ctxOut').textContent = ctxLabel(st.ctxK);
  $('rCtxOut').textContent = ctxLabel(st.ctxK);
  set('kvType', st.kvType);
  set('rKvType', st.kvType);
  set('layers', st.layers);
  set('kvHeads', st.kvHeads);
  set('headDim', st.headDim);
  set('memGB', st.memGB);
  set('rMemGB', st.memGB);
  set('bw', st.bandwidth);
  set('rBw', st.bandwidth);
  for (const name of ['memType', 'rMemType']) {
    document.querySelectorAll(`input[name="${name}"]`).forEach(r => { r.checked = r.value === st.memType; });
  }
  document.querySelectorAll('#memChips .chip').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.gb === st.memGB)));
  const hit = H.BANDWIDTH_HINTS.find(b => b.value === st.bandwidth);
  set('bwHint', hit ? String(hit.value) : '');
}

/* ---------- 帯グラフ ---------- */
function drawGauge(box, r) {
  box.textContent = '';
  const scale = Math.max(r.used, r.cap) * 1.08 || 1;
  const pct = x => `${Math.max(0, x / scale * 100).toFixed(2)}%`;
  const track = el('div', 'track');
  // 区分のクラス名に g- を付ける。単に w とすると、ページの幅をそろえる .w（margin:auto）と重なり、帯に隙間ができる
  for (const [cls, v] of [['g-w', r.weights], ['g-kv', r.kv], ['g-ov', r.overhead]]) {
    const seg = el('i', cls);
    seg.style.width = pct(v);
    track.append(seg);
  }
  const capLine = el('span', 'cap');
  capLine.style.left = pct(r.cap);
  const capLabel = el('span', 'caplabel', `上限 ${H.fmtGB(r.cap)}GB`);
  capLabel.style.left = pct(r.cap);
  // 線が端に近いと、中央そろえのラベルが帯からはみ出すので、端では片側にそろえる
  if (r.cap / scale > 0.7) capLabel.classList.add('end');
  else if (r.cap / scale < 0.15) capLabel.classList.add('start');
  box.append(capLabel, track, capLine);
  box.setAttribute('aria-label', `使用 ${H.fmtGB(r.used)}GB（重み ${H.fmtGB(r.weights)}GB、KV キャッシュ ${H.fmtGB(r.kv)}GB、余裕分 ${H.fmtGB(r.overhead)}GB）、上限 ${H.fmtGB(r.cap)}GB`);
}

function verdictText(r) {
  if (r.state === 'fit') return '載ります';
  if (r.state === 'tight') return 'ぎりぎり載ります';
  return 'このままでは載りません';
}

function setVerdict(e, r) {
  e.textContent = verdictText(r);
  e.className = `verdict ${r.state}`;
}

/* ---------- 試算の結果 ---------- */
function renderCalc() {
  const r = H.estimate(st);
  setVerdict($('verdict'), r);
  $('used').textContent = H.fmtGB(r.used);
  // 狭い画面では結果が入力欄の下になるので、画面の下に判定だけを出しておく
  $('miniVerdict').textContent = verdictText(r);
  $('mini').className = `mini ${r.state}`;
  $('miniUsage').textContent = `${H.fmtGB(r.used)} / ${H.fmtGB(r.cap)} GB`;
  $('cap').textContent = H.fmtGB(r.cap);
  drawGauge($('gauge'), r);

  const legend = $('legend');
  legend.textContent = '';
  for (const [cls, name, v] of [
    ['g-w', `重み（${r.input.total}B × ${r.quant.bits}ビット）`, r.weights],
    ['g-kv', `KV キャッシュ（${H.fmtCtx(r.tokens)} トークン）`, r.kv],
    ['g-ov', '実行時の余裕分', r.overhead],
  ]) {
    const row = el('div');
    const dt = el('dt');
    dt.append(el('span', `sw ${cls}`), document.createTextNode(name));
    const dd = el('dd', 'num', `${H.fmtGB(v)} GB`);
    row.append(dt, dd);
    legend.append(row);
  }

  const sp = $('speed');
  sp.textContent = '';
  sp.append(el('span', 'num', `${H.fmtTps(r.speed.full)}〜${H.fmtTps(r.speed.empty)}`), document.createTextNode(' トークン/秒'));
  const word = r.state === 'over'
    ? '載らないと、メインメモリやディスクへのあふれで大きく遅くなります'
    : `${H.speedWord(r.speed.empty)}（文脈が空のとき）〜${H.speedWord(r.speed.full)}（満杯のとき）`;
  sp.append(el('small', '', word));

  const mc = $('maxCtx');
  mc.textContent = '';
  if (r.maxCtxTokens >= 1024) {
    mc.append(el('span', 'num', H.fmtCtx(r.maxCtxTokens)), document.createTextNode(' トークン'));
    mc.append(el('small', '', 'モデル自体が扱える長さを超えては使えません'));
  } else {
    mc.append(el('span', '', '重みだけで上限に届きます'));
  }

  $('perTokenOut').textContent = `1トークンあたりの KV キャッシュ：${(r.perToken / 1024).toFixed(0)} KiB（${H.fmtCtx(r.tokens)} トークンで ${H.fmtGB(r.kv)} GB）`;
  const mt = H.memTypeOf(st.memType);
  $('capRule').textContent = `${mt.short}は、${mt.rule}を使える上限の目安にしています（${st.memGB}GB → ${H.fmtGB(r.cap)}GB）。`;

  const tips = $('tips');
  tips.textContent = '';
  for (const t of H.suggestions(st)) {
    const li = el('li');
    let text = '';
    if (t.kind === 'quant') text = `量子化を「${t.quant.label}」にすると ${H.fmtGB(t.result.used)}GB で載ります。`;
    if (t.kind === 'ctx') text = `文脈を ${t.ctxK}k トークンまでにすると ${H.fmtGB(t.result.used)}GB で載ります。`;
    if (t.kind === 'kv') text = `KV キャッシュを8ビットにすると ${H.fmtGB(t.result.used)}GB に減ります（対応する実行ソフトの場合）。`;
    li.append(el('span', '', text));
    const b = el('button', 'btn small ghost', 'これにする');
    b.type = 'button';
    b.dataset.tip = t.kind;
    if (t.kind === 'quant') b.dataset.value = t.quant.id;
    if (t.kind === 'ctx') b.dataset.value = String(t.ctxK);
    if (t.kind === 'kv') b.dataset.value = t.kvType.id;
    li.append(b);
    tips.append(li);
  }
  if (r.state === 'over' && st.memType === 'gpu') {
    tips.append(el('li', 'plain', 'あふれた層をメインメモリに置ける実行ソフトもありますが、その分は大きく遅くなります。'));
  }
}

/* ---------- 逆算 ---------- */
function renderReverse() {
  const rv = H.reverse(st);
  const mt = H.memTypeOf(st.memType);
  $('limCap').textContent = `${mt.short} ${st.memGB}GB のうち、上限 ${H.fmtGB(rv.cap)}GB（${mt.rule}）に、文脈 ${ctxLabel(st.ctxK)}の KV キャッシュと余裕分を含めて収まる大きさです。`;
  const lim = $('limits');
  lim.textContent = '';
  for (const l of rv.limits) {
    const li = el('li');
    li.append(el('span', 'q', l.quant.label));
    if (l.maxB >= 0.5) {
      const b = el('b', 'num', `約${H.fmtB(l.maxB)}B`);
      li.append(b, el('span', 'u', 'まで'));
    } else {
      li.append(el('b', 'none', '載りません'));
    }
    lim.append(li);
  }

  const list = $('rvlist');
  list.textContent = '';
  for (const row of rv.rows) {
    const c = row.cls;
    const li = el('li', 'card rv');
    const head = el('div', 'rvhead');
    head.append(el('h3', '', c.label));
    const perToken = H.kvBytesPerToken(c.layers, c.kvHeads, c.headDim, H.kvTypeOf(st.kvType).bytes);
    head.append(el('span', 'meta', `${c.kind === 'moe' ? 'MoE' : '密'}・KV ${Math.round(perToken / 1024)}KiB/トークン`));
    li.append(head);
    const cells = el('div', 'cells');
    row.cells.forEach(r => {
      const cell = el('div', `cell ${r.state}`);
      cell.append(el('span', 'q', r.quant.label.replace('（量子化なし）', '').replace('前後', '')));
      cell.append(el('b', '', r.state === 'over' ? '不足' : H.STATE_WORDS[r.state]));
      cell.append(el('span', 'num gb', `${H.fmtGB(r.used)}GB`));
      cells.append(cell);
    });
    li.append(cells);
    const q4 = row.cells[H.REVERSE_QUANTS.indexOf('q4')];
    const foot = el('div', 'rvfoot');
    foot.append(el('span', '', `4ビット前後で約${H.fmtTps(q4.speed.full)}〜${H.fmtTps(q4.speed.empty)} トークン/秒（${H.speedWord(q4.speed.empty)}）`));
    const b = el('button', 'btn small ghost', 'この区分で試算');
    b.type = 'button';
    b.dataset.cls = c.id;
    foot.append(b);
    li.append(foot);
    list.append(li);
  }
}

/* ---------- 表紙の例 ---------- */
function renderSample() {
  const r = H.estimate({ ...H.DEFAULTS, moe: true });
  const v = $('sampleVerdict');
  v.textContent = '';
  v.className = `verdict ${r.state}`;
  v.append(document.createTextNode(verdictText(r)));
  v.append(el('small', '', ` 使用 ${H.fmtGB(r.used)} ／ 上限 ${H.fmtGB(r.cap)} GB`));
  drawGauge($('sampleGauge'), r);
}

function renderAll() {
  syncForms();
  renderCalc();
  renderReverse();
}

/* ---------- 入力 ---------- */
function applyClass(id) {
  const c = H.SIZE_CLASSES.find(x => x.id === id);
  if (!c) { st.classId = 'custom'; return; }
  Object.assign(st, {
    classId: c.id, total: c.total, active: c.active, moe: c.kind === 'moe',
    layers: c.layers, kvHeads: c.kvHeads, headDim: c.headDim,
  });
}

function update(patch) {
  st = H.normalize({ ...st, ...patch });
  renderAll();
}

const MODEL_FIELDS = { total: 'total', active: 'active', layers: 'layers', kvHeads: 'kvHeads', headDim: 'headDim' };

document.addEventListener('input', e => {
  const t = e.target;
  const id = t.id;
  // 数を打っている途中（空や「0.」）は計算に使わない。正しい数になったときだけ反映する
  const n = t.type === 'number' ? Number(t.value) : NaN;
  if (MODEL_FIELDS[id]) {
    if (t.value === '' || !Number.isFinite(n) || n <= 0) return;
    update({ [MODEL_FIELDS[id]]: n, classId: 'custom' });
  } else if (id === 'memGB' || id === 'rMemGB') {
    if (t.value === '' || !(n > 0)) return;
    update({ memGB: n });
  } else if (id === 'bw' || id === 'rBw') {
    if (t.value === '' || !(n > 0)) return;
    update({ bandwidth: n });
  } else if (id === 'ctx' || id === 'rCtx') {
    update({ ctxK: H.CTX_STEPS[+t.value] || H.DEFAULTS.ctxK });
  }
});

document.addEventListener('change', e => {
  const t = e.target;
  const id = t.id;
  if (id === 'cls') { applyClass(t.value); update({}); }
  else if (id === 'quant') update({ quant: t.value });
  else if (id === 'kvType' || id === 'rKvType') update({ kvType: t.value });
  else if (id === 'moe') update({ moe: t.checked, active: t.checked ? Math.min(st.active, st.total) : st.total, classId: 'custom' });
  else if (id === 'bwHint' && t.value) update({ bandwidth: +t.value });
  else if (t.name === 'memType' || t.name === 'rMemType') update({ memType: t.value });
  else if (t.type === 'number') syncForms(); // 欄を離れたら、範囲に寄せた値を見せ直す
});

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.gb) update({ memGB: +b.dataset.gb });
  else if (b.dataset.tip === 'quant') update({ quant: b.dataset.value });
  else if (b.dataset.tip === 'ctx') update({ ctxK: +b.dataset.value });
  else if (b.dataset.tip === 'kv') update({ kvType: b.dataset.value });
  else if (b.dataset.cls) { applyClass(b.dataset.cls); update({}); location.hash = 'calc'; }
  else if (b.id === 'copy') copy();
  else if (b.id === 'mini') {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    $('h-res').parentElement.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }
});

/* ---------- コピー ---------- */
let toastTimer = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
}

function shareUrl() {
  const base = location.href.split('#')[0].split('?')[0];
  return `${base}?${H.toQuery(st)}#calc`;
}

async function copy() {
  const text = `${H.summary(st)}\n${shareUrl()}`;
  const fb = $('copyFallback');
  try {
    await navigator.clipboard.writeText(text);
    fb.hidden = true;
    $('copyFallbackL').hidden = true;
    toast('条件と結果をコピーしました');
  } catch (err) {
    fb.value = text;
    fb.hidden = false;
    $('copyFallbackL').hidden = false;
    fb.focus();
    fb.select();
  }
}

/* ---------- 画面の切り替え ---------- */
function show() {
  const h = location.hash.slice(1);
  const v = VIEWS.includes(h) ? h : 'top';
  VIEWS.forEach(x => $(`v-${x}`).classList.toggle('on', x === v));
  document.querySelectorAll('.bar nav a').forEach(a => {
    if (a.getAttribute('href') === `#${v}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

fillSelects();
renderSample();
renderAll();
window.addEventListener('hashchange', show);
show();
})();
