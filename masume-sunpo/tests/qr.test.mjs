// マスメ寸法の二次元コードの符号化 (assets/qr.js) のテスト。node --test masume-sunpo/tests/ で実行する
// 正しさの基準として、広く使われている生成ライブラリ qrcode（開発用パッケージ。公開するページは読み込まない）と、
// 同じ型番・誤り訂正レベル・マスクでマス目が1マスも違わないことを確かめる
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Q = require('../assets/qr.js')
const QRCode = require('qrcode')

const LEVELS = ['L', 'M', 'Q', 'H']

function reference(text, level, mask, version) {
  const ref = QRCode.create([{ data: text, mode: 'byte' }], { errorCorrectionLevel: level, maskPattern: mask, version })
  const out = []
  for (let y = 0; y < ref.modules.size; y++) {
    const row = []
    for (let x = 0; x < ref.modules.size; x++) row.push(!!ref.modules.get(y, x))
    out.push(row)
  }
  return { version: ref.version, mask: ref.maskPattern, modules: out }
}

// その型番に入りきる最大の長さの文字列（型番の境目を確かめるため）
const fullText = (version, level) => ('https://example.com/' + 'a'.repeat(3000)).slice(0, Q.byteCapacity(version, level))

test('型番1〜40・4つの誤り訂正レベルすべてで、入りきる最大の長さのとき基準のライブラリと同じマス目になる', () => {
  for (const level of LEVELS) {
    for (let v = 1; v <= 40; v++) {
      const text = fullText(v, level)
      const mask = v % 8
      const mine = Q.encode(text, { level, mask })
      assert.equal(mine.version, v, `${level}-${v}`)
      assert.deepEqual(mine.modules, reference(text, level, mask, v).modules, `${level}-${v} マスク${mask}`)
    }
  }
})

test('8つのマスクすべてで、基準のライブラリと同じマス目になる', () => {
  const text = 'https://yoheykondo.github.io/portfolio/masume-sunpo/'
  for (const level of LEVELS) {
    for (let mask = 0; mask < 8; mask++) {
      const mine = Q.encode(text, { level, mask })
      assert.deepEqual(mine.modules, reference(text, level, mask, mine.version).modules, `${level} マスク${mask}`)
    }
  }
})

test('日本語（UTF-8 で1字3バイト）も基準のライブラリと同じに符号化し、バイト数で型番を決める', () => {
  const text = 'こんにちは、マスメ寸法です'
  assert.equal(Q.utf8(text).length, 39)
  const mine = Q.encode(text, { level: 'M' })
  const ref = reference(text, 'M', mine.mask, mine.version)
  assert.equal(mine.version, ref.version)
  assert.deepEqual(mine.modules, ref.modules)
})

test('マスクを指定しないと、失点のいちばん低いマスクを選ぶ', () => {
  for (const level of LEVELS) {
    const text = 'https://example.com/menu?table=12'
    const auto = Q.encode(text, { level })
    for (let m = 0; m < 8; m++) {
      assert.ok(Q.penalty(auto.modules) <= Q.penalty(Q.encode(text, { level, mask: m }).modules), `${level} マスク${m}`)
    }
  }
})

test('型番は入りきるいちばん小さいものを選び、1バイト増えると次の型番になる', () => {
  assert.equal(Q.byteCapacity(1, 'L'), 17)
  assert.equal(Q.byteCapacity(1, 'H'), 7)
  assert.equal(Q.byteCapacity(40, 'L'), 2953)
  assert.equal(Q.byteCapacity(40, 'H'), 1273)
  assert.equal(Q.fitVersion(17, 'L'), 1)
  assert.equal(Q.fitVersion(18, 'L'), 2)
  assert.equal(Q.fitVersion(2953, 'L'), 40)
  assert.equal(Q.fitVersion(2954, 'L'), 0)
})

test('1辺のマスの数は 型番×4+17', () => {
  assert.equal(Q.sizeOf(1), 21)
  assert.equal(Q.sizeOf(10), 57)
  assert.equal(Q.sizeOf(40), 177)
})

test('どの型番にも入らない長さや、知らない誤り訂正レベルはエラーにする', () => {
  assert.throws(() => Q.encode('a'.repeat(3000), { level: 'L' }), /40/)
  assert.throws(() => Q.encode('a', { level: 'X' }), /L・M・Q・H/)
})

test('SVG は余白を含めた大きさで描き、実寸（mm）を width と height に入れる', () => {
  const qr = Q.encode('https://example.com/', { level: 'M' })
  const svg = Q.toSvg(qr, { quiet: 4, mm: 29 })
  const total = qr.size + 8
  assert.match(svg, new RegExp(`viewBox="0 0 ${total} ${total}"`))
  assert.match(svg, /width="29mm" height="29mm"/)
  assert.match(svg, /fill="#000000"/)
  // 左上の位置検出パターンの角（余白の内側の最初のマス）が暗いマスとして描かれている
  assert.match(svg, /M4 4h7v1h-7z/)
})

test('SVG の暗い長方形を並べ直すと、余白の位置にずらしたマス目と1マスも違わない', () => {
  for (const level of LEVELS) {
    const qr = Q.encode('https://example.com/svg-check?level=' + level, { level })
    const svg = Q.toSvg(qr, { quiet: 4 })
    const d = /<path d="([^"]*)"/.exec(svg)[1]
    const grid = Array.from({ length: qr.size }, () => new Array(qr.size).fill(false))
    for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      const [x, y, w] = [Number(m[1]) - 4, Number(m[2]) - 4, Number(m[3])]
      for (let i = 0; i < w; i++) grid[y][x + i] = true
    }
    assert.deepEqual(grid, qr.modules, level)
  }
})
