/* パスワード生成：画面に依存しない処理。ブラウザでは window.PassGen、Node では module.exports で使う。
   乱数は crypto.getRandomValues だけを使う。Math.random は予測できる場合があるため、使えないときは作らない */
(function (root) {
  'use strict';

  var UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  var LOWER = 'abcdefghijklmnopqrstuvwxyz';
  var DIGITS = '0123456789';
  var SYMBOLS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'; // ASCII の記号 32 文字
  var LOOKALIKE = 'Il1|O0o';                          // 書体によって見分けにくい文字
  var MIN_LENGTH = 4, MAX_LENGTH = 128, MAX_COUNT = 50;
  var MAX_TRIES = 100000; // 「各種類を必ず含める」で作り直す回数の上限
  var SET_KEYS = ['upper', 'lower', 'digits', 'symbols'];
  var SET_NAMES = { upper: '英大文字', lower: '英小文字', digits: '数字', symbols: '記号' };

  // 記号の一覧を、ASCII の記号だけに絞って重複を除く（英数字・空白・ASCII 以外は入れない）
  function cleanSymbols(text) {
    var out = '', dropped = false;
    var s = String(text);
    for (var i = 0; i < s.length; i++) {
      var c = s[i], code = s.charCodeAt(i);
      var ok = code >= 0x21 && code <= 0x7e && !/[A-Za-z0-9]/.test(c);
      if (!ok) { dropped = true; continue; }
      if (out.indexOf(c) < 0) out += c;
    }
    return { symbols: out, dropped: dropped };
  }

  // 使う文字の集まり。似た文字を除くときは、それぞれの種類から除く（opt は normalize したもの）
  function buildSets(opt) {
    var src = { upper: UPPER, lower: LOWER, digits: DIGITS, symbols: cleanSymbols(opt.symbolList).symbols };
    return SET_KEYS.filter(function (k) { return opt[k]; }).map(function (k) {
      var chars = src[k];
      if (opt.excludeLookalike) chars = chars.split('').filter(function (c) { return LOOKALIKE.indexOf(c) < 0; }).join('');
      return { key: k, name: SET_NAMES[k], chars: chars };
    });
  }

  function validate(opt) {
    var len = opt.length;
    if (!Number.isInteger(len) || len < MIN_LENGTH || len > MAX_LENGTH) return '長さは ' + MIN_LENGTH + '〜' + MAX_LENGTH + ' 文字です';
    var count = opt.count == null ? 1 : opt.count;
    if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) return '一度に作る数は 1〜' + MAX_COUNT + ' です';
    var sets = buildSets(opt);
    if (!sets.length) return '使う文字の種類を 1 つ以上選んでください';
    for (var i = 0; i < sets.length; i++) if (!sets[i].chars.length) return sets[i].name + 'に使える文字がありません（記号の一覧を確かめてください）';
    if (opt.requireEach && len < sets.length) return '各種類を必ず含めるには、長さを ' + sets.length + ' 文字以上にしてください';
    return null;
  }

  /* 0 以上 n 未満の一様な整数。2^32 を n で割り切れる範囲（limit 未満）の値だけを使い、
     はみ出した値は捨てて引き直す（棄却サンプリング）。% n だけだと小さい値が出やすくなる */
  function makeRandom(fill) {
    var buf = new Uint32Array(256), pos = buf.length;
    function next() {
      if (pos >= buf.length) { fill(buf); pos = 0; }
      return buf[pos++];
    }
    return function randomInt(n) {
      if (!(n >= 1 && n <= 0x100000000)) throw new RangeError('n');
      var limit = Math.floor(0x100000000 / n) * n;
      var x;
      do { x = next(); } while (x >= limit);
      return x % n;
    };
  }

  // ブラウザか Node の crypto.getRandomValues。なければ null（そのときは作らない）
  function systemFill() {
    var c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (!c || typeof c.getRandomValues !== 'function') return null;
    return function (arr) { c.getRandomValues(arr); };
  }

  /* opt：length・count・upper・lower・digits・symbols（真偽）・symbolsの一覧は symbolList、
     excludeLookalike・requireEach。fill は Uint32Array を乱数で埋める関数（テストで差し替える） */
  function generate(opt, fill) {
    var o = normalize(opt);
    var err = validate(o);
    if (err) return { error: err };
    fill = fill || systemFill();
    if (!fill) return { error: 'このブラウザでは安全な乱数（crypto.getRandomValues）が使えないため、パスワードを作りません' };
    var sets = buildSets(o);
    var pool = sets.map(function (s) { return s.chars; }).join('');
    var randomInt = makeRandom(fill);
    var list = [];
    for (var n = 0; n < o.count; n++) {
      var tries = 0, pw;
      // 足りない種類を後から差し込むと、その位置や文字に偏りが出る。条件を満たすまで丸ごと作り直す
      do {
        if (++tries > MAX_TRIES) return { error: '条件を満たすパスワードを作れませんでした。長さを増やすか、条件を減らしてください' };
        pw = '';
        for (var i = 0; i < o.length; i++) pw += pool[randomInt(pool.length)];
      } while (o.requireEach && !hasEach(pw, sets));
      list.push(pw);
    }
    return { passwords: list, entropy: entropy(o), poolSize: pool.length };
  }

  function hasEach(pw, sets) {
    return sets.every(function (s) {
      for (var i = 0; i < pw.length; i++) if (s.chars.indexOf(pw[i]) >= 0) return true;
      return false;
    });
  }

  function normalize(opt) {
    opt = opt || {};
    return {
      length: opt.length, count: opt.count == null ? 1 : opt.count,
      upper: !!opt.upper, lower: !!opt.lower, digits: !!opt.digits, symbols: !!opt.symbols,
      symbolList: opt.symbolList == null ? SYMBOLS : String(opt.symbolList),
      excludeLookalike: !!opt.excludeLookalike, requireEach: !!opt.requireEach
    };
  }

  // BigInt の 2 を底とする対数（上位 53 ビットで近似）
  function log2Big(n) {
    if (n <= 0n) return -Infinity;
    var bits = n.toString(2).length;
    if (bits <= 53) return Math.log2(Number(n));
    var top = Number(n >> BigInt(bits - 53));
    return Math.log2(top) + (bits - 53);
  }

  /* 情報量（ビット）。作りうるパスワードの数の log2。
     各種類を必ず含めるときは、包除原理で「どれかの種類が欠けたもの」を除いた数で計算する */
  function entropy(opt) {
    var o = normalize(opt);
    if (validate(o)) return null;
    var sets = buildSets(o);
    var L = BigInt(o.length), total = 0n;
    var pool = sets.reduce(function (a, s) { return a + s.chars.length; }, 0);
    if (!o.requireEach) return { bits: o.length * Math.log2(pool), combinations: BigInt(pool) ** L };
    var k = sets.length;
    for (var mask = 0; mask < (1 << k); mask++) {
      var size = pool, odd = false;
      for (var j = 0; j < k; j++) if (mask & (1 << j)) { size -= sets[j].chars.length; odd = !odd; }
      var term = BigInt(size) ** L;
      total += odd ? -term : term;
    }
    return { bits: log2Big(total), combinations: total };
  }

  // 強さの目安（このツールで決めた区切り。README に書いた）
  function strength(bits) {
    if (bits == null) return null;
    if (bits < 40) return { level: 1, label: '弱い' };
    if (bits < 64) return { level: 2, label: 'ふつう' };
    if (bits < 100) return { level: 3, label: '強い' };
    return { level: 4, label: 'とても強い' };
  }

  var api = {
    generate: generate, entropy: entropy, strength: strength, makeRandom: makeRandom, buildSets: function (opt) { return buildSets(normalize(opt)); },
    cleanSymbols: cleanSymbols, validate: function (opt) { return validate(normalize(opt)); }, hasEach: hasEach, systemFill: systemFill,
    UPPER: UPPER, LOWER: LOWER, DIGITS: DIGITS, SYMBOLS: SYMBOLS, LOOKALIKE: LOOKALIKE,
    MIN_LENGTH: MIN_LENGTH, MAX_LENGTH: MAX_LENGTH, MAX_COUNT: MAX_COUNT
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PassGen = api;
})(typeof window !== 'undefined' ? window : this);
