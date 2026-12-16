/* JSON整形：画面に依存しない処理。ブラウザでは window.JsonFmt、Node では module.exports で使う。
   JSON.parse は誤りの位置と理由を細かく返さず、数値も double に丸めてしまうため、
   RFC 8259 どおりの読み取りを自前で行い、読み取った木から書き出す（数値は元の桁のまま） */
(function (root) {
  'use strict';

  var MAX_CHARS = 2000000; // これを超えると画面が固まりやすい
  var MAX_DEPTH = 500; // 再帰で読むため、ブラウザのスタックに余裕を持たせる
  var MAX_WARN = 50;

  /* ---------- 位置 ---------- */

  // offset（UTF-16 の位置）から行と列（1 始まり。列はコードポイントで数える）を求める
  function lineStarts(s) {
    var starts = [0];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c === 10) starts.push(i + 1);
      else if (c === 13) { if (s.charCodeAt(i + 1) === 10) i++; starts.push(i + 1); }
    }
    return starts;
  }
  function position(s, starts, offset) {
    var lo = 0, hi = starts.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    var col = 1;
    for (var i = starts[lo]; i < offset; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < offset) { var d = s.charCodeAt(i + 1); if (d >= 0xdc00 && d <= 0xdfff) i++; }
      col++;
    }
    return { line: lo + 1, col: col };
  }

  function hex4(n) { return ('000' + n.toString(16)).slice(-4); }
  function codeName(c) { return 'U+' + hex4(c).toUpperCase(); }

  /* ---------- 数値が JavaScript で正確に表せるか ---------- */

  // "-12.50e3" → { neg, digits: "125", exp: 2 }（digits の先頭・末尾の 0 は取り除く。0 は digits が空）
  function decimalParts(text) {
    var m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text);
    if (!m) return null;
    var frac = m[3] || '';
    var digits = (m[2] + frac).replace(/^0+/, '');
    var exp = (m[4] ? parseInt(m[4], 10) : 0) - frac.length;
    var t = /0+$/.exec(digits);
    if (t) { exp += t[0].length; digits = digits.slice(0, -t[0].length); }
    return { neg: m[1] === '-' && digits !== '', digits: digits, exp: digits === '' ? 0 : exp };
  }

  /* 元の表記と、JavaScript の Number に読んでから書き戻した値（最短の表記）を比べる。
     0.1 のように 2 進数では近似になる値も、書き戻して同じなら「そのまま扱える」とみなす（普通の使い方で困らないため） */
  function numberIssue(raw) {
    var num = Number(raw);
    if (!isFinite(num)) return { kind: 'overflow', num: num, message: '大きすぎて JavaScript では Infinity になります' };
    var a = decimalParts(raw), b = decimalParts(String(num).replace('e+', 'e'));
    if (a.digits !== '' && b.digits === '') return { kind: 'underflow', num: num, message: '小さすぎて JavaScript では 0 になります' };
    if (a.digits !== b.digits || a.exp !== b.exp || a.neg !== b.neg) {
      return { kind: 'inexact', num: num, message: 'JavaScript で読むと ' + String(num) + ' に丸められます（double の有効桁は約 15〜17 桁）' };
    }
    if (/^-?\d+$/.test(raw) && Math.abs(num) > 9007199254740991) {
      return { kind: 'unsafe', num: num, message: '安全な整数の範囲（±(2^53 − 1)）を超えています。この値は表せますが、隣の整数と区別できず、計算すると誤差が出ます' };
    }
    return null;
  }

  /* ---------- 読み取り ---------- */

  function JsonError(message, offset, hint) { this.message = message; this.offset = offset; this.hint = hint || ''; }

  var LITERAL_HINTS = {
    NaN: 'NaN は JSON の数値として使えません。null か文字列にします',
    Infinity: 'Infinity は JSON の数値として使えません。null か文字列にします',
    undefined: 'undefined は JSON にありません。null にするか、その項目を省きます',
    True: 'true / false / null は小文字で書きます（True ではなく true）',
    False: 'true / false / null は小文字で書きます（False ではなく false）',
    None: 'None は JSON にありません。null と書きます',
    TRUE: 'true / false / null は小文字で書きます',
    FALSE: 'true / false / null は小文字で書きます',
    NULL: 'true / false / null は小文字で書きます',
    Null: 'true / false / null は小文字で書きます'
  };

  function parse(input) {
    var s = String(input);
    var bom = false;
    if (s.charCodeAt(0) === 0xfeff) { bom = true; s = s.slice(1); }
    var i = 0, n = s.length;
    var warnings = [];
    var warnCut = 0;
    var stats = { values: 0, depth: 0 };

    function warn(kind, message, offset) {
      if (warnings.length >= MAX_WARN) { warnCut++; return; }
      warnings.push({ kind: kind, message: message, offset: offset });
    }
    function fail(message, offset, hint) { throw new JsonError(message, offset, hint); }

    function word(at) {
      var m = /[A-Za-z_$][\w$]*/y;
      m.lastIndex = at;
      var r = m.exec(s);
      return r ? r[0] : '';
    }

    function skipWs() {
      for (;;) {
        var c = s.charCodeAt(i);
        if (c === 32 || c === 9 || c === 10 || c === 13) { i++; continue; }
        if (c === 47) { // '/'
          var d = s[i + 1];
          if (d === '/' || d === '*') fail('JSON にはコメントを書けません（' + (d === '/' ? '//' : '/* */') + '）', i, 'コメントを消してください。設定ファイルの JSONC や JSON5 は JSON と別の形式です');
        }
        if (c === 0x3000) fail('全角スペースが入っています', i, 'JSON で使える空白は、半角スペース・タブ・改行だけです');
        if (c === 0xa0 || c === 0xfeff || (c >= 0x2000 && c <= 0x200b) || c === 0x2028 || c === 0x2029) fail('JSON では使えない空白（' + codeName(c) + '）が入っています', i, 'JSON で使える空白は、半角スペース・タブ・改行だけです');
        return;
      }
    }

    function parseValue(depth) {
      if (depth > MAX_DEPTH) fail('入れ子が深すぎます（' + MAX_DEPTH + ' 段まで）', i);
      if (depth > stats.depth) stats.depth = depth;
      stats.values++;
      var c = s[i];
      if (c === '{') return parseObject(depth);
      if (c === '[') return parseArray(depth);
      if (c === '"') return { t: 's', v: parseString() };
      if (c === '-' || (c >= '0' && c <= '9')) return parseNumber();
      if (i >= n) fail('値が必要なところで終わっています', i);
      var w = word(i);
      if (w === 'true') { i += 4; return { t: 'b', v: true }; }
      if (w === 'false') { i += 5; return { t: 'b', v: false }; }
      if (w === 'null') { i += 4; return { t: 'z' }; }
      badValue(c, w);
    }

    function badValue(c, w) {
      if (c === "'") fail('文字列をシングルクォート（\'）で囲んでいます', i, '文字列はダブルクォート（"）で囲みます');
      if (c === '“' || c === '”') fail('全角のダブルクォート（' + c + '）が入っています', i, '文字列は半角の " で囲みます');
      if (w) {
        if (LITERAL_HINTS[w]) fail('「' + w + '」は JSON の値として使えません', i, LITERAL_HINTS[w]);
        fail('「' + w + '」は値として読めません', i, '文字列ならダブルクォート（"）で囲みます');
      }
      if (c === '+') fail('数値の頭に + は付けられません', i, '正の数は符号なしで書きます');
      if (c === '.') fail('小数点の前に数字がありません', i, '0.5 のように 0 を付けて書きます');
      if (c === '}' || c === ']') fail('値がありません（「' + c + '」の前）', i);
      if (c === ',') fail('値がありません（カンマが続いています）', i);
      if (c === ':') fail('値がありません（「:」の前にキーと値が必要です）', i);
      fail('この文字（' + c + '）は値の始まりに使えません', i);
    }

    function parseNumber() {
      var start = i;
      if (s[i] === '-') {
        i++;
        if (word(i) === 'Infinity') fail('「-Infinity」は JSON の値として使えません', start, LITERAL_HINTS.Infinity);
        if (!(s[i] >= '0' && s[i] <= '9')) fail('「-」のあとに数字がありません', i);
      }
      if (s[i] === '0') {
        i++;
        if (s[i] === 'x' || s[i] === 'X') fail('16 進数（0x…）は JSON の数値として使えません', start, '10 進数で書くか、文字列にします');
        if (s[i] >= '0' && s[i] <= '9') fail('先頭に余分な 0 がある数値は使えません', start, '012 ではなく 12 と書きます。郵便番号などの番号なら文字列にします');
      } else {
        while (s[i] >= '0' && s[i] <= '9') i++;
      }
      if (s[i] === '.') {
        i++;
        if (!(s[i] >= '0' && s[i] <= '9')) fail('小数点のあとに数字がありません', i, '1. ではなく 1.0 か 1 と書きます');
        while (s[i] >= '0' && s[i] <= '9') i++;
      }
      if (s[i] === 'e' || s[i] === 'E') {
        i++;
        if (s[i] === '+' || s[i] === '-') i++;
        if (!(s[i] >= '0' && s[i] <= '9')) fail('指数（e）のあとに数字がありません', i, '1e5 や 1.5e-3 の形で書きます');
        while (s[i] >= '0' && s[i] <= '9') i++;
      }
      var raw = s.slice(start, i);
      var issue = numberIssue(raw);
      if (issue) warn('number', raw + '：' + issue.message, start);
      return { t: 'n', raw: raw, issue: issue ? issue.kind : '' };
    }

    function parseString() {
      var start = i;
      i++;
      var out = '';
      var chunk = i;
      for (;;) {
        if (i >= n) fail('文字列が閉じていません', start, '最後の " が抜けていないか確かめてください');
        var c = s.charCodeAt(i);
        if (c === 34) { out += s.slice(chunk, i); i++; return out; }
        if (c === 92) {
          out += s.slice(chunk, i);
          var e = s[i + 1];
          switch (e) {
            case '"': out += '"'; break;
            case '\\': out += '\\'; break;
            case '/': out += '/'; break;
            case 'b': out += '\b'; break;
            case 'f': out += '\f'; break;
            case 'n': out += '\n'; break;
            case 'r': out += '\r'; break;
            case 't': out += '\t'; break;
            case 'u': {
              var h = s.slice(i + 2, i + 6);
              if (!/^[0-9a-fA-F]{4}$/.test(h)) fail('\\u のあとに 16 進数 4 桁がありません', i, '\\u00e9 のように 4 桁で書きます');
              var code = parseInt(h, 16);
              out += String.fromCharCode(code);
              i += 4;
              if (code >= 0xd800 && code <= 0xdbff) {
                if (!/^\\u[dD][c-fC-F][0-9a-fA-F]{2}/.test(s.slice(i + 2, i + 8))) warn('surrogate', '\\u' + h + ' は対になる下位サロゲートがありません。受け取る側で文字化けやエラーになることがあります', i - 4);
              } else if (code >= 0xdc00 && code <= 0xdfff) {
                var prev = out.charCodeAt(out.length - 2);
                if (!(prev >= 0xd800 && prev <= 0xdbff)) warn('surrogate', '\\u' + h + ' は対になる上位サロゲートがありません。受け取る側で文字化けやエラーになることがあります', i - 4);
              }
              break;
            }
            case undefined: fail('文字列が閉じていません', start, '最後の " が抜けていないか確かめてください');
            // falls through
            default:
              if (e === "'") fail('「\\\'」は JSON のエスケープにありません', i, 'JSON の文字列の中では \' をそのまま書けます');
              fail('「\\' + e + '」は JSON のエスケープにありません', i, '使えるのは \\" \\\\ \\/ \\b \\f \\n \\r \\t \\uXXXX です。\\ そのものは \\\\ と書きます');
          }
          i += 2;
          chunk = i;
          continue;
        }
        if (c < 0x20) {
          if (c === 10 || c === 13) fail('文字列の中に改行がそのまま入っています', i, '改行は \\n と書きます。文字列を閉じる " を忘れている場合もあります');
          if (c === 9) fail('文字列の中にタブがそのまま入っています', i, 'タブは \\t と書きます');
          fail('文字列の中に制御文字 ' + codeName(c) + ' がそのまま入っています', i, '\\u' + hex4(c) + ' と書きます');
        }
        i++;
      }
    }

    function parseObject(depth) {
      var open = i;
      i++;
      var members = [];
      var seen = Object.create(null);
      skipWs();
      if (s[i] === '}') { i++; return { t: 'o', m: members }; }
      var comma = -1;
      for (;;) {
        var c = s[i];
        if (c !== '"') {
          if (c === '}' && comma >= 0) fail('最後の要素のあとに余分なカンマがあります', comma, 'JSON では末尾のカンマは使えません。このカンマを消します');
          if (i >= n) unclosed('{', open);
          if (c === "'") fail('キーをシングルクォート（\'）で囲んでいます', i, 'キーはダブルクォート（"）で囲みます');
          var w = word(i);
          if (w || (c >= '0' && c <= '9')) fail('キーがダブルクォートで囲まれていません' + (w ? '（' + w + '）' : ''), i, 'キーは "' + (w || 'key') + '" のように " で囲みます');
          fail('キー（"…"）が必要です', i);
        }
        var keyAt = i;
        var key = parseString();
        if (seen[key]) warn('duplicate', 'キー「' + key + '」が同じオブジェクトの中で重複しています。多くの実装では後の値が使われます', keyAt);
        seen[key] = true;
        skipWs();
        if (s[i] !== ':') {
          if (i >= n) unclosed('{', open);
          if (s[i] === '=') fail('「:」の代わりに「=」が使われています', i, 'キーと値のあいだは : で区切ります');
          fail('キーのあとに「:」がありません', i);
        }
        i++;
        skipWs();
        var value = parseValue(depth + 1);
        members.push([key, value]);
        skipWs();
        c = s[i];
        if (c === ',') { comma = i; i++; skipWs(); continue; }
        if (c === '}') { i++; return { t: 'o', m: members }; }
        if (i >= n) unclosed('{', open);
        if (c === ']') fail('「]」で閉じようとしていますが、開いているのは「{」です', i, '対応する「{」の位置を確かめてください');
        fail('要素のあいだにカンマがありません', i, '前の値のあとに , を入れます');
      }
    }

    function parseArray(depth) {
      var open = i;
      i++;
      var items = [];
      skipWs();
      if (s[i] === ']') { i++; return { t: 'a', v: items }; }
      var comma = -1;
      for (;;) {
        if (s[i] === ']' && comma >= 0) fail('最後の要素のあとに余分なカンマがあります', comma, 'JSON では末尾のカンマは使えません。このカンマを消します');
        if (i >= n) unclosed('[', open);
        items.push(parseValue(depth + 1));
        skipWs();
        var c = s[i];
        if (c === ',') { comma = i; i++; skipWs(); continue; }
        if (c === ']') { i++; return { t: 'a', v: items }; }
        if (i >= n) unclosed('[', open);
        if (c === '}') fail('「}」で閉じようとしていますが、開いているのは「[」です', i, '対応する「[」の位置を確かめてください');
        fail('要素のあいだにカンマがありません', i, '前の値のあとに , を入れます');
      }
    }

    var starts = null;
    function pos(offset) { if (!starts) starts = lineStarts(s); return position(s, starts, offset); }

    function unclosed(ch, open) {
      var p = pos(open);
      fail('「' + ch + '」が閉じないまま終わっています', n, p.line + ' 行目 ' + p.col + ' 文字目で開いた「' + ch + '」に対応する「' + (ch === '{' ? '}' : ']') + '」がありません');
    }

    function locate(list) {
      return list.map(function (w) {
        var p = pos(w.offset);
        return { kind: w.kind, message: w.message, offset: w.offset + (bom ? 1 : 0), line: p.line, col: p.col };
      });
    }

    if (bom) warnings.push({ kind: 'bom', message: '先頭の BOM（U+FEFF）を取り除いて読みました。JSON の送り手は BOM を付けないことになっています（RFC 8259）', offset: 0 });
    try {
      if (n > MAX_CHARS) fail('大きすぎます（' + MAX_CHARS.toLocaleString() + ' 文字まで）', 0);
      skipWs();
      if (i >= n) fail('空です。JSON を入力してください', 0);
      var value = parseValue(1);
      skipWs();
      if (i < n) {
        var c = s[i];
        if (c === ',') fail('一番外側の値のあとにカンマがあります', i, '複数の値を並べるなら、全体を [ ] で囲んで配列にします');
        if (c === '}' || c === ']') fail('閉じかっこ「' + c + '」が多すぎます', i, '対応する開きかっこがありません');
        fail('値のあとに余分な文字があります', i, 'JSON は一番外側に値を 1 つだけ置きます。1 行に 1 つずつ並べた JSON Lines なら、1 行ずつ確かめてください');
      }
      return { ok: true, value: value, warnings: locate(warnings), warnCut: warnCut, bom: bom, stats: stats };
    } catch (e) {
      if (!(e instanceof JsonError)) throw e;
      var p = pos(Math.min(e.offset, n));
      return {
        ok: false,
        error: { message: e.message, hint: e.hint, offset: e.offset + (bom ? 1 : 0), line: p.line, col: p.col },
        warnings: locate(warnings),
        warnCut: warnCut,
        bom: bom
      };
    }
  }

  /* ---------- 書き出し ---------- */

  // JSON.stringify と同じ規則でエスケープする（対のないサロゲートは \uXXXX。ascii なら U+007F より上もすべて \uXXXX）
  function quote(str, ascii) {
    var out = '"';
    var chunk = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      var rep = null;
      if (c === 34) rep = '\\"';
      else if (c === 92) rep = '\\\\';
      else if (c < 0x20) {
        rep = c === 8 ? '\\b' : c === 12 ? '\\f' : c === 10 ? '\\n' : c === 13 ? '\\r' : c === 9 ? '\\t' : '\\u' + hex4(c);
      } else if (c >= 0xd800 && c <= 0xdfff) {
        var d = str.charCodeAt(i + 1);
        if (c <= 0xdbff && d >= 0xdc00 && d <= 0xdfff) {
          if (ascii) { out += str.slice(chunk, i) + '\\u' + hex4(c) + '\\u' + hex4(d); i++; chunk = i + 1; }
          else i++;
          continue;
        }
        rep = '\\u' + hex4(c);
      } else if (ascii && c > 0x7e) rep = '\\u' + hex4(c);
      if (rep !== null) { out += str.slice(chunk, i) + rep; chunk = i + 1; }
    }
    return out + str.slice(chunk) + '"';
  }

  function byKey(a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }

  /* opt.indent: '' で 1 行に圧縮、'  ' / '    ' / '\t' で整形。opt.sortKeys でキーを並べ替え（入れ子も）、opt.ascii で非 ASCII をエスケープ */
  function stringify(node, opt) {
    opt = opt || {};
    var ind = opt.indent || '';
    var parts = [];
    function write(v, pad) {
      switch (v.t) {
        case 's': parts.push(quote(v.v, opt.ascii)); return;
        case 'n': parts.push(v.raw); return;
        case 'b': parts.push(v.v ? 'true' : 'false'); return;
        case 'z': parts.push('null'); return;
        case 'a': {
          if (!v.v.length) { parts.push('[]'); return; }
          var inner = pad + ind;
          parts.push('[');
          for (var i = 0; i < v.v.length; i++) {
            if (i) parts.push(',');
            if (ind) parts.push('\n', inner);
            write(v.v[i], inner);
          }
          if (ind) parts.push('\n', pad);
          parts.push(']');
          return;
        }
        case 'o': {
          if (!v.m.length) { parts.push('{}'); return; }
          var members = opt.sortKeys ? v.m.slice().sort(byKey) : v.m;
          var inner2 = pad + ind;
          parts.push('{');
          for (var j = 0; j < members.length; j++) {
            if (j) parts.push(',');
            if (ind) parts.push('\n', inner2);
            parts.push(quote(members[j][0], opt.ascii), ind ? ': ' : ':');
            write(members[j][1], inner2);
          }
          if (ind) parts.push('\n', pad);
          parts.push('}');
          return;
        }
      }
    }
    write(node, '');
    return parts.join('');
  }

  var INDENTS = { '2': '  ', '4': '    ', tab: '\t', min: '' };

  function format(text, opt) {
    opt = opt || {};
    var r = parse(text);
    if (!r.ok) return r;
    var indent = Object.prototype.hasOwnProperty.call(INDENTS, opt.indent) ? INDENTS[opt.indent] : '  ';
    r.output = stringify(r.value, { indent: indent, sortKeys: !!opt.sortKeys, ascii: !!opt.ascii });
    return r;
  }

  /* ---------- 文字列のエスケープ ---------- */

  function escapeText(text, ascii) { return quote(String(text), ascii); }

  // "…" で囲んだ JSON の文字列、または囲みのない中身（a\nb）を元の文字列に戻す
  function unescapeText(input) {
    var s = String(input);
    var t = s.trim();
    var wrapped = t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"';
    var src = wrapped ? t : '"' + s + '"';
    var r = parse(src);
    if (!r.ok) {
      var e = r.error;
      if (!wrapped) {
        e.offset = Math.max(0, e.offset - 1);
        if (e.line === 1) e.col = Math.max(1, e.col - 1);
      }
      if (!wrapped && /閉じていません|余分な文字/.test(e.message)) {
        e.message = 'エスケープされていない " があります';
        e.hint = '文字列の中の " は \\" と書きます';
      }
      return { ok: false, error: e };
    }
    if (r.value.t !== 's') return { ok: false, error: { message: '文字列ではありません', hint: '"…" で囲んだ文字列か、その中身を入れます', offset: 0, line: 1, col: 1 } };
    return { ok: true, value: r.value.v, warnings: r.warnings };
  }

  /* ---------- そのほか ---------- */

  function byteLength(text) {
    var bytes = 0;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 0x80) bytes += 1;
      else if (c < 0x800) bytes += 2;
      else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { bytes += 4; i++; } else bytes += 3;
    }
    return bytes;
  }

  /* 誤りのある行を、その位置の前・その文字・後ろに分けて切り出す（画面では位置の文字に印を付ける）。
     ^ を下の行に置く方法は、全角の文字が混じると位置がずれるため採らない。長い行は位置のまわりだけにする */
  function excerpt(text, line, col, width) {
    width = width || 60;
    var lines = String(text).replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
    var chars = Array.from(lines[line - 1] || '');
    var at = col - 1;
    var from = Math.max(0, Math.min(at - Math.floor(width / 2), chars.length - width));
    var to = Math.min(chars.length, from + width);
    function part(a, b) { return chars.slice(a, b).join('').replace(/\t/g, ' '); }
    return {
      before: (from > 0 ? '…' : '') + part(from, at),
      at: part(at, at + 1),
      after: part(at + 1, to) + (to < chars.length ? '…' : '')
    };
  }

  function describe(node) {
    if (node.t === 'o') return 'オブジェクト（キー ' + node.m.length + ' 個）';
    if (node.t === 'a') return '配列（要素 ' + node.v.length + ' 個）';
    if (node.t === 's') return '文字列';
    if (node.t === 'n') return '数値';
    if (node.t === 'b') return '真偽値';
    return 'null';
  }

  var api = {
    parse: parse, stringify: stringify, format: format, quote: quote, escapeText: escapeText, unescapeText: unescapeText,
    numberIssue: numberIssue, byteLength: byteLength, excerpt: excerpt, describe: describe,
    MAX_CHARS: MAX_CHARS, MAX_DEPTH: MAX_DEPTH
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JsonFmt = api;
})(typeof window !== 'undefined' ? window : this);
