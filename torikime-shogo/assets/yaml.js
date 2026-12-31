/* トリキメ照合：OpenAPI の定義の YAML を読む
   ナガレミハリ（nagare-mihari/assets/yaml.js）の読み取り部分を写し、OpenAPI で使う範囲に合わせた。
   ブロックのマップ・リスト、引用符、| と > の複数行、[ ] と { } の書き方、アンカーと別名、<< の合成を読む。
   引用符なしの値は YAML 1.2 の core スキーマで型を決める（true・false・null・数値。on / yes は文字列のまま）。
   Why not 外部の YAML ライブラリ: このリポジトリは公開するページに外部のパッケージを同梱しない決まりのため。
   Why not ナガレミハリのファイルを直接読む: 1 アプリ 1 フォルダで、ほかの作品を直しても壊れないようにするため。 */
(function (root) {
'use strict';

const MAX_CHARS = 8000000;  // これより長い入力は読まない（端末が固まらないように）
const MAX_DEPTH = 80;       // 入れ子の深さの上限
const MAX_ALIAS = 20000;    // 別名（*name）の展開の回数の上限（増殖で固まらないように）

class YamlError extends Error { constructor(msg, line) { super(msg); this.line = line; } }

/* 値の後ろのコメント（空白のあとの #）を、引用符の外にあるときだけ取り除く */
function stripComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (q === '"' && c === '\\') { i++; continue; }
      if (c === q) { if (q === "'" && s[i + 1] === "'") { i++; continue; } q = null; }
      continue;
    }
    if ((c === '"' || c === "'") && (i === 0 || /[\s[{,:]/.test(s[i - 1]))) { q = c; continue; }
    if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).replace(/\s+$/, '');
  }
  return s.replace(/\s+$/, '');
}

/* 二重引用符の中の \ の書き方を読む */
function unescapeDouble(s, line) {
  return s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (m, e) => {
    const map = {n: '\n', t: '\t', r: '\r', '0': '\0', '"': '"', '\\': '\\', '/': '/', ' ': ' ', a: '\x07', b: '\b', e: '\x1b', f: '\f', v: '\v', N: '\u0085', _: '\u00a0', L: '\u2028', P: '\u2029'};
    if (e.length > 1) {
      const cp = parseInt(e.slice(1), 16);
      try { return String.fromCodePoint(cp); } catch (err) { throw new YamlError('\\' + e + ' は文字として読めません', line); }
    }
    if (e in map) return map[e];
    throw new YamlError('二重引用符の中の \\' + e + ' は使えない書き方です', line);
  });
}

/* 引用符なしの値の型（YAML 1.2 core スキーマ）。キーは文字列のまま使う */
function plainValue(s, asKey) {
  if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
  if (asKey) return s;
  if (/^(true|True|TRUE)$/.test(s)) return true;
  if (/^(false|False|FALSE)$/.test(s)) return false;
  if (/^[-+]?[0-9]+$/.test(s)) { const n = Number(s); return Number.isSafeInteger(n) ? n : s; }
  if (/^0o[0-7]+$/.test(s)) return parseInt(s.slice(2), 8);
  if (/^0x[0-9a-fA-F]+$/.test(s)) return parseInt(s.slice(2), 16);
  if (/^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/.test(s)) return Number(s);
  if (/^[-+]?\.(inf|Inf|INF)$/.test(s)) return s[0] === '-' ? -Infinity : Infinity;
  if (/^\.(nan|NaN|NAN)$/.test(s)) return NaN;
  return s;
}

/* 行頭から「キー: 」の形かを調べ、キーと残りを返す（違えば null） */
function splitKey(s, line) {
  if (s[0] === '"' || s[0] === "'") {
    const q = s[0];
    let i = 1, key = '';
    for (; i < s.length; i++) {
      if (q === '"' && s[i] === '\\') { key += s.slice(i, i + 2); i++; continue; }
      if (s[i] === q) { if (q === "'" && s[i + 1] === "'") { key += "'"; i++; continue; } break; }
      key += s[i];
    }
    if (i >= s.length) return null;
    let j = i + 1;
    while (s[j] === ' ') j++;
    if (s[j] !== ':' || (j + 1 < s.length && s[j + 1] !== ' ' && s[j + 1] !== '\t')) return null;
    return {key: q === '"' ? unescapeDouble(key, line) : key, rest: s.slice(j + 1)};
  }
  if (/^[-?:,[\]{}#&*!|>%@`]/.test(s) && !/^[-?:][^\s]/.test(s)) return null;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '#' && i > 0 && /\s/.test(s[i - 1])) return null;
    if (s[i] === ':' && (i + 1 === s.length || s[i + 1] === ' ' || s[i + 1] === '\t')) {
      const key = s.slice(0, i).replace(/\s+$/, '');
      if (!key) return null;
      return {key, rest: s.slice(i + 1)};
    }
  }
  return null;
}

function parse(text) {
  if (typeof text !== 'string') text = '';
  if (text.length > MAX_CHARS) return {ok: false, error: {msg: '長すぎるため読みません（' + MAX_CHARS.toLocaleString('ja-JP') + ' 文字まで）', line: 0}};
  text = text.replace(/^\uFEFF/, '');
  const src = text.replace(/\r\n?/g, '\n').split('\n');
  const lines = src.slice();  // 「- キー: 値」の行は、読みながら字下げをそろえた形に書き換える
  const anchors = Object.create(null);
  let aliasCount = 0;
  let i = 0;
  const warnings = [];

  const indentOf = s => { const m = /^ */.exec(s); return m[0].length; };
  const isBlank = s => /^\s*(#.*)?$/.test(s);
  function skipBlank() { while (i < lines.length && isBlank(lines[i])) i++; }
  function checkTabs(k) {
    const m = /^[ \t]*/.exec(lines[k])[0];
    if (m.includes('\t') && !isBlank(lines[k])) throw new YamlError('字下げにタブ文字は使えません（空白で字下げしてください）', k + 1);
  }

  /* 引用符・[ ] { } が閉じるまで行をつなげる（複数行にまたがる書き方のため） */
  function gatherUntilClosed(first, startLine, parentIndent, kind) {
    let buf = first, k = startLine;
    for (;;) {
      const state = scanOpen(buf, kind);
      if (state === 0) return {text: buf, endLine: k};
      if (k + 1 >= lines.length) throw new YamlError(kind === 'flow' ? '[ ] や { } が閉じていません' : '引用符が閉じていません', startLine + 1);
      k++;
      const next = lines[k];
      if (kind === 'flow' && !isBlank(next) && indentOf(next) <= parentIndent && !/^\s*[\]}]/.test(next)) throw new YamlError('[ ] や { } が閉じていません', startLine + 1);
      buf += kind === 'flow' ? ' ' + stripComment(next.trim()) : '\n' + next;
    }
  }
  function scanOpen(s, kind) {
    let depth = 0, q = null;
    for (let k = 0; k < s.length; k++) {
      const c = s[k];
      if (q) {
        if (q === '"' && c === '\\') { k++; continue; }
        if (c === q) { if (q === "'" && s[k + 1] === "'") { k++; continue; } q = null; }
        continue;
      }
      if (kind === 'quote') { if (k === 0 && (c === '"' || c === "'")) { q = c; continue; } break; }
      if (c === '"' || c === "'") { if (k === 0 || /[\s[{,:]/.test(s[k - 1])) q = c; continue; }
      if (c === '#' && (k === 0 || /\s/.test(s[k - 1]))) break;
      if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') depth--;
    }
    return q ? 1 : (kind === 'flow' ? (depth > 0 ? 1 : 0) : 0);
  }

  /* [ ] と { } の書き方を読む */
  function parseFlow(s, line) {
    let p = 0;
    const ws = () => { while (p < s.length && /\s/.test(s[p])) p++; };
    function val(inMapKey) {
      ws();
      const c = s[p];
      if (c === '[') {
        p++; const items = [];
        for (;;) {
          ws(); if (s[p] === ']') { p++; break; }
          items.push(val(false)); ws();
          if (s[p] === ',') { p++; continue; }
          if (s[p] === ']') { p++; break; }
          throw new YamlError('[ ] の中の区切り（,）が足りません', line);
        }
        return {t: 'seq', line, items, flow: true};
      }
      if (c === '{') {
        p++; const items = [];
        for (;;) {
          ws(); if (s[p] === '}') { p++; break; }
          const k = val(true); ws();
          let v = {t: 'scalar', v: null, line, style: 'plain', srcLines: [line]};
          if (s[p] === ':') { p++; v = val(false); ws(); }
          items.push({k: k.v == null ? '' : String(k.v), kLine: line, kCol: 0, v});
          if (s[p] === ',') { p++; continue; }
          if (s[p] === '}') { p++; break; }
          throw new YamlError('{ } の中の区切り（,）が足りません', line);
        }
        return {t: 'map', line, items, flow: true};
      }
      if (c === '"' || c === "'") {
        let k = p + 1, out = '';
        for (; k < s.length; k++) {
          if (c === '"' && s[k] === '\\') { out += s.slice(k, k + 2); k++; continue; }
          if (s[k] === c) { if (c === "'" && s[k + 1] === "'") { out += "'"; k++; continue; } break; }
          out += s[k];
        }
        if (k >= s.length) throw new YamlError('引用符が閉じていません', line);
        p = k + 1;
        return {t: 'scalar', v: c === '"' ? unescapeDouble(out, line) : out, line, style: c === '"' ? 'double' : 'single', srcLines: [line]};
      }
      let k = p;
      while (k < s.length && !/[,\]}]/.test(s[k]) && !(s[k] === ':' && (inMapKey || /[\s,\]}]/.test(s[k + 1] || ' ')))) k++;
      const raw = s.slice(p, k).trim();
      p = k;
      return {t: 'scalar', v: plainValue(raw, inMapKey), line, style: 'plain', srcLines: [line]};
    }
    const node = val(false);
    ws();
    if (p < s.length) throw new YamlError('[ ] や { } のあとに余分な文字があります', line);
    return node;
  }

  /* | と > の複数行の文字列 */
  function parseBlockScalar(header, line, parentIndent) {
    const m = /^([|>])([+-]?)([1-9]?)([+-]?)\s*(#.*)?$/.exec(header);
    if (!m) throw new YamlError('| や > のあとに余分な文字があります', line + 1);
    const folded = m[1] === '>', chomp = m[2] || m[4], explicit = m[3] ? +m[3] : 0;
    let k = line + 1, ci = explicit ? parentIndent + explicit : -1;
    const body = [];
    while (k < lines.length) {
      const s = lines[k];
      if (/^\s*$/.test(s)) { body.push({line: k + 1, text: ''}); k++; continue; }
      const ind = indentOf(s);
      if (ci < 0) { if (ind <= parentIndent) break; ci = ind; }
      if (ind < ci) break;
      if (/^\t/.test(s.slice(ind))) checkTabs(k);
      body.push({line: k + 1, text: s.slice(ci)});
      k++;
    }
    let trail = 0;
    while (body.length && body[body.length - 1].text === '') { body.pop(); trail++; }
    i = k;
    let v;
    if (!folded) v = body.map(b => b.text).join('\n');
    else {
      // > は、続く行を空白でつなぎ、空行と字下げの深い行だけ改行を残す
      v = '';
      body.forEach((b, n) => {
        if (n === 0) { v = b.text; return; }
        const prev = body[n - 1].text;
        if (b.text === '') v += '\n';
        else if (prev === '' || /^\s/.test(b.text) || /^\s/.test(prev)) v += (prev === '' ? '' : '\n') + b.text;
        else v += ' ' + b.text;
      });
    }
    if (chomp === '+') v += '\n'.repeat(trail);
    if (chomp !== '-' && body.length) v += '\n';
    return {t: 'scalar', v, line: line + 1, style: folded ? 'folded' : 'literal', srcLines: body.map(b => b.line), contentIndent: ci < 0 ? parentIndent + 2 : ci};
  }

  /* 1 行に続けて書かれた値（「キー: 」や「- 」のあと）を読む */
  function parseInline(rest, line, parentIndent, depth) {
    let s = rest.replace(/^\s+/, '');
    let anchor = null;
    const am = /^&([^\s,[\]{}]+)\s*/.exec(s);
    if (am) { anchor = am[1]; s = s.slice(am[0].length); }
    s = s.replace(/^!\S*\s*/, '');  // タグ（!!str など）は読み飛ばす
    let node;
    const bare = stripComment(s);
    if (bare === '') {
      i = line + 1;
      node = parseChild(parentIndent, depth, line);
    } else if (/^\*/.test(bare)) {
      const name = bare.slice(1);
      if (!(name in anchors)) throw new YamlError('別名 *' + name + ' のアンカー（&' + name + '）が見つかりません', line + 1);
      if (++aliasCount > MAX_ALIAS) throw new YamlError('別名（*）の展開が多すぎます', line + 1);
      node = anchors[name];
      i = line + 1;
    } else if (bare[0] === '|' || bare[0] === '>') {
      node = parseBlockScalar(bare, line, parentIndent);
    } else if (bare[0] === '[' || bare[0] === '{') {
      const g = gatherUntilClosed(bare, line, parentIndent, 'flow');
      node = parseFlow(g.text, line + 1);
      i = g.endLine + 1;
    } else if (bare[0] === '"' || bare[0] === "'") {
      const q = bare[0];
      const g = gatherUntilClosed(s, line, parentIndent, 'quote');
      let k = 1, out = '';
      const t = g.text;
      for (; k < t.length; k++) {
        if (q === '"' && t[k] === '\\') { out += t.slice(k, k + 2); k++; continue; }
        if (t[k] === q) { if (q === "'" && t[k + 1] === "'") { out += "'"; k++; continue; } break; }
        out += t[k];
      }
      const after = stripComment(t.slice(k + 1)).trim();
      if (after) throw new YamlError('引用符で囲んだ値のあとに余分な文字があります', g.endLine + 1);
      // 複数行にまたがる引用符の中の改行は、空白 1 つとして読む
      out = out.replace(/[ \t]*\n[ \t]*/g, ' ');
      const srcLines = [];
      for (let n = line; n <= g.endLine; n++) srcLines.push(n + 1);
      node = {t: 'scalar', v: q === '"' ? unescapeDouble(out, line + 1) : out, line: line + 1, style: q === '"' ? 'double' : 'single', srcLines};
      i = g.endLine + 1;
    } else {
      // 引用符なしの値。字下げの深い次の行は、同じ値の続きとして空白でつなぐ
      let v = bare, k = line + 1;
      const srcLines = [line + 1];
      while (k < lines.length) {
        if (/^\s*$/.test(lines[k])) { let n = k; while (n < lines.length && /^\s*$/.test(lines[n])) n++; if (n < lines.length && indentOf(lines[n]) > parentIndent && !/^\s*#/.test(lines[n])) { v += '\n'; k = n; continue; } break; }
        if (indentOf(lines[k]) <= parentIndent || /^\s*#/.test(lines[k])) break;
        // 「a: 1」の次の行に深い字下げで「b: 2」と書いたものは、値の続きではなく字下げの間違い
        if (splitKey(lines[k].trim(), k + 1) || /^-(\s|$)/.test(lines[k].trim())) throw new YamlError('字下げがずれています（前の行とそろっていません）', k + 1);
        v += (v.endsWith('\n') ? '' : ' ') + stripComment(lines[k].trim());
        srcLines.push(k + 1);
        k++;
      }
      node = {t: 'scalar', v: v.includes('\n') ? v : plainValue(v), line: line + 1, style: 'plain', srcLines};
      i = k;
    }
    if (anchor) anchors[anchor] = node;
    return node;
  }

  /* 「キー:」のあとの次の行からの値（字下げが深い塊、または同じ字下げの - の並び） */
  function parseChild(parentIndent, depth, keyLine) {
    skipBlank();
    if (i >= lines.length) return {t: 'scalar', v: null, line: keyLine + 1, style: 'plain', srcLines: []};
    checkTabs(i);
    const ind = indentOf(lines[i]);
    const content = lines[i].slice(ind);
    if (ind > parentIndent) return parseBlock(ind, depth + 1);
    if (ind === parentIndent && /^-(\s|$)/.test(content) && keyLine >= 0) return parseSeq(ind, depth + 1);
    return {t: 'scalar', v: null, line: keyLine + 1, style: 'plain', srcLines: []};
  }

  function parseBlock(ind, depth) {
    if (depth > MAX_DEPTH) throw new YamlError('入れ子が深すぎます', i + 1);
    skipBlank();
    const content = lines[i].slice(ind);
    if (/^-(\s|$)/.test(content)) return parseSeq(ind, depth);
    if (content.startsWith('? ')) throw new YamlError('「? 」で始まるキーの書き方には対応していません', i + 1);
    if (splitKey(content, i + 1)) return parseMap(ind, depth);
    // ただの値（文字列）
    return parseInline(content, i, ind - 1, depth);
  }

  function parseMap(ind, depth) {
    const node = {t: 'map', line: i + 1, indent: ind, items: []};
    const seen = Object.create(null);
    for (;;) {
      skipBlank();
      if (i >= lines.length) break;
      checkTabs(i);
      const cur = indentOf(lines[i]);
      if (cur < ind) break;
      if (cur > ind) throw new YamlError('字下げがずれています（前の行とそろっていません）', i + 1);
      const content = lines[i].slice(ind);
      if (/^(---|\.\.\.)(\s|$)/.test(content) && ind === 0) break;
      if (/^-(\s|$)/.test(content)) throw new YamlError('マップ（キー: 値）の途中に、リストの項目（- ）があります', i + 1);
      const kv = splitKey(content, i + 1);
      if (!kv) throw new YamlError('「キー: 値」の形になっていません（: のあとに空白が要ります）', i + 1);
      const kLine = i + 1;
      if (seen[kv.key]) warnings.push({msg: 'キー「' + kv.key + '」が2回書かれています（' + seen[kv.key] + '行目と' + kLine + '行目）。あとに書いた方を使います', line: kLine});
      else seen[kv.key] = kLine;
      const v = parseInline(kv.rest, i, ind, depth);
      node.items.push({k: kv.key, kLine, kCol: ind, v});
    }
    return node;
  }

  function parseSeq(ind, depth) {
    const node = {t: 'seq', line: i + 1, indent: ind, items: []};
    for (;;) {
      skipBlank();
      if (i >= lines.length) break;
      checkTabs(i);
      const cur = indentOf(lines[i]);
      if (cur < ind) break;
      if (cur > ind) throw new YamlError('字下げがずれています（前の行とそろっていません）', i + 1);
      const content = lines[i].slice(ind);
      if (!/^-(\s|$)/.test(content)) break;
      const dashLine = i + 1;
      const after = content.slice(1);
      const rest = after.replace(/^\s+/, '');
      if (stripComment(rest) === '') {
        i++;
        skipBlank();
        let item = {t: 'scalar', v: null, line: dashLine, style: 'plain', srcLines: []};
        if (i < lines.length && indentOf(lines[i]) > ind) item = parseBlock(indentOf(lines[i]), depth + 1);
        item.dashLine = dashLine;
        node.items.push(item);
        continue;
      }
      const col = ind + 1 + (after.length - rest.length);
      let item;
      const am = /^&([^\s,[\]{}]+)\s+/.exec(rest);
      const restNoAnchor = am ? rest.slice(am[0].length) : rest;
      if (/^-(\s|$)/.test(restNoAnchor) || splitKey(restNoAnchor, dashLine)) {
        // 「- キー: 値」「- - 値」は、字下げを col にそろえた行として読み直す
        lines[i] = ' '.repeat(am ? col + am[0].length : col) + restNoAnchor;
        item = parseBlock(am ? col + am[0].length : col, depth + 1);
        if (am) anchors[am[1]] = item;
      } else {
        item = parseInline(rest, i, ind, depth);
      }
      item.dashLine = dashLine;
      node.items.push(item);
    }
    return node;
  }

  try {
    skipBlank();
    if (i < lines.length && /^---(\s|$)/.test(lines[i])) { i++; skipBlank(); }
    if (i >= lines.length) return {ok: false, error: {msg: '中身がありません。OpenAPI の定義を貼り付けてください', line: 0}};
    checkTabs(i);
    const ind = indentOf(lines[i]);
    const doc = parseBlock(ind, 0);
    skipBlank();
    if (i < lines.length && !/^(---|\.\.\.)(\s|$)/.test(lines[i])) throw new YamlError('字下げがずれています（ここから先を読めません）', i + 1);
    return {ok: true, doc, lines: src, warnings};
  } catch (e) {
    if (e instanceof YamlError) return {ok: false, error: {msg: e.message, line: e.line}};
    if (e instanceof RangeError) return {ok: false, error: {msg: '入れ子が深すぎて読めません', line: 0}};
    throw e;
  }
}

/* ---------- 木をたどる道具 ---------- */
const isMap = n => !!n && n.t === 'map';
const isSeq = n => !!n && n.t === 'seq';
const isScalar = n => !!n && n.t === 'scalar';
function entry(map, key) {
  if (!isMap(map)) return null;
  for (let k = map.items.length - 1; k >= 0; k--) if (map.items[k].k === key) return map.items[k];
  return null;
}
function get(map, key) { const e = entry(map, key); return e ? e.v : null; }
function str(node) { return isScalar(node) && node.v != null ? String(node.v) : null; }

/* ふつうの値（オブジェクト・配列・文字列・数値）に直す。「<<: *別名」は、書いていないキーだけ足す。
   同じアンカーを何度も参照しても、直した値を使い回す（別名の増殖で固まらないように）。
   キーは defineProperty で入れる（__proto__ という名前のキーでも、ふつうのキーとして持つため） */
function setOwn(o, k, v) { Object.defineProperty(o, k, {value: v, enumerable: true, writable: true, configurable: true}); }
function toJS(node, depth, memo) {
  depth = depth || 0;
  memo = memo || new Map();
  if (!node || depth > MAX_DEPTH) return null;
  if (node.t === 'scalar') return node.v;
  if (memo.has(node)) return memo.get(node);
  if (node.t === 'seq') {
    const a = [];
    memo.set(node, a);
    for (const n of node.items) a.push(toJS(n, depth + 1, memo));
    return a;
  }
  const o = {};
  memo.set(node, o);
  const merges = [];
  for (const it of node.items) {
    if (it.k === '<<' && it.v && it.v.t !== 'scalar') { merges.push(it.v); continue; }
    setOwn(o, it.k, toJS(it.v, depth + 1, memo));
  }
  for (const m of merges) {
    for (const src of (m.t === 'seq' ? m.items : [m])) {
      const v = toJS(src, depth + 1, memo);
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      for (const k of Object.keys(v)) if (!Object.prototype.hasOwnProperty.call(o, k)) setOwn(o, k, v[k]);
    }
  }
  return o;
}

const API = {parse, entry, get, str, toJS, isMap, isSeq, isScalar, stripComment, MAX_CHARS};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.TorikimeYaml = API;
})(typeof self !== 'undefined' ? self : this);
