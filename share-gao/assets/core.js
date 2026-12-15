/* シェアガオ：シェア画像の割り付け・日本語の折り返し・切れの判定・metaタグ（画面と Canvas に依存しない部分）
   ブラウザでは window.ShareGao、Node では module.exports として使う。外部ライブラリなし。
   文字幅は呼び出し側が measure(文字列, 文字の大きさ, 種類) で渡す（ブラウザでは Canvas の measureText） */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShareGao = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ---------- 画像の大きさと、切り取られる範囲 ---------- */

const W = 1200;
const H = 630;
// 1.91:1 の画像を 2:1 の枠に収めると、上下が 15px ずつ欠ける（1200 / 2 = 600）
const REGIONS = {
  wide: { x: 0, y: 0, w: W, h: H },
  wide21: { x: 0, y: 15, w: W, h: 600 },
  square: { x: (W - H) / 2, y: 0, w: H, h: H },
};
// 小さいサムネイルの表示の目安（正方形の範囲をこの大きさに縮めて見せる）。文字がこの大きさ未満なら読みにくい
const THUMB_PX = 120;
const THUMB_MIN_TEXT_PX = 11;
// 範囲の端にこれより近い文字は「ぎりぎり」とする
const EDGE_MARGIN = 12;

/* ---------- 日本語の折り返し（禁則） ---------- */

// 行頭に置かない文字：閉じ括弧・句読点・中点・繰り返し記号・長音・小書きの仮名・感嘆符と疑問符
const NO_START = new Set([...'、。，．,.:;!?！？：；)）]］}｝〕〉》」』】〙〗〟’”ゝゞヽヾ々〻ー‐゠–〜～…‥・ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ']);
// 行末に置かない文字：開き括弧
const NO_END = new Set([...'(（[［{｛〔〈《「『【〘〖〝‘“']);
// 英数字の続きは途中で折らない（URL や型番、英単語）
const WORD = /[A-Za-z0-9@#$%&*+\-=_/\\:.,'’!?~^|<>]/;
// 2 つ続けて使う記号は分けない（……、――）
const PAIRED = new Set([...'…‥―—']);

function tokenize(text) {
  const tokens = [];
  const chars = [...String(text)];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (WORD.test(c) && c.charCodeAt(0) < 0x80) {
      let t = c;
      while (i + 1 < chars.length && WORD.test(chars[i + 1]) && chars[i + 1].charCodeAt(0) < 0x80) t += chars[++i];
      tokens.push(t);
    } else if (PAIRED.has(c)) {
      let t = c;
      while (i + 1 < chars.length && chars[i + 1] === c) t += chars[++i];
      tokens.push(t);
    } else {
      tokens.push(c);
    }
  }
  return tokens;
}

const isSpace = (t) => /^\s+$/.test(t);
const firstChar = (t) => [...t][0];
const lastChar = (t) => { const a = [...t]; return a[a.length - 1]; };
const cannotStart = (t) => NO_START.has(firstChar(t));
const cannotEnd = (t) => NO_END.has(lastChar(t));

function trimLine(tokens) {
  const a = tokens.slice();
  while (a.length && isSpace(a[0])) a.shift();
  while (a.length && isSpace(a[a.length - 1])) a.pop();
  return a.join('');
}

// maxWidth に収まるように折り返す。width(文字列) は文字列の幅。
// 禁則は「追い出し」で処理する（前の行の最後の文字を次の行へ送る）。
// ぶら下げ（はみ出させる）にしないのは、はみ出した文字が切り取りの判定と画像の端を越えてしまうため
function wrap(text, maxWidth, width) {
  const lines = [];
  for (const para of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    let tokens = [];
    for (const t of tokenize(para)) {
      // 1 語だけで幅を超える英数字の続きは、文字ごとに折る
      if (t.length > 1 && width(t) > maxWidth) tokens.push(...t);
      else tokens.push(t);
    }
    let cur = [];
    for (const t of tokens) {
      if (!cur.length && isSpace(t)) continue;
      if (!cur.length || width((cur.join('') + t).trimEnd()) <= maxWidth) {
        cur.push(t);
        continue;
      }
      if (isSpace(t)) {
        lines.push(trimLine(cur));
        cur = [];
        continue;
      }
      const next = [t];
      while (cur.length > 1 && (cannotStart(next[0]) || cannotEnd(cur[cur.length - 1]))) next.unshift(cur.pop());
      lines.push(trimLine(cur));
      cur = next;
    }
    lines.push(trimLine(cur));
  }
  // 空の行は画像の中で意味を持たないので残さない
  return lines.filter((l) => l !== '');
}

// 末尾を「…」にして maxWidth に収める
function ellipsize(text, maxWidth, width) {
  if (width(text) <= maxWidth) return text;
  const chars = [...text];
  while (chars.length && width(chars.join('') + '…') > maxWidth) chars.pop();
  return chars.join('').trimEnd() + '…';
}

// タイトルが maxLines 行に収まる、いちばん大きな文字の大きさを探す
function fitText(text, o) {
  const step = o.step || 2;
  for (let size = o.maxSize; size >= o.minSize; size -= step) {
    const lines = wrap(text, o.maxWidth, (s) => o.measure(s, size));
    if (lines.length <= o.maxLines) return { size, lines, fits: true };
  }
  const size = o.minSize;
  const all = wrap(text, o.maxWidth, (s) => o.measure(s, size));
  const lines = all.slice(0, o.maxLines);
  // 収まらない分は最後の行に寄せてから末尾を「…」にする（どこで切れたかが分かるように）
  lines[lines.length - 1] = ellipsize(all.slice(o.maxLines - 1).join(''), o.maxWidth, (s) => o.measure(s, size));
  return { size, lines, fits: false };
}

/* ---------- 割り付け ---------- */

const ALIGNS = ['center', 'left'];
const BOXES = {
  // 中央寄せ：正方形に切り取られても残る幅（630px）の内側に、左右 36px の余白をとる
  center: { x: REGIONS.square.x + 36, w: REGIONS.square.w - 72 },
  left: { x: 88, w: W - 176 },
};
const LABEL_SIZE = 30;
const SITE_SIZE = 32;
const LINE_HEIGHT = 1.32;

// state: { title, label, site, align, maxSize }。measure(文字列, 大きさ, 'title'|'label'|'site')
function layout(state, measure) {
  const align = ALIGNS.includes(state.align) ? state.align : 'center';
  const box = BOXES[align];
  const anchorX = align === 'center' ? W / 2 : box.x;
  const placeX = (w) => (align === 'center' ? anchorX - w / 2 : anchorX);
  const elements = [];

  const title = String(state.title || '').trim() || 'タイトルを入れてください';
  const fit = fitText(title, {
    maxWidth: box.w,
    maxLines: 3,
    maxSize: clamp(Math.round(state.maxSize) || 84, 48, 120),
    minSize: 40,
    measure: (s, size) => measure(s, size, 'title'),
  });
  const lh = Math.round(fit.size * LINE_HEIGHT);

  let label = null;
  const labelText = String(state.label || '').trim();
  if (labelText) {
    const text = ellipsize(labelText, box.w - 32, (s) => measure(s, LABEL_SIZE, 'label'));
    const w = Math.ceil(measure(text, LABEL_SIZE, 'label')) + 32;
    label = { kind: 'label', text, size: LABEL_SIZE, w, h: 50 };
  }

  // ラベルとタイトルのまとまりを、上端からサイト名の上までの間で上下中央に置く
  const top = 56;
  const bottom = H - 140;
  const blockH = (label ? label.h + 28 : 0) + fit.lines.length * lh;
  let y = Math.round(top + Math.max(0, (bottom - top - blockH) / 2));
  if (label) {
    label.x = Math.round(placeX(label.w));
    label.y = y;
    elements.push(label);
    y += label.h + 28;
  }
  fit.lines.forEach((text, i) => {
    const w = Math.ceil(measure(text, fit.size, 'title'));
    // 判定に使うのは字面（行の高さではなく文字の大きさ）の範囲
    elements.push({ kind: 'title', line: i, text, size: fit.size, x: Math.round(placeX(w)), y: y + Math.round((lh - fit.size) / 2), w, h: fit.size, lineTop: y, lineHeight: lh });
    y += lh;
  });

  const siteText = String(state.site || '').trim();
  if (siteText) {
    const text = ellipsize(siteText, box.w, (s) => measure(s, SITE_SIZE, 'site'));
    const w = Math.ceil(measure(text, SITE_SIZE, 'site'));
    elements.push({ kind: 'site', text, size: SITE_SIZE, x: Math.round(placeX(w)), y: H - 104, w, h: SITE_SIZE });
  }
  return { align, box, anchorX, size: fit.size, lineHeight: lh, lines: fit.lines, fits: fit.fits, elements };
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/* ---------- 切れの判定 ---------- */

// 要素が範囲に対してどうなるか: 'ok' | 'edge'（端に近い）| 'cut'（一部が欠ける）| 'hidden'（全部見えない）
function placement(el, r) {
  const l = el.x;
  const t = el.y;
  const rr = el.x + el.w;
  const b = el.y + el.h;
  if (rr <= r.x || l >= r.x + r.w || b <= r.y || t >= r.y + r.h) return 'hidden';
  if (l < r.x || t < r.y || rr > r.x + r.w || b > r.y + r.h) return 'cut';
  const m = Math.min(l - r.x, t - r.y, r.x + r.w - rr, r.y + r.h - b);
  return m < EDGE_MARGIN ? 'edge' : 'ok';
}

const RANK = { ok: 0, edge: 1, small: 2, cut: 3, hidden: 3 };
const worst = (a) => a.reduce((w, s) => (RANK[s] > RANK[w] ? s : w), 'ok');

// 3 つの形（横長・正方形・小さいサムネイル）ごとの判定
function judge(lay) {
  const per = (region) => lay.elements.map((el) => ({ kind: el.kind, line: el.line, status: placement(el, region) }));
  const wideFull = per(REGIONS.wide);
  const wide21 = per(REGIONS.wide21);
  const square = per(REGIONS.square);
  const titleSquare = square.filter((e) => e.kind === 'title').map((e) => e.status);
  const thumbTextPx = Math.round((lay.size * THUMB_PX / REGIONS.square.w) * 10) / 10;

  const wideStatus = worst([...wideFull, ...wide21].map((e) => e.status));
  const squareStatus = worst(square.map((e) => e.status));
  let thumbStatus = worst(titleSquare);
  if (RANK[thumbStatus] < RANK.small && (thumbTextPx < THUMB_MIN_TEXT_PX || lay.lines.length > 3)) thumbStatus = 'small';

  return {
    wide: { status: wideStatus, items: wide21, cutBy21: wide21.some((e) => e.status === 'cut' || e.status === 'hidden') && wideFull.every((e) => e.status !== 'cut') },
    square: { status: squareStatus, items: square },
    thumb: { status: thumbStatus, textPx: thumbTextPx },
    fits: lay.fits,
  };
}

// 判定の結果を、画面に出す一文にする
function describe(shape, j) {
  const names = { title: 'タイトル', label: 'ラベル', site: 'サイト名' };
  const bad = (items, st) => [...new Set(items.filter((e) => st.includes(e.status)).map((e) => names[e.kind]))].join('・');
  if (shape === 'wide') {
    if (j.wide.status === 'ok') return '全体が表示されます。';
    if (j.wide.status === 'edge') return '表示されますが、2:1 の枠では上下の端にかかります。';
    return `2:1 の枠に収めると、${bad(j.wide.items, ['cut', 'hidden'])}の上下が欠けます。`;
  }
  if (shape === 'square') {
    const hidden = bad(j.square.items, ['hidden']);
    const cut = bad(j.square.items, ['cut']);
    if (j.square.status === 'ok') return '文字はすべて、正方形の範囲に収まっています。';
    if (j.square.status === 'edge') return `収まっていますが、${bad(j.square.items, ['edge'])}が左右の端に近く窮屈です。`;
    return [cut && `${cut}の左右が切れます`, hidden && `${hidden}は見えなくなります`].filter(Boolean).join('。') + '。中央寄せにすると収まります。';
  }
  if (j.thumb.status === 'small') return `縮めると文字が約${j.thumb.textPx}pxになり、読みにくくなります。タイトルを短くして大きくすると読めます。`;
  if (j.thumb.status === 'cut' || j.thumb.status === 'hidden') return 'タイトルの左右が切れて読めません。';
  return `縮めても文字は約${j.thumb.textPx}pxあり、読める目安です。`;
}

/* ---------- 色 ---------- */

function parseHex(s) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(s || '').trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// WCAG 2 のコントラスト比（1〜21）
function contrast(a, b) {
  const x = parseHex(a);
  const y = parseHex(b);
  if (!x || !y) return null;
  const l1 = luminance(x);
  const l2 = luminance(y);
  return Math.round(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)) * 100) / 100;
}

// 塗りの上に置く文字の色（白か黒の、コントラストが高いほう）
function inkOn(bg) {
  return (contrast(bg, '#ffffff') || 0) >= (contrast(bg, '#111111') || 0) ? '#ffffff' : '#111111';
}

/* ---------- metaタグ ---------- */

function escAttr(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function metaTags(m) {
  const title = String(m.title || '').replace(/\s+/g, ' ').trim();
  const desc = String(m.desc || '').replace(/\s+/g, ' ').trim();
  const url = String(m.pageUrl || '').trim() || 'https://example.com/page/';
  const image = String(m.imageUrl || '').trim() || 'https://example.com/share.png';
  const alt = String(m.alt || '').replace(/\s+/g, ' ').trim() || title;
  const site = String(m.site || '').trim();
  const rows = [
    ['property', 'og:type', m.type === 'article' ? 'article' : 'website'],
    ['property', 'og:title', title],
    desc && ['property', 'og:description', desc],
    ['property', 'og:url', url],
    site && ['property', 'og:site_name', site],
    ['property', 'og:image', image],
    ['property', 'og:image:width', String(W)],
    ['property', 'og:image:height', String(H)],
    ['property', 'og:image:alt', alt],
    ['name', 'twitter:card', 'summary_large_image'],
  ].filter(Boolean);
  return rows.map(([attr, key, val]) => `<meta ${attr}="${key}" content="${escAttr(val)}">`).join('\n');
}

/* ---------- 保存値 ---------- */

const PALETTES = [
  { name: '藍', bg: '#16235c', fg: '#ffffff', accent: '#ff6a4d' },
  { name: '生成り', bg: '#f4efe3', fg: '#1d1d1b', accent: '#c8361f' },
  { name: '深緑', bg: '#123d33', fg: '#ffffff', accent: '#f2c94c' },
  { name: '墨', bg: '#1c1c1e', fg: '#ffffff', accent: '#4cc3ff' },
  { name: '白', bg: '#ffffff', fg: '#16235c', accent: '#d6246e' },
];
const FONT_KEYS = ['murecho', 'zenkaku', 'maru', 'dela', 'mincho', 'system'];

const DEFAULTS = {
  title: '年末の大掃除を30分で終わらせる、部屋ごとの段取り表',
  label: '暮らしの手順',
  site: 'くらしの手順メモ',
  desc: '玄関から台所まで、1か所5分で回る順番と、先に用意する道具をまとめました。',
  pageUrl: '',
  imageUrl: '',
  align: 'center',
  font: 'murecho',
  maxSize: 84,
  bg: PALETTES[0].bg,
  fg: PALETTES[0].fg,
  accent: PALETTES[0].accent,
  dim: 0.6,
};

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);

// localStorage から読んだ値を確かめ、形の違う項目は既定値に戻す
function normalizeState(raw) {
  const s = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return s;
  for (const [k, max] of [['title', 200], ['label', 40], ['site', 60], ['desc', 400], ['pageUrl', 500], ['imageUrl', 500]]) {
    const v = str(raw[k], max);
    if (v !== null) s[k] = v;
  }
  if (ALIGNS.includes(raw.align)) s.align = raw.align;
  if (FONT_KEYS.includes(raw.font)) s.font = raw.font;
  if (Number.isFinite(raw.maxSize)) s.maxSize = clamp(Math.round(raw.maxSize), 48, 120);
  for (const k of ['bg', 'fg', 'accent']) if (parseHex(raw[k])) s[k] = '#' + parseHex(raw[k]).map((v) => v.toString(16).padStart(2, '0')).join('');
  if (Number.isFinite(raw.dim)) s.dim = clamp(raw.dim, 0, 0.9);
  return s;
}

// 文字数（サロゲートペアも 1 字に数える）
function charCount(s) {
  return [...String(s || '')].length;
}

return {
  W, H, REGIONS, THUMB_PX, THUMB_MIN_TEXT_PX, EDGE_MARGIN, BOXES, PALETTES, FONT_KEYS, DEFAULTS,
  tokenize, wrap, ellipsize, fitText, layout, placement, judge, describe,
  parseHex, contrast, inkOn, metaTags, escAttr, normalizeState, charCount,
};
});
