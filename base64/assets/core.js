/* Base64変換：画面に依存しない処理。ブラウザでは window.B64、Node では module.exports で使う。
   btoa / atob は Latin-1 の文字しか扱えず、日本語を通すと例外になるため、バイト列から自前で変換する */
(function (root) {
  'use strict';

  var STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var URL_SAFE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  var MAX_BYTES = 20 * 1024 * 1024; // 画面が固まらない範囲の上限

  function utf8Encode(text) { return new TextEncoder().encode(String(text)); }

  // UTF-8 として正しくないバイト列は null（文字化けした文字列を結果として見せないため）
  function utf8Decode(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { return null; }
  }

  function encodeBytes(bytes, opt) {
    opt = opt || {};
    var abc = opt.urlSafe ? URL_SAFE : STD;
    var pad = opt.pad !== false;
    var out = [];
    var i = 0, n = bytes.length;
    for (; i + 2 < n; i += 3) {
      var v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out.push(abc[(v >> 18) & 63] + abc[(v >> 12) & 63] + abc[(v >> 6) & 63] + abc[v & 63]);
    }
    if (n - i === 1) {
      var a = bytes[i] << 16;
      out.push(abc[(a >> 18) & 63] + abc[(a >> 12) & 63] + (pad ? '==' : ''));
    } else if (n - i === 2) {
      var b = (bytes[i] << 16) | (bytes[i + 1] << 8);
      out.push(abc[(b >> 18) & 63] + abc[(b >> 12) & 63] + abc[(b >> 6) & 63] + (pad ? '=' : ''));
    }
    var s = out.join('');
    var wrap = opt.wrap | 0;
    if (wrap > 0) {
      var lines = [];
      for (var k = 0; k < s.length; k += wrap) lines.push(s.slice(k, k + wrap));
      s = lines.join('\r\n');
    }
    return s;
  }

  function encodeText(text, opt) { return encodeBytes(utf8Encode(text), opt); }

  /* デコードの前に、よくある形の違いをそろえる。
     data URL の頭、改行や空白、URL-safe の - と _、省かれた = を受け付ける */
  function normalize(input) {
    var s = String(input);
    var info = { dataUrl: null, urlSafe: false, padAdded: 0, spaces: false };
    var m = /^\s*data:([^,;]*)((?:;[^,;]*)*?);base64,/i.exec(s);
    if (m) { info.dataUrl = m[1] || 'text/plain'; s = s.slice(m[0].length); }
    if (/\s/.test(s)) { info.spaces = true; s = s.replace(/\s+/g, ''); }
    if (/[-_]/.test(s)) { info.urlSafe = true; s = s.replace(/-/g, '+').replace(/_/g, '/'); }
    var body = s.replace(/=+$/, '');
    var rem = body.length % 4;
    if (rem === 2 || rem === 3) {
      var need = 4 - rem;
      var had = s.length - body.length;
      if (had < need) info.padAdded = need - had;
      s = body + '===='.slice(0, need);
    }
    return { text: s, info: info };
  }

  function decodeToBytes(input) {
    var norm = normalize(input);
    var s = norm.text;
    if (s === '') return { bytes: new Uint8Array(0), info: norm.info };
    var bad = /[^A-Za-z0-9+/=]/.exec(s);
    if (bad) return { error: 'Base64 に使えない文字「' + bad[0] + '」があります（' + (bad.index + 1) + '文字目、空白を除いて数えた位置）' };
    var eq = s.indexOf('=');
    if (eq >= 0 && eq < s.length - 2) return { error: '途中に「=」があります。= は末尾の埋め草にだけ使います' };
    if (s.length % 4 === 1) return { error: '文字数が合いません。末尾が欠けているか、余分な文字があります' };
    if (s.length * 3 / 4 > MAX_BYTES) return { error: '大きすぎます（20MB まで）' };
    var body = s.replace(/=+$/, '');
    var out = new Uint8Array(Math.floor(body.length * 3 / 4));
    var o = 0, buf = 0, bits = 0;
    for (var i = 0; i < body.length; i++) {
      buf = (buf << 6) | STD.indexOf(body[i]);
      bits += 6;
      if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 255; }
    }
    return { bytes: out.subarray(0, o), info: norm.info };
  }

  function decodeText(input) {
    var r = decodeToBytes(input);
    if (r.error) return r;
    var text = utf8Decode(r.bytes);
    return { bytes: r.bytes, info: r.info, text: text };
  }

  function toHex(bytes, max) {
    var n = Math.min(bytes.length, max || bytes.length);
    var parts = [];
    for (var i = 0; i < n; i++) parts.push((bytes[i] < 16 ? '0' : '') + bytes[i].toString(16));
    return parts.join(' ') + (n < bytes.length ? ' …' : '');
  }

  function dataUrl(mime, bytes) { return 'data:' + (mime || 'application/octet-stream') + ';base64,' + encodeBytes(bytes); }

  // 先頭のバイトから、よくあるファイルの形式を推し量る（保存するときの拡張子の目安）
  var SIGS = [
    { ext: 'png', mime: 'image/png', sig: [0x89, 0x50, 0x4e, 0x47] },
    { ext: 'jpg', mime: 'image/jpeg', sig: [0xff, 0xd8, 0xff] },
    { ext: 'gif', mime: 'image/gif', sig: [0x47, 0x49, 0x46, 0x38] },
    { ext: 'pdf', mime: 'application/pdf', sig: [0x25, 0x50, 0x44, 0x46] },
    { ext: 'zip', mime: 'application/zip', sig: [0x50, 0x4b, 0x03, 0x04] },
    { ext: 'gz', mime: 'application/gzip', sig: [0x1f, 0x8b] },
    { ext: 'webp', mime: 'image/webp', sig: [0x52, 0x49, 0x46, 0x46] }
  ];
  function sniff(bytes) {
    for (var i = 0; i < SIGS.length; i++) {
      var s = SIGS[i].sig, ok = bytes.length >= s.length;
      for (var j = 0; ok && j < s.length; j++) if (bytes[j] !== s[j]) ok = false;
      if (ok) return { ext: SIGS[i].ext, mime: SIGS[i].mime };
    }
    return { ext: 'bin', mime: 'application/octet-stream' };
  }

  var api = { encodeBytes: encodeBytes, encodeText: encodeText, decodeToBytes: decodeToBytes, decodeText: decodeText, normalize: normalize, utf8Encode: utf8Encode, utf8Decode: utf8Decode, toHex: toHex, dataUrl: dataUrl, sniff: sniff, MAX_BYTES: MAX_BYTES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.B64 = api;
})(typeof window !== 'undefined' ? window : this);
