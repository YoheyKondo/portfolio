/* ハッシュ計算：画面に依存しない処理。ブラウザでは window.HashGen、Node では module.exports で使う。
   MD5 と CRC32 は Web Crypto API（crypto.subtle）にないため自前で計算する。
   SHA の各種と HMAC-SHA は crypto.subtle を引数で受け取って使う（https でないページでは使えないため、呼び出し側が有無を確かめる） */
(function (root) {
  'use strict';

  var MAX_FILE_BYTES = 200 * 1024 * 1024; // 画面が固まらず、端末のメモリに収まる目安
  var MAX_TEXT_CHARS = 5000000;
  var SHA = { 'SHA-1': 64, 'SHA-256': 64, 'SHA-384': 128, 'SHA-512': 128 }; // アルゴリズムとブロックの長さ（バイト）
  var DIGEST_BYTES = { MD5: 16, 'SHA-1': 20, 'SHA-256': 32, 'SHA-384': 48, 'SHA-512': 64, CRC32: 4 };

  function utf8(text) { return new TextEncoder().encode(String(text)); }

  // ---------- MD5（RFC 1321）。大きなファイルを少しずつ渡せるよう、update と digest に分ける ----------
  var K = new Int32Array(64);
  for (var ki = 0; ki < 64; ki++) K[ki] = Math.floor(Math.abs(Math.sin(ki + 1)) * 4294967296) | 0;
  var S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];

  function Md5() {
    this.h = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]);
    this.buf = new Uint8Array(64);
    this.bufLen = 0;
    this.length = 0;
    this.w = new Int32Array(16);
  }
  Md5.prototype.block = function (src, off) {
    var w = this.w, h = this.h;
    for (var i = 0; i < 16; i++) {
      var o = off + i * 4;
      w[i] = src[o] | (src[o + 1] << 8) | (src[o + 2] << 16) | (src[o + 3] << 24);
    }
    var a = h[0], b = h[1], c = h[2], d = h[3];
    for (var j = 0; j < 64; j++) {
      var f, g;
      if (j < 16) { f = (b & c) | (~b & d); g = j; }
      else if (j < 32) { f = (d & b) | (~d & c); g = (5 * j + 1) & 15; }
      else if (j < 48) { f = b ^ c ^ d; g = (3 * j + 5) & 15; }
      else { f = c ^ (b | ~d); g = (7 * j) & 15; }
      var t = (a + f + K[j] + w[g]) | 0;
      a = d; d = c; c = b;
      b = (b + ((t << S[j]) | (t >>> (32 - S[j])))) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
  };
  Md5.prototype.update = function (bytes) {
    var i = 0, n = bytes.length;
    this.length += n;
    if (this.bufLen) {
      while (i < n && this.bufLen < 64) this.buf[this.bufLen++] = bytes[i++];
      if (this.bufLen < 64) return this;
      this.block(this.buf, 0);
      this.bufLen = 0;
    }
    for (; i + 64 <= n; i += 64) this.block(bytes, i);
    while (i < n) this.buf[this.bufLen++] = bytes[i++];
    return this;
  };
  Md5.prototype.digest = function () {
    var bits = this.length * 8;
    var tail = new Uint8Array(((this.bufLen + 8) >> 6) * 64 + 64 - this.bufLen);
    tail[0] = 0x80;
    var p = tail.length - 8;
    var lo = bits % 4294967296, hi = Math.floor(bits / 4294967296);
    for (var i = 0; i < 4; i++) { tail[p + i] = (lo >>> (8 * i)) & 255; tail[p + 4 + i] = (hi >>> (8 * i)) & 255; }
    var len = this.length;
    this.update(tail);
    this.length = len;
    var out = new Uint8Array(16);
    for (var k = 0; k < 4; k++) for (var m = 0; m < 4; m++) out[k * 4 + m] = (this.h[k] >>> (8 * m)) & 255;
    return out;
  };
  function md5(bytes) { return new Md5().update(bytes).digest(); }

  // ---------- HMAC-MD5（RFC 2104） ----------
  function hmacKeyBlock(key, blockLen, hashFn) {
    var k = key.length > blockLen ? hashFn(key) : key;
    var block = new Uint8Array(blockLen);
    block.set(k);
    return block;
  }
  function xorPad(block, v) {
    var out = new Uint8Array(block.length);
    for (var i = 0; i < block.length; i++) out[i] = block[i] ^ v;
    return out;
  }
  function HmacMd5(key) {
    this.kb = hmacKeyBlock(key, 64, md5);
    this.inner = new Md5().update(xorPad(this.kb, 0x36));
  }
  HmacMd5.prototype.update = function (bytes) { this.inner.update(bytes); return this; };
  HmacMd5.prototype.digest = function () {
    return new Md5().update(xorPad(this.kb, 0x5c)).update(this.inner.digest()).digest();
  };
  function hmacMd5(key, bytes) { return new HmacMd5(key).update(bytes).digest(); }

  // ---------- CRC32（RFC 1952 の 8 節と同じ、多項式 0xEDB88320・初期値と最後の反転あり） ----------
  var CRC_TABLE = new Int32Array(256);
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var b = 0; b < 8; b++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[n] = c;
  }
  // prev に前の結果を渡すと、続きから計算する（ファイルを少しずつ読むとき）
  function crc32(bytes, prev) {
    var crc = (prev || 0) ^ -1;
    for (var i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    return (crc ^ -1) >>> 0;
  }
  function crc32Bytes(v) { return new Uint8Array([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]); }

  // ---------- SHA（crypto.subtle） ----------
  function shaDigest(subtle, alg, bytes) {
    return subtle.digest(alg, bytes).then(function (buf) { return new Uint8Array(buf); });
  }
  function concat(a, b) {
    var out = new Uint8Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  }
  /* 鍵が空のときは、実装によっては importKey が DataError になる（Node.js で確かめた）ため、
     RFC 2104 の式どおり digest を 2 回使って組み立てる（空の鍵は 0 を並べたブロックと同じ） */
  function shaHmac(subtle, alg, key, bytes) {
    if (!key.length) {
      var kb = new Uint8Array(SHA[alg]);
      return shaDigest(subtle, alg, concat(xorPad(kb, 0x36), bytes)).then(function (inner) {
        return shaDigest(subtle, alg, concat(xorPad(kb, 0x5c), inner));
      });
    }
    return subtle.importKey('raw', key, { name: 'HMAC', hash: alg }, false, ['sign'])
      .then(function (k) { return subtle.sign('HMAC', k, bytes); })
      .then(function (buf) { return new Uint8Array(buf); });
  }

  // ---------- 書き出し ----------
  var HEX = '0123456789abcdef';
  function toHex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
    return s;
  }
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function toBase64(bytes) {
    var out = '', i = 0;
    for (; i + 2 < bytes.length; i += 3) {
      var v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out += B64[v >> 18] + B64[(v >> 12) & 63] + B64[(v >> 6) & 63] + B64[v & 63];
    }
    var rest = bytes.length - i;
    if (rest === 1) { var x = bytes[i] << 16; out += B64[x >> 18] + B64[(x >> 12) & 63] + '=='; }
    else if (rest === 2) { var y = (bytes[i] << 16) | (bytes[i + 1] << 8); out += B64[y >> 18] + B64[(y >> 12) & 63] + B64[(y >> 6) & 63] + '='; }
    return out;
  }
  function format(bytes, how) {
    if (how === 'b64') return toBase64(bytes);
    var h = toHex(bytes);
    return how === 'upper' ? h.toUpperCase() : h;
  }

  // 鍵を 16 進数で書いたとき（テストベクタの 0x0b0b… など）
  function parseHexKey(text) {
    var s = String(text).replace(/\s+/g, '').replace(/^0x/i, '');
    if (/[^0-9a-f]/i.test(s)) return { error: '16 進数でない文字があります' };
    if (s.length % 2) return { error: '16 進数の桁数が奇数です（2 桁で 1 バイト）' };
    var out = new Uint8Array(s.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
    return { bytes: out };
  }

  /* 期待するチェックサムと結果を比べる。16 進数は大文字・小文字と空白・コロンを無視し、
     sha256sum の「値  ファイル名」や BSD の「SHA256 (ファイル名) = 値」の形からは値だけを取り出す。
     Base64 は大文字・小文字に意味があるので、空白だけを除いてそのまま比べる */
  var LENGTHS = [8, 32, 40, 64, 96, 128];
  function normalizeExpected(input) {
    var s = String(input == null ? '' : input).trim();
    var note = '';
    var m = /^([0-9a-fA-F]+)\s+\*?\S.*$/.exec(s);
    if (m && LENGTHS.indexOf(m[1].length) >= 0 && /[^0-9a-fA-F\s]/.test(s.slice(m[1].length))) {
      s = m[1];
      note = 'sha256sum などの「値  ファイル名」の形から、値だけを取り出しました';
    } else if ((m = /^[A-Za-z0-9-]+\s*\(.*\)\s*=\s*([0-9a-fA-F]+)$/.exec(s))) {
      s = m[1];
      note = '「SHA256 (ファイル名) = 値」の形から、値だけを取り出しました';
    }
    var compact = s.replace(/\s+/g, '');
    var hexish = compact.replace(/:/g, '');
    if (/^[0-9a-fA-F]+$/.test(hexish)) return { kind: 'hex', value: hexish.toLowerCase(), note: note };
    return { kind: 'b64', value: compact, note: note };
  }
  function compare(input, results) {
    var e = normalizeExpected(input);
    if (!e.value) return { empty: true, matches: [] };
    var matches = results.filter(function (r) {
      if (!r.bytes) return false;
      return e.kind === 'hex' ? toHex(r.bytes) === e.value : toBase64(r.bytes) === e.value;
    }).map(function (r) { return r.name; });
    return { kind: e.kind, value: e.value, note: e.note, matches: matches };
  }

  var api = {
    utf8: utf8, md5: md5, Md5: Md5, hmacMd5: hmacMd5, HmacMd5: HmacMd5, crc32: crc32, crc32Bytes: crc32Bytes,
    shaDigest: shaDigest, shaHmac: shaHmac, toHex: toHex, toBase64: toBase64, format: format,
    parseHexKey: parseHexKey, normalizeExpected: normalizeExpected, compare: compare,
    SHA_ALGS: Object.keys(SHA), DIGEST_BYTES: DIGEST_BYTES, MAX_FILE_BYTES: MAX_FILE_BYTES, MAX_TEXT_CHARS: MAX_TEXT_CHARS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HashGen = api;
})(typeof window !== 'undefined' ? window : this);
