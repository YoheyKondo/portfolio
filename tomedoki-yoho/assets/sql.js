/* トメドキ予報：マイグレーション SQL の分解（文に分ける・語に分ける）
   PostgreSQL と MySQL の書き方の違い（ドル記号の引用、バッククォート、# のコメント、DELIMITER）を扱う。
   すべてブラウザの中で動き、外部へは何も送らない。Node からも require して試せる。 */
(function (root) {
'use strict';

/* 入力の上限。マイグレーションとしてはありえない長さの貼り付けで画面が固まらないように */
const MAX_CHARS = 300000;
const MAX_STATEMENTS = 400;

/* 文に分ける。返すのは {text, line}（line は文の始まりの行、1 から）。
   Why not 正規表現で「;」を切るだけ: 文字列・識別子・コメント・関数本体（$$ … $$）の中の「;」で文が割れてしまう */
function splitStatements(src, dialect) {
  const my = dialect === 'mysql';
  const s = String(src).replace(/\r\n?/g, '\n');
  const out = [];
  let delim = ';';
  let buf = '';
  let startLine = 1;
  let line = 1;
  let i = 0;
  let atLineStart = true;
  const push = () => {
    const lead = stripLead(buf, my);
    const t = lead.text.trim();
    if (t) out.push({text: t, line: startLine + lead.nl});
    buf = '';
    startLine = line;
  };
  while (i < s.length) {
    const c = s[i];
    // MySQL クライアントの DELIMITER 行（ストアドの本体を書くときに区切りを変える）
    if (my && atLineStart && /^[ \t]*delimiter[ \t]+\S/i.test(s.slice(i, i + 40))) {
      const end = s.indexOf('\n', i);
      const lineText = s.slice(i, end < 0 ? s.length : end);
      if (buf.trim()) push();
      delim = lineText.trim().split(/\s+/)[1];
      i = end < 0 ? s.length : end;
      startLine = line;
      buf = '';
      continue;
    }
    atLineStart = false;
    if (c === '\n') { line++; atLineStart = true; buf += c; i++; continue; }
    // コメント
    if (c === '-' && s[i + 1] === '-') { const e = s.indexOf('\n', i); const j = e < 0 ? s.length : e; buf += s.slice(i, j); i = j; continue; }
    if (my && c === '#') { const e = s.indexOf('\n', i); const j = e < 0 ? s.length : e; buf += s.slice(i, j); i = j; continue; }
    if (c === '/' && s[i + 1] === '*') {
      // PostgreSQL のブロックコメントは入れ子にできる
      let depth = 1, j = i + 2;
      while (j < s.length && depth > 0) {
        if (!my && s[j] === '/' && s[j + 1] === '*') { depth++; j += 2; continue; }
        if (s[j] === '*' && s[j + 1] === '/') { depth--; j += 2; continue; }
        j++;
      }
      const body = s.slice(i, j);
      line += countNl(body);
      buf += body; i = j; continue;
    }
    // 文字列・引用した識別子
    if (c === "'" || c === '"' || (my && c === '`')) {
      const j = skipQuoted(s, i, c, my && c !== '`');
      const body = s.slice(i, j);
      line += countNl(body);
      buf += body; i = j; continue;
    }
    // PostgreSQL のドル記号の引用（$$ … $$、$tag$ … $tag$）
    if (!my && c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(s.slice(i, i + 64));
      if (m && !/[A-Za-z0-9_]/.test(s[i - 1] || '')) {
        const tag = m[0];
        const e = s.indexOf(tag, i + tag.length);
        const j = e < 0 ? s.length : e + tag.length;
        const body = s.slice(i, j);
        line += countNl(body);
        buf += body; i = j; continue;
      }
    }
    if (s.startsWith(delim, i)) { i += delim.length; push(); continue; }
    buf += c; i++;
  }
  push();
  return out;
}

function countNl(t) { let n = 0; for (const ch of t) if (ch === '\n') n++; return n; }
/* 文の前の空白・コメントを外し、外した分の改行の数を返す（画面には文そのものを出し、行番号は文の始まりにする） */
function stripLead(t, my) {
  let nl = 0;
  for (;;) {
    const ws = /^\s*/.exec(t)[0];
    nl += countNl(ws);
    t = t.slice(ws.length);
    if (t.startsWith('--') || (my && t.startsWith('#'))) {
      const e = t.indexOf('\n');
      t = e < 0 ? '' : t.slice(e);
      continue;
    }
    if (t.startsWith('/*')) {
      let depth = 1, cut = 2;
      while (cut < t.length && depth > 0) {
        if (!my && t.startsWith('/*', cut)) { depth++; cut += 2; continue; }
        if (t.startsWith('*/', cut)) { depth--; cut += 2; continue; }
        cut++;
      }
      nl += countNl(t.slice(0, cut));
      t = t.slice(cut);
      continue;
    }
    return {text: t, nl};
  }
}

function skipQuoted(s, i, q, backslash) {
  let j = i + 1;
  while (j < s.length) {
    if (backslash && s[j] === '\\') { j += 2; continue; }
    if (s[j] === q) {
      if (s[j + 1] === q) { j += 2; continue; }
      return j + 1;
    }
    j++;
  }
  return s.length;
}

/* 語に分ける。コメントは捨てる。
   返す語: {t: 'w'（キーワードか引用なしの名前）| 'id'（引用した名前）| 's'（文字列）| 'n'（数）| 'p'（記号）, v（元の字）, u（比べる用）}
   u は、w なら大文字、id なら引用を外した名前、それ以外は v のまま */
function tokenize(text, dialect) {
  const my = dialect === 'mysql';
  const s = String(text);
  const out = [];
  let i = 0;
  let gap = false;
  // 前に空白（かコメント）があったかを sp に残し、見出しや書き換え案で元の書き方に近い形に戻せるようにする
  const add = (tk) => { tk.sp = gap; gap = false; out.push(tk); };
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { gap = true; i++; continue; }
    if (c === '-' && s[i + 1] === '-') { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e; gap = true; continue; }
    if (my && c === '#') { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e; gap = true; continue; }
    if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); i = e < 0 ? s.length : e + 2; gap = true; continue; }
    if (c === "'" || (my && c === '"')) {
      const j = skipQuoted(s, i, c, my);
      add({t: 's', v: s.slice(i, j), u: s.slice(i + 1, j - 1)});
      i = j; continue;
    }
    if (c === '"' || (my && c === '`')) {
      const j = skipQuoted(s, i, c, false);
      const name = s.slice(i + 1, j - 1).split(c + c).join(c);
      add({t: 'id', v: s.slice(i, j), u: name});
      i = j; continue;
    }
    if (!my && c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(s.slice(i, i + 64));
      if (m) {
        const e = s.indexOf(m[0], i + m[0].length);
        const j = e < 0 ? s.length : e + m[0].length;
        add({t: 's', v: s.slice(i, j), u: s.slice(i + m[0].length, e < 0 ? s.length : e)});
        i = j; continue;
      }
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] || ''))) {
      const m = /^[0-9]*\.?[0-9]+(?:[eE][+-]?[0-9]+)?/.exec(s.slice(i));
      add({t: 'n', v: m[0], u: m[0]});
      i += m[0].length; continue;
    }
    if (/[A-Za-z_\u0080-\uffff]/.test(c)) {
      const m = /^[A-Za-z_\u0080-\uffff][A-Za-z0-9_$\u0080-\uffff]*/.exec(s.slice(i));
      add({t: 'w', v: m[0], u: m[0].toUpperCase()});
      i += m[0].length; continue;
    }
    if (c === ':' && s[i + 1] === ':') { add({t: 'p', v: '::', u: '::'}); i += 2; continue; }
    add({t: 'p', v: c, u: c});
    i++;
  }
  return out;
}

/* 括弧の深さ 0 の「,」で語の並びを分ける（ALTER TABLE の複数の変更、列の定義の並び） */
function splitTop(tokens, sep) {
  const parts = [[]];
  let depth = 0;
  for (const tk of tokens) {
    if (tk.t === 'p' && tk.u === '(') depth++;
    if (tk.t === 'p' && tk.u === ')') depth--;
    if (depth === 0 && tk.t === 'p' && tk.u === (sep || ',')) { parts.push([]); continue; }
    parts[parts.length - 1].push(tk);
  }
  return parts.filter(p => p.length);
}

/* 名前（schema.table のような修飾つきも）を読み、{name, next} を返す。name は最後の部分（表の名前）を小文字にしたもの。
   引用した名前は大文字小文字をそのまま残す */
function readName(tokens, k, dialect) {
  const parts = [];
  let j = k;
  while (j < tokens.length) {
    const tk = tokens[j];
    if (tk.t !== 'w' && tk.t !== 'id') break;
    parts.push(tk.t === 'id' ? tk.u : (dialect === 'mysql' ? tk.v : tk.v.toLowerCase()));
    if (tokens[j + 1] && tokens[j + 1].t === 'p' && tokens[j + 1].u === '.') { j += 2; continue; }
    j++;
    break;
  }
  if (!parts.length) return {name: '', full: '', next: k};
  return {name: parts[parts.length - 1], full: parts.join('.'), next: j};
}

const API = {splitStatements, tokenize, splitTop, readName, MAX_CHARS, MAX_STATEMENTS};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.TomedokiSql = API;
})(typeof window !== 'undefined' ? window : this);
