// テスト用の小さなフォントを、その場で組み立てる（フォントのファイルをリポジトリに置かないため）。
// 形は OpenType の仕様どおりだが、見た目は四角や線だけの、描けるだけのグリフにしている。
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const K = require('../assets/kezuri.js')

export const bytes = (...xs) => Uint8Array.from(xs.flat(Infinity))
export const be16 = (v) => [(v >>> 8) & 255, v & 255]
export const be32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
const utf16 = (s) => [...s].flatMap((c) => be16(c.charCodeAt(0)))

// name 表（Windows・英語（米国）の記録だけ）
export function nameTable(names) {
  const ids = Object.keys(names).map(Number).sort((a, b) => a - b)
  const strs = ids.map((id) => utf16(names[id]))
  const head = [...be16(0), ...be16(ids.length), ...be16(6 + ids.length * 12)]
  let off = 0
  const recs = ids.flatMap((id, i) => {
    const r = [...be16(3), ...be16(1), ...be16(0x409), ...be16(id), ...be16(strs[i].length), ...be16(off)]
    off += strs[i].length
    return r
  })
  return bytes(head, recs, strs.flat())
}

function head(indexToLoc) {
  const b = new Uint8Array(54)
  b.set(be32(0x00010000), 0)
  b.set(be32(0x5f0f3cf5), 12)
  b.set(be16(1000), 18)
  b.set(be16(indexToLoc), 50)
  return b
}
function hhea(n) {
  const b = new Uint8Array(36)
  b.set(be32(0x00010000), 0)
  b.set(be16(n), 34)
  return b
}
function maxp(n, version = 0x00005000) {
  const b = new Uint8Array(version === 0x00005000 ? 6 : 32)
  b.set(be32(version), 0)
  b.set(be16(n), 4)
  return b
}
export function os2({ fsType = 0, first = 0x20, last = 0x7e } = {}) {
  const b = new Uint8Array(96)
  b.set(be16(4), 0)
  b.set(be16(400), 4)
  b.set(be16(fsType), 8)
  b.set(be16(first), 64)
  b.set(be16(last), 66)
  return b
}
// post 2.0（グリフ名はすべて .notdef を指す）
function post(n) {
  const b = new Uint8Array(34 + n * 2)
  b.set(be32(0x00020000), 0)
  b.set(be16(n), 32)
  return b
}
const hmtx = (n) => bytes(Array.from({ length: n }, (_, i) => [...be16(500 + i), ...be16(0)]))

// 点が1つだけの単純なグリフ（輪郭1つ）
const simple = (x) => bytes(be16(1), be16(0), be16(0), be16(x), be16(x), be16(0), be16(0), [1], be16(x), be16(x))
// 部品を2つ組み合わせた複合グリフ
const composite = (a, b) =>
  bytes(be16(0xffff), be16(0), be16(0), be16(100), be16(100), be16(0x0020 | 0x0001), be16(a), be16(0), be16(0), be16(0x0001), be16(b), be16(0), be16(10))

// TrueType のテスト用フォント。グリフ 0 .notdef / 1 A / 2 B / 3 Å（1 と 2 の複合）/ 4 C / 5 𠮷（BMP の外）
export function trueTypeFont({ fsType = 0, extra = {}, cmapMap } = {}) {
  const glyphs = [simple(1), simple(2), simple(3), composite(1, 2), simple(4), simple(5)]
  const n = glyphs.length
  const padded = glyphs.map((g) => bytes([...g], new Array((4 - (g.length % 4)) % 4).fill(0)))
  let off = 0
  const loca = []
  for (const g of padded) {
    loca.push(...be32(off))
    off += g.length
  }
  loca.push(...be32(off))
  const map = cmapMap || new Map([[0x41, 1], [0x42, 2], [0xc5, 3], [0x43, 4], [0x20bb7, 5]])
  const tables = {
    head: head(1), hhea: hhea(n), maxp: maxp(n, 0x00010000), hmtx: hmtx(n),
    loca: bytes(loca), glyf: bytes(padded.map((g) => [...g])),
    cmap: K.buildCmap(map), name: nameTable({ 0: 'Copyright test', 1: 'Kezuri Test', 2: 'Regular', 4: 'Kezuri Test', 6: 'KezuriTest-Regular' }),
    'OS/2': os2({ fsType }), post: post(n),
    DSIG: bytes(be32(1), be16(0), be16(0)), GSUB: bytes(be32(0x00010000), be16(0), be16(0), be16(0)),
    ...extra,
  }
  return K.buildSfnt(0x00010000, tables)
}

// Type 2 charstring: 幅なしで (x, 0) へ移って閉じる
const cs = (x) => bytes([x + 139, 139, 21], [14])

// CFF（CID ではない）のテスト用フォント。グリフ 0 .notdef / 1 A / 2 B / 3 C。Private にローカルの Subrs を持つ
export function cffBytes({ cid = false } = {}) {
  const n = 4
  const charstrings = K.buildIndex([cs(0), cs(1), cs(2), cs(3)])
  const subrs = K.buildIndex([bytes([11])])
  // charset 形式 0（グリフ 1〜3 の SID / CID）
  const charset = bytes([0], be16(34), be16(35), be16(36))
  const header = bytes(1, 0, 4, 1)
  const name = K.buildIndex([bytes([...'Kezuri'].map((c) => c.charCodeAt(0)))])
  const strings = K.buildIndex([])
  const gsubrs = K.buildIndex([])
  const privDict = (subrsAt) => K.parseDict(bytes([29, ...be32(subrsAt), 19], [139 + 10, 20]))
  const priv = (pd) => {
    const len = K.encodeDict(pd, { 19: [0] }).length
    return { len, bytes: bytes([...K.encodeDict(pd, { 19: [len] })], [...subrs]) }
  }
  const p = priv(privDict(0))
  if (!cid) {
    const topOps = (cso, cho, plen, po) => K.parseDict(bytes([29, ...be32(cho), 15], [29, ...be32(cso), 17], [29, ...be32(plen), 29, ...be32(po), 18]))
    const topLen = K.buildIndex([K.encodeDict(topOps(0, 0, 0, 0), null)]).length
    const base = header.length + name.length + topLen + strings.length + gsubrs.length
    const charsetAt = base
    const csAt = charsetAt + charset.length
    const privAt = csAt + charstrings.length
    const top = K.buildIndex([K.encodeDict(topOps(csAt, charsetAt, p.len, privAt), null)])
    return bytes([...header], [...name], [...top], [...strings], [...gsubrs], [...charset], [...charstrings], [...p.bytes])
  }
  // CID: ROS（12 30）、FDArray（12 36）・FDSelect（12 37）。フォント DICT は2つで、グリフ 0・1 は 0、2・3 は 1
  const fdSelect = bytes([3], be16(2), be16(0), [0], be16(2), [1], be16(n))
  const topOps = (cho, fso, cso, fao) => K.parseDict(bytes(
    [139, 140, 139, 12, 30],
    [29, ...be32(cho), 15], [29, ...be32(fso), 12, 37], [29, ...be32(cso), 17], [29, ...be32(fao), 12, 36],
  ))
  const fdDict = (plen, po) => K.parseDict(bytes([29, ...be32(plen), 29, ...be32(po), 18]))
  const topLen = K.buildIndex([K.encodeDict(topOps(0, 0, 0, 0), null)]).length
  const base = header.length + name.length + topLen + strings.length + gsubrs.length
  const charsetAt = base
  const fdSelAt = charsetAt + charset.length
  const csAt = fdSelAt + fdSelect.length
  const faLen = K.buildIndex([K.encodeDict(fdDict(0, 0), null), K.encodeDict(fdDict(0, 0), null)]).length
  const faAt = csAt + charstrings.length
  const p1At = faAt + faLen
  const p2At = p1At + p.bytes.length
  const fdArray = K.buildIndex([K.encodeDict(fdDict(p.len, p1At), null), K.encodeDict(fdDict(p.len, p2At), null)])
  const top = K.buildIndex([K.encodeDict(topOps(charsetAt, fdSelAt, csAt, faAt), null)])
  return bytes([...header], [...name], [...top], [...strings], [...gsubrs], [...charset], [...fdSelect], [...charstrings], [...fdArray], [...p.bytes], [...p.bytes])
}

export function cffFont({ cid = false } = {}) {
  const n = 4
  const map = new Map([[0x41, 1], [0x42, 2], [0x43, 3]])
  return K.buildSfnt(0x4f54544f, {
    'CFF ': cffBytes({ cid }), head: head(0), hhea: hhea(n), maxp: maxp(n), hmtx: hmtx(n),
    cmap: K.buildCmap(map), name: nameTable({ 1: 'Kezuri CFF', 2: 'Bold', 6: 'KezuriCFF-Bold' }),
    'OS/2': os2(), post: post(n),
  })
}
