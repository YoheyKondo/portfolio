// ハッシュ計算の処理 (assets/core.js) のテスト。node --test hash-gen/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import zlib from 'node:zlib'

const require = createRequire(import.meta.url)
const H = require('../assets/core.js')
const subtle = globalThis.crypto.subtle
const nodeAlg = (a) => a.replace('-', '').toLowerCase()

// 空・1 バイト・ブロックの境目（55・56・63・64・65・111・112・127・128・129 バイト）・複数ブロック・日本語と絵文字
const lengths = [0, 1, 3, 55, 56, 63, 64, 65, 111, 112, 127, 128, 129, 1000, 70000]
const samples = [
  ...lengths.map((n) => new Uint8Array(randomBytes(n))),
  H.utf8('こんにちは、世界'),
  H.utf8('𠮷野家🍣\r\n改行つき\n'),
]

test('MD5 は RFC 1321 の付録の値と同じになる', () => {
  const cases = [
    ['', 'd41d8cd98f00b204e9800998ecf8427e'],
    ['a', '0cc175b9c0f1b6a831c399e269772661'],
    ['abc', '900150983cd24fb0d6963f7d28e17f72'],
    ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0'],
    ['abcdefghijklmnopqrstuvwxyz', 'c3fcd3d76192e4007dfb496cca67e13b'],
    ['ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789', 'd174ab98d277d9f5a5611c2c9f419d9f'],
    ['1234567890'.repeat(8), '57edf4a22be3c955ac49da2e2107b67a'],
  ]
  for (const [s, want] of cases) assert.equal(H.toHex(H.md5(H.utf8(s))), want, JSON.stringify(s))
})

test('MD5 は、空・ブロックの境目・複数ブロック・日本語でも Node の crypto と同じになる', () => {
  for (const b of samples) assert.equal(H.toHex(H.md5(b)), createHash('md5').update(b).digest('hex'), `${b.length} バイト`)
})

test('MD5 は、どこで区切って少しずつ渡しても同じ値になる', () => {
  const big = new Uint8Array(randomBytes(300000))
  const want = createHash('md5').update(big).digest('hex')
  for (const step of [1, 7, 63, 64, 65, 4096, 99999]) {
    const m = new H.Md5()
    for (let i = 0; i < big.length; i += step) m.update(big.subarray(i, i + step))
    assert.equal(H.toHex(m.digest()), want, `step ${step}`)
  }
})

test('CRC32 は既知の値（"123456789" → cbf43926）と zlib.crc32 に一致し、続きからも計算できる', () => {
  assert.equal(H.crc32(H.utf8('123456789')).toString(16), 'cbf43926')
  assert.equal(H.crc32(new Uint8Array(0)), 0)
  for (const b of samples) assert.equal(H.crc32(b), zlib.crc32(b), `${b.length} バイト`)
  const big = new Uint8Array(randomBytes(100000))
  let c = 0
  for (let i = 0; i < big.length; i += 777) c = H.crc32(big.subarray(i, i + 777), c)
  assert.equal(c, zlib.crc32(big))
  assert.equal(H.toHex(H.crc32Bytes(0xcbf43926)), 'cbf43926')
})

test('HMAC-MD5 は RFC 2104 のテストベクタと、鍵の長さを変えた Node の結果に一致する', () => {
  const hex = (s) => new Uint8Array(Buffer.from(s, 'hex'))
  assert.equal(H.toHex(H.hmacMd5(hex('0b'.repeat(16)), H.utf8('Hi There'))), '9294727a3638bb1c13f48ef8158bfc9d')
  assert.equal(H.toHex(H.hmacMd5(H.utf8('Jefe'), H.utf8('what do ya want for nothing?'))), '750c783e6ab0b503eaa86e310a5db738')
  assert.equal(H.toHex(H.hmacMd5(hex('aa'.repeat(16)), hex('dd'.repeat(50)))), '56be34521d144c88dbb8c733f0e8b3f6')
  for (const klen of [0, 1, 16, 63, 64, 65, 200]) {
    const key = new Uint8Array(randomBytes(klen))
    for (const b of samples.slice(0, 6)) {
      assert.equal(H.toHex(H.hmacMd5(key, b)), createHmac('md5', key).update(b).digest('hex'), `鍵 ${klen} バイト`)
    }
  }
})

test('SHA-1・SHA-256・SHA-384・SHA-512 は Node の crypto と同じになる', async () => {
  for (const alg of H.SHA_ALGS) {
    for (const b of samples) {
      assert.equal(H.toHex(await H.shaDigest(subtle, alg, b)), createHash(nodeAlg(alg)).update(b).digest('hex'), `${alg} ${b.length}`)
    }
  }
  assert.equal(H.toHex(await H.shaDigest(subtle, 'SHA-256', new Uint8Array(0))), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
})

test('HMAC-SHA は、空の鍵・ブロックより長い鍵も含めて Node の crypto と同じになる', async () => {
  for (const alg of H.SHA_ALGS) {
    for (const klen of [0, 1, 32, 64, 65, 128, 129, 300]) {
      const key = new Uint8Array(randomBytes(klen))
      for (const b of [samples[0], samples[4], samples[13]]) {
        assert.equal(H.toHex(await H.shaHmac(subtle, alg, key, b)), createHmac(nodeAlg(alg), key).update(b).digest('hex'), `${alg} 鍵 ${klen}`)
      }
    }
  }
})

test('16 進の小文字・大文字と Base64 で書き出す', () => {
  const b = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x01])
  assert.equal(H.format(b, 'lower'), 'deadbeef01')
  assert.equal(H.format(b, 'upper'), 'DEADBEEF01')
  assert.equal(H.format(b, 'b64'), Buffer.from(b).toString('base64'))
  for (const s of samples) assert.equal(H.toBase64(s), Buffer.from(s).toString('base64'))
})

test('16 進数の鍵を読み、桁数が奇数や 16 進でない文字はエラーにする', () => {
  assert.deepEqual([...H.parseHexKey('0x0b0B').bytes], [11, 11])
  assert.deepEqual([...H.parseHexKey('0b 0b\n0b').bytes], [11, 11, 11])
  assert.match(H.parseHexKey('abc').error, /奇数/)
  assert.match(H.parseHexKey('zz').error, /16 進数でない/)
  assert.equal(H.parseHexKey('').bytes.length, 0)
})

test('照合は大文字・小文字と空白・コロンを無視し、sha256sum の形からは値だけを取り出す', () => {
  const r = [
    { name: 'MD5', bytes: H.md5(H.utf8('abc')) },
    { name: 'CRC32', bytes: H.crc32Bytes(H.crc32(H.utf8('abc'))) },
    { name: 'SHA-256', bytes: null },
  ]
  assert.deepEqual(H.compare('900150983CD24FB0D6963F7D28E17F72', r).matches, ['MD5'])
  assert.deepEqual(H.compare('  9001 5098 3cd2 4fb0\nd696 3f7d 28e1 7f72 ', r).matches, ['MD5'])
  assert.deepEqual(H.compare('90:01:50:98:3c:d2:4f:b0:d6:96:3f:7d:28:e1:7f:72', r).matches, ['MD5'])
  const sum = H.compare('900150983cd24fb0d6963f7d28e17f72  abc.txt', r)
  assert.deepEqual(sum.matches, ['MD5'])
  assert.match(sum.note, /ファイル名/)
  assert.deepEqual(H.compare('MD5 (abc.txt) = 900150983cd24fb0d6963f7d28e17f72', r).matches, ['MD5'])
  assert.deepEqual(H.compare('352441c2', r).matches, ['CRC32'])
  assert.deepEqual(H.compare(Buffer.from(H.md5(H.utf8('abc'))).toString('base64'), r).matches, ['MD5'], 'Base64 でも比べる')
  assert.deepEqual(H.compare(Buffer.from(H.md5(H.utf8('abc'))).toString('base64').toLowerCase(), r).matches, [], 'Base64 は大文字・小文字を区別する')
  assert.deepEqual(H.compare('00', r).matches, [])
  assert.equal(H.compare('   ', r).empty, true)
})
