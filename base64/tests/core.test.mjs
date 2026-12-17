// Base64変換の処理 (assets/core.js) のテスト。node --test base64/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const B = require('../assets/core.js')

test('日本語を UTF-8 として Base64 にし、元に戻せる', () => {
  assert.equal(B.encodeText('こんにちは'), Buffer.from('こんにちは').toString('base64'))
  assert.equal(B.decodeText('44GT44KT44Gr44Gh44Gv').text, 'こんにちは')
  assert.equal(B.encodeText('𠮷野家'), Buffer.from('𠮷野家').toString('base64'))
})

test('RFC 4648 の例と同じ結果になる', () => {
  const cases = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='], ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']]
  for (const [plain, enc] of cases) {
    assert.equal(B.encodeText(plain), enc)
    assert.equal(B.decodeText(enc).text, plain)
  }
})

test('URL-safe と埋め草なしで書き出せ、どちらの形も読める', () => {
  const bytes = new Uint8Array([0xfb, 0xff, 0xbf])
  assert.equal(B.encodeBytes(bytes), '+/+/')
  assert.equal(B.encodeBytes(bytes, { urlSafe: true }), '-_-_')
  assert.equal(B.encodeText('f', { pad: false }), 'Zg')
  assert.deepEqual([...B.decodeToBytes('-_-_').bytes], [0xfb, 0xff, 0xbf])
  const r = B.decodeToBytes('Zg')
  assert.deepEqual([...r.bytes], [0x66])
  assert.equal(r.info.padAdded, 2)
})

test('76文字で折り返すと MIME の行の長さになり、折り返しても読める', () => {
  const long = 'あ'.repeat(100)
  const wrapped = B.encodeText(long, { wrap: 76 })
  for (const line of wrapped.split('\r\n')) assert.ok(line.length <= 76)
  assert.equal(B.decodeText(wrapped).text, long)
})

test('data URL の頭は外して読む', () => {
  const r = B.decodeText('data:text/plain;charset=utf-8;base64,44GC')
  assert.equal(r.text, 'あ')
  assert.equal(r.info.dataUrl, 'text/plain')
})

test('使えない文字・途中の = ・欠けた末尾はエラーにして、例外を投げない', () => {
  assert.match(B.decodeToBytes('ab*c').error, /使えない文字「\*」/)
  assert.match(B.decodeToBytes('Zg==Zg==').error, /途中に「=」/)
  assert.match(B.decodeToBytes('Zm9vY').error, /文字数が合いません/)
})

test('UTF-8 として読めないバイト列は、文字にせず null を返す', () => {
  const r = B.decodeText('/w==')
  assert.equal(r.text, null)
  assert.deepEqual([...r.bytes], [0xff])
  assert.equal(B.toHex(r.bytes), 'ff')
})

test('先頭のバイトから PNG などの形式を見分ける', () => {
  assert.equal(B.sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d])).ext, 'png')
  assert.equal(B.sniff(new Uint8Array([1, 2, 3])).ext, 'bin')
  assert.equal(B.dataUrl('image/png', new Uint8Array([1])), 'data:image/png;base64,AQ==')
})
