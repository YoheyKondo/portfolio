/* フウトウヨミ：XML の読み取り（DMARC 集計レポートで使う範囲）
   要素・属性・文字列・CDATA・コメント・処理命令・DOCTYPE を読み、{n: 名前, a: 属性, c: 子要素, t: 文字列} の木にする。
   名前空間の接頭辞は外して、ローカル名だけで扱う（ns: の付いた古い出力も同じに読むため）。
   Why not DOMParser: Web Worker の中と Node.js のテストでは使えない。読み込みを Worker で行うので自前で読む。
   Why not 実体参照の展開: DOCTYPE の中の ENTITY を展開すると、少ない文字で大量に膨らむ攻撃（billion laughs）を受ける。
   定義済みの 5 つと文字参照だけを訳し、ほかはそのままの文字として残す */
(function (root) {
'use strict';

const MAX_DEPTH = 64;
const NAMED = {lt: '<', gt: '>', amp: '&', quot: '"', apos: "'"};

function decode(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);/g, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!(cp > 0 && cp <= 0x10FFFF) || (cp >= 0xD800 && cp <= 0xDFFF)) return m;
      return String.fromCodePoint(cp);
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
  });
}
const local = name => { const k = name.indexOf(':'); return k < 0 ? name : name.slice(k + 1); };

function fail(msg, text, pos) {
  const e = new Error(msg);
  e.line = text.slice(0, pos).split('\n').length;
  throw e;
}

/* 属性の並び（タグ名のあと）を読む */
function readAttrs(src, text, base) {
  const a = {};
  const re = /\s*([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/y;
  let i = 0;
  while (i < src.length) {
    if (/\s/.test(src[i])) { i++; continue; }
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) fail('属性の書き方が読めません', text, base + i);
    const raw = m[1];
    const val = decode(m[3] !== undefined ? m[3] : m[4]);
    // xmlns と xmlns:接頭辞 は名前空間の宣言。既定の名前空間だけ残す（レポートの版の見分けに使う）
    if (raw === 'xmlns') a.xmlns = val;
    else if (!raw.startsWith('xmlns:')) a[local(raw)] = val;
    i = re.lastIndex;
  }
  return a;
}

function parse(text) {
  if (typeof text !== 'string') throw new Error('文字列ではありません');
  let pos = text.charCodeAt(0) === 0xFEFF ? 1 : 0;
  const stack = [];
  let rootEl = null;
  const len = text.length;
  while (pos < len) {
    const lt = text.indexOf('<', pos);
    const chunk = lt < 0 ? text.slice(pos) : text.slice(pos, lt);
    if (chunk) {
      if (stack.length) stack[stack.length - 1].t += decode(chunk);
      else if (chunk.trim()) fail('要素の外に文字があります', text, pos);
    }
    if (lt < 0) break;
    pos = lt;
    if (text.startsWith('<?', pos)) {
      const end = text.indexOf('?>', pos + 2);
      if (end < 0) fail('処理命令が閉じていません', text, pos);
      pos = end + 2;
    } else if (text.startsWith('<!--', pos)) {
      const end = text.indexOf('-->', pos + 4);
      if (end < 0) fail('コメントが閉じていません', text, pos);
      pos = end + 3;
    } else if (text.startsWith('<![CDATA[', pos)) {
      const end = text.indexOf(']]>', pos + 9);
      if (end < 0) fail('CDATA が閉じていません', text, pos);
      if (!stack.length) fail('要素の外に CDATA があります', text, pos);
      stack[stack.length - 1].t += text.slice(pos + 9, end);
      pos = end + 3;
    } else if (text.startsWith('<!', pos)) {
      // DOCTYPE など。内部サブセット [ ... ] があれば読み飛ばす（中の定義は使わない）
      let i = pos + 2, depth = 0;
      while (i < len) {
        const ch = text[i];
        if (ch === '[') depth++;
        else if (ch === ']') depth--;
        else if (ch === '>' && depth <= 0) break;
        i++;
      }
      if (i >= len) fail('宣言が閉じていません', text, pos);
      pos = i + 1;
    } else if (text[pos + 1] === '/') {
      const end = text.indexOf('>', pos);
      if (end < 0) fail('終了タグが閉じていません', text, pos);
      const name = local(text.slice(pos + 2, end).trim());
      const top = stack.pop();
      if (!top || top.n !== name) fail('終了タグ </' + name + '> が対応していません', text, pos);
      if (!stack.length) rootEl = top;
      pos = end + 1;
    } else {
      // 開始タグ。属性値の中の > を誤って終わりと見ないよう、引用符を飛ばして探す
      let i = pos + 1, q = '';
      while (i < len) {
        const ch = text[i];
        if (q) { if (ch === q) q = ''; } else if (ch === '"' || ch === "'") q = ch; else if (ch === '>') break;
        i++;
      }
      if (i >= len) fail('タグが閉じていません', text, pos);
      let body = text.slice(pos + 1, i);
      const selfClose = body.endsWith('/');
      if (selfClose) body = body.slice(0, -1);
      const m = /^([^\s/>]+)/.exec(body);
      if (!m) fail('タグの名前が読めません', text, pos);
      if (rootEl) fail('最上位の要素が2つあります', text, pos);
      const el = {n: local(m[1]), a: readAttrs(body.slice(m[1].length), text, pos + 1 + m[1].length), c: [], t: ''};
      if (stack.length) stack[stack.length - 1].c.push(el);
      if (selfClose) { if (!stack.length) rootEl = el; } else {
        if (stack.length >= MAX_DEPTH) fail('入れ子が深すぎます', text, pos);
        stack.push(el);
      }
      pos = i + 1;
    }
  }
  if (stack.length) fail('<' + stack[stack.length - 1].n + '> が閉じていません', text, len);
  if (!rootEl) fail('要素がありません', text, 0);
  return rootEl;
}

/* 木をたどる小さな道具 */
const kid = (el, name) => (el && el.c.find(c => c.n === name)) || null;
const kids = (el, name) => (el ? el.c.filter(c => c.n === name) : []);
/* 'a/b/c' のパスの文字列（前後の空白を除く）。なければ '' */
function txt(el, path) {
  let cur = el;
  for (const p of path.split('/')) { cur = kid(cur, p); if (!cur) return ''; }
  return cur.t.trim();
}

const API = {parse, decode, kid, kids, txt, MAX_DEPTH};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.FuutouXml = API;
})(typeof self !== 'undefined' ? self : this);
