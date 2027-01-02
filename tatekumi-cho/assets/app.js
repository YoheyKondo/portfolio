/* ウタツヅリの画面。組版の計算は tate.js（window.Tatekumi）、PDF の組み立ては pdf.js（window.TatekumiPdf）に任せ、
   ここでは入力・キャンバスへの描画・ドラッグ・保存（JSON と localStorage）だけを行う。入力はどこにも送らない */
(function () {
'use strict';
const T = window.Tatekumi;
const PDF = window.TatekumiPdf;
const H = window.TatekumiHozon;
const $ = id => document.getElementById(id);
const KEY = 'tatekumi-cho:v1';
const DPI = 250;
const INK = '#1d1b18';
const SEL = '#b8382b';

const startedFresh = !load(); // 初めて開いた（見本を見せる）とき
let doc = load() || T.sampleDoc();
let cur = 0;          // 表示しているページ（0 から）
let sel = null;       // 選んでいる句の id（題は 'title'）
let editing = null;   // 文字を直している句の id
let editBackup = null; // 直す前の文字（やめたときに戻す）

/* ---------- 保存 ---------- */
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? T.sanitize(JSON.parse(raw)) : null;
  } catch (e) { return null; }
}
let saveTimer = 0;
function save() {
  hidePdfReady(); // 紙面が変わったら、前に作ったPDFのボタンは引っこめる
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(doc)); } catch (e) { /* 容量不足や非公開モードでは残さない */ }
    renderUnsaved();
  }, 300);
}

/* ---------- 部品 ---------- */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function option(value, label) {
  const o = document.createElement('option');
  o.value = String(value);
  o.textContent = label;
  return o;
}
function blockById(id) {
  if (id === 'title') return String(doc.title.text || '').trim() ? { ...doc.title, kind: 'title', id: 'title' } : null;
  const it = doc.items.find(i => i.id === id);
  return it && T.printable(it) ? { ...it, kind: 'verse' } : null;
}
function target(id) { return id === 'title' ? doc.title : doc.items.find(i => i.id === id); }

/* ---------- 書体の読み込み ---------- */
function usedFonts() {
  const ids = new Set([doc.font]);
  if (doc.title.font) ids.add(doc.title.font);
  for (const it of doc.items) if (it.font) ids.add(it.font);
  return [...ids].map(T.fontOf);
}
function allText() {
  return [doc.title.text, ...doc.items.map(i => (i.title || '') + i.text + i.author), '0123456789'].join('');
}
// 同梱の書体は文字の範囲ごとのファイルなので、使う字を渡して読み込みを待つ（待たずに描くと端末の書体で描かれる）
function ensureFonts() {
  if (!document.fonts || !document.fonts.load) return Promise.resolve();
  const text = allText();
  const jobs = usedFonts().filter(f => f.web).map(f => document.fonts.load(`${f.weight} 24px ${f.family}`, text).catch(() => null));
  return Promise.all(jobs);
}

/* ---------- 描画 ---------- */
function drawGlyph(ctx, g, k, font) {
  const s = g.size * k;
  ctx.font = `${font.weight} ${s}px ${font.family}`;
  const x = g.x * k;
  const y = g.y * k;
  if (g.kind === 'rot') {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 2);
    ctx.fillText(g.ch, 0, 0);
    ctx.restore();
  } else if (g.kind === 'tcy') {
    const w = ctx.measureText(g.ch).width;
    const fit = s * 0.96;
    ctx.save();
    ctx.translate(x, y);
    if (w > fit) ctx.scale(fit / w, 1);
    ctx.fillText(g.ch, 0, 0);
    ctx.restore();
  } else {
    const sh = T.glyphShift(g.kind);
    ctx.fillText(g.ch, x + sh.dx * s, y + sh.dy * s);
  }
}

// 1ページを描く。k は 1mm あたりの画素数。guides が真なら余白の点線と選んだ句の枠も描く（PDF には描かない）
function renderPage(ctx, page, k, opt) {
  const o = opt || {};
  const P = T.paper(doc);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, P.w * k, P.h * k);
  if (o.guides) {
    ctx.save();
    ctx.strokeStyle = 'rgba(80,70,55,.35)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.strokeRect(doc.margin * k, doc.margin * k, (P.w - 2 * doc.margin) * k, (P.h - 2 * doc.margin) * k);
    ctx.restore();
  }
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const b of T.blocksOf(doc)) {
    if (b.page !== page) continue;
    const L = T.layoutBlock(b, doc);
    const font = T.fontOf(L.font);
    ctx.save();
    ctx.translate(b.x * k, b.y * k);
    for (const g of L.glyphs) drawGlyph(ctx, g, k, font);
    ctx.restore();
    if (o.guides && b.id === o.sel) {
      ctx.save();
      ctx.strokeStyle = SEL;
      ctx.lineWidth = 2;
      const p = 1.5;
      ctx.strokeRect((b.x - L.w - p) * k, (b.y - p) * k, (L.w + 2 * p) * k, (L.h + 2 * p) * k);
      ctx.restore();
    }
  }
  if (doc.pageNum && doc.pages > 1) {
    const f = T.fontOf(doc.font);
    ctx.font = `${f.weight} ${3.5 * k}px ${f.family}`;
    ctx.fillStyle = INK;
    ctx.fillText(`${page + 1}`, (P.w / 2) * k, (P.h - Math.max(6, doc.margin / 2)) * k);
  }
}

const cv = $('cv');
const stage = $('stage');
let viewK = 1; // 画面の CSS 画素 / mm
function draw() {
  const P = T.paper(doc);
  const cssW = Math.max(200, Math.min(stage.clientWidth, doc.orient === 'landscape' ? 900 : 620));
  const cssH = cssW * P.h / P.w;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  viewK = cssW / P.w;
  cv.style.width = cssW + 'px';
  cv.style.height = cssH + 'px';
  cv.width = Math.round(cssW * dpr);
  cv.height = Math.round(cssH * dpr);
  renderPage(cv.getContext('2d'), cur, viewK * dpr, { guides: true, sel });
  const n = doc.items.filter(i => T.printable(i) && i.page === cur).length + (doc.title.text.trim() && doc.title.page === cur ? 1 : 0);
  cv.setAttribute('aria-label', `紙面のプレビュー ${cur + 1}ページ目（${n}件）`);
  stage.classList.toggle('grab', !!sel);
}
let raf = 0;
function redraw() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; draw(); });
}
function refresh() {
  renderPages();
  renderList();
  renderSel();
  renderUnsaved();
  redraw();
  ensureFonts().then(redraw);
}

/* ---------- ページ ---------- */
function renderPages() {
  if (cur >= doc.pages) cur = doc.pages - 1;
  const box = $('pages');
  box.textContent = '';
  for (let i = 0; i < doc.pages; i++) {
    const b = el('button', 'pg', String(i + 1));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(i === cur));
    b.setAttribute('aria-label', `${i + 1}ページ目`);
    b.addEventListener('click', () => { cur = i; sel = null; refresh(); });
    box.append(b);
  }
  const used = doc.items.some(it => T.printable(it) && it.page === cur) || (doc.title.text.trim() && doc.title.page === cur);
  $('bDelPage').disabled = doc.pages <= 1 || !!used;
  $('bDelPage').title = used ? 'このページの作品を別のページへ移すと消せます' : '';
  $('bAddPage').disabled = doc.pages >= T.LIMITS.pages;
}
$('bAddPage').addEventListener('click', () => {
  if (doc.pages >= T.LIMITS.pages) return;
  doc.pages++;
  cur = doc.pages - 1;
  sel = null;
  save(); refresh();
});
$('bDelPage').addEventListener('click', () => {
  if (doc.pages <= 1) return;
  const shift = o => { if (o.page > cur) o.page--; };
  doc.items.forEach(shift);
  shift(doc.title);
  doc.pages--;
  for (const it of doc.items) if (it.page >= doc.pages) it.page = doc.pages - 1;
  cur = Math.max(0, cur - 1);
  sel = null;
  save(); refresh();
});
$('bArrange').addEventListener('click', () => {
  doc = T.autoArrange(doc);
  cur = 0;
  save(); refresh();
});

/* ---------- 一覧 ---------- */
function renderList() {
  const list = $('list');
  list.textContent = '';
  const out = doc.items.filter(T.printable).length;
  $('count').textContent = doc.items.length ? `${doc.items.length}件（PDFに出す ${out}件）` : '';
  $('allOn').disabled = !doc.items.length || out === doc.items.length;
  $('allOff').disabled = !out;
  $('listEmpty').hidden = doc.items.length > 0;
  doc.items.forEach((it, i) => {
    const li = el('li', [it.id === sel ? 'on' : '', T.printable(it) ? '' : 'off'].join(' ').trim());
    const chk = el('label', 'prn');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = T.printable(it);
    cb.setAttribute('aria-label', `${i + 1}番目をPDFに出す`);
    cb.addEventListener('change', () => setPrint([it.id], cb.checked));
    chk.append(cb, el('span', '', 'PDF'));
    const pick = el('button', 'pick');
    pick.type = 'button';
    pick.append(el('span', 'qt', T.label(it)));
    const meta = el('span', 'meta', `${it.author ? it.author + '・' : ''}${T.printable(it) ? `${it.page + 1}ページ目` : 'PDFに出さない'}`);
    pick.append(meta);
    pick.addEventListener('click', () => { select(it.id, true); });
    const ops = el('span', 'ops');
    const btn = (label, aria, fn, dis) => {
      const b = el('button', 'btn ghost sm', label);
      b.type = 'button';
      b.setAttribute('aria-label', aria);
      b.disabled = !!dis;
      b.addEventListener('click', fn);
      ops.append(b);
    };
    btn('↑ 上へ', `${i + 1}番目を前へ`, () => move(i, -1), i === 0);
    btn('↓ 下へ', `${i + 1}番目を後ろへ`, () => move(i, 1), i === doc.items.length - 1);
    btn('直す', `${i + 1}番目を直す`, () => startEdit(it.id));
    btn('消す', `${i + 1}番目を消す`, () => remove(it.id));
    li.append(chk, pick, ops);
    list.append(li);
  });
}
// PDF に出すかを切り替える。外した作品は一覧と JSON に残り、紙面と PDF からだけ消える
function setPrint(ids, on) {
  doc = T.setPrint(doc, ids, on);
  if (sel && ids.includes(sel) && !on) sel = null;
  save(); refresh();
}
$('allOn').addEventListener('click', () => setPrint(doc.items.map(i => i.id), true));
$('allOff').addEventListener('click', () => setPrint(doc.items.map(i => i.id), false));

function move(i, d) {
  const j = i + d;
  if (j < 0 || j >= doc.items.length) return;
  [doc.items[i], doc.items[j]] = [doc.items[j], doc.items[i]];
  if (!doc.manual) doc = T.autoArrange(doc);
  save(); refresh();
}
function remove(id) {
  const it = doc.items.find(i => i.id === id);
  if (!it || !confirm(`「${T.label(it)}」を消しますか？`)) return;
  doc.items = doc.items.filter(i => i.id !== id);
  if (sel === id) sel = null;
  if (editing === id) endEdit();
  if (!doc.manual) doc = T.autoArrange(doc);
  save(); refresh();
}

/* ---------- 句を足す・直す ---------- */
function newItem(title, text, author) {
  return { id: T.newId(), title: title.slice(0, T.LIMITS.name), text: text.slice(0, T.LIMITS.text), author: author.slice(0, T.LIMITS.author), size: null, font: null, print: true, page: cur, x: 0, y: 0 };
}
// 手で位置を動かしていなければ全体を並べ直す。動かしていれば、今のページの左上に置いて選ぶ（動かした配置を崩さない）
function place(added) {
  if (!doc.manual) {
    doc = T.autoArrange(doc);
    const last = doc.items.find(i => i.id === added[added.length - 1].id);
    if (last) cur = last.page;
    return;
  }
  const P = T.paper(doc);
  let top = doc.margin;
  for (const a of added) {
    const it = doc.items.find(i => i.id === a.id);
    const L = T.layoutBlock(it, doc);
    const p = T.clampPos(doc.margin + L.w, top, L.w, L.h, P);
    it.page = cur; it.x = p.x; it.y = p.y;
    top = Math.min(P.h - doc.margin, top + 8);
  }
  sel = added[added.length - 1].id;
}
$('fAdd').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('qText').value;
  if (!text.trim()) { $('qText').focus(); return; }
  const author = $('qAuthor').value.trim();
  const title = $('qName').value.trim();
  if (editing) {
    const it = doc.items.find(i => i.id === editing);
    if (it) { it.title = title.slice(0, T.LIMITS.name); it.text = text.slice(0, T.LIMITS.text); it.author = author.slice(0, T.LIMITS.author); }
    endEdit();
    if (!doc.manual) doc = T.autoArrange(doc);
  } else {
    if (doc.items.length >= T.LIMITS.items) { alert(`作品は ${T.LIMITS.items} までです。`); return; }
    const it = newItem(title, text, author);
    doc.items.push(it);
    place([it]);
    $('qName').value = '';
    $('qText').value = '';
    $('qAuthor').value = '';
    $('addStatus').textContent = `「${T.label(it)}」を${it.page + 1}ページ目に足しました。「2 紙面を見て整える」で確かめられます。`;
  }
  save(); refresh();
  $('qName').focus();
});
$('bBulk').addEventListener('click', () => {
  const got = T.parseBulk($('bulkText').value).slice(0, T.LIMITS.items - doc.items.length);
  if (!got.length) return;
  const added = got.map(g => newItem(g.title, g.text, g.author));
  doc.items.push(...added);
  place(added);
  $('bulkText').value = '';
  save(); refresh();
});
function startEdit(id) {
  const it = doc.items.find(i => i.id === id);
  if (!it) return;
  editing = id;
  editBackup = { title: it.title || '', text: it.text, author: it.author };
  sel = id;
  cur = it.page;
  refresh();
  $('qName').value = it.title || '';
  $('qText').value = it.text;
  $('qAuthor').value = it.author;
  $('hAdd').textContent = '作品を直す';
  $('bAdd').textContent = '直した内容にする';
  $('bCancelEdit').hidden = false;
  $('fAdd').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  $('qText').focus({ preventScroll: true });
}
function endEdit() {
  editing = null;
  editBackup = null;
  $('qName').value = '';
  $('qText').value = '';
  $('qAuthor').value = '';
  $('hAdd').textContent = '作品を入れる';
  $('bAdd').textContent = '紙面に足す';
  $('bCancelEdit').hidden = true;
}
$('bCancelEdit').addEventListener('click', () => {
  const it = editing && doc.items.find(i => i.id === editing);
  if (it && editBackup) { it.title = editBackup.title; it.text = editBackup.text; it.author = editBackup.author; }
  endEdit();
  if (!doc.manual) doc = T.autoArrange(doc);
  save(); refresh();
});
// 直しているあいだは、入力欄の文字をそのままプレビューに映す（改行の位置を紙面で見ながら決められるように）
function liveEdit() {
  const it = editing && doc.items.find(i => i.id === editing);
  if (!it) return;
  if (!$('qText').value.trim()) return;
  it.title = $('qName').value.trim().slice(0, T.LIMITS.name);
  it.text = $('qText').value.slice(0, T.LIMITS.text);
  it.author = $('qAuthor').value.trim().slice(0, T.LIMITS.author);
  if (!doc.manual) doc = T.autoArrange(doc);
  save(); redraw(); ensureFonts().then(redraw);
}
$('qName').addEventListener('input', liveEdit);
$('qText').addEventListener('input', liveEdit);
$('qAuthor').addEventListener('input', liveEdit);

/* ---------- 設定 ---------- */
function fillSelects() {
  T.FONTS.forEach(f => { $('sFont').append(option(f.id, f.label)); });
  T.SIZES.forEach(s => $('sSize').append(option(s, `${s}pt`)));
  T.TITLE_SIZES.forEach(s => $('sTitleSize').append(option(s, `${s}pt`)));
  $('selFont').append(option('', '全体に合わせる'));
  T.FONTS.forEach(f => $('selFont').append(option(f.id, f.label)));
}
function syncSettings() {
  $('sTitle').value = doc.title.text;
  $('sFont').value = doc.font;
  $('sSize').value = String(doc.size);
  $('sTitleSize').value = String(doc.titleSize);
  $('sOrient').value = doc.orient;
  $('sDir').value = doc.dir;
  setNear('sTrack', doc.track);
  setNear('sLead', doc.lead);
  setNear('sGap', doc.gap);
  setNear('sMargin', doc.margin);
  $('sPageNum').checked = doc.pageNum;
}
// 読み込んだファイルの値が選択肢にないときは、いちばん近い選択肢を表示する（値そのものは変えない）
function setNear(id, v) {
  const s = $(id);
  let best = s.options[0];
  for (const o of s.options) if (Math.abs(Number(o.value) - v) < Math.abs(Number(best.value) - v)) best = o;
  s.value = best.value;
}
$('sTitle').addEventListener('input', () => {
  const had = !!doc.title.text.trim();
  doc.title.text = $('sTitle').value.slice(0, T.LIMITS.title);
  if (!had && doc.title.text.trim() && !doc.manual) doc = T.autoArrange(doc);
  save(); refresh();
});
const numSet = { sSize: 'size', sTitleSize: 'titleSize', sTrack: 'track', sLead: 'lead', sGap: 'gap', sMargin: 'margin' };
for (const [id, key] of Object.entries(numSet)) {
  $(id).addEventListener('change', () => {
    doc[key] = Number($(id).value);
    if (!doc.manual) doc = T.autoArrange(doc);
    save(); refresh();
  });
}
$('sFont').addEventListener('change', () => {
  doc.font = $('sFont').value;
  if (!doc.manual) doc = T.autoArrange(doc);
  save(); refresh();
});
$('sOrient').addEventListener('change', () => {
  doc.orient = $('sOrient').value === 'landscape' ? 'landscape' : 'portrait';
  // 向きを変えると紙の幅が変わり、手で決めた位置は意味を失うので並べ直す
  doc = T.autoArrange(doc);
  cur = 0;
  save(); refresh();
});
$('sDir').addEventListener('change', () => {
  doc.dir = $('sDir').value === 'yoko' ? 'yoko' : 'tate';
  // 書く向きを変えると塊の形が縦長から横長に変わり、手で決めた位置は重なってしまうので並べ直す
  doc = T.autoArrange(doc);
  cur = 0;
  save(); refresh();
});
$('sPageNum').addEventListener('change', () => { doc.pageNum = $('sPageNum').checked; save(); refresh(); });

/* ---------- 選んだ句 ---------- */
function select(id, fromList) {
  sel = id;
  const b = id && blockById(id);
  if (b && b.page !== cur) cur = b.page;
  refresh();
  if (fromList && b) stage.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function renderSel() {
  const b = sel && blockById(sel);
  if (!b) { sel = null; $('selPanel').hidden = true; return; }
  $('selPanel').hidden = false;
  const P = T.paper(doc);
  $('selName').textContent = b.kind === 'title' ? `題「${b.text}」` : T.label(b);
  $('selRight').value = String(Math.round((P.w - b.x) * 2) / 2);
  $('selTop').value = String(Math.round(b.y * 2) / 2);
  const sizes = b.kind === 'title' ? T.TITLE_SIZES : T.SIZES;
  const ss = $('selSize');
  ss.textContent = '';
  ss.append(option('', '全体に合わせる'));
  sizes.forEach(s => ss.append(option(s, `${s}pt`)));
  ss.value = b.size ? String(b.size) : '';
  $('selFont').value = b.font || '';
  const sp = $('selPage');
  sp.textContent = '';
  for (let i = 0; i < doc.pages; i++) sp.append(option(i, `${i + 1}ページ目`));
  sp.value = String(b.page);
  $('bSelEdit').hidden = b.kind === 'title';
  $('bSelDel').textContent = b.kind === 'title' ? '題を消す' : '消す';
}
function setPos(id, x, y) {
  const t = target(id);
  const b = blockById(id);
  if (!t || !b) return;
  const L = T.layoutBlock(b, doc);
  const p = T.clampPos(x, y, L.w, L.h, T.paper(doc));
  t.x = p.x; t.y = p.y;
  doc.manual = true;
}
$('selRight').addEventListener('change', () => {
  const t = target(sel); if (!t) return;
  const v = Number($('selRight').value);
  if (Number.isFinite(v)) setPos(sel, T.paper(doc).w - v, t.y);
  save(); refresh();
});
$('selTop').addEventListener('change', () => {
  const t = target(sel); if (!t) return;
  const v = Number($('selTop').value);
  if (Number.isFinite(v)) setPos(sel, t.x, v);
  save(); refresh();
});
$('selSize').addEventListener('change', () => {
  const t = target(sel); if (!t) return;
  t.size = $('selSize').value ? Number($('selSize').value) : null;
  setPos(sel, t.x, t.y);
  save(); refresh();
});
$('selFont').addEventListener('change', () => {
  const t = target(sel); if (!t) return;
  t.font = $('selFont').value || null;
  save(); refresh();
});
$('selPage').addEventListener('change', () => {
  const t = target(sel); if (!t) return;
  t.page = Math.max(0, Math.min(doc.pages - 1, Number($('selPage').value)));
  doc.manual = true;
  cur = t.page;
  save(); refresh();
});
document.querySelectorAll('[data-nudge]').forEach(b => {
  b.addEventListener('click', () => {
    const t = target(sel); if (!t) return;
    const [dx, dy] = b.dataset.nudge.split(',').map(Number);
    setPos(sel, t.x + dx, t.y + dy);
    save(); refresh();
  });
});
$('bSelEdit').addEventListener('click', () => { if (sel && sel !== 'title') startEdit(sel); });
$('bSelDel').addEventListener('click', () => {
  if (sel === 'title') {
    doc.title.text = '';
    sel = null;
    syncSettings();
    save(); refresh();
  } else if (sel) remove(sel);
});
$('bSelOff').addEventListener('click', () => { sel = null; refresh(); });

/* ---------- ドラッグ ----------
   マウスとペンは押した句をそのままドラッグする。指では、まずタップで選び、選んだ句だけをドラッグで動かす。
   Why not 指でも押したらすぐドラッグ: 紙面が画面の幅いっぱいになるスマホでは、紙面の上でスクロールできなくなる。
   選んでいるあいだだけ touch-action: none にして（.grab）、選んでいないときは紙面の上でもスクロールできるようにしている */
let drag = null;
let tap = null;
let lastTap = null;
const SLOP = 6; // これ以上指やマウスが動いたらドラッグとみなす（px）
function toMm(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) / viewK, y: (e.clientY - r.top) / viewK };
}
cv.addEventListener('pointerdown', (e) => {
  const m = toMm(e);
  const hit = T.hitTest(doc, cur, m.x, m.y, 2);
  const direct = e.pointerType !== 'touch';
  if (hit && (direct || hit === sel)) {
    const t = target(hit);
    if (sel !== hit) { sel = hit; refresh(); }
    drag = { id: hit, dx: m.x - t.x, dy: m.y - t.y, pid: e.pointerId, moved: false, sx: e.clientX, sy: e.clientY };
    cv.setPointerCapture(e.pointerId);
    e.preventDefault();
  } else {
    tap = { x: e.clientX, y: e.clientY, hit, pid: e.pointerId };
  }
});
cv.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pid) return;
  // 押しただけで指がわずかにずれても動かさない（ダブルタップで作品がずれないように）
  if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < SLOP) return;
  const m = toMm(e);
  setPos(drag.id, m.x - drag.dx, m.y - drag.dy);
  drag.moved = true;
  redraw();
});
// 動かさずに離したら1回のタップとして覚え、直前のタップと合わせてダブルタップなら作品のメニューを開く
function tapped(id, e) {
  const now = { id, t: performance.now(), x: e.clientX, y: e.clientY };
  if (id && T.isDoubleTap(lastTap, now)) {
    lastTap = null;
    openMenu(id);
    return;
  }
  lastTap = now;
}
function endDrag(e) {
  if (drag && e.pointerId === drag.pid) {
    if (drag.moved) { save(); renderSel(); lastTap = null; }
    else if (e.type === 'pointerup') tapped(drag.id, e);
    drag = null;
    return;
  }
  if (tap && e.pointerId === tap.pid && e.type === 'pointerup') {
    if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) { sel = tap.hit; refresh(); tapped(tap.hit, e); }
  }
  tap = null;
}
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', endDrag);

/* ---------- 作品のメニュー（ダブルタップ・ダブルクリックで開く） ----------
   2027-01-02 本人「歌詞をダブルタップした時に、対象の歌詞のページ移動先の選択や非表示化の選択可能にして」
   移す先のページ・PDFに出さない・文字を直すを1か所に並べる */
const menu = $('itemMenu');
let menuId = null;
function openMenu(id) {
  const b = blockById(id);
  if (!b || typeof menu.showModal !== 'function') {
    if (b && id !== 'title') startEdit(id);
    return;
  }
  menuId = id;
  sel = id;
  refresh();
  $('menuName').textContent = id === 'title' ? `題「${b.text}」` : T.label(b);
  const box = $('menuPages');
  box.textContent = '';
  for (let i = 0; i < doc.pages; i++) {
    const btn = el('button', 'btn ghost sm', i === b.page ? `${i + 1}ページ目（いま）` : `${i + 1}ページ目`);
    btn.type = 'button';
    btn.disabled = i === b.page;
    btn.dataset.page = String(i);
    box.append(btn);
  }
  if (doc.pages < T.LIMITS.pages) {
    const btn = el('button', 'btn ghost sm', '新しいページ');
    btn.type = 'button';
    btn.dataset.page = String(doc.pages);
    box.append(btn);
  }
  $('menuHide').hidden = id === 'title';
  $('menuEdit').textContent = id === 'title' ? '題を直す' : '文字を直す';
  menu.showModal();
}
function closeMenu() { if (menu.open) menu.close(); menuId = null; }
$('menuPages').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-page]');
  if (!btn || !menuId) return;
  const id = menuId;
  const page = Number(btn.dataset.page);
  closeMenu();
  doc = T.moveToPage(doc, id, page);
  const b = blockById(id);
  if (b) cur = b.page;
  sel = id;
  say(`「${b && id !== 'title' ? T.label(b) : '題'}」を${page + 1}ページ目に移しました。`);
  save(); refresh();
});
$('menuHide').addEventListener('click', () => {
  const id = menuId;
  closeMenu();
  const it = doc.items.find(i => i.id === id);
  if (!it) return;
  setPrint([id], false);
  say(`「${T.label(it)}」をPDFに出さないようにしました。「入れた作品」の一覧でチェックを入れると戻ります。`);
});
$('menuEdit').addEventListener('click', () => {
  const id = menuId;
  closeMenu();
  if (id === 'title') {
    const more = $('sTitle').closest('details');
    if (more) more.open = true;
    $('sTitle').focus();
  } else if (id) startEdit(id);
});
$('menuClose').addEventListener('click', closeMenu);
// 窓の外の暗い所を押したら閉じる。Why not e.target だけで見る: 窓の内側の余白を押しても dialog 自身が target になる
menu.addEventListener('click', (e) => {
  if (e.target !== menu) return;
  const r = menu.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeMenu();
});
menu.addEventListener('close', () => { menuId = null; });
function say(text) { $('stageStatus').textContent = text; }
cv.addEventListener('keydown', (e) => {
  if (!sel) return;
  const map = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  const d = map[e.key];
  if (d) {
    e.preventDefault();
    const t = target(sel);
    const step = e.shiftKey ? 5 : 1;
    setPos(sel, t.x + d[0] * step, t.y + d[1] * step);
    save(); refresh();
  } else if (e.key === 'Enter' && sel !== 'title') {
    e.preventDefault();
    startEdit(sel);
  } else if (e.key === 'Escape') {
    sel = null; refresh();
  }
});

/* ---------- PDF ---------- */
function toJpeg(canvas, quality) {
  return new Promise((resolve) => canvas.toBlob(b => resolve(b), 'image/jpeg', quality));
}
async function makePdf(dpi, quality = 0.92) {
  const P = T.paper(doc);
  const k = dpi / 25.4;
  const c = document.createElement('canvas');
  c.width = Math.round(P.w * k);
  c.height = Math.round(P.h * k);
  const ctx = c.getContext('2d');
  const pages = [];
  for (let i = 0; i < doc.pages; i++) {
    $('pdfStatus').textContent = `${i + 1} / ${doc.pages} ページ目を描いています…`;
    renderPage(ctx, i, k, { guides: false });
    const blob = await toJpeg(c, quality);
    if (!blob) throw new Error('画像にできませんでした');
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height });
  }
  const ptK = 72 / 25.4;
  return PDF.buildPdf(pages, { wPt: P.w * ptK, hPt: P.h * ptK, title: doc.title.text.trim() || '作品集', date: new Date() });
}
// コンビニ印刷のサービスは1ファイルの大きさに上限があるので、収まるまで解像度と画質を下げて作り直す
async function makeConbiniPdf() {
  let bytes = null;
  for (const step of H.CONBINI_STEPS) {
    bytes = await makePdf(step.dpi, step.quality);
    if (H.fitsConbini(bytes.length)) return { bytes, fits: true };
  }
  return { bytes, fits: false };
}
const ios = H.isIOS(navigator);
const inApp = H.isInAppBrowser(navigator);
let pdfFile = null;
function hidePdfReady() { $('pdfReady').hidden = true; }
function showPdfReady(bytes, name, conbini) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  pdfFile = typeof File === 'function' ? new File([blob], name, { type: 'application/pdf' }) : null;
  const url = H.objectUrl('pdf', blob);
  const dl = $('aPdfDl');
  dl.href = url;
  dl.download = name;
  $('aPdfOpen').href = url;
  $('bPdfShare').hidden = !(pdfFile && H.canShareFile(pdfFile));
  const size = H.formatSize(bytes.length);
  const what = `${doc.pages}ページのPDF「${name}」（${size}）`;
  $('pdfReadyMsg').textContent = ios
    ? `${what}ができました。「PDFをダウンロード」を押すと、「ファイル」アプリの「ダウンロード」に入ります。`
    : `${what}を保存しました。保存されていないときは、下のボタンを押してください。`;
  const hints = [];
  if (!$('bPdfShare').hidden) hints.push('「共有・「ファイル」に保存」からは、「"ファイル"に保存」やAirDropを選べます。');
  // Why not 共有の画面からコンビニ印刷のアプリへ直接渡せると書く: 各社の公式の案内で確かめられたのは、アプリの中から保存したPDFを選ぶ手順だけ
  if (conbini) hints.push('コンビニで印刷するときは、保存したPDFを、お店の印刷サービスのアプリかサイトで選んで登録します（使い方ガイドの「コンビニで印刷する」）。');
  hints.push('「PDFを開く」で開いたときは、画面の共有ボタン（四角から矢印が出ている形）から保存できます。');
  if (inApp) hints.push('LINEなどのアプリの中で開いていると、保存できないことがあります。そのときは、メニューから「Safariで開く」（または「ブラウザで開く」）を選んでから、もう一度「PDFを保存」を押してください。');
  $('pdfHint').textContent = hints.join('');
  $('pdfReady').hidden = false;
  // iPad・iPhone では、ここで自動で落とすと「ダウンロードしますか？」が二重に出たり止められたりするので、ボタンを押してもらう
  if (!ios && !inApp) H.clickDownload(url, name);
}
$('bPdfShare').addEventListener('click', async () => {
  if (!pdfFile) return;
  const r = await H.shareFile(pdfFile);
  if (r === 'failed') $('pdfStatus').textContent = '共有の画面を出せませんでした。「PDFをダウンロード」か「PDFを開く」を試してください。';
});
$('bPdf').addEventListener('click', async () => {
  const b = $('bPdf');
  if (!T.blocksOf(doc).length) { $('pdfStatus').textContent = 'PDFに出す作品がありません。一覧の「PDF」にチェックを入れてください。'; return; }
  const conbini = $('sConbini').checked;
  b.disabled = true;
  hidePdfReady();
  try {
    await ensureFonts();
    let bytes;
    let note = '';
    if (conbini) {
      const r = await makeConbiniPdf();
      bytes = r.bytes;
      note = r.fits
        ? 'コンビニ印刷の上限（1ファイル10MB）に収まっています。'
        : `小さくしても10MBに収まりませんでした（${H.formatSize(bytes.length)}）。PDFに出す作品を減らし、2回に分けて保存してください。`;
    } else {
      // 大きな画像を作れない端末（メモリの少ないスマホなど）では、解像度を下げてもう一度作る
      try { bytes = await makePdf(DPI); } catch (e) { bytes = await makePdf(150); }
      if (!H.fitsConbini(bytes.length)) note = 'このままではコンビニ印刷の上限（1ファイル10MB）を超えます。コンビニで印刷するときは「コンビニで印刷する」にチェックを入れて、もう一度保存してください。';
    }
    $('pdfStatus').textContent = note;
    showPdfReady(bytes, T.fileName(doc.title.text), conbini);
  } catch (e) {
    $('pdfStatus').textContent = 'PDFを作れませんでした。ページを減らすか、別のブラウザで試してください。';
  } finally {
    b.disabled = false;
  }
});

/* ---------- 作業内容のファイル ---------- */
// 作業ファイルに保存してから変わったかを、文書の指紋（文字列のハッシュ）で見る。作りかけは localStorage に残るが、
// ブラウザの記録を消すと消えるので、控えを取っていない変更があることを画面で知らせる。
// Why not 文書そのものをもう1つ localStorage に写す: 歌詞の多い文書では容量を倍に使ってしまう
const SAVED_KEY = 'tatekumi-cho:saved-hash';
function fingerprint(d) {
  const str = JSON.stringify(d);
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return String(h >>> 0);
}
function savedHash() { try { return localStorage.getItem(SAVED_KEY); } catch (e) { return null; } }
function markSaved() {
  try { localStorage.setItem(SAVED_KEY, fingerprint(doc)); } catch (e) { /* 残せなくても保存そのものは済んでいる */ }
  renderUnsaved();
}
function isUnsaved() { return doc.items.length > 0 && savedHash() !== fingerprint(doc); }
function renderUnsaved() { $('unsaved').hidden = !isUnsaved(); }
$('bExport').addEventListener('click', () => {
  const data = { app: 'tatekumi-cho', savedAt: new Date().toISOString(), ...doc };
  const name = T.fileName(doc.title.text).replace(/\.pdf$/, '') + '.json';
  H.download('json', new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name);
  markSaved();
  $('fileStatus').textContent = `「${name}」という名前で、この端末に保存しました（${ios ? '「ファイル」アプリの「ダウンロード」' : 'ダウンロードした場所'}に入っています）。` +
    (inApp ? 'LINEなどのアプリの中で開いていると保存できないことがあります。そのときはSafariで開き直してください。' : '');
});
$('fileImport').addEventListener('change', async () => {
  const f = $('fileImport').files && $('fileImport').files[0];
  $('fileImport').value = '';
  if (!f) return;
  if (f.size > 2 * 1024 * 1024) { $('fileStatus').textContent = 'ファイルが大きすぎます（2MB まで）。'; return; }
  try {
    const d = T.sanitize(JSON.parse(await f.text()));
    if (!d) throw new Error('形が違う');
    if (doc.items.length && !confirm(`いまの紙面を、選んだファイルの内容に入れかえます。よろしいですか？${isUnsaved() ? '\n\nいまの紙面には、作業ファイルに保存していない変更があります。入れかえると元に戻せません。' : ''}\n\n（いまの紙面を残したまま足したいときは「作業ファイルから作品を足す」を使います）`)) return;
    doc = d; cur = 0; sel = null; endEdit();
    syncSettings(); save(); refresh();
    markSaved();
    $('fileStatus').textContent = `「${f.name}」を開きました（${doc.items.length}件・${doc.pages}ページ）。`;
  } catch (e) {
    $('fileStatus').textContent = 'このファイルは開けませんでした。ウタツヅリの「作業ファイルに保存」で保存したファイルを選んでください。';
  }
});
// 追加で読み込む: 今の紙面を残したまま、ファイルの作品を後ろに足す（追加用の形でも、作業内容のファイルでもよい）
$('fileAdd').addEventListener('change', async () => {
  const f = $('fileAdd').files && $('fileAdd').files[0];
  $('fileAdd').value = '';
  if (!f) return;
  if (f.size > 2 * 1024 * 1024) { $('fileStatus').textContent = 'ファイルが大きすぎます（2MB まで）。'; return; }
  try {
    const adds = T.parseAddition(JSON.parse(await f.text()));
    if (!adds) throw new Error('形が違う');
    if (!adds.length) { $('fileStatus').textContent = `「${f.name}」に足せる作品がありませんでした（本文の text が空です）。`; return; }
    const before = doc.items.length;
    endEdit();
    doc = T.addItems(doc, adds).doc;
    sel = null;
    save(); refresh();
    const n = doc.items.length - before;
    $('fileStatus').textContent = `「${f.name}」から ${n}件を足しました（全部で${doc.items.length}件・${doc.pages}ページ）。` + (n < adds.length ? `作品は ${T.LIMITS.items} 件までなので、残りの ${adds.length - n}件は足していません。` : '');
  } catch (e) {
    $('fileStatus').textContent = 'このファイルは読み込めませんでした。ウタツヅリで保存したファイルか、下の「作品を足すファイルの書き方」に合わせたファイルを選んでください。';
  }
});
// 別のタブ（歌詞を足すページなど）で作業内容が変わったら、直している途中でなければ読み直す
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || editing) return;
  const d = load();
  if (!d) return;
  doc = d; sel = null;
  syncSettings(); refresh();
});
$('bNew').addEventListener('click', () => {
  if (doc.items.length && !confirm(`いまの作品と設定をすべて消して、白紙から始めます。よろしいですか？\n\n${isUnsaved() ? 'いまの紙面には、作業ファイルに保存していない変更があります。消すと元に戻せません。' : '消したあとでも、保存した作業ファイルを開けば戻せます。'}`)) return;
  doc = T.emptyDoc(); cur = 0; sel = null; endEdit();
  syncSettings(); save(); refresh();
});

/* ---------- 始める ---------- */
// 見本は本人の作品ではないので、「保存していない変更があります」を出さない
if (startedFresh) { try { localStorage.setItem(SAVED_KEY, fingerprint(doc)); } catch (e) { /* 出さないだけ */ } }
fillSelects();
syncSettings();
refresh();
if (document.fonts) document.fonts.addEventListener('loadingdone', redraw);
let rw = 0;
window.addEventListener('resize', () => { clearTimeout(rw); rw = setTimeout(redraw, 100); });
})();
