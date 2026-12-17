/* 正規表現チェッカー：画面に依存しない処理。ブラウザと Web Worker では RegexCheck、Node では module.exports で使う。
   PHP（preg_*・PCRE2）の式は、意味が同じになるように JavaScript の RegExp に書き直してブラウザの中で動かす。
   見た目だけを置き換えると . や $ や \s の意味がずれるため、式をいったん部品の木に分けてから組み立て直す。
   書き直せない書き方（再帰・条件分岐・\K など）は動かさずに、その旨を返す */
(function (root) {
  'use strict';

  const LIMITS = { pattern: 4000, text: 100000, matches: 1000, timeoutMs: 1500, replaceOut: 1000000 };
  const PCRE_VERSION = 'PHP 8.3・PCRE2 10.42';

  /* ---------- 小さな道具 ---------- */
  const hex = (n, w) => n.toString(16).toUpperCase().padStart(w || 2, '0');
  const isDigit = (c) => c >= '0' && c <= '9';
  const isHex = (c) => /^[0-9A-Fa-f]$/.test(c);
  const isAlnum = (c) => /^[0-9A-Za-z]$/.test(c);
  // 見た目のある文字はそのまま、空白や制御文字や結合文字はエスケープして書き出す
  const VISIBLE = /^[\p{L}\p{N}\p{P}\p{S}]$/u;

  // UTF-8 との変換は自前で行う（TextEncoder がない環境でも同じ結果にする）
  function utf8(s) {
    const str = String(s);
    const out = new Uint8Array(str.length * 3);
    let k = 0;
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        const d = str.charCodeAt(i + 1);
        if (d >= 0xDC00 && d <= 0xDFFF) { c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00); i++; }
      }
      if (c >= 0xD800 && c <= 0xDFFF) c = 0xFFFD;
      if (c < 0x80) out[k++] = c;
      else if (c < 0x800) { out[k++] = 0xC0 | (c >> 6); out[k++] = 0x80 | (c & 63); }
      else if (c < 0x10000) { out[k++] = 0xE0 | (c >> 12); out[k++] = 0x80 | ((c >> 6) & 63); out[k++] = 0x80 | (c & 63); }
      else { out[k++] = 0xF0 | (c >> 18); out[k++] = 0x80 | ((c >> 12) & 63); out[k++] = 0x80 | ((c >> 6) & 63); out[k++] = 0x80 | (c & 63); }
    }
    return out.subarray(0, k);
  }
  // 正しくない並びは 1 バイトずつ U+FFFD にする。strict なら null を返す
  function decodeUtf8(bytes, strict) {
    const parts = [];
    let buf = [];
    const n = bytes.length;
    for (let i = 0; i < n;) {
      const b = bytes[i];
      let need = 0, cp = 0, min = 0;
      if (b < 0x80) { buf.push(b); i++; }
      else {
        if (b >= 0xC2 && b <= 0xDF) { need = 1; cp = b & 31; min = 0x80; }
        else if (b >= 0xE0 && b <= 0xEF) { need = 2; cp = b & 15; min = 0x800; }
        else if (b >= 0xF0 && b <= 0xF4) { need = 3; cp = b & 7; min = 0x10000; }
        let ok = need > 0 && i + need < n + 1;
        for (let j = 1; ok && j <= need; j++) { const x = bytes[i + j]; if (x === undefined || (x & 0xC0) !== 0x80) ok = false; else cp = (cp << 6) | (x & 63); }
        if (ok && (cp < min || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF))) ok = false;
        if (!ok) { if (strict) return null; buf.push(0xFFFD); i++; }
        else {
          if (cp > 0xFFFF) { cp -= 0x10000; buf.push(0xD800 + (cp >> 10), 0xDC00 + (cp & 1023)); } else buf.push(cp);
          i += need + 1;
        }
      }
      if (buf.length > 4096) { parts.push(String.fromCharCode.apply(null, buf)); buf = []; }
    }
    parts.push(String.fromCharCode.apply(null, buf));
    return parts.join('');
  }
  const decodeLoose = (bytes) => decodeUtf8(bytes, false);
  const isValidUtf8 = (bytes) => decodeUtf8(bytes, true) !== null;
  const utf8Length = (s) => utf8(s).length;
  // u 修飾子なしの PHP はバイト列として扱う。0x80 以上のバイトは大文字小文字も文字の種類も持たない私用領域の文字に置き換える
  function bytesToUnits(bytes) {
    const parts = [];
    for (let i = 0; i < bytes.length; i += 4096) {
      const chunk = [];
      for (let j = i; j < Math.min(bytes.length, i + 4096); j++) chunk.push(bytes[j] >= 0x80 ? 0xE000 + bytes[j] : bytes[j]);
      parts.push(String.fromCharCode.apply(null, chunk));
    }
    return parts.join('');
  }
  function unitsToBytes(s) {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); out[i] = c >= 0xE000 ? c - 0xE000 : c; }
    return out;
  }
  function hasLoneSurrogate(s) { return /\p{Cs}/u.test(s); }

  let modifiersOk = null;
  // (?i:…) の書き方（ES2025）が使えるか。使えないブラウザでは、大文字小文字の別を文字クラスに広げて表す
  function supportsModifiers() {
    if (modifiersOk === null) { try { new RegExp('(?i:a)', 'u'); modifiersOk = true; } catch (e) { modifiersOk = false; } }
    return modifiersOk;
  }

  /* ---------- 文字の集まり ---------- */
  const cpI = (c) => ({ k: 'cp', cp: c });
  const rg = (a, b) => ({ k: 'range', a, b });
  const pr = (kind, value, neg) => ({ k: 'prop', kind, value, neg: !!neg });
  const sub = (name, items, neg) => ({ k: 'sub', name, items, neg: !!neg });
  const SETS = {
    'digit-ascii': [rg(0x30, 0x39)],
    'word-ascii': [rg(0x41, 0x5A), rg(0x61, 0x7A), rg(0x30, 0x39), cpI(0x5F)],
    'space-ascii': [rg(9, 13), cpI(0x20)],
    'space-js': [rg(9, 13), cpI(0x20), cpI(0xA0), cpI(0x1680), rg(0x2000, 0x200A), cpI(0x2028), cpI(0x2029), cpI(0x202F), cpI(0x205F), cpI(0x3000), cpI(0xFEFF)],
    'digit-ucp': [pr('gc', 'Nd')],
    'word-ucp': [pr('gc', 'L'), pr('gc', 'N'), cpI(0x5F)],
    'space-ucp': [pr('gc', 'Z'), rg(9, 13), cpI(0x85), cpI(0x180E)],
    'h-utf': [cpI(9), cpI(0x20), cpI(0xA0), cpI(0x1680), cpI(0x180E), rg(0x2000, 0x200A), cpI(0x202F), cpI(0x205F), cpI(0x3000)],
    'h-byte': [cpI(9), cpI(0x20), cpI(0xA0)],
    'v-utf': [rg(10, 13), cpI(0x85), cpI(0x2028), cpI(0x2029)],
    'v-byte': [rg(10, 13), cpI(0x85)],
    'nl-js': [cpI(10), cpI(13), cpI(0x2028), cpI(0x2029)],
    'any': [rg(0, 0x10FFFF)],
    'xuc': [cpI(0x24), cpI(0x40), cpI(0x60), rg(0xA0, 0xD7FF), rg(0xE000, 0x10FFFF)],
  };
  const set = (name, neg) => sub(name, SETS[name], neg);
  const CASE_CLOSED = new Set(['digit-ascii', 'word-ascii', 'space-ascii', 'space-js', 'digit-ucp', 'space-ucp', 'h-utf', 'h-byte', 'v-utf', 'v-byte', 'nl-js', 'any', 'xuc']);

  const POSIX_ASCII = {
    alnum: [rg(0x30, 0x39), rg(0x41, 0x5A), rg(0x61, 0x7A)], alpha: [rg(0x41, 0x5A), rg(0x61, 0x7A)], ascii: [rg(0, 0x7F)],
    blank: [cpI(9), cpI(0x20)], cntrl: [rg(0, 0x1F), cpI(0x7F)], digit: [rg(0x30, 0x39)], graph: [rg(0x21, 0x7E)],
    lower: [rg(0x61, 0x7A)], print: [rg(0x20, 0x7E)], punct: [rg(0x21, 0x2F), rg(0x3A, 0x40), rg(0x5B, 0x60), rg(0x7B, 0x7E)],
    space: [rg(9, 13), cpI(0x20)], upper: [rg(0x41, 0x5A)], word: SETS['word-ascii'], xdigit: [rg(0x30, 0x39), rg(0x41, 0x46), rg(0x61, 0x66)],
  };
  // u 修飾子（UCP）つきの POSIX クラス。graph・print・punct は PCRE2 の説明どおり、記号の扱いが少し特殊
  function posixUcp(name) {
    const GRAPH = { k: 'diff', base: [pr('gc', 'L'), pr('gc', 'M'), pr('gc', 'N'), pr('gc', 'P'), pr('gc', 'S'), pr('gc', 'Cf')], minus: [cpI(0x61C), cpI(0x180E), rg(0x2066, 0x2069)] };
    switch (name) {
      case 'alnum': return [pr('gc', 'L'), pr('gc', 'N')];
      case 'alpha': return [pr('gc', 'L')];
      case 'blank': return SETS['h-utf'];
      case 'cntrl': return [pr('gc', 'Cc')];
      case 'digit': return [pr('gc', 'Nd')];
      case 'lower': return [pr('gc', 'Ll')];
      case 'upper': return [pr('gc', 'Lu')];
      case 'space': return SETS['space-ucp'];
      case 'word': return SETS['word-ucp'];
      case 'graph': return [GRAPH];
      case 'print': return [GRAPH, pr('gc', 'Zs')];
      case 'punct': return [pr('gc', 'P'), cpI(0x24), cpI(0x2B), cpI(0x3C), cpI(0x3D), cpI(0x3E), cpI(0x5E), cpI(0x60), cpI(0x7C), cpI(0x7E)];
      default: return POSIX_ASCII[name];
    }
  }

  const GC_SHORT = ['C', 'Cc', 'Cf', 'Cn', 'Co', 'Cs', 'L', 'LC', 'Ll', 'Lm', 'Lo', 'Lt', 'Lu', 'M', 'Mc', 'Me', 'Mn', 'N', 'Nd', 'Nl', 'No', 'P', 'Pc', 'Pd', 'Pe', 'Pf', 'Pi', 'Po', 'Ps', 'S', 'Sc', 'Sk', 'Sm', 'So', 'Z', 'Zl', 'Zp', 'Zs'];
  const GC_LOOSE = {};
  GC_SHORT.forEach((g) => { GC_LOOSE[g.toLowerCase()] = g; });
  GC_LOOSE['l&'] = 'LC';
  const GC_LONG = {
    Letter: 'L', Cased_Letter: 'LC', Uppercase_Letter: 'Lu', Lowercase_Letter: 'Ll', Titlecase_Letter: 'Lt', Modifier_Letter: 'Lm', Other_Letter: 'Lo',
    Mark: 'M', Combining_Mark: 'M', Nonspacing_Mark: 'Mn', Spacing_Mark: 'Mc', Enclosing_Mark: 'Me',
    Number: 'N', Decimal_Number: 'Nd', digit: 'Nd', Letter_Number: 'Nl', Other_Number: 'No',
    Punctuation: 'P', punct: 'P', Connector_Punctuation: 'Pc', Dash_Punctuation: 'Pd', Open_Punctuation: 'Ps', Close_Punctuation: 'Pe', Initial_Punctuation: 'Pi', Final_Punctuation: 'Pf', Other_Punctuation: 'Po',
    Symbol: 'S', Math_Symbol: 'Sm', Currency_Symbol: 'Sc', Modifier_Symbol: 'Sk', Other_Symbol: 'So',
    Separator: 'Z', Space_Separator: 'Zs', Line_Separator: 'Zl', Paragraph_Separator: 'Zp',
    Other: 'C', Control: 'Cc', cntrl: 'Cc', Format: 'Cf', Surrogate: 'Cs', Private_Use: 'Co', Unassigned: 'Cn',
  };
  function jsPropOk(body) { try { new RegExp('\\p{' + body + '}', 'u'); return true; } catch (e) { return false; } }
  // PCRE2 は名前の大文字小文字・空白・_・- を区別しない。JavaScript が受け付ける正式な名前に直す
  function canonicalName(name, prefix) {
    const words = name.replace(/[\s-]+/g, '_').split('_').filter(Boolean);
    const cands = [name, words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('_'), words.map((w) => w[0].toUpperCase() + w.slice(1)).join('_'),
      name[0].toUpperCase() + name.slice(1).toLowerCase()];
    for (const c of cands) if (c && jsPropOk(prefix + c)) return c;
    return null;
  }

  /* ---------- 大文字小文字 ---------- */
  const FOLD_EXTRA = [[0x4B, 0x6B, 0x212A], [0x53, 0x73, 0x17F], [0xC5, 0xE5, 0x212B], [0x3A9, 0x3C9, 0x2126], [0xB5, 0x39C, 0x3BC], [0xDF, 0x1E9E],
    [0x3A3, 0x3C3, 0x3C2], [0x398, 0x3B8, 0x3D1, 0x3F4], [0x399, 0x3B9, 0x345, 0x1FBE], [0x392, 0x3B2, 0x3D0], [0x395, 0x3B5, 0x3F5], [0x39A, 0x3BA, 0x3F0],
    [0x3A0, 0x3C0, 0x3D6], [0x3A1, 0x3C1, 0x3F1], [0x3A6, 0x3C6, 0x3D5], [0x1E60, 0x1E61, 0x1E9B], [0x1C4, 0x1C5, 0x1C6], [0x1C7, 0x1C8, 0x1C9], [0x1CA, 0x1CB, 0x1CC], [0x1F1, 0x1F2, 0x1F3]];
  function caseVariants(c, bytes) {
    if (bytes || c < 0x80) {
      if (c >= 0x41 && c <= 0x5A) return bytes || (c !== 0x4B && c !== 0x53) ? [c, c + 32] : (c === 0x4B ? [0x4B, 0x6B, 0x212A] : [0x53, 0x73, 0x17F]);
      if (c >= 0x61 && c <= 0x7A) return bytes || (c !== 0x6B && c !== 0x73) ? [c, c - 32] : (c === 0x6B ? [0x4B, 0x6B, 0x212A] : [0x53, 0x73, 0x17F]);
      return [c];
    }
    const out = new Set([c]);
    const ch = String.fromCodePoint(c);
    for (const v of [ch.toLowerCase(), ch.toUpperCase()]) { const a = Array.from(v); if (a.length === 1) out.add(a[0].codePointAt(0)); }
    for (const g of FOLD_EXTRA) if (g.some((x) => out.has(x))) g.forEach((x) => out.add(x));
    return Array.from(out);
  }
  const hasCase = (c, bytes) => caseVariants(c, bytes).length > 1;
  const rangeHasCase = (a, b, bytes) => (a <= 0x7A && b >= 0x41) || (!bytes && b >= 0xB5);

  /* ---------- 説明の文（違いの一覧に出す） ---------- */
  const NOTES = {
    dollar: ['$', 'D も m もないときの $ は、文字列の最後のほかに「最後の改行の直前」にも一致します。JavaScript の $ は文字列の最後だけです。'],
    dot: ['.', '. は \\n 以外のすべての文字に一致し、\\r や U+2028 にも一致します。JavaScript の . は \\n・\\r・U+2028・U+2029 に一致しません。'],
    multiline: ['m', 'm 修飾子の行の区切りは \\n だけです。\\r\\n の \\r は前の行の最後の文字として残り、最後の改行の後ろには ^ が一致しません（JavaScript の m は \\r・U+2028・U+2029 も区切りにし、最後の改行の後ろにも ^ が一致します）。'],
    ucpDigit: ['\\d', 'u 修飾子つきの \\d は、全角数字などの Unicode の数字（\\p{Nd}）にも一致します。JavaScript の \\d は 0〜9 だけです。'],
    ucpWord: ['\\w \\b', 'u 修飾子つきの \\w は、かな・漢字などの文字（\\p{L}・\\p{N} と _）にも一致し、\\b もそれを境目にします。JavaScript の \\w は英数字と _ だけです。'],
    ucpSpace: ['\\s', 'u 修飾子つきの \\s は全角スペース（U+3000）や U+0085 にも一致しますが、U+FEFF には一致しません。JavaScript の \\s とは含む文字が少し違います。'],
    asciiSpace: ['\\s', 'u 修飾子なしの \\s は半角の空白・タブ・改行（\\t \\n \\v \\f \\r と空白）だけです。JavaScript の \\s と違い、全角スペースや U+00A0 には一致しません。'],
    h: ['\\h', '\\h は横方向の空白（タブ・空白・U+00A0・全角スペースなど）、\\H はそれ以外の文字です。JavaScript にはないので、文字クラスに直します。'],
    v: ['\\v', '\\v は縦方向の空白（\\n・\\v・\\f・\\r・U+0085・U+2028・U+2029）、\\V はそれ以外の文字です。JavaScript の \\v は垂直タブ 1 文字だけなので、意味がまったく違います。'],
    R: ['\\R', '\\R は改行 1 つ（\\r\\n・\\n・\\r など）に一致し、\\r\\n を途中で分けません。JavaScript にはないので、同じ動きの書き方に直します。'],
    anchors: ['\\A \\z \\Z', '\\A は文字列の先頭、\\z は文字列の最後、\\Z は最後か最後の改行の直前です。JavaScript にはないので ^ や $ を使って書きます。'],
    quote: ['\\Q…\\E', '\\Q と \\E のあいだは、記号も文字どおりの意味になります。JavaScript にはないので、1 文字ずつエスケープします。'],
    posix: ['[[:…:]]', '[[:alpha:]] のような POSIX の文字クラスは JavaScript にありません。同じ文字の集まりに直します（u 修飾子つきでは Unicode の文字も含みます）。'],
    named: ['(?P<…>)', '(?P<名前>…) と (?\'名前\'…) は、JavaScript では (?<名前>…) と書きます。(?P=名前) や \\k{名前} は \\k<名前> です。'],
    xhex: ['\\x{…}', '\\x{3042} のような書き方は、JavaScript（u フラグつき）では \\u{3042} と書きます。'],
    octal: ['\\0 \\o{…}', '\\012 や \\o{…} のような 8 進数の書き方は、JavaScript（u フラグつき）では使えないので文字に直します。'],
    escapes: ['\\e \\a \\c', '\\e（ESC）・\\a（ベル）は JavaScript にないので、\\x1B・\\x07 に直します。'],
    gref: ['\\g{…}', '\\g{1}・\\g{-1} のような後方参照は、JavaScript では \\1 や \\k<名前> と書きます。'],
    x: ['x', 'x 修飾子では、式の中の空白と、# から行の終わりまでが無視されます（文字クラスの中と、\\ を付けた空白は除きます）。JavaScript にはないので取り除きます。'],
    U: ['U', 'U 修飾子では最短一致と最長一致が入れかわり、* や + が最短一致、*? や +? が最長一致になります。'],
    anchored: ['A \\G', 'A 修飾子（または先頭の \\G）では、前の一致の終わりからしか一致しません。JavaScript の y フラグにあたります。'],
    n: ['n', 'n 修飾子では、名前のない ( ) が番号を取りません（名前付きのグループだけが残ります）。'],
    inline: ['(?i)', '(?i) や (?-s) のような途中の指定は、それを囲むグループの終わりまで効きます。'],
    atomic: ['(?>…) *+', '(?>…) と *+ ++ ?+ {…}+ は、一度決めた一致を後戻りしません。JavaScript にはないので、先読みと後方参照 (?=(…))\\1 で同じ動きにします。このためグループの番号が JavaScript 側ではずれます。'],
    emptyIter: ['空の一致', 'この式は空の文字列にも一致します。preg_match_all と preg_replace は、空の一致の後に同じ位置で空でない一致をもう一度探しますが、JavaScript の matchAll と replace はすぐ次の文字へ進むので、一致の数が変わることがあります。'],
    emptyLoop: ['空のくり返し', 'くり返しの中身が空の文字列にも一致します（例：(a?)* や (\\w*)+）。PHP は空の回を 1 回だけ数えてくり返しをやめ、JavaScript は空の回を数えないので、一致する範囲やグループの値が変わることがあります。'],
    repeatCap: ['くり返しのグループ', 'くり返しの中のグループは、PHP では前の回で取った値が残り、JavaScript では回ごとに消えます（例：(?:(a)|b)+ に "ab" を当てると、PHP は 1 番が "a"、JavaScript は未一致）。'],
    unsetRef: ['後方参照', 'まだ一致していないグループへの後方参照は、PHP では失敗し、JavaScript では空の文字列として一致します。'],
    propI: ['\\p と i', '\\p{…} は、PHP では i 修飾子があっても大文字小文字を区別したままです。JavaScript では i フラグがあると同一視します。'],
    bytes: ['u なし', 'u 修飾子がないと、PHP は文字列を UTF-8 のバイトとして扱います。日本語は 1 文字が 3 バイトになり、. や [あ] がバイト単位で一致します。日本語を扱うなら u を付けます。'],
    scx: ['\\p{Han}', '\\p{Han} のような文字体系の名前は、PCRE2 10.40 以降では Script_Extensions で判定され、「・」なども含みます。JavaScript では \\p{scx=Han} と書きます。'],
    lookbehind: ['後読み', 'PHP の後読み (?<=…) (?<!…) は、選択肢ごとに長さが決まっていないとエラーになります。JavaScript は長さが変わってもかまいません。'],
    replace: ['置換', 'preg_replace の置換文字列では $1・\\1・${1} がグループ、$0 が一致全体です。JavaScript では $1・$<名前>、一致全体は $& です。'],
    // JavaScript の式を PHP に直すときの説明
    jsDot: ['.', '. は \\n・\\r・U+2028・U+2029 以外に一致します。PHP の . は \\r などにも一致するので、[^\\n\\r\\x{2028}\\x{2029}] に直します。'],
    jsDollar: ['$', 'm なしの $ は文字列の最後だけに一致します。PHP の $ は最後の改行の直前にも一致するので、D 修飾子を付けます。'],
    jsMultiline: ['m', 'm フラグの ^ と $ は \\r・U+2028・U+2029 も行の区切りにします。PHP の m は \\n だけを区切りにするので、後読みと先読みで書き直します。'],
    jsDigit: ['\\d', '\\d は 0〜9 だけです。PHP の u 修飾子つきでは全角数字にも一致するので、[0-9] に直します。'],
    jsWord: ['\\w \\b', '\\w と \\b は英数字と _ だけを扱います。PHP の u 修飾子つきでは、かなや漢字も含むので [A-Za-z0-9_] を使って書き直します。'],
    jsSpace: ['\\s', '\\s の文字の一覧は PHP と少し違います（JavaScript は U+FEFF を含み、U+0085 を含みません）。JavaScript と同じ一覧に直します。'],
    jsV: ['\\v', '\\v は垂直タブ 1 文字です。PHP の \\v は縦方向の空白すべてを表すので、\\x{0B} に直します。'],
    jsU: ['\\u', '\\u3042 や \\u{1F600} は、PHP では \\x{3042} と書きます。'],
    jsAny: ['[^]', '[^] はすべての文字に一致する JavaScript だけの書き方です。PHP では s 修飾子をつけた . で書きます。'],
    jsEmpty: ['[]', '[] はどの文字にも一致しない JavaScript だけの書き方です。PHP では (?!) と書きます。'],
    jsLookbehind: ['後読み', 'この後読みは長さが決まっていません。PHP（PCRE2 10.42）ではコンパイルエラーになります。'],
    jsNoU: ['u なし', 'u フラグがないと、JavaScript は文字を UTF-16 の単位で数えます（絵文字などは 2 単位）。PHP 側は u 修飾子つきで書き出すので、1 文字として扱います。'],
    jsSticky: ['y', 'y フラグは、PHP では A 修飾子にあたります。'],
    jsScript: ['\\p{Script=…}', '\\p{Script=Han} は、PHP では \\p{sc:Han} と書きます（PCRE2 10.40 以降）。'],
    jsPropI: ['\\p と i', 'JavaScript は i フラグがあると \\p{Lu} などでも大文字小文字を同一視しますが、PHP は区別したままです。この違いは書き換えでは直せません。'],
    jsName: ['グループ名', 'PHP（PCRE2 10.42）のグループ名は ASCII の英数字と _ だけで、32 文字までです。'],
    jsReplace: ['置換', 'JavaScript の置換文字列の $& は、PHP では $0 です。$` と $\' は PHP にないので、preg_replace_callback で書きます。'],
    jsCaseU: ['i（u なし）', 'u フラグなしの i は、K とケルビン記号（U+212A）や s と ſ を同じ文字とみなしません。PHP（u 修飾子つき）はみなすので、結果が変わることがあります。'],
    jsModifiers: ['(?i:…)', '(?i:…) のような途中の指定は、PHP でも同じ書き方で使えます。'],
  };
  function noteList(codes) { return Array.from(codes).filter((c) => NOTES[c]).map((c) => ({ code: c, token: NOTES[c][0], text: NOTES[c][1] })); }

  const UNSUP = {
    recursion: '再帰やサブルーチン呼び出し（(?R)・(?1)・(?&名前)・\\g<…>）は、JavaScript にないため再現できません。',
    conditional: '条件分岐 (?(…)…|…) は、JavaScript にないため再現できません。',
    branchReset: 'グループ番号を振り直す (?|…) は再現できません。',
    keep: '\\K（ここまでを一致から外す）は再現できません。',
    G: '\\G は式の先頭にあるときだけ再現できます（A 修飾子と同じ扱い）。',
    verb: '(*SKIP)・(*PRUNE) などの制御の指定は再現できません。',
    option: '先頭の (*UTF) や (*CRLF) などの指定は再現できません。修飾子で書いてください。',
    callout: 'コールアウト (?C…) は再現できません。',
    X: '\\X（書記素クラスタ）は再現できません。',
    C: '\\C（1 バイト）は再現できません。',
    dupRef: '同じ名前のグループが複数あるときの、名前での後方参照は再現できません。',
    complexClass: 'この文字クラスの組み合わせ（否定の中の否定）は再現できません。',
    bidi: 'Bidi_Class（\\p{bc:…}）は JavaScript にないため再現できません。',
    alpha: 'この (*…:…) の書き方は再現できません。',
    jsSetOps: 'v フラグの集合演算（-- や &&）、入れ子の文字クラス、\\q{…} は PHP に書き直せません。',
    jsStringProp: '文字列のプロパティ（\\p{RGI_Emoji} など）は PHP に書き直せません。',
    jsBeforeAfter: '置換文字列の $` と $\' は PHP の preg_replace にありません（preg_replace_callback を使います）。',
  };

  /* ---------- PHP の式（区切り文字と修飾子）を読む ---------- */
  const PHP_MODS = 'imnsxADSUXJu';
  function parsePhpPattern(input) {
    let s = String(input);
    let quoted = false;
    const t = s.trim();
    // '/…/u' のように PHP の単一引用符ごと貼られたら、文字列として読む
    if (t.length >= 2 && t[0] === "'" && t[t.length - 1] === "'") {
      let out = '';
      const body = t.slice(1, -1);
      for (let i = 0; i < body.length; i++) {
        if (body[i] === '\\' && (body[i + 1] === '\\' || body[i + 1] === "'")) { out += body[i + 1]; i++; } else out += body[i];
      }
      s = out;
      quoted = true;
    }
    let i = 0;
    while (i < s.length && /[\t\n\v\f\r ]/.test(s[i])) i++;
    if (i >= s.length) return { error: { msg: '式が空です。区切り文字で囲んで書きます（例：/abc/u）', en: 'Empty regular expression' } };
    const open = s[i];
    if (/[0-9A-Za-z\\\0]/.test(open)) return { error: { msg: '区切り文字に英数字と \\ は使えません。/abc/ や #abc# のように書きます', en: 'Delimiter must not be alphanumeric, backslash, or NUL' } };
    const pairs = { '(': ')', '[': ']', '{': '}', '<': '>' };
    const close = pairs[open] || open;
    let j = i + 1;
    let depth = 1;
    for (; j < s.length; j++) {
      if (s[j] === '\\' && j + 1 < s.length) { j++; continue; }
      if (s[j] === close && (close === open || --depth <= 0)) break;
      if (close !== open && s[j] === open) depth++;
    }
    if (j >= s.length) return { error: { msg: '終わりの区切り文字「' + close + '」がありません', en: "No ending delimiter '" + close + "' found" } };
    const body = s.slice(i + 1, j);
    const modStr = s.slice(j + 1);
    const mods = {};
    for (const m of modStr) {
      if (m === ' ' || m === '\n' || m === '\r') continue;
      if (m === 'e') return { error: { msg: 'e 修飾子は PHP 7 でなくなりました。preg_replace_callback を使います', en: 'The /e modifier is no longer supported' } };
      if (m === 'r') return { error: { msg: 'r 修飾子は PHP 8.4 からです。このチェッカーは PHP 8.3 に合わせているため使えません', en: "Unknown modifier 'r'" } };
      if (!PHP_MODS.includes(m)) return { error: { msg: '修飾子「' + m + '」は PHP にありません（使えるのは i m s x u U D A n J など）', en: "Unknown modifier '" + m + "'" } };
      mods[m] = true;
    }
    return { body, open, close, mods, modStr: modStr.replace(/[\s]/g, ''), quoted };
  }

  /* ---------- PCRE の式を部品の木に分ける ----------
     node: seq / alt / char / class / any / assert / group / quant / backref / fail */
  const STOP = { stop: true };
  function parsePcre(units, opt) {
    const n = units.length;
    const ucp = opt.ucp, bytes = opt.bytes, utf = !bytes;
    const D = !!opt.mods.D;
    let pos = 0;
    let st = { i: !!opt.mods.i, m: !!opt.mods.m, s: !!opt.mods.s, x: !!opt.mods.x, xx: false, U: !!opt.mods.U, n: !!opt.mods.n, J: !!opt.mods.J };
    let capCount = 0;
    const names = {}, groupNames = {}, refs = [];
    const notes = new Set();
    const unsupported = [];
    let error = null;
    let leadingG = false;
    if (opt.mods.x) notes.add('x');
    if (opt.mods.U) notes.add('U');
    if (opt.mods.n) notes.add('n');
    if (opt.mods.A) notes.add('anchored');
    if (bytes) notes.add('bytes');

    const at = (k) => { const p = pos + (k || 0); return p < n ? String.fromCodePoint(units[p]) : ''; };
    const text = (a, b) => units.slice(a, b).map((c) => String.fromCodePoint(c)).join('');
    const fail = (msg, en) => { error = { msg, en, at: pos }; throw STOP; };
    const unsup = (code, a) => { unsupported.push({ code, token: text(a, Math.min(n, Math.max(pos, a + 1))), text: UNSUP[code] }); throw STOP; };
    const XSPACE = utf ? [9, 10, 11, 12, 13, 32, 0x85, 0x200E, 0x200F, 0x2028, 0x2029] : [9, 10, 11, 12, 13, 32];

    function skipX() {
      if (!st.x) return;
      for (;;) {
        if (pos < n && XSPACE.includes(units[pos])) { pos++; continue; }
        if (at() === '#') { while (pos < n && units[pos] !== 10) pos++; continue; }
        break;
      }
    }
    const charNode = (c) => ({ t: 'char', cp: c, ci: st.i });
    const classNode = (items, neg, src) => ({ t: 'class', neg: !!neg, items, ci: st.i, src });

    function parseAlt() {
      const alts = [parseSeq()];
      while (at() === '|') { pos++; alts.push(parseSeq()); }
      return { t: 'alt', alts };
    }

    function parseSeq() {
      const items = [];
      let fresh = false;
      let quoting = false;
      for (;;) {
        if (quoting) {
          if (pos >= n) break;
          if (at() === '\\' && at(1) === 'E') { pos += 2; quoting = false; continue; }
          items.push(charNode(units[pos++]));
          fresh = true;
          continue;
        }
        skipX();
        if (pos >= n) break;
        const c = at();
        if (c === '|' || c === ')') break;
        const q = parseQuant();
        if (q) {
          const last = items[items.length - 1];
          if (!last || !fresh || !quantifiable(last)) { pos = q.start; fail('くり返しの記号の前に、くり返せるものがありません', 'quantifier does not follow a repeatable item'); }
          items[items.length - 1] = { t: 'quant', body: last, min: q.min, max: q.max, mode: q.mode };
          fresh = false;
          continue;
        }
        if (c === '\\' && at(1) === 'Q') { pos += 2; quoting = true; notes.add('quote'); continue; }
        if (c === '\\' && at(1) === 'E') { pos += 2; continue; }
        const atom = parseAtom();
        if (atom === null) { fresh = false; continue; }
        if (atom.t === 'comment') continue;
        if (atom.t === 'assert' && atom.kind === 'G') {
          if (items.length === 0 && depth === 0 && opt.top && opt.top.single) { leadingG = true; fresh = false; continue; }
          unsup('G', pos - 2);
        }
        items.push(atom);
        fresh = true;
      }
      return { t: 'seq', items };
    }

    function quantifiable(node) { return node.t !== 'assert'; }

    function parseQuant() {
      const start = pos;
      const c = at();
      let min, max;
      if (c === '*') { min = 0; max = Infinity; pos++; }
      else if (c === '+') { min = 1; max = Infinity; pos++; }
      else if (c === '?') { min = 0; max = 1; pos++; }
      else if (c === '{') {
        let j = pos + 1, a = '', b = null;
        while (j < n && isDigit(String.fromCodePoint(units[j]))) a += String.fromCodePoint(units[j++]);
        if (!a) return null;
        if (j < n && units[j] === 0x2C) {
          j++; b = '';
          while (j < n && isDigit(String.fromCodePoint(units[j]))) b += String.fromCodePoint(units[j++]);
        }
        if (j >= n || units[j] !== 0x7D) return null;
        min = Number(a); max = b === null ? min : (b === '' ? Infinity : Number(b));
        if (min > 65535 || (max !== Infinity && max > 65535)) fail('{} の数が大きすぎます（65535 まで）', 'number too big in {} quantifier');
        if (max < min) fail('{} の数の順序が逆です', 'numbers out of order in {} quantifier');
        pos = j + 1;
      } else return null;
      skipX();
      let mode = st.U ? 'lazy' : 'greedy';
      if (at() === '+') { mode = 'possessive'; pos++; notes.add('atomic'); }
      else if (at() === '?') { mode = st.U ? 'greedy' : 'lazy'; pos++; }
      return { start, min, max, mode };
    }

    function parseAtom() {
      const c = at();
      if (c === '(') return parseGroup();
      if (c === '[') return parseClass();
      if (c === '.') {
        pos++;
        if (st.s) return { t: 'any' };
        notes.add('dot');
        return classNode([cpI(10)], true, '.');
      }
      if (c === '^') { pos++; if (st.m) { notes.add('multiline'); return { t: 'assert', kind: 'lineStartP' }; } return { t: 'assert', kind: 'start' }; }
      if (c === '$') {
        pos++;
        if (st.m) { notes.add('multiline'); return { t: 'assert', kind: 'lineEndP' }; }
        if (D) return { t: 'assert', kind: 'end' };
        notes.add('dollar');
        return { t: 'assert', kind: 'endNl' };
      }
      if (c === '\\') {
        const e = readEscape(false);
        if (e.kind === 'char') return charNode(e.cp);
        if (e.kind === 'set') return classNode([e.item], false, e.src);
        return e.node;
      }
      return charNode(units[pos++]);
    }

    function readName(term) {
      const a = pos;
      if (!/^[A-Za-z_]$/.test(at())) fail('グループの名前がありません（英字か _ で始めます）', 'subpattern name expected');
      while (/^[A-Za-z0-9_]$/.test(at())) pos++;
      if (pos - a > 32) fail('グループの名前が長すぎます（32 文字まで）', 'subpattern name is too long');
      const name = text(a, pos);
      if (term) { if (at() !== term) fail('グループの名前の終わりがありません', 'syntax error in subpattern name (missing terminator?)'); pos++; }
      return name;
    }

    function backref(nNum, name, a, rel) {
      const node = { t: 'backref', n: nNum, name, ci: st.i, p: a };
      refs.push(node);
      if (rel) notes.add('gref');
      return node;
    }

    function readEscape(inClass) {
      const a = pos;
      pos++;
      if (pos >= n) fail('式が \\ で終わっています', '\\ at end of pattern');
      const c = at();
      const u = units[pos];
      if (!isAlnum(c)) { pos++; return { kind: 'char', cp: u }; }
      pos++;
      const ch = (cp) => ({ kind: 'char', cp });
      const setOf = (item, src) => ({ kind: 'set', item, src });
      const nodeOf = (node) => ({ kind: 'node', node });
      const noClass = () => { if (inClass) { pos = a; fail('\\' + c + ' は文字クラスの中では使えません', 'escape sequence is invalid in character class'); } };
      switch (c) {
        case 'a': notes.add('escapes'); return ch(7);
        case 'e': notes.add('escapes'); return ch(0x1B);
        case 'f': return ch(12);
        case 'n': return ch(10);
        case 'r': return ch(13);
        case 't': return ch(9);
        case '0': {
          let v = 0, k = 0;
          while (k < 2 && /^[0-7]$/.test(at())) { v = v * 8 + Number(at()); pos++; k++; }
          if (k) notes.add('octal');
          return ch(v);
        }
        case 'o': {
          if (at() !== '{') fail('\\o の後ろに { がありません', 'missing opening brace after \\o');
          pos++;
          let v = '';
          while (/^[0-7]$/.test(at())) { v += at(); pos++; }
          if (!v || at() !== '}') fail('\\o{…} の中は 8 進数で書きます', 'non-octal character in \\o{} (closing brace missing?)');
          pos++;
          notes.add('octal');
          return ch(checkCp(parseInt(v, 8)));
        }
        case 'x': {
          if (at() === '{') {
            pos++;
            let v = '';
            while (isHex(at())) { v += at(); pos++; }
            if (!v || at() !== '}') fail('\\x{…} の中は 16 進数で書きます', 'non-hex character in \\x{} (closing brace missing?)');
            pos++;
            notes.add('xhex');
            return ch(checkCp(parseInt(v, 16)));
          }
          let v = '';
          while (v.length < 2 && isHex(at())) { v += at(); pos++; }
          return ch(v ? parseInt(v, 16) : 0);
        }
        case 'c': {
          const d = at();
          if (!d) fail('\\c の後ろに文字がありません', '\\c at end of pattern');
          const dc = d.codePointAt(0);
          if (dc < 32 || dc > 126) fail('\\c の後ろは ASCII の文字にします', '\\c must be followed by a printable ASCII character');
          pos++;
          notes.add('escapes');
          return ch(d.toUpperCase().codePointAt(0) ^ 0x40);
        }
        case 'd': case 'D': case 'w': case 'W': case 's': case 'S': {
          const lower = c.toLowerCase();
          const neg = c !== lower;
          if (ucp) notes.add(lower === 'd' ? 'ucpDigit' : lower === 'w' ? 'ucpWord' : 'ucpSpace');
          else if (lower === 's') notes.add('asciiSpace');
          const name = (lower === 'd' ? 'digit' : lower === 'w' ? 'word' : 'space') + (ucp ? '-ucp' : '-ascii');
          return setOf(set(name, neg), '\\' + c);
        }
        case 'h': case 'H': notes.add('h'); return setOf(set(utf ? 'h-utf' : 'h-byte', c === 'H'), '\\' + c);
        case 'v': case 'V': notes.add('v'); return setOf(set(utf ? 'v-utf' : 'v-byte', c === 'V'), '\\' + c);
        case 'p': case 'P': return setOf(readProp(c === 'P', a), text(a, pos));
        case 'N': {
          if (at() === '{' && at(1) === 'U') {
            const m = /^\{U\+([0-9A-Fa-f]+)\}/.exec(text(pos, Math.min(n, pos + 12)));
            if (!m || bytes) fail('\\N{U+…} は u 修飾子つきのときだけ使えます', '\\N{U+dddd} is supported only in Unicode (UTF) mode');
            pos += m[0].length;
            notes.add('xhex');
            return ch(checkCp(parseInt(m[1], 16)));
          }
          noClass();
          return setOf(sub('nl', [cpI(10)], true), '\\N');
        }
        case 'R': {
          noClass();
          notes.add('R');
          const nl = [cpI(10), cpI(11), cpI(12), cpI(13), cpI(0x85)];
          if (utf) nl.push(cpI(0x2028), cpI(0x2029));
          const crlf = { t: 'seq', items: [{ t: 'char', cp: 13, ci: false }, { t: 'char', cp: 10, ci: false }] };
          return nodeOf({ t: 'group', kind: 'atomic', body: { t: 'alt', alts: [crlf, { t: 'seq', items: [{ t: 'class', neg: false, items: nl, ci: false }] }] }, src: '\\R' });
        }
        case 'X': noClass(); unsup('X', a); break;
        case 'C': noClass(); unsup('C', a); break;
        case 'b':
          if (inClass) return ch(8);
          if (ucp) notes.add('ucpWord');
          return nodeOf({ t: 'assert', kind: 'wordB', word: ucp ? 'ucp' : 'ascii' });
        case 'B':
          noClass();
          if (ucp) notes.add('ucpWord');
          return nodeOf({ t: 'assert', kind: 'nonWordB', word: ucp ? 'ucp' : 'ascii' });
        case 'A': noClass(); notes.add('anchors'); return nodeOf({ t: 'assert', kind: 'start' });
        case 'z': noClass(); notes.add('anchors'); return nodeOf({ t: 'assert', kind: 'end' });
        case 'Z': noClass(); notes.add('anchors'); return nodeOf({ t: 'assert', kind: 'endNl' });
        case 'G': noClass(); notes.add('anchored'); return nodeOf({ t: 'assert', kind: 'G' });
        case 'K': noClass(); unsup('keep', a); break;
        case 'g': {
          noClass();
          if (at() === '<' || at() === "'") unsup('recursion', a);
          let m = /^\{(-|\+)?(\d+)\}/.exec(text(pos, Math.min(n, pos + 12))) || /^(-|\+)?(\d+)/.exec(text(pos, Math.min(n, pos + 12)));
          if (m) {
            pos += m[0].length;
            let num = Number(m[2]);
            if (m[1] === '-') num = capCount - num + 1;
            else if (m[1] === '+') num = capCount + num;
            if (num < 1) fail('参照しているグループがありません', 'reference to non-existent subpattern');
            return nodeOf(backref(num, null, a, true));
          }
          if (at() === '{') { pos++; const name = readName('}'); return nodeOf(backref(null, name, a, true)); }
          fail('\\g の後ろが正しくありません', 'a numbered reference must not be zero');
          break;
        }
        case 'k': {
          noClass();
          const o = at();
          const term = o === '<' ? '>' : o === "'" ? "'" : o === '{' ? '}' : null;
          if (!term) fail('\\k の後ろに <名前> がありません', '\\k is not followed by a braced, angle-bracketed, or quoted name');
          pos++;
          notes.add('named');
          return nodeOf(backref(null, readName(term), a, false));
        }
        case 'u': case 'U': case 'l': case 'L':
          pos = a; fail('\\' + c + ' は PCRE2 では使えません（\\x{…} で書きます）', 'PCRE2 does not support \\F, \\L, \\l, \\N{name}, \\U, or \\u');
          break;
        default:
          if (isDigit(c)) {
            if (inClass) {
              pos--;
              if (c === '8' || c === '9') { pos++; return ch(u); }
              let v = 0, k = 0;
              while (k < 3 && /^[0-7]$/.test(at())) { v = v * 8 + Number(at()); pos++; k++; }
              notes.add('octal');
              return ch(checkOctal(v));
            }
            let j = pos - 1, ds = '';
            while (j < n && isDigit(String.fromCodePoint(units[j]))) ds += String.fromCodePoint(units[j++]);
            const num = Number(ds);
            if (num < 10 || ds[0] === '8' || ds[0] === '9' || num <= opt.groupTotal) {
              pos = j;
              return nodeOf(backref(num, null, a, false));
            }
            pos--;
            let v = 0, k = 0;
            while (k < 3 && /^[0-7]$/.test(at())) { v = v * 8 + Number(at()); pos++; k++; }
            notes.add('octal');
            return ch(checkOctal(v));
          }
          pos = a; fail('\\' + c + ' という書き方は PCRE2 にありません', 'unrecognized character follows \\');
      }
      return null;
    }

    function checkCp(v) {
      if (bytes && v > 0xFF) fail('u 修飾子なしでは 0xFF より大きい文字は書けません', 'character code point value in \\x{} or \\o{} is too large');
      if (v > 0x10FFFF) fail('文字の番号が大きすぎます', 'character code point value in \\x{} or \\o{} is too large');
      if (utf && v >= 0xD800 && v <= 0xDFFF) fail('サロゲート（U+D800〜U+DFFF）は書けません', 'disallowed Unicode code point (>= 0xd800 && <= 0xdfff)');
      return v;
    }
    function checkOctal(v) {
      if (bytes && v > 0xFF) fail('u 修飾子なしでは \\377 より大きい 8 進数は書けません', 'octal value is greater than \\377 in 8-bit non-UTF mode');
      return v;
    }

    function readProp(neg, a) {
      let body;
      if (at() === '{') {
        const j = units.indexOf(0x7D, pos);
        if (j < 0) fail('\\p{ の閉じ括弧がありません', 'malformed \\P or \\p sequence');
        body = text(pos + 1, j);
        pos = j + 1;
      } else {
        if (!at()) fail('\\p の後ろがありません', 'malformed \\P or \\p sequence');
        body = at();
        pos++;
      }
      if (body[0] === '^') { neg = !neg; body = body.slice(1); }
      const bad = () => fail('\\p{' + body + '} という文字の種類は PCRE2 にありません', 'unknown property after \\P or \\p');
      const key = body.toLowerCase().replace(/[\s_-]/g, '');
      if (GC_LOOSE[key] || body === 'L&') return pr('gc', GC_LOOSE[key] || 'LC', neg);
      if (key === 'any') return sub('any', SETS.any, neg);
      if (key === 'xan') return sub('xan', [pr('gc', 'L'), pr('gc', 'N')], neg);
      if (key === 'xps' || key === 'xsp') return sub('space-ucp', SETS['space-ucp'], neg);
      if (key === 'xwd') return sub('word-ucp', SETS['word-ucp'], neg);
      if (key === 'xuc') return sub('xuc', SETS.xuc, neg);
      const m = /^\s*(sc|script|scx|scriptextensions|bc|bidiclass)\s*[:=]\s*(.+)$/i.exec(body);
      if (m) {
        const k = m[1].toLowerCase();
        if (k === 'bc' || k === 'bidiclass') unsup('bidi', a);
        const kind = k === 'sc' || k === 'script' ? 'sc' : 'scx';
        const name = canonicalName(m[2].trim(), kind + '=');
        if (!name) bad();
        return pr(kind, name, neg);
      }
      if (Object.prototype.hasOwnProperty.call(GC_LONG, body) || /^(general_?category|gc)\s*[:=]/i.test(body)) bad();
      const sc = canonicalName(body, 'scx=');
      if (sc) { notes.add('scx'); return pr('scx', sc, neg); }
      const bin = canonicalName(body, '');
      if (bin && !GC_LONG[bin] && !GC_SHORT.includes(bin) && bin !== 'Any') return pr('bin', bin, neg);
      bad();
      return null;
    }

    function parseClass() {
      const a = pos;
      const rest = text(pos, Math.min(n, pos + 7));
      if (rest === '[[:<:]]' || rest === '[[:>:]]') {
        pos += 7;
        notes.add('posix');
        return { t: 'assert', kind: rest[3] === '<' ? 'wordStart' : 'wordEnd', word: ucp ? 'ucp' : 'ascii' };
      }
      if (/^\[[:.=]/.test(rest) && /^\[([:.=])\^?[A-Za-z]*\1\]/.test(text(pos, Math.min(n, pos + 12)))) {
        fail('[:alpha:] のような書き方は、[[:alpha:]] のように文字クラスの中に書きます', 'POSIX named classes are supported only within a class');
      }
      pos++;
      let neg = false;
      if (at() === '^') { neg = true; pos++; }
      const items = [];
      let first = true, quoting = false;
      const readItem = () => {
        if (at() === '\\') return readEscape(true);
        return { kind: 'char', cp: units[pos++] };
      };
      for (;;) {
        if (pos >= n) { pos = a; fail('文字クラスの終わりの ] がありません', 'missing terminating ] for character class'); }
        const c = at();
        if (quoting) {
          if (c === '\\' && at(1) === 'E') { pos += 2; quoting = false; continue; }
          items.push(cpI(units[pos++]));
          first = false;
          continue;
        }
        if (c === ']' && !first) { pos++; break; }
        first = false;
        if (st.xx && (c === ' ' || c === '\t')) { pos++; continue; }
        if (c === '\\' && at(1) === 'Q') { pos += 2; quoting = true; notes.add('quote'); continue; }
        if (c === '\\' && at(1) === 'E') { pos += 2; continue; }
        if (c === '[') {
          const pm = /^\[([:.=])(\^?)([A-Za-z]*)\1\]/.exec(text(pos, Math.min(n, pos + 14)));
          if (pm) {
            if (pm[1] !== ':') fail('[.….] や [=…=] は PCRE2 では使えません', 'POSIX collating elements are not supported');
            if (!POSIX_ASCII[pm[3]]) fail('[:' + pm[3] + ':] という POSIX クラスはありません', 'unknown POSIX class name');
            pos += pm[0].length;
            notes.add('posix');
            const its = ucp ? posixUcp(pm[3]) : POSIX_ASCII[pm[3]];
            items.push(sub('posix-' + pm[3], its, pm[2] === '^'));
            if (at() === '-' && at(1) !== ']') fail('文字クラスの範囲が正しくありません', 'invalid range in character class');
            continue;
          }
        }
        const item = readItem();
        if (item.kind === 'char' && at() === '-' && at(1) !== ']' && pos + 1 < n) {
          const save = pos;
          pos++;
          if (at() === '[' && /^\[:\^?[A-Za-z]*:\]/.test(text(pos, Math.min(n, pos + 14)))) fail('文字クラスの範囲が正しくありません', 'invalid range in character class');
          if (at() === '\\' && (at(1) === 'Q' || at(1) === 'E')) { pos = save; items.push(cpI(item.cp)); continue; }
          const right = readItem();
          if (right.kind !== 'char') fail('文字クラスの範囲が正しくありません', 'invalid range in character class');
          if (right.cp < item.cp) fail('文字クラスの範囲の順序が逆です', 'range out of order in character class');
          items.push(rg(item.cp, right.cp));
          continue;
        }
        if (item.kind === 'set' && at() === '-' && at(1) !== ']') fail('文字クラスの範囲が正しくありません', 'invalid range in character class');
        items.push(item.kind === 'char' ? cpI(item.cp) : item.item);
      }
      return { t: 'class', neg, items, ci: st.i, p: a };
    }

    function parseGroup() {
      const a = pos;
      pos++;
      if (at() === '*') return parseVerb(a);
      if (at() !== '?') return groupBody(st.n ? 'non' : 'cap', null, a);
      pos++;
      const c = at();
      switch (c) {
        case '#': {
          while (pos < n && at() !== ')') pos++;
          if (pos >= n) { pos = a; fail('(?# の後ろに ) がありません', 'missing ) after (?# comment'); }
          pos++;
          return { t: 'comment' };
        }
        case ':': pos++; return groupBody('non', null, a);
        case '|': unsup('branchReset', a); break;
        case '>': pos++; notes.add('atomic'); return groupBody('atomic', null, a);
        case '=': pos++; return groupBody('la', null, a);
        case '!': pos++; return groupBody('nla', null, a);
        case '<':
          if (at(1) === '=') { pos += 2; return groupBody('lb', null, a); }
          if (at(1) === '!') { pos += 2; return groupBody('nlb', null, a); }
          pos++;
          return groupBody('cap', readName('>'), a);
        case "'": pos++; notes.add('named'); return groupBody('cap', readName("'"), a);
        case 'P':
          if (at(1) === '<') { pos += 2; notes.add('named'); return groupBody('cap', readName('>'), a); }
          if (at(1) === '=') { pos += 2; notes.add('named'); return backref(null, readName(')'), a, false); }
          if (at(1) === '>') unsup('recursion', a);
          fail('(?P の後ろが正しくありません', 'unrecognized character after (?P');
          break;
        case 'R': case '&': unsup('recursion', a); break;
        case '(': unsup('conditional', a); break;
        case 'C': unsup('callout', a); break;
        default:
          if (isDigit(c) || ((c === '+' || c === '-') && isDigit(at(1)))) unsup('recursion', a);
          return parseOptions(a);
      }
      return null;
    }

    function parseOptions(a) {
      const next = Object.assign({}, st);
      let on = true;
      if (at() === '^') { next.i = next.m = next.n = next.s = next.x = next.xx = false; pos++; }
      for (;;) {
        const c = at();
        if (c === '-') { if (!on) fail('(? の後ろが正しくありません', 'unrecognized character after (? or (?-'); on = false; pos++; continue; }
        if ('imnsUJ'.includes(c) && c) { next[c] = on; pos++; continue; }
        if (c === 'x') {
          pos++;
          if (at() === 'x') { next.xx = on; pos++; } else if (!on) next.xx = false;
          next.x = on;
          continue;
        }
        if (c === ')') { pos++; notes.add('inline'); st = next; return null; }
        if (c === ':') {
          pos++;
          notes.add('inline');
          const saved = st;
          st = next;
          const body = parseAlt();
          if (at() !== ')') { pos = a; fail('閉じ括弧 ) が足りません', 'missing closing parenthesis'); }
          pos++;
          st = saved;
          return { t: 'group', kind: 'non', body, p: a };
        }
        fail('(? の後ろの「' + c + '」が正しくありません', 'unrecognized character after (? or (?-');
      }
    }

    const ALPHA = { pla: 'la', positive_lookahead: 'la', nla: 'nla', negative_lookahead: 'nla', plb: 'lb', positive_lookbehind: 'lb', nlb: 'nlb', negative_lookbehind: 'nlb', atomic: 'atomic' };
    function parseVerb(a) {
      pos++;
      const s = pos;
      while (/^[A-Za-z_]$/.test(at())) pos++;
      const name = text(s, pos);
      if (at() === ':' && ALPHA[name]) { pos++; if (ALPHA[name] === 'atomic') notes.add('atomic'); return groupBody(ALPHA[name], null, a); }
      if (at() === ')' && (name === 'FAIL' || name === 'F')) { pos++; return { t: 'fail' }; }
      if (at() === ':' && /^[a-z_]+$/.test(name)) unsup('alpha', a);
      if (/^(UTF|UCP|CR|LF|CRLF|ANYCRLF|ANY|NUL|BSR_ANYCRLF|BSR_UNICODE|NOTEMPTY|NOTEMPTY_ATSTART|NO_AUTO_POSSESS|NO_DOTSTAR_ANCHOR|NO_JIT|NO_START_OPT|LIMIT_[A-Z]+)$/.test(name)) unsup('option', a);
      if (/^(ACCEPT|COMMIT|PRUNE|SKIP|THEN|MARK)?$/.test(name)) unsup('verb', a);
      fail('(*' + name + ') という指定はありません', '(*VERB) not recognized or malformed');
      return null;
    }

    function groupBody(kind, name, a) {
      const saved = st;
      st = Object.assign({}, st);
      let num = null;
      if (kind === 'cap') {
        num = ++capCount;
        if (name !== null) {
          if (names[name] && !st.J && !opt.mods.J) { pos -= 1; fail('同じ名前のグループが 2 つあります（J 修飾子なし）', 'two named subpatterns have the same name (PCRE2_DUPNAMES not set)'); }
          (names[name] = names[name] || []).push(num);
          groupNames[num] = name;
        }
      }
      depth++;
      const body = parseAlt();
      depth--;
      if (at() !== ')') { pos = a; fail('閉じ括弧 ) が足りません', 'missing closing parenthesis'); }
      pos++;
      st = saved;
      const node = { t: 'group', kind, n: num, name, body, p: a, e: pos };
      if (kind === 'lb' || kind === 'nlb') {
        notes.add('lookbehind');
        for (const alt of body.alts) if (fixedLen(alt) < 0) { pos = a; fail('後読みの長さが決まっていません', 'lookbehind assertion is not fixed length'); }
      }
      return node;
    }
    let depth = 0;

    let ast = null;
    try {
      ast = parseAlt();
      if (pos < n) fail('閉じ括弧 ) が多すぎます', 'unmatched closing parenthesis');
      for (const r of refs) {
        if (r.name !== null && r.name !== undefined) {
          const list = names[r.name];
          if (!list) { pos = r.p; fail('名前「' + r.name + '」のグループがありません', 'reference to non-existent subpattern'); }
          if (list.length > 1) { pos = r.p; unsup('dupRef', r.p); }
          r.n = list[0];
        }
        if (r.n > capCount && !opt.countOnly) { pos = r.p; fail(r.n + ' 番のグループがありません', 'reference to non-existent subpattern'); }
      }
    } catch (e) {
      if (e !== STOP) throw e;
    }
    return { ast, capCount, names, groupNames, refs, notes, unsupported, error, leadingG, units };
  }

  // 後読みの中の長さ（決まらなければ -1）
  function fixedLen(node) {
    switch (node.t) {
      case 'char': case 'class': case 'any': return 1;
      case 'assert': case 'fail': return 0;
      case 'seq': { let s = 0; for (const it of node.items) { const l = fixedLen(it); if (l < 0) return -1; s += l; } return s; }
      case 'alt': { let l = null; for (const a of node.alts) { const x = fixedLen(a); if (x < 0 || (l !== null && x !== l)) return -1; l = x; } return l || 0; }
      case 'group': return node.kind === 'la' || node.kind === 'nla' || node.kind === 'lb' || node.kind === 'nlb' ? 0 : fixedLen(node.body);
      case 'quant': { if (node.min !== node.max) return -1; const l = fixedLen(node.body); return l < 0 ? -1 : l * node.min; }
      default: return -1;
    }
  }

  /* ---------- 木を調べる（空の一致・くり返しのグループ・未一致の後方参照） ---------- */
  function canBeEmpty(node) {
    switch (node.t) {
      case 'char': case 'class': case 'any': case 'fail': return false;
      case 'assert': return true;
      case 'backref': return true;
      case 'seq': return node.items.every(canBeEmpty);
      case 'alt': return node.alts.some(canBeEmpty);
      case 'group': return node.kind === 'la' || node.kind === 'nla' || node.kind === 'lb' || node.kind === 'nlb' ? true : canBeEmpty(node.body);
      case 'quant': return node.min === 0 || canBeEmpty(node.body);
      default: return true;
    }
  }
  function hasCapture(node) {
    if (node.t === 'group') return node.kind === 'cap' || hasCapture(node.body);
    if (node.t === 'seq') return node.items.some(hasCapture);
    if (node.t === 'alt') return node.alts.some(hasCapture);
    if (node.t === 'quant') return hasCapture(node.body);
    return false;
  }

  // くり返しの中で、回によっては通らないグループ（PHP と JavaScript で値が変わりうる）と、未一致かもしれないグループへの参照
  function analyzeTree(ast) {
    const repeatCaps = new Set();
    const optionalCaps = new Set();
    const possCaps = new Set();
    const groupEnd = {};
    (function scan(node, inRep, optInRep, optional) {
      if (node.t === 'seq') node.items.forEach((x) => scan(x, inRep, optInRep, optional));
      else if (node.t === 'alt') {
        const multi = node.alts.length > 1;
        node.alts.forEach((x) => scan(x, inRep, optInRep || (inRep && multi), optional || multi));
      } else if (node.t === 'group') {
        if (node.kind === 'cap') { if (inRep && optInRep) repeatCaps.add(node.n); if (optional) optionalCaps.add(node.n); groupEnd[node.n] = node.e; }
        scan(node.body, inRep, optInRep, optional || node.kind === 'nla' || node.kind === 'nlb');
      } else if (node.t === 'quant') {
        if (node.mode === 'possessive') (function mark(x) { if (x.t === 'group' && x.kind === 'cap') possCaps.add(x.n); ['items', 'alts'].forEach((k) => x[k] && x[k].forEach(mark)); if (x.body) mark(x.body); })(node.body);
        scan(node.body, inRep || node.max > 1, optInRep || (inRep && node.min === 0), optional || node.min === 0);
      }
    })(ast, false, false, false);
    const refs = [];
    (function scanRefs(node) {
      if (node.t === 'seq') node.items.forEach(scanRefs);
      else if (node.t === 'alt') node.alts.forEach(scanRefs);
      else if (node.t === 'group' || node.t === 'quant') scanRefs(node.body);
      else if (node.t === 'backref') {
        const end = groupEnd[node.n];
        refs.push({ n: node.n, forward: end === undefined || node.p < end, optional: optionalCaps.has(node.n) || repeatCaps.has(node.n) });
      }
    })(ast);
    let emptyLoop = false;
    (function scanLoops(node) {
      if (node.t === 'quant' && node.max > node.min && canBeEmpty(node.body)) emptyLoop = true;
      if (node.t === 'seq') node.items.forEach(scanLoops);
      else if (node.t === 'alt') node.alts.forEach(scanLoops);
      else if (node.t === 'group' || node.t === 'quant') scanLoops(node.body);
    })(ast);
    return { repeatCaps, possCaps, emptyLoop, refs, unsure: refs.some((r) => r.forward || r.optional), forwardRef: refs.some((r) => r.forward), empty: canBeEmpty(ast) };
  }

  /* ---------- 文字クラスを組み立てる（JavaScript と PCRE で共通） ---------- */
  const COMPLEX = { complex: true };
  function flatten(items, R, out) {
    for (const it of items) {
      if (it.k === 'cp') out.frags.push(R.cp(it.cp));
      else if (it.k === 'range') out.frags.push(R.range(it.a, it.b));
      else if (it.k === 'prop') out.frags.push(R.prop(it, it.neg));
      else if (it.k === 'sub') {
        if (!it.neg) { const nat = R.nativePos(it.name); if (nat) out.frags.push(nat); else flatten(it.items, R, out); continue; }
        const nat = R.nativeNeg(it.name);
        if (nat) { out.frags.push(nat); continue; }
        if (it.items.length === 1 && it.items[0].k === 'prop') { out.frags.push(R.prop(it.items[0], !it.items[0].neg)); continue; }
        out.comps.push(plainBody(it.items, R));
      } else if (it.k === 'diff') {
        const b = plainBody(it.base, R), m = plainBody(it.minus, R);
        if (!it.neg) out.diffs.push([b, m]); else { out.comps.push(b); out.frags.push(m); }
      }
    }
  }
  function plainBody(items, R) {
    const inner = { frags: [], comps: [], diffs: [] };
    flatten(items, R, inner);
    if (inner.comps.length || inner.diffs.length) throw COMPLEX;
    return inner.frags.join('');
  }
  function renderClass(neg, items, R) {
    while (!neg && items.length === 1 && items[0].k === 'sub' && !items[0].neg && !R.nativePos(items[0].name)) items = items[0].items;
    if (!neg && items.length === 1) {
      const it = items[0];
      if (it.k === 'prop') return R.prop(it, it.neg);
      if (it.k === 'sub') { const nat = it.neg ? R.nativeNeg(it.name) : R.nativePos(it.name); if (nat) return nat; }
    }
    const parts = { frags: [], comps: [], diffs: [] };
    flatten(items, R, parts);
    const F = parts.frags.join('');
    if (!parts.comps.length && !parts.diffs.length) {
      if (!F) return neg ? R.any : '(?!)';
      return '[' + (neg ? '^' : '') + F + ']';
    }
    if (!neg) {
      const alts = [];
      if (F) alts.push('[' + F + ']');
      parts.comps.forEach((c) => alts.push('[^' + c + ']'));
      parts.diffs.forEach(([b, m]) => alts.push('(?![' + m + '])[' + b + ']'));
      return '(?:' + alts.join('|') + ')';
    }
    let s = F ? '(?![' + F + '])' : '';
    parts.comps.forEach((c) => { s += '(?=[' + c + '])'; });
    parts.diffs.forEach(([b, m]) => { s += '(?=[^' + b + ']|[' + m + '])'; });
    return '(?:' + s + R.any + ')';
  }

  // 大文字小文字を区別しない文字クラスを、区別する文字クラスに広げる（(?i:…) が使えないとき）
  function foldItems(items, bytes, ctx) {
    const out = [];
    for (const it of items) {
      if (it.k === 'cp') { caseVariants(it.cp, bytes).forEach((c) => out.push(cpI(c))); continue; }
      if (it.k === 'range') {
        out.push(it);
        if (!rangeHasCase(it.a, it.b, bytes)) continue;
        if (bytes || it.b < 0x80) {
          const a = Math.max(it.a, 0x41), b = Math.min(it.b, 0x5A);
          if (a <= b) out.push(rg(a + 32, b + 32));
          const c = Math.max(it.a, 0x61), d = Math.min(it.b, 0x7A);
          if (c <= d) out.push(rg(c - 32, d - 32));
          if (!bytes && (it.a <= 0x6B && it.b >= 0x4B) && ((it.a <= 0x4B && it.b >= 0x4B) || (it.a <= 0x6B && it.b >= 0x6B))) out.push(cpI(0x212A));
          if (!bytes && ((it.a <= 0x53 && it.b >= 0x53) || (it.a <= 0x73 && it.b >= 0x73))) out.push(cpI(0x17F));
          continue;
        }
        if (it.b - it.a > 30000) { ctx.approx.add('approxCase'); continue; }
        const extra = new Set();
        for (let c = it.a; c <= it.b; c++) for (const v of caseVariants(c, false)) if (v < it.a || v > it.b) extra.add(v);
        extra.forEach((c) => out.push(cpI(c)));
        continue;
      }
      if (it.k === 'sub' && !CASE_CLOSED.has(it.name)) { out.push(sub(it.name, foldItems(it.items, bytes, ctx), it.neg)); continue; }
      out.push(it);
    }
    return out;
  }

  // 大文字小文字に関わる部品か（'ci' 区別しない / 'cs' 区別する / 'mixed' / 'none'）
  function atomCase(node, bytes) {
    if (node.t === 'char') return hasCase(node.cp, bytes) ? (node.ci ? 'ci' : 'cs') : 'none';
    if (node.t === 'backref') return node.ci ? 'ci' : 'cs';
    if (node.t !== 'class') return 'none';
    let lit = false, prop = false;
    (function scan(items) {
      for (const it of items) {
        if (it.k === 'cp' && hasCase(it.cp, bytes)) lit = true;
        else if (it.k === 'range' && rangeHasCase(it.a, it.b, bytes)) lit = true;
        else if (it.k === 'prop' && (it.kind !== 'gc' || it.value[0] === 'L')) prop = true;
        else if (it.k === 'sub' && !CASE_CLOSED.has(it.name)) scan(it.items);
        else if (it.k === 'diff') { scan(it.base); scan(it.minus); }
      }
    })(node.items);
    if (lit && prop) return node.ci ? 'mixed' : 'cs';
    if (lit) return node.ci ? 'ci' : 'cs';
    if (prop) return 'cs';
    return 'none';
  }
  function caseSummary(ast, bytes) {
    let ci = false, cs = false;
    (function scan(node) {
      const k = atomCase(node, bytes);
      if (k === 'ci') ci = true; else if (k === 'cs' || k === 'mixed') cs = true;
      if (node.t === 'seq') node.items.forEach(scan);
      else if (node.t === 'alt') node.alts.forEach(scan);
      else if (node.t === 'group' || node.t === 'quant') scan(node.body);
    })(ast);
    return { globalI: ci && !cs, any: ci };
  }

  /* ---------- JavaScript の式を書き出す ---------- */
  const JS_META = '\\^$.*+?()[]{}|/';
  const JS_CLASS_META = '\\]-[^/';
  function jsChar(c, inClass, bytes) {
    if (bytes && c >= 0x80) return '\\u' + hex(0xE000 + c, 4);
    const ch = String.fromCodePoint(c);
    if ((inClass ? JS_CLASS_META : JS_META).includes(ch)) return '\\' + ch;
    if (c === 9) return '\\t';
    if (c === 10) return '\\n';
    if (c === 13) return '\\r';
    if (c === 12) return '\\f';
    if (c === 11) return '\\v';
    if (c < 0x20 || c === 0x7F) return '\\x' + hex(c);
    if (c === 0x20) return ' ';
    if (c > 0x7F && !VISIBLE.test(ch)) return c <= 0xFFFF ? '\\u' + hex(c, 4) : '\\u{' + hex(c) + '}';
    return ch;
  }
  function jsProp(p, neg) {
    const P = neg ? '\\P' : '\\p';
    if (p.kind === 'gc') return P + '{' + p.value + '}';
    if (p.kind === 'sc') return P + '{sc=' + p.value + '}';
    if (p.kind === 'scx') return P + '{scx=' + p.value + '}';
    return P + '{' + p.value + '}';
  }
  function jsRenderer(bytes) {
    return {
      cp: (c) => jsChar(c, true, bytes),
      range: (a, b) => {
        if (!bytes || b < 0x80) return jsChar(a, true, bytes) + '-' + jsChar(b, true, bytes);
        if (a >= 0x80) return jsChar(a, true, true) + '-' + jsChar(b, true, true);
        return jsChar(a, true, true) + '-\\x7F' + jsChar(0x80, true, true) + '-' + jsChar(b, true, true);
      },
      prop: jsProp,
      // \s は u なし（バイト）のときだけ PCRE の \s と同じ文字の集まりになる
      nativePos: (name) => ({ 'digit-ascii': '\\d', 'word-ascii': '\\w', 'space-ascii': bytes ? '\\s' : null })[name] || null,
      nativeNeg: (name) => ({ 'digit-ascii': '\\D', 'word-ascii': '\\W', 'space-ascii': bytes ? '\\S' : null })[name] || null,
      any: '[^]',
    };
  }
  const W_UCP = '[\\p{L}\\p{N}_]';
  // 1 つの部品として、くり返しの記号をそのまま付けられる文字クラスの書き方か
  const singleAtom = (s) => /^\[(?:\\.|[^\]\\])*\]$/.test(s) || /^\\[pP]\{[^}]*\}$/.test(s) || /^\\[dDwWsS]$/.test(s);

  /* emitJs: PCRE の木から JavaScript（u フラグつき）の式を作る。
     opt.bytes … u 修飾子なしの PHP をバイト単位でまねる / opt.display … 人が読む形（名前付きグループを残す）
     opt.notEmpty … PCRE2_NOTEMPTY_ATSTART をまねる形（先頭で残りの文字列を取り、終わりが同じ位置なら失敗させる） */
  function emitJs(res, opt) {
    const bytes = !!opt.bytes;
    const R = jsRenderer(bytes);
    const cs = caseSummary(res.ast, bytes);
    const globalI = cs.globalI;
    const mods = !opt.display && supportsModifiers();
    const pieces = [];
    const map = {};
    const approx = new Set();
    let counter = 0;
    const nameCount = {};
    Object.keys(res.names).forEach((k) => { nameCount[k] = res.names[k].length; });
    const push = (s) => { pieces.push(s); };

    function emitClass(node) {
      let items = node.items;
      if (node.ci && !globalI) items = foldItems(items, bytes, { approx });
      try { return renderClass(node.neg, items, R); } catch (e) { if (e === COMPLEX) throw { unsup: 'complexClass' }; throw e; }
    }
    function emitChar(node) {
      if (node.ci && !globalI && hasCase(node.cp, bytes)) {
        const v = caseVariants(node.cp, bytes);
        return '[' + v.map((c) => jsChar(c, true, bytes)).join('') + ']';
      }
      return jsChar(node.cp, false, bytes);
    }
    function assertStr(node) {
      switch (node.kind) {
        case 'start': return '^';
        case 'end': return '$';
        case 'endNl': return '(?=\\n?$)';
        case 'lineStartP': return '(?:^|(?<=\\n)(?!$))';
        case 'lineEndP': return '(?=\\n|$)';
        case 'lineStartJ': return '(?<![^\\n\\r\\u2028\\u2029])';
        case 'lineEndJ': return '(?![^\\n\\r\\u2028\\u2029])';
        case 'wordB': return node.word === 'ucp' ? '(?:(?<=' + W_UCP + ')(?!' + W_UCP + ')|(?<!' + W_UCP + ')(?=' + W_UCP + '))' : '\\b';
        case 'nonWordB': return node.word === 'ucp' ? '(?:(?<=' + W_UCP + ')(?=' + W_UCP + ')|(?<!' + W_UCP + ')(?!' + W_UCP + '))' : '\\B';
        case 'wordStart': return node.word === 'ucp' ? '(?<!' + W_UCP + ')(?=' + W_UCP + ')' : '\\b(?=\\w)';
        case 'wordEnd': return node.word === 'ucp' ? '(?<=' + W_UCP + ')(?!' + W_UCP + ')' : '\\b(?<=\\w)';
        default: return '';
      }
    }
    // くり返しの記号をそのまま付けられる形か
    function simpleAtom(node) {
      if (node.t === 'char' || node.t === 'any' || node.t === 'backref') return true;
      if (node.t === 'group') return node.kind === 'cap' || node.kind === 'non';
      return false;
    }
    function quantStr(q) {
      let s;
      if (q.min === 0 && q.max === Infinity) s = '*';
      else if (q.min === 1 && q.max === Infinity) s = '+';
      else if (q.min === 0 && q.max === 1) s = '?';
      else if (q.max === Infinity) s = '{' + q.min + ',}';
      else if (q.min === q.max) s = '{' + q.min + '}';
      else s = '{' + q.min + ',' + q.max + '}';
      return s + (q.mode === 'lazy' ? '?' : '');
    }
    function emit(node, inLB) {
      switch (node.t) {
        case 'alt': node.alts.forEach((a, i) => { if (i) push('|'); emit(a, inLB); }); return;
        case 'seq': node.items.forEach((x) => emit(x, inLB)); return;
        case 'char': push(emitChar(node)); return;
        case 'class': push(emitClass(node)); return;
        case 'any': push('[^]'); return;
        case 'fail': push('(?!)'); return;
        case 'assert': push(assertStr(node)); return;
        case 'backref': {
          const ref = { ref: node.n };
          if (node.ci !== globalI) {
            if (mods) { push(node.ci ? '(?i:' : '(?-i:'); push(ref); push(')'); return; }
            approx.add('approxCase');
          }
          push(ref);
          return;
        }
        case 'group': {
          const k = node.kind;
          if (k === 'cap') {
            map[node.n] = ++counter;
            const nm = node.name;
            push(opt.display && nm && nameCount[nm] === 1 ? '(?<' + nm + '>' : '(');
            emit(node.body, inLB);
            push(')');
            return;
          }
          if (k === 'atomic') {
            if (inLB) { approx.add('approxLB'); push('(?:'); emit(node.body, inLB); push(')'); return; }
            const h = ++counter;
            push('(?=(');
            emit(node.body, inLB);
            push('))');
            push({ js: h });
            return;
          }
          const open = { non: '(?:', la: '(?=', nla: '(?!', lb: '(?<=', nlb: '(?<!' }[k];
          push(open);
          emit(node.body, inLB || k === 'lb' || k === 'nlb');
          push(')');
          return;
        }
        case 'quant': {
          const q = node;
          if (q.mode === 'possessive' && !inLB) {
            const h = ++counter;
            push('(?=(');
            emitQuantified(q.body, Object.assign({}, q, { mode: 'greedy' }), inLB);
            push('))');
            push({ js: h });
            return;
          }
          if (q.mode === 'possessive') approx.add('approxLB');
          emitQuantified(q.body, q.mode === 'possessive' ? Object.assign({}, q, { mode: 'greedy' }) : q, inLB);
          return;
        }
        default:
      }
    }
    // くり返しの中身が空にも一致するとき：PHP は空の回を 1 回だけ認めてくり返しをやめ、JavaScript は空の回を認めない。
    // 回数の上限があれば、入れ子の選択肢 (?:B(?:B|)|) に開いて PHP と同じにする
    function emitQuantified(body, q, inLB) {
      if (q.max > q.min && canBeEmpty(body)) {
        const k = q.max - q.min;
        if (k !== Infinity && ((k === 1 && q.min === 0) || (!hasCapture(body) && k <= 8))) {
          if (q.min > 0) emitQuantified(body, { min: q.min, max: q.min, mode: 'greedy' }, inLB);
          const lazy = q.mode === 'lazy';
          for (let i = 0; i < k; i++) { push(lazy ? '(?:|' : '(?:'); emitAtom(body, inLB); }
          for (let i = 0; i < k; i++) push(lazy ? ')' : '|)');
          return;
        }
        approx.add('approxEmptyLoop');
      }
      emitPlain(body, q, inLB);
    }
    function emitAtom(body, inLB) {
      if (body.t === 'class') push(emitClass(body));
      else emit(body, inLB);
    }
    function emitPlain(body, q, inLB) {
      if (body.t === 'class') {
        const c = emitClass(body);
        push(singleAtom(c) ? c : '(?:' + c + ')');
      } else if (simpleAtom(body)) emit(body, inLB);
      else { push('(?:'); emit(body, inLB); push(')'); }
      push(quantStr(q));
    }

    try {
      if (opt.notEmpty) { counter = 1; push('(?=([^]*))(?:'); }
      emit(res.ast, false);
      if (opt.notEmpty) push(')(?!\\1$)');
    } catch (e) {
      if (e && e.unsup) return { unsupported: [{ code: e.unsup, token: '[…]', text: UNSUP[e.unsup] }] };
      throw e;
    }
    // 後方参照の番号を確定する（後ろに数字が続くときは (?:\1) で区切る）
    let source = '';
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (typeof p === 'string') { source += p; continue; }
      const num = p.js !== undefined ? p.js : map[p.ref];
      let s;
      if (opt.display && p.ref !== undefined && res.groupNames[p.ref] && nameCount[res.groupNames[p.ref]] === 1) s = '\\k<' + res.groupNames[p.ref] + '>';
      else s = '\\' + num;
      const next = pieces[i + 1];
      if (typeof next === 'string' && /^\d/.test(next)) s = '(?:' + s + ')';
      source += s;
    }
    return { source, map, counter, globalI, approx };
  }

  /* ---------- PHP の式を書き出す（JavaScript の木から） ---------- */
  const PCRE_META = '\\^$.[]|()?*+{}';
  const PCRE_CLASS_META = '\\]^-[';
  function pcreChar(c, inClass) {
    const ch = String.fromCodePoint(c);
    if ((inClass ? PCRE_CLASS_META : PCRE_META).includes(ch)) return '\\' + ch;
    if (c === 9) return '\\t';
    if (c === 10) return '\\n';
    if (c === 13) return '\\r';
    if (c === 12) return '\\f';
    if (c < 0x20 || c === 0x7F) return '\\x' + hex(c);
    if (c === 0x20) return ' ';
    if (c > 0x7F && !VISIBLE.test(ch)) return '\\x{' + hex(c) + '}';
    return ch;
  }
  function pcreProp(p, neg) {
    const P = neg ? '\\P' : '\\p';
    if (p.kind === 'gc') return P + '{' + (p.value === 'LC' ? 'L&' : p.value) + '}';
    if (p.kind === 'sc') return P + '{sc:' + p.value + '}';
    if (p.kind === 'scx') return P + '{scx:' + p.value + '}';
    return P + '{' + p.value + '}';
  }
  const PCRE_R = { cp: (c) => pcreChar(c, true), range: (a, b) => pcreChar(a, true) + '-' + pcreChar(b, true), prop: pcreProp, nativePos: () => null, nativeNeg: () => null, any: '[\\s\\S]' };
  const W_ASCII = '[A-Za-z0-9_]';

  function emitPcre(ast, opt) {
    const globalI = !!opt.globalI;
    let usesAny = false, usesEnd = false;
    const out = [];
    function wrapCase(ci, s, relevant) {
      if (!relevant || ci === globalI) return s;
      return (ci ? '(?i:' : '(?-i:') + s + ')';
    }
    function cls(node) {
      try { return renderClass(node.neg, node.items, PCRE_R); } catch (e) { if (e === COMPLEX) throw { unsup: 'complexClass' }; throw e; }
    }
    function assertStr(node) {
      switch (node.kind) {
        case 'start': return '^';
        case 'end': usesEnd = true; return '$';
        case 'lineStartJ': return '(?<![^\\n\\r\\x{2028}\\x{2029}])';
        case 'lineEndJ': return '(?![^\\n\\r\\x{2028}\\x{2029}])';
        case 'wordB': return '(?:(?<=' + W_ASCII + ')(?!' + W_ASCII + ')|(?<!' + W_ASCII + ')(?=' + W_ASCII + '))';
        case 'nonWordB': return '(?:(?<=' + W_ASCII + ')(?=' + W_ASCII + ')|(?<!' + W_ASCII + ')(?!' + W_ASCII + '))';
        default: return '';
      }
    }
    function q(node) {
      let s;
      if (node.min === 0 && node.max === Infinity) s = '*';
      else if (node.min === 1 && node.max === Infinity) s = '+';
      else if (node.min === 0 && node.max === 1) s = '?';
      else if (node.max === Infinity) s = '{' + node.min + ',}';
      else if (node.min === node.max) s = '{' + node.min + '}';
      else s = '{' + node.min + ',' + node.max + '}';
      return s + (node.mode === 'lazy' ? '?' : '');
    }
    function emit(node) {
      switch (node.t) {
        case 'alt': return node.alts.map(emit).join('|');
        case 'seq': {
          let s = '';
          node.items.forEach((x, i) => {
            let part = emit(x);
            const next = node.items[i + 1];
            if (x.t === 'backref' && /^\\\d+$/.test(part) && next && next.t === 'char' && isDigit(String.fromCodePoint(next.cp))) part = '\\g{' + part.slice(1) + '}';
            s += part;
          });
          return s;
        }
        case 'char': return wrapCase(node.ci, pcreChar(node.cp, false), hasCase(node.cp, false));
        case 'class': return wrapCase(node.ci, cls(node), atomCase(node, false) !== 'none');
        case 'any': usesAny = true; return '.';
        case 'fail': return '(?!)';
        case 'assert': return assertStr(node);
        case 'backref': return wrapCase(node.ci, node.name ? '\\k<' + node.name + '>' : '\\' + node.n, true);
        case 'group': {
          const open = { cap: node.name ? '(?<' + node.name + '>' : '(', non: '(?:', atomic: '(?>', la: '(?=', nla: '(?!', lb: '(?<=', nlb: '(?<!' }[node.kind];
          return open + emit(node.body) + ')';
        }
        case 'quant': {
          const b = node.body;
          let s = emit(b);
          const simple = b.t === 'char' || b.t === 'any' || b.t === 'backref' || (b.t === 'group' && (b.kind === 'cap' || b.kind === 'non' || b.kind === 'atomic')) ||
            (b.t === 'class' && (/^\[[^\]]*\]$/.test(s) || /^\\[pP]\{[^}]*\}$/.test(s)) && !/^\(\?/.test(s));
          if (!simple) s = '(?:' + s + ')';
          return s + q(node);
        }
        default: return '';
      }
    }
    try {
      const body = emit(ast);
      out.push(body);
    } catch (e) {
      if (e && e.unsup) return { unsupported: [{ code: e.unsup, token: '[…]', text: UNSUP[e.unsup] }] };
      throw e;
    }
    let mods = 'u';
    if (globalI) mods = 'i' + mods;
    if (usesAny) mods += 's';
    if (usesEnd) mods += 'D';
    if (opt.sticky) mods += 'A';
    return { body: out.join(''), mods };
  }

  // 区切り文字を選び、式の中の同じ文字をエスケープする
  function delimit(body, mods) {
    const count = (ch) => body.split(ch).length - 1;
    let d = '/';
    if (count('/') > 0) d = ['#', '~', '%', '!', '@'].find((c) => count(c) === 0) || '/';
    let out = '';
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (c === '\\') { out += c + (body[i + 1] || ''); i++; continue; }
      out += c === d ? '\\' + c : c;
    }
    return d + out + d + mods;
  }

  // PHP の単一引用符の文字列に入れる（\ の後ろが \ か ' か文字列の終わりのときだけ \ を重ねる）
  function phpQuote(s) {
    let out = '';
    const a = Array.from(String(s));
    for (let i = 0; i < a.length; i++) {
      const c = a[i];
      if (c === '\\') {
        const nx = a[i + 1];
        if (nx === '\\') { out += '\\\\\\\\'; i++; continue; }
        if (nx === "'") { out += "\\\\\\'"; i++; continue; }
        if (nx === undefined) { out += '\\\\'; continue; }
        out += '\\';
        continue;
      }
      out += c === "'" ? "\\'" : c;
    }
    return "'" + out + "'";
  }

  /* ---------- JavaScript の式を部品の木に分ける（PHP に書き直すため） ---------- */
  function parseJsPattern(source, flags) {
    const uni = flags.includes('u') || flags.includes('v');
    const vmode = flags.includes('v');
    const units = Array.from(String(source)).map((c) => c.codePointAt(0));
    const n = units.length;
    let pos = 0;
    let st = { i: flags.includes('i'), m: flags.includes('m'), s: flags.includes('s') };
    let capCount = 0;
    const names = {}, groupNames = {}, refs = [];
    const notes = new Set(), unsupported = [];
    let error = null;
    const at = (k) => { const p = pos + (k || 0); return p < n ? String.fromCodePoint(units[p]) : ''; };
    const text = (a, b) => units.slice(a, b).map((c) => String.fromCodePoint(c)).join('');
    if (!uni && units.some((c) => c > 0xFFFF)) notes.add('jsNoU');
    // 先にグループの数を数える（\10 が後方参照か 8 進数かを決めるため）
    let total = 0;
    for (let i = 0, inC = false; i < n; i++) {
      const c = String.fromCodePoint(units[i]);
      if (c === '\\') { i++; continue; }
      if (inC) { if (c === ']') inC = false; continue; }
      if (c === '[') { inC = true; continue; }
      if (c === '(' && (units[i + 1] !== 0x3F || (units[i + 2] === 0x3C && units[i + 3] !== 0x3D && units[i + 3] !== 0x21))) total++;
    }
    const hasNames = /\(\?<(?![=!])/.test(source);
    const fail = (msg) => { error = { msg }; throw STOP; };
    const unsup = (code) => { unsupported.push({ code, token: text(Math.max(0, pos - 2), Math.min(n, pos + 2)), text: UNSUP[code] }); throw STOP; };
    const charNode = (c) => ({ t: 'char', cp: c, ci: st.i });
    const classNode = (items, neg) => ({ t: 'class', neg, items, ci: st.i });

    function parseAlt() {
      const alts = [parseSeq()];
      while (at() === '|') { pos++; alts.push(parseSeq()); }
      return { t: 'alt', alts };
    }
    function parseSeq() {
      const items = [];
      for (;;) {
        if (pos >= n) break;
        const c = at();
        if (c === '|' || c === ')') break;
        const q = parseQuant();
        if (q) {
          const last = items.pop();
          if (!last) fail('くり返しの記号の前に何もありません');
          items.push({ t: 'quant', body: last, min: q.min, max: q.max, mode: q.mode });
          continue;
        }
        items.push(parseAtom());
      }
      return { t: 'seq', items };
    }
    function parseQuant() {
      const c = at();
      let min, max;
      if (c === '*') { min = 0; max = Infinity; pos++; }
      else if (c === '+') { min = 1; max = Infinity; pos++; }
      else if (c === '?') { min = 0; max = 1; pos++; }
      else if (c === '{') {
        const m = /^\{(\d+)(,(\d*))?\}/.exec(text(pos, Math.min(n, pos + 24)));
        if (!m) return null;
        min = Number(m[1]); max = m[2] === undefined ? min : (m[3] === '' ? Infinity : Number(m[3]));
        pos += m[0].length;
      } else return null;
      let mode = 'greedy';
      if (at() === '?') { mode = 'lazy'; pos++; }
      return { min, max, mode };
    }
    function parseAtom() {
      const c = at();
      if (c === '(') return parseGroup();
      if (c === '[') return parseClass();
      if (c === '.') { pos++; if (st.s) return { t: 'any' }; notes.add('jsDot'); return classNode([set('nl-js')], true); }
      if (c === '^') { pos++; if (st.m) { notes.add('jsMultiline'); return { t: 'assert', kind: 'lineStartJ' }; } return { t: 'assert', kind: 'start' }; }
      if (c === '$') { pos++; if (st.m) { notes.add('jsMultiline'); return { t: 'assert', kind: 'lineEndJ' }; } notes.add('jsDollar'); return { t: 'assert', kind: 'end' }; }
      if (c === '\\') {
        const e = readEscape(false);
        if (e.kind === 'char') return charNode(e.cp);
        if (e.kind === 'set') return classNode([e.item], false);
        return e.node;
      }
      pos++;
      return charNode(units[pos - 1]);
    }
    function readEscape(inClass) {
      const a = pos;
      pos++;
      const c = at();
      pos++;
      const ch = (cp) => ({ kind: 'char', cp });
      switch (c) {
        case 'd': case 'D': notes.add('jsDigit'); return { kind: 'set', item: set('digit-ascii', c === 'D') };
        case 'w': case 'W': notes.add('jsWord'); return { kind: 'set', item: set('word-ascii', c === 'W') };
        case 's': case 'S': notes.add('jsSpace'); return { kind: 'set', item: set('space-js', c === 'S') };
        case 'b': if (inClass) return ch(8); notes.add('jsWord'); return { kind: 'node', node: { t: 'assert', kind: 'wordB', word: 'ascii' } };
        case 'B': notes.add('jsWord'); return { kind: 'node', node: { t: 'assert', kind: 'nonWordB', word: 'ascii' } };
        case 't': return ch(9);
        case 'n': return ch(10);
        case 'r': return ch(13);
        case 'f': return ch(12);
        case 'v': notes.add('jsV'); return ch(11);
        case 'c': {
          if (/^[A-Za-z]$/.test(at())) { pos++; return ch(units[pos - 1] % 32); }
          pos--; return ch(0x5C);
        }
        case 'x': {
          const m = /^[0-9A-Fa-f]{2}/.exec(text(pos, pos + 2));
          if (m) { pos += 2; return ch(parseInt(m[0], 16)); }
          return ch(0x78);
        }
        case 'u': {
          if (uni && at() === '{') {
            const j = units.indexOf(0x7D, pos);
            const v = parseInt(text(pos + 1, j), 16);
            pos = j + 1; notes.add('jsU'); return ch(v);
          }
          const m = /^[0-9A-Fa-f]{4}/.exec(text(pos, pos + 4));
          if (!m) return ch(0x75);
          pos += 4;
          let v = parseInt(m[0], 16);
          notes.add('jsU');
          if (v >= 0xD800 && v <= 0xDBFF && at() === '\\' && at(1) === 'u') {
            const m2 = /^[0-9A-Fa-f]{4}/.exec(text(pos + 2, pos + 6));
            const lo = m2 ? parseInt(m2[0], 16) : 0;
            if (lo >= 0xDC00 && lo <= 0xDFFF) { pos += 6; v = 0x10000 + ((v - 0xD800) << 10) + (lo - 0xDC00); }
          }
          return ch(v);
        }
        case 'p': case 'P': {
          if (!uni || at() !== '{') return ch(units[pos - 1]);
          const j = units.indexOf(0x7D, pos);
          const body = text(pos + 1, j);
          pos = j + 1;
          return { kind: 'set', item: jsPropItem(body, c === 'P') };
        }
        case 'k': {
          if (at() === '<' && (uni || hasNames)) {
            pos++;
            const j = units.indexOf(0x3E, pos);
            const name = text(pos, j);
            pos = j + 1;
            const node = { t: 'backref', n: null, name, ci: st.i, p: a };
            refs.push(node);
            return { kind: 'node', node };
          }
          return ch(0x6B);
        }
        case 'q': if (vmode && inClass) unsup('jsSetOps'); return ch(0x71);
        default:
          if (c === '0' && !isDigit(at())) return ch(0);
          if (isDigit(c)) {
            pos--;
            const m = /^\d+/.exec(text(pos, n));
            const num = Number(m[0]);
            if (!inClass && (uni || num <= total)) {
              pos += m[0].length;
              const node = { t: 'backref', n: num, name: null, ci: st.i, p: a };
              refs.push(node);
              return { kind: 'node', node };
            }
            // u フラグなしの古い書き方：8 進数か、そのままの数字
            const o = /^[0-7]{1,3}/.exec(text(pos, n));
            if (o && c !== '8' && c !== '9') {
              let s = o[0];
              if (s.length === 3 && parseInt(s, 8) > 0xFF) s = s.slice(0, 2);
              pos += s.length;
              return ch(parseInt(s, 8));
            }
            pos++;
            return ch(units[pos - 1]);
          }
          return ch(units[pos - 1]);
      }
    }
    function jsPropItem(body, neg) {
      const eq = body.indexOf('=');
      const key = eq < 0 ? '' : body.slice(0, eq);
      const val = eq < 0 ? body : body.slice(eq + 1);
      if (key === 'Script' || key === 'sc') { notes.add('jsScript'); return pr('sc', val, neg); }
      if (key === 'Script_Extensions' || key === 'scx') return pr('scx', val, neg);
      if (key === 'General_Category' || key === 'gc' || key === '') {
        if (GC_LONG[val]) return pr('gc', GC_LONG[val], neg);
        if (GC_SHORT.includes(val)) return pr('gc', val, neg);
        if (val === 'Any') return sub('any', SETS.any, neg);
        if (vmode && /^(Basic_Emoji|Emoji_Keycap_Sequence|RGI_Emoji\w*)$/.test(val)) unsup('jsStringProp');
        return pr('bin', val, neg);
      }
      return pr('bin', val, neg);
    }
    function parseClass() {
      pos++;
      let neg = false;
      if (at() === '^') { neg = true; pos++; }
      const items = [];
      for (;;) {
        if (pos >= n) fail('文字クラスの ] がありません');
        const c = at();
        if (c === ']') { pos++; break; }
        if (vmode && (c === '[' || (c === '-' && at(1) === '-') || (c === '&' && at(1) === '&'))) unsup('jsSetOps');
        const item = c === '\\' ? readEscape(true) : (pos++, { kind: 'char', cp: units[pos - 1] });
        if (item.kind === 'char' && at() === '-' && at(1) !== ']' && at(1) !== '') {
          const save = pos;
          pos++;
          const right = at() === '\\' ? readEscape(true) : (pos++, { kind: 'char', cp: units[pos - 1] });
          if (right.kind === 'char') { items.push(rg(item.cp, right.cp)); continue; }
          pos = save;
        }
        items.push(item.kind === 'char' ? cpI(item.cp) : item.item);
      }
      if (!items.length) { notes.add(neg ? 'jsAny' : 'jsEmpty'); return neg ? { t: 'any' } : { t: 'fail' }; }
      return classNode(items, neg);
    }
    function parseGroup() {
      const a = pos;
      pos++;
      let kind = 'cap', name = null;
      const saved = st;
      if (at() === '?') {
        const r = text(pos, pos + 3);
        if (r.startsWith('?:')) { kind = 'non'; pos += 2; }
        else if (r.startsWith('?=')) { kind = 'la'; pos += 2; }
        else if (r.startsWith('?!')) { kind = 'nla'; pos += 2; }
        else if (r === '?<=') { kind = 'lb'; pos += 3; }
        else if (r === '?<!') { kind = 'nlb'; pos += 3; }
        else if (r.startsWith('?<')) { pos += 2; const j = units.indexOf(0x3E, pos); name = text(pos, j); pos = j + 1; if (!/^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(name)) notes.add('jsName'); }
        else {
          const m = /^\?([ims]*)(?:-([ims]*))?:/.exec(text(pos, pos + 12));
          if (!m) fail('グループの書き方が正しくありません');
          pos += m[0].length;
          st = Object.assign({}, st);
          for (const f of m[1]) st[f] = true;
          for (const f of m[2] || '') st[f] = false;
          kind = 'non';
          notes.add('jsModifiers');
        }
      }
      let num = null;
      if (kind === 'cap') { num = ++capCount; if (name) { (names[name] = names[name] || []).push(num); groupNames[num] = name; } }
      const body = parseAlt();
      if (at() !== ')') fail('閉じ括弧 ) が足りません');
      pos++;
      st = saved;
      const node = { t: 'group', kind, n: num, name, body, p: a, e: pos };
      if ((kind === 'lb' || kind === 'nlb') && body.alts.some((x) => fixedLen(x) < 0)) notes.add('jsLookbehind');
      return node;
    }
    let ast = null;
    try {
      ast = parseAlt();
      if (pos < n) fail('閉じ括弧 ) が多すぎます');
      for (const r of refs) if (r.name) r.n = (names[r.name] || [0])[0];
    } catch (e) {
      if (e !== STOP) throw e;
    }
    return { ast, capCount, names, groupNames, refs, notes, unsupported, error };
  }

  /* ---------- 置換文字列 ---------- */
  // preg_replace と同じ読み方（\\ と \$ は 1 文字に、$1・\1・${1} はグループ、数字は 2 けたまで）
  function parsePhpReplacement(s) {
    const out = [];
    let lit = '';
    let last = '';
    const a = String(s);
    for (let i = 0; i < a.length;) {
      const c = a[i];
      if (c === '\\' || c === '$') {
        if (last === '\\') { lit = lit.slice(0, -1) + c; i++; last = ''; continue; }
        const m = c === '$' ? /^\$(\{(\d\d?)\}|(\d\d?))/.exec(a.slice(i)) : /^\\(\d\d?)/.exec(a.slice(i));
        if (m && i + 1 < a.length) {
          if (lit) { out.push({ lit }); lit = ''; }
          out.push({ g: Number(m[2] || m[3] || m[1]) });
          i += m[0].length;
          last = '';
          continue;
        }
      }
      lit += c;
      last = c;
      i++;
    }
    if (lit) out.push({ lit });
    return out;
  }
  // String.prototype.replace と同じ読み方（$$・$&・$`・$'・$1〜$99・$<名前>）
  function parseJsReplacement(s, capCount, names) {
    const out = [];
    let lit = '';
    const a = String(s);
    const flush = () => { if (lit) { out.push({ lit }); lit = ''; } };
    for (let i = 0; i < a.length; i++) {
      const c = a[i];
      if (c !== '$' || i + 1 >= a.length) { lit += c; continue; }
      const d = a[i + 1];
      if (d === '$') { lit += '$'; i++; continue; }
      if (d === '&') { flush(); out.push({ g: 0 }); i++; continue; }
      if (d === '`') { flush(); out.push({ before: true }); i++; continue; }
      if (d === "'") { flush(); out.push({ after: true }); i++; continue; }
      if (isDigit(d)) {
        let digits = isDigit(a[i + 2] || '') ? a.slice(i + 1, i + 3) : d;
        let idx = Number(digits);
        if (idx > capCount && digits.length === 2) { digits = d; idx = Number(d); }
        if (idx >= 1 && idx <= capCount) { flush(); out.push({ g: idx }); i += digits.length; continue; }
        lit += '$';
        continue;
      }
      if (d === '<' && names && Object.keys(names).length) {
        const j = a.indexOf('>', i + 2);
        if (j > 0) { flush(); const nm = a.slice(i + 2, j); out.push(names[nm] ? { g: names[nm][0] } : { lit: '' }); i = j; continue; }
      }
      lit += '$';
    }
    flush();
    return out.filter((t) => t.lit !== '');
  }
  function renderJsReplacement(tokens, mapFn) {
    let s = '';
    tokens.forEach((t, i) => {
      if (t.lit !== undefined) { s += t.lit.replace(/\$/g, '$$$$'); return; }
      if (t.before) { s += '$`'; return; }
      if (t.after) { s += "$'"; return; }
      if (t.g === 0) { s += '$&'; return; }
      const j = mapFn(t.g);
      if (!j) return;
      const next = tokens[i + 1];
      const digitNext = next && next.lit !== undefined && /^\d/.test(next.lit);
      s += '$' + (digitNext && j < 10 ? '0' + j : j);
    });
    return s;
  }
  function renderPhpReplacement(tokens) {
    // 1 文字ずつ組み立て、後ろに続く文字を見て \ と $ をエスケープする
    const chunks = [];
    tokens.forEach((t, i) => {
      if (t.lit !== undefined) { for (const c of t.lit) chunks.push({ c }); return; }
      const next = tokens[i + 1];
      const digitNext = next && next.lit !== undefined && /^\d/.test(next.lit);
      chunks.push({ g: digitNext || t.g > 9 ? '${' + t.g + '}' : '$' + t.g });
    });
    let s = '';
    chunks.forEach((k, i) => {
      if (k.g) { s += k.g; return; }
      const nx = chunks[i + 1];
      const nextCh = nx ? (nx.g ? '$' : nx.c) : '';
      if (k.c === '\\') s += (nextCh === '\\' || nextCh === '$' || isDigit(nextCh)) ? '\\\\' : '\\';
      else if (k.c === '$') s += (nextCh === '{' || isDigit(nextCh)) ? '\\$' : '$';
      else s += k.c;
    });
    return s;
  }

  /* ---------- PHP の式を JavaScript の RegExp にする ---------- */
  function compilePhp(input) {
    const p = parsePhpPattern(input);
    if (p.error) return { ok: false, error: Object.assign({ kind: 'php' }, p.error) };
    if (p.body.length > LIMITS.pattern) return { ok: false, error: { kind: 'limit', msg: '式が長すぎます（' + LIMITS.pattern + ' 文字まで）' } };
    const utf = !!p.mods.u;
    const units = utf ? Array.from(p.body).map((c) => c.codePointAt(0)) : Array.from(utf8(p.body));
    if (utf && hasLoneSurrogate(p.body)) return { ok: false, error: { kind: 'php', msg: '式に正しくない文字（サロゲートの片方）が入っています', en: 'UTF-8 error' } };
    const base = { utf, ucp: utf, bytes: !utf, mods: p.mods };
    const pre = parsePcre(units, Object.assign({}, base, { groupTotal: Infinity, countOnly: true, top: topInfo(units) }));
    const res = parsePcre(units, Object.assign({}, base, { groupTotal: pre.capCount, top: topInfo(units) }));
    const out = { ok: false, pattern: p, utf, notes: res.notes, unsupported: res.unsupported, res };
    if (res.error) { out.error = Object.assign({ kind: 'php' }, res.error); return out; }
    if (res.unsupported.length) { out.error = { kind: 'unsupported', msg: res.unsupported[0].text }; return out; }
    const e1 = emitJs(res, { bytes: !utf });
    if (e1.unsupported) { out.unsupported = e1.unsupported; out.error = { kind: 'unsupported', msg: e1.unsupported[0].text }; return out; }
    const e2 = emitJs(res, { bytes: !utf, notEmpty: true });
    const tree = analyzeTree(res.ast);
    const flags = 'du' + (e1.globalI ? 'i' : '');
    try { new RegExp(e1.source, flags); new RegExp(e2.source, flags); } catch (err) {
      out.error = { kind: 'internal', msg: 'この式は JavaScript の RegExp に書き直せませんでした（' + err.message + '）' };
      return out;
    }
    const approx = new Set(e1.approx);
    if (tree.repeatCaps.size) res.notes.add('repeatCap');
    if (tree.unsure) res.notes.add('unsetRef');
    if (tree.forwardRef) approx.add('approxUnsetRef');
    if (tree.empty) res.notes.add('emptyIter');
    if (tree.emptyLoop) res.notes.add('emptyLoop');
    if (hasPropUnderI(res.ast)) res.notes.add('propI');
    if (Object.values(res.names).some((l) => l.length > 1)) approx.add('approxDupNames');
    Object.assign(out, { ok: true, js: e1, jsNE: e2, flags, sticky: !!p.mods.A || res.leadingG, capCount: res.capCount, groupNames: res.groupNames, tree, approx, usesProp: usesProp(res.ast) });
    return out;
  }
  // 先頭の \G を A 修飾子として扱えるのは、いちばん外側に | がないときだけ
  function topInfo(units) {
    let depth = 0, single = true, inC = false;
    for (let i = 0; i < units.length; i++) {
      const c = units[i];
      if (c === 0x5C) { i++; continue; }
      if (inC) { if (c === 0x5D) inC = false; continue; }
      if (c === 0x5B) inC = true;
      else if (c === 0x28) depth++;
      else if (c === 0x29) depth--;
      else if (c === 0x7C && depth === 0) single = false;
    }
    return { depth: 0, single };
  }
  function hasPropUnderI(ast) {
    let found = false;
    (function scan(node) {
      if (node.t === 'class' && node.ci && atomCase(node, false) !== 'ci' && node.items.some((it) => it.k === 'prop' || (it.k === 'sub' && it.items.some((x) => x.k === 'prop')))) found = true;
      if (node.t === 'seq') node.items.forEach(scan);
      else if (node.t === 'alt') node.alts.forEach(scan);
      else if (node.t === 'group' || node.t === 'quant') scan(node.body);
    })(ast);
    return found;
  }
  function usesProp(ast) {
    let found = false;
    (function scan(node) {
      if (node.t === 'class') {
        (function items(list) { for (const it of list) { if (it.k === 'prop') found = true; else if (it.k === 'sub') { if (/^posix-/.test(it.name)) found = true; items(it.items); } else if (it.k === 'diff') found = true; } })(node.items);
      }
      if (node.t === 'seq') node.items.forEach(scan);
      else if (node.t === 'alt') node.alts.forEach(scan);
      else if (node.t === 'group' || node.t === 'quant') scan(node.body);
    })(ast);
    return found;
  }

  // preg_match_all・preg_replace と同じ順で一致を探す。空の一致の後は、同じ位置で空でない一致を探し直す
  function pcreMatches(c, subject, max) {
    const re = new RegExp(c.js.source, c.flags + (c.sticky ? 'y' : 'g'));
    const reNE = new RegExp(c.jsNE.source, c.flags + 'y');
    const len = subject.length;
    const out = [];
    let pos = 0, retry = false, truncated = false;
    while (pos <= len) {
      let m, map;
      if (retry) {
        reNE.lastIndex = pos;
        m = reNE.exec(subject);
        map = c.jsNE.map;
        if (!m) {
          if (pos >= len) break;
          const cc = subject.charCodeAt(pos);
          pos += c.utf && cc >= 0xD800 && cc <= 0xDBFF && pos + 1 < len ? 2 : 1;
          retry = false;
          continue;
        }
      } else {
        re.lastIndex = pos;
        m = re.exec(subject);
        map = c.js.map;
        if (!m) break;
      }
      const groups = [];
      for (let g = 1; g <= c.capCount; g++) {
        const j = map[g];
        const ix = j && m.indices[j];
        groups.push(ix ? [ix[0], ix[1]] : null);
      }
      out.push({ s: m.index, e: m.index + m[0].length, groups });
      if (out.length >= max) { truncated = true; break; }
      retry = m[0].length === 0;
      pos = m.index + m[0].length;
    }
    return { list: out, truncated };
  }

  // UTF-16 の位置と UTF-8 のバイト位置の対応表
  function byteTable(text) {
    const t = new Int32Array(text.length + 1);
    let b = 0;
    for (let i = 0; i < text.length; i++) {
      t[i] = b;
      const c = text.charCodeAt(i);
      if (c < 0x80) b += 1;
      else if (c < 0x800) b += 2;
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < text.length) { t[i + 1] = b; b += 4; i++; }
      else b += 3;
    }
    t[text.length] = b;
    return t;
  }
  function bytePosToUtf16(text) {
    const tb = byteTable(text);
    const total = tb[text.length];
    const back = new Int32Array(total + 1).fill(-1);
    for (let i = 0; i <= text.length; i++) back[tb[i]] = i;
    // 文字の途中のバイト位置は、その文字の先頭に寄せる
    let lastI = 0;
    for (let b = 0; b <= total; b++) { if (back[b] >= 0) lastI = back[b]; else back[b] = -1 - lastI; }
    return (b) => (back[b] >= 0 ? { i: back[b], split: false } : { i: -1 - back[b], split: true });
  }

  function runPhp(input, text, opt) {
    opt = opt || {};
    const c = compilePhp(input);
    if (!c.ok) return { ok: false, error: c.error, unsupported: c.unsupported || [] };
    const warnings = [];
    let subject;
    let toIdx = null;
    let bytes = null;
    if (c.utf) {
      if (hasLoneSurrogate(text)) return { ok: false, error: { kind: 'php', msg: 'テストする文字列に正しくない文字（サロゲートの片方）があります。u 修飾子つきの preg_match_all は false を返します', en: 'Malformed UTF-8 characters, possibly incorrectly encoded' } };
      subject = text;
    } else {
      bytes = utf8(text);
      subject = bytesToUnits(bytes);
      toIdx = bytePosToUtf16(text);
    }
    const approx = new Set(c.approx);
    if (!c.utf && c.usesProp && bytes.some((b) => b >= 0x80)) approx.add('approxBytesProp');
    const max = opt.maxMatches || LIMITS.matches;
    const found = pcreMatches(c, subject, max);
    const tb = c.utf ? byteTable(text) : null;
    let split = false;
    const pos = (u) => {
      if (c.utf) return { i: u, b: tb[u] };
      const r = toIdx(u);
      if (r.split) split = true;
      return { i: r.i, b: u };
    };
    const slice = (s, e) => (c.utf ? subject.slice(s, e) : decodeLoose(bytes.subarray(s, e)));
    let repeatUnsure = false;
    const matches = found.list.map((m, k) => {
      const a = pos(m.s), b = pos(m.e);
      const groups = m.groups.map((g, gi) => {
        if (!g) { if (c.tree.repeatCaps.has(gi + 1) || c.tree.possCaps.has(gi + 1)) repeatUnsure = true; return null; }
        const x = pos(g[0]), y = pos(g[1]);
        return { n: gi + 1, name: c.groupNames[gi + 1] || null, start: x.i, end: y.i, bstart: x.b, bend: y.b, text: slice(g[0], g[1]) };
      });
      return { n: k + 1, start: a.i, end: b.i, bstart: a.b, bend: b.b, text: slice(m.s, m.e), groups };
    });
    if (repeatUnsure) approx.add('approxRepeatCap');
    const optRefs = c.tree.refs.filter((r) => r.optional);
    if (optRefs.length && found.list.some((m) => optRefs.some((r) => !m.groups[r.n - 1]))) approx.add('approxUnsetRef');
    if (split) warnings.push('u 修飾子がないため、文字の途中のバイトで区切られた一致があります。ハイライトは文字の先頭に寄せています。');
    let replaced = null, replaceTruncated = false, replacedBytes = null;
    if (typeof opt.replacement === 'string') {
      const tokens = parsePhpReplacement(opt.replacement);
      const conv = c.utf ? (s) => s : (s) => bytesToUnits(utf8(s));
      const parts = [];
      let last = 0;
      for (const m of found.list) {
        parts.push(subject.slice(last, m.s));
        for (const t of tokens) {
          if (t.lit !== undefined) parts.push(conv(t.lit));
          else if (t.g === 0) parts.push(subject.slice(m.s, m.e));
          else { const g = m.groups[t.g - 1]; if (g) parts.push(subject.slice(g[0], g[1])); }
        }
        last = m.e;
        if (parts.length > 200000) break;
      }
      parts.push(subject.slice(last));
      let r = parts.join('');
      if (r.length > LIMITS.replaceOut) { r = r.slice(0, LIMITS.replaceOut); replaceTruncated = true; }
      if (!c.utf) {
        const rb = unitsToBytes(r);
        replacedBytes = rb;
        if (!isValidUtf8(rb)) warnings.push('置換の結果が正しい UTF-8 になっていません（バイト単位で置き換えたため）。表示できないバイトは � にしています。');
        r = decodeLoose(rb);
      }
      replaced = r;
      replaceTruncated = replaceTruncated || found.truncated;
    }
    return { ok: true, matches, truncated: found.truncated, capCount: c.capCount, groupNames: c.groupNames, replaced, replacedBytes, replaceTruncated, warnings, approx: Array.from(approx), sticky: c.sticky };
  }

  /* ---------- JavaScript の式を動かす ---------- */
  function parseJsInput(input, toggles) {
    const s = String(input);
    const m = /^\/([\s\S]*)\/([a-z]*)$/.exec(s);
    if (m && m[1] !== '' && /^[dgimsuvy]*$/.test(m[2])) return { source: m[1], flags: m[2], literal: true };
    return { source: s, flags: toggles || '', literal: false };
  }
  function runJs(source, flags, text, opt) {
    opt = opt || {};
    let re;
    try { re = new RegExp(source, flags.replace('d', '') + 'd'); } catch (e) { return { ok: false, error: { kind: 'js', msg: 'JavaScript の正規表現として正しくありません：' + e.message } }; }
    const info = parseJsPattern(source, flags);
    const names = info.error ? {} : info.groupNames;
    const capCount = info.error ? 0 : info.capCount;
    const max = opt.maxMatches || LIMITS.matches;
    const uni = flags.includes('u') || flags.includes('v');
    const list = [];
    let truncated = false;
    const global = flags.includes('g');
    re.lastIndex = 0;
    for (;;) {
      const m = re.exec(text);
      if (!m) break;
      list.push(m);
      if (!global) break;
      if (list.length >= max) { truncated = true; break; }
      if (m[0] === '') {
        const i = re.lastIndex;
        const cc = text.charCodeAt(i);
        re.lastIndex = i + (uni && cc >= 0xD800 && cc <= 0xDBFF && i + 1 < text.length ? 2 : 1);
      }
    }
    const count = Math.max(capCount, list.length ? list[0].length - 1 : 0);
    const matches = list.map((m, k) => {
      const groups = [];
      for (let g = 1; g < m.length; g++) {
        const ix = m.indices[g];
        groups.push(ix ? { n: g, name: names[g] || null, start: ix[0], end: ix[1], text: m[g] } : null);
      }
      return { n: k + 1, start: m.index, end: m.index + m[0].length, text: m[0], groups };
    });
    let replaced = null;
    if (typeof opt.replacement === 'string') {
      replaced = text.replace(new RegExp(source, flags), opt.replacement);
      if (replaced.length > LIMITS.replaceOut) replaced = replaced.slice(0, LIMITS.replaceOut);
    }
    return { ok: true, matches, truncated, capCount: count, groupNames: names, replaced, replaceTruncated: false, warnings: [], approx: [], global };
  }

  // Worker と画面の両方から呼ぶ入口。req: { flavor, pattern, flags, text, replacement }
  function execute(req) {
    const text = String(req.text || '');
    if (text.length > LIMITS.text) return { ok: false, error: { kind: 'limit', msg: 'テストする文字列が長すぎます（' + LIMITS.text.toLocaleString() + ' 文字まで）' } };
    if (String(req.pattern || '').length > LIMITS.pattern + 20) return { ok: false, error: { kind: 'limit', msg: '式が長すぎます（' + LIMITS.pattern + ' 文字まで）' } };
    const opt = { replacement: typeof req.replacement === 'string' ? req.replacement : undefined, maxMatches: req.maxMatches };
    if (req.flavor === 'php') return runPhp(req.pattern, text, opt);
    const j = parseJsInput(req.pattern, req.flags);
    if (j.source.length > LIMITS.pattern) return { ok: false, error: { kind: 'limit', msg: '式が長すぎます（' + LIMITS.pattern + ' 文字まで）' } };
    return runJs(j.source, j.flags, text, opt);
  }

  /* ---------- 違いの一覧と、相手側の書き方 ---------- */
  const APPROX = {
    approxCase: '途中で i を切り替える指定の一部を、このブラウザでは再現できませんでした。大文字小文字の扱いが PHP と違う可能性があります。',
    approxUnsetRef: 'まだ一致していないかもしれないグループへの後方参照があります。PHP ではその参照が失敗しますが、ブラウザでは空の文字列として一致するため、結果が違う可能性があります。',
    approxRepeatCap: 'くり返しの中で値が消えたグループがあります。PHP では前の回の値が残るので、グループの値が違う可能性があります。',
    approxBytesProp: 'u 修飾子なしの \\p や POSIX の文字クラスは、PHP では 0x80 以上のバイトを Latin-1 の文字として判定します。ブラウザではその違いを再現していないため、結果が違う可能性があります。',
    approxDupNames: '同じ名前のグループが複数あります（J 修飾子）。名前での表示は番号の大きいほうを優先しています。',
    approxEmptyLoop: 'くり返しの中身が空の文字列にも一致します。PHP は空の回でくり返しをやめ、ブラウザは空の回を数えないため、一致する範囲やグループの値が違う可能性があります。',
    approxLB: '後読みの中の (?>…) や *+ は、ふつうのグループとして動かしています。結果が違う可能性があります。',
  };

  function phpToJs(input, replacement) {
    const c = compilePhp(input);
    if (!c.pattern || c.pattern.error || (c.error && c.error.kind !== 'unsupported' && !c.ok)) {
      return { ok: false, error: c.error, notes: c.notes ? noteList(c.notes) : [], unsupported: c.unsupported || [] };
    }
    if (!c.ok) return { ok: false, error: c.error, notes: noteList(c.notes), unsupported: c.unsupported };
    // 人が読む形は、u 修飾子なしでもバイトではなく文字として書き出す
    const p = c.pattern;
    let disp;
    if (c.utf) disp = emitJs(c.res, { display: true });
    else {
      const units = Array.from(p.body).map((ch) => ch.codePointAt(0));
      const base = { utf: true, ucp: false, bytes: false, mods: p.mods, top: topInfo(units) };
      const pre = parsePcre(units, Object.assign({}, base, { groupTotal: Infinity, countOnly: true }));
      const res2 = parsePcre(units, Object.assign({}, base, { groupTotal: pre.capCount }));
      disp = res2.error || res2.unsupported.length ? emitJs(c.res, { display: true }) : emitJs(res2, { display: true });
    }
    const flags = 'g' + (disp.globalI ? 'i' : '') + (c.sticky ? 'y' : '') + 'u';
    const literal = '/' + disp.source + '/' + flags;
    const notes = new Set(c.notes);
    let replJs = null;
    if (typeof replacement === 'string' && replacement !== '') {
      notes.add('replace');
      replJs = renderJsReplacement(parsePhpReplacement(replacement), (g) => (g <= c.capCount ? disp.map[g] : 0));
    }
    const shifted = Object.keys(disp.map).some((k) => Number(k) !== disp.map[k]);
    const lines = ['const matches = [...text.matchAll(' + literal + ')];'];
    if (replJs !== null) lines.push('const result = text.replace(' + literal + ', ' + jsQuote(replJs) + ');');
    return {
      ok: true, literal, source: disp.source, flags, snippet: lines.join('\n'), replacement: replJs,
      groupShift: shifted ? Object.keys(disp.map).map((k) => k + '→' + disp.map[k]).join('、') : '',
      notes: noteList(notes), approx: c.approx.size ? Array.from(c.approx).map((k) => APPROX[k]) : [],
    };
  }
  function jsQuote(s) { return "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r') + "'"; }

  function jsToPhp(source, flags, replacement) {
    try { new RegExp(source, flags); } catch (e) { return { ok: false, error: { kind: 'js', msg: 'JavaScript の正規表現として正しくありません：' + e.message } }; }
    const info = parseJsPattern(source, flags);
    if (info.error) return { ok: false, error: { kind: 'js', msg: info.error.msg }, notes: noteList(info.notes) };
    if (info.unsupported.length) return { ok: false, unsupported: info.unsupported, notes: noteList(info.notes) };
    const out = emitPcre(info.ast, { globalI: flags.includes('i'), sticky: flags.includes('y') });
    if (out.unsupported) return { ok: false, unsupported: out.unsupported, notes: noteList(info.notes) };
    const notes = new Set(info.notes);
    if (flags.includes('y')) notes.add('jsSticky');
    const tree = analyzeTree(info.ast);
    if (tree.repeatCaps.size) notes.add('repeatCap');
    if (tree.unsure) notes.add('unsetRef');
    if (tree.empty && flags.includes('g')) notes.add('emptyIter');
    if (tree.emptyLoop) notes.add('emptyLoop');
    if (flags.includes('i') && usesProp(info.ast)) notes.add('jsPropI');
    if (flags.includes('i') && !flags.includes('u') && !flags.includes('v')) notes.add('jsCaseU');
    const pattern = delimit(out.body, out.mods);
    const q = phpQuote(pattern);
    const offset = flags.includes('d') ? ', PREG_OFFSET_CAPTURE' : '';
    const lines = [flags.includes('g') ? 'preg_match_all(' + q + ', $text, $m' + offset + ');' : 'preg_match(' + q + ', $text, $m' + offset + ');'];
    let replPhp = null;
    const unsupported = [];
    if (typeof replacement === 'string' && replacement !== '') {
      const tokens = parseJsReplacement(replacement, info.capCount, info.names);
      if (tokens.some((t) => t.before || t.after)) unsupported.push({ code: 'jsBeforeAfter', token: '$` $\'', text: UNSUP.jsBeforeAfter });
      else {
        if (tokens.some((t) => t.g === 0)) notes.add('jsReplace');
        replPhp = renderPhpReplacement(tokens);
        lines.push('$result = preg_replace(' + q + ', ' + phpQuote(replPhp) + ', $text' + (flags.includes('g') ? '' : ', 1') + ');');
      }
    }
    return { ok: true, pattern, quoted: q, snippet: lines.join('\n'), replacement: replPhp, notes: noteList(notes), unsupported };
  }

  const api = {
    LIMITS, PCRE_VERSION, NOTES, UNSUP, APPROX,
    parsePhpPattern, compilePhp, runPhp, parseJsInput, runJs, execute,
    phpToJs, jsToPhp, phpQuote, delimit,
    parsePhpReplacement, parseJsReplacement, renderJsReplacement, renderPhpReplacement,
    supportsModifiers, caseVariants, utf8, decodeUtf8, utf8Length,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RegexCheck = api;
})(typeof self !== 'undefined' ? self : this);
