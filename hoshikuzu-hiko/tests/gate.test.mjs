import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const G = createRequire(import.meta.url)('../assets/gate.js')
const { subtle } = globalThis.crypto
// パスワードそのものはリポジトリに書かないので、テストでも正しい番号は使わない

test('入れた番号は、決まった前置きを付けた SHA-256 で照合する', async () => {
  for (const pin of ['0000', '1234', '9876']) {
    const want = createHash('sha256').update('hoshikuzu-hiko:' + pin).digest('hex')
    assert.equal(await G.hashPin(pin, subtle), want, pin)
    assert.equal(await G.hashPin(' ' + pin + ' ', subtle), want, '前後の空白は無視する')
  }
  assert.match(G.HASH, /^[0-9a-f]{64}$/)
})

test('ほかの作品と同じ番号でも、照合用の値は作品ごとに違う', () => {
  const yoru = createRequire(import.meta.url)('../../yoru-kake/assets/gate.js')
  assert.notEqual(G.HASH, yoru.HASH)
  assert.equal(G.STORE, 'hoshikuzu-hiko.gate')
})

test('違う番号では開かない', async () => {
  for (const pin of ['', '0000', '1234', '9999', 'abcd']) assert.ok(!(await G.checkPin(pin, subtle)), pin)
})

test('一度正しく入れた端末では聞かない', () => {
  assert.ok(G.unlocked(G.HASH))
  assert.ok(!G.unlocked(null))
  assert.ok(!G.unlocked(''))
})

test('入力画面は、ページの部品のあと、本体より先に読み込まれる', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const gateAt = html.indexOf('src="assets/gate.js"')
  assert.ok(html.indexOf('</main>') < html.indexOf('id="gate"'), '後ろを inert にするため、本文のあとに置く')
  assert.ok(html.indexOf('id="gate"') < gateAt, '入力画面の要素のあとで gate.js を読む')
  assert.ok(gateAt < html.indexOf('src="assets/game.js"'), '本体（game.js）より先に gate.js を読む')
  assert.ok(!/class="[^"]*\bov\b[^"]*" id="gate"/.test(html), '本体が切り替える重ねる画面（.ov）とは別の部品にする')
  assert.ok(readFileSync(new URL('../sw.js', import.meta.url), 'utf8').includes("'assets/gate.js'"), 'sw.js の PRECACHE に入れる')
})
