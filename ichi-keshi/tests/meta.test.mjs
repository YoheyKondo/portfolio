// イチケシの読み書きのロジック (assets/meta.js) のテスト。
// 試験用の写真は、ここで Exif（CIPA DC-008 の TIFF の形）を組み立てて、小さな本物の JPEG・PNG・WebP に入れて作る
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import zlib from 'node:zlib'

const require = createRequire(import.meta.url)
const M = require('../assets/meta.js')

// 2×2 画素の JPEG（JFIF）と WebP（VP8）。Pillow で作ったもの
const TINY_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqD/9k=', 'base64')
const TINY_WEBP = Buffer.from('UklGRjYAAABXRUJQVlA4ICoAAACQAQCdASoCAAIAAsBMJaACdLoAA5gA/u2QP4hd7G2//PTP62/j/xkAAAA=', 'base64')

// ---------- Exif を組み立てる ----------
// 値は [tag, type, count, Uint8Array(ビッグ/リトルエンディアン済み)]。4 バイトを超える値は後ろの領域に置く
function tiff(le, ifds) {
  // ifds: { ifd0: entries, exif: entries, gps: entries, ifd1: entries }
  const w16 = (v) => le ? [v & 255, v >> 8] : [v >> 8, v & 255]
  const w32 = (v) => le ? [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24] : [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
  const order = ['ifd0', 'exif', 'gps', 'ifd1'].filter((k) => ifds[k])
  // 先に各 IFD の位置を決める（IFD の本体のあとにその IFD の値の領域を置く）
  const pos = {}
  let off = 8
  const layout = {}
  for (const k of order) {
    const ents = ifds[k].slice()
    if (k === 'ifd0') {
      if (ifds.exif) ents.push([0x8769, 4, 1, null])
      if (ifds.gps) ents.push([0x8825, 4, 1, null])
    }
    ents.sort((a, b) => a[0] - b[0])
    const head = 2 + ents.length * 12 + 4
    let data = 0
    for (const e of ents) if (e[3] && e[3].length > 4) data += e[3].length + (e[3].length & 1)
    pos[k] = off
    layout[k] = ents
    off += head + data
  }
  const out = new Uint8Array(off)
  out.set(le ? [0x49, 0x49] : [0x4d, 0x4d], 0)
  out.set(w16(42), 2)
  out.set(w32(8), 4)
  for (const k of order) {
    const ents = layout[k]
    let p = pos[k]
    out.set(w16(ents.length), p)
    let dataAt = p + 2 + ents.length * 12 + 4
    ents.forEach((e, i) => {
      const at = p + 2 + i * 12
      let val = e[3]
      if (e[0] === 0x8769) val = Uint8Array.from(w32(pos.exif))
      if (e[0] === 0x8825) val = Uint8Array.from(w32(pos.gps))
      out.set(w16(e[0]), at); out.set(w16(e[1]), at + 2); out.set(w32(e[2]), at + 4)
      if (val.length <= 4) out.set(val, at + 8)
      else { out.set(w32(dataAt), at + 8); out.set(val, dataAt); dataAt += val.length + (val.length & 1) }
    })
    const next = k === 'ifd0' && ifds.ifd1 ? pos.ifd1 : 0
    out.set(w32(next), p + 2 + ents.length * 12)
  }
  return out
}
function vals(le) {
  const w16 = (v) => le ? [v & 255, v >> 8] : [v >> 8, v & 255]
  const w32 = (v) => le ? [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24] : [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
  return {
    str: (s) => { const b = Buffer.from(s + '\0', 'latin1'); return [2, b.length, Uint8Array.from(b)] },
    short: (v) => [3, 1, Uint8Array.from([...w16(v), 0, 0])],
    byte: (v) => [1, 1, Uint8Array.from([v, 0, 0, 0])],
    rat: (...xs) => [5, xs.length, Uint8Array.from(xs.flatMap(([n, d]) => [...w32(n), ...w32(d)]))],
  }
}
function sampleTiff(le, withGps = true) {
  const v = vals(le)
  const e = (tag, [type, count, data]) => [tag, type, count, data]
  const ifds = {
    ifd0: [e(0x010f, v.str('TestMaker')), e(0x0110, v.str('Phone 99')), e(0x0112, v.short(6)), e(0x0131, v.str('Editor 1.0'))],
    exif: [e(0x9003, v.str('2026:12:20 10:11:12')), e(0xa431, v.str('SN12345')), e(0xa434, v.str('Lens 4mm'))],
    ifd1: [e(0x0103, v.short(6))],
  }
  if (withGps) {
    ifds.gps = [
      e(1, v.str('N')), e(2, v.rat([35, 1], [40, 1], [3000, 100])),
      e(3, v.str('E')), e(4, v.rat([139, 1], [45, 1], [5000, 100])),
      e(5, v.byte(0)), e(6, v.rat([125, 10])),
    ]
  }
  return tiff(le, ifds)
}
function jpegWith(...segs) {
  // SOI + JFIF(APP0) のあとに区切りを差し込み、残りは元の JPEG のまま
  const app0Len = (TINY_JPEG[4] << 8) | TINY_JPEG[5]
  const head = TINY_JPEG.subarray(0, 4 + app0Len)
  return Buffer.concat([head, ...segs, TINY_JPEG.subarray(4 + app0Len)])
}
function seg(marker, payload) {
  const n = payload.length + 2
  return Buffer.concat([Buffer.from([0xff, marker, n >> 8, n & 255]), Buffer.from(payload)])
}
const exifSeg = (t) => seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), Buffer.from(t)]))
const xmpSeg = (xml) => seg(0xe1, Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1'), Buffer.from(xml)]))
const XMP_GPS = '<x:xmpmeta><rdf:Description exif:GPSLatitude="35,40.5N" exif:GPSLongitude="139,45.8E" xmp:CreatorTool="Editor"/></x:xmpmeta>'
const XMP_PLAIN = '<x:xmpmeta><rdf:Description xmp:CreatorTool="Editor" xmp:Rating="3"/></x:xmpmeta>'

// 画像の圧縮データ（SOS から EOI まで）が変わっていないことを確かめるために取り出す
function scanData(b) {
  const i = Buffer.from(b).indexOf(Buffer.from([0xff, 0xda]))
  return Buffer.from(b.subarray(i))
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} が ${b} ±${tol} の外`)

// ---------- 形式 ----------
test('先頭のバイトから JPEG・PNG・WebP・HEIC・GIF を見分け、知らないものは null を返す', () => {
  assert.equal(M.detectType(TINY_JPEG), 'jpeg')
  assert.equal(M.detectType(TINY_WEBP), 'webp')
  assert.equal(M.detectType(Buffer.from('\x89PNG\r\n\x1a\n0000', 'latin1')), 'png')
  assert.equal(M.detectType(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0', 'latin1')), 'heic')
  assert.equal(M.detectType(Buffer.from('GIF89a......', 'latin1')), 'gif')
  assert.equal(M.detectType(Buffer.from('hello world!', 'latin1')), null)
})

// ---------- 読む ----------
for (const le of [false, true]) {
  test(`JPEG の Exif（${le ? 'リトル' : 'ビッグ'}エンディアン）から緯度・経度・高度・機種・撮影日時・シリアル番号・サムネイルを読む`, () => {
    const r = M.read(jpegWith(exifSeg(sampleTiff(le))))
    assert.equal(r.type, 'jpeg')
    assert.equal(r.gps, true)
    near(r.exif.gps.lat, 35 + 40 / 60 + 30 / 3600, 1e-9, '緯度')
    near(r.exif.gps.lon, 139 + 45 / 60 + 50 / 3600, 1e-9, '経度')
    near(r.exif.gps.alt, 12.5, 1e-9, '高度')
    assert.equal(r.exif.fields.make, 'TestMaker')
    assert.equal(r.exif.fields.model, 'Phone 99')
    assert.equal(r.exif.fields.dateOriginal, '2026:12:20 10:11:12')
    assert.equal(r.exif.fields.bodySerial, 'SN12345')
    assert.equal(r.exif.orientation, 6)
    assert.equal(r.exif.hasThumbnail, true)
  })
}

test('南緯・西経は負の値になる', () => {
  const v = vals(false)
  const t = tiff(false, {
    ifd0: [[0x010f, ...v.str('X')]],
    gps: [[1, ...v.str('S')], [2, ...v.rat([33, 1], [52, 1], [0, 1])], [3, ...v.str('W')], [4, ...v.rat([70, 1], [30, 1], [0, 1])]],
  })
  const r = M.read(jpegWith(exifSeg(t)))
  near(r.exif.gps.lat, -(33 + 52 / 60), 1e-9, '緯度')
  near(r.exif.gps.lon, -70.5, 1e-9, '経度')
})

test('XMP に場所の項目があれば xmpPlace、なければ xmp だけが立つ', () => {
  assert.equal(M.read(jpegWith(xmpSeg(XMP_GPS))).xmpPlace, true)
  const r = M.read(jpegWith(xmpSeg(XMP_PLAIN)))
  assert.equal(r.xmp, true)
  assert.equal(r.xmpPlace, false)
})

test('撮影情報のない JPEG は、位置情報なしとして読める', () => {
  const r = M.read(TINY_JPEG)
  assert.equal(r.gps, false)
  assert.equal(r.exif, null)
  assert.equal(M.hasPlace(r), false)
})

test('壊れた値（範囲外を指す位置）が入っていても例外にならない', () => {
  const t = sampleTiff(false)
  t[t.length - 3] = 0xff // 末尾の値をいじる
  const bad = Buffer.from(t)
  bad.writeUInt32BE(0xfffffff0, 4) // 0 番目の IFD の位置を壊す
  assert.doesNotThrow(() => M.read(jpegWith(exifSeg(bad))))
  assert.doesNotThrow(() => M.read(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00])))
})

// ---------- JPEG を消す ----------
for (const le of [false, true]) {
  test(`位置情報だけ消すと、JPEG（${le ? 'リトル' : 'ビッグ'}エンディアン）の GPS はなくなり、機種・日時・向きは残り、長さと画像のデータは変わらない`, () => {
    const src = jpegWith(exifSeg(sampleTiff(le)))
    const out = M.strip(src, 'gps')
    assert.equal(out.length, src.length)
    const r = M.read(out)
    assert.equal(r.gps, false)
    assert.equal(r.exif.gps, null)
    assert.equal(r.exif.fields.model, 'Phone 99')
    assert.equal(r.exif.fields.dateOriginal, '2026:12:20 10:11:12')
    assert.equal(r.exif.orientation, 6)
    assert.equal(r.exif.hasThumbnail, true)
    assert.deepEqual(scanData(out), scanData(src))
    // 緯度の値（35/1, 40/1）のバイト列そのものが消えている
    const lat = Buffer.from(le ? [35, 0, 0, 0, 1, 0, 0, 0, 40, 0, 0, 0] : [0, 0, 0, 35, 0, 0, 0, 1, 0, 0, 0, 40])
    assert.equal(Buffer.from(src).includes(lat), true)
    assert.equal(Buffer.from(out).includes(lat), false)
  })
}

test('位置情報だけ消すとき、場所の入った XMP は外し、場所のない XMP は残す', () => {
  const a = M.read(M.strip(jpegWith(exifSeg(sampleTiff(false)), xmpSeg(XMP_GPS)), 'gps'))
  assert.equal(a.xmp, false)
  assert.equal(M.hasPlace(a), false)
  const b = M.read(M.strip(jpegWith(exifSeg(sampleTiff(false)), xmpSeg(XMP_PLAIN)), 'gps'))
  assert.equal(b.xmp, true)
})

test('撮影情報をまるごと消すと、Exif・XMP・コメントがなくなり、向き（6）だけの小さな Exif が残る', () => {
  const src = jpegWith(exifSeg(sampleTiff(false)), xmpSeg(XMP_PLAIN), seg(0xfe, Buffer.from('my comment')))
  const out = M.strip(src, 'all')
  const r = M.read(out)
  assert.equal(r.gps, false)
  assert.equal(r.xmp, false)
  assert.deepEqual(r.comments, [])
  assert.equal(r.exif.orientation, 6)
  assert.deepEqual(r.exif.fields, {})
  assert.equal(r.exif.hasThumbnail, false)
  assert.deepEqual(scanData(out), scanData(src))
  // JFIF は先頭のまま
  assert.equal(Buffer.from(out.subarray(6, 10)).toString('latin1'), 'JFIF')
})

test('向きを残さない設定なら、まるごと消したあとに Exif はひとつも残らない', () => {
  const out = M.strip(jpegWith(exifSeg(sampleTiff(false))), 'all', { keepOrientation: false })
  assert.equal(M.read(out).exif, null)
})

test('ICC プロファイル（色の情報）は、まるごと消すときも残す', () => {
  const icc = seg(0xe2, Buffer.concat([Buffer.from('ICC_PROFILE\0', 'latin1'), Buffer.from([1, 1, 9, 9, 9, 9])]))
  const out = M.strip(jpegWith(exifSeg(sampleTiff(false)), icc), 'all')
  assert.equal(Buffer.from(out).includes(Buffer.from('ICC_PROFILE\0', 'latin1')), true)
})

test('IPTC の市区町村（2:90）があれば場所ありと読み、位置情報だけ消すときに外す', () => {
  const iptc = Buffer.concat([Buffer.from([0x1c, 2, 90, 0, 6]), Buffer.from('Shibuy')])
  const res = Buffer.concat([Buffer.from('8BIM', 'latin1'), Buffer.from([4, 4, 0, 0]), Buffer.from([0, 0, 0, iptc.length]), iptc])
  const app13 = seg(0xed, Buffer.concat([Buffer.from('Photoshop 3.0\0', 'latin1'), res]))
  const src = jpegWith(app13)
  assert.equal(M.read(src).iptcPlace, true)
  assert.equal(M.read(M.strip(src, 'gps')).iptc, false)
})

test('後ろにつながった付属の画像（MPF）の位置情報も、位置情報だけ消すときに長さを変えずに消す', () => {
  const second = jpegWith(exifSeg(sampleTiff(true)))
  const mpf = seg(0xe2, Buffer.concat([Buffer.from('MPF\0', 'latin1'), Buffer.from('MM\0*\0\0\0\x08', 'latin1')]))
  const src = Buffer.concat([jpegWith(exifSeg(sampleTiff(false)), mpf), second])
  const r = M.read(src)
  assert.equal(r.extraImages, 1)
  assert.equal(r.extraGps, true)
  const out = M.strip(src, 'gps')
  assert.equal(out.length, src.length)
  const r2 = M.read(out)
  assert.equal(r2.extraImages, 1)
  assert.equal(M.hasPlace(r2), false)
})

test('まるごと消すときは、MPF と後ろの付属の画像も外す', () => {
  const mpf = seg(0xe2, Buffer.concat([Buffer.from('MPF\0', 'latin1'), Buffer.from('MM\0*\0\0\0\x08', 'latin1')]))
  const src = Buffer.concat([jpegWith(exifSeg(sampleTiff(false)), mpf), jpegWith(exifSeg(sampleTiff(true)))])
  const r = M.read(M.strip(src, 'all'))
  assert.equal(r.extraImages, 0)
  assert.equal(Buffer.from(M.strip(src, 'all')).includes(Buffer.from('MPF\0', 'latin1')), false)
})

// ---------- PNG ----------
function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'latin1')
  Buffer.from(data).copy(out, 8)
  out.writeUInt32BE(M.crc32(out, 4, 8 + data.length), 8 + data.length)
  return out
}
function tinyPng(...extra) {
  const ihdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0])
  const raw = Buffer.from([0, 255, 0, 0, 255, 0, 0, 0, 0, 0, 255, 0, 0, 255])
  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), pngChunk('IHDR', ihdr), ...extra,
    pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0)),
  ])
}
function pngChunksOk(b) {
  let i = 8
  while (i < b.length) {
    const len = Buffer.from(b).readUInt32BE(i)
    const crc = Buffer.from(b).readUInt32BE(i + 8 + len)
    if (M.crc32(b, i + 4, i + 8 + len) !== crc) return false
    i += 12 + len
  }
  return i === b.length
}

test('crc32 は既知の値（"123456789" → cbf43926）を返す', () => {
  assert.equal(M.crc32(Buffer.from('123456789')).toString(16), 'cbf43926')
})

test('PNG の eXIf から位置情報を読み、位置情報だけ消すと GPS がなくなって CRC も正しい', () => {
  const src = tinyPng(pngChunk('eXIf', sampleTiff(false)), pngChunk('tEXt', Buffer.from('Comment\0hello', 'latin1')))
  const r = M.read(src)
  assert.equal(r.gps, true)
  assert.deepEqual(r.texts, [{ key: 'Comment', text: 'hello' }])
  const out = M.strip(src, 'gps')
  assert.equal(out.length, src.length)
  assert.equal(pngChunksOk(out), true)
  const r2 = M.read(out)
  assert.equal(r2.gps, false)
  assert.equal(r2.exif.fields.model, 'Phone 99')
  assert.equal(r2.texts.length, 1)
})

test('PNG をまるごと消すと、文字の情報と時刻（tIME）も外れ、画素のデータ（IDAT）は同じまま', () => {
  const time = pngChunk('tIME', Buffer.from([7, 234, 12, 20, 1, 2, 3]))
  const src = tinyPng(pngChunk('eXIf', sampleTiff(false)), pngChunk('tEXt', Buffer.from('Comment\0hello', 'latin1')), time)
  const out = M.strip(src, 'all', { keepOrientation: false })
  assert.equal(pngChunksOk(out), true)
  const r = M.read(out)
  assert.equal(r.exif, null)
  assert.deepEqual(r.texts, [])
  assert.deepEqual(r.others, [])
  const idat = (b) => { const i = Buffer.from(b).indexOf('IDAT'); return Buffer.from(b.subarray(i - 4)) }
  assert.deepEqual(idat(out), idat(src))
})

// ---------- WebP ----------
function webpWith(...chunks) {
  // VP8X（拡張形式）にして、EXIF・XMP の塊を後ろに足す
  const vp8 = TINY_WEBP.subarray(12)
  let flags = 0
  for (const c of chunks) {
    if (c.subarray(0, 4).toString('latin1') === 'EXIF') flags |= 0x08
    if (c.subarray(0, 4).toString('latin1') === 'XMP ') flags |= 0x04
  }
  const vp8x = Buffer.from([0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, flags, 0, 0, 0, 1, 0, 0, 1, 0, 0])
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), vp8x, vp8, ...chunks])
  const head = Buffer.alloc(8)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(body.length, 4)
  return Buffer.concat([head, body])
}
function riffChunk(type, data) {
  const pad = data.length & 1
  const out = Buffer.alloc(8 + data.length + pad)
  out.write(type, 0, 'latin1')
  out.writeUInt32LE(data.length, 4)
  Buffer.from(data).copy(out, 8)
  return out
}

test('WebP の EXIF から位置情報を読み、位置情報だけ消すと GPS がなくなる', () => {
  const src = webpWith(riffChunk('EXIF', sampleTiff(true)))
  assert.equal(M.read(src).gps, true)
  const out = M.strip(src, 'gps')
  assert.equal(out.length, src.length)
  const r = M.read(out)
  assert.equal(r.gps, false)
  assert.equal(r.exif.fields.make, 'TestMaker')
})

test('WebP をまるごと消すと EXIF・XMP の塊が外れ、VP8X の旗と RIFF の長さが合う', () => {
  const src = webpWith(riffChunk('EXIF', sampleTiff(true)), riffChunk('XMP ', Buffer.from(XMP_GPS)))
  const out = M.strip(src, 'all', { keepOrientation: false })
  const r = M.read(out)
  assert.equal(r.exif, null)
  assert.equal(r.xmp, false)
  assert.equal(Buffer.from(out).readUInt32LE(4), out.length - 8)
  assert.equal(out[20] & 0x0c, 0)
  // 向きを残すときは、向きだけの EXIF の塊が残り、EXIF の旗も立ったまま
  const kept = M.strip(src, 'all')
  assert.equal(M.read(kept).exif.orientation, 6)
  assert.deepEqual(M.read(kept).exif.fields, {})
  assert.equal(kept[20] & 0x0c, 0x08)
  assert.equal(Buffer.from(kept).readUInt32LE(4), kept.length - 8)
})

// ---------- そのほか ----------
test('対応していない形式（HEIC）を消そうとすると unsupported の例外になる', () => {
  assert.throws(() => M.strip(Buffer.from('\0\0\0\x18ftypheic\0\0\0\0', 'latin1'), 'gps'), /unsupported/)
})

test('保存する名前は、消し方に合わせて -noloc / -clean を付け、使えない文字を _ にする', () => {
  assert.equal(M.outName('IMG_0001.JPG', 'jpeg', 'gps'), 'IMG_0001-noloc.JPG')
  assert.equal(M.outName('旅行:1.webp', 'webp', 'all'), '旅行_1-clean.webp')
  assert.equal(M.outName('noext', 'png', 'gps'), 'noext-noloc.png')
})

test('緯度・経度は小数 5 桁で表示し、数でなければ空にする', () => {
  assert.equal(M.fmtCoord(35.681236, 139.767163), '35.68124, 139.76716')
  assert.equal(M.fmtCoord(null, 1), '')
})

test('ZIP は格納だけの正しい形で、名前が重なれば -2 を付け、中身の CRC が合う', () => {
  const a = Buffer.from('hello'), b = Buffer.from('world!')
  const z = Buffer.from(M.zip([{ name: 'a.jpg', data: a }, { name: 'a.jpg', data: b }], new Date(2026, 11, 22, 9, 0, 0)))
  assert.equal(z.readUInt32LE(0), 0x04034b50)
  const eocd = z.length - 22
  assert.equal(z.readUInt32LE(eocd), 0x06054b50)
  assert.equal(z.readUInt16LE(eocd + 10), 2)
  let p = z.readUInt32LE(eocd + 16)
  const names = []
  for (let k = 0; k < 2; k++) {
    const n = z.readUInt16LE(p + 28)
    names.push(z.subarray(p + 46, p + 46 + n).toString('utf8'))
    const local = z.readUInt32LE(p + 42)
    const size = z.readUInt32LE(local + 18)
    const nl = z.readUInt16LE(local + 26)
    const data = z.subarray(local + 30 + nl, local + 30 + nl + size)
    assert.equal(M.crc32(data), z.readUInt32LE(p + 16))
    p += 46 + n
  }
  assert.deepEqual(names, ['a.jpg', 'a-2.jpg'])
})
