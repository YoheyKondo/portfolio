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
    const want = createHash('sha256').update('e-hiroi:' + pin).digest('hex')
    assert.equal(await G.hashPin(pin, subtle), want, pin)
    assert.equal(await G.hashPin(' ' + pin + ' ', subtle), want, '前後の空白は無視する')
  }
  assert.match(G.HASH, /^[0-9a-f]{64}$/)
})

test('違う番号では開かない', async () => {
  for (const pin of ['', '0000', '1234', '9999', 'abcd']) assert.ok(!(await G.checkPin(pin, subtle)), pin)
})

test('一度正しく入れた端末では聞かない', () => {
  assert.ok(G.unlocked(G.HASH))
  assert.ok(!G.unlocked(null))
  assert.ok(!G.unlocked(''))
})

test('入力画面は、道具より先に読み込まれる', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.ok(html.indexOf('id="gate"') < html.indexOf('src="assets/gate.js"'), '入力画面の要素のあとで gate.js を読む')
  assert.ok(html.indexOf('src="assets/gate.js"') < html.indexOf('src="assets/app.js"'), '道具より先に gate.js を読む')
})

test('トップの一覧に出る説明とサイトについてには、パスワードのことを書かない', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const desc = html.match(/<meta name="description" content="([^"]*)"/)[1]
  const title = html.match(/<title>([^<]*)<\/title>/)[1]
  assert.ok(!/パスワード|合言葉/.test(desc + title))
  assert.ok(!/パスワード/.test(readFileSync(new URL('../about.html', import.meta.url), 'utf8')))
})
