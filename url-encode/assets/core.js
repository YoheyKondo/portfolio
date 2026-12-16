/* URLエンコード：画面に依存しない処理。ブラウザでは window.UrlEnc、Node では module.exports で使う。
   エンコードは方式ごとの「そのまま残す文字」の表から自前で行う。encodeURIComponent などを直接呼ぶと、
   片割れのサロゲートで URIError を投げて位置がわからず、方式ごとの違いも並べて示しにくいため（結果は同じになることをテストで確かめる） */
(function (root) {
  'use strict';

  var MAX_CHARS = 1000000;
  var MAX_LINES = 1000;
  var ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  // 方式ごとに、エンコードせずに残す ASCII の文字
  var METHODS = {
    component: { label: 'encodeURIComponent', keep: ALNUM + "-_.!~*'()" },
    uri: { label: 'encodeURI', keep: ALNUM + "-_.!~*'();/?:@&=+$,#" },
    rfc3986: { label: 'RFC 3986（rawurlencode）', keep: ALNUM + '-_.~' },
    form: { label: 'フォーム形式（URLSearchParams）', keep: ALNUM + '*-._', plus: true },
    php: { label: 'PHP の urlencode', keep: ALNUM + '-_.', plus: true }
  };
  var ORDER = ['component', 'uri', 'rfc3986', 'form', 'php'];
  var KEEP = {};
  ORDER.forEach(function (k) {
    var set = {};
    for (var i = 0; i < METHODS[k].keep.length; i++) set[METHODS[k].keep[i]] = true;
    KEEP[k] = set;
  });

  var HEXU = '0123456789ABCDEF';
  function pct(b) { return '%' + HEXU[b >> 4] + HEXU[b & 15]; }
  function utf8Of(cp) {
    if (cp < 0x80) return [cp];
    if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 63)];
    if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)];
    return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63)];
  }

  /* 文字列を符号位置の並びにする。片割れのサロゲートは UTF-8 にできないので、位置（何文字目か）を返す */
  function codePoints(text) {
    var out = [], pos = 0;
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      pos++;
      if (c >= 0xd800 && c <= 0xdbff) {
        var d = text.charCodeAt(i + 1);
        if (d >= 0xdc00 && d <= 0xdfff) { out.push(((c - 0xd800) << 10) + (d - 0xdc00) + 0x10000); i++; continue; }
        return { error: pos, unit: c };
      }
      if (c >= 0xdc00 && c <= 0xdfff) return { error: pos, unit: c };
      out.push(c);
    }
    return { cps: out };
  }
  function surrogateError(r) {
    return pos(r.error) + 'に片割れのサロゲート（U+' + r.unit.toString(16).toUpperCase() + '）があり、UTF-8 にできません';
  }
  function pos(n) { return n.toLocaleString('en-US') + '文字目'; }

  function encodeCp(cp, method) {
    var ch = String.fromCodePoint(cp);
    if (cp < 0x80 && KEEP[method][ch]) return ch;
    if (cp === 0x20 && METHODS[method].plus) return '+';
    return utf8Of(cp).map(pct).join('');
  }

  function encode(text, method) {
    if (!METHODS[method]) method = 'component';
    var s = String(text == null ? '' : text);
    if (s.length > MAX_CHARS) return { error: '長すぎます（' + MAX_CHARS.toLocaleString('en-US') + ' 文字まで）' };
    var r = codePoints(s);
    if (r.error) return { error: surrogateError(r) };
    var out = '';
    for (var i = 0; i < r.cps.length; i++) out += encodeCp(r.cps[i], method);
    return { text: out };
  }

  // 入力に含まれる文字のうち、方式によって書き方が変わるものを、出てきた順に並べる
  function diffChars(text, limit) {
    var r = codePoints(String(text == null ? '' : text).slice(0, MAX_CHARS));
    if (r.error) return { error: surrogateError(r) };
    var seen = {}, rows = [], more = 0;
    r.cps.forEach(function (cp) {
      if (seen[cp]) return;
      seen[cp] = true;
      var encs = ORDER.map(function (m) { return encodeCp(cp, m); });
      if (encs.every(function (e) { return e === encs[0]; })) return;
      if (rows.length >= (limit || 40)) { more++; return; }
      rows.push({ ch: charLabel(cp), encs: encs });
    });
    return { rows: rows, more: more };
  }
  function charLabel(cp) {
    if (cp === 0x20) return '（空白）';
    if (cp < 0x20 || cp === 0x7f) return 'U+' + ('000' + cp.toString(16).toUpperCase()).slice(-4);
    return String.fromCodePoint(cp);
  }

  /* ---------- デコード ----------
     %XX をバイトに戻し、続いた %XX のバイト列を UTF-8 として読む。正しくないところは TextDecoder と同じ置き換え方で
     U+FFFD にし、位置をエラーとして返す（decodeURIComponent のように例外は投げない）。
     % のあとに 16 進数 2 桁がないものは、PHP の urldecode と同じくそのまま残す */
  function isHex(c) { return /^[0-9A-Fa-f]$/.test(c); }

  function utf8Run(run, out, errors) {
    var need = 0, seen = 0, lower = 0x80, upper = 0xbf, cp = 0, start = 0;
    // run[from] から len バイトが正しくない並び。U+FFFD 1 つに置き換える
    function bad(from, len) {
      var bytes = run.slice(from, from + len).map(function (x) { return pct(x.b); }).join('');
      errors.push({ pos: run[from].pos, msg: pos(run[from].pos) + 'からの「' + bytes + '」は UTF-8 として正しくないバイト列です（U+FFFD に置き換えました）' });
      out.push('\ufffd');
    }
    for (var i = 0; i < run.length; i++) {
      var b = run[i].b;
      if (need === 0) {
        start = i;
        if (b <= 0x7f) out.push(String.fromCharCode(b));
        else if (b >= 0xc2 && b <= 0xdf) { need = 1; cp = b & 0x1f; }
        else if (b >= 0xe0 && b <= 0xef) { if (b === 0xe0) lower = 0xa0; if (b === 0xed) upper = 0x9f; need = 2; cp = b & 0xf; }
        else if (b >= 0xf0 && b <= 0xf4) { if (b === 0xf0) lower = 0x90; if (b === 0xf4) upper = 0x8f; need = 3; cp = b & 7; }
        else bad(i, 1);
        continue;
      }
      if (b < lower || b > upper) {
        bad(start, i - start);
        need = seen = cp = 0; lower = 0x80; upper = 0xbf;
        i--; // このバイトを、新しい並びの始まりとして読み直す
        continue;
      }
      lower = 0x80; upper = 0xbf;
      cp = (cp << 6) | (b & 0x3f);
      seen++;
      if (seen === need) { out.push(String.fromCodePoint(cp)); need = seen = cp = 0; }
    }
    if (need) bad(start, run.length - start);
  }

  function decode(text, opt) {
    opt = opt || {};
    var s = String(text == null ? '' : text);
    if (s.length > MAX_CHARS) return { error: '長すぎます（' + MAX_CHARS.toLocaleString('en-US') + ' 文字まで）' };
    var out = [], errors = [], run = [], p = 0;
    function flush() { if (run.length) { utf8Run(run, out, errors); run = []; } }
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      p++;
      if (c === '%') {
        if (isHex(s[i + 1] || '') && isHex(s[i + 2] || '')) {
          run.push({ b: parseInt(s.substr(i + 1, 2), 16), pos: p });
          i += 2; p += 2;
          continue;
        }
        flush();
        errors.push({ pos: p, msg: pos(p) + 'の「' + s.substr(i, 3) + '」は、% のあとに 16 進数 2 桁がありません（そのまま残しました）' });
        out.push('%');
        continue;
      }
      flush();
      var code = c.charCodeAt(0);
      if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) { out.push(c + s[i + 1]); i++; continue; }
      out.push(opt.plus && c === '+' ? ' ' : c);
    }
    flush();
    return { text: out.join(''), errors: errors };
  }

  // ---------- Punycode（RFC 3492）の復号。URL API は国際化ドメイン名を xn-- の形でしか返さないため ----------
  var BASE = 36, TMIN = 1, TMAX = 26, SKEW = 38, DAMP = 700;
  function adapt(delta, numPoints, first) {
    delta = first ? Math.floor(delta / DAMP) : delta >> 1;
    delta += Math.floor(delta / numPoints);
    var k = 0;
    while (delta > ((BASE - TMIN) * TMAX) >> 1) { delta = Math.floor(delta / (BASE - TMIN)); k += BASE; }
    return k + Math.floor((BASE - TMIN + 1) * delta / (delta + SKEW));
  }
  function digitOf(c) {
    if (c >= 48 && c <= 57) return c - 22; // 0-9 は 26〜35
    if (c >= 65 && c <= 90) return c - 65;
    if (c >= 97 && c <= 122) return c - 97;
    return BASE;
  }
  function punyDecode(input) {
    var out = [], n = 128, i = 0, bias = 72;
    var basic = input.lastIndexOf('-');
    if (basic < 0) basic = 0;
    for (var j = 0; j < basic; j++) {
      if (input.charCodeAt(j) >= 0x80) return null;
      out.push(input.charCodeAt(j));
    }
    for (var idx = basic > 0 ? basic + 1 : 0; idx < input.length;) {
      var oldi = i, w = 1;
      for (var k = BASE; ; k += BASE) {
        if (idx >= input.length) return null;
        var digit = digitOf(input.charCodeAt(idx++));
        if (digit >= BASE) return null;
        i += digit * w;
        if (i > 0x7fffffff) return null;
        var t = k <= bias ? TMIN : k >= bias + TMAX ? TMAX : k - bias;
        if (digit < t) break;
        w *= BASE - t;
      }
      bias = adapt(i - oldi, out.length + 1, oldi === 0);
      n += Math.floor(i / (out.length + 1));
      if (n > 0x10ffff) return null;
      i %= out.length + 1;
      out.splice(i, 0, n);
      i++;
    }
    return String.fromCodePoint.apply(null, out);
  }
  function hostToUnicode(host) {
    return host.split('.').map(function (label) {
      if (!/^xn--/i.test(label)) return label;
      var u = punyDecode(label.slice(4).toLowerCase());
      return u === null ? label : u;
    }).join('.');
  }

  // ---------- URL の分解 ----------
  var DEFAULT_PORTS = { 'http:': '80', 'https:': '443', 'ws:': '80', 'wss:': '443', 'ftp:': '21' };

  function parseQuery(search) {
    var q = search.replace(/^\?/, '');
    if (q === '') return [];
    var count = {}, list = [];
    q.split('&').forEach(function (piece) {
      if (piece === '') return;
      var eq = piece.indexOf('=');
      var rawKey = eq < 0 ? piece : piece.slice(0, eq);
      var rawVal = eq < 0 ? '' : piece.slice(eq + 1);
      var k = decode(rawKey, { plus: true }), v = decode(rawVal, { plus: true });
      count[k.text] = (count[k.text] || 0) + 1;
      list.push({ rawKey: rawKey, rawValue: rawVal, key: k.text, value: v.text, hasEq: eq >= 0, nth: count[k.text], bad: k.errors.length + v.errors.length > 0 });
    });
    list.forEach(function (p) { p.repeated = count[p.key] > 1; });
    return list;
  }

  function breakdown(input) {
    var s = String(input == null ? '' : input).trim();
    if (s === '') return { error: 'URL を入れてください' };
    if (s.length > 100000) return { error: '長すぎます（10 万文字まで）' };
    var u;
    try { u = new URL(s); } catch (e) { return { error: 'URL として読めません。https:// のようにスキームから書いてください' }; }
    var hier = u.pathname.charAt(0) === '/';
    var r = {
      href: u.href,
      normalized: u.href !== s,
      scheme: u.protocol.replace(/:$/, ''),
      username: u.username,
      password: u.password,
      hostname: u.hostname,
      hostUnicode: u.hostname ? hostToUnicode(u.hostname) : '',
      port: u.port,
      defaultPort: DEFAULT_PORTS[u.protocol] || '',
      origin: u.origin,
      path: u.pathname,
      segments: hier ? u.pathname.slice(1).split('/').map(function (seg) { return { raw: seg, text: decode(seg).text }; }) : null,
      query: parseQuery(u.search),
      search: u.search,
      fragment: u.hash.replace(/^#/, ''),
      fragmentText: decode(u.hash.replace(/^#/, '')).text
    };
    r.usernameText = decode(u.username).text;
    r.passwordText = decode(u.password).text;
    return r;
  }

  // ---------- クエリ文字列を作る ----------
  function buildQuery(text, opt) {
    opt = opt || {};
    var method = opt.space === 'pct' ? 'rfc3986' : 'form';
    var lines = String(text == null ? '' : text).split(/\r\n|\r|\n/);
    var parts = [], errors = [];
    if (lines.length > MAX_LINES) return { error: '行が多すぎます（' + MAX_LINES.toLocaleString('en-US') + ' 行まで）' };
    lines.forEach(function (line, n) {
      if (line.trim() === '') return;
      var eq = line.indexOf('=');
      var k = encode(eq < 0 ? line : line.slice(0, eq), method);
      var v = eq < 0 ? { text: '' } : encode(line.slice(eq + 1), method);
      if (k.error || v.error) { errors.push((n + 1) + '行目：' + (k.error || v.error)); return; }
      parts.push(eq < 0 ? k.text : k.text + '=' + v.text);
    });
    var q = parts.join('&');
    return { text: (opt.question && q ? '?' : '') + q, count: parts.length, errors: errors };
  }

  var api = {
    encode: encode, decode: decode, diffChars: diffChars, breakdown: breakdown, parseQuery: parseQuery,
    buildQuery: buildQuery, punyDecode: punyDecode, hostToUnicode: hostToUnicode,
    METHODS: METHODS, ORDER: ORDER, MAX_CHARS: MAX_CHARS, MAX_LINES: MAX_LINES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UrlEnc = api;
})(typeof window !== 'undefined' ? window : this);
