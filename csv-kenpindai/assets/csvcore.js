/* CSV検品台：読み込み・判定・検品・変換・書き出しの処理（画面に依存しない部分）
   ブラウザでは window.CsvCore、Node では module.exports として使う。外部ライブラリなし。 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CsvCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ---------- 文字コード ---------- */

const ENC_LABEL = {
  'empty': '（空のファイル）',
  'ascii': '英数字のみ（UTF-8 / Shift_JIS 共通）',
  'utf-8': 'UTF-8',
  'shift_jis': 'Shift_JIS',
  'utf-16le': 'UTF-16（リトルエンディアン）',
  'utf-16be': 'UTF-16（ビッグエンディアン）'
};

function hasDecoder(label) {
  try { new TextDecoder(label); return true; } catch (e) { return false; }
}

// バイト列から文字コードを推定する。BOM を最優先し、次に UTF-8 として正しく読めるかを見る
function detectEncoding(bytes) {
  const n = bytes.length;
  if (n === 0) return { enc: 'empty', bom: false };
  if (n >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return { enc: 'utf-8', bom: true };
  if (n >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) return { enc: 'utf-16le', bom: true };
  if (n >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) return { enc: 'utf-16be', bom: true };
  let ascii = true;
  for (let i = 0; i < n; i++) if (bytes[i] >= 0x80) { ascii = false; break; }
  if (ascii) return { enc: 'ascii', bom: false };
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return { enc: 'utf-8', bom: false }; } catch (e) { /* UTF-8 ではない */ }
  return { enc: 'shift_jis', bom: false };
}

// 指定（または推定）した文字コードで文字列に直す。bad は読めなかったバイトの数（U+FFFD の数）
function decodeBytes(bytes, forced) {
  const det = detectEncoding(bytes);
  let enc = forced && forced !== 'auto' ? forced : det.enc;
  let start = 0;
  if (det.bom) start = det.enc === 'utf-8' ? 3 : 2;
  if (forced && forced !== 'auto' && forced !== det.enc) {
    // 指定と BOM が食い違うときは、BOM は取り除かない（中身として見せる）
    if (!(forced === 'utf-8' && det.enc === 'utf-8')) start = 0;
  }
  const body = bytes.subarray(start);
  let label = enc === 'ascii' || enc === 'empty' ? 'utf-8' : enc;
  if (!hasDecoder(label)) label = 'utf-8';
  const text = new TextDecoder(label).decode(body);
  let bad = 0;
  for (let i = text.indexOf('\uFFFD'); i !== -1; i = text.indexOf('\uFFFD', i + 1)) bad++;
  return { text, enc, bom: det.bom && start > 0, detected: det.enc, bad };
}

/* ---------- 区切り文字 ---------- */

const DELIMS = [',', '\t', ';', '|'];
const DELIM_LABEL = { ',': 'カンマ', '\t': 'タブ', ';': 'セミコロン', '|': '縦棒（|）' };

function detectDelimiter(text) {
  const sample = text.slice(0, 65536);
  let best = ',', bestScore = 0;
  for (const d of DELIMS) {
    const p = parse(sample, d, 60);
    const counts = p.rows.filter(r => !(r.length === 1 && r[0] === '')).map(r => r.length);
    if (!counts.length) continue;
    const freq = new Map();
    counts.forEach(c => freq.set(c, (freq.get(c) || 0) + 1));
    let mode = 1, modeN = 0;
    freq.forEach((v, k) => { if (v > modeN || (v === modeN && k > mode)) { mode = k; modeN = v; } });
    if (mode < 2) continue;
    const score = modeN / counts.length + Math.min(mode, 50) / 1000;
    if (score > bestScore + 1e-9) { best = d; bestScore = score; }
  }
  return best;
}

/* ---------- 読み取り（RFC 4180 を基本に、崩れたファイルも最後まで読む） ---------- */

function countNl(s) {
  let crlf = 0, lf = 0, cr = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 13) { if (s.charCodeAt(i + 1) === 10) { crlf++; i++; } else cr++; }
    else if (c === 10) lf++;
  }
  return { crlf, lf, cr, n: crlf + lf + cr };
}

// rows: 各レコードの値の配列、rowLine: レコードが始まる物理行（1から）
function parse(text, delim, maxRows) {
  const rows = [], rowLine = [];
  const eol = { crlf: 0, lf: 0, cr: 0 };
  const stray = [];
  let unclosed = null;
  const d = (delim || ',').charCodeAt(0);
  const len = text.length;
  let pos = 0, line = 1;
  const limit = maxRows || Infinity;
  while (pos < len && rows.length < limit) {
    const row = [];
    const startLine = line;
    for (;;) {
      if (text.charCodeAt(pos) === 34) {
        const fieldLine = line;
        let val = '', p = pos + 1, closed = false;
        while (p < len) {
          const q = text.indexOf('"', p);
          if (q === -1) { const seg = text.slice(p); val += seg; line += countNl(seg).n; p = len; break; }
          const seg = text.slice(p, q);
          val += seg; line += countNl(seg).n;
          if (text.charCodeAt(q + 1) === 34) { val += '"'; p = q + 2; continue; }
          p = q + 1; closed = true; break;
        }
        if (!closed && !unclosed) unclosed = { row: rows.length, col: row.length, line: fieldLine };
        const ex = p;
        while (p < len) { const c = text.charCodeAt(p); if (c === d || c === 10 || c === 13) break; p++; }
        if (p > ex) { val += text.slice(ex, p); stray.push([rows.length, row.length]); }
        row.push(val);
        pos = p;
      } else {
        let p = pos;
        while (p < len) { const c = text.charCodeAt(p); if (c === d || c === 10 || c === 13) break; p++; }
        const val = text.slice(pos, p);
        if (val.indexOf('"') !== -1) stray.push([rows.length, row.length]);
        row.push(val);
        pos = p;
      }
      if (pos >= len) break;
      const c = text.charCodeAt(pos);
      if (c === d) {
        pos++;
        if (pos >= len) { row.push(''); break; }
        continue;
      }
      if (c === 13) { if (text.charCodeAt(pos + 1) === 10) { eol.crlf++; pos += 2; } else { eol.cr++; pos++; } }
      else { eol.lf++; pos++; }
      line++;
      break;
    }
    rows.push(row);
    rowLine.push(startLine);
  }
  return { rows, rowLine, eol, stray, unclosed, truncated: pos < len };
}

/* ---------- 文字の判定・変換の部品 ---------- */

const HW_KANA = '。「」、・ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン゛゜';
const DAKU = 'カキクケコサシスセソタチツテトハヒフヘホ';
const HANDAKU = 'ハヒフヘホ';

function kanaToFull(s) {
  if (!/[\uFF61-\uFF9F]/.test(s)) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0xFF61 || c > 0xFF9F) { out += s[i]; continue; }
    let f = HW_KANA[c - 0xFF61];
    const nx = s.charCodeAt(i + 1);
    if (nx === 0xFF9E) {
      if (DAKU.indexOf(f) !== -1) { f = String.fromCharCode(f.charCodeAt(0) + 1); i++; }
      else if (f === 'ウ') { f = 'ヴ'; i++; }
      else if (f === 'ワ') { f = 'ヷ'; i++; }
      else if (f === 'ヲ') { f = 'ヺ'; i++; }
    } else if (nx === 0xFF9F && HANDAKU.indexOf(f) !== -1) { f = String.fromCharCode(f.charCodeAt(0) + 2); i++; }
    out += f;
  }
  return out;
}

function digitsToHalf(s) {
  return s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
}

const RE_ZERO = /^-?0\d+$/;
const RE_INT = /^-?\d+$/;
const RE_DEC = /^-?\d+\.\d+$/;
const RE_EXP = /^[+-]?\d+(\.\d+)?[eE][+-]?\d+$/;
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const RE_MDAY = /^(\d{1,2})[\/-](\d{1,2})$/;
const RE_MON1 = new RegExp('^' + MON + '[\\s\\-/]?\\d{1,2}$', 'i');
const RE_MON2 = new RegExp('^\\d{1,2}[\\s\\-/]?' + MON + '$', 'i');
const RE_DATE = /^(\d{4})([\/.-])(\d{1,2})\2(\d{1,2})(\s+\d{1,2}:\d{2}(:\d{2})?)?$/;
const RE_DATE_JA = /^(\d{4})年(\d{1,2})月(\d{1,2})日(\s*\d{1,2}:\d{2}(:\d{2})?)?$/;
const RE_SPACE = /^[\s\u3000]|[\s\u3000]$/;

function sigDigits(v) {
  const s = v.replace(/^-/, '').replace('.', '').replace(/^0+/, '');
  return s.length;
}

const RE_TIME = /^(\d{1,2}):([0-5]\d)(:[0-5]\d(\.\d+)?)?(\s?[AaPp][Mm])?$/;
const RE_DMY = /^(\d{1,4})([\/-])(\d{1,2})\2(\d{1,4})$/;

// 数式として読まれうる値：= + @ タブ CR LF（全角の ＝ ＋ ＠ も）で始まる値と、数値ではない - で始まる値。
// 負の数（-3、-1.5 など）は数式ではないので含めない
function isFormulaLike(v) {
  if (!v) return false;
  const c0 = v.charCodeAt(0);
  if (c0 === 61 || c0 === 43 || c0 === 64 || c0 === 9 || c0 === 13 || c0 === 10) return true; // = + @ TAB CR LF
  if (c0 === 0xFF1D || c0 === 0xFF0B || c0 === 0xFF20) return true; // ＝ ＋ ＠
  if (c0 === 45 || c0 === 0xFF0D) { // - －
    if (v.length < 2) return false; // 「-」だけの値は空欄の印として使われるので除く
    if (c0 === 45 && (RE_INT.test(v) || RE_DEC.test(v) || RE_EXP.test(v))) return false;
    return true;
  }
  return false;
}

// 3つの数字の組（1-2-3、12/31/26 など）。4桁の年で始まる「年月日」は日付として扱うので除く
function threePartDate(v) {
  const m = RE_DMY.exec(v);
  if (!m || RE_DATE.test(v)) return false;
  const a = +m[1], b = +m[3], c = +m[4];
  const md = (x, y) => x >= 1 && x <= 12 && y >= 1 && y <= 31;
  if (m[1].length > 2 && m[4].length > 2) return false;
  return md(b, c) || md(a, b) || md(b, a);
}

// Excel などの表計算ソフトがそのまま開くと値が変わる可能性
function excelRisk(v) {
  if (!v) return null;
  if (isFormulaLike(v)) return 'formula';
  const c0 = v.charCodeAt(0);
  const numStart = (c0 >= 48 && c0 <= 57) || c0 === 45 || c0 === 43;
  if (numStart) {
    if (RE_ZERO.test(v)) return sigDigits(v) > 15 ? 'zero+long' : 'zero';
    if ((RE_INT.test(v) || RE_DEC.test(v)) && sigDigits(v) > 15) return 'long';
    if (RE_EXP.test(v)) return 'expo';
    const m = RE_MDAY.exec(v);
    if (m) { const a = +m[1], b = +m[2]; if ((a >= 1 && a <= 12 && b >= 1 && b <= 31) || (b >= 1 && b <= 12 && a >= 1 && a <= 31)) return 'datey'; }
    if (threePartDate(v)) return 'datey';
    if (RE_TIME.test(v)) return 'timey';
  }
  if (v.length <= 16 && (RE_MON1.test(v) || RE_MON2.test(v))) return 'datey';
  return null;
}

// CSV 用：数式として読まれうる値の先頭に ' を付ける。n は付けたセルの数
function neutralizeRows(rows) {
  let n = 0;
  const out = rows.map(row => row.map(v => {
    if (!isFormulaLike(v)) return v;
    n++;
    return "'" + v;
  }));
  return { rows: out, n };
}

// 年月日の形の値：書き方の種類と、存在する日付かどうか
function dateInfo(v) {
  let m = RE_DATE.exec(v), y, mo, dd, key, time;
  if (m) { y = +m[1]; mo = m[3]; dd = m[4]; key = m[2]; time = m[5] || ''; }
  else {
    m = RE_DATE_JA.exec(v);
    if (!m) return null;
    y = +m[1]; mo = m[2]; dd = m[3]; key = '年'; time = m[4] || '';
  }
  key += (mo.length === 2 ? 'MM' : 'M') + (dd.length === 2 ? 'DD' : 'D') + (time ? 'T' : '');
  const M = +mo, D = +dd;
  const dim = [31, (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const valid = M >= 1 && M <= 12 && D >= 1 && D <= dim[M - 1];
  return { key, valid, y, m: M, d: D, time: time.trim() };
}

const DATE_KEY_LABEL = k => {
  const sep = k[0] === '年' ? '年月日' : k[0] === '/' ? 'スラッシュ' : k[0] === '-' ? 'ハイフン' : 'ドット';
  const pad = k.indexOf('MM') !== -1 && k.indexOf('DD') !== -1 ? '0埋め' : k.indexOf('MM') === -1 && k.indexOf('DD') === -1 ? '0なし' : '一部0埋め';
  return sep + '・' + pad + (k.slice(-1) === 'T' ? '・時刻つき' : '');
};

/* ---------- Shift_JIS の書き出し（TextDecoder で逆引き表を一度だけ作る） ---------- */

let SJIS = null; // Map: コードポイント → [lead, trail]
function sjisTable() {
  if (SJIS) return SJIS;
  SJIS = new Map();
  if (!hasDecoder('shift_jis')) return SJIS;
  // 2バイト文字をすべて並べ、改行で区切って一度に読む。読めない組は U+FFFD になる
  const pairs = [];
  const buf = [];
  for (let lead = 0x81; lead <= 0xFC; lead++) {
    if (lead > 0x9F && lead < 0xE0) continue;
    for (let trail = 0x40; trail <= 0xFC; trail++) {
      if (trail === 0x7F) continue;
      pairs.push([lead, trail]);
      buf.push(lead, trail, 0x0A);
    }
  }
  const parts = new TextDecoder('shift_jis').decode(new Uint8Array(buf)).split('\n');
  for (let i = 0; i < pairs.length; i++) {
    const s = parts[i];
    if (!s || s === '\uFFFD' || s.indexOf('\uFFFD') !== -1) continue;
    const cp = s.codePointAt(0);
    if (s.length !== (cp > 0xFFFF ? 2 : 1)) continue;
    if (cp >= 0xE000 && cp <= 0xF8FF) continue; // 外字（私用領域）は書き出さない
    const lead = pairs[i][0], trail = pairs[i][1];
    const pointer = (lead - (lead < 0xA0 ? 0x81 : 0xC1)) * 188 + trail - (trail < 0x7F ? 0x40 : 0x41);
    if (pointer >= 8272 && pointer <= 8835) continue; // NEC 選定 IBM 拡張は、同じ文字の IBM 拡張側を使う
    if (!SJIS.has(cp)) SJIS.set(cp, pairs[i]);
  }
  return SJIS;
}

// Shift_JIS にない文字の置き換え先（見た目が近い文字）。ここにない文字は 〓 にする
const SJIS_NEAR = {
  0x301C: '～', 0x2212: '－', 0x2016: '∥', 0x2014: '―', 0x00A2: '￠', 0x00A3: '￡', 0x00AC: '￢',
  0x00A5: '￥', 0x00A0: ' ', 0x2013: '－', 0x20DD: '', 0xFE0F: '', 0x200B: '',
  0x20BB7: '吉', 0x2123D: '土'
};
const SJIS_FALLBACK = '〓';

function sjisCanEncode(cp) {
  if (cp < 0x80) return true;
  if (cp >= 0xFF61 && cp <= 0xFF9F) return true;
  return sjisTable().has(cp);
}

// 1つの値を Shift_JIS で表せる文字だけにする。repl は [元の文字, 置き換え後]
function sjisSafe(v) {
  let out = '', repl = null;
  for (const ch of v) {
    const cp = ch.codePointAt(0);
    if (sjisCanEncode(cp)) { out += ch; continue; }
    const near = Object.prototype.hasOwnProperty.call(SJIS_NEAR, cp) ? SJIS_NEAR[cp] : SJIS_FALLBACK;
    out += near;
    (repl || (repl = [])).push([ch, near]);
  }
  return { v: out, repl };
}

function encodeSJIS(str) {
  const t = sjisTable();
  const out = new Uint8Array(str.length * 2 + 2);
  let n = 0, unmapped = 0;
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out[n++] = cp;
    else if (cp >= 0xFF61 && cp <= 0xFF9F) out[n++] = cp - 0xFF61 + 0xA1;
    else {
      const p = t.get(cp);
      if (p) { out[n++] = p[0]; out[n++] = p[1]; }
      else { out[n++] = 0x81; out[n++] = 0xAC; unmapped++; } // 〓
    }
  }
  return { bytes: out.slice(0, n), unmapped };
}

function encodeUTF8(str, bom) {
  const b = new TextEncoder().encode(str);
  if (!bom) return b;
  const out = new Uint8Array(b.length + 3);
  out[0] = 0xEF; out[1] = 0xBB; out[2] = 0xBF; out.set(b, 3);
  return out;
}

/* ---------- 検品 ---------- */

const DEFS = {
  badbyte: { lv: 'r', t: '読めない文字がある（文字化け）', tag: '文字化け', d: '指定の文字コードで読めないバイトがあります。文字コードの選択を変えてみてください。' },
  unclosed: { lv: 'r', t: '閉じていない引用符', tag: '引用符', d: 'ダブルクォート（"）が閉じられていないため、そこから後ろが1つのセルとして読まれています。' },
  colcount: { lv: 'r', t: '列の数がそろっていない行', tag: '', d: '見出しと列の数が違う行です。取り込み先で列がずれる原因になります。' },
  zero: { lv: 'r', t: '先頭の0が消える', tag: '先頭0', d: '表計算ソフトでそのまま開くと数値として読まれ、先頭の0が消えます。' },
  long: { lv: 'r', t: '15桁を超える数字が丸められる', tag: '15桁超', d: 'Excel の数値は有効桁数15桁まで。16桁目以降は0になります。' },
  expo: { lv: 'r', t: '指数（E）として読まれる', tag: '指数化', d: '「123E5」のような値は、数値の指数表記として読まれることがあります。' },
  formula: { lv: 'r', t: '数式として読まれる', tag: '数式', d: '「=」「+」「-」「@」やタブ・改行で始まる値は、表計算ソフトで開くと数式として読まれ、値が変わったり計算されたりすることがあります（CSVインジェクションと呼ばれます）。負の数は含めません。' },
  datey: { lv: 'r', t: '日付に化ける', tag: '日付化', d: '「1-2」「3/4」「1-2-3」「MAR1」のような値は、日付として読まれることがあります。' },
  timey: { lv: 'r', t: '時刻に化ける', tag: '時刻化', d: '「12:30」のような値は、時刻として読まれることがあります。' },
  datemix: { lv: 'w', t: '日付の書き方がまちまち', tag: '日付混在', d: '同じ列の中で、区切りや0埋めの違う日付が混ざっています。' },
  baddate: { lv: 'w', t: '存在しない日付', tag: '日付', d: '2月30日のような、カレンダーにない日付です。' },
  digitmix: { lv: 'w', t: '全角と半角の数字が混在', tag: '全角数字', d: '同じ列に全角数字（０〜９）と半角数字が混ざっています。検索や並べ替えで別の値として扱われます。' },
  space: { lv: 'w', t: '前後に空白がある', tag: '空白', d: '値の前後に空白（全角空白・タブを含む）があります。照合や重複チェックで別の値になります。' },
  newline: { lv: 'w', t: 'セルの中に改行がある', tag: '改行', d: '取り込み先によっては、ここで行が分かれてずれる原因になります。' },
  kana: { lv: 'w', t: '半角カナ', tag: '半角カナ', d: '半角カタカナが含まれています。取り込み先によっては使えません。' },
  nosjis: { lv: 'w', t: 'Shift_JISで表せない文字', tag: 'SJIS外', d: '絵文字や一部の漢字など。Shift_JIS で書き出すときは置き換えが必要です。' },
  stray: { lv: 'w', t: '引用符の位置がおかしいセル', tag: '引用符', d: '値の途中にダブルクォートがあります。作った側で引用符の扱いが崩れている可能性があります。' },
  dup: { lv: 'w', t: 'まったく同じ行', tag: '', d: '前に出てきた行と全部の値が同じ行です（2回目以降を数えています）。' },
  blank: { lv: 'w', t: '空の行', tag: '', d: '値が何もない行です。' },
  eol: { lv: 'w', t: '改行コードが混在', tag: '', d: '行の区切りに CRLF・LF・CR が混ざっています。' }
};
const ORDER = ['badbyte', 'unclosed', 'colcount', 'formula', 'zero', 'long', 'expo', 'datey', 'timey', 'datemix', 'baddate', 'digitmix', 'space', 'newline', 'kana', 'nosjis', 'stray', 'dup', 'blank', 'eol'];
const CAP = 5000;

function colName(i) {
  let s = '';
  i++;
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

function isBlankRow(r) {
  for (let i = 0; i < r.length; i++) if (r[i] !== '') return false;
  return true;
}

// parsed: parse の結果、opts: {header, enc}
function analyze(parsed, opts) {
  opts = opts || {};
  const rows = parsed.rows;
  const header = opts.header !== false && rows.length > 0;
  const first = header ? 1 : 0;
  // 列の数：見出しがあれば見出し、なければ最も多い列数
  let ncol = 0;
  if (header) ncol = rows[0].length;
  else {
    const freq = new Map();
    rows.forEach(r => { if (!isBlankRow(r)) freq.set(r.length, (freq.get(r.length) || 0) + 1); });
    let best = 0; freq.forEach((v, k) => { if (v > best) { best = v; ncol = k; } });
  }
  let maxCol = ncol;
  rows.forEach(r => { if (r.length > maxCol) maxCol = r.length; });
  const names = [];
  for (let c = 0; c < maxCol; c++) {
    const h = header && rows[0][c] != null ? String(rows[0][c]).trim() : '';
    names.push(h ? h.slice(0, 40) : colName(c) + '列');
  }

  const iss = {};
  const get = id => iss[id] || (iss[id] = { id, lv: DEFS[id].lv, title: DEFS[id].t, desc: DEFS[id].d, count: 0, cells: [], rows: [], cols: new Map(), extra: null });
  const hitCell = (id, r, c) => {
    const s = get(id); s.count++;
    if (s.cells.length < CAP) s.cells.push([r, c]);
    s.cols.set(c, (s.cols.get(c) || 0) + 1);
  };
  const hitRow = (id, r) => { const s = get(id); s.count++; if (s.rows.length < CAP) s.rows.push(r); };

  const checkSjis = opts.enc !== 'shift_jis' && sjisTable().size > 0;
  const colDates = []; // 列ごと：書き方の種類 → [[r,c],...]
  const colFw = [], colHw = [];
  const colRiskIds = []; // 列ごとの「表計算ソフトで変わる」種類
  for (let c = 0; c < maxCol; c++) { colDates.push(new Map()); colFw.push([]); colHw.push(0); colRiskIds.push(new Set()); }
  const seen = new Map();
  let dataRows = 0, cells = 0;

  for (let r = first; r < rows.length; r++) {
    const row = rows[r];
    if (isBlankRow(row)) { hitRow('blank', r); continue; }
    dataRows++;
    if (row.length !== ncol) hitRow('colcount', r);
    const key = row.join('\u0001');
    if (seen.has(key)) hitRow('dup', r); else seen.set(key, r);
    for (let c = 0; c < row.length; c++) {
      const v = row[c];
      if (v === '') continue;
      cells++;
      if (v.indexOf('\uFFFD') !== -1) hitCell('badbyte', r, c);
      const risk = excelRisk(v);
      if (risk) {
        if (risk === 'zero+long') { hitCell('zero', r, c); hitCell('long', r, c); colRiskIds[c].add('zero').add('long'); }
        else { hitCell(risk, r, c); colRiskIds[c].add(risk); }
      }
      const c0 = v.charCodeAt(0);
      if (c0 >= 48 && c0 <= 57 && v.length >= 8) {
        const di = dateInfo(v);
        if (di) {
          if (!di.valid) hitCell('baddate', r, c);
          const m = colDates[c];
          if (!m.has(di.key)) m.set(di.key, []);
          const a = m.get(di.key); if (a.length < CAP) a.push([r, c]); a.n = (a.n || 0) + 1;
        }
      }
      const fw = /[０-９]/.test(v), hw = /[0-9]/.test(v);
      if (fw && hw) hitCell('digitmix', r, c);
      else if (fw) { if (colFw[c].length < CAP) colFw[c].push(r); colFw[c].n = (colFw[c].n || 0) + 1; }
      else if (hw) colHw[c]++;
      if (RE_SPACE.test(v)) hitCell('space', r, c);
      if (v.indexOf('\n') !== -1 || v.indexOf('\r') !== -1) hitCell('newline', r, c);
      if (/[\uFF61-\uFF9F]/.test(v)) hitCell('kana', r, c);
      if (checkSjis && /[^\x00-\x7F]/.test(v)) {
        for (const ch of v) { if (!sjisCanEncode(ch.codePointAt(0))) { hitCell('nosjis', r, c); break; } }
      }
    }
  }
  // 見出し行の文字も Shift_JIS の確認に入れる
  if (header && checkSjis) rows[0].forEach((v, c) => { for (const ch of v) { if (!sjisCanEncode(ch.codePointAt(0))) { hitCell('nosjis', 0, c); break; } } });
  if (header && rows[0].some(v => v.indexOf('\uFFFD') !== -1)) rows[0].forEach((v, c) => { if (v.indexOf('\uFFFD') !== -1) hitCell('badbyte', 0, c); });

  // 全角数字：同じ列に半角数字もあるときだけ「混在」として数える
  for (let c = 0; c < maxCol; c++) {
    if (colFw[c].length && colHw[c] > 0) {
      colFw[c].forEach(r => hitCell('digitmix', r, c));
      const s = get('digitmix'); s.count += (colFw[c].n || 0) - colFw[c].length;
    }
  }
  // 日付の書き方：列の中で一番多い書き方以外を数える
  const dateCols = [];
  for (let c = 0; c < maxCol; c++) {
    const m = colDates[c];
    if (!m.size) continue;
    let total = 0; m.forEach(a => { total += a.n; });
    dateCols.push(c);
    if (m.size < 2) continue;
    let major = null, mn = -1; m.forEach((a, k) => { if (a.n > mn) { mn = a.n; major = k; } });
    m.forEach((a, k) => { if (k === major) return; a.forEach(([r]) => hitCell('datemix', r, c)); const s = get('datemix'); s.count += a.n - a.length; });
    const s = get('datemix');
    (s.extra || (s.extra = [])).push(names[c] + '：' + [...m.entries()].sort((x, y) => y[1].n - x[1].n).map(([k, a]) => DATE_KEY_LABEL(k) + ' ' + a.n).join('、'));
  }
  // 引用符
  if (parsed.unclosed) { const u = parsed.unclosed; hitCell('unclosed', u.row, u.col); get('unclosed').extra = [u.line + '行目から']; }
  parsed.stray.forEach(([r, c]) => { if (!parsed.unclosed || r !== parsed.unclosed.row || c !== parsed.unclosed.col) hitCell('stray', r, c); });
  // 改行コード
  const e = parsed.eol;
  const kinds = (e.crlf > 0) + (e.lf > 0) + (e.cr > 0);
  if (kinds > 1) { const s = get('eol'); s.count = e.crlf + e.lf + e.cr; s.extra = [[['CRLF', e.crlf], ['LF', e.lf], ['CR', e.cr]].filter(x => x[1]).map(x => x[0] + ' ' + x[1] + '行').join('・')]; }

  const list = ORDER.filter(id => iss[id]).map(id => {
    const s = iss[id];
    const colIdx = [...s.cols.keys()].sort((a, b) => a - b);
    let sub = '';
    if (colIdx.length) {
      sub = colIdx.slice(0, 3).map(c => names[c] + ' ' + s.cols.get(c)).join('・') + (colIdx.length > 3 ? ' ほか' + (colIdx.length - 3) + '列' : '');
    } else if (s.rows.length) {
      sub = s.rows.slice(0, 3).map(r => (parsed.rowLine[r] || r + 1) + '行目').join('・') + (s.count > 3 ? ' ほか' : '');
    }
    if (s.extra) sub = (sub ? sub + '／' : '') + s.extra.join('／');
    return Object.assign(s, { sub, colIdx, tag: DEFS[id].tag });
  });
  const colTags = names.map(() => []);
  list.forEach(s => { if (s.tag) s.colIdx.forEach(c => { if (!colTags[c].some(t => t.tag === s.tag)) colTags[c].push({ tag: s.tag, lv: s.lv }); }); });
  // 書き出しで「文字列」として守る列：数式・先頭0・15桁超・指数・日付化・時刻化が1つでもある列
  const textCols = colRiskIds.map(s => s.size > 0);
  // 数値として書いてよい列：見出し以外の値がすべて安全な数字
  const numCols = [];
  for (let c = 0; c < maxCol; c++) {
    let any = false, ok = !textCols[c];
    for (let r = first; ok && r < rows.length; r++) {
      const v = rows[r][c];
      if (v === undefined || v === '') continue;
      if (!isSafeNumber(v)) ok = false; else any = true;
    }
    numCols.push(ok && any);
  }
  const total = list.reduce((a, s) => a + s.count, 0);
  return { header, ncol, maxCol, names, issues: list, colTags, textCols, numCols, dateCols, dataRows, cells, total, rowLine: parsed.rowLine, eol: parsed.eol };
}

const RE_SAFE = /^-?(0|[1-9]\d*)(\.\d*[1-9])?$/;
function isSafeNumber(v) {
  return RE_SAFE.test(v) && sigDigits(v) <= 15 && v !== '-0';
}

/* ---------- 直す ---------- */

const DEFAULT_OPTS = { nl: true, kana: false, trim: true, digits: false, dedupe: false, blank: true, pad: true, date: 'keep' };

function fmtDate(di, style) {
  const p = n => (n < 10 ? '0' : '') + n;
  const sep = style === 'slash' ? '/' : '-';
  return di.y + sep + p(di.m) + sep + p(di.d) + (di.time ? ' ' + di.time : '');
}

function makeCellFixer(an, o) {
  const dateSet = new Set(an.dateCols);
  return function (v, c) {
    if (v === '') return v;
    let x = v;
    if (o.nl && (x.indexOf('\n') !== -1 || x.indexOf('\r') !== -1)) x = x.replace(/\r\n|\r|\n/g, ' ');
    if (o.kana) x = kanaToFull(x);
    if (o.digits) x = digitsToHalf(x);
    if (o.trim) x = x.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
    if (o.date && o.date !== 'keep' && dateSet.has(c)) {
      const di = dateInfo(x);
      if (di && di.valid) x = fmtDate(di, o.date);
    }
    return x;
  };
}

// 返り値 rows：直した値、src：各行の元の行番号（rows の添字）
function transform(parsed, an, opts) {
  const o = Object.assign({}, DEFAULT_OPTS, opts || {});
  const fix = makeCellFixer(an, o);
  const out = [], src = [];
  const seen = o.dedupe ? new Set() : null;
  let changed = 0;
  const rows = parsed.rows;
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const isHead = an.header && r === 0;
    if (!isHead && o.blank && isBlankRow(row)) continue;
    const nr = new Array(row.length);
    for (let c = 0; c < row.length; c++) {
      const v = fix(row[c], c);
      if (v !== row[c]) changed++;
      nr[c] = v;
    }
    if (o.pad && !isBlankRow(row)) while (nr.length < an.ncol) nr.push('');
    if (seen && !isHead) {
      const k = nr.join('\u0001');
      if (seen.has(k)) continue;
      seen.add(k);
    }
    out.push(nr); src.push(r);
  }
  return { rows: out, src, changed };
}

/* ---------- CSV に書く ---------- */

function toCSV(rows, o) {
  o = o || {};
  const delim = o.delim || ',', eol = o.eol || '\r\n';
  const needs = new RegExp('[' + (delim === '\t' ? '\\t' : '\\' + delim) + '"\\r\\n]');
  const parts = new Array(rows.length);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const f = new Array(row.length);
    for (let c = 0; c < row.length; c++) {
      const v = row[c] == null ? '' : String(row[c]);
      f[c] = o.quoteAll || needs.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    parts[r] = f.join(delim);
  }
  return rows.length ? parts.join(eol) + eol : '';
}

// Shift_JIS 用に値を置き換え、置き換えた場所の一覧を返す
function sjisRows(rows, src) {
  const list = [];
  const out = rows.map((row, i) => row.map((v, c) => {
    if (!/[^\x00-\x7F]/.test(v)) return v;
    const s = sjisSafe(v);
    if (s.repl) s.repl.forEach(([from, to]) => list.push({ row: src ? src[i] : i, out: i, col: c, from, to }));
    return s.v;
  }));
  return { rows: out, list };
}

/* ---------- .xlsx（OOXML を自前で組み立て、無圧縮 ZIP に入れる） ---------- */

let CRC_T = null;
function crc32(bytes) {
  if (!CRC_T) {
    CRC_T = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      CRC_T[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_T[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// files: [{name, data: Uint8Array}] → 無圧縮（stored）の ZIP。返り値は Uint8Array の配列（Blob にそのまま渡せる）
function zipStore(files, date) {
  const d = date || new Date(2026, 0, 1);
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const enc = new TextEncoder();
  const chunks = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    chunks.push(new Uint8Array(h.buffer), name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, name.length, true);
    ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
    ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);
    offset += 30 + name.length + size;
  }
  let cdSize = 0; central.forEach(b => { cdSize += b.length; });
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(4, 0, true); e.setUint16(6, 0, true);
  e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, offset, true); e.setUint16(20, 0, true);
  return chunks.concat(central, [new Uint8Array(e.buffer)]);
}

function concatBytes(parts) {
  let n = 0; parts.forEach(p => { n += p.length; });
  const out = new Uint8Array(n);
  let o = 0; parts.forEach(p => { out.set(p, o); o += p.length; });
  return out;
}

const XLSX_MAX_ROWS = 1048576, XLSX_MAX_COLS = 16384, XLSX_MAX_CHARS = 32767;
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// XML \u306B\u5165\u308C\u3089\u308C\u306A\u3044\u6587\u5B57\uFF08\u5236\u5FA1\u6587\u5B57\u30FB\u5BFE\u306B\u306A\u3063\u3066\u3044\u306A\u3044\u30B5\u30ED\u30B2\u30FC\u30C8\uFF09\u3092\u53D6\u308A\u9664\u3044\u3066\u304B\u3089\u30A8\u30B9\u30B1\u30FC\u30D7\u3059\u308B
function xmlEsc(s) {
  s = s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '');
  if (/[\uD800-\uDFFF]/.test(s)) {
    let t = '';
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF) {
        const n = s.charCodeAt(i + 1);
        if (n >= 0xDC00 && n <= 0xDFFF) { t += s[i] + s[i + 1]; i++; }
      } else if (c < 0xDC00 || c > 0xDFFF) t += s[i];
    }
    s = t;
  }
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// シート名：使えない文字（\ / ? * [ ] :）を _ にし、31文字に切り、先頭と末尾の ' を取り除く
function safeSheetName(n) {
  const strip = x => x.replace(/^'+|'+$/g, '');
  return strip(strip(String(n).replace(/[\\\/?*\[\]:]/g, '_')).slice(0, 31));
}

// rows：値の配列、o: {header, numCols:boolean[], numeric:boolean, sheetName}
function buildXlsx(rows, o) {
  o = o || {};
  const warn = [];
  if (rows.length > XLSX_MAX_ROWS) throw new Error('行数が .xlsx の上限（1,048,576行）を超えています');
  let maxCol = 0; rows.forEach(r => { if (r.length > maxCol) maxCol = r.length; });
  if (maxCol > XLSX_MAX_COLS) throw new Error('列数が .xlsx の上限（16,384列）を超えています');
  const numCols = o.numCols || [];
  const colRefs = []; for (let c = 0; c < Math.max(maxCol, 1); c++) colRefs.push(colName(c));
  // 列の幅：先頭1000行の文字数から目安を決める
  const widths = new Array(maxCol).fill(6);
  for (let r = 0; r < Math.min(rows.length, 1000); r++) {
    rows[r].forEach((v, c) => {
      let w = 0; for (const ch of String(v).split('\n')[0]) w += ch.charCodeAt(0) > 0xFF ? 2 : 1;
      if (w > widths[c]) widths[c] = w;
    });
  }
  let truncated = 0;
  const parts = [];
  parts.push(XML_HEAD + '<worksheet xmlns="' + NS_MAIN + '" xmlns:r="' + NS_REL + '">');
  parts.push('<dimension ref="A1' + (rows.length && maxCol ? ':' + colRefs[maxCol - 1] + rows.length : '') + '"/>');
  if (o.header && rows.length > 1) parts.push('<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>');
  else parts.push('<sheetViews><sheetView workbookViewId="0"/></sheetViews>');
  parts.push('<sheetFormatPr defaultRowHeight="15"/>');
  if (maxCol) {
    parts.push('<cols>');
    widths.forEach((w, c) => parts.push('<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + Math.min(60, w + 2) + '" customWidth="1"/>'));
    parts.push('</cols>');
  }
  parts.push('<sheetData>');
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r], rn = r + 1;
    const isHead = o.header && r === 0;
    let s = '<row r="' + rn + '">';
    for (let c = 0; c < row.length; c++) {
      let v = row[c] == null ? '' : String(row[c]);
      if (v === '') continue;
      const ref = colRefs[c] + rn;
      if (!isHead && o.numeric !== false && numCols[c] && isSafeNumber(v)) {
        s += '<c r="' + ref + '"><v>' + v + '</v></c>';
        continue;
      }
      if (v.length > XLSX_MAX_CHARS) { v = v.slice(0, XLSX_MAX_CHARS); truncated++; }
      s += '<c r="' + ref + '" t="inlineStr" s="' + (isHead ? 2 : 1) + '"><is><t xml:space="preserve">' + xmlEsc(v.replace(/\r\n?/g, '\n')) + '</t></is></c>';
    }
    parts.push(s + '</row>');
  }
  parts.push('</sheetData></worksheet>');
  if (truncated) warn.push(truncated + 'セルが1セルの上限（32,767文字）を超えたため、上限で切りました');

  const sheetName = xmlEsc(safeSheetName(o.sheetName || 'データ')) || 'Sheet1';
  const enc = new TextEncoder();
  const files = [
    { name: '[Content_Types].xml', text: XML_HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', text: XML_HEAD + '<Relationships xmlns="' + NS_PKG + '"><Relationship Id="rId1" Type="' + NS_REL + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', text: XML_HEAD + '<workbook xmlns="' + NS_MAIN + '" xmlns:r="' + NS_REL + '"><sheets><sheet name="' + sheetName + '" sheetId="1" r:id="rId1"/></sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', text: XML_HEAD + '<Relationships xmlns="' + NS_PKG + '"><Relationship Id="rId1" Type="' + NS_REL + '/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' + NS_REL + '/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', text: XML_HEAD + '<styleSheet xmlns="' + NS_MAIN + '"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
    { name: 'xl/worksheets/sheet1.xml', text: parts.join('') }
  ];
  const zipParts = zipStore(files.map(f => ({ name: f.name, data: enc.encode(f.text) })), o.date);
  return { parts: zipParts, warn };
}

/* ---------- まとめ ---------- */

// バイト列から検品までを一度に行う
function inspect(bytes, o) {
  o = o || {};
  const dec = decodeBytes(bytes, o.enc);
  const delim = o.delim && o.delim !== 'auto' ? o.delim : detectDelimiter(dec.text);
  const parsed = parse(dec.text, delim);
  const an = analyze(parsed, { header: o.header !== false, enc: dec.enc });
  return { dec, delim, parsed, an };
}

function eolLabel(e) {
  const k = [];
  if (e.crlf) k.push('CRLF');
  if (e.lf) k.push('LF');
  if (e.cr) k.push('CR');
  return k.length ? k.join('・') : '（改行なし）';
}

return {
  ENC_LABEL, DELIMS, DELIM_LABEL, DEFS, DEFAULT_OPTS,
  detectEncoding, decodeBytes, detectDelimiter, parse, analyze, inspect, eolLabel,
  excelRisk, isFormulaLike, neutralizeRows, safeSheetName, dateInfo, isSafeNumber, kanaToFull, digitsToHalf, colName,
  transform, makeCellFixer, toCSV, sjisRows, sjisSafe, sjisTable, sjisCanEncode, encodeSJIS, encodeUTF8,
  crc32, zipStore, concatBytes, buildXlsx, xmlEsc
};
});
