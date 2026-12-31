// トリキメ照合の YAML の読み取り (assets/yaml.js) のテスト。node --test torikime-shogo/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Y = require('../assets/yaml.js')
const js = (text) => {
  const r = Y.parse(text)
  assert.equal(r.ok, true, r.error && r.error.msg)
  return Y.toJS(r.doc)
}
const plain = (v) => JSON.parse(JSON.stringify(v))

test('引用符なしの値は YAML 1.2 の core スキーマで型を決め、引用符で囲んだ値とキーは文字列のまま', () => {
  const v = js("a: true\nb: false\nc: 12\nd: -3.5\ne: 0x1f\nf: null\ng: '12'\nh: on\ni: yes\n200: ok\nj: 1e3\nk: 3.0.3\n")
  assert.deepEqual(plain(v), { a: true, b: false, c: 12, d: -3.5, e: 31, f: null, g: '12', h: 'on', i: 'yes', 200: 'ok', j: 1000, k: '3.0.3' })
  assert.deepEqual(plain(js('e: [1, "2", true, x]\nm: {200: a, b: 2}\n')), { e: [1, '2', true, 'x'], m: { 200: 'a', b: 2 } })
})

test('安全な整数を超える桁の数は、桁を落とさないよう文字列のまま残す', () => {
  assert.equal(js('a: 12345678901234567890\n').a, '12345678901234567890')
})

test('<<: *別名 は、書いていないキーだけを足す', () => {
  const v = js('base: &b\n  type: string\n  maxLength: 10\nname:\n  <<: *b\n  maxLength: 20\n')
  assert.deepEqual(plain(v.name), { maxLength: 20, type: 'string' })
})

test('__proto__ という名前のキーも、ふつうのキーとして持つ', () => {
  const v = js('properties:\n  __proto__:\n    type: string\n')
  assert.ok(Object.prototype.hasOwnProperty.call(v.properties, '__proto__'))
  assert.equal(v.properties.__proto__.type, 'string')
  assert.equal({}.type, undefined)
})

test('字下げの誤りは行番号つきで知らせる', () => {
  const r = Y.parse('paths:\n  /a:\n    get:\n      x: 1\n     y: 2\n')
  assert.equal(r.ok, false)
  assert.equal(r.error.line, 5)
})
