/* イチケシの読み書きのロジック。写真のファイルをバイト列のまま読み、撮影情報（Exif・XMP・IPTC など）を
   見つけて一覧にし、選んだ範囲だけを取り除いたファイルを作る。画面（app.js）から使い、Node.js のテストからは require で読む。
   画像の中身（圧縮された画素のデータ）には触らない。いったん画素に戻して描き直す（canvas で書き出す）方法は
   手軽だが、JPEG を圧縮し直して画質が落ち、色の情報（ICC プロファイル）や向きも失うため採らなかった */
(function (root) {
  'use strict';

  /* ---------- 小さな道具 ---------- */
  function u8(x) { return x instanceof Uint8Array ? x : new Uint8Array(x); }
  function ascii(b, start, len) {
    let s = '';
    const end = Math.min(b.length, start + len);
    for (let i = start; i < end; i++) s += String.fromCharCode(b[i]);
    return s;
  }
  function startsWith(b, at, str) {
    if (at + str.length > b.length) return false;
    for (let i = 0; i < str.length; i++) if (b[at + i] !== str.charCodeAt(i)) return false;
    return true;
  }
  function be16(b, i) { return (b[i] << 8) | b[i + 1]; }
  function be32(b, i) { return ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3]; }
  function le32(b, i) { return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0; }
  function putBe32(b, i, v) { b[i] = (v >>> 24) & 255; b[i + 1] = (v >>> 16) & 255; b[i + 2] = (v >>> 8) & 255; b[i + 3] = v & 255; }
  function putLe32(b, i, v) { b[i] = v & 255; b[i + 1] = (v >>> 8) & 255; b[i + 2] = (v >>> 16) & 255; b[i + 3] = (v >>> 24) & 255; }
  function concat(parts) {
    let n = 0;
    parts.forEach((p) => { n += p.length; });
    const out = new Uint8Array(n);
    let o = 0;
    parts.forEach((p) => { out.set(p, o); o += p.length; });
    return out;
  }
  function utf8(b) {
    try { return new TextDecoder('utf-8', { fatal: false }).decode(b); } catch (e) { return ascii(b, 0, b.length); }
  }

  let crcTable = null;
  function crc32(b, start, end) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crcTable[n] = c >>> 0;
      }
    }
    let c = 0xffffffff;
    const s = start || 0, e = end === undefined ? b.length : end;
    for (let i = s; i < e; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  /* ---------- 形式の見分け ---------- */
  function detectType(bytes) {
    const b = u8(bytes);
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
    if (b.length >= 8 && b[0] === 0x89 && startsWith(b, 1, 'PNG\r\n\x1a\n')) return 'png';
    if (b.length >= 12 && startsWith(b, 0, 'RIFF') && startsWith(b, 8, 'WEBP')) return 'webp';
    if (b.length >= 12 && startsWith(b, 4, 'ftyp')) {
      const brand = ascii(b, 8, 4);
      if (/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(brand)) return 'heic';
      if (/^(avif|avis)$/.test(brand)) return 'avif';
    }
    if (startsWith(b, 0, 'GIF87a') || startsWith(b, 0, 'GIF89a')) return 'gif';
    return null;
  }

  /* ---------- Exif（TIFF の形）の読み書き ---------- */
  const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
  const TAG = {
    Orientation: 0x0112, Make: 0x010f, Model: 0x0110, Software: 0x0131, DateTime: 0x0132,
    Artist: 0x013b, HostComputer: 0x013c, ImageDescription: 0x010e, Copyright: 0x8298,
    ExifIFD: 0x8769, GPSIFD: 0x8825,
    DateTimeOriginal: 0x9003, OffsetTimeOriginal: 0x9011, UserComment: 0x9286,
    ImageUniqueID: 0xa420, CameraOwnerName: 0xa430, BodySerialNumber: 0xa431,
    LensMake: 0xa433, LensModel: 0xa434, LensSerialNumber: 0xa435
  };

  /* b の [start, start+len) にある TIFF を読む。壊れた値は読み飛ばし、例外は外に出さない */
  function tiffReader(b, start, len) {
    const end = Math.min(b.length, start + len);
    if (end - start < 8) return null;
    const order = ascii(b, start, 2);
    const le = order === 'II';
    if (!le && order !== 'MM') return null;
    const r16 = (o) => { const i = start + o; return i + 2 > end ? 0 : (le ? b[i] | (b[i + 1] << 8) : be16(b, i)); };
    const r32 = (o) => { const i = start + o; return i + 4 > end ? 0 : (le ? le32(b, i) : be32(b, i)); };
    if (r16(2) !== 42) return null;
    const size = end - start;
    function readIfd(off) {
      if (!off || off + 2 > size) return null;
      const n = r16(off);
      if (n === 0 || off + 2 + n * 12 > size) return null;
      const entries = [];
      for (let k = 0; k < n; k++) {
        const e = off + 2 + k * 12;
        const type = r16(e + 2), count = r32(e + 4);
        const bytes = (TYPE_SIZE[type] || 0) * count;
        const valueAt = bytes <= 4 ? e + 8 : r32(e + 8);
        entries.push({ tag: r16(e), type: type, count: count, bytes: bytes, entryAt: e, valueAt: valueAt });
      }
      return { at: off, count: n, entries: entries, next: r32(off + 2 + n * 12) };
    }
    function value(en) {
      if (!en || !TYPE_SIZE[en.type] || en.valueAt + en.bytes > size || en.count > 65536) return null;
      const v = en.valueAt;
      if (en.type === 2) {
        let s = ascii(b, start + v, en.count);
        const z = s.indexOf('\0');
        if (z >= 0) s = s.slice(0, z);
        return s.trim();
      }
      if (en.type === 7 || en.type === 1) return b.slice(start + v, start + v + en.count);
      const out = [];
      for (let k = 0; k < Math.min(en.count, 64); k++) {
        if (en.type === 3) out.push(r16(v + k * 2));
        else if (en.type === 4) out.push(r32(v + k * 4));
        else if (en.type === 9) out.push(r32(v + k * 4) | 0);
        else if (en.type === 5 || en.type === 10) {
          let n = r32(v + k * 8), d = r32(v + k * 8 + 4);
          if (en.type === 10) { n |= 0; d |= 0; }
          out.push(d === 0 ? NaN : n / d);
        } else return null;
      }
      return out;
    }
    return { le: le, size: size, r16: r16, r32: r32, readIfd: readIfd, value: value };
  }
  function find(ifd, tag) {
    if (!ifd) return null;
    for (let i = 0; i < ifd.entries.length; i++) if (ifd.entries[i].tag === tag) return ifd.entries[i];
    return null;
  }

  function dms(arr, ref) {
    if (!arr || arr.length < 3 || arr.some((x) => !Number.isFinite(x))) return null;
    let v = arr[0] + arr[1] / 60 + arr[2] / 3600;
    if (ref === 'S' || ref === 'W') v = -v;
    return v;
  }
  function userComment(v) {
    if (!v || v.length <= 8) return '';
    const head = ascii(v, 0, 8);
    const body = v.slice(8);
    let s = '';
    if (head.indexOf('ASCII') === 0) s = ascii(body, 0, body.length);
    else if (head.indexOf('UNICODE') === 0) {
      try { s = new TextDecoder('utf-16be').decode(body); } catch (e) { s = ''; }
    } else s = utf8(body);
    return s.replace(/\0/g, '').trim();
  }

  /* Exif の中身を読む。返す値は画面にそのまま出せる文字列と数（緯度・経度は 10 進の度） */
  function readTiff(b, start, len) {
    const t = tiffReader(b, start, len);
    if (!t) return null;
    const out = { gps: null, fields: {}, hasThumbnail: false, orientation: null };
    const ifd0 = t.readIfd(t.r32(4));
    if (!ifd0) return out;
    const str = (ifd, tag) => { const v = t.value(find(ifd, tag)); return typeof v === 'string' && v ? v : null; };
    const o = t.value(find(ifd0, TAG.Orientation));
    if (o && o.length) out.orientation = o[0];
    out.fields.make = str(ifd0, TAG.Make);
    out.fields.model = str(ifd0, TAG.Model);
    out.fields.software = str(ifd0, TAG.Software);
    out.fields.dateTime = str(ifd0, TAG.DateTime);
    out.fields.artist = str(ifd0, TAG.Artist);
    out.fields.hostComputer = str(ifd0, TAG.HostComputer);
    out.fields.description = str(ifd0, TAG.ImageDescription);
    out.fields.copyright = str(ifd0, TAG.Copyright);
    const ex = find(ifd0, TAG.ExifIFD);
    if (ex) {
      const p = t.value(ex);
      const ifd = p && t.readIfd(p[0]);
      if (ifd) {
        out.fields.dateOriginal = str(ifd, TAG.DateTimeOriginal);
        out.fields.offsetOriginal = str(ifd, TAG.OffsetTimeOriginal);
        out.fields.lensMake = str(ifd, TAG.LensMake);
        out.fields.lensModel = str(ifd, TAG.LensModel);
        out.fields.bodySerial = str(ifd, TAG.BodySerialNumber);
        out.fields.lensSerial = str(ifd, TAG.LensSerialNumber);
        out.fields.owner = str(ifd, TAG.CameraOwnerName);
        out.fields.uniqueId = str(ifd, TAG.ImageUniqueID);
        const uc = userComment(t.value(find(ifd, TAG.UserComment)));
        if (uc) out.fields.userComment = uc;
      }
    }
    const gp = find(ifd0, TAG.GPSIFD);
    if (gp) {
      const p = t.value(gp);
      const g = p && t.readIfd(p[0]);
      out.gps = { present: true, lat: null, lon: null, alt: null, date: null, direction: null, tags: g ? g.count : 0 };
      if (g) {
        out.gps.lat = dms(t.value(find(g, 2)), t.value(find(g, 1)));
        out.gps.lon = dms(t.value(find(g, 4)), t.value(find(g, 3)));
        const alt = t.value(find(g, 6));
        if (alt && Number.isFinite(alt[0])) {
          const ref = t.value(find(g, 5));
          out.gps.alt = ref && ref[0] === 1 ? -alt[0] : alt[0];
        }
        const d = t.value(find(g, 29));
        const tm = t.value(find(g, 7));
        if (typeof d === 'string' && d) {
          out.gps.date = d + (tm && tm.length === 3 && tm.every(Number.isFinite)
            ? ' ' + tm.map((x) => String(Math.floor(x)).padStart(2, '0')).join(':') + ' UTC' : '');
        }
        const dir = t.value(find(g, 17));
        if (dir && Number.isFinite(dir[0])) out.gps.direction = dir[0];
      }
    }
    out.hasThumbnail = !!(ifd0.next && t.readIfd(ifd0.next));
    Object.keys(out.fields).forEach((k) => { if (out.fields[k] === null) delete out.fields[k]; });
    return out;
  }

  /* TIFF の中から位置情報（GPS の IFD）を取り除く。バイト数は変えずにその場で書き換える：
     0 番目の IFD から GPS への入口の項目を外し（後ろの項目を詰めて数を 1 減らす）、
     GPS の IFD と、そこから指していた値の領域を 0 で塗りつぶす。
     長さを変えないので、ほかの項目が指す位置（TIFF の先頭からの距離）や、JPEG の後ろに付いた画像の位置がずれない */
  function removeGpsInPlace(b, start, len) {
    const t = tiffReader(b, start, len);
    if (!t) return false;
    const ifd0 = t.readIfd(t.r32(4));
    const gp = find(ifd0, TAG.GPSIFD);
    if (!gp) return false;
    const w16 = (o, v) => { const i = start + o; if (t.le) { b[i] = v & 255; b[i + 1] = v >> 8; } else { b[i] = v >> 8; b[i + 1] = v & 255; } };
    const p = t.value(gp);
    const g = p && t.readIfd(p[0]);
    if (g) {
      g.entries.forEach((en) => {
        if (en.bytes > 4 && en.valueAt + en.bytes <= t.size) b.fill(0, start + en.valueAt, start + en.valueAt + en.bytes);
      });
      b.fill(0, start + g.at, Math.min(start + t.size, start + g.at + 2 + g.count * 12 + 4));
    }
    const idx = ifd0.entries.indexOf(gp);
    const base = start + ifd0.at + 2;
    const tailEnd = base + ifd0.count * 12 + 4;
    b.copyWithin(base + idx * 12, base + (idx + 1) * 12, tailEnd);
    b.fill(0, tailEnd - 12, tailEnd);
    w16(ifd0.at, ifd0.count - 1);
    return true;
  }

  /* 向きだけを持つ最小の Exif（ビッグエンディアンの TIFF、項目 1 つ）。
     撮影情報をまるごと消すと、向きの指定も一緒に消えて写真が横倒しに見えることがあるため */
  function orientationTiff(orientation) {
    const t = new Uint8Array(26);
    t.set([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation & 255, 0, 0, 0, 0, 0, 0]);
    return t;
  }

  /* ---------- XMP・IPTC の場所の手がかり ---------- */
  const XMP_PLACE = /exif:GPS|GPSLatitude|GPSLongitude|photoshop:(City|State|Country)|Iptc4xmpCore:Location|Iptc4xmpExt:LocationShown|Iptc4xmpExt:LocationCreated/i;
  /* IPTC の場所の項目（2:90 市区町村、2:92 地区、2:95 都道府県、2:100 国コード、2:101 国名） */
  const IPTC_PLACE = [90, 92, 95, 100, 101];
  function iptcHasPlace(b, start, end) {
    for (let i = start; i + 4 < end; i++) {
      if (b[i] === 0x1c && b[i + 1] === 2 && IPTC_PLACE.indexOf(b[i + 2]) >= 0) {
        const n = be16(b, i + 3);
        if (n > 0 && n < 512 && i + 5 + n <= end) return true;
      }
    }
    return false;
  }

  /* ---------- JPEG ---------- */
  const XMP_ID = 'http://ns.adobe.com/xap/1.0/\0';
  const XMP_EXT_ID = 'http://ns.adobe.com/xmp/extension/\0';

  /* マーカーの区切りを並べる。SOS（画像の圧縮データの始まり）から後ろは 1 つにまとめ、
     その中で最初に出てくる EOI（FF D9）までを主画像、その後ろを付属のデータ（MPF の別の画像など）として分ける */
  function jpegSegments(b) {
    const segs = [];
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { segs.push({ marker: m, start: i, end: i + 2 }); i += 2; continue; }
      if (m === 0xd9) { segs.push({ marker: m, start: i, end: i + 2, eoi: true }); return { segs: segs, imageEnd: i + 2 }; }
      const len = be16(b, i + 2);
      if (len < 2 || i + 2 + len > b.length) return null;
      if (m === 0xda) {
        let j = i + 2 + len;
        while (j + 1 < b.length && !(b[j] === 0xff && b[j + 1] === 0xd9)) j++;
        const imageEnd = j + 1 < b.length ? j + 2 : b.length;
        segs.push({ marker: m, start: i, end: imageEnd, scan: true });
        return { segs: segs, imageEnd: imageEnd };
      }
      segs.push({ marker: m, start: i, end: i + 2 + len, data: i + 4 });
      i += 2 + len;
    }
    return null;
  }
  function jpegKind(b, s) {
    if (s.marker === 0xe1 && startsWith(b, s.data, 'Exif\0')) return 'exif';
    if (s.marker === 0xe1 && startsWith(b, s.data, XMP_ID)) return 'xmp';
    if (s.marker === 0xe1 && startsWith(b, s.data, XMP_EXT_ID)) return 'xmpExt';
    if (s.marker === 0xed && startsWith(b, s.data, 'Photoshop 3.0\0')) return 'iptc';
    if (s.marker === 0xe2 && startsWith(b, s.data, 'ICC_PROFILE\0')) return 'icc';
    if (s.marker === 0xe2 && startsWith(b, s.data, 'MPF\0')) return 'mpf';
    if (s.marker === 0xfe) return 'comment';
    if (s.marker === 0xe0 && (startsWith(b, s.data, 'JFIF\0') || startsWith(b, s.data, 'JFXX\0'))) return 'jfif';
    if (s.marker === 0xee && startsWith(b, s.data, 'Adobe')) return 'adobe';
    if (s.marker >= 0xe0 && s.marker <= 0xef) return 'app';
    return 'image';
  }

  function emptyReport(type) {
    return {
      type: type, supported: type === 'jpeg' || type === 'png' || type === 'webp',
      exif: null, gps: false, xmp: false, xmpPlace: false, iptc: false, iptcPlace: false,
      comments: [], texts: [], extraImages: 0, extraGps: false, others: []
    };
  }

  function readJpeg(b, depth) {
    const r = emptyReport('jpeg');
    const p = jpegSegments(b);
    if (!p) { r.broken = true; return r; }
    p.segs.forEach((s) => {
      const k = jpegKind(b, s);
      if (k === 'exif') {
        const x = readTiff(b, s.data + 6, s.end - s.data - 6);
        if (x && !r.exif) r.exif = x;
        if (x && x.gps) r.gps = true;
      } else if (k === 'xmp' || k === 'xmpExt') {
        r.xmp = true;
        if (XMP_PLACE.test(utf8(b.subarray(s.data, s.end)))) r.xmpPlace = true;
      } else if (k === 'iptc') {
        r.iptc = true;
        if (iptcHasPlace(b, s.data, s.end)) r.iptcPlace = true;
      } else if (k === 'comment') {
        const c = utf8(b.subarray(s.data, s.end)).replace(/\0/g, '').trim();
        if (c) r.comments.push(c);
      } else if (k === 'app') {
        r.others.push('APP' + (s.marker - 0xe0));
      }
    });
    const tail = b.subarray(p.imageEnd);
    if (depth < 4 && tail.length > 3) {
      for (let i = 0; i + 3 < tail.length; i++) {
        if (tail[i] === 0xff && tail[i + 1] === 0xd8 && tail[i + 2] === 0xff) {
          r.extraImages++;
          const sub = readJpeg(tail.subarray(i), depth + 1);
          if (sub.gps || sub.xmpPlace || sub.iptcPlace) r.extraGps = true;
          const sp = jpegSegments(tail.subarray(i));
          if (!sp) break;
          i += sp.imageEnd - 1;
        }
      }
    }
    return r;
  }

  /* 付属の画像（MPF で後ろにつながった JPEG）の位置情報を、長さを変えずに消す */
  function scrubTailGps(tail) {
    for (let i = 0; i + 3 < tail.length; i++) {
      if (tail[i] === 0xff && tail[i + 1] === 0xd8 && tail[i + 2] === 0xff) {
        const sub = tail.subarray(i);
        const sp = jpegSegments(sub);
        if (!sp) break;
        sp.segs.forEach((s) => {
          if (jpegKind(sub, s) === 'exif') removeGpsInPlace(sub, s.data + 6, s.end - s.data - 6);
        });
        i += sp.imageEnd - 1;
      }
    }
  }

  function app1(payload) {
    const n = payload.length + 2;
    return concat([new Uint8Array([0xff, 0xe1, n >> 8, n & 255]), payload]);
  }

  function stripJpeg(src, mode, opt) {
    const b = new Uint8Array(src);
    const p = jpegSegments(b);
    if (!p) throw new Error('broken');
    const info = readJpeg(b, 0);
    const keep = [];
    let dropped = false;
    let orientation = null;
    p.segs.forEach((s) => {
      const k = jpegKind(b, s);
      let drop = false;
      if (mode === 'all') {
        if (k === 'exif') {
          const x = readTiff(b, s.data + 6, s.end - s.data - 6);
          if (x && x.orientation && orientation === null) orientation = x.orientation;
          drop = true;
        } else if (k === 'xmp' || k === 'xmpExt' || k === 'iptc' || k === 'comment' || k === 'mpf' || k === 'app') drop = true;
      } else {
        if (k === 'exif') removeGpsInPlace(b, s.data + 6, s.end - s.data - 6);
        else if ((k === 'xmp' || k === 'xmpExt') && info.xmpPlace) drop = true;
        else if (k === 'iptc' && info.iptcPlace) drop = true;
      }
      if (drop) dropped = true;
      else keep.push({ seg: s, kind: k });
    });
    /* 区切りを取り除くと、MPF（後ろにつながった別の画像の位置を書いた表）の数字が合わなくなることがある。
       数字を直すより、MPF と後ろの画像をまとめて外すほうが確実なので、そうする（主画像は変わらない） */
    const hasMpf = keep.some((x) => x.kind === 'mpf');
    let tail = b.subarray(p.imageEnd);
    let dropTail = mode === 'all' || (dropped && hasMpf);
    if (dropTail) {
      for (let i = keep.length - 1; i >= 0; i--) if (keep[i].kind === 'mpf') keep.splice(i, 1);
    } else if (tail.length) {
      scrubTailGps(tail);
    }
    const parts = [b.subarray(0, 2)];
    keep.forEach((x) => { parts.push(b.subarray(x.seg.start, x.seg.end)); });
    /* 向きを残すときは、JFIF の直後（なければ SOI の直後）に最小の Exif を入れる */
    if (mode === 'all' && opt.keepOrientation && orientation && orientation !== 1 && orientation <= 8) {
      const jfif = keep.findIndex((x) => x.kind === 'jfif');
      const exif = app1(concat([new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0]), orientationTiff(orientation)]));
      parts.splice(jfif >= 0 ? jfif + 2 : 1, 0, exif);
    }
    if (!dropTail && tail.length) parts.push(tail);
    return concat(parts);
  }

  /* ---------- PNG ---------- */
  function pngChunks(b) {
    const list = [];
    let i = 8;
    while (i + 12 <= b.length) {
      const len = be32(b, i);
      const type = ascii(b, i + 4, 4);
      if (i + 12 + len > b.length) return null;
      list.push({ type: type, start: i, data: i + 8, len: len, end: i + 12 + len });
      i += 12 + len;
      if (type === 'IEND') break;
    }
    return list;
  }
  function pngText(b, c) {
    const d = b.subarray(c.data, c.data + c.len);
    const z = d.indexOf(0);
    const key = ascii(d, 0, z < 0 ? Math.min(d.length, 79) : z);
    let text = '';
    if (c.type === 'tEXt' && z >= 0) text = ascii(d, z + 1, d.length - z - 1);
    else if (c.type === 'iTXt' && z >= 0 && d[z + 1] === 0) {
      let q = z + 3;
      const z1 = d.indexOf(0, q); if (z1 < 0) return { key: key, text: '' };
      const z2 = d.indexOf(0, z1 + 1); if (z2 < 0) return { key: key, text: '' };
      q = z2 + 1;
      text = utf8(d.subarray(q));
    }
    return { key: key, text: text, compressed: c.type === 'zTXt' || (c.type === 'iTXt' && z >= 0 && d[z + 1] === 1) };
  }
  function readPng(b) {
    const r = emptyReport('png');
    const cs = pngChunks(b);
    if (!cs) { r.broken = true; return r; }
    cs.forEach((c) => {
      if (c.type === 'eXIf') {
        const x = readTiff(b, c.data, c.len);
        if (x && !r.exif) r.exif = x;
        if (x && x.gps) r.gps = true;
      } else if (c.type === 'tEXt' || c.type === 'iTXt' || c.type === 'zTXt') {
        const t = pngText(b, c);
        if (t.key === 'XML:com.adobe.xmp') {
          r.xmp = true;
          if (t.compressed || XMP_PLACE.test(t.text)) r.xmpPlace = true;
        } else {
          r.texts.push({ key: t.key, text: t.compressed ? '' : t.text.slice(0, 200) });
        }
      } else if (c.type === 'tIME') r.others.push('tIME');
    });
    return r;
  }
  function pngChunkBytes(type, data) {
    const out = new Uint8Array(12 + data.length);
    putBe32(out, 0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    putBe32(out, 8 + data.length, crc32(out, 4, 8 + data.length));
    return out;
  }
  function stripPng(src, mode, opt) {
    const b = new Uint8Array(src);
    const cs = pngChunks(b);
    if (!cs) throw new Error('broken');
    const parts = [b.subarray(0, 8)];
    cs.forEach((c) => {
      const isText = c.type === 'tEXt' || c.type === 'iTXt' || c.type === 'zTXt';
      if (c.type === 'eXIf') {
        if (mode === 'all') {
          const x = readTiff(b, c.data, c.len);
          if (opt.keepOrientation && x && x.orientation && x.orientation !== 1 && x.orientation <= 8) parts.push(pngChunkBytes('eXIf', orientationTiff(x.orientation)));
          return;
        }
        if (removeGpsInPlace(b, c.data, c.len)) putBe32(b, c.data + c.len, crc32(b, c.start + 4, c.data + c.len));
      } else if (isText) {
        if (mode === 'all') return;
        const t = pngText(b, c);
        if (t.key === 'XML:com.adobe.xmp' && (t.compressed || XMP_PLACE.test(t.text))) return;
      } else if (c.type === 'tIME' && mode === 'all') return;
      parts.push(b.subarray(c.start, c.end));
    });
    return concat(parts);
  }

  /* ---------- WebP ---------- */
  function webpChunks(b) {
    const list = [];
    const end = Math.min(b.length, 8 + le32(b, 4));
    let i = 12;
    while (i + 8 <= end) {
      const len = le32(b, i + 4);
      if (i + 8 + len > b.length) return null;
      list.push({ type: ascii(b, i, 4), start: i, data: i + 8, len: len, end: Math.min(b.length, i + 8 + len + (len & 1)) });
      i += 8 + len + (len & 1);
    }
    return list;
  }
  function webpExifStart(b, c) { return startsWith(b, c.data, 'Exif\0\0') ? c.data + 6 : c.data; }
  function readWebp(b) {
    const r = emptyReport('webp');
    const cs = webpChunks(b);
    if (!cs) { r.broken = true; return r; }
    cs.forEach((c) => {
      if (c.type === 'EXIF') {
        const s = webpExifStart(b, c);
        const x = readTiff(b, s, c.data + c.len - s);
        if (x && !r.exif) r.exif = x;
        if (x && x.gps) r.gps = true;
      } else if (c.type === 'XMP ') {
        r.xmp = true;
        if (XMP_PLACE.test(utf8(b.subarray(c.data, c.data + c.len)))) r.xmpPlace = true;
      }
    });
    return r;
  }
  function stripWebp(src, mode, opt) {
    const b = new Uint8Array(src);
    const cs = webpChunks(b);
    if (!cs) throw new Error('broken');
    const parts = [b.subarray(0, 12)];
    let clearFlags = 0;
    cs.forEach((c) => {
      if (c.type === 'EXIF') {
        const s = webpExifStart(b, c);
        if (mode === 'all') {
          const x = readTiff(b, s, c.data + c.len - s);
          if (opt.keepOrientation && x && x.orientation && x.orientation !== 1 && x.orientation <= 8) {
            const t = orientationTiff(x.orientation);
            const h = new Uint8Array(8);
            h.set([0x45, 0x58, 0x49, 0x46]);
            putLe32(h, 4, t.length);
            parts.push(h, t);
          } else clearFlags |= 0x08;
          return;
        }
        removeGpsInPlace(b, s, c.data + c.len - s);
      } else if (c.type === 'XMP ') {
        if (mode === 'all' || XMP_PLACE.test(utf8(b.subarray(c.data, c.data + c.len)))) { clearFlags |= 0x04; return; }
      }
      parts.push(b.subarray(c.start, c.end));
    });
    const out = concat(parts);
    putLe32(out, 4, out.length - 8);
    /* VP8X の旗（EXIF は 0x08、XMP は 0x04）を、取り除いたものだけ下ろす */
    if (clearFlags && startsWith(out, 12, 'VP8X')) out[20] &= ~clearFlags & 255;
    return out;
  }

  /* ---------- まとめの入口 ---------- */
  function read(bytes) {
    const b = u8(bytes);
    const type = detectType(b);
    try {
      if (type === 'jpeg') return readJpeg(b, 0);
      if (type === 'png') return readPng(b);
      if (type === 'webp') return readWebp(b);
    } catch (e) {
      const r = emptyReport(type); r.broken = true; return r;
    }
    return emptyReport(type);
  }

  /* mode: 'gps'（位置情報だけ）か 'all'（撮影情報をまるごと）。opt.keepOrientation で向きを残す */
  function strip(bytes, mode, opt) {
    const b = u8(bytes);
    const o = Object.assign({ keepOrientation: true }, opt || {});
    const m = mode === 'all' ? 'all' : 'gps';
    const type = detectType(b);
    if (type === 'jpeg') return stripJpeg(b, m, o);
    if (type === 'png') return stripPng(b, m, o);
    if (type === 'webp') return stripWebp(b, m, o);
    throw new Error('unsupported');
  }

  /* 消したあとにも場所の手がかりが残っていないか（自分で作ったファイルを読み直して確かめる） */
  function hasPlace(r) { return !!(r && (r.gps || r.xmpPlace || r.iptcPlace || r.extraGps)); }

  /* ---------- 表示用 ---------- */
  function fmtCoord(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
    return lat.toFixed(5) + ', ' + lon.toFixed(5);
  }
  function fmtBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  const EXT = { jpeg: 'jpg', png: 'png', webp: 'webp' };
  function outName(name, type, mode) {
    const s = String(name || 'photo');
    const dot = s.lastIndexOf('.');
    const base = (dot > 0 ? s.slice(0, dot) : s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || 'photo';
    const ext = dot > 0 && /^(jpe?g|png|webp)$/i.test(s.slice(dot + 1)) ? s.slice(dot + 1) : (EXT[type] || 'jpg');
    return base + (mode === 'all' ? '-clean.' : '-noloc.') + ext;
  }

  /* ---------- ZIP（圧縮なしの格納だけ。写真はもう圧縮されているので、縮めてもほとんど小さくならない） ---------- */
  function zip(files, date) {
    const d = date || new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const day = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const enc = new TextEncoder();
    const locals = [], centrals = [];
    let offset = 0;
    const used = {};
    files.forEach((f) => {
      let name = f.name;
      if (used[name]) {
        const dot = name.lastIndexOf('.');
        let k = 2;
        while (used[(dot > 0 ? name.slice(0, dot) : name) + '-' + k + (dot > 0 ? name.slice(dot) : '')]) k++;
        name = (dot > 0 ? name.slice(0, dot) : name) + '-' + k + (dot > 0 ? name.slice(dot) : '');
      }
      used[name] = true;
      const nb = enc.encode(name);
      const data = u8(f.data);
      const crc = crc32(data);
      const lh = new Uint8Array(30 + nb.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true); lv.setUint16(10, time, true); lv.setUint16(12, day, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
      lv.setUint16(26, nb.length, true); lv.setUint16(28, 0, true);
      lh.set(nb, 30);
      const ch = new Uint8Array(46 + nb.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true); cv.setUint16(12, time, true); cv.setUint16(14, day, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, nb.length, true); cv.setUint32(42, offset, true);
      ch.set(nb, 46);
      locals.push(lh, data);
      centrals.push(ch);
      offset += lh.length + data.length;
    });
    let csize = 0;
    centrals.forEach((c) => { csize += c.length; });
    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, csize, true); ev.setUint32(16, offset, true);
    return concat(locals.concat(centrals, [end]));
  }

  const api = {
    detectType: detectType, read: read, strip: strip, hasPlace: hasPlace, readTiff: readTiff,
    removeGpsInPlace: removeGpsInPlace, orientationTiff: orientationTiff, crc32: crc32, zip: zip,
    fmtCoord: fmtCoord, fmtBytes: fmtBytes, outName: outName
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IchiMeta = api;
})(typeof self !== 'undefined' ? self : this);
