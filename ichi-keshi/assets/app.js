(() => {
'use strict';
/* 画面の操作。読み書きは meta.js（window.IchiMeta）で行う。
   選んだ写真と消したあとのファイルは保存しない。消し方と「向きを残す」だけを localStorage に保存する */
const M = window.IchiMeta;
const $ = (s) => document.querySelector(s);
const KEY = 'ichi-keshi:v1';
const DEFAULTS = { mode: 'gps', keepOrientation: true };
/* 1 枚の上限。端末のメモリに丸ごと読むため、極端に大きいファイルは断る */
const MAX_BYTES = 200 * 1024 * 1024;
const MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const TYPE_LABEL = { jpeg: 'JPEG', png: 'PNG', webp: 'WebP', heic: 'HEIC', avif: 'AVIF', gif: 'GIF' };

document.documentElement.classList.add('js');

function sanitize(v) {
  const o = Object.assign({}, DEFAULTS);
  if (!v || typeof v !== 'object') return o;
  if (v.mode === 'gps' || v.mode === 'all') o.mode = v.mode;
  if (typeof v.keepOrientation === 'boolean') o.keepOrientation = v.keepOrientation;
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

/* items: { id, file, name, bytes, type, report, out, outReport, error, url } */
let items = [];
let seq = 0;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}

/* ---------- 表に出す行 ---------- */
const ORIENT = { 1: 'そのまま', 2: '左右反転', 3: '180 度回転', 4: '上下反転', 5: '左右反転して 90 度', 6: '右に 90 度回転', 7: '左右反転して 270 度', 8: '左に 90 度回転' };
function rows(r) {
  const out = [];
  if (!r) return out;
  const x = r.exif;
  const f = (x && x.fields) || {};
  if (x && x.gps) {
    const g = x.gps;
    const c = M.fmtCoord(g.lat, g.lon);
    out.push({ key: 'place', label: '撮影場所（緯度・経度）', value: c || '位置情報の欄あり（値は読めず）', place: true });
    if (Number.isFinite(g.alt)) out.push({ key: 'alt', label: '高度', value: g.alt.toFixed(1) + ' m', place: true });
    if (Number.isFinite(g.direction)) out.push({ key: 'dir', label: '撮った方角', value: Math.round(g.direction) + '°', place: true });
    if (g.date) out.push({ key: 'gpsdate', label: 'GPS の日時', value: g.date, place: true });
  }
  if (r.xmpPlace) out.push({ key: 'xmpPlace', label: 'XMP の場所の項目', value: 'あり', place: true });
  if (r.iptcPlace) out.push({ key: 'iptcPlace', label: 'IPTC の場所の項目', value: 'あり', place: true });
  if (r.extraGps) out.push({ key: 'extraGps', label: '付属の画像の位置情報', value: 'あり', place: true });
  const date = f.dateOriginal || f.dateTime;
  if (date) out.push({ key: 'date', label: '撮影日時', value: date + (f.offsetOriginal ? '（' + f.offsetOriginal + '）' : '') });
  const model = [f.make, f.model].filter(Boolean).join(' ');
  if (model) out.push({ key: 'model', label: '機種', value: model });
  const lens = [f.lensMake, f.lensModel].filter(Boolean).join(' ');
  if (lens) out.push({ key: 'lens', label: 'レンズ', value: lens });
  const serial = [f.bodySerial && '本体 ' + f.bodySerial, f.lensSerial && 'レンズ ' + f.lensSerial].filter(Boolean).join('・');
  if (serial) out.push({ key: 'serial', label: 'シリアル番号', value: serial });
  const who = [f.owner, f.artist].filter(Boolean).join('・');
  if (who) out.push({ key: 'who', label: '所有者・作者', value: who });
  if (f.copyright) out.push({ key: 'copyright', label: '著作権の表記', value: f.copyright });
  const sw = [f.software, f.hostComputer].filter(Boolean).join('・');
  if (sw) out.push({ key: 'software', label: '編集ソフト・端末', value: sw });
  if (f.uniqueId) out.push({ key: 'uid', label: '画像の固有番号', value: f.uniqueId });
  const notes = [f.description, f.userComment].concat(r.comments || []).filter(Boolean);
  (r.texts || []).forEach((t) => { notes.push(t.key + (t.text ? '：' + t.text : '')); });
  if (notes.length) out.push({ key: 'notes', label: '説明・コメント', value: notes.join(' / ').slice(0, 240) });
  if (x && x.hasThumbnail) out.push({ key: 'thumb', label: '縮小画像（サムネイル）', value: 'あり' });
  if (r.xmp && !r.xmpPlace) out.push({ key: 'xmp', label: 'XMP（編集の記録など）', value: 'あり' });
  if (r.iptc && !r.iptcPlace) out.push({ key: 'iptc', label: 'IPTC（説明・作者など）', value: 'あり' });
  if (r.extraImages && !r.extraGps) out.push({ key: 'extra', label: '付属の画像', value: r.extraImages + ' 枚' });
  if (x && x.orientation && x.orientation !== 1) out.push({ key: 'orient', label: '写真の向き', value: ORIENT[x.orientation] || String(x.orientation) });
  if (r.others && r.others.length) out.push({ key: 'others', label: 'そのほかの付加情報', value: Array.from(new Set(r.others)).join('・') });
  return out;
}

/* ---------- 処理 ---------- */
function process(it) {
  it.out = null; it.outReport = null; it.error = null;
  if (!it.report || !it.report.supported) return;
  if (it.report.broken) { it.error = 'ファイルの形が崩れていて、安全に書き換えられませんでした。'; return; }
  try {
    it.out = M.strip(it.bytes, st.mode, { keepOrientation: st.keepOrientation });
    it.outReport = M.read(it.out);
  } catch (e) {
    it.out = null;
    it.error = 'このファイルは書き換えられませんでした。';
  }
}

async function addFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const msg = $('#fileMsg');
  msg.textContent = '';
  let skipped = 0;
  for (const file of files) {
    if (file.size > MAX_BYTES) { skipped++; continue; }
    let buf;
    try { buf = new Uint8Array(await file.arrayBuffer()); } catch (e) { skipped++; continue; }
    const it = { id: ++seq, file: file, name: file.name || '写真', bytes: buf, type: M.detectType(buf) };
    it.report = M.read(buf);
    process(it);
    try { it.url = URL.createObjectURL(file); } catch (e) { it.url = null; }
    items.push(it);
  }
  if (skipped) msg.textContent = skipped + ' 件は大きすぎるか読めなかったため、飛ばしました（1 枚 200MB まで）。';
  render();
  const first = document.getElementById('result');
  if (first && first.scrollIntoView) first.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function reprocessAll() {
  items.forEach(process);
  render();
}

/* ---------- 保存・共有 ---------- */
function blobOf(it) { return new Blob([it.out], { type: MIME[it.type] || 'application/octet-stream' }); }
function nameOf(it) { return M.outName(it.name, it.type, st.mode); }
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url; a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function canShareFiles(files) {
  try { return !!(navigator.canShare && navigator.share && navigator.canShare({ files: files })); } catch (e) { return false; }
}
async function share(files) {
  try { await navigator.share({ files: files }); } catch (e) { /* 閉じたときも例外になるので何もしない */ }
}
function ready() { return items.filter((it) => it.out && !M.hasPlace(it.outReport)); }

/* ---------- 表示 ---------- */
function renderItem(it) {
  const card = el('article', 'photo');
  const thumb = el('div', 'thumb');
  if (it.url && it.report.supported) {
    const img = el('img');
    img.alt = it.name + ' の縮小表示';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => { img.remove(); thumb.textContent = '表示できない画像'; });
    img.src = it.url;
    thumb.appendChild(img);
  } else {
    thumb.textContent = (TYPE_LABEL[it.type] || '不明な形式') + ' のファイル';
  }
  card.appendChild(thumb);

  const body = el('div', 'pbody');
  body.appendChild(el('h3', 'pname', it.name));
  const typeLabel = TYPE_LABEL[it.type] || '不明な形式';
  body.appendChild(el('p', 'pmeta', typeLabel + '・' + M.fmtBytes(it.bytes.length) + (it.out ? ' → ' + M.fmtBytes(it.out.length) : '')));

  const r = it.report;
  if (!r.supported) {
    card.classList.add('na');
    body.appendChild(el('p', 'badge na', '読めない形式'));
    let why = 'この形式は読めません。JPEG・PNG・WebP の写真を選んでください。';
    if (it.type === 'heic' || it.type === 'avif') why = typeLabel + ' の中身は、このブラウザでは安全に書き換えられません。iPhone なら、写真アプリの共有で「オプション」から位置情報を外せます（スマホの設定の解説を見てください）。';
    if (it.type === 'gif') why = 'GIF には撮影場所を書く欄がないので、消すものはありません。';
    body.appendChild(el('p', 'sub', why));
    const row = el('div', 'row');
    const b = el('button', 'sec small', '一覧から外す');
    b.type = 'button';
    b.addEventListener('click', () => removeItem(it.id));
    row.appendChild(b);
    body.appendChild(row);
    card.appendChild(body);
    return card;
  }
  const had = M.hasPlace(r);
  card.classList.add(had ? 'has' : 'none');
  body.appendChild(el('p', 'badge ' + (had ? 'has' : 'none'), had ? '位置情報あり' : '位置情報なし'));

  const list = rows(r);
  if (list.length) {
    const kept = new Set(rows(it.outReport).map((x) => x.key));
    const dl = el('dl', 'facts');
    list.forEach((x) => {
      const gone = it.out ? !kept.has(x.key) : false;
      const div = el('div', it.out ? (gone ? 'gone' : 'kept') : '');
      div.appendChild(el('dt', '', x.label));
      const dd = el('dd');
      const v = el('span', 'val', x.value);
      if (gone) v.setAttribute('aria-label', '消しました：' + x.value);
      dd.appendChild(v);
      if (it.out) dd.appendChild(el('span', 'tag', gone ? '消す' : '残す'));
      div.appendChild(dd);
      dl.appendChild(div);
    });
    body.appendChild(dl);
  } else {
    body.appendChild(el('p', 'sub', '撮影情報は見つかりませんでした。'));
  }

  if (it.error) {
    body.appendChild(el('p', 'after bad', it.error));
  } else if (it.out) {
    const left = M.hasPlace(it.outReport);
    body.appendChild(el('p', 'after ' + (left ? 'bad' : 'ok'),
      left ? '消したあとにも場所の手がかりが残っています。このファイルは保存できません。'
        : '消したあと：位置情報なし（作ったファイルを読み直して確かめました）'));
    if (!left) {
      const row = el('div', 'row');
      const b1 = el('button', 'pri small', '保存する');
      b1.type = 'button';
      b1.addEventListener('click', () => download(blobOf(it), nameOf(it)));
      row.appendChild(b1);
      const file = new File([it.out], nameOf(it), { type: MIME[it.type] });
      if (canShareFiles([file])) {
        const b2 = el('button', 'sec small', '共有・写真に保存');
        b2.type = 'button';
        b2.addEventListener('click', () => share([new File([it.out], nameOf(it), { type: MIME[it.type] })]));
        row.appendChild(b2);
      }
      body.appendChild(row);
    }
  }
  const last = body.lastElementChild && body.lastElementChild.classList.contains('row') ? body.lastElementChild : body.appendChild(el('div', 'row'));
  const b3 = el('button', 'sec small', '一覧から外す');
  b3.type = 'button';
  b3.setAttribute('aria-label', it.name + ' を一覧から外す');
  b3.addEventListener('click', () => removeItem(it.id));
  last.appendChild(b3);
  card.appendChild(body);
  return card;
}

function removeItem(id) {
  const it = items.find((x) => x.id === id);
  if (it && it.url) URL.revokeObjectURL(it.url);
  items = items.filter((x) => x.id !== id);
  render();
}

function render() {
  const list = $('#list');
  list.replaceChildren();
  items.forEach((it) => list.appendChild(renderItem(it)));
  const sup = items.filter((it) => it.report.supported);
  $('#kCount').textContent = String(items.length);
  $('#kPlace').textContent = sup.length ? String(sup.filter((it) => M.hasPlace(it.report)).length) : '—';
  const done = sup.filter((it) => it.out);
  const left = done.filter((it) => M.hasPlace(it.outReport)).length;
  const kLeft = $('#kLeft');
  kLeft.textContent = done.length ? String(left) : '—';
  kLeft.classList.toggle('bad', left > 0);
  $('#emptyMsg').hidden = items.length > 0;
  $('#bulkRow').hidden = items.length === 0;
  const r = ready();
  $('#saveAll').disabled = r.length === 0;
  $('#saveAll').textContent = r.length > 1 ? 'まとめて保存（ZIP）' : '保存する';
  const files = r.map((it) => new File([it.out], nameOf(it), { type: MIME[it.type] }));
  $('#shareAll').hidden = !(files.length && canShareFiles(files));
}

/* ---------- 入力 ---------- */
function syncControls() {
  document.querySelectorAll('input[name="mode"]').forEach((r) => { r.checked = r.value === st.mode; });
  const keep = $('#keepOrientation');
  keep.checked = st.keepOrientation;
  keep.disabled = st.mode !== 'all';
  $('#keepBox').classList.toggle('off', st.mode !== 'all');
}

document.querySelectorAll('input[name="mode"]').forEach((r) => {
  r.addEventListener('change', () => {
    if (!r.checked) return;
    st.mode = r.value === 'all' ? 'all' : 'gps';
    save(); syncControls(); reprocessAll();
  });
});
$('#keepOrientation').addEventListener('change', (e) => {
  st.keepOrientation = !!e.target.checked;
  save(); reprocessAll();
});

const input = $('#fileInput');
input.addEventListener('change', () => { addFiles(input.files).finally(() => { input.value = ''; }); });
const drop = $('#drop');
['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => { if (e.dataTransfer) addFiles(e.dataTransfer.files); });

$('#saveAll').addEventListener('click', () => {
  const r = ready();
  if (!r.length) return;
  if (r.length === 1) { download(blobOf(r[0]), nameOf(r[0])); return; }
  const d = new Date();
  const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  const z = M.zip(r.map((it) => ({ name: nameOf(it), data: it.out })), d);
  download(new Blob([z], { type: 'application/zip' }), 'ichikeshi-' + stamp + '.zip');
});
$('#shareAll').addEventListener('click', () => {
  const files = ready().map((it) => new File([it.out], nameOf(it), { type: MIME[it.type] }));
  if (files.length) share(files);
});
$('#clearAll').addEventListener('click', () => {
  items.forEach((it) => { if (it.url) URL.revokeObjectURL(it.url); });
  items = [];
  render();
});

syncControls();
render();
})();
