// エヒロイの、画面に依存しない処理。URL の見分け、設定の読み直し、保存するファイル名、ZIP（無圧縮）の組み立て。
// 中継（../worker/index.mjs）も同じ規則で URL を確かめる。ここでも確かめるのは、送る前に打ち間違いを知らせるため。
(function () {
  'use strict';

  const ENTRY_HOSTS = ['ameblo.jp', 's.ameblo.jp'];
  const ENTRY_PATH = /^\/([A-Za-z0-9_-]{1,64})\/entry-(\d{6,15})\.html$/;
  const IG_HOSTS = ['instagram.com', 'www.instagram.com'];
  const IG_PATH = /^\/(p|reel)\/([A-Za-z0-9_-]{5,40})\/?$/;

  function safeUrl(raw) {
    try { return new URL(String(raw == null ? '' : raw).trim()); } catch (e) { return null; }
  }

  // 貼られた URL が何か。ameblo（記事）/ instagram（投稿）/ other / empty
  function classifyInput(raw) {
    const text = String(raw == null ? '' : raw).trim();
    if (!text) return { kind: 'empty' };
    const u = safeUrl(text);
    if (!u || !['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port) return { kind: 'other' };
    const host = u.hostname.toLowerCase();
    if (ENTRY_HOSTS.includes(host)) {
      const m = u.pathname.match(ENTRY_PATH);
      if (!m) return { kind: 'ameblo-not-entry' };
      return { kind: 'ameblo', blogId: m[1], entryId: m[2], url: 'https://ameblo.jp/' + m[1] + '/entry-' + m[2] + '.html' };
    }
    if (IG_HOSTS.includes(host)) {
      const m = u.pathname.match(IG_PATH);
      if (!m) return { kind: 'instagram-not-post' };
      // Instagram 公式の埋め込みの URL（画像を取り出さず、Instagram の画面のまま見るだけ）
      return { kind: 'instagram', type: m[1], code: m[2], embedUrl: 'https://www.instagram.com/' + m[1] + '/' + m[2] + '/embed/' };
    }
    return { kind: 'other' };
  }

  // 中継の URL。https だけ（手元で wrangler dev を試すときの localhost は http も可）。クエリ・# は付けない
  function normalizeRelayUrl(raw) {
    const u = safeUrl(raw);
    if (!u || u.username || u.password || u.search || u.hash) return null;
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null;
    return u.origin + u.pathname.replace(/\/+$/, '');
  }

  // localStorage から読んだ値を、想定の形に直す。形が違えば既定値
  function sanitizeSettings(v) {
    const out = { relay: '', key: '' };
    if (!v || typeof v !== 'object') return out;
    if (typeof v.relay === 'string') out.relay = normalizeRelayUrl(v.relay) || '';
    if (typeof v.key === 'string' && v.key.length <= 200) out.key = v.key;
    return out;
  }

  function parseSettings(text) {
    try { return sanitizeSettings(JSON.parse(text)); } catch (e) { return sanitizeSettings(null); }
  }

  // 中継の答えを確かめる。形が違えば null
  function parseEntryResponse(v) {
    if (!v || typeof v !== 'object' || !Array.isArray(v.images)) return null;
    if (typeof v.blogId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(v.blogId)) return null;
    if (typeof v.entryId !== 'string' || !/^\d{6,15}$/.test(v.entryId)) return null;
    const images = v.images.filter(function (s) {
      return typeof s === 'string' && /^https:\/\/stat\.ameba\.jp\/user_images\/[A-Za-z0-9_/-]+\.(jpe?g|png|gif|webp)$/i.test(s);
    }).slice(0, 300);
    return { blogId: v.blogId, entryId: v.entryId, title: typeof v.title === 'string' ? v.title.slice(0, 200) : '', images: images };
  }

  function extOf(url) {
    const m = String(url).match(/\.(jpe?g|png|gif|webp)$/i);
    const e = m ? m[1].toLowerCase() : 'jpg';
    return e === 'jpeg' ? 'jpg' : e;
  }

  // 保存するファイル名: <ブログID>_<記事番号>_<順番2桁>.<拡張子>
  function fileName(blogId, entryId, index, url) {
    const n = String(index + 1).padStart(2, '0');
    return blogId + '_' + entryId + '_' + n + '.' + extOf(url);
  }

  let crcTable = null;
  function crc32(bytes) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTable[i] = c >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function dosTime(d) {
    return ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
  }
  function dosDate(d) {
    return (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
  }

  // 無圧縮（store）の ZIP。files: [{ name, data: Uint8Array }]。
  // Why not 圧縮する（deflate）: JPEG などはもう圧縮済みでほとんど縮まず、自前で書くと長くなる。外部ライブラリは使わない決まり
  function makeZip(files, date) {
    const when = date || new Date();
    const enc = new TextEncoder();
    const locals = [];
    const centrals = [];
    let offset = 0;
    files.forEach(function (f) {
      const name = enc.encode(f.name);
      const data = f.data;
      const crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // ファイル名は UTF-8
      local.setUint16(8, 0, true);
      local.setUint16(10, dosTime(when), true);
      local.setUint16(12, dosDate(when), true);
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      locals.push(new Uint8Array(local.buffer), name, data);

      const central = new DataView(new ArrayBuffer(46));
      central.setUint32(0, 0x02014b50, true);
      central.setUint16(4, 20, true);
      central.setUint16(6, 20, true);
      central.setUint16(8, 0x0800, true);
      central.setUint16(10, 0, true);
      central.setUint16(12, dosTime(when), true);
      central.setUint16(14, dosDate(when), true);
      central.setUint32(16, crc, true);
      central.setUint32(20, data.length, true);
      central.setUint32(24, data.length, true);
      central.setUint16(28, name.length, true);
      central.setUint32(42, offset, true);
      centrals.push(new Uint8Array(central.buffer), name);
      offset += 30 + name.length + data.length;
    });
    const centralSize = centrals.reduce(function (s, a) { return s + a.length; }, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    const parts = locals.concat(centrals, [new Uint8Array(end.buffer)]);
    const out = new Uint8Array(parts.reduce(function (s, a) { return s + a.length; }, 0));
    let p = 0;
    parts.forEach(function (a) { out.set(a, p); p += a.length; });
    return out;
  }

  const api = { classifyInput, normalizeRelayUrl, sanitizeSettings, parseSettings, parseEntryResponse, fileName, crc32, makeZip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.EHiroi = api;
})();
