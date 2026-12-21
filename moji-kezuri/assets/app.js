(() => {
'use strict';
/* 画面の操作。フォントを読んで削る処理は kezuri.js（window.Kezuri）、JIS の字の一覧は jis.js（window.KezuriJis）。
   フォントと文章は保存しない。字のひな形と書き出しの設定だけを、この端末の localStorage に保存する */
const K = window.Kezuri;
const J = window.KezuriJis;
const $ = s => document.querySelector(s);
const KEY = 'moji-kezuri:v1';
const PRESETS = ['ascii', 'kana', 'zenkaku', 'hankana', 'jisSym', 'jis1', 'jis2'];
const DEFAULTS = { presets: { ascii: true, kana: true }, format: 'woff', keepLayout: false, urlPrefix: 'fonts/' };
const SAMPLE = 'モジケズリ\n日本語の Web フォントを、ページで使う字だけに削って軽くします。\n見出し・ロゴ・ボタンの文字など、決まった文章に使うと効果が大きくなります。';
/* 読むフォントの上限。これより大きいファイルは、端末のメモリを使いすぎないよう読まない */
const MAX_FONT = 60 * 1024 * 1024;
const MAX_TEXT = 5 * 1024 * 1024;

document.documentElement.classList.add('js');

function sanitize(v) {
  const o = { presets: {}, format: DEFAULTS.format, keepLayout: DEFAULTS.keepLayout, urlPrefix: DEFAULTS.urlPrefix };
  if (!v || typeof v !== 'object') { o.presets = Object.assign({}, DEFAULTS.presets); return o; }
  if (v.presets && typeof v.presets === 'object') PRESETS.forEach(id => { if (v.presets[id] === true) o.presets[id] = true; });
  if (v.format === 'woff' || v.format === 'sfnt') o.format = v.format;
  if (typeof v.keepLayout === 'boolean') o.keepLayout = v.keepLayout;
  if (typeof v.urlPrefix === 'string') o.urlPrefix = v.urlPrefix.slice(0, 200);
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

/* ---------- フォント ---------- */
let font = null;       // parseSfnt の結果
let fontName = '';     // 元のファイル名
let fontSize = 0;
let fontInfo = null;
let cmap = null;
let outUrl = '';
let previewFace = null;
let previewSeq = 0;

function setMsg(el, text, warn) {
  el.textContent = text;
  el.classList.toggle('is-warn', !!warn);
}

/* 圧縮・展開はブラウザの CompressionStream で行う（WOFF 1.0 の zlib は 'deflate' の形） */
async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
const inflate = b => pipe(b, new DecompressionStream('deflate'));
const deflate = b => pipe(b, new CompressionStream('deflate'));

async function readFontFile(file) {
  if (file.size > MAX_FONT) throw new Error('ファイルが大きすぎます（' + K.formatBytes(MAX_FONT) + 'まで）。');
  const b = new Uint8Array(await file.arrayBuffer());
  const kind = K.sniff(b);
  if (kind !== 'woff') return K.parseSfnt(b);
  if (typeof DecompressionStream === 'undefined') throw new Error('このブラウザでは WOFF を展開できません。TTF・OTF を選んでください。');
  const w = K.readWoff(b);
  const tables = {};
  for (const t of w.tables) {
    const data = t.compressed ? await inflate(t.data) : t.data;
    if (data.length !== t.origLength) throw new Error('WOFF の表を展開できませんでした。');
    tables[t.tag] = data;
  }
  return K.parseSfnt(K.buildSfnt(w.flavor, tables));
}

function addWarn(list, text, cls) {
  const li = document.createElement('li');
  li.className = cls || 'w-warn';
  li.textContent = text;
  list.appendChild(li);
}

function showInfo() {
  const i = fontInfo;
  $('#infoEmpty').hidden = true;
  $('#info').hidden = false;
  $('#iFamily').textContent = (i.family || '名前のないフォント') + (i.subfamily ? '　' + i.subfamily : '');
  $('#iSize').textContent = K.formatBytes(fontSize);
  $('#iGlyphs').textContent = i.numGlyphs.toLocaleString('ja-JP');
  $('#iChars').textContent = cmap ? cmap.size.toLocaleString('ja-JP') : '—';
  $('#iOutline').textContent = i.outline === 'CFF' ? 'OpenType（CFF）' : i.outline === 'TrueType' ? 'TrueType' : i.outline || '—';
  const w = $('#iWarns');
  w.textContent = '';
  const perm = K.permission(i.fsType);
  if (i.variable) addWarn(w, '可変フォントです。太さなどを連続して変える情報を正しく削れないため、削れません。固定の太さのフォント（Regular・Bold など）を選んでください。');
  else if (i.outline === 'CFF2') addWarn(w, 'CFF2 の形のフォントには対応していません。');
  if (!perm.ok) addWarn(w, 'このフォントは作者が「サブセット化してはいけない」と指定しています（OS/2 の fsType）。削れません。');
  else if (perm.level === 'restricted') addWarn(w, '埋め込みが「制限付き」のフォントです（fsType）。権利者の許可がなければ、変更や Web での配布はできません。');
  else if (perm.level === 'bitmap-only') addWarn(w, '埋め込みは「ビットマップだけ」と指定されています（fsType）。輪郭を配る前にライセンスを確かめてください。');
  if (i.reservedName) addWarn(w, '著作権の表示に「Reserved Font Name（予約フォント名）」があります。削ったフォントを配るなら、名前を変えてください（下の「フォントの名前を変える」）。');
  if (!w.children.length) addWarn(w, '削ってよいかは、フォントの配布元のライセンスで確かめてください。下の表示はフォントの中に書かれたものです。', 'w-info');
  const lic = $('#iLicense');
  lic.textContent = '';
  [['著作権', i.copyright], ['ライセンス', i.license], ['ライセンスの URL', i.licenseUrl], ['PostScript 名', i.psName]].forEach(([k, v]) => {
    if (!v) return;
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v;
    lic.append(dt, dd);
  });
  if (!lic.children.length) {
    const dd = document.createElement('dd'); dd.textContent = 'フォントの中に、著作権とライセンスの表示がありません。';
    lic.append(dd);
  }
  if (i.reservedName && !$('#renameOn').checked) { $('#renameOn').checked = true; $('#renameBox').hidden = false; }
}

async function onFont(file) {
  if (!file) return;
  const msg = $('#fontMsg');
  setMsg(msg, '読んでいます…');
  try {
    const f = await readFontFile(file);
    font = f; fontName = file.name; fontSize = file.size;
    fontInfo = K.fontInfo(f);
    try { cmap = K.readCmap(f); } catch (e) { cmap = null; }
    setMsg(msg, '「' + file.name + '」を読みました。');
    showInfo();
    clearResult();
  } catch (e) {
    font = null; fontInfo = null; cmap = null;
    $('#info').hidden = true; $('#infoEmpty').hidden = false;
    setMsg(msg, e && e.kezuri ? e.message : (e && e.message) || 'フォントを読めませんでした。', true);
  }
  refresh();
}

$('#fontFile').addEventListener('change', e => { onFont(e.target.files[0]); e.target.value = ''; });
const drop = $('#drop');
['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('is-over'); }));
['dragleave', 'drop'].forEach(t => drop.addEventListener(t, () => drop.classList.remove('is-over')));
drop.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer && e.dataTransfer.files[0]) onFont(e.dataTransfer.files[0]); });

/* ---------- 残す字 ---------- */
const presetBoxes = Array.from(document.querySelectorAll('[data-preset]'));
presetBoxes.forEach(box => {
  const id = box.dataset.preset;
  box.checked = !!st.presets[id];
  const n = new Set(K.presetText(id, J)).size;
  const c = document.querySelector('[data-count="' + id + '"]');
  if (c) c.textContent = n.toLocaleString('ja-JP') + '字';
  box.addEventListener('change', () => {
    if (box.checked) st.presets[id] = true; else delete st.presets[id];
    save(); clearResult(); refresh();
  });
});

function chosenText() {
  let s = $('#text').value;
  PRESETS.forEach(id => { if (st.presets[id]) s += K.presetText(id, J); });
  return s;
}
function chosen() { return K.codepointsOf(chosenText()); }

$('#text').addEventListener('input', () => { clearResult(); refresh(); });
$('#sample').addEventListener('click', () => { $('#text').value = SAMPLE; clearResult(); refresh(); });
$('#clearText').addEventListener('click', () => { $('#text').value = ''; clearResult(); refresh(); });
$('#textFile').addEventListener('change', async e => {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  let added = 0;
  for (const f of files) {
    if (f.size > MAX_TEXT) { setMsg($('#fileMsg'), '「' + f.name + '」は大きすぎるので読みませんでした（' + K.formatBytes(MAX_TEXT) + 'まで）。', true); continue; }
    try {
      const t = await f.text();
      $('#text').value += ($('#text').value ? '\n' : '') + t;
      added++;
    } catch (err) {
      setMsg($('#fileMsg'), '「' + f.name + '」を読めませんでした。', true);
    }
  }
  if (added) setMsg($('#fileMsg'), added + 'つのファイルの文字を足しました。HTML のタグの英字も字として数えます。');
  clearResult(); refresh();
});

/* ---------- 書き出し ---------- */
function setFormat(v) {
  st.format = v === 'sfnt' ? 'sfnt' : 'woff';
  $('#fmtWoff').checked = st.format === 'woff';
  $('#fmtSfnt').checked = st.format === 'sfnt';
}
setFormat(st.format);
document.querySelectorAll('input[name=format]').forEach(r => r.addEventListener('change', () => { setFormat(r.value); save(); clearResult(); }));
$('#keepLayout').checked = st.keepLayout;
$('#keepLayout').addEventListener('change', () => { st.keepLayout = $('#keepLayout').checked; save(); clearResult(); });
$('#urlPrefix').value = st.urlPrefix;
$('#urlPrefix').addEventListener('input', () => { st.urlPrefix = $('#urlPrefix').value.slice(0, 200); save(); if (last) showCss(); });
$('#renameOn').addEventListener('change', () => { $('#renameBox').hidden = !$('#renameOn').checked; clearResult(); refresh(); });
$('#renameName').addEventListener('input', () => { clearResult(); refresh(); });

function refresh() {
  const cps = chosen();
  $('#charCount').textContent = cps.length.toLocaleString('ja-JP');
  let note = '半角の空白はいつも入れます。';
  if (cmap) {
    const missing = cps.filter(c => !cmap.has(c)).length;
    if (missing) note += ' このフォントにない字が ' + missing.toLocaleString('ja-JP') + '字あります。';
  }
  $('#charNote').textContent = note;
  const renameBad = $('#renameOn').checked && !$('#renameName').value.trim();
  const ready = !!font && cps.length > 1 && !renameBad;
  $('#run').disabled = !ready;
  if (!font) setMsg($('#runMsg'), 'フォントと残す字を選ぶと押せます。');
  else if (cps.length <= 1) setMsg($('#runMsg'), '残す字を選んでください。');
  else if (renameBad) setMsg($('#runMsg'), '新しいファミリー名を入れてください。', true);
  else if (!last) setMsg($('#runMsg'), '');
}

let last = null; // 直前に削った結果

function clearResult() {
  last = null;
  $('#done').hidden = true;
  ['#kBefore', '#kAfter', '#kRate'].forEach(s => { $(s).textContent = '—'; });
  $('#barB').style.transform = 'scaleX(1)';
  $('#kMeta').textContent = '削ると、ここに結果と CSS が出ます。';
  if (outUrl) { URL.revokeObjectURL(outUrl); outUrl = ''; }
}

function familyForCss() {
  if ($('#renameOn').checked && $('#renameName').value.trim()) return $('#renameName').value.trim();
  return fontInfo ? (fontInfo.englishFamily || fontInfo.family || 'Subset Font') : 'Subset Font';
}

function showCss() {
  if (!last) return;
  let prefix = st.urlPrefix.trim();
  if (prefix && !prefix.endsWith('/')) prefix += '/';
  $('#css').textContent = K.fontFaceCss({
    family: last.family, url: prefix + last.fileName, format: last.ext,
    codepoints: last.kept, weight: fontInfo.weight, italic: fontInfo.italic
  });
}

async function showPreview(bytes) {
  const msg = $('#previewMsg');
  if (previewFace) { try { document.fonts.delete(previewFace); } catch (e) { /* 消せなくても困らない */ } previewFace = null; }
  if (typeof FontFace === 'undefined') { msg.textContent = 'このブラウザでは見え方を試せません。'; return; }
  const name = 'MojiKezuriPreview' + (++previewSeq);
  try {
    const face = new FontFace(name, bytes.slice().buffer);
    await face.load();
    document.fonts.add(face);
    previewFace = face;
    $('#preview').style.fontFamily = '"' + name + '", system-ui, sans-serif';
    msg.textContent = 'ブラウザがこのフォントを読み込めました。残していない字は、ほかのフォントで出ます。';
    msg.classList.remove('is-warn');
  } catch (e) {
    $('#preview').style.fontFamily = '';
    msg.textContent = 'ブラウザがこのフォントを読み込めませんでした。別の形（WOFF・元の形）で書き出すか、元のフォントを確かめてください。';
    msg.classList.add('is-warn');
  }
}

$('#run').addEventListener('click', async () => {
  if (!font) return;
  const btn = $('#run');
  btn.disabled = true;
  setMsg($('#runMsg'), '削っています…');
  try {
    const rename = $('#renameOn').checked ? $('#renameName').value.trim() : '';
    const r = K.subset(font, chosen(), { keepLayout: st.keepLayout, rename: rename || null });
    let bytes = r.bytes;
    let ext = fontInfo.outline === 'CFF' ? 'otf' : 'ttf';
    const warns = [];
    if (st.format === 'woff') {
      if (typeof CompressionStream === 'undefined') {
        warns.push('このブラウザでは WOFF に縮められないので、元の形（.' + ext + '）で書き出しました。');
      } else {
        const list = K.sfntTableList(bytes);
        const comp = [];
        for (const t of list) comp.push(await deflate(t.data));
        bytes = K.buildWoff(bytes, comp);
        ext = 'woff';
      }
    }
    if (outUrl) URL.revokeObjectURL(outUrl);
    outUrl = URL.createObjectURL(new Blob([bytes], { type: ext === 'woff' ? 'font/woff' : 'font/' + ext }));
    const fileName = K.outputName(rename ? rename.replace(/\s+/g, '') : fontName, ext);
    last = { kept: r.kept, ext, fileName, family: familyForCss() };
    const a = $('#download');
    a.href = outUrl;
    a.download = fileName;
    $('#outName').textContent = fileName;
    $('#kBefore').textContent = K.formatBytes(fontSize);
    $('#kAfter').textContent = K.formatBytes(bytes.length);
    const ratio = fontSize ? bytes.length / fontSize : 1;
    $('#kRate').textContent = Math.max(0, Math.round((1 - ratio) * 100)) + '%';
    $('#barB').style.transform = 'scaleX(' + Math.min(1, Math.max(0.004, ratio)) + ')';
    $('#kMeta').textContent = '残した字 ' + r.kept.length.toLocaleString('ja-JP') + '字・グリフ ' + r.glyphs.toLocaleString('ja-JP') + ' / ' + r.numGlyphs.toLocaleString('ja-JP');
    if (r.missing.length) {
      const shown = r.missing.slice(0, 80).map(c => String.fromCodePoint(c)).join('');
      warns.push('このフォントにない字が ' + r.missing.length.toLocaleString('ja-JP') + '字ありました（' + shown + (r.missing.length > 80 ? '…' : '') + '）。ページでは、ほかのフォントで出ます。');
    }
    if (!st.keepLayout) warns.push('字形の差し替えと詰め（GSUB・GPOS）は外しました。縦書きや合字、palt を使うなら「残す」を選んでください。');
    if (fontInfo.reservedName && !rename) warns.push('予約フォント名（Reserved Font Name）があるフォントを、元の名前のまま削りました。配るなら名前を変えてください。');
    const list = $('#outWarns');
    list.textContent = '';
    warns.forEach(t => addWarn(list, t));
    showCss();
    if (!$('#preview').value) $('#preview').value = ($('#text').value.trim() || SAMPLE).slice(0, 300);
    $('#done').hidden = false;
    setMsg($('#runMsg'), '削りました。');
    await showPreview(bytes);
  } catch (e) {
    setMsg($('#runMsg'), e && e.kezuri ? e.message : '削れませんでした。' + (e && e.message ? '（' + e.message + '）' : ''), true);
  } finally {
    refresh();
  }
});

$('#copyCss').addEventListener('click', async () => {
  const text = $('#css').textContent;
  try { await navigator.clipboard.writeText(text); $('#copyMsg').textContent = 'コピーしました。'; }
  catch (e) {
    const r = document.createRange(); r.selectNodeContents($('#css'));
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    $('#copyMsg').textContent = '選択しました。コピーしてください。';
  }
});

refresh();
})();
