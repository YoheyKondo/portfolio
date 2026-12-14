(() => {
'use strict';
const C = window.CsvCore;
const KEY = 'csv-kenpindai-v1';
// 処理はすべてメインスレッドで同期して行うため、大きすぎるファイルは受け付けない
const MAX_BYTES = 20 * 1024 * 1024;
const WARN_BYTES = 10 * 1024 * 1024;
const BIG_MSG = 'ファイルが大きいため、処理に時間がかかることがあります。その間は画面が止まったように見えます。';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = n => Number(n).toLocaleString('ja-JP');

/* 書き出しの設定だけを保存する（ファイルの中身は保存しない）。壊れた値は既定値に戻す */
const OUTS = ['xlsx', 'bom', 'sjis', 'utf8'];
const DEF = { out: 'xlsx', nl: true, trim: true, pad: true, blank: true, dedupe: false, kana: false, digits: false, date: 'keep', numeric: true, formula: true, eol: 'crlf', delim: 'same' };
const BOOLS = ['nl', 'trim', 'pad', 'blank', 'dedupe', 'kana', 'digits', 'numeric', 'formula'];
const OUT_DELIMS = ['same', ',', 'tab', ';', '|'];
let opt = Object.assign({}, DEF);
try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (OUTS.includes(v.out)) opt.out = v.out;
    BOOLS.forEach(k => { if (typeof v[k] === 'boolean') opt[k] = v[k]; });
    if (['keep', 'iso', 'slash'].includes(v.date)) opt.date = v.date;
    if (['crlf', 'lf'].includes(v.eol)) opt.eol = v.eol;
    if (OUT_DELIMS.includes(v.delim)) opt.delim = v.delim;
  }
} catch (e) { /* 読めないときは既定値のまま */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch (e) { /* 保存できなくても使える */ } };

/* 読み込んだファイル（メモリの中だけ） */
let file = null;          // {name, bytes}
let cur = null;           // CsvCore.inspect の結果
let readOpt = { enc: 'auto', delim: 'auto', header: true };
let sel = null;           // 選んでいる問題の id
let last = null;          // 最後に書き出したもの {name, mime, parts, repl, rows, size, warn}

function baseName(n) {
  const b = String(n || 'data').replace(/\.[^.]{1,5}$/, '').replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_').trim();
  return (b || 'data').slice(0, 80);
}

/* ---------- 読み込み ---------- */
function loadBytes(bytes, name) {
  file = { name: String(name || 'data.csv'), bytes };
  readOpt = { enc: 'auto', delim: 'auto', header: readOpt.header };
  last = null;
  runInspect();
  if (location.hash === '#check') show(); else location.hash = 'check';
}
function runInspect() {
  const o = { enc: readOpt.enc, delim: readOpt.delim === 'tab' ? '\t' : readOpt.delim, header: readOpt.header };
  cur = C.inspect(file.bytes, o);
  sel = null;
}
function readFile(f) {
  const msg = $('#loadMsg');
  if (!f) return;
  if (f.size > MAX_BYTES) { msg.textContent = 'ファイルが大きすぎます（20MBまで）。分けてから読み込んでください。'; return; }
  const big = f.size > WARN_BYTES;
  msg.textContent = big ? '読み込んでいます…' + BIG_MSG : '読み込んでいます…';
  const fr = new FileReader();
  fr.onload = () => {
    const run = () => {
      try { loadBytes(new Uint8Array(fr.result), f.name); msg.textContent = ''; }
      catch (e) { msg.textContent = '読み込めませんでした。CSV などのテキストファイルか確かめてください。'; }
    };
    // 大きいファイルは、知らせを画面に出してから処理を始める
    if (big) setTimeout(run, 50); else run();
  };
  fr.onerror = () => { msg.textContent = 'ファイルを読めませんでした。もう一度選んでください。'; };
  fr.readAsArrayBuffer(f);
}
$('#file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; readFile(f); });
const drop = $('#drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('over')));
drop.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; readFile(f); });
// 枠の外に落としたときに、ブラウザがファイルを開いてページを離れないようにする
['dragover', 'drop'].forEach(t => window.addEventListener(t, e => { if (!drop.contains(e.target)) e.preventDefault(); }));

const SAMPLE = [
  '品番,商品名,型番,サイズ,社内コード,ロット番号,入荷日,単価,備考',
  '00123,ステンレス保存容器 S,KT20,1-2,0045,202612090000001234,2026/12/01,880,食洗機可',
  '00124,ステンレス保存容器 M,KT21,3/4,0046,202612090000001235,2026/12/01,1080,ﾌﾀ別売',
  '00125,\u{20BB7}祥ブレンド茶 50g,MAR1,,0102,202612090000001236,2026-12-03,1200,"季節限定\n12月入荷"',
  '00126,木製まな板 角型,WD08,2-3,0047,202612090000001237,2026/12/4,2400,ｻｲｽﾞ違いあり ',
  '00127,髙品質ふきん 3枚組,FK03,,0210,２０２６１２０９００００００１２３８,2026/12/05,450,',
  '00124,ステンレス保存容器 M,KT21,3/4,0046,202612090000001235,2026/12/01,1080,ﾌﾀ別売',
  '00128,ガラス計量カップ,12E3,,0311,202612090000001239,2026/12/06,980'
].join('\r\n').replace('2026/12/05,450,\r\n', '2026/12/05,450,\n') + '\r\n';
$('#sample').addEventListener('click', () => loadBytes(new TextEncoder().encode(SAMPLE), 'サンプル_商品一覧.csv'));

/* ---------- 表示の部品 ---------- */
function shown(v, max) {
  // 改行・前後の空白を見えるようにした断片の配列 [{t, mk}]
  let s = String(v);
  let cut = false;
  if (s.length > max) { s = s.slice(0, max); cut = true; }
  const out = [];
  const lead = /^[ \t\u3000]+/.exec(s), trail = /[ \t\u3000]+$/.exec(s);
  let body = s;
  if (lead) { out.push({ t: '␣'.repeat(lead[0].length), mk: 1 }); body = body.slice(lead[0].length); }
  let tail = '';
  if (trail && body.length) { tail = '␣'.repeat(Math.min(trail[0].length, body.length)); body = body.slice(0, body.length - trail[0].length); }
  body.split(/\r\n|\r|\n/).forEach((p, i) => { if (i) out.push({ t: '↵', mk: 1 }); if (p) out.push({ t: p }); });
  if (tail) out.push({ t: tail, mk: 1 });
  if (cut) out.push({ t: '…', mk: 1 });
  return out;
}
function cellTd(v, cls, title) {
  const td = document.createElement('td');
  td.className = 'mono' + (cls ? ' ' + cls : '');
  if (title) td.title = title;
  shown(v, 80).forEach(p => {
    if (p.mk) { const sp = document.createElement('span'); sp.className = 'mk'; sp.textContent = p.t; td.appendChild(sp); }
    else td.appendChild(document.createTextNode(p.t));
  });
  return td;
}
function headRow(an, extraFirst) {
  const tr = document.createElement('tr');
  const th0 = document.createElement('th'); th0.textContent = extraFirst; th0.className = 'rn'; th0.scope = 'col'; tr.appendChild(th0);
  for (let c = 0; c < an.maxCol; c++) {
    const th = document.createElement('th'); th.scope = 'col';
    th.appendChild(document.createTextNode(an.names[c]));
    (an.colTags[c] || []).forEach(t => {
      const sp = document.createElement('span'); sp.className = 'tag' + (t.lv === 'w' ? ' w' : ''); sp.textContent = t.tag; th.appendChild(sp);
    });
    tr.appendChild(th);
  }
  return tr;
}

/* ---------- 検品結果 ---------- */
function syncBig() {
  const big = !!(file && file.bytes.length > WARN_BYTES);
  $$('[data-big]').forEach(el => { el.hidden = !big; el.textContent = big ? BIG_MSG : ''; });
}
function encText(d) {
  let s = C.ENC_LABEL[d.enc] || d.enc;
  if (d.bom) s += '（BOM付き）';
  else if (d.enc === 'utf-8') s += '（BOMなし）';
  if (readOpt.enc === 'auto' && d.enc === 'shift_jis') s += '・推定';
  if (readOpt.enc !== 'auto') s += '・指定';
  return s;
}
function renderCheck() {
  const an = cur.an, d = cur.dec;
  $('#ckTitle').textContent = an.issues.length ? `検品結果：${an.issues.length}種類・${num(an.total)}か所` : (cur.parsed.rows.length ? '検品結果：問題は見つかりませんでした' : '検品結果：中身のないファイルです');
  const bar = $('#fileBar');
  bar.textContent = '';
  const add = (t, b) => { const el = document.createElement(b ? 'b' : 'span'); el.textContent = t; bar.appendChild(el); };
  add(file.name, true);
  add('文字コード: ' + encText(d));
  add(num(an.dataRows) + '行 × ' + num(an.ncol) + '列' + (an.header ? '（見出しを除く）' : ''));
  add('区切り: ' + (C.DELIM_LABEL[cur.delim] || cur.delim));
  add('改行: ' + C.eolLabel(cur.parsed.eol));
  $('#encSel').value = readOpt.enc; $('#delSel').value = readOpt.delim; $('#hdr').checked = readOpt.header;
  syncBig();

  const box = $('#issues');
  if (!an.issues.length) {
    box.innerHTML = '<p class="okmsg">見つかった問題はありません。そのまま書き出して、形式だけ変えることもできます。</p>';
  } else {
    box.innerHTML = an.issues.map(i => `<button type="button" class="is${i.lv === 'w' ? ' warn' : ''}" aria-pressed="${sel === i.id}" data-i="${esc(i.id)}"><span class="dot" aria-hidden="true"></span><b>${esc(i.title)}</b><span class="n">${esc(num(i.count))}</span><small>${esc(i.sub || '')}</small><small class="desc">${esc(i.desc)}</small></button>`).join('');
  }
  renderTable();
}
function renderTable() {
  const an = cur.an, rows = cur.parsed.rows, lines = cur.parsed.rowLine;
  const tbl = $('#tbl');
  tbl.textContent = '';
  const thead = document.createElement('thead');
  thead.appendChild(headRow(an, '行'));
  tbl.appendChild(thead);
  const first = an.header ? 1 : 0;
  const issue = sel ? an.issues.find(i => i.id === sel) : null;
  let show = [], hitCells = null, hitRows = null, cols = null;
  if (issue) {
    hitCells = new Set(issue.cells.map(([r, c]) => r + ',' + c));
    hitRows = new Set(issue.rows);
    cols = issue.colIdx.length ? new Set(issue.colIdx) : null;
    const rs = new Set();
    issue.cells.forEach(([r]) => rs.add(r)); issue.rows.forEach(r => rs.add(r));
    show = [...rs].sort((a, b) => a - b).slice(0, 20);
    $('#pvTitle').textContent = `「${issue.title}」の行（${show.length < rs.size ? '最初の' : ''}${show.length}行）`;
  } else {
    for (let r = first; r < rows.length && show.length < 20; r++) show.push(r);
    $('#pvTitle').textContent = '先頭20行のプレビュー';
  }
  const tb = document.createElement('tbody');
  show.forEach(r => {
    const tr = document.createElement('tr');
    if (hitRows && hitRows.has(r)) tr.className = 'hitrow';
    const th = document.createElement('th'); th.scope = 'row'; th.className = 'rn'; th.textContent = lines[r] || r + 1; tr.appendChild(th);
    for (let c = 0; c < Math.max(an.maxCol, rows[r].length); c++) {
      if (c >= rows[r].length) { const td = document.createElement('td'); td.className = 'gap'; td.title = 'この行には、この列の値がありません'; tr.appendChild(td); continue; }
      let cls = '';
      if (issue) {
        if (hitCells.has(r + ',' + c)) cls = 'hit';
        else if (cols && !cols.has(c)) cls = 'dim';
      }
      tr.appendChild(cellTd(rows[r][c], cls));
    }
    tb.appendChild(tr);
  });
  if (!show.length) {
    const tr = document.createElement('tr'); const td = document.createElement('td');
    td.colSpan = an.maxCol + 1; td.textContent = issue ? 'この問題は見出し行か、ファイル全体にかかわるものです。' : '表示できる行がありません。';
    tr.appendChild(td); tb.appendChild(tr);
  }
  tbl.appendChild(tb);
}
$('#issues').addEventListener('click', e => {
  const b = e.target.closest('[data-i]'); if (!b) return;
  sel = sel === b.dataset.i ? null : b.dataset.i;
  $$('#issues [data-i]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.i === sel)));
  renderTable();
});
$('#encSel').addEventListener('change', () => { readOpt.enc = $('#encSel').value; runInspect(); renderCheck(); });
$('#delSel').addEventListener('change', () => { readOpt.delim = $('#delSel').value; runInspect(); renderCheck(); });
$('#hdr').addEventListener('change', () => { readOpt.header = $('#hdr').checked; runInspect(); renderCheck(); });

/* ---------- 書き出しの設定と見本 ---------- */
const NOTES = {
  xlsx: '危ない列は「文字列」のセルとして保存します。受け取った人がダブルクリックで開いても値は変わりません。黄色は直したセルです（マウスを重ねると元の値が出ます）。',
  bom: '赤字は、表計算ソフトでそのまま開くと変わってしまうおそれのある値です。CSVのまま渡す場合は、開く側で取り込み方を変えるか、.xlsx を選んでください。黄色は直したセルです。',
  sjis: '黄色は直したセルや、Shift_JISにない文字を置き換えたセルです。見た目が近い文字がないものは「〓」にし、置き換えた場所の一覧を一緒に作ります。',
  utf8: 'BOMを付けずにUTF-8で書き出します。黄色は直したセルです。'
};
function outDelim() {
  return opt.delim === 'same' ? cur.delim : opt.delim === 'tab' ? '\t' : opt.delim;
}
const delimName = d => C.DELIM_LABEL[d] || d;
function syncFix() {
  $$('input[name=out]').forEach(r => { r.checked = r.value === opt.out; });
  BOOLS.forEach(k => { const el = $('#o-' + k); if (el) el.checked = opt[k]; });
  $('#o-date').value = opt.date; $('#o-eol').value = opt.eol; $('#o-delim').value = opt.delim;
  $('#o-delim option[value=same]').textContent = '読み込んだファイルと同じ（' + delimName(cur.delim) + '）';
  syncBig();
  $$('[data-only]').forEach(el => { el.hidden = el.dataset.only === 'xlsx' ? opt.out !== 'xlsx' : opt.out === 'xlsx'; });
  const counts = {};
  cur.an.issues.forEach(i => { counts[i.id] = i.count; });
  $$('[data-cnt]').forEach(el => { const n = counts[el.dataset.cnt]; el.textContent = n ? num(n) + (['colcount', 'blank', 'dup'].includes(el.dataset.cnt) ? '行' : 'セル') : ''; });
}
function readFix() {
  const r = $('input[name=out]:checked'); if (r && OUTS.includes(r.value)) opt.out = r.value;
  BOOLS.forEach(k => { const el = $('#o-' + k); if (el) opt[k] = el.checked; });
  opt.date = $('#o-date').value; opt.eol = $('#o-eol').value;
  const dl = $('#o-delim').value; if (OUT_DELIMS.includes(dl)) opt.delim = dl;
}
function renderPrev() {
  const an = cur.an;
  const part = { rows: cur.parsed.rows.slice(0, 400), rowLine: cur.parsed.rowLine };
  const t = C.transform(part, an, opt);
  let rows = t.rows.slice(0, an.header ? 21 : 20), src = t.src.slice(0, rows.length);
  let repl = null;
  if (opt.out !== 'xlsx' && opt.formula) rows = C.neutralizeRows(rows).rows;
  if (opt.out === 'sjis') { const s = C.sjisRows(rows, src); rows = s.rows; repl = new Set(s.list.map(x => x.out + ',' + x.col)); }
  const tbl = $('#prev'); tbl.textContent = '';
  const thead = document.createElement('thead');
  const tr0 = document.createElement('tr');
  const th0 = document.createElement('th'); th0.className = 'rn'; th0.scope = 'col'; th0.textContent = '元の行'; tr0.appendChild(th0);
  const ncols = Math.max(an.maxCol, ...rows.map(r => r.length), 0);
  const head = an.header && rows.length ? rows[0] : null;
  for (let c = 0; c < ncols; c++) {
    const th = document.createElement('th'); th.scope = 'col';
    th.textContent = head ? (head[c] || C.colName(c) + '列') : C.colName(c) + '列';
    if (opt.out === 'xlsx') { const sp = document.createElement('span'); sp.className = 'tag ' + (an.numCols[c] && opt.numeric ? 'n' : 'okt'); sp.textContent = an.numCols[c] && opt.numeric ? '数値' : '文字列'; th.appendChild(sp); }
    tr0.appendChild(th);
  }
  thead.appendChild(tr0); tbl.appendChild(thead);
  const tb = document.createElement('tbody');
  rows.forEach((row, i) => {
    if (head && i === 0) return;
    const tr = document.createElement('tr');
    const th = document.createElement('th'); th.scope = 'row'; th.className = 'rn'; th.textContent = cur.parsed.rowLine[src[i]] || src[i] + 1; tr.appendChild(th);
    const orig = cur.parsed.rows[src[i]];
    for (let c = 0; c < ncols; c++) {
      const v = row[c];
      if (v === undefined) { const td = document.createElement('td'); td.className = 'gap'; tr.appendChild(td); continue; }
      const o = orig[c] === undefined ? '' : orig[c];
      let cls = '', title = '';
      if (repl && repl.has(i + ',' + c)) { cls = 'chg'; title = '元の値: ' + o; }
      else if (v !== o) { cls = 'chg'; title = '元の値: ' + o; }
      if (opt.out === 'bom' && C.excelRisk(v)) cls += ' risk';
      tr.appendChild(cellTd(v, cls.trim(), title));
    }
    tb.appendChild(tr);
  });
  tbl.appendChild(tb);
  $('#note').textContent = NOTES[opt.out] + (opt.out === 'xlsx' ? '' : '区切り文字は「' + delimName(outDelim()) + '」で書き出します。');
}
$('#fixForm').addEventListener('change', () => { readFix(); save(); syncFix(); renderPrev(); $('#fixErr').hidden = true; });
$('#fixForm').addEventListener('submit', e => e.preventDefault());

/* ---------- 書き出し ---------- */
function fmtSize(n) { return n < 1024 ? n + 'バイト' : n < 1048576 ? (n / 1024).toFixed(1) + 'KB' : (n / 1048576).toFixed(1) + 'MB'; }
function download(parts, mime, name) {
  if (!window.Blob || !window.URL || !URL.createObjectURL) throw new Error('このブラウザではファイルを保存できません');
  const blob = new Blob(parts, { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* 何もしない */ } }, 30000);
  return blob.size;
}
function makeExport() {
  const an = cur.an;
  const t = C.transform(cur.parsed, an, opt);
  const base = baseName(file.name);
  const eol = opt.eol === 'lf' ? '\n' : '\r\n';
  const dataRows = t.rows.length - (an.header && t.rows.length ? 1 : 0);
  const res = { rows: dataRows, changed: t.changed, warn: [], repl: null, neutral: 0, delim: null };
  let csvRows = t.rows;
  const delim = outDelim();
  const ext = delim === '\t' ? '.tsv' : '.csv';
  const mime = delim === '\t' ? 'text/tab-separated-values' : 'text/csv';
  if (opt.out !== 'xlsx') {
    res.delim = delim;
    if (opt.formula) { const nz = C.neutralizeRows(t.rows); csvRows = nz.rows; res.neutral = nz.n; }
  }
  if (opt.out === 'xlsx') {
    const x = C.buildXlsx(t.rows, { header: an.header, numCols: an.numCols, numeric: opt.numeric, sheetName: base, date: new Date() });
    Object.assign(res, { parts: x.parts, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name: base + '_検品済.xlsx' });
    res.warn = x.warn;
  } else if (opt.out === 'sjis') {
    const s = C.sjisRows(csvRows, t.src);
    const e = C.encodeSJIS(C.toCSV(s.rows, { eol, delim }));
    Object.assign(res, { parts: [e.bytes], mime: mime + ';charset=shift_jis', name: base + '_sjis' + ext });
    if (s.list.length) {
      const lines = [['元の行', '列', '元の文字', '置き換え後', 'コードポイント']].concat(s.list.map(x => [String(cur.parsed.rowLine[x.row] || x.row + 1), an.names[x.col] || C.colName(x.col), x.from, x.to, 'U+' + x.from.codePointAt(0).toString(16).toUpperCase()]));
      res.repl = { name: base + '_sjis置き換え一覧.csv', parts: [C.encodeUTF8(C.toCSV(lines, { eol: '\r\n' }), true)], n: s.list.length };
    }
  } else {
    const bytes = C.encodeUTF8(C.toCSV(csvRows, { eol, delim }), opt.out === 'bom');
    Object.assign(res, { parts: [bytes], mime: mime + ';charset=utf-8', name: base + (opt.out === 'bom' ? '_utf8bom' : '_utf8') + ext });
  }
  return res;
}
$('#export').addEventListener('click', () => {
  const err = $('#fixErr'); err.hidden = true;
  if (!cur) return;
  try {
    readFix();
    last = makeExport();
    last.size = download(last.parts, last.mime, last.name);
    location.hash = 'done';
  } catch (e) {
    err.textContent = '書き出せませんでした：' + (e && e.message ? e.message : '原因がわかりません');
    err.hidden = false;
  }
});
function renderDone() {
  $('#stampN').textContent = num(last.rows) + '行';
  $('#doneMsg').textContent = `${last.name}（${fmtSize(last.size || 0)}）を書き出しました。ブラウザのダウンロード先に保存されます。`;
  const items = [];
  items.push(last.changed ? `直したセル：${num(last.changed)}か所（元のファイルは変更していません）` : '値は変えずに形式だけを変えました（元のファイルは変更していません）');
  if (last.delim) items.push('区切り文字：' + delimName(last.delim));
  if (last.neutral) items.push(`数式として読まれるおそれのある${num(last.neutral)}セルの先頭に ' を付けました（' も値の一部として書き出しています）`);
  if (last.repl) items.push(`Shift_JISにない文字を${num(last.repl.n)}か所置き換えました。場所は置き換え一覧で確かめられます`);
  last.warn.forEach(w => items.push(w));
  items.push('読み込んだデータはこのタブの中だけにあり、閉じると消えます');
  const ul = $('#doneList'); ul.textContent = '';
  items.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); });
  $('#replDl').hidden = !last.repl;
}
$('#again').addEventListener('click', () => { if (last) { try { download(last.parts, last.mime, last.name); } catch (e) { /* 何もしない */ } } });
$('#replDl').addEventListener('click', () => { if (last && last.repl) { try { download(last.repl.parts, 'text/csv;charset=utf-8', last.repl.name); } catch (e) { /* 何もしない */ } } });

/* ---------- 画面の切り替え ---------- */
const VIEWS = ['top', 'check', 'fix', 'done'];
function show() {
  let v = location.hash.slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  const has = v === 'done' ? !!(cur && last) : !!cur;
  if (v !== 'top') {
    const sec = $('#v-' + v);
    sec.querySelector('[data-nodata]').hidden = has;
    sec.querySelector('[data-hasdata]').hidden = !has;
  }
  if (has && v === 'check') renderCheck();
  if (has && v === 'fix') { syncFix(); renderPrev(); }
  if (has && v === 'done') renderDone();
  VIEWS.forEach(x => $('#v-' + x).classList.toggle('on', x === v));
  const nv = v === 'done' ? 'fix' : v;
  $$('nav a[data-v]').forEach(a => a.dataset.v === nv ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  try { window.scrollTo(0, 0); } catch (e) { /* 何もしない */ }
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = 'top'; }
  if (e.target.closest('[data-reset]')) {
    file = null; cur = null; last = null; sel = null;
    try { $('#file').value = ''; } catch (err) { /* 何もしない */ }
    location.hash = 'top';
  }
});
window.addEventListener('hashchange', show);
show();
})();
