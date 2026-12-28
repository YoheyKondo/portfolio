// パスワードの入力画面 (assets/gate.js) のテスト。カガリタビの tests/gate.test.mjs と同じ中身で、前置きだけが違う
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const G = createRequire(import.meta.url)('../assets/gate.js')
const { subtle } = globalThis.crypto
// パスワードそのものはリポジトリに書かないので、テストでも正しい番号は使わない

test('入れた番号は、このゲームの前置きを付けた SHA-256 で照合する', async () => {
  for (const pin of ['0000', '1234', '9876']) {
    const want = createHash('sha256').update('kagari-uchi:' + pin).digest('hex')
    assert.equal(await G.hashPin(pin, subtle), want, pin)
    assert.equal(await G.hashPin(' ' + pin + ' ', subtle), want, '前後の空白は無視する')
  }
  assert.match(G.HASH, /^[0-9a-f]{64}$/)
  assert.equal(G.STORE, 'kagari-uchi.gate')
})

test('違う番号では開かない', async () => {
  for (const pin of ['', '0000', '1234', '9999', 'abcd']) assert.ok(!(await G.checkPin(pin, subtle)), pin)
})

test('一度正しく入れた端末では聞かない', () => {
  assert.ok(G.unlocked(G.HASH))
  assert.ok(!G.unlocked(null))
  assert.ok(!G.unlocked(''))
})

test('入力画面は、ほかの画面より先に読み込まれ、sw.js が保存する', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.ok(html.indexOf('id="gate"') < html.indexOf('src="assets/gate.js"'), '入力画面の要素のあとで gate.js を読む')
  assert.ok(html.indexOf('src="assets/gate.js"') < html.indexOf('src="assets/game.js"'), 'ゲームより先に gate.js を読む')
  assert.ok(readFileSync(new URL('../sw.js', import.meta.url), 'utf8').includes("'assets/gate.js'"), 'sw.js の PRECACHE に入れる')
})
