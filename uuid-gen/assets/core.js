/* UUID生成：画面に依存しない処理。ブラウザでは window.UuidGen、Node では module.exports で使う。
   乱数は呼び出し側から randomBytes(n) として受け取る（ブラウザは crypto.getRandomValues、テストは決まったバイト列）。
   128 ビットの値は BigInt で扱う。Number では 53 ビットを超える桁が丸められるため */
(function (root) {
  'use strict';

  var HEX = '0123456789abcdef';
  var CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  var MAX_COUNT = 1000;
  var MAX_TS48 = 281474976710655; // 2^48 - 1 ミリ秒（西暦 10889 年）
  // UUID v1 / v6 の時刻（1582-10-15 からの 100 ナノ秒）と UNIX 時間の差
  var GREGORIAN_OFFSET = 122192928000000000n;

  function toHex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
    return s;
  }
  function hyphenate(hex) {
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  }
  function bytesToBig(bytes) {
    var v = 0n;
    for (var i = 0; i < bytes.length; i++) v = (v << 8n) | BigInt(bytes[i]);
    return v;
  }

  // ---------- v4 ----------
  function v4(randomBytes) {
    var b = randomBytes(16);
    b[6] = (b[6] & 0x0f) | 0x40; // version 4
    b[8] = (b[8] & 0x3f) | 0x80; // variant 10
    return hyphenate(toHex(b));
  }

  /* ---------- v7（RFC 9562 の 6.2 節 Method 1：rand_a の 12 ビットを専用のカウンターにする） ----------
     ミリ秒が変わったらカウンターを乱数で初期化する。上限まで余裕を残すため、いちばん上のビットは 0 にする。
     同じミリ秒の中ではカウンターを 1 ずつ増やすので、作った順に並ぶ。カウンターがあふれたら、
     時刻を 1 ミリ秒先へ進める（RFC が認める扱い。止めて待つと画面が固まるため）。
     時計が戻ったときも、最後に使った時刻より前には戻さない */
  function createV7(randomBytes, now) {
    var lastTs = -1, counter = 0;
    return function next() {
      var ts = Math.floor(now());
      var r = randomBytes(10);
      if (ts > lastTs) {
        lastTs = ts;
        counter = ((r[0] & 0x07) << 8) | r[1]; // 11 ビットの乱数
      } else {
        counter++;
        if (counter > 0xfff) {
          lastTs++;
          counter = ((r[0] & 0x07) << 8) | r[1];
        }
      }
      if (lastTs > MAX_TS48) throw new Error('時刻が UUID v7 で表せる範囲（西暦 10889 年）を超えています');
      var b = new Uint8Array(16);
      var t = lastTs;
      for (var i = 5; i >= 0; i--) { b[i] = t % 256; t = Math.floor(t / 256); }
      b[6] = 0x70 | (counter >> 8);
      b[7] = counter & 0xff;
      b[8] = 0x80 | (r[2] & 0x3f);
      for (var k = 9; k < 16; k++) b[k] = r[k - 6];
      return hyphenate(toHex(b));
    };
  }

  /* ---------- ULID（48 ビットのミリ秒 + 80 ビットの乱数、Crockford の Base32 で 26 文字） ----------
     同じミリ秒の中では、仕様のとおり乱数の部分を 1 増やして作った順に並べる。あふれたら仕様に従いエラーにする */
  function encodeUlid(value) {
    var s = '';
    for (var i = 0; i < 26; i++) { s = CROCKFORD[Number(value & 31n)] + s; value >>= 5n; }
    return s;
  }
  var RAND80_MAX = (1n << 80n) - 1n;
  function createUlid(randomBytes, now) {
    var lastTs = -1, rand = 0n;
    return function next() {
      var ts = Math.floor(now());
      if (ts > MAX_TS48) throw new Error('時刻が ULID で表せる範囲を超えています');
      if (ts > lastTs) {
        lastTs = ts;
        rand = bytesToBig(randomBytes(10));
      } else {
        if (rand === RAND80_MAX) throw new Error('同じミリ秒の中で作れる ULID の数を超えました');
        rand += 1n;
      }
      return encodeUlid((BigInt(lastTs) << 80n) | rand);
    };
  }

  // ---------- 書き出しの形 ----------
  function formatId(id, opt) {
    opt = opt || {};
    var s = id;
    if (opt.kind !== 'ulid') {
      if (opt.noHyphen) s = s.replace(/-/g, '');
      if (opt.braces) s = '{' + s + '}';
    }
    return opt.upper ? s.toUpperCase() : s.toLowerCase();
  }
  function layout(ids, how) {
    if (how === 'json') return JSON.stringify(ids, null, 2);
    if (how === 'sql') return '(' + ids.map(function (s) { return "'" + s + "'"; }).join(', ') + ')';
    return ids.join('\n');
  }

  function clampCount(v) {
    var n = Math.floor(Number(v));
    if (!isFinite(n) || n < 1) return 1;
    return Math.min(n, MAX_COUNT);
  }

  // ---------- 読み取り ----------
  var VERSION_NAMES = {
    1: '時刻と MAC アドレス', 2: 'DCE Security', 3: '名前から作る（MD5）', 4: 'ランダム',
    5: '名前から作る（SHA-1）', 6: '並べ替えた時刻', 7: 'UNIX 時刻（ミリ秒）', 8: '独自の形式（中身は実装しだい）'
  };

  function variantOf(byte8) {
    if ((byte8 & 0x80) === 0) return { bits: '0', name: 'NCS 互換（予約）' };
    if ((byte8 & 0xc0) === 0x80) return { bits: '10', name: 'RFC 9562（OSF DCE）' };
    if ((byte8 & 0xe0) === 0xc0) return { bits: '110', name: 'Microsoft 互換（予約）' };
    return { bits: '111', name: '将来のための予約' };
  }

  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }

  // ミリ秒と、その下の 100 ナノ秒の桁（v1 / v6 用）から ISO 8601 と日本時間を作る
  var jstFmt = null;
  function times(ms, sub100ns) {
    var d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    var frac = sub100ns === undefined ? '' : String(sub100ns);
    var iso = d.toISOString();
    if (frac) iso = iso.replace(/Z$/, frac + 'Z');
    if (!jstFmt) {
      jstFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', timeZoneName: 'longOffset' });
    }
    var p = {};
    jstFmt.formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    var off = (p.timeZoneName || '').replace(/^GMT/, '') || '+00:00';
    var jst = pad(p.year, 4) + '-' + pad(p.month, 2) + '-' + pad(p.day, 2) + ' ' + pad(p.hour, 2) + ':' + pad(p.minute, 2) + ':' + pad(p.second, 2) + '.' + pad(d.getUTCMilliseconds(), 3) + frac + ' ' + off;
    return { utc: iso, jst: jst, ms: ms };
  }

  function decodeUlid(s) {
    var up = s.toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0');
    var v = 0n;
    for (var i = 0; i < up.length; i++) {
      var k = CROCKFORD.indexOf(up[i]);
      if (k < 0) return { error: 'ULID に使えない文字「' + s[i] + '」があります（' + (i + 1) + '文字目）' };
      v = (v << 5n) | BigInt(k);
    }
    if (CROCKFORD.indexOf(up[0]) > 7) return { error: 'ULID の 1 文字目は 0〜7 です（128 ビットを超えます）' };
    var ms = Number(v >> 80n);
    var bytes = new Uint8Array(16);
    for (var j = 15; j >= 0; j--) { bytes[j] = Number(v & 255n); v >>= 8n; }
    return { kind: 'ulid', canonical: up, hex: toHex(bytes), time: times(ms), randomHex: toHex(bytes.subarray(6)) };
  }

  function parse(input) {
    var raw = String(input == null ? '' : input).trim();
    if (raw === '') return { error: 'UUID を入れてください' };
    var s = raw.replace(/^urn:uuid:/i, '');
    if (/^\{.*\}$/.test(s)) s = s.slice(1, -1);
    if (/^[0-9A-Za-z]{26}$/.test(s)) return decodeUlid(s); // UUID は 32 桁なので、26 文字なら ULID として読む
    var bad = /[^0-9a-fA-F-]/.exec(s);
    if (bad) return { error: '16 進数でない文字「' + bad[0] + '」があります（' + (bad.index + 1) + '文字目）' };
    var hex = s.replace(/-/g, '');
    if (hex.length !== 32) return { error: '16 進数が ' + hex.length + ' 桁です（UUID は 32 桁）' };
    if (s.indexOf('-') >= 0 && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) {
      return { error: 'ハイフンの位置が違います（8-4-4-4-12 桁に区切ります）' };
    }
    hex = hex.toLowerCase();
    var b = new Uint8Array(16);
    for (var i = 0; i < 16; i++) b[i] = parseInt(hex.substr(i * 2, 2), 16);
    var r = { kind: 'uuid', canonical: hyphenate(hex), hex: hex };
    if (/^0{32}$/.test(hex)) { r.special = 'nil'; return r; }
    if (/^f{32}$/.test(hex)) { r.special = 'max'; return r; }
    r.variant = variantOf(b[8]);
    if (r.variant.bits !== '10') return r; // バージョンの欄は RFC 9562 の variant のときだけ意味を持つ
    r.version = b[6] >> 4;
    r.versionName = VERSION_NAMES[r.version] || '定められていない版';
    if (r.version === 1 || r.version === 6) {
      var ts;
      if (r.version === 1) {
        // time_low（32）・time_mid（16）・time_hi（12）の順に並ぶので、上の桁から組み直す
        ts = (BigInt(((b[6] & 0x0f) << 8) | b[7]) << 48n) | (BigInt((b[4] << 8) | b[5]) << 32n) | bytesToBig(b.subarray(0, 4));
      } else {
        ts = (bytesToBig(b.subarray(0, 4)) << 28n) | (BigInt((b[4] << 8) | b[5]) << 12n) | BigInt(((b[6] & 0x0f) << 8) | b[7]);
      }
      var unix100 = ts - GREGORIAN_OFFSET;
      var msBig = unix100 / 10000n, rem = unix100 % 10000n;
      if (rem < 0n) { msBig -= 1n; rem += 10000n; }
      r.time = times(Number(msBig), pad(Number(rem), 4)); // ミリ秒より下の 100 ナノ秒単位の 4 桁
      r.time.raw = ts.toString();
      r.clockSeq = ((b[8] & 0x3f) << 8) | b[9];
      r.node = toHex(b.subarray(10)).replace(/(..)(?!$)/g, '$1:');
      r.nodeRandom = (b[10] & 1) === 1; // マルチキャストのビットが立っていれば、MAC ではなく乱数
    } else if (r.version === 7) {
      var ms = 0;
      for (var k = 0; k < 6; k++) ms = ms * 256 + b[k];
      r.time = times(ms);
    }
    return r;
  }

  var api = {
    v4: v4, createV7: createV7, createUlid: createUlid, encodeUlid: encodeUlid, formatId: formatId, layout: layout,
    clampCount: clampCount, parse: parse, toHex: toHex, MAX_COUNT: MAX_COUNT, CROCKFORD: CROCKFORD
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UuidGen = api;
})(typeof window !== 'undefined' ? window : this);
