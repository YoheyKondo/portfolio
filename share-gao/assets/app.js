/* シェアガオ：画面の切り替え・入力・Canvas での描画・判定の表示・書き出し・localStorage */
(function () {
'use strict';

const G = window.ShareGao;
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const KEY = 'share-gao:v1';
const SVGNS = 'http://www.w3.org/2000/svg';

// 画像に使える書体。Murecho は画面の見出しにも使うので style.css で読み込み済み。
// ほかは選ばれたときに同梱フォント（fonts/）の font.css を足して読む（全部を最初に読むと重いため）
const FONTS = {
  murecho: { label: 'Murecho（すっきりしたゴシック）', family: '"Murecho"', weight: 800, slug: 'murecho' },
  zenkaku: { label: 'Zen Kaku Gothic New（太い角ゴシック）', family: '"Zen Kaku Gothic New"', weight: 900, slug: 'zen-kaku-gothic-new' },
  maru: { label: 'Zen Maru Gothic（丸ゴシック）', family: '"Zen Maru Gothic"', weight: 900, slug: 'zen-maru-gothic' },
  dela: { label: 'Dela Gothic One（極太）', family: '"Dela Gothic One"', weight: 400, slug: 'dela-gothic-one' },
  mincho: { label: 'Shippori Mincho B1（明朝）', family: '"Shippori Mincho B1"', weight: 800, slug: 'shippori-mincho-b1' },
  system: { label: 'この端末の標準のゴシック', family: 'system-ui', weight: 700, slug: null },
};
const FALLBACK = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic UI",Meiryo,sans-serif';
const STATUS_WORD = { ok: '収まる', edge: '端に近い', small: '小さい', cut: '切れる', hidden: '見えない' };
const SHAPE_NAME = { wide: '横長', square: '正方形', thumb: '小サムネ' };

let state = load();
let bgImg = null;
let ovMode = 'square';
let lastLay = null;
const linkedFonts = new Set(['murecho']);
const triedFonts = new Set();

/* ---------- 保存 ---------- */

function load() {
  try {
    return G.normalizeState(JSON.parse(localStorage.getItem(KEY) || 'null'));
  } catch (e) {
    return G.normalizeState(null);
  }
}

let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }, 300);
}

/* ---------- 書体 ---------- */

function fontOf(key) {
  return FONTS[key] || FONTS.murecho;
}

function fontStr(key, size) {
  const f = fontOf(key);
  return `${f.weight} ${size}px ${f.family}, ${FALLBACK}`;
}

// 選んだ書体の font.css を足し、画像に使う文字の分だけフォントを読む。読めたら描き直す
function ensureFont(key, text) {
  const f = fontOf(key);
  if (!f.slug || !document.fonts) return;
  if (!linkedFonts.has(key)) {
    linkedFonts.add(key);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `../fonts/${f.slug}/font.css`;
    link.addEventListener('load', () => ensureFont(key, text));
    document.head.appendChild(link);
    return;
  }
  const spec = fontStr(key, 64);
  let ready = true;
  try { ready = document.fonts.check(spec, text); } catch (e) {}
  // 読み込みに失敗しても描き直しを繰り返さないよう、同じ組み合わせは 1 回だけ試す
  const id = key + '\u0000' + text;
  if (ready || triedFonts.has(id)) return;
  triedFonts.add(id);
  document.fonts.load(spec, text).then(scheduleRender, () => {});
}

/* ---------- 描画 ---------- */

function makeMeasure(ctx, key) {
  if (!ctx) return (s, size) => [...s].reduce((w, c) => w + (c.charCodeAt(0) < 0x80 ? size * 0.55 : size), 0);
  return (s, size) => {
    ctx.font = fontStr(key, size);
    return ctx.measureText(s).width;
  };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCover(ctx, img) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const s = Math.max(G.W / iw, G.H / ih);
  const w = iw * s;
  const h = ih * s;
  ctx.drawImage(img, (G.W - w) / 2, (G.H - h) / 2, w, h);
}

// 1200×630 のシェア画像を描き、割り付けの結果を返す
function draw(canvas, s, img) {
  const ctx = canvas.getContext ? canvas.getContext('2d') : null;
  const lay = G.layout(s, makeMeasure(ctx, s.font));
  if (!ctx) return lay;
  ctx.save();
  ctx.clearRect(0, 0, G.W, G.H);
  ctx.fillStyle = s.bg;
  ctx.fillRect(0, 0, G.W, G.H);
  if (img) {
    drawCover(ctx, img);
    ctx.globalAlpha = s.dim;
    ctx.fillStyle = s.bg;
    ctx.fillRect(0, 0, G.W, G.H);
    ctx.globalAlpha = 1;
  }
  // 差し色の帯。端にあるので切れても困らない飾り
  ctx.fillStyle = s.accent;
  ctx.fillRect(0, G.H - 16, G.W, 16);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const el of lay.elements) {
    ctx.font = fontStr(s.font, el.size);
    if (el.kind === 'label') {
      ctx.fillStyle = s.accent;
      roundRect(ctx, el.x, el.y, el.w, el.h, 25);
      ctx.fill();
      ctx.fillStyle = G.inkOn(s.accent);
      ctx.fillText(el.text, el.x + 16, el.y + el.h / 2);
    } else if (el.kind === 'title') {
      ctx.fillStyle = s.fg;
      ctx.fillText(el.text, el.x, el.y + el.h / 2);
    } else {
      ctx.fillStyle = s.fg;
      ctx.globalAlpha = 0.86;
      ctx.fillText(el.text, el.x, el.y + el.h / 2);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
  return lay;
}

/* ---------- 切り取り線 ---------- */

function svgEl(name, attrs) {
  const e = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

// 見えなくなる部分を暗くし、範囲の角にトンボ（裁ち落としの目印）を付け、欠ける文字を赤枠で囲む
function drawOverlay(svg, mode, lay, j) {
  svg.replaceChildren();
  if (mode === 'none') return;
  const r = G.REGIONS[mode];
  const shade = { class: 'shade' };
  if (mode === 'square') {
    svg.append(svgEl('rect', { ...shade, x: 0, y: 0, width: r.x, height: G.H }), svgEl('rect', { ...shade, x: r.x + r.w, y: 0, width: G.W - r.x - r.w, height: G.H }));
  } else {
    svg.append(svgEl('rect', { ...shade, x: 0, y: 0, width: G.W, height: r.y }), svgEl('rect', { ...shade, x: 0, y: r.y + r.h, width: G.W, height: G.H - r.y - r.h }));
  }
  svg.append(svgEl('rect', { class: 'frame', x: r.x + 1.5, y: r.y + 1.5, width: r.w - 3, height: r.h - 3 }));
  const t = 26;
  const marks = [[r.x, r.y, 1, 1], [r.x + r.w, r.y, -1, 1], [r.x, r.y + r.h, 1, -1], [r.x + r.w, r.y + r.h, -1, -1]];
  for (const [x, y, dx, dy] of marks) svg.append(svgEl('path', { class: 'tombo', d: `M${x} ${y + dy * t}V${y}H${x + dx * t}` }));
  if (!lay || !j) return;
  const items = mode === 'square' ? j.square.items : j.wide.items;
  lay.elements.forEach((el, i) => {
    const st = items[i] && items[i].status;
    if (st === 'cut' || st === 'hidden') svg.append(svgEl('rect', { class: 'bad', x: el.x - 6, y: el.y - 6, width: el.w + 12, height: el.h + 12, rx: 6 }));
  });
}

/* ---------- 画面への反映 ---------- */

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    refresh();
  });
}

function render() {
  const lay = draw($('#cv'), state, bgImg);
  const j = G.judge(lay);
  lastLay = lay;
  drawOverlay($('#ov'), ovMode, lay, j);
  ensureFont(state.font, [state.title, state.label, state.site, '…'].join(''));

  const n = G.charCount(state.title);
  const ti = $('#tiC');
  ti.textContent = lay.fits
    ? `${n}字・${lay.lines.length}行／文字の大きさ ${lay.size}px`
    : `${n}字。3行に収まらないため、末尾を「…」で省いています。短くすると全部入ります`;
  ti.classList.toggle('warn', !lay.fits);
  $('#deC').textContent = `${G.charCount(state.desc)}字（長い説明文は、表示する側で途中から省かれることがあります）`;

  const c = G.contrast(state.fg, state.bg);
  const ct = $('#contrast');
  ct.textContent = bgImg
    ? '背景画像を使っているときは、文字が読めるかを画像で確かめてください。'
    : `文字と背景のコントラスト比 ${c}:1${c < 4.5 ? '（4.5:1 未満は、縮めたときに読みにくくなりがちです）' : ''}`;
  ct.classList.toggle('warn', !bgImg && c < 4.5);

  const chips = $('#chips');
  chips.replaceChildren(...['wide', 'square', 'thumb'].map((k) => {
    const li = document.createElement('li');
    const st = j[k].status;
    li.className = 'chip ' + st;
    const b = document.createElement('b');
    b.textContent = SHAPE_NAME[k];
    li.append(b, ' ' + STATUS_WORD[st]);
    li.title = G.describe(k, j);
    return li;
  }));
  return { lay, j };
}

function renderCheck() {
  const { j } = render();
  const src = $('#cv');
  const paint = (id, sx, sy, sw, sh) => {
    const cv = $(id);
    const ctx = cv.getContext ? cv.getContext('2d') : null;
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  };
  const sq = G.REGIONS.square;
  paint('#p1', 0, 0, G.W, G.H);
  paint('#p2', sq.x, sq.y, sq.w, sq.h);
  paint('#p3', sq.x, sq.y, sq.w, sq.h);
  $('#p3t').textContent = state.title.trim() || 'タイトル未入力';
  $('#p3s').textContent = state.site.trim();

  const set = (id, k) => {
    const p = $(id);
    p.className = 'verdict ' + j[k].status;
    p.textContent = `${STATUS_WORD[j[k].status]}：${G.describe(k, j)}`;
  };
  set('#vWide', 'wide');
  set('#vSquare', 'square');
  set('#vThumb', 'thumb');
  const ok = ['wide', 'square', 'thumb'].filter((k) => j[k].status === 'ok' || j[k].status === 'edge').length;
  $('#sum').textContent = ok === 3
    ? '3つの形すべてで、タイトルが読めます。このまま書き出せます。'
    : `3つの形のうち${ok}つで読めます。赤い表示の形を直すと、どこで共有されても読めるようになります。`;
  $('#meta').textContent = G.metaTags({ title: state.title, desc: state.desc, pageUrl: state.pageUrl, imageUrl: state.imageUrl, site: state.site });
}

/* ---------- 入力 ---------- */

function fillForm() {
  $('#ti').value = state.title;
  $('#la').value = state.label;
  $('#si').value = state.site;
  $('#de').value = state.desc;
  $('#pu').value = state.pageUrl;
  $('#iu').value = state.imageUrl;
  $$('input[name="al"]').forEach((r) => { r.checked = r.value === state.align; });
  $('#fo').value = state.font;
  $('#ms').value = String(state.maxSize);
  $('#msO').textContent = state.maxSize + 'px';
  $('#cBg').value = state.bg;
  $('#cFg').value = state.fg;
  $('#cAc').value = state.accent;
  $('#dm').value = String(Math.round(state.dim * 100));
  $('#dmO').textContent = Math.round(state.dim * 100) + '%';
  markPalette();
}

function markPalette() {
  $$('#pals button').forEach((b) => {
    const p = G.PALETTES[+b.dataset.p];
    b.setAttribute('aria-pressed', String(p.bg === state.bg && p.fg === state.fg && p.accent === state.accent));
  });
}

function update(patch) {
  state = G.normalizeState({ ...state, ...patch });
  save();
  render();
}

function bindForm() {
  $('#fo').replaceChildren(...Object.entries(FONTS).map(([k, f]) => {
    const o = document.createElement('option');
    o.value = k;
    o.textContent = f.label;
    return o;
  }));
  $('#pals').replaceChildren(...G.PALETTES.map((p, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.p = String(i);
    b.setAttribute('aria-label', `配色「${p.name}」`);
    b.style.setProperty('--pb', p.bg);
    b.style.setProperty('--pf', p.fg);
    b.style.setProperty('--pa', p.accent);
    const span = document.createElement('span');
    span.textContent = p.name;
    b.append(span);
    return b;
  }));

  const text = { ti: 'title', la: 'label', si: 'site', de: 'desc', pu: 'pageUrl', iu: 'imageUrl' };
  for (const [id, k] of Object.entries(text)) $('#' + id).addEventListener('input', (e) => update({ [k]: e.target.value }));
  $$('input[name="al"]').forEach((r) => r.addEventListener('change', () => update({ align: r.value })));
  $('#fo').addEventListener('change', (e) => update({ font: e.target.value }));
  $('#ms').addEventListener('input', (e) => {
    $('#msO').textContent = e.target.value + 'px';
    update({ maxSize: +e.target.value });
  });
  $('#pals').addEventListener('click', (e) => {
    const b = e.target.closest('[data-p]');
    if (!b) return;
    const p = G.PALETTES[+b.dataset.p];
    update({ bg: p.bg, fg: p.fg, accent: p.accent });
    fillForm();
  });
  for (const [id, k] of [['cBg', 'bg'], ['cFg', 'fg'], ['cAc', 'accent']]) {
    $('#' + id).addEventListener('input', (e) => {
      update({ [k]: e.target.value });
      markPalette();
    });
  }
  $('#dm').addEventListener('input', (e) => {
    $('#dmO').textContent = e.target.value + '%';
    update({ dim: +e.target.value / 100 });
  });
  $('#fi').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      bgImg = img;
      $('#bgOpts').hidden = false;
      render();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast('この画像は読み込めませんでした');
    };
    img.src = url;
  });
  $('#bgClear').addEventListener('click', () => {
    if (bgImg && bgImg.src.startsWith('blob:')) URL.revokeObjectURL(bgImg.src);
    bgImg = null;
    $('#fi').value = '';
    $('#bgOpts').hidden = true;
    render();
  });
  $('#f').addEventListener('submit', (e) => e.preventDefault());
  $$('[data-ov]').forEach((b) => b.addEventListener('click', () => {
    ovMode = b.dataset.ov;
    $$('[data-ov]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    const j = lastLay ? G.judge(lastLay) : null;
    drawOverlay($('#ov'), ovMode, lastLay, j);
  }));
}

/* ---------- 書き出し ---------- */

function toast(t) {
  const e = $('#toast');
  e.textContent = t;
  e.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => e.classList.remove('on'), 2200);
}

function bindExport() {
  $('#dl').addEventListener('click', () => {
    const cv = $('#cv');
    render();
    if (!cv.toBlob) return toast('このブラウザでは保存できませんでした');
    cv.toBlob((blob) => {
      if (!blob) return toast('このブラウザでは保存できませんでした');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'share-image-1200x630.png';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      const kb = Math.max(1, Math.round(blob.size / 1024));
      $('#pngInfo').textContent = `保存したファイル：1200×630、${kb.toLocaleString()}KB`;
    }, 'image/png');
  });
  $('#cpMeta').addEventListener('click', async () => {
    const text = $('#meta').textContent;
    try {
      await navigator.clipboard.writeText(text);
      toast('metaタグをコピーしました');
    } catch (e) {
      const range = document.createRange();
      range.selectNodeContents($('#meta'));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      toast('コピーできませんでした。選んだ部分をコピーしてください');
    }
  });
}

/* ---------- 画面の切り替え ---------- */

const VIEWS = ['top', 'make', 'check', 'sizes'];

function show(e) {
  const h = location.hash.slice(1);
  // 「本文へ移動」など画面の中の場所へのリンクでは、画面を切り替えない
  if (e && h && !VIEWS.includes(h) && document.getElementById(h)) return;
  const v = VIEWS.includes(h) ? h : 'top';
  VIEWS.forEach((x) => $('#v-' + x).classList.toggle('on', x === v));
  $$('nav [data-v]').forEach((a) => {
    if (a.dataset.v === v) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (v === 'make') render();
  if (v === 'check') renderCheck();
  if (v === 'top') drawHero();
  document.title = v === 'top' ? TITLE : `${$('#v-' + v + ' h2').textContent}｜シェアガオ`;
  try { window.scrollTo(0, 0); } catch (e) {}
}

const TITLE = document.title;

// 今出ている画面の画像を描き直す（フォントを読み終えたときなど）
function refresh() {
  const on = document.querySelector('.view.on');
  if (on && on.id === 'v-top') drawHero();
  if (on && on.id === 'v-check') renderCheck();
  else render();
}

function drawHero() {
  const sample = { ...G.DEFAULTS, title: '週末の作り置きを1時間で済ませる、5品の段取り', label: '暮らしの手順', site: 'くらしの手順メモ' };
  const lay = draw($('#heroCv'), sample, null);
  drawOverlay($('#heroOv'), 'square', lay, G.judge(lay));
  ensureFont(sample.font, sample.title + sample.label + sample.site);
}

bindForm();
bindExport();
fillForm();
window.addEventListener('hashchange', show);
show();
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(refresh);
}
})();
