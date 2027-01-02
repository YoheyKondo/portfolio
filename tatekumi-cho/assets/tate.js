/* ウタツヅリ：縦書きの組版の計算（字の位置・自動の並べ方・保存値の検査）
   ブラウザでは window.Tatekumi、Node では module.exports として使う。画面とキャンバスに依存しない計算だけを置く。
   長さの単位はすべて mm、字の大きさの入力だけ pt（1pt = 25.4/72 mm）。句の位置は「句の右上の角」を紙の左上からの mm で持つ */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Tatekumi = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const PT_MM = 25.4 / 72;
const A4 = { w: 210, h: 297 };

// 書体。weight は fonts/ に同梱した太さ（1書体1太さ）。system は端末の書体で、読み込みを待たない
const FONTS = [
  { id: 'yuji', label: '筆（Yuji Syuku）', family: '"Yuji Syuku"', weight: 400, web: true },
  { id: 'kaisei', label: '明朝（Kaisei Opti）', family: '"Kaisei Opti"', weight: 700, web: true },
  { id: 'shippori', label: '太い明朝（Shippori Mincho B1）', family: '"Shippori Mincho B1"', weight: 800, web: true },
  { id: 'maru', label: '丸ゴシック（Zen Maru Gothic）', family: '"Zen Maru Gothic"', weight: 900, web: true },
  { id: 'kaku', label: '角ゴシック（Zen Kaku Gothic New）', family: '"Zen Kaku Gothic New"', weight: 900, web: true },
  { id: 'mincho', label: '端末の明朝', family: '"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP",serif', weight: 400, web: false },
  { id: 'gothic', label: '端末のゴシック', family: '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Noto Sans JP","Noto Sans CJK JP",sans-serif', weight: 400, web: false },
];
const SIZES = [10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 42, 48];
const TITLE_SIZES = [16, 20, 24, 28, 32, 36, 42, 48, 56, 64];
const AUTHOR_RATIO = 0.62; // 作者名は本文の字の 0.62 倍
const TITLE_RATIO = 1.25; // 作品のタイトルは本文の字の 1.25 倍
const LIMITS = { items: 300, text: 2000, author: 40, name: 60, title: 60, pages: 60 };

const DEFAULTS = {
  font: 'yuji', size: 20, titleSize: 32, track: 0.08, lead: 1.7,
  orient: 'portrait', dir: 'tate', margin: 20, gap: 12, pageNum: false,
};

// 縦書きで 90 度回して置く字（横書き用の形のままだと向きが合わないもの）。
// Why not 縦書き用の互換文字（︵ ﹁ など）に置き換える: 同梱の書体がその範囲を持っているとは限らず、持たないと別の書体で描かれて浮く
const ROTATE = new Set(Array.from('ー－—―‐‑–~～〜…‥「」『』（）［］【】〔〕｛｝〈〉《》＜＞＝：；｜＿‘’ｰ'));
// 字の枠の右上へ寄せる句読点と、少し右上へ寄せる小書きの仮名（横書きの形は枠の左下に寄っている）
const PUNCT = new Set(Array.from('、。，．'));
const SMALL = new Set(Array.from('ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ'));
// 前の字にくっつける結合文字（濁点・半濁点の結合形と異体字セレクタ）
const COMBINING = /^[\u3099\u309a\ufe00-\ufe0f\u{e0100}-\u{e01ef}]$/u;

function toFullWidth(ch) {
  const c = ch.codePointAt(0);
  if (ch === '"') return '”';
  if (c >= 0x21 && c <= 0x7e) return String.fromCodePoint(c + 0xfee0);
  return ch;
}

// 1字の種類と送り（字の大きさを 1 とした長さ）
function classify(ch) {
  const f = toFullWidth(ch);
  if (f === '　') return { ch: '', kind: 'space', adv: 1 };
  if (f === '“') return { ch: '〝', kind: 'up', adv: 1 };
  if (f === '”' || f === '＂') return { ch: '〟', kind: 'up', adv: 1 };
  if (ROTATE.has(f)) return { ch: f, kind: 'rot', adv: 1 };
  if (PUNCT.has(f)) return { ch: f, kind: 'punct', adv: 1 };
  if (SMALL.has(f)) return { ch: f, kind: 'small', adv: 1 };
  return { ch: f, kind: 'up', adv: 1 };
}

// 1行（縦の1列）を字の並びにする。2桁の半角数字と「!?」の2字は、1字分の枠に横に並べる（縦中横）。
// 3桁以上の数字は縦中横にすると潰れて読めないので、全角にして1字ずつ立てる
function tokenize(line) {
  const out = [];
  const re = /([0-9]+)|([!?]+)|( )|([\s\S])/gu;
  for (const m of String(line).matchAll(re)) {
    if (m[1] !== undefined || m[2] !== undefined) {
      const run = m[0];
      if (run.length === 2) out.push({ ch: run, kind: 'tcy', adv: 1 });
      else for (const c of run) out.push(classify(c));
    } else if (m[3] !== undefined) {
      out.push({ ch: '', kind: 'space', adv: 0.5 });
    } else if (COMBINING.test(m[4]) && out.length && out[out.length - 1].ch) {
      out[out.length - 1].ch += m[4];
    } else {
      out.push(classify(m[4]));
    }
  }
  return out;
}

// 入力を列（縦の行）に分ける。前後の空行は落とし、途中の空行は空の列として残す（列の間を空けたいとき用）
function splitLines(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/\s+$/u, ''));
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines;
}

// 縦の列を右から左へ並べる。返す字の位置 (x, y) は字の枠の中心で、塊の右上の角を原点に x は左がマイナス、y は下がプラス
function layoutColumns(lines, size, track, lead, x0, y0) {
  const unit = size * (1 + track);
  const pitch = size * lead;
  const glyphs = [];
  let height = 0;
  lines.forEach((line, c) => {
    let y = 0;
    let n = 0;
    for (const t of tokenize(line)) {
      if (t.kind !== 'space') glyphs.push({ ch: t.ch, kind: t.kind, x: x0 - (c * pitch + size / 2), y: y0 + y + size / 2, size });
      y += t.adv * unit;
      n++;
    }
    if (n) height = Math.max(height, y - track * size);
  });
  const width = lines.length ? (lines.length - 1) * pitch + size : 0;
  return { glyphs, width, height };
}

// 横書きの1行を字の並びにする。字は回さず寄せず、そのまま立てる。半角の英数字と記号は半分ほどの幅で送る
function tokenizeYoko(line) {
  const out = [];
  for (const c of String(line)) {
    if (COMBINING.test(c) && out.length && out[out.length - 1].ch) { out[out.length - 1].ch += c; continue; }
    if (c === ' ') out.push({ ch: '', kind: 'space', adv: 0.5 });
    else if (c === '　') out.push({ ch: '', kind: 'space', adv: 1 });
    else if (/^[\x21-\x7e]$/.test(c)) out.push({ ch: c, kind: 'up', adv: 0.55 });
    else out.push({ ch: c, kind: 'up', adv: 1 });
  }
  return out;
}

// 横書きの行を上から下へ並べる。字の位置 (x, y) は字の枠の中心で、塊の左上の角を原点にする
function layoutRows(lines, size, track, lead, x0, y0) {
  const pitch = size * lead;
  const glyphs = [];
  let width = 0;
  lines.forEach((line, r) => {
    let x = 0;
    let n = 0;
    for (const t of tokenizeYoko(line)) {
      if (t.kind !== 'space') glyphs.push({ ch: t.ch, kind: 'up', x: x0 + x + t.adv * size / 2, y: y0 + r * pitch + size / 2, size });
      x += t.adv * size + track * size;
      n++;
    }
    if (n) width = Math.max(width, x - track * size);
  });
  const height = lines.length ? (lines.length - 1) * pitch + size : 0;
  return { glyphs, width, height };
}

function fontOf(id) { return FONTS.find(f => f.id === id) || FONTS[0]; }
function sizeMm(pt) { return pt * PT_MM; }

// 作品（題）1つの組版。作品はタイトル・作者・本文の順に置く。
// 縦書きでは右からタイトル（大きめ1列）→作者（小さく1列、下の端をタイトルの下の端にそろえる）→本文の列。
// Why not 作者名を本文の左下に置く（句集の書き方）: 歌詞はタイトル・作者・歌詞の順に読むので、その順に並べる（2027-01-01 ユーザー決定）
function layoutBlock(block, doc) {
  const d = doc || DEFAULTS;
  const isTitle = block.kind === 'title';
  const pt = block.size || (isTitle ? d.titleSize : d.size);
  const size = sizeMm(pt);
  const track = d.track;
  const font = block.font || d.font;
  const name = isTitle ? '' : String(block.title || '').trim();
  const author = isTitle ? '' : String(block.author || '').trim();
  if (d.dir === 'yoko') return layoutYokoBlock(block, d, size, track, name, author, font);
  const glyphs = [];
  let x = 0;
  let height = 0;
  let nameH = 0;
  if (name) {
    const ts = size * TITLE_RATIO;
    const t = layoutColumns([name], ts, track, 1, 0, 0);
    glyphs.push(...t.glyphs);
    x = ts;
    nameH = t.height;
    height = t.height;
  }
  if (author) {
    const as = size * AUTHOR_RATIO;
    if (x) x += size * 0.45;
    const probe = layoutColumns([author], as, track, 1, 0, 0);
    const top = Math.max(0, nameH - probe.height);
    glyphs.push(...layoutColumns([author], as, track, 1, -x, top).glyphs);
    x += as;
    height = Math.max(height, top + probe.height);
  }
  const lines = splitLines(block.text);
  if (lines.length) {
    if (x) x += size * 0.9;
    const main = layoutColumns(lines, size, track, d.lead, -x, 0);
    glyphs.push(...main.glyphs);
    x += main.width;
    height = Math.max(height, main.height);
  }
  return { glyphs, w: x, h: height, size, font };
}

// 横書きの塊。上からタイトル（大きめ1行）→作者（小さく1行、右の端を塊の右の端にそろえる）→本文の行。
// 位置の持ち方は縦書きと同じ「塊の右上の角」なので、左上を原点に並べてから幅の分だけ左へずらす
function layoutYokoBlock(block, d, size, track, name, author, font) {
  const glyphs = [];
  let y = 0;
  let width = 0;
  if (name) {
    const ts = size * TITLE_RATIO;
    const t = layoutRows([name], ts, track, 1, 0, 0);
    glyphs.push(...t.glyphs);
    width = t.width;
    y = ts;
  }
  let authorGlyphs = [];
  let authorW = 0;
  if (author) {
    const as = size * AUTHOR_RATIO;
    if (y) y += size * 0.35;
    const a = layoutRows([author], as, track, 1, 0, y);
    authorGlyphs = a.glyphs;
    authorW = a.width;
    width = Math.max(width, a.width);
    y += as;
  }
  const lines = splitLines(block.text);
  if (lines.length) {
    if (y) y += size * 0.8;
    const main = layoutRows(lines, size, track, d.lead, 0, y);
    glyphs.push(...main.glyphs);
    width = Math.max(width, main.width);
    y += main.height;
  }
  for (const g of authorGlyphs) g.x += width - authorW;
  glyphs.push(...authorGlyphs);
  for (const g of glyphs) g.x -= width;
  return { glyphs, w: width, h: y, size, font };
}

function paper(doc) {
  return doc && doc.orient === 'landscape' ? { w: A4.h, h: A4.w } : { w: A4.w, h: A4.h };
}

function blocksOf(doc) {
  const list = [];
  if (doc.title && String(doc.title.text || '').trim()) list.push({ ...doc.title, kind: 'title', id: 'title' });
  for (const it of doc.items) if (printable(it)) list.push({ ...it, kind: 'verse' });
  return list;
}

// 句の塊が紙の上で占める四角（mm）
function bbox(block, doc) {
  const L = layoutBlock(block, doc);
  return { left: block.x - L.w, top: block.y, right: block.x, bottom: block.y + L.h, w: L.w, h: L.h };
}

// 指した点に重なる句（後から描いたものが上）。題は id 'title'
function hitTest(doc, page, mx, my, pad) {
  const p = pad || 0;
  const list = blocksOf(doc).filter(b => b.page === page);
  for (let i = list.length - 1; i >= 0; i--) {
    const r = bbox(list[i], doc);
    if (mx >= r.left - p && mx <= r.right + p && my >= r.top - p && my <= r.bottom + p) return list[i].id;
  }
  return null;
}

// 紙からはみ出さないように位置を収める（塊が紙より大きいときは右上をそろえる）
function clampPos(x, y, w, h, P) {
  const cx = Math.min(P.w, Math.max(Math.min(w, P.w), x));
  const cy = Math.max(0, Math.min(Math.max(0, P.h - h), y));
  return { x: Math.round(cx * 2) / 2, y: Math.round(cy * 2) / 2 };
}

// PDF に出す作品か（print が false のものは一覧に残すが、紙面と PDF には出さない）
function printable(it) { return it.print !== false; }

// 自動の並べ方。題は1ページ目の右端に置き、作品は右から左へ、段（上下の並び）を埋めてから次のページへ送る。
// 段の数は、いちばん長い作品が入るだけ自動で決める。
// Why not 段の数を設定で選ばせる: 川柳のような短い句だけでなく歌詞や詩も並べるので、決まった段に分ける設定は使わない（2027-01-01 ユーザー決定「段数設定は不要」）
// PDF に出さない作品は位置を変えない。新しいページ数と、位置を入れた文書を返す（元の文書は変えない）
function autoArrange(doc) {
  const d = { ...doc, items: doc.items.map(it => ({ ...it })), title: doc.title ? { ...doc.title } : null };
  if (d.dir === 'yoko') return arrangeYoko(d);
  const P = paper(d);
  const m = d.margin;
  const gx = d.gap;
  const tg = 12;
  const usableH = P.h - 2 * m;
  const items = d.items.filter(printable);
  const L = items.map(it => layoutBlock(it, d));
  const maxH = Math.max(0, ...L.map(l => l.h));
  const n = maxH > 0 ? Math.max(1, Math.floor((usableH + tg) / (maxH + tg))) : 1;
  const tierH = n > 1 ? (usableH - (n - 1) * tg) / n : usableH;
  const tierTop = t => m + t * (tierH + tg);

  let firstRight = P.w - m;
  if (d.title && String(d.title.text || '').trim()) {
    const T = layoutBlock({ ...d.title, kind: 'title' }, d);
    d.title.page = 0;
    d.title.x = P.w - m;
    d.title.y = m;
    firstRight = P.w - m - T.w - gx * 1.5;
  }
  let page = 0;
  let tier = 0;
  const startX = () => (page === 0 ? firstRight : P.w - m);
  let x = startX();
  let used = false; // この段にもう句を置いたか
  items.forEach((it, i) => {
    const w = L[i].w;
    if (used && x - w < m - 0.01) {
      tier++;
      if (tier >= n) { page++; tier = 0; }
      x = startX();
      used = false;
    }
    if (!used && page === 0 && x - w < m - 0.01 && x < P.w - m) {
      // 題の左に入らないほど幅のある句は次のページへ
      page++; tier = 0; x = startX();
    }
    it.page = page;
    it.x = Math.round(x * 2) / 2;
    it.y = Math.round(tierTop(tier) * 2) / 2;
    x -= w + gx;
    used = true;
  });
  d.pages = Math.min(LIMITS.pages, Math.max(1, page + 1));
  for (const it of d.items) if (!printable(it) && it.page >= d.pages) it.page = d.pages - 1;
  d.manual = false;
  return d;
}

// 横書きの自動の並べ方。題は1ページ目の上に置き、句は上から下へ、列（左右の並び）を左から埋めてから次のページへ送る
function arrangeYoko(d) {
  const P = paper(d);
  const m = d.margin;
  const gy = d.gap;
  const tg = 12;
  const usableW = P.w - 2 * m;
  const items = d.items.filter(printable);
  const L = items.map(it => layoutBlock(it, d));
  const maxW = Math.max(0, ...L.map(l => l.w));
  const n = maxW > 0 ? Math.max(1, Math.floor((usableW + tg) / (maxW + tg))) : 1;
  const colW = n > 1 ? (usableW - (n - 1) * tg) / n : usableW;
  const colLeft = t => m + t * (colW + tg);

  let firstTop = m;
  if (d.title && String(d.title.text || '').trim()) {
    const T = layoutBlock({ ...d.title, kind: 'title' }, d);
    d.title.page = 0;
    d.title.x = Math.round((m + T.w) * 2) / 2;
    d.title.y = m;
    firstTop = m + T.h + gy * 1.5;
  }
  let page = 0;
  let col = 0;
  const startY = () => (page === 0 ? firstTop : m);
  let y = startY();
  let used = false;
  items.forEach((it, i) => {
    const h = L[i].h;
    if (used && y + h > P.h - m + 0.01) {
      col++;
      if (col >= n) { page++; col = 0; }
      y = startY();
      used = false;
    }
    if (!used && page === 0 && y + h > P.h - m + 0.01 && y > m) {
      page++; col = 0; y = startY();
    }
    it.page = page;
    it.x = Math.round((colLeft(col) + L[i].w) * 2) / 2;
    it.y = Math.round(y * 2) / 2;
    y += h + gy;
    used = true;
  });
  d.pages = Math.min(LIMITS.pages, Math.max(1, page + 1));
  for (const it of d.items) if (!printable(it) && it.page >= d.pages) it.page = d.pages - 1;
  d.manual = false;
  return d;
}

let seq = 0;
function newId() {
  seq = (seq + 1) % 1e6;
  return 'q' + Date.now().toString(36) + seq.toString(36);
}

// 空行で区切ったまとめての入力を、作品の配列にする。まとまりの中で「#」か「＃」で始まる行はタイトル、
// 最後の行が「―」か「—」で始まれば作者名として扱い、残りを本文にする
function parseBulk(text) {
  const blocks = String(text || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  const out = [];
  for (const b of blocks) {
    let lines = splitLines(b);
    let title = '';
    const ti = lines.findIndex(l => /^\s*[#＃]/u.test(l));
    if (ti >= 0) {
      title = lines[ti].replace(/^\s*[#＃]+\s*/u, '').trim();
      lines = lines.filter((_, i) => i !== ti);
    }
    let author = '';
    const last = lines.length ? lines[lines.length - 1].trim() : '';
    if (lines.length > 1 && /^[―—–]+/u.test(last)) {
      author = last.replace(/^[―—–]+\s*/u, '');
      lines.pop();
    }
    lines = splitLines(lines.join('\n'));
    if (!lines.length) continue;
    out.push({ title: title.slice(0, LIMITS.name), text: lines.join('\n').slice(0, LIMITS.text), author: author.slice(0, LIMITS.author) });
  }
  return out;
}

// 列の中身を1行の見出しにする（一覧に出す用）
function preview(text) {
  return splitLines(text).map(l => l.trim()).filter(Boolean).join('／');
}

// 一覧や確かめの文に出す作品の名前（タイトルがあればタイトル、なければ本文の頭）
function label(it, max) {
  const n = max || 40;
  const t = String(it.title || '').trim() || preview(it.text);
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function num(v, lo, hi, def) {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
}
function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
function optSize(v, list) { return list.includes(v) ? v : null; }
function optFont(v) { return FONTS.some(f => f.id === v) ? v : null; }

// 保存値（localStorage や読み込んだファイル）を検査して、形の崩れたところを既定値に戻す。形そのものが違えば null
function sanitize(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return null;
  const orient = raw.orient === 'landscape' ? 'landscape' : 'portrait';
  const P = orient === 'landscape' ? { w: A4.h, h: A4.w } : A4;
  const pages = Math.round(num(raw.pages, 1, LIMITS.pages, 1));
  const pos = (o) => ({
    page: Math.round(num(o.page, 0, pages - 1, 0)),
    x: num(o.x, 0, P.w, P.w - DEFAULTS.margin),
    y: num(o.y, 0, P.h, DEFAULTS.margin),
  });
  const ids = new Set();
  const items = [];
  for (const it of raw.items.slice(0, LIMITS.items)) {
    if (!it || typeof it !== 'object') continue;
    const text = str(it.text, LIMITS.text);
    if (!text.trim()) continue;
    let id = typeof it.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(it.id) ? it.id : newId();
    if (ids.has(id) || id === 'title') id = newId();
    ids.add(id);
    items.push({ id, title: str(it.title, LIMITS.name), text, author: str(it.author, LIMITS.author), size: optSize(it.size, SIZES), font: optFont(it.font), print: it.print !== false, ...pos(it) });
  }
  const t = raw.title && typeof raw.title === 'object' ? raw.title : {};
  return {
    v: 2,
    font: optFont(raw.font) || DEFAULTS.font,
    size: optSize(raw.size, SIZES) || DEFAULTS.size,
    titleSize: optSize(raw.titleSize, TITLE_SIZES) || DEFAULTS.titleSize,
    track: num(raw.track, 0, 0.6, DEFAULTS.track),
    lead: num(raw.lead, 1.2, 3, DEFAULTS.lead),
    orient,
    dir: raw.dir === 'yoko' ? 'yoko' : 'tate',
    margin: num(raw.margin, 5, 50, DEFAULTS.margin),
    gap: num(raw.gap, 0, 60, DEFAULTS.gap),
    pageNum: raw.pageNum === true,
    pages,
    manual: raw.manual === true,
    title: { text: str(t.text, LIMITS.title), size: optSize(t.size, TITLE_SIZES), font: optFont(t.font), ...pos(t) },
    items,
  };
}

// 追加用の JSON（今の紙面を置き換えずに作品を足すためのもの）を、作品の配列にする。
// 受け付ける形は「作品の配列」か「items に作品の配列を持つもの」で、作業内容のファイルもそのまま読める。
// 作品は text（本文・歌詞）が必須で、title・author は任意。lyrics は text の別名として読む。
// 形が違えば null、作品が1つもなければ空の配列を返す。位置や書体は持ち込まず、足す側で決める
function parseAddition(raw) {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray(raw.items) ? raw.items : null;
  if (!list) return null;
  const out = [];
  for (const it of list.slice(0, LIMITS.items)) {
    if (!it || typeof it !== 'object') continue;
    const body = typeof it.text === 'string' ? it.text : typeof it.lyrics === 'string' ? it.lyrics : '';
    const text = splitLines(body).join('\n').slice(0, LIMITS.text);
    if (!text.trim()) continue;
    out.push({ title: str(it.title, LIMITS.name).trim(), author: str(it.author, LIMITS.author).trim(), text });
  }
  return out;
}

// PDF に出すかを切り替える（元の文書は変えない）。外した作品は一覧と JSON に残り、紙面と PDF からだけ消える。
// 自動の並べ方なら並べ直し、手で並べているときは、戻した作品が今ないページを指していれば最後のページに置く
function setPrint(doc, ids, on) {
  const d = { ...doc, items: doc.items.map(it => ({ ...it })), title: doc.title ? { ...doc.title } : doc.title };
  for (const it of d.items) if (ids.includes(it.id)) it.print = on;
  if (!d.manual) return autoArrange(d);
  if (on) for (const it of d.items) if (ids.includes(it.id) && it.page >= d.pages) it.page = d.pages - 1;
  return d;
}

// 2回のタップ（クリック）がダブルタップか。同じ作品を、短い間に、ほぼ同じ場所で2回押したときだけ真
// Why not ブラウザの dblclick を使う: iPhone・iPad の Safari では、指の2回押しで dblclick が出ないことがある
const DOUBLE_TAP = { ms: 450, px: 24 };
function isDoubleTap(prev, now) {
  if (!prev || !now || !prev.id || prev.id !== now.id) return false;
  const dt = now.t - prev.t;
  return dt >= 0 && dt <= DOUBLE_TAP.ms && Math.hypot(now.x - prev.x, now.y - prev.y) <= DOUBLE_TAP.px;
}

// ページの中で、ほかの作品と重ならずに w×h（mm）の塊を置ける場所（右上の角）を探す。見つからなければ null。
// 縦書きは上の段から右→左、横書きは左の列から上→下の順に探す（自動の並べ方と同じ向き）
function freeSpot(doc, page, id, w, h) {
  const P = paper(doc);
  const m = doc.margin;
  const g = Math.max(2, doc.gap / 2);
  const others = blocksOf(doc).filter(b => b.page === page && b.id !== id).map(b => bbox(b, doc));
  const clear = (x, y) => !others.some(r => x - w < r.right + g && x > r.left - g && y < r.bottom + g && y + h > r.top - g);
  if (doc.dir === 'yoko') {
    for (let x = m + w; x <= P.w - m + 0.01; x += 1) for (let y = m; y + h <= P.h - m + 0.01; y += 1) if (clear(x, y)) return { x, y };
  } else {
    for (let y = m; y + h <= P.h - m + 0.01; y += 1) for (let x = P.w - m; x - w >= m - 0.01; x -= 1) if (clear(x, y)) return { x, y };
  }
  return null;
}

// 作品（題は 'title'）をほかのページへ移す（元の文書は変えない）。page に今のページ数を渡すと、新しいページを足して移す。
// 移した先では空いている場所に置き、空きがなければ余白の右上（横書きは左上）に重ねて置く。手で並べた扱いになる
function moveToPage(doc, id, page) {
  const d = { ...doc, items: doc.items.map(it => ({ ...it })), title: doc.title ? { ...doc.title } : doc.title };
  const t = id === 'title' ? d.title : d.items.find(i => i.id === id);
  if (!t || !Number.isInteger(page) || page < 0 || page > d.pages || t.page === page) return d;
  if (page === d.pages) {
    if (d.pages >= LIMITS.pages) return d;
    d.pages++;
  }
  const L = layoutBlock({ ...t, kind: id === 'title' ? 'title' : 'verse' }, d);
  t.page = page;
  const P = paper(d);
  const spot = freeSpot(d, page, id, L.w, L.h) || (d.dir === 'yoko' ? { x: d.margin + L.w, y: d.margin } : { x: P.w - d.margin, y: d.margin });
  const p = clampPos(spot.x, spot.y, L.w, L.h, P);
  t.x = p.x; t.y = p.y;
  d.manual = true;
  return d;
}

// 作品を文書の後ろに足す（元の文書は変えない）。手で並べていなければ全体を並べ直し、
// 手で並べていれば最後のページの左上に置く（動かした配置を崩さない）。入りきらない分は足さない
function addItems(doc, adds) {
  const d = { ...doc, items: doc.items.map(it => ({ ...it })), title: doc.title ? { ...doc.title } : doc.title };
  const room = Math.max(0, LIMITS.items - d.items.length);
  const page = Math.max(0, (d.pages || 1) - 1);
  const added = adds.slice(0, room).map(a => ({
    id: newId(), title: str(a.title, LIMITS.name), text: str(a.text, LIMITS.text), author: str(a.author, LIMITS.author),
    size: null, font: null, print: true, page, x: 0, y: 0,
  }));
  d.items.push(...added);
  if (!d.manual) return { doc: autoArrange(d), added: added.map(a => a.id) };
  const P = paper(d);
  for (const it of added) {
    const L = layoutBlock(it, d);
    const p = clampPos(d.margin + L.w, d.margin, L.w, L.h, P);
    it.x = p.x; it.y = p.y;
  }
  return { doc: d, added: added.map(a => a.id) };
}

// 作品だけを追加用の形で書き出す（タイトル・作者・本文の3つ。ほかの紙面に足すとき用）
function exportAddition(doc) {
  return { app: 'tatekumi-cho', kind: 'kashi', v: 1, items: doc.items.map(it => ({ title: it.title || '', author: it.author || '', text: it.text })) };
}

// 初めて開いたときの見本（このツールのために書いた句）
function sampleDoc() {
  const d = {
    ...DEFAULTS, v: 2, pages: 1, manual: false,
    title: { text: '新春句会', size: null, font: null, page: 0, x: 0, y: 0 },
    items: [
      { text: '元日の　寝坊をゆるす　鐘の音', author: '春風' },
      { text: '書き初めの　筆より先に　猫が来る', author: '墨丸' },
      { text: '年賀状　一言添えて　三日過ぎ', author: '三日坊' },
      { text: 'おせち箱\n数の子だけが\n先に減る', author: '小春' },
    ].map(it => ({ title: '', ...it, id: newId(), size: null, font: null, page: 0, x: 0, y: 0 })),
  };
  return autoArrange(d);
}

function emptyDoc() {
  return { ...DEFAULTS, v: 2, pages: 1, manual: false, title: { text: '', size: null, font: null, page: 0, x: A4.w - DEFAULTS.margin, y: DEFAULTS.margin }, items: [] };
}

// ファイル名に使えない字を除く
function fileName(title) {
  const base = String(title || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 40);
  return (base || '作品集') + '.pdf';
}

// 字の描き方（キャンバスでの位置の補正）。dx, dy は字の大きさを 1 とした中心のずらし
function glyphShift(kind) {
  if (kind === 'punct') return { dx: 0.5, dy: -0.5 };
  if (kind === 'small') return { dx: 0.1, dy: -0.12 };
  return { dx: 0, dy: 0 };
}

return {
  PT_MM, A4, FONTS, SIZES, TITLE_SIZES, AUTHOR_RATIO, TITLE_RATIO, LIMITS, DEFAULTS,
  toFullWidth, classify, tokenize, tokenizeYoko, splitLines, layoutColumns, layoutRows, layoutBlock, fontOf, sizeMm,
  paper, printable, blocksOf, bbox, hitTest, clampPos, autoArrange, setPrint, isDoubleTap, freeSpot, moveToPage, DOUBLE_TAP, newId, parseBulk, preview, label, parseAddition, addItems, exportAddition,
  sanitize, sampleDoc, emptyDoc, fileName, glyphShift,
};
});
