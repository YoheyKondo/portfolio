// ウタツヅリの PDF の組み立て (assets/pdf.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { buildPdf, pdfText, pdfDate } = require('../assets/pdf.js')

// 最小の JPEG の代わり（中身は検査しない。バイト列がそのまま入ることだけ見る）
const fake = (n) => new Uint8Array(Array.from({ length: n }, (_, i) => (i * 37) & 0xff))
const text = (b) => Buffer.from(b).toString('latin1')

test('ページの数だけ Page と画像が入り、ページの大きさは指定の pt になる', () => {
  const pdf = text(buildPdf([{ jpeg: fake(50), w: 10, h: 14 }, { jpeg: fake(60), w: 10, h: 14 }], { wPt: 595.28, hPt: 841.89 }))
  assert.ok(pdf.startsWith('%PDF-1.4\n'))
  assert.ok(pdf.endsWith('%%EOF\n'))
  assert.equal((pdf.match(/\/Type \/Page /g) || []).length, 2)
  assert.match(pdf, /\/Count 2/)
  assert.match(pdf, /\/MediaBox \[0 0 595\.28 841\.89\]/)
  assert.match(pdf, /\/Filter \/DCTDecode \/Length 50 >>/)
})

test('相互参照表の位置は、それぞれのオブジェクトの始まりを指す', () => {
  const buf = buildPdf([{ jpeg: fake(300), w: 3, h: 4 }], { wPt: 100, hPt: 200, title: '句会' })
  const pdf = text(buf)
  const start = Number(pdf.match(/startxref\n(\d+)\n/)[1])
  assert.ok(pdf.slice(start).startsWith('xref\n0 7\n'))
  const rows = pdf.slice(start).split('\n').slice(3, 9)
  rows.forEach((row, i) => {
    const off = Number(row.slice(0, 10))
    assert.ok(pdf.slice(off).startsWith(`${i + 1} 0 obj\n`), `${i + 1} 番のオブジェクト`)
  })
})

test('画像のバイト列はそのまま埋め込まれ、ストリームの長さと一致する', () => {
  const img = fake(123)
  const buf = buildPdf([{ jpeg: img, w: 1, h: 1 }], { wPt: 10, hPt: 10 })
  const pdf = text(buf)
  const at = pdf.indexOf('/Length 123 >>\nstream\n') + '/Length 123 >>\nstream\n'.length
  assert.deepEqual(buf.slice(at, at + 123), img)
  assert.equal(pdf.slice(at + 123, at + 123 + 10), '\nendstream')
})

test('題は UTF-16BE の16進で書き、日付は UTC で書く', () => {
  assert.equal(pdfText('句A'), '<FEFF53E50041>')
  assert.equal(pdfDate(new Date(Date.UTC(2027, 0, 2, 3, 4, 5))), 'D:20270102030405Z')
  const pdf = text(buildPdf([{ jpeg: fake(1), w: 1, h: 1 }], { wPt: 1, hPt: 1, title: '句A', date: new Date(0) }))
  assert.match(pdf, /\/Title <FEFF53E50041>/)
  assert.match(pdf, /\/CreationDate \(D:19700101000000Z\)/)
})

test('ページがなければ作らずに知らせる', () => {
  assert.throws(() => buildPdf([], { wPt: 1, hPt: 1 }))
})
