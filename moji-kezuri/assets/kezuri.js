/* モジケズリのロジック。TrueType・OpenType（CFF）のフォントを読み、選んだ字だけが入ったフォントを作る。
   画面（app.js）からは window.Kezuri、テストからは require で使う。
   圧縮と展開（WOFF の zlib）は環境ごとに違う（ブラウザは CompressionStream、Node は zlib）ので、
   ここでは扱わず、圧縮済み・展開済みのバイト列を受け取る。
   表の形の出典: Microsoft「OpenType specification」、Adobe「The Compact Font Format Specification」（Technical Note #5176）、
   「The Type 2 Charstring Format」（#5177）、W3C「WOFF File Format 1.0」 */
(function (root) {
  'use strict';

  /* ---------- バイト列の読み書き ---------- */

  function u16(b, o) { return (b[o] << 8) | b[o + 1]; }
  function i16(b, o) { var v = u16(b, o); return v & 0x8000 ? v - 0x10000 : v; }
  function u32(b, o) { return b[o] * 0x1000000 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]); }
  function tagAt(b, o) { return String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]); }
  function put16(b, o, v) { b[o] = (v >>> 8) & 255; b[o + 1] = v & 255; }
  function put32(b, o, v) { b[o] = (v >>> 24) & 255; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; }
  function putTag(b, o, t) { for (var i = 0; i < 4; i++) b[o + i] = t.charCodeAt(i) & 255; }

  function concat(chunks) {
    var n = 0, i;
    for (i = 0; i < chunks.length; i++) n += chunks[i].length;
    var out = new Uint8Array(n), p = 0;
    for (i = 0; i < chunks.length; i++) { out.set(chunks[i], p); p += chunks[i].length; }
    return out;
  }
  function pad4(n) { return (n + 3) & ~3; }

  function fail(msg) { var e = new Error(msg); e.kezuri = true; return e; }

  /* 表の検算値（OpenType の CalcTableChecksum）。4 バイトに満たない末尾は 0 で埋めて足す */
  function checksum(b, start, len) {
    var sum = 0, end = start + len, i;
    for (i = start; i + 4 <= end; i += 4) sum = (sum + u32(b, i)) >>> 0;
    if (i < end) {
      var last = 0;
      for (var k = 0; k < 4; k++) last = last * 256 + (i + k < end ? b[i + k] : 0);
      sum = (sum + last) >>> 0;
    }
    return sum;
  }

  /* ---------- フォントの外側（sfnt・WOFF） ---------- */

  var FLAVORS = { 0x00010000: 'TrueType', 0x4f54544f: 'CFF', 0x74727565: 'TrueType' };

  /* 先頭の4バイトから形式を見分ける。'sfnt'（TTF・OTF）・'woff'・'woff2'・'collection'・'unknown' */
  function sniff(b) {
    if (!b || b.length < 12) return 'unknown';
    var t = tagAt(b, 0), v = u32(b, 0);
    if (t === 'wOFF') return 'woff';
    if (t === 'wOF2') return 'woff2';
    if (t === 'ttcf') return 'collection';
    if (FLAVORS[v]) return 'sfnt';
    return 'unknown';
  }

  function parseSfnt(b) {
    var kind = sniff(b);
    if (kind === 'woff2') throw fail('WOFF2 のフォントは読めません。元の TTF・OTF か WOFF を選んでください。');
    if (kind === 'collection') throw fail('複数のフォントをまとめたファイル（.ttc・.otc）は読めません。1つずつの TTF・OTF を選んでください。');
    if (kind !== 'sfnt') throw fail('TrueType・OpenType のフォントとして読めませんでした。');
    var flavor = u32(b, 0), n = u16(b, 4);
    if (12 + n * 16 > b.length) throw fail('フォントの表の一覧が途中で切れています。');
    var tables = {}, order = [];
    for (var i = 0; i < n; i++) {
      var d = 12 + i * 16, tag = tagAt(b, d), off = u32(b, d + 8), len = u32(b, d + 12);
      if (off + len > b.length) throw fail('フォントの「' + tag.trim() + '」表が途中で切れています。');
      tables[tag] = b.subarray(off, off + len);
      order.push(tag);
    }
    return { flavor: flavor, tables: tables, order: order };
  }

  /* WOFF の表の一覧を読む。中身の展開は呼び出し側で行い、buildSfnt に渡す */
  function readWoff(b) {
    if (sniff(b) !== 'woff' || b.length < 44) throw fail('WOFF のフォントとして読めませんでした。');
    var n = u16(b, 12), list = [];
    if (44 + n * 20 > b.length) throw fail('WOFF の表の一覧が途中で切れています。');
    for (var i = 0; i < n; i++) {
      var d = 44 + i * 20, off = u32(b, d + 4), comp = u32(b, d + 8), orig = u32(b, d + 12);
      if (off + comp > b.length || comp > orig) throw fail('WOFF の表が壊れています。');
      list.push({ tag: tagAt(b, d), data: b.subarray(off, off + comp), origLength: orig, compressed: comp < orig });
    }
    return { flavor: u32(b, 4), tables: list };
  }

  /* 表から sfnt（TTF・OTF のファイル）を組み立てる。表は名前の順に並べ、4バイトに揃え、
     head の checkSumAdjustment を全体の検算値から入れ直す */
  function buildSfnt(flavor, tables) {
    var tags = Object.keys(tables).sort(), n = tags.length;
    var es = 0; while ((2 << es) <= n) es++;
    var sr = (1 << es) * 16;
    var headerLen = 12 + n * 16, total = headerLen, i;
    for (i = 0; i < n; i++) total += pad4(tables[tags[i]].length);
    var out = new Uint8Array(total);
    put32(out, 0, flavor); put16(out, 4, n); put16(out, 6, sr); put16(out, 8, es); put16(out, 10, n * 16 - sr);
    var p = headerLen, headAt = -1;
    for (i = 0; i < n; i++) {
      var t = tags[i], data = tables[t], d = 12 + i * 16;
      out.set(data, p);
      if (t === 'head' && data.length >= 12) { headAt = p; put32(out, p + 8, 0); }
      putTag(out, d, t); put32(out, d + 4, checksum(out, p, data.length)); put32(out, d + 8, p); put32(out, d + 12, data.length);
      p += pad4(data.length);
    }
    if (headAt >= 0) put32(out, headAt + 8, (0xB1B0AFBA - checksum(out, 0, total)) >>> 0);
    return out;
  }

  /* sfnt の表を、ファイルの中の並び順で返す（WOFF にするとき、表ごとに圧縮するため） */
  function sfntTableList(b) {
    var f = parseSfnt(b), list = [];
    for (var i = 0; i < f.order.length; i++) {
      var d = 12 + i * 16;
      list.push({ tag: f.order[i], data: f.tables[f.order[i]], checksum: u32(b, d + 4) });
    }
    return list;
  }

  /* WOFF 1.0 を組み立てる。compressed[i] は list[i] の表を zlib（compress2 と同じ形）で縮めたもの。
     縮まなかった表は、仕様どおり元のまま入れる */
  function buildWoff(sfnt, compressed) {
    var flavor = u32(sfnt, 0), list = sfntTableList(sfnt);
    list.sort(function (a, b) { return a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0; });
    var byTag = {}, f = parseSfnt(sfnt), i;
    for (i = 0; i < f.order.length; i++) byTag[f.order[i]] = compressed[i];
    var n = list.length, p = 44 + n * 20, parts = [], dir = new Uint8Array(n * 20);
    for (i = 0; i < n; i++) {
      var t = list[i], c = byTag[t.tag], use = c && c.length < t.data.length ? c : t.data;
      putTag(dir, i * 20, t.tag); put32(dir, i * 20 + 4, p); put32(dir, i * 20 + 8, use.length);
      put32(dir, i * 20 + 12, t.data.length); put32(dir, i * 20 + 16, t.checksum);
      parts.push(use);
      var padLen = pad4(use.length) - use.length;
      if (padLen) parts.push(new Uint8Array(padLen));
      p += pad4(use.length);
    }
    var head = new Uint8Array(44);
    putTag(head, 0, 'wOFF'); put32(head, 4, flavor); put32(head, 8, p); put16(head, 12, n);
    put32(head, 16, sfnt.length); put16(head, 20, 1); put16(head, 22, 0);
    return concat([head, dir].concat(parts));
  }

  /* ---------- name・OS/2・maxp ---------- */

  function decodeName(b, platform) {
    var s = '', i;
    if (platform === 0 || platform === 3) {
      for (i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(u16(b, i));
    } else {
      for (i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    }
    return s;
  }

  function nameRecords(nameTable) {
    var b = nameTable, out = [];
    if (!b || b.length < 6) return out;
    var count = u16(b, 2), store = u16(b, 4);
    for (var i = 0; i < count; i++) {
      var r = 6 + i * 12;
      if (r + 12 > b.length) break;
      var pl = u16(b, r), len = u16(b, r + 8), off = store + u16(b, r + 10);
      if (off + len > b.length) continue;
      out.push({ platform: pl, encoding: u16(b, r + 2), language: u16(b, r + 4), id: u16(b, r + 6), bytes: b.subarray(off, off + len) });
    }
    return out;
  }

  /* nameID の文字列を、日本語 → 英語（米国）→ ほかの順に探す */
  function getName(recs, id) {
    var best = null, score = -1;
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.id !== id) continue;
      var s = r.platform === 3 ? (r.language === 0x411 ? 4 : r.language === 0x409 ? 3 : 2) : r.platform === 0 ? 1 : 0;
      if (r.platform === 3 && r.encoding !== 1 && r.encoding !== 10) s = 0;
      if (s > score) { score = s; best = r; }
    }
    return best ? decodeName(best.bytes, best.platform) : '';
  }

  function numGlyphsOf(font) {
    var m = font.tables.maxp;
    return m && m.length >= 6 ? u16(m, 4) : 0;
  }

  function fontInfo(font) {
    var recs = nameRecords(font.tables.name), os2 = font.tables['OS/2'], t = font.tables;
    var englishFamily = '';
    for (var i = 0; i < recs.length; i++) {
      if (recs[i].platform === 3 && recs[i].language === 0x409 && (recs[i].id === 16 || (recs[i].id === 1 && !englishFamily))) {
        englishFamily = decodeName(recs[i].bytes, 3);
      }
    }
    var copyright = getName(recs, 0);
    return {
      family: getName(recs, 16) || getName(recs, 1),
      englishFamily: englishFamily,
      subfamily: getName(recs, 17) || getName(recs, 2),
      fullName: getName(recs, 4),
      psName: getName(recs, 6),
      copyright: copyright,
      license: getName(recs, 13),
      licenseUrl: getName(recs, 14),
      reservedName: /reserved\s+font\s+names?/i.test(copyright + ' ' + getName(recs, 13)),
      fsType: os2 && os2.length >= 10 ? u16(os2, 8) : 0,
      weight: os2 && os2.length >= 6 ? u16(os2, 4) : 400,
      italic: os2 && os2.length >= 64 ? !!(u16(os2, 62) & 1) : false,
      numGlyphs: numGlyphsOf(font),
      outline: t.glyf ? 'TrueType' : t['CFF '] ? 'CFF' : t.CFF2 ? 'CFF2' : '',
      variable: !!t.fvar
    };
  }

  /* fsType（埋め込みの許可）を読み、削ってよいかを返す。
     0x0100 は「サブセット化してはいけない」、使い方の値 2 は「権利者の許可なく変更・埋め込みをしてはいけない」 */
  function permission(fsType) {
    if (fsType & 0x0100) return { ok: false, level: 'no-subset' };
    if ((fsType & 0x000F) === 2) return { ok: true, level: 'restricted' };
    if (fsType & 0x0200) return { ok: true, level: 'bitmap-only' };
    return { ok: true, level: 'ok' };
  }

  /* ---------- cmap（字 → グリフ番号） ---------- */

  function readSubtable(b, off, numGlyphs, map) {
    var fmt = u16(b, off), c, g, i;
    if (fmt === 4) {
      var segX2 = u16(b, off + 6), ends = off + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ros = deltas + segX2;
      for (var s = 0; s < segX2; s += 2) {
        var end = u16(b, ends + s), start = u16(b, starts + s), delta = u16(b, deltas + s), ro = u16(b, ros + s);
        for (c = start; c <= end && c < 0xFFFF; c++) {
          if (ro === 0) g = (c + delta) & 0xFFFF;
          else {
            var at = ros + s + ro + 2 * (c - start);
            if (at + 1 >= b.length) break;
            g = u16(b, at);
            if (g) g = (g + delta) & 0xFFFF;
          }
          if (g && g < numGlyphs && !map.has(c)) map.set(c, g);
        }
      }
    } else if (fmt === 12) {
      var groups = u32(b, off + 12);
      for (i = 0; i < groups; i++) {
        var p = off + 16 + i * 12;
        if (p + 12 > b.length) break;
        var s0 = u32(b, p), e0 = u32(b, p + 4), g0 = u32(b, p + 8);
        if (e0 - s0 > 0x10FFFF) continue;
        for (c = s0; c <= e0; c++) { g = g0 + c - s0; if (g && g < numGlyphs && !map.has(c)) map.set(c, g); }
      }
    } else if (fmt === 6) {
      var first = u16(b, off + 6), cnt = u16(b, off + 8);
      for (i = 0; i < cnt; i++) { g = u16(b, off + 10 + i * 2); if (g && g < numGlyphs && !map.has(first + i)) map.set(first + i, g); }
    } else if (fmt === 0) {
      for (i = 0; i < 256; i++) { g = b[off + 6 + i]; if (g && g < numGlyphs && !map.has(i)) map.set(i, g); }
    }
  }

  /* Unicode の字からグリフ番号への対応を読む。全文字（3,10 など）の表を先に、BMP だけの表をあとに読む */
  function readCmap(font) {
    var b = font.tables.cmap, map = new Map(), numGlyphs = numGlyphsOf(font);
    if (!b) throw fail('このフォントには字とグリフの対応表（cmap）がありません。');
    var n = u16(b, 2), subs = [];
    for (var i = 0; i < n; i++) {
      var r = 4 + i * 8, pl = u16(b, r), enc = u16(b, r + 2), off = u32(b, r + 4);
      if (off + 4 > b.length) continue;
      var fmt = u16(b, off), rank = -1;
      if (pl === 3 && enc === 10) rank = 6;
      else if (pl === 0 && (enc === 4 || enc === 6)) rank = 5;
      else if (pl === 3 && enc === 1) rank = 4;
      else if (pl === 0 && enc <= 3) rank = 3;
      else if (pl === 3 && enc === 0) rank = 1;
      if (rank >= 0 && (fmt === 0 || fmt === 4 || fmt === 6 || fmt === 12)) subs.push({ rank: rank, off: off });
    }
    subs.sort(function (a, c) { return c.rank - a.rank; });
    for (i = 0; i < subs.length; i++) readSubtable(b, subs[i].off, numGlyphs, map);
    return map;
  }

  /* BMP の字を format 4 にする。続いた字の並びを1つの区切りにし、グリフ番号が同じ差で続くなら idDelta、
     そうでなければ glyphIdArray で引く。64KB を超える（字が多くて区切りが多すぎる）ときは null */
  function cmapFormat4(entries) {
    var segs = [], arr = [], i = 0;
    while (i < entries.length) {
      var j = i;
      while (j + 1 < entries.length && entries[j + 1][0] === entries[j][0] + 1) j++;
      var same = true;
      for (var k = i + 1; k <= j; k++) if (entries[k][1] - entries[k][0] !== entries[i][1] - entries[i][0]) { same = false; break; }
      if (same) segs.push({ start: entries[i][0], end: entries[j][0], delta: (entries[i][1] - entries[i][0]) & 0xFFFF, arr: -1 });
      else {
        segs.push({ start: entries[i][0], end: entries[j][0], delta: 0, arr: arr.length });
        for (k = i; k <= j; k++) arr.push(entries[k][1]);
      }
      i = j + 1;
    }
    segs.push({ start: 0xFFFF, end: 0xFFFF, delta: 1, arr: -1 });
    var sc = segs.length, len = 16 + sc * 8 + arr.length * 2;
    if (len > 0xFFFF) return null;
    var out = new Uint8Array(len), es = 0;
    while ((2 << es) <= sc) es++;
    var sr = 2 * (1 << es);
    put16(out, 0, 4); put16(out, 2, len); put16(out, 4, 0); put16(out, 6, sc * 2);
    put16(out, 8, sr); put16(out, 10, es); put16(out, 12, sc * 2 - sr);
    var ends = 14, starts = 16 + sc * 2, deltas = starts + sc * 2, ros = deltas + sc * 2, glyphs = ros + sc * 2;
    for (i = 0; i < sc; i++) {
      var s = segs[i];
      put16(out, ends + i * 2, s.end); put16(out, starts + i * 2, s.start); put16(out, deltas + i * 2, s.delta);
      put16(out, ros + i * 2, s.arr < 0 ? 0 : 2 * (sc - i) + 2 * s.arr);
    }
    for (i = 0; i < arr.length; i++) put16(out, glyphs + i * 2, arr[i]);
    return out;
  }

  function cmapFormat12(entries) {
    var groups = [], i = 0;
    while (i < entries.length) {
      var j = i;
      while (j + 1 < entries.length && entries[j + 1][0] === entries[j][0] + 1 && entries[j + 1][1] === entries[j][1] + 1) j++;
      groups.push([entries[i][0], entries[j][0], entries[i][1]]);
      i = j + 1;
    }
    var out = new Uint8Array(16 + groups.length * 12);
    put16(out, 0, 12); put32(out, 4, out.length); put32(out, 12, groups.length);
    for (i = 0; i < groups.length; i++) { put32(out, 16 + i * 12, groups[i][0]); put32(out, 20 + i * 12, groups[i][1]); put32(out, 24 + i * 12, groups[i][2]); }
    return out;
  }

  /* 残す字だけの cmap を作る。BMP は (3,1) format 4、BMP の外の字があれば (3,10) format 12 も足す */
  function buildCmap(map) {
    var entries = Array.from(map.entries()).sort(function (a, b) { return a[0] - b[0]; });
    var bmp = entries.filter(function (e) { return e[0] < 0xFFFF; });
    var f4 = cmapFormat4(bmp), needs12 = !f4 || bmp.length < entries.length;
    var subs = [];
    if (f4) subs.push([3, 1, f4]);
    if (needs12) subs.push([3, 10, cmapFormat12(entries)]);
    var head = new Uint8Array(4 + subs.length * 8), p = head.length, parts = [head];
    put16(head, 0, 0); put16(head, 2, subs.length);
    for (var i = 0; i < subs.length; i++) {
      put16(head, 4 + i * 8, subs[i][0]); put16(head, 6 + i * 8, subs[i][1]); put32(head, 8 + i * 8, p);
      parts.push(subs[i][2]); p += subs[i][2].length;
    }
    return concat(parts);
  }

  /* ---------- TrueType（glyf・loca） ---------- */

  function readLoca(font) {
    var n = numGlyphsOf(font), loca = font.tables.loca, long = i16(font.tables.head, 50) === 1, offs = new Array(n + 1);
    for (var i = 0; i <= n; i++) {
      var at = long ? i * 4 : i * 2;
      if (at + (long ? 4 : 2) > loca.length) throw fail('グリフの位置の表（loca）が足りません。');
      offs[i] = long ? u32(loca, at) : u16(loca, at) * 2;
    }
    return offs;
  }

  /* 複合グリフ（ほかのグリフを部品として組み合わせたもの）の部品も残す */
  function closeGlyf(font, keep) {
    var offs = readLoca(font), glyf = font.tables.glyf, stack = Array.from(keep), n = numGlyphsOf(font);
    while (stack.length) {
      var g = stack.pop(), s = offs[g], e = offs[g + 1];
      if (e - s < 10 || e > glyf.length || i16(glyf, s) >= 0) continue;
      var p = s + 10, more = true;
      while (more && p + 4 <= e) {
        var flags = u16(glyf, p), comp = u16(glyf, p + 2);
        if (comp < n && !keep.has(comp)) { keep.add(comp); stack.push(comp); }
        p += 4 + (flags & 0x0001 ? 4 : 2) + (flags & 0x0008 ? 2 : flags & 0x0040 ? 4 : flags & 0x0080 ? 8 : 0);
        more = !!(flags & 0x0020);
      }
    }
    return offs;
  }

  /* グリフ番号は変えず、残さないグリフの中身を空にする（hmtx・GSUB などの番号を直さずに済むため） */
  function subsetGlyf(font, keep, offs) {
    var glyf = font.tables.glyf, n = numGlyphsOf(font), parts = [], newOffs = new Array(n + 1), p = 0;
    for (var g = 0; g < n; g++) {
      newOffs[g] = p;
      if (!keep.has(g)) continue;
      var data = glyf.subarray(offs[g], Math.min(offs[g + 1], glyf.length)), len = pad4(data.length);
      parts.push(data);
      if (len > data.length) parts.push(new Uint8Array(len - data.length));
      p += len;
    }
    newOffs[n] = p;
    var long = p > 0x1FFFE, loca = new Uint8Array((n + 1) * (long ? 4 : 2));
    for (g = 0; g <= n; g++) { if (long) put32(loca, g * 4, newOffs[g]); else put16(loca, g * 2, newOffs[g] / 2); }
    return { glyf: concat(parts), loca: loca, long: long };
  }

  /* ---------- CFF ---------- */

  function cffIndex(b, off) {
    if (off + 2 > b.length) throw fail('CFF の INDEX が途中で切れています。');
    var count = u16(b, off);
    if (count === 0) return { count: 0, start: off, end: off + 2, item: function () { return new Uint8Array(0); } };
    var os = b[off + 2], base = off + 3 + (count + 1) * os - 1, offs = new Array(count + 1);
    if (os < 1 || os > 4) throw fail('CFF の INDEX の形が読めません。');
    for (var i = 0; i <= count; i++) {
      var v = 0;
      for (var k = 0; k < os; k++) v = v * 256 + b[off + 3 + i * os + k];
      offs[i] = v;
    }
    var end = base + offs[count];
    if (end > b.length) throw fail('CFF の INDEX が途中で切れています。');
    return { count: count, start: off, end: end, item: function (i) { return b.subarray(base + offs[i], base + offs[i + 1]); } };
  }

  function buildIndex(items) {
    var n = items.length;
    if (!n) return new Uint8Array([0, 0]);
    var total = 1, i;
    for (i = 0; i < n; i++) total += items[i].length;
    var os = total < 0x100 ? 1 : total < 0x10000 ? 2 : total < 0x1000000 ? 3 : 4;
    var head = new Uint8Array(3 + (n + 1) * os), v = 1;
    put16(head, 0, n); head[2] = os;
    for (i = 0; i <= n; i++) {
      for (var k = 0; k < os; k++) head[3 + i * os + k] = (v >>> (8 * (os - 1 - k))) & 255;
      if (i < n) v += items[i].length;
    }
    return concat([head].concat(items));
  }

  /* DICT を「演算子と、その前の数のバイト列」の並びとして読む（数は書き直さない限り元のバイトのまま戻す） */
  function parseDict(b) {
    var out = [], i = 0, argStart = 0, args = [];
    while (i < b.length) {
      var v = b[i];
      if (v <= 21) {
        var op = v === 12 ? 1200 + b[i + 1] : v;
        out.push({ op: op, raw: b.subarray(argStart, i), args: args });
        i += v === 12 ? 2 : 1; argStart = i; args = [];
      } else if (v === 28) { args.push(i16(b, i + 1)); i += 3; }
      else if (v === 29) { args.push(u32(b, i + 1) | 0); i += 5; }
      else if (v === 30) {
        i++;
        while (i < b.length && (b[i] & 0x0F) !== 0x0F && (b[i] >> 4) !== 0x0F) i++;
        i++; args.push(0);
      } else if (v >= 32 && v <= 246) { args.push(v - 139); i++; }
      else if (v >= 247 && v <= 250) { args.push((v - 247) * 256 + b[i + 1] + 108); i += 2; }
      else if (v >= 251 && v <= 254) { args.push(-(v - 251) * 256 - b[i + 1] - 108); i += 2; }
      else throw fail('CFF の DICT に読めない値があります。');
    }
    return out;
  }
  function dictGet(d, op) { for (var i = 0; i < d.length; i++) if (d[i].op === op) return d[i].args; return null; }

  /* 位置を指す値は、いつも 5 バイト（29 + int32）で書く。値によって DICT の長さが変わらないので、
     位置を決めてから書き込める */
  function encodeDict(d, set) {
    var parts = [];
    for (var i = 0; i < d.length; i++) {
      var e = d[i], vals = set && Object.prototype.hasOwnProperty.call(set, e.op) ? set[e.op] : null;
      if (vals) {
        var a = new Uint8Array(vals.length * 5);
        for (var k = 0; k < vals.length; k++) { a[k * 5] = 29; put32(a, k * 5 + 1, vals[k]); }
        parts.push(a);
      } else parts.push(e.raw);
      parts.push(e.op >= 1200 ? new Uint8Array([12, e.op - 1200]) : new Uint8Array([e.op]));
    }
    return concat(parts);
  }

  function charsetLength(b, off, n) {
    var fmt = b[off];
    if (fmt === 0) return 1 + (n - 1) * 2;
    if (fmt !== 1 && fmt !== 2) throw fail('CFF の charset の形が読めません。');
    var p = off + 1, covered = 1;
    while (covered < n) { covered += (fmt === 1 ? b[p + 2] : u16(b, p + 2)) + 1; p += fmt === 1 ? 3 : 4; }
    return p - off;
  }
  function encodingLength(b, off) {
    var fmt = b[off] & 0x7F, p = off + 1;
    if (fmt === 0) p += 1 + b[p];
    else if (fmt === 1) p += 1 + b[p] * 2;
    else throw fail('CFF の Encoding の形が読めません。');
    if (b[off] & 0x80) p += 1 + b[p] * 3;
    return p - off;
  }
  function fdSelectLength(b, off, n) {
    var fmt = b[off];
    if (fmt === 0) return 1 + n;
    if (fmt === 3) return 1 + 2 + u16(b, off + 1) * 3 + 2;
    throw fail('CFF の FDSelect の形が読めません。');
  }

  /* Private DICT と、そこから指す Subrs（ローカルのサブルーチン）を、置き直しやすい形で取り出す */
  function readPrivate(cff, args) {
    if (!args || args.length < 2) return null;
    var size = args[0], off = args[1];
    if (off + size > cff.length) throw fail('CFF の Private DICT が途中で切れています。');
    var dict = parseDict(cff.subarray(off, off + size)), subrs = dictGet(dict, 19), raw = null;
    if (subrs) { var ix = cffIndex(cff, off + subrs[0]); raw = cff.subarray(ix.start, ix.end); }
    return { dict: dict, subrs: raw };
  }
  function encodePrivate(p) {
    if (!p.subrs) return encodeDict(p.dict, null);
    var len = encodeDict(p.dict, { 19: [0] }).length;
    return concat([encodeDict(p.dict, { 19: [len] }), p.subrs]);
  }
  function privateDictSize(p) { return p.subrs ? encodeDict(p.dict, { 19: [0] }).length : encodeDict(p.dict, null).length; }

  var ENDCHAR = new Uint8Array([14]);

  /* CFF を組み直す。残さないグリフの charstring を endchar だけにし、ほかの部分は元のまま並べ直す。
     並べ直すのは、CharStrings が縮むと後ろの部分の位置がずれるため */
  function subsetCff(cff, keep, psName) {
    var hdr = cff[2], nameIx = cffIndex(cff, hdr), topIx = cffIndex(cff, nameIx.end), strIx = cffIndex(cff, topIx.end), gsubIx = cffIndex(cff, strIx.end);
    if (topIx.count !== 1) throw fail('CFF に複数のフォントが入っていて読めません。');
    var top = parseDict(topIx.item(0));
    var csArgs = dictGet(top, 17);
    if (!csArgs) throw fail('CFF に CharStrings がありません。');
    var cs = cffIndex(cff, csArgs[0]), n = cs.count;
    var charset = dictGet(top, 15), encoding = dictGet(top, 16), fdArrayArg = dictGet(top, 1236), fdSelArg = dictGet(top, 1237);
    var blobs = {};
    if (charset && charset[0] > 2) blobs.charset = cff.subarray(charset[0], charset[0] + charsetLength(cff, charset[0], n));
    if (encoding && encoding[0] > 1) blobs.encoding = cff.subarray(encoding[0], encoding[0] + encodingLength(cff, encoding[0]));
    if (fdSelArg) blobs.fdSelect = cff.subarray(fdSelArg[0], fdSelArg[0] + fdSelectLength(cff, fdSelArg[0], n));
    var topPrivate = readPrivate(cff, dictGet(top, 18)), fds = [];
    if (fdArrayArg) {
      var fa = cffIndex(cff, fdArrayArg[0]);
      for (var f = 0; f < fa.count; f++) {
        var fd = parseDict(fa.item(f));
        fds.push({ dict: fd, priv: readPrivate(cff, dictGet(fd, 18)) });
      }
    }
    var glyphs = new Array(n);
    for (var g = 0; g < n; g++) glyphs[g] = keep.has(g) ? cs.item(g) : ENDCHAR;
    var csBytes = buildIndex(glyphs);

    var nameBytes = psName ? buildIndex([asciiBytes(psName)]) : cff.subarray(nameIx.start, nameIx.end);
    var setTop = {};
    if (blobs.charset) setTop[15] = [0];
    if (blobs.encoding) setTop[16] = [0];
    setTop[17] = [0];
    if (topPrivate) setTop[18] = [0, 0];
    if (fdArrayArg) setTop[1236] = [0];
    if (fdSelArg) setTop[1237] = [0];
    var topLen = buildIndex([encodeDict(top, setTop)]).length;
    var pos = hdr + nameBytes.length + topLen + (strIx.end - strIx.start) + (gsubIx.end - gsubIx.start);
    if (blobs.charset) { setTop[15] = [pos]; pos += blobs.charset.length; }
    if (blobs.encoding) { setTop[16] = [pos]; pos += blobs.encoding.length; }
    if (fdSelArg) { setTop[1237] = [pos]; pos += blobs.fdSelect.length; }
    setTop[17] = [pos]; pos += csBytes.length;
    var tail = [];
    if (fdArrayArg) {
      var fdLen = buildIndex(fds.map(function (x) { return encodeDict(x.dict, x.priv ? { 18: [0, 0] } : null); })).length;
      setTop[1236] = [pos];
      var p = pos + fdLen, fdDicts = [];
      for (f = 0; f < fds.length; f++) {
        if (fds[f].priv) {
          var pb = encodePrivate(fds[f].priv);
          fdDicts.push(encodeDict(fds[f].dict, { 18: [privateDictSize(fds[f].priv), p] }));
          tail.push(pb); p += pb.length;
        } else fdDicts.push(encodeDict(fds[f].dict, null));
      }
      tail.unshift(buildIndex(fdDicts));
      pos = p;
    }
    if (topPrivate) {
      var tp = encodePrivate(topPrivate);
      setTop[18] = [privateDictSize(topPrivate), pos];
      tail.push(tp); pos += tp.length;
    }
    var parts = [cff.subarray(0, hdr), nameBytes, buildIndex([encodeDict(top, setTop)]), cff.subarray(strIx.start, strIx.end), cff.subarray(gsubIx.start, gsubIx.end)];
    if (blobs.charset) parts.push(blobs.charset);
    if (blobs.encoding) parts.push(blobs.encoding);
    if (fdSelArg) parts.push(blobs.fdSelect);
    parts.push(csBytes);
    return concat(parts.concat(tail));
  }

  /* ---------- 名前の付け替え ---------- */

  function asciiBytes(s) { var a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) & 0x7F; return a; }
  function utf16(s) { var a = new Uint8Array(s.length * 2); for (var i = 0; i < s.length; i++) put16(a, i * 2, s.charCodeAt(i)); return a; }

  /* PostScript 名に使える字（印字できる ASCII から空白と []{}()<>/% を除く）だけにし、63 字までにする */
  function postScriptName(family, subfamily) {
    var clean = function (s) { return String(s || '').replace(/[^\x21-\x7E]/g, '').replace(/[[\](){}<>/%]/g, ''); };
    var base = clean(family) || 'MojiKezuriSubset', sub = clean(subfamily) || 'Regular';
    return (base + '-' + sub).slice(0, 63);
  }

  /* 名前の表を作り直す。ファミリー名にかかわる nameID（1・3・4・6・16・17・18・21・22）を新しい名前で置き換え、
     ほかの記録は残す。新しい名前は Windows（3,1）の英語（米国）として書く */
  function renameTable(nameTable, family, subfamily) {
    var recs = nameRecords(nameTable).filter(function (r) {
      return [1, 3, 4, 6, 16, 17, 18, 21, 22].indexOf(r.id) < 0 && r.language < 0x8000;
    });
    var sub = subfamily || 'Regular', ps = postScriptName(family, sub);
    var add = [[1, family], [2, null], [3, ps + ';mojikezuri'], [4, sub === 'Regular' ? family : family + ' ' + sub], [6, ps]];
    for (var i = 0; i < add.length; i++) {
      if (add[i][1] === null) {
        var has2 = recs.some(function (r) { return r.id === 2 && r.platform === 3 && r.language === 0x409; });
        if (has2) continue;
        add[i][1] = sub;
      }
      recs.push({ platform: 3, encoding: 1, language: 0x409, id: add[i][0], bytes: utf16(add[i][1]) });
    }
    recs.sort(function (a, b) { return a.platform - b.platform || a.encoding - b.encoding || a.language - b.language || a.id - b.id; });
    var head = new Uint8Array(6 + recs.length * 12), pool = [], p = 0;
    put16(head, 0, 0); put16(head, 2, recs.length); put16(head, 4, head.length);
    for (i = 0; i < recs.length; i++) {
      var r = recs[i], at = 6 + i * 12;
      put16(head, at, r.platform); put16(head, at + 2, r.encoding); put16(head, at + 4, r.language);
      put16(head, at + 6, r.id); put16(head, at + 8, r.bytes.length); put16(head, at + 10, p);
      pool.push(r.bytes); p += r.bytes.length;
    }
    if (p > 0xFFFF) throw fail('名前の表が大きすぎて書けません。');
    return { table: concat([head].concat(pool)), psName: ps };
  }

  /* ---------- 削る ---------- */

  /* 削ると意味がなくなる・壊れる表。DSIG は中身を変えると署名が合わなくなる */
  var DROP_ALWAYS = ['DSIG'];
  /* 字形の差し替えや詰めの情報。残すと、削ったグリフを指したまま大きさだけが残る */
  var LAYOUT = ['GSUB', 'GPOS', 'GDEF', 'BASE', 'JSTF', 'morx', 'mort', 'kerx', 'feat'];

  /* codepoints の字だけを残したフォント（sfnt）を作る。opts.keepLayout で GSUB・GPOS などを残し、
     opts.rename にファミリー名を渡すと名前を付け替える */
  function subset(font, codepoints, opts) {
    opts = opts || {};
    var info = fontInfo(font);
    if (info.variable) throw fail('可変フォント（太さなどを連続して変えられるフォント）には対応していません。');
    if (info.outline === 'CFF2') throw fail('CFF2 の形のフォントには対応していません。');
    if (!info.outline) throw fail('輪郭（glyf・CFF）の表がないフォントには対応していません。');
    if (!permission(info.fsType).ok) throw fail('このフォントは、作者が「サブセット化してはいけない」と指定しています（OS/2 の fsType）。削らずに使ってください。');
    var cmap = readCmap(font), keep = new Set([0]), kept = new Map(), missing = [], seen = new Set();
    for (var i = 0; i < codepoints.length; i++) {
      var c = codepoints[i];
      if (seen.has(c)) continue;
      seen.add(c);
      var g = cmap.get(c);
      if (g === undefined) missing.push(c);
      else { kept.set(c, g); keep.add(g); }
    }
    if (!kept.size) throw fail('選んだ字が、このフォントに1字も入っていません。');
    var t = {}, tag;
    for (tag in font.tables) t[tag] = font.tables[tag];
    DROP_ALWAYS.forEach(function (x) { delete t[x]; });
    if (!opts.keepLayout) LAYOUT.forEach(function (x) { delete t[x]; });
    delete t.cmap; delete t.hdmx; delete t.LTSH; delete t.VDMX;

    var psName = null;
    if (opts.rename) {
      var rn = renameTable(font.tables.name, opts.rename, info.subfamily);
      t.name = rn.table; psName = rn.psName;
    }
    var head = font.tables.head.slice();
    if (info.outline === 'TrueType') {
      var offs = closeGlyf(font, keep), sg = subsetGlyf(font, keep, offs);
      t.glyf = sg.glyf; t.loca = sg.loca; put16(head, 50, sg.long ? 1 : 0);
    } else {
      t['CFF '] = subsetCff(font.tables['CFF '], keep, psName);
    }
    t.head = head;
    t.cmap = buildCmap(kept);
    var post = font.tables.post;
    if (post && post.length >= 32) { var np = post.slice(0, 32); put32(np, 0, 0x00030000); t.post = np; }
    var os2 = font.tables['OS/2'];
    if (os2 && os2.length >= 68) {
      var no = os2.slice(), cps = Array.from(kept.keys()).sort(function (a, b) { return a - b; });
      put16(no, 64, Math.min(cps[0], 0xFFFF)); put16(no, 66, Math.min(cps[cps.length - 1], 0xFFFF));
      t['OS/2'] = no;
    }
    return {
      bytes: buildSfnt(font.flavor, t),
      kept: Array.from(kept.keys()).sort(function (a, b) { return a - b; }),
      missing: missing.sort(function (a, b) { return a - b; }),
      glyphs: keep.size,
      numGlyphs: info.numGlyphs
    };
  }

  /* ---------- 字の集め方と CSS ---------- */

  /* 文章から、重ならない字（コードポイント）の並びを作る。制御文字は除き、半角の空白はいつも入れる */
  function codepointsOf(text) {
    var set = new Set([0x20]);
    for (var ch of String(text || '')) {
      var c = ch.codePointAt(0);
      if (c < 0x20 || (c >= 0x7F && c < 0xA0) || (c >= 0xD800 && c <= 0xDFFF)) continue;
      set.add(c);
    }
    return Array.from(set).sort(function (a, b) { return a - b; });
  }

  function rangeText(from, to) {
    var s = '';
    for (var c = from; c <= to; c++) s += String.fromCodePoint(c);
    return s;
  }

  /* 字の選び方のひな形。JIS の一覧は jis.js（window.KezuriJis）から受け取る */
  function presetText(id, jis) {
    switch (id) {
      case 'ascii': return rangeText(0x20, 0x7E);
      case 'kana': return rangeText(0x3041, 0x3096) + rangeText(0x309B, 0x309F) + rangeText(0x30A1, 0x30FF) + rangeText(0x3000, 0x3003) + rangeText(0x3005, 0x3007) + rangeText(0x3008, 0x3011) + '〜〝〟';
      case 'zenkaku': return rangeText(0xFF01, 0xFF5E);
      case 'hankana': return rangeText(0xFF61, 0xFF9F);
      case 'jisSym': return jis ? jis.sym : '';
      case 'jis1': return jis ? jis.kanji1 : '';
      case 'jis2': return jis ? jis.kanji2 : '';
      default: return '';
    }
  }

  function hex(c) { return c.toString(16).toUpperCase(); }

  /* CSS の unicode-range を、続いた字をまとめて書く（例: U+20-7E, U+3042） */
  function unicodeRange(cps) {
    var a = Array.from(new Set(cps)).sort(function (x, y) { return x - y; }), out = [], i = 0;
    while (i < a.length) {
      var j = i;
      while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
      out.push(j > i ? 'U+' + hex(a[i]) + '-' + hex(a[j]) : 'U+' + hex(a[i]));
      i = j + 1;
    }
    return out.join(', ');
  }

  function cssString(s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ') + '"'; }

  var CSS_FORMAT = { woff: 'woff', ttf: 'truetype', otf: 'opentype' };

  function fontFaceCss(o) {
    var lines = [
      '@font-face {',
      '  font-family: ' + cssString(o.family) + ';',
      '  src: url(' + cssString(o.url) + ') format("' + (CSS_FORMAT[o.format] || 'woff') + '");',
      '  font-weight: ' + (o.weight || 400) + ';',
      '  font-style: ' + (o.italic ? 'italic' : 'normal') + ';',
      '  font-display: swap;',
      '  unicode-range: ' + unicodeRange(o.codepoints) + ';',
      '}'
    ];
    return lines.join('\n');
  }

  /* ファイル名に使えない字を除き、元の名前に -subset と拡張子を付ける */
  function outputName(original, format) {
    var base = String(original || 'font').replace(/\.[A-Za-z0-9]{2,5}$/, '').replace(/[\\/:*?"<>|\u0000-\u001F]/g, '').slice(0, 80) || 'font';
    return base + '-subset.' + format;
  }

  function formatBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }

  var api = {
    sniff: sniff, parseSfnt: parseSfnt, readWoff: readWoff, buildSfnt: buildSfnt, sfntTableList: sfntTableList, buildWoff: buildWoff,
    checksum: checksum, nameRecords: nameRecords, fontInfo: fontInfo, permission: permission,
    readCmap: readCmap, buildCmap: buildCmap, readLoca: readLoca,
    cffIndex: cffIndex, buildIndex: buildIndex, parseDict: parseDict, encodeDict: encodeDict, subsetCff: subsetCff,
    postScriptName: postScriptName, renameTable: renameTable,
    subset: subset, codepointsOf: codepointsOf, presetText: presetText, unicodeRange: unicodeRange,
    fontFaceCss: fontFaceCss, outputName: outputName, formatBytes: formatBytes
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Kezuri = api;
})(typeof window !== 'undefined' ? window : this);
