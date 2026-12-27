// ファイルを開く部分 (assets/unpack.js) と読み込みの流れ (assets/load.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { gzipSync, deflateRawSync, crc32 } from 'node:zlib'
import { reportXml, fakeFile } from './helpers.mjs'

const require = createRequire(import.meta.url)
const U = require('../assets/unpack.js')
const L = require('../assets/load.js')

const enc = (s) => new TextEncoder().encode(s)

// 最小の zip を組み立てる（method: 0=保存, 8=deflate。bytes を渡すと text の代わりにそのバイト列を入れる）
function zip(entries) {
  const locals = []; const central = []; let off = 0
  for (const e of entries) {
    const name = enc(e.name); const raw = e.bytes ? new Uint8Array(e.bytes) : enc(e.text)
    const data = e.method === 0 ? raw : deflateRawSync(raw)
    const crc = crc32(raw)
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(e.flags || 0, 6); lh.writeUInt16LE(e.method, 8)
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26)
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(e.flags || 0, 8); ch.writeUInt16LE(e.method, 10)
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42)
    locals.push(lh, name, data); central.push(ch, name)
    off += 30 + name.length + data.length
  }
  const cd = Buffer.concat(central)
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16)
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]))
}
const budget = () => ({ left: U.LIMITS.total })

test('XML・gzip・zip（保存と deflate）の中身を取り出す', async () => {
  const x = reportXml()
  assert.equal((await U.extract('a.xml', enc(x), budget())).items[0].text, x)
  assert.equal((await U.extract('a.xml.gz', new Uint8Array(gzipSync(x)), budget())).items[0].name, 'a.xml')
  const z = zip([{ name: 'r1.xml', text: x, method: 8 }, { name: 'r2.xml', text: x, method: 0 }, { name: 'note.txt', text: 'x', method: 0 }])
  const out = await U.extract('b.zip', z, budget())
  assert.deepEqual(out.items.map((i) => i.name), ['b.zip › r1.xml', 'b.zip › r2.xml'])
  assert.equal(out.items[0].text, x)
  assert.equal(out.problems[0].code, 'skip')
})

test('zip の中の .xml.gz も開き、パスワード付きは読まない', async () => {
  const out = await U.extract('c.zip', zip([{ name: 'r.xml.gz', bytes: gzipSync(reportXml()), method: 0 }]), budget())
  assert.equal(out.items.length, 1)
  assert.equal(out.items[0].name, 'c.zip › r.xml')
  assert.match(out.items[0].text, /<feedback/)
  const locked = await U.extract('d.zip', zip([{ name: 'x.xml', text: 'x', method: 0, flags: 1 }]), budget())
  assert.equal(locked.problems[0].code, 'encrypted')
})

test('展開すると上限を超えるものは途中でやめる', async () => {
  const big = gzipSync(Buffer.alloc(3 * 1024 * 1024, 0x20))
  await assert.rejects(U.extract('big.xml.gz', new Uint8Array(big), { left: 1024 * 1024 }), U.TooBig)
})

test('失敗レポート（メールの形）や .eml は読み込まず、理由を返す', async () => {
  const mail = 'From: a@example.jp\nTo: b@example.jp\nContent-Type: multipart/report; report-type=feedback-report\n\nbody'
  const a = await U.extract('ruf.txt', enc(mail), budget())
  assert.equal(a.items.length, 0)
  assert.equal(a.problems[0].code, 'mail')
  const b = await U.extract('x.eml', enc('<feedback/>'), budget())
  assert.equal(b.problems[0].code, 'mail')
})

test('XML 宣言の encoding に合わせて文字を読む', () => {
  const bytes = new Uint8Array([...enc('<?xml version="1.0" encoding="ISO-8859-1"?><a>'), 0xe9, ...enc('</a>')])
  assert.match(U.decodeText(bytes), /<a>é<\/a>/)
})

test('読み込み: 同じレポートは 1 回だけ数え、読めないファイルは理由を残す', async () => {
  const x = reportXml({ records: [{ ip: '192.0.2.1', count: 3, dkim: 'pass', spf: 'pass' }] })
  const out = await L.processFiles([
    fakeFile('a.xml', enc(x)),
    fakeFile('a-copy.xml.gz', new Uint8Array(gzipSync(x))),
    fakeFile('broken.xml', enc('<feedback>')),
    fakeFile('other.xml', enc('<html></html>'))
  ])
  assert.equal(out.reports.length, 1)
  assert.equal(out.dup, 1)
  assert.equal(out.problems.length, 2)
  assert.match(out.problems.find((p) => p.name === 'other.xml').msg, /集計レポート/)
})
