// モジケズリのロジック (assets/kezuri.js・assets/jis.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync, inflateSync } from 'node:zlib'
import { createRequire } from 'node:module'
import { trueTypeFont, cffFont, bytes, be16, be32 } from './fixtures.mjs'

const require = createRequire(import.meta.url)
const K = require('../assets/kezuri.js')
const J = require('../assets/jis.js')

const u16 = (b, o) => (b[o] << 8) | b[o + 1]
const u32 = (b, o) => b[o] * 0x1000000 + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3])
const subsetOf = (sfnt, cps, opts) => K.subset(K.parseSfnt(sfnt), cps, opts)

test('先頭のバイトで TTF・OTF・WOFF・WOFF2・コレクションを見分け、WOFF2 とコレクションは理由を添えて断る', () => {
  assert.equal(K.sniff(trueTypeFont()), 'sfnt')
  assert.equal(K.sniff(cffFont()), 'sfnt')
  assert.equal(K.sniff(bytes([...'wOFF'].map((c) => c.charCodeAt(0)), new Array(40).fill(0))), 'woff')
  const woff2 = bytes([...'wOF2'].map((c) => c.charCodeAt(0)), new Array(40).fill(0))
  const ttc = bytes([...'ttcf'].map((c) => c.charCodeAt(0)), new Array(40).fill(0))
  assert.equal(K.sniff(woff2), 'woff2')
  assert.equal(K.sniff(ttc), 'collection')
  assert.equal(K.sniff(new Uint8Array(3)), 'unknown')
  assert.throws(() => K.parseSfnt(woff2), /WOFF2/)
  assert.throws(() => K.parseSfnt(ttc), /\.ttc/)
  assert.throws(() => K.parseSfnt(new Uint8Array(20)), /読めませんでした/)
})

test('検算値は 4 バイトずつ足し、足りない末尾は 0 で埋める', () => {
  assert.equal(K.checksum(bytes(0, 0, 0, 1, 0, 0, 0, 2), 0, 8), 3)
  assert.equal(K.checksum(bytes(0, 0, 0, 1, 1), 0, 5), 1 + 0x01000000)
  assert.equal(K.checksum(bytes(0xff, 0xff, 0xff, 0xff, 0, 0, 0, 2), 0, 8), 1)
})

test('組み立てた sfnt は表が名前順に並び、全体の検算値が仕様の 0xB1B0AFBA になる', () => {
  for (const font of [trueTypeFont(), cffFont(), subsetOf(trueTypeFont(), [0x41]).bytes, subsetOf(cffFont(), [0x41]).bytes]) {
    const f = K.parseSfnt(font)
    assert.deepEqual(f.order, [...f.order].sort())
    assert.equal(K.checksum(font, 0, font.length), 0xb1b0afba)
    for (let i = 0; i < f.order.length; i++) {
      const d = 12 + i * 16
      assert.equal(u32(font, d + 8) % 4, 0, '表は 4 バイト境界から始まる')
      const off = u32(font, d + 8)
      const len = u32(font, d + 12)
      const data = font.slice(off, off + len)
      if (f.order[i] === 'head') data.fill(0, 8, 12) // head の検算値は checkSumAdjustment を 0 にして数える
      assert.equal(u32(font, d + 4), K.checksum(data, 0, len))
    }
  }
})

test('cmap は BMP を format 4、BMP の外を format 12 で書き、読み直すと同じ対応になる', () => {
  // 差が一定の並び（idDelta）・差がばらばらの並び（glyphIdArray）・飛び飛びの字・BMP の外を混ぜる
  const map = new Map([[0x20, 1], [0x41, 2], [0x42, 3], [0x43, 4], [0x3042, 9], [0x3043, 7], [0x3044, 8], [0x4e00, 5], [0x20bb7, 6]])
  const cmap = K.buildCmap(map)
  assert.equal(u16(cmap, 2), 2, '(3,1) と (3,10) の2つ')
  assert.deepEqual([u16(cmap, 4), u16(cmap, 6), u16(cmap, 12), u16(cmap, 14)], [3, 1, 3, 10])
  const font = { tables: { cmap, maxp: bytes(be32(0x5000), be16(10)) } }
  assert.deepEqual([...K.readCmap(font)].sort((a, b) => a[0] - b[0]), [...map].sort((a, b) => a[0] - b[0]))
  // BMP だけなら format 4 だけ
  const bmpOnly = K.buildCmap(new Map([[0x41, 1]]))
  assert.equal(u16(bmpOnly, 2), 1)
  assert.equal(u16(bmpOnly, u32(bmpOnly, 8)), 4)
})

test('cmap の format 4 が 64KB を超えるほど字が多いときは、format 12 だけにする', () => {
  // 1 字おきに 2 万字（区切りが 2 万個できる）
  const map = new Map(Array.from({ length: 20000 }, (_, i) => [0x100 + i * 2, (i * 7) % 3000 + 1]))
  const cmap = K.buildCmap(map)
  assert.equal(u16(cmap, 2), 1)
  assert.deepEqual([u16(cmap, 4), u16(cmap, 6)], [3, 10])
  const font = { tables: { cmap, maxp: bytes(be32(0x5000), be16(3001)) } }
  assert.equal(K.readCmap(font).size, 20000)
})

test('フォントの名前・ライセンス・fsType・輪郭の形を読む', () => {
  const info = K.fontInfo(K.parseSfnt(trueTypeFont()))
  assert.equal(info.family, 'Kezuri Test')
  assert.equal(info.psName, 'KezuriTest-Regular')
  assert.equal(info.copyright, 'Copyright test')
  assert.equal(info.outline, 'TrueType')
  assert.equal(info.numGlyphs, 6)
  assert.equal(info.variable, false)
  assert.equal(K.fontInfo(K.parseSfnt(cffFont())).outline, 'CFF')
})

test('fsType の「サブセット化しない」は断り、「制限付き」は削れるが注意として返す', () => {
  assert.deepEqual(K.permission(0), { ok: true, level: 'ok' })
  assert.deepEqual(K.permission(0x0100), { ok: false, level: 'no-subset' })
  assert.deepEqual(K.permission(0x0108), { ok: false, level: 'no-subset' })
  assert.deepEqual(K.permission(0x0002), { ok: true, level: 'restricted' })
  assert.deepEqual(K.permission(0x0200), { ok: true, level: 'bitmap-only' })
  assert.throws(() => subsetOf(trueTypeFont({ fsType: 0x0100 }), [0x41]), /サブセット化してはいけない/)
})

test('可変フォントと、選んだ字が1つも入っていないときは断る', () => {
  assert.throws(() => subsetOf(trueTypeFont({ extra: { fvar: bytes(be32(0x00010000)) } }), [0x41]), /可変フォント/)
  assert.throws(() => subsetOf(trueTypeFont(), [0x3042]), /1字も入っていません/)
})

test('TrueType: 選んだ字と .notdef・複合グリフの部品だけを残し、ほかのグリフは空にする（番号は変えない）', () => {
  const r = subsetOf(trueTypeFont(), [0x41, 0xc5, 0x3042])
  assert.deepEqual(r.kept, [0x41, 0xc5])
  assert.deepEqual(r.missing, [0x3042])
  assert.equal(r.glyphs, 4, '.notdef・A・Å と、Å の部品の B')
  const f = K.parseSfnt(r.bytes)
  assert.equal(u16(f.tables.maxp, 4), 6, 'グリフの数は元のまま')
  const offs = K.readLoca(f)
  const len = (g) => offs[g + 1] - offs[g]
  assert.ok(len(0) > 0 && len(1) > 0 && len(2) > 0 && len(3) > 0)
  assert.equal(len(4), 0, 'C は空')
  assert.equal(len(5), 0, '𠮷 は空')
  // 字の対応は残した字だけ
  assert.deepEqual([...K.readCmap(f)].sort((a, b) => a[0] - b[0]), [[0x41, 1], [0xc5, 3]])
})

test('TrueType: 残すグリフが小さいときは loca を短い形（2 バイト）にし、head の indexToLocFormat も直す', () => {
  const f = K.parseSfnt(subsetOf(trueTypeFont(), [0x41]).bytes)
  assert.equal(u16(f.tables.head, 50), 0)
  assert.equal(f.tables.loca.length, 7 * 2)
})

test('DSIG と GSUB・GPOS などは外し、残すを選ぶと GSUB は残す。post は名前なしの 3.0 にする', () => {
  const plain = K.parseSfnt(subsetOf(trueTypeFont(), [0x41]).bytes)
  assert.ok(!plain.tables.DSIG && !plain.tables.GSUB)
  assert.equal(u32(plain.tables.post, 0), 0x00030000)
  assert.equal(plain.tables.post.length, 32)
  const kept = K.parseSfnt(subsetOf(trueTypeFont(), [0x41], { keepLayout: true }).bytes)
  assert.ok(kept.tables.GSUB && !kept.tables.DSIG)
})

test('OS/2 の最初と最後の字（usFirstCharIndex・usLastCharIndex）を残した字に合わせる', () => {
  const f = K.parseSfnt(subsetOf(trueTypeFont(), [0x43, 0xc5, 0x20bb7]).bytes)
  assert.equal(u16(f.tables['OS/2'], 64), 0x43)
  assert.equal(u16(f.tables['OS/2'], 66), 0xffff, 'BMP の外の字があるときは 0xFFFF')
})

for (const cid of [false, true]) {
  test(`CFF${cid ? '（CID）' : ''}: 残さないグリフの charstring を endchar だけにし、charset・Private・Subrs${cid ? '・FDSelect・FDArray' : ''} は読める形で残す`, () => {
    const r = subsetOf(cffFont({ cid }), [0x41, 0x43])
    assert.equal(r.glyphs, 3)
    const f = K.parseSfnt(r.bytes)
    const cff = f.tables['CFF ']
    const hdr = cff[2]
    const nameIx = K.cffIndex(cff, hdr)
    const topIx = K.cffIndex(cff, nameIx.end)
    const top = K.parseDict(topIx.item(0))
    const arg = (d, op) => d.find((e) => e.op === op)?.args
    const cs = K.cffIndex(cff, arg(top, 17)[0])
    assert.equal(cs.count, 4)
    assert.deepEqual([...cs.item(2)], [14], 'B は endchar だけ')
    assert.deepEqual([...cs.item(1)], [140, 139, 21, 14], 'A は元のまま')
    assert.deepEqual([...cff.subarray(arg(top, 15)[0], arg(top, 15)[0] + 7)], [0, 0, 34, 0, 35, 0, 36], 'charset は元のまま')
    const privs = []
    if (cid) {
      const fdSel = arg(top, 1237)[0]
      assert.deepEqual([...cff.subarray(fdSel, fdSel + 10)], [3, 0, 2, 0, 0, 0, 0, 2, 1, 0])
      const fa = K.cffIndex(cff, arg(top, 1236)[0])
      assert.equal(fa.count, 2)
      for (let i = 0; i < 2; i++) privs.push(arg(K.parseDict(fa.item(i)), 18))
    } else {
      privs.push(arg(top, 18))
    }
    for (const [size, off] of privs) {
      const pd = K.parseDict(cff.subarray(off, off + size))
      assert.deepEqual(arg(pd, 20), [10], 'defaultWidthX は元のまま')
      const subrs = K.cffIndex(cff, off + arg(pd, 19)[0])
      assert.deepEqual([...subrs.item(0)], [11], 'ローカルの Subrs をたどれる')
    }
  })
}

test('名前を付け替えると name 表のファミリー名と PostScript 名が変わり、CFF の名前も同じ PostScript 名になる', () => {
  const t = K.parseSfnt(subsetOf(trueTypeFont(), [0x41], { rename: 'Site Font' }).bytes)
  const ti = K.fontInfo(t)
  assert.equal(ti.family, 'Site Font')
  assert.equal(ti.psName, 'SiteFont-Regular')
  assert.equal(ti.fullName, 'Site Font')
  assert.equal(ti.copyright, 'Copyright test', '著作権の表示は残す')
  const c = K.parseSfnt(subsetOf(cffFont(), [0x41], { rename: 'サイト用' }).bytes)
  assert.equal(K.fontInfo(c).family, 'サイト用')
  assert.equal(K.fontInfo(c).fullName, 'サイト用 Bold')
  assert.equal(K.fontInfo(c).psName, 'MojiKezuriSubset-Bold', 'ASCII のない名前は決まった PostScript 名にする')
  const cff = c.tables['CFF ']
  assert.equal(String.fromCharCode(...K.cffIndex(cff, cff[2]).item(0)), 'MojiKezuriSubset-Bold')
})

test('PostScript 名は使えない字を除いて 63 字までにする', () => {
  assert.equal(K.postScriptName('My (Site) Font/2', 'Bold Italic'), 'MySiteFont2-BoldItalic')
  assert.equal(K.postScriptName('A'.repeat(80), 'Regular').length, 63)
})

test('WOFF は表ごとに zlib で縮め、縮まない表は元のまま入れ、読み戻すと元の sfnt と同じ表になる', () => {
  const sfnt = subsetOf(trueTypeFont(), [0x41, 0xc5]).bytes
  const list = K.sfntTableList(sfnt)
  const compressed = list.map((t) => new Uint8Array(deflateSync(t.data)))
  const woff = K.buildWoff(sfnt, compressed)
  assert.equal(String.fromCharCode(...woff.subarray(0, 4)), 'wOFF')
  assert.equal(u32(woff, 8), woff.length, 'length はファイルの大きさ')
  assert.equal(u32(woff, 16), sfnt.length, 'totalSfntSize は元の sfnt の大きさ')
  const w = K.readWoff(woff)
  assert.deepEqual(w.tables.map((t) => t.tag), [...w.tables.map((t) => t.tag)].sort())
  const tables = {}
  for (const t of w.tables) {
    assert.ok(t.data.length <= t.origLength)
    tables[t.tag] = t.compressed ? new Uint8Array(inflateSync(t.data)) : t.data
  }
  const back = K.buildSfnt(w.flavor, tables)
  assert.deepEqual(back, sfnt)
  // 小さな表（maxp など）は縮まないので、元のまま入っている
  assert.ok(w.tables.some((t) => !t.compressed))
})

test('文章から字を集めるとき、制御文字を除き、半角の空白はいつも入れ、BMP の外の字も1字として数える', () => {
  assert.deepEqual(K.codepointsOf('あa\nあ\t𠮷'), [0x20, 0x61, 0x3042, 0x20bb7])
  assert.deepEqual(K.codepointsOf(''), [0x20])
  assert.deepEqual(K.codepointsOf(null), [0x20])
})

test('字のひな形: 半角英数字は 95 字、JIS の一覧は jis.js から取る', () => {
  assert.equal([...K.presetText('ascii')].length, 95)
  assert.equal([...K.presetText('zenkaku')].length, 94)
  assert.equal([...K.presetText('hankana')].length, 63)
  assert.ok(K.presetText('kana').includes('ゔ') && K.presetText('kana').includes('ー') && K.presetText('kana').includes('「'))
  assert.equal(K.presetText('jis1', J), J.kanji1)
  assert.equal(K.presetText('jis1'), '')
  assert.equal(K.presetText('nothing', J), '')
})

test('jis.js は JIS X 0208 の非漢字 524 字・第1水準 2,965 字・第2水準 3,390 字で、shift_jis の区点から作り直したものと同じ', () => {
  const d = new TextDecoder('shift_jis')
  const cell = (r, c) => d.decode(Uint8Array.of(((r - 1) >> 1) + (r <= 62 ? 0x81 : 0xc1), r % 2 ? c + 0x3f + (c >= 64 ? 1 : 0) : c + 0x9e))
  const rows = (a, b) => {
    let s = ''
    for (let r = a; r <= b; r++) for (let c = 1; c <= 94; c++) { const t = cell(r, c); if (t && t !== '\ufffd' && [...t].length === 1) s += t }
    return s
  }
  assert.equal(J.sym, rows(1, 8))
  assert.equal(J.kanji1, rows(16, 47))
  assert.equal(J.kanji2, rows(48, 84))
  assert.equal([...J.sym].length, 524)
  assert.equal([...J.kanji1].length, 2965)
  assert.equal([...J.kanji2].length, 3390)
  assert.equal([...J.kanji1][0], '亜')
  assert.equal([...J.kanji1].at(-1), '腕')
  assert.equal([...J.kanji2][0], '弌')
  assert.equal([...J.kanji2].at(-1), '熙')
})

test('unicode-range は続いた字を範囲にまとめ、16 進の大文字で書く', () => {
  assert.equal(K.unicodeRange([0x41, 0x20, 0x42, 0x43, 0x3042, 0x20bb7, 0x41]), 'U+20, U+41-43, U+3042, U+20BB7')
  assert.equal(K.unicodeRange([]), '')
})

test('@font-face の CSS は、名前の引用符を逃がし、形式と unicode-range を書く', () => {
  const css = K.fontFaceCss({ family: 'My "Font"', url: 'fonts/a.woff', format: 'woff', codepoints: [0x41, 0x42], weight: 700 })
  assert.match(css, /font-family: "My \\"Font\\"";/)
  assert.match(css, /src: url\("fonts\/a\.woff"\) format\("woff"\);/)
  assert.match(css, /font-weight: 700;/)
  assert.match(css, /font-display: swap;/)
  assert.match(css, /unicode-range: U\+41-42;/)
  assert.match(K.fontFaceCss({ family: 'a', url: 'a.otf', format: 'otf', codepoints: [0x41] }), /format\("opentype"\)/)
})

test('書き出すファイル名は、元の拡張子を外し、使えない字を除いて -subset を付ける', () => {
  assert.equal(K.outputName('NotoSansJP-Regular.otf', 'woff'), 'NotoSansJP-Regular-subset.woff')
  assert.equal(K.outputName('a/b:c?.ttf', 'ttf'), 'abc-subset.ttf')
  assert.equal(K.outputName('', 'woff'), 'font-subset.woff')
})

test('大きさは B・KB・MB で表す', () => {
  assert.equal(K.formatBytes(512), '512 B')
  assert.equal(K.formatBytes(2048), '2.0 KB')
  assert.equal(K.formatBytes(300 * 1024), '300 KB')
  assert.equal(K.formatBytes(5 * 1024 * 1024), '5.00 MB')
})

test('壊れたフォント（表が途中で切れている）は、読めない理由を返す', () => {
  const font = trueTypeFont()
  assert.throws(() => K.parseSfnt(font.subarray(0, 40)), /切れています/)
})
