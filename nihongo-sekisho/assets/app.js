/* ニホンゴ関所：画面の切り替え・テスト台の入力と判定表・書き出し・localStorage */
(function () {
'use strict';

const N = window.NihongoSekisho;
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const KEY = 'nihongo-sekisho:v1';
const VIEWS = ['top', 'test', 'export'];

let state = load();

/* ---------- 保存 ---------- */

function load() {
  try {
    return N.normalizeState(JSON.parse(localStorage.getItem(KEY) || 'null'));
  } catch (e) {
    return N.normalizeState(null);
  }
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }, 300);
}

/* ---------- 部品 ---------- */

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('on'), 2200);
}

/* ---------- トップの見本一覧 ---------- */

function renderPresetLinks() {
  const ul = $('#presetLinks');
  ul.textContent = '';
  for (const p of N.PRESETS) {
    const li = el('li');
    const a = el('a');
    a.href = `mihon/${p.id}.html`;
    a.append(document.createTextNode(p.name));
    a.append(el('span', 'mono', p.re));
    li.append(a);
    ul.append(li);
  }
}

/* ---------- テスト台 ---------- */

function fillPresetSelect() {
  const sel = $('#preset');
  sel.textContent = '';
  const own = el('option', '', '自分の式（見本を使わない）');
  own.value = '';
  sel.append(own);
  for (const p of N.PRESETS) {
    const o = el('option', '', p.name);
    o.value = p.id;
    sel.append(o);
  }
}

function applyPreset(id) {
  const p = N.presetById(id);
  if (!p) return;
  state.preset = p.id;
  state.re = p.re;
  state.cases = N.casesToText(p.cases);
  syncForm();
  save();
  update();
}

function syncForm() {
  const p = N.PRESETS.find((x) => x.re === state.re);
  $('#preset').value = p ? p.id : '';
  $('#re').value = state.re;
  $('#cases').value = state.cases;
  $('#optU').checked = state.u;
  $('#optNfkc').checked = state.nfkc;
}

function stamp(pass) {
  return el('span', 'stamp ' + (pass ? 'pass' : 'stop'), pass ? '通' : '止');
}

function renderResult() {
  const res = N.run(state.re, N.parseCases(state.cases), { u: state.u, nfkc: state.nfkc });
  const err = $('#reErr');
  const tbody = $('#rows');
  const sum = $('#sum');
  tbody.textContent = '';
  sum.textContent = '';
  if (state.re === '') {
    err.textContent = '';
    sum.append(el('p', 'sub', '正規表現を入れると、ここに判定が出ます。'));
    return;
  }
  if (res.error) {
    err.textContent = '式に誤りがあります：' + res.error;
    sum.append(el('p', 'sub', '式を直すと判定が出ます。'));
    return;
  }
  err.textContent = '';
  const s = res.summary;
  const chips = el('ul', 'chips');
  chips.append(chip(`${s.total} 件`, ''), chip(`通 ${s.passed}`, 'pass'), chip(`止 ${s.total - s.passed}`, 'stop'));
  if (s.expected) chips.append(chip(s.mismatched ? `想定と違う ${s.mismatched}` : '想定どおり', s.mismatched ? 'miss' : 'pass'));
  sum.append(chips);
  if (!s.expected && s.total) sum.append(el('p', 'hint', '行頭に「+ 」（通したい）や「- 」（弾きたい）を付けると、想定と違う行を朱で示します。'));
  if (!s.total) sum.append(el('p', 'sub', 'テスト文字列を1行に1つ入れてください。'));
  for (const r of res.rows) {
    const tr = el('tr', r.verdict === 'ng' ? 'miss' : '');
    tr.append(el('td', 'mono txt', N.visible(r.text)));
    const td = el('td');
    td.append(stamp(r.pass));
    tr.append(td);
    const ex = el('td', 'exp');
    if (r.expect === null) ex.textContent = '—';
    else {
      ex.append(document.createTextNode(r.expect ? '通したい' : '弾きたい'));
      ex.append(el('b', r.verdict === 'ok' ? 'ok' : 'ng', r.verdict === 'ok' ? '想定どおり' : '想定と違う'));
    }
    tr.append(ex);
    const why = el('td', 'why');
    if (!r.chars.length && !r.hints.length) why.textContent = '—';
    for (const c of r.chars) {
      const line = el('span', 'ch');
      line.append(el('b', 'mono', N.visible(c.ch)), el('code', '', c.code), document.createTextNode(c.note));
      why.append(line);
    }
    for (const h of r.hints) why.append(el('span', 'hintline', h));
    tr.append(why);
    tbody.append(tr);
  }
}

function chip(text, kind) {
  return el('li', kind, text);
}

/* ---------- 書き出し ---------- */

function renderNotes(ul, notes) {
  ul.textContent = '';
  for (const n of notes) ul.append(el('li', '', n));
}

function renderExport() {
  $('#curRe').textContent = state.re || '（まだ入っていません）';
  const err = $('#exErr');
  const body = $('#exBody');
  let error = '';
  if (state.re === '') error = 'テスト台で正規表現を入れてください。';
  else {
    try { new RegExp(state.re, 'u'); } catch (e) { error = '式に誤りがあるため書き出せません：' + e.message; }
  }
  err.textContent = error;
  body.hidden = Boolean(error);
  if (error) return;
  const p = N.PRESETS.find((x) => x.re === state.re);
  const title = p ? p.title : '';
  const js = N.toJS(state.re, { nfkc: state.nfkc });
  const php = N.toPHP(state.re, { nfkc: state.nfkc });
  const html = N.toHTML(state.re, title);
  $('#exJs').textContent = js.code;
  $('#exPhp').textContent = php.code;
  $('#exHtml').textContent = html.code;
  renderNotes($('#exJsNotes'), [
    'u フラグを付けています。4バイトの文字を1字として扱い、\\p{…} を使えるようにするためです。',
  ].concat(state.nfkc ? ['テスト台と同じく、NFKC で正規化してから判定します。'] : []));
  renderNotes($('#exPhpNotes'), php.notes.length ? php.notes : ['そのまま使える式でした（u 修飾子だけを付けています）。']);
  const htmlNotes = html.notes.concat(['値が空のときは pattern では判定されません。必須にするなら required を付けます。']);
  if (state.nfkc) htmlNotes.push('pattern 属性は正規化せずに判定します。全角数字などを通したいなら、送信前にスクリプトで直すか、サーバー側で正規化します。');
  renderNotes($('#exHtmlNotes'), htmlNotes);
  const chk = N.checkHTML(state.re, N.parseCases(state.cases));
  const line = $('#exHtmlCheck');
  line.className = 'check-line';
  if (!chk.supported) line.textContent = 'このブラウザは v フラグに対応していないため、pattern 属性での結果を確かめられませんでした。';
  else if (chk.error) { line.textContent = 'pattern 属性（v フラグ）では式が読めません：' + chk.error; line.classList.add('bad'); }
  else if (chk.diffs.length) {
    line.textContent = `テスト文字列のうち ${chk.diffs.length} 件で、pattern 属性での結果がテスト台と違います：` + chk.diffs.slice(0, 5).map((d) => `「${N.visible(d.text)}」`).join('、');
    line.classList.add('bad');
  } else { line.textContent = 'テスト台の文字列は、pattern 属性（v フラグ）でも同じ判定になりました。'; line.classList.add('good'); }
}

async function copy(id) {
  const text = $('#' + id).textContent;
  try {
    await navigator.clipboard.writeText(text);
    toast('コピーしました');
  } catch (e) {
    const range = document.createRange();
    range.selectNodeContents($('#' + id));
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    toast('コピーできませんでした。選んだ部分を手でコピーしてください');
  }
}

/* ---------- 画面の切り替え ---------- */

function route() {
  const raw = decodeURIComponent(location.hash.slice(1));
  const [view, arg] = raw.split('/');
  if (view === 'test' && arg && N.presetById(arg)) {
    applyPreset(arg);
    history.replaceState(null, '', '#test');
  }
  const v = VIEWS.includes(view) ? view : 'top';
  for (const s of $$('.view')) s.classList.toggle('on', s.id === 'v-' + v);
  for (const a of $$('.bar nav a[data-v]')) {
    if (a.dataset.v === v) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (v === 'export') renderExport();
  if (v === 'test') renderResult();
  if (VIEWS.includes(view) && view !== 'top') window.scrollTo(0, 0);
}

function update() {
  renderResult();
  if ($('#v-export').classList.contains('on')) renderExport();
}

/* ---------- 入力 ---------- */

let inputTimer = 0;
function onInput() {
  state.re = $('#re').value.slice(0, N.MAX_RE);
  state.cases = $('#cases').value.slice(0, N.MAX_CASES_TEXT);
  state.u = $('#optU').checked;
  state.nfkc = $('#optNfkc').checked;
  const p = N.PRESETS.find((x) => x.re === state.re);
  if (p) state.preset = p.id;
  $('#preset').value = p ? p.id : '';
  save();
  clearTimeout(inputTimer);
  inputTimer = setTimeout(update, 120);
}

function bind() {
  $('#f').addEventListener('submit', (e) => e.preventDefault());
  for (const id of ['#re', '#cases']) $(id).addEventListener('input', onInput);
  for (const id of ['#optU', '#optNfkc']) $(id).addEventListener('change', onInput);
  $('#preset').addEventListener('change', (e) => {
    if (e.target.value) applyPreset(e.target.value);
    else { state.preset = ''; save(); }
  });
  $('#addTraps').addEventListener('click', () => {
    const have = new Set(N.parseCases(state.cases).map((c) => c.text));
    const add = N.TRAPS.filter((t) => !have.has(t));
    state.cases = (state.cases.replace(/\n+$/, '') + (state.cases.trim() ? '\n' : '') + add.join('\n')).slice(0, N.MAX_CASES_TEXT);
    $('#cases').value = state.cases;
    save();
    update();
    toast(add.length ? `落とし穴の文字列を ${add.length} 件足しました` : '落とし穴の文字列はすべて入っています');
  });
  $('#resetCases').addEventListener('click', () => {
    const p = N.presetById(state.preset) || N.PRESETS[0];
    applyPreset(p.id);
    toast(`「${p.name}」の式と例に戻しました`);
  });
  $('#clearCases').addEventListener('click', () => {
    state.cases = '';
    $('#cases').value = '';
    save();
    update();
  });
  for (const b of $$('[data-copy]')) b.addEventListener('click', () => copy(b.dataset.copy));
  window.addEventListener('hashchange', route);
}

fillPresetSelect();
renderPresetLinks();
syncForm();
bind();
route();
})();
