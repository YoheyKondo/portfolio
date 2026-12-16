/* 文字数カウント：画面に依存しない処理。ブラウザでは window.CharCount、Node では module.exports で使う。
   「見た目の 1 文字」は Intl.Segmenter の書記素クラスタで数える。String.length は UTF-16 の単位の数で、
   絵文字や 𠮷 は 2、家族の絵文字は 11 にもなるため、人が数える文字数とずれる */
(function (root) {
  'use strict';

  var MAX_UNITS = 2000000;     // 詳しく数える上限（UTF-16 の単位の数。ふつうの日本語なら 200 万文字）
  var MAX_ISSUE_ITEMS = 200;   // 気をつけたい文字の位置を、種類ごとに並べる上限

  var segmenter = null;
  function getSegmenter() {
    if (segmenter === null) {
      try {
        segmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'grapheme' }) : false;
      } catch (e) { segmenter = false; }
    }
    return segmenter || null;
  }

  /* Intl.Segmenter がないブラウザ向けのおおよその区切り。結合文字・異体字セレクタ・肌の色・
     ZWJ でつないだ絵文字・国旗（地域指示記号 2 つ）・CR LF をまとめる。ハングルの字母の組み立てなどは扱わない */
  var FALLBACK = /\r\n|\p{Regional_Indicator}{2}|[\s\S](?:[\p{M}\uFE0E\uFE0F\uFF9E\uFF9F\u{E0020}-\u{E007F}]|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/gu;

  function eachGrapheme(text, cb, useFallback) {
    var seg = useFallback ? null : getSegmenter();
    if (seg) {
      var it = seg.segment(text)[Symbol.iterator](), step;
      while (!(step = it.next()).done) {
        if (cb(step.value.segment, step.value.index) === false) return;
      }
      return;
    }
    FALLBACK.lastIndex = 0;
    var m;
    while ((m = FALLBACK.exec(text)) !== null) {
      if (cb(m[0], m.index) === false) return;
    }
  }

  // UTF-8 のバイト数。対になっていないサロゲートは、TextEncoder と同じく U+FFFD（3 バイト）として数える
  function utf8Length(cp) { return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4; }

  function codePoints(s) {
    var out = [];
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
        var d = s.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff) { out.push((c - 0xd800) * 0x400 + d - 0xdc00 + 0x10000); i++; continue; }
      }
      out.push(c);
    }
    return out;
  }

  // 気をつけたい文字の種類。cp ごとに判定する
  var KINDS = {
    astral: { label: '4 バイトの文字（絵文字・𠮷 など）', hint: 'UTF-8 で 4 バイトになる文字です。MySQL の utf8（utf8mb3）の列には保存できません。utf8mb4 なら保存できます' },
    invisible: { label: '見えない文字（ゼロ幅など）', hint: '画面には見えませんが、文字として数えられ、比較や検索が一致しない原因になります' },
    nbsp: { label: 'ノーブレークスペース', hint: 'ふつうの空白（U+0020）に見えますが別の文字です。trim や空白での分割で扱いが変わることがあります' },
    ideographic: { label: '全角スペース', hint: 'U+3000。半角の空白と見分けにくく、入力チェックで弾かれたり、そのまま残ったりします' },
    space: { label: '特殊な幅の空白', hint: 'U+2000〜U+200A などの空白です。見た目はふつうの空白に近い別の文字です' },
    control: { label: '制御文字', hint: 'タブと改行以外の制御文字です。表示されず、XML や JSON、データベースで問題になることがあります' },
    broken: { label: '壊れた文字', hint: '対になっていないサロゲートです。UTF-8 にすると U+FFFD（�）に置き換わります' },
    replacement: { label: '置換文字（�）', hint: 'U+FFFD。読み込みのときに文字化けした跡かもしれません' }
  };

  function kindOf(cp) {
    if (cp >= 0x10000) return 'astral';
    if (cp < 0x20) return cp === 9 || cp === 10 || cp === 13 ? null : 'control';
    if (cp < 0x7f) return null;
    if (cp === 0x7f || (cp >= 0x80 && cp <= 0x9f)) return 'control';
    if (cp === 0xa0 || cp === 0x202f || cp === 0x2007) return 'nbsp';
    if (cp === 0x3000) return 'ideographic';
    if ((cp >= 0x2000 && cp <= 0x200a) || cp === 0x205f || cp === 0x1680) return 'space';
    if ((cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2060 && cp <= 0x2064) ||
        (cp >= 0x2066 && cp <= 0x2069) || cp === 0xfeff || cp === 0x00ad || cp === 0x180e) return 'invisible';
    if (cp >= 0xd800 && cp <= 0xdfff) return 'broken';
    if (cp === 0xfffd) return 'replacement';
    return null;
  }

  var PICTO = /\p{Extended_Pictographic}/u;
  var SPACE = /^\s+$/;

  // 半角として数える文字：ASCII の印字できる文字（空白を含む）と半角カナ。それ以外は全角とする
  function isHalf(cp) { return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xff61 && cp <= 0xff9f); }

  function hex(cp) { var h = cp.toString(16).toUpperCase(); while (h.length < 4) h = '0' + h; return 'U+' + h; }

  /* 数える器。feed() に先頭から順に文字列を渡し、result() で結果を受け取る。
     長い文字列を何回かに分けて渡せるようにして、画面が固まらないようにする（app.js が使う）。
     分ける位置は safeCuts() で、書記素クラスタの途中にならない位置を選ぶ。
     limit を渡すと、上限を超える位置も同時に求める（unit：grapheme・codepoint・utf16・utf8） */
  function createCounter(opt) {
    opt = opt || {};
    var r = {
      graphemes: 0, codePoints: 0, utf16: 0, utf8: 0, utf16Bytes: 0,
      lines: 0, breaks: 0, crlf: 0, lf: 0, cr: 0, nonEmptyLines: 0, noSpace: 0, half: 0, full: 0,
      words: 0, paragraphs: 0, approx: !getSegmenter() || !!opt.fallback, issues: {}
    };
    Object.keys(KINDS).forEach(function (k) { r.issues[k] = { count: 0, items: [] }; });
    var limit = opt.limit > 0 ? { max: opt.limit, unit: opt.unit || 'grapheme', used: 0, cut: -1 } : null;
    var line = 1, col = 0, lineHasText = false, prevBlank = true, inWord = false;

    function addIssue(kind, g, index, cps) {
      var it = r.issues[kind];
      it.count++;
      if (it.items.length < MAX_ISSUE_ITEMS) it.items.push({ index: index, length: g.length, line: line, col: col, text: g, codes: cps.map(hex).join(' ') });
    }
    function endLine() {
      if (lineHasText) { r.nonEmptyLines++; if (prevBlank) r.paragraphs++; }
      prevBlank = !lineHasText;
      lineHasText = false;
    }

    function onGrapheme(g, index) {
      r.graphemes++;
      var first = g.charCodeAt(0);
      if (limit && limit.cut < 0) {
        var add = limit.unit === 'grapheme' ? 1 : limit.unit === 'utf16' ? g.length : 0;
        if (limit.unit === 'codepoint' || limit.unit === 'utf8') {
          var cps0 = codePoints(g);
          for (var q = 0; q < cps0.length; q++) {
            var cp0 = cps0[q] >= 0xd800 && cps0[q] <= 0xdfff ? 0xfffd : cps0[q];
            add += limit.unit === 'utf8' ? utf8Length(cp0) : 1;
          }
        }
        if (limit.used + add > limit.max) { limit.cut = index; limit.line = line; limit.col = col + 1; }
        else limit.used += add;
      }
      if (g === '\n' || g === '\r' || g === '\r\n') {
        r.breaks++;
        if (g === '\r\n') r.crlf++; else if (g === '\n') r.lf++; else r.cr++;
        endLine();
        line++;
        col = 0;
        inWord = false;
        return;
      }
      col++;
      var spaceLike;
      if (g.length === 1 && first < 0x80) {
        spaceLike = first === 32 || first === 9 || first === 11 || first === 12;
        if (first >= 0x20 && first <= 0x7e) r.half++;
        else if (first !== 9) addIssue('control', g, index, [first]);
      } else {
        spaceLike = SPACE.test(g);
        var cps = codePoints(g);
        if (isHalf(cps[0])) r.half++;
        else if (!(cps[0] < 0x20 || (cps[0] >= 0x7f && cps[0] <= 0x9f))) r.full++;
        var seen = {}, picto = null;
        for (var k = 0; k < cps.length; k++) {
          var kind = kindOf(cps[k]);
          if (!kind || seen[kind]) continue;
          // 絵文字の中の ZWJ・ZWNJ は、家族などの絵文字をつなぐ正しい使い方なので数えない
          if (kind === 'invisible' && (cps[k] === 0x200d || cps[k] === 0x200c)) {
            if (picto === null) picto = PICTO.test(g);
            if (picto) continue;
          }
          seen[kind] = true;
          addIssue(kind, g, index, cps);
        }
      }
      if (spaceLike) inWord = false;
      else {
        r.noSpace++;
        lineHasText = true;
        if (!inWord) { r.words++; inWord = true; }
      }
    }

    // piece は全体の offset 文字目から始まる部分
    function feed(piece, offset) {
      if (piece === '') return;
      r.utf16 += piece.length;
      // コードポイントと UTF-8 のバイト数は、区切りを使わずに速く数える
      for (var i = 0; i < piece.length; i++) {
        var c = piece.charCodeAt(i);
        r.codePoints++;
        if (c < 0x80) { r.utf8 += 1; continue; }
        if (c >= 0xd800 && c <= 0xdbff && i + 1 < piece.length) {
          var d = piece.charCodeAt(i + 1);
          if (d >= 0xdc00 && d <= 0xdfff) { r.utf8 += 4; i++; continue; }
        }
        r.utf8 += c < 0x800 ? 2 : 3;
      }
      var base = offset || 0;
      eachGrapheme(piece, function (g, index) { onGrapheme(g, base + index); }, !!opt.fallback);
    }

    function result() {
      if (r.utf16 > 0) endLine();
      r.lines = r.utf16 > 0 ? r.breaks + 1 : 0;
      r.utf16Bytes = r.utf16 * 2;
      var kinds = [r.crlf ? 'CRLF' : null, r.lf ? 'LF' : null, r.cr ? 'CR' : null].filter(Boolean);
      r.lineEndings = { kinds: kinds, mixed: kinds.length > 1 };
      if (limit) {
        var total = { grapheme: r.graphemes, codepoint: r.codePoints, utf16: r.utf16, utf8: r.utf8 }[limit.unit];
        r.limit = { max: limit.max, unit: limit.unit, total: total, remaining: limit.max - total, over: total > limit.max, cut: limit.cut, line: limit.line || null, col: limit.col || null, fitted: limit.used };
      }
      return r;
    }
    return { feed: feed, result: result };
  }

  /* 分けて数えるときの切れ目。書記素クラスタは改行（LF）のあとで必ず切れるので、まず LF の直後を探す。
     長い 1 行には、ASCII の文字どうし・漢字やかなどうしのあいだを使う（結合文字が続かないので切れ目になる） */
  function safeChar(c) { return (c >= 0x21 && c <= 0x7e) || (c >= 0x3041 && c <= 0x3096) || (c >= 0x30a1 && c <= 0x30fa) || (c >= 0x4e00 && c <= 0x9fff); }
  function safeCuts(text, size) {
    var cuts = [], pos = 0;
    size = size || 200000;
    while (text.length - pos > size) {
      var target = pos + size, cut = -1;
      var nl = text.lastIndexOf('\n', target);
      if (nl >= pos + size / 2) cut = nl + 1;
      for (var i = target; cut < 0 && i < Math.min(text.length, target + size); i++) {
        if (safeChar(text.charCodeAt(i - 1)) && safeChar(text.charCodeAt(i))) cut = i;
      }
      if (cut < 0) break;
      cuts.push(cut);
      pos = cut;
    }
    return cuts;
  }

  function analyze(text, opt) {
    text = String(text);
    if (text.length > MAX_UNITS) return { tooLarge: true, utf16: text.length, max: MAX_UNITS };
    var c = createCounter(opt);
    c.feed(text, 0);
    return c.result();
  }

  // 改行の種類ごとの行番号（混在しているとき、少ないほうの場所を示す）
  function lineEndingPositions(text, kind, max) {
    var out = [], line = 1, re = /\r\n|\r|\n/g, m;
    max = max || MAX_ISSUE_ITEMS;
    while ((m = re.exec(text)) !== null) {
      var k = m[0] === '\r\n' ? 'CRLF' : m[0] === '\n' ? 'LF' : 'CR';
      if (k === kind && out.length < max) out.push({ line: line, index: m.index, length: m[0].length });
      line++;
    }
    return out;
  }

  var api = {
    analyze: analyze, createCounter: createCounter, safeCuts: safeCuts, eachGrapheme: eachGrapheme, codePoints: codePoints, kindOf: kindOf, isHalf: isHalf,
    lineEndingPositions: lineEndingPositions, hex: hex, KINDS: KINDS, MAX_UNITS: MAX_UNITS, MAX_ISSUE_ITEMS: MAX_ISSUE_ITEMS,
    hasSegmenter: function () { return !!getSegmenter(); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CharCount = api;
})(typeof window !== 'undefined' ? window : this);
