// UUID生成の処理 (assets/core.js) のテスト。node --test uuid-gen/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomBytes as nodeRandom } from 'node:crypto'

const require = createRequire(import.meta.url)
const G = require('../assets/core.js')

const fixed = (byte) => (n) => new Uint8Array(n).fill(byte)
const bits = (uuid) => BigInt('0x' + uuid.replace(/-/g, '')).toString(2).padStart(128, '0')
const rand = (n) => new Uint8Array(nodeRandom(n))

test('v4 は version を 0100、variant を 10 にし、残りの 122 ビットは乱数をそのまま使う', () => {
  assert.equal(G.v4(fixed(0xff)), 'ffffffff-ffff-4fff-bfff-ffffffffffff')
  assert.equal(G.v4(fixed(0x00)), '00000000-0000-4000-8000-000000000000')
  for (let i = 0; i < 200; i++) {
    const b = bits(G.v4(rand))
    assert.equal(b.slice(48, 52), '0100')
    assert.equal(b.slice(64, 66), '10')
  }
})

test('v7 は先頭 48 ビットに UNIX 時間のミリ秒を big-endian で入れ、version 0111・variant 10 にする', () => {
  // RFC 9562 の付録 A.6 と同じ時刻（2022-02-22 14:22:22 -05:00）
  const next = G.createV7(fixed(0x00), () => 0x017f22e279b0)
  assert.equal(next(), '017f22e2-79b0-7000-8000-000000000000')
  const b = bits(G.createV7(fixed(0xff), () => 0x017f22e279b0)())
  assert.equal(BigInt('0b' + b.slice(0, 48)), 0x017f22e279b0n)
  assert.equal(b.slice(48, 52), '0111')
  assert.equal(b.slice(52, 64), '011111111111', 'カウンターの初期値は上のビットを 0 にした 11 ビットの乱数')
  assert.equal(b.slice(64, 66), '10')
  assert.equal(b.slice(66), '1'.repeat(62), 'rand_b の 62 ビットは乱数')
})

test('v7 は同じミリ秒の中でカウンターを 1 ずつ増やし、作った順に並ぶ', () => {
  const next = G.createV7(rand, () => 1700000000000)
  const ids = Array.from({ length: 1000 }, () => next())
  for (let i = 1; i < ids.length; i++) assert.ok(ids[i - 1] < ids[i], `${ids[i - 1]} < ${ids[i]}`)
  const c0 = parseInt(ids[0].slice(15, 18), 16)
  assert.equal(parseInt(ids[1].slice(15, 18), 16), c0 + 1)
})

test('v7 のカウンターがあふれたら時刻を 1 ミリ秒進め、時計が戻っても順序を崩さない', () => {
  let t = 1000
  const next = G.createV7(fixed(0xff), () => t)
  let id = next()
  for (let i = 0; i < 2048; i++) id = next() // 0x7ff から 0xfff まで
  assert.equal(id.slice(0, 13).replace('-', ''), '0000000003e8')
  assert.equal(id.slice(15, 18), 'fff')
  const over = next()
  assert.equal(over.slice(0, 13).replace('-', ''), '0000000003e9', 'あふれたら 1 ミリ秒先')
  assert.ok(id < over)
  t = 500
  const back = next()
  assert.ok(over < back, '時計が戻っても前の値より大きい')
})

test('v7 は 48 ビットを超える時刻をエラーにする', () => {
  assert.throws(() => G.createV7(rand, () => 2 ** 48)(), /範囲/)
})

test('ULID は Crockford の Base32 で 26 文字にし、仕様の例と同じ時刻の部分になる', () => {
  const next = G.createUlid(fixed(0), () => 1469922850259)
  const id = next()
  assert.equal(id.length, 26)
  assert.equal(id, '01ARZ3NDEK0000000000000000')
  assert.doesNotMatch(G.createUlid(rand, () => Date.now())(), /[ILOU]/)
  assert.equal(G.encodeUlid((1n << 128n) - 1n), '7ZZZZZZZZZZZZZZZZZZZZZZZZZ', '最大値は 7 で始まる')
})

test('ULID は同じミリ秒の中で乱数の部分を 1 増やし、あふれたらエラーにする', () => {
  const next = G.createUlid(rand, () => 1700000000000)
  const a = next(), b = next()
  assert.ok(a < b)
  assert.equal(a.slice(0, 10), b.slice(0, 10))
  const full = G.createUlid(fixed(0xff), () => 1)
  full()
  assert.throws(() => full(), /超えました/)
})

test('書き出しの形：大文字・ハイフンなし・波かっこ・JSON 配列・SQL の IN 句', () => {
  const id = '017f22e2-79b0-7cc3-98c4-dc0c0c07398f'
  assert.equal(G.formatId(id, { upper: true }), '017F22E2-79B0-7CC3-98C4-DC0C0C07398F')
  assert.equal(G.formatId(id, { noHyphen: true }), '017f22e279b07cc398c4dc0c0c07398f')
  assert.equal(G.formatId(id, { braces: true, upper: true }), '{017F22E2-79B0-7CC3-98C4-DC0C0C07398F}')
  assert.equal(G.formatId('01ARZ3NDEKTSV4RRFFQ69G5FAV', { kind: 'ulid', braces: true, noHyphen: true }), '01arz3ndektsv4rrffq69g5fav')
  assert.equal(G.layout(['a', 'b'], 'lines'), 'a\nb')
  assert.deepEqual(JSON.parse(G.layout(['a', 'b'], 'json')), ['a', 'b'])
  assert.equal(G.layout(['a', 'b'], 'sql'), "('a', 'b')")
})

test('個数は 1〜1000 に収め、数でない値は 1 にする', () => {
  assert.equal(G.clampCount('5'), 5)
  assert.equal(G.clampCount('0'), 1)
  assert.equal(G.clampCount('1001'), 1000)
  assert.equal(G.clampCount('abc'), 1)
  assert.equal(G.clampCount('3.9'), 3)
})

test('RFC 9562 の付録の v1・v6・v7 の例から、同じ時刻を読み取る', () => {
  const v1 = G.parse('C232AB00-9414-11EC-B3C8-9F6BDECED846')
  assert.equal(v1.version, 1)
  assert.equal(v1.time.utc, '2022-02-22T19:22:22.0000000Z')
  assert.equal(v1.time.jst, '2022-02-23 04:22:22.0000000 +09:00')
  assert.equal(v1.clockSeq, 0x33c8)
  assert.equal(v1.node, '9f:6b:de:ce:d8:46')
  const v6 = G.parse('1EC9414C-232A-6B00-B3C8-9F6BDECED846')
  assert.equal(v6.version, 6)
  assert.equal(v6.time.utc, '2022-02-22T19:22:22.0000000Z')
  const v7 = G.parse('017F22E2-79B0-7CC3-98C4-DC0C0C07398F')
  assert.equal(v7.version, 7)
  assert.equal(v7.time.utc, '2022-02-22T19:22:22.000Z')
  assert.equal(v7.variant.bits, '10')
})

test('v1 の 100 ナノ秒の桁を切り捨てずに読む', () => {
  // 1582-10-15 からの 100ns 単位で、UNIX 時間 0 秒 + 1234567 × 100ns
  const ts = 122192928000000000n + 1234567n
  const hex = ts.toString(16).padStart(15, '0')
  const id = hex.slice(7) + '-' + hex.slice(3, 7) + '-1' + hex.slice(0, 3) + '-8000-000000000000'
  assert.equal(G.parse(id).time.utc, '1970-01-01T00:00:00.1234567Z')
})

test('ハイフンなし・波かっこ・urn:uuid: 付き・大文字小文字の混在を同じ UUID として読む', () => {
  const want = '017f22e2-79b0-7cc3-98c4-dc0c0c07398f'
  for (const s of ['017F22E279B07CC398C4DC0C0C07398F', '{017f22e2-79b0-7cc3-98c4-dc0c0c07398f}', 'urn:uuid:017F22E2-79b0-7CC3-98c4-DC0C0C07398F', '  017f22e2-79b0-7cc3-98c4-dc0c0c07398f\n']) {
    assert.equal(G.parse(s).canonical, want, s)
  }
})

test('Nil UUID と Max UUID を見分ける', () => {
  assert.equal(G.parse('00000000-0000-0000-0000-000000000000').special, 'nil')
  assert.equal(G.parse('FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF').special, 'max')
})

test('バリアントを 0・10・110・111 で見分け、RFC 9562 以外ではバージョンを決めない', () => {
  assert.equal(G.parse('00000000-0000-4000-0000-000000000001').variant.bits, '0')
  assert.equal(G.parse('00000000-0000-4000-c000-000000000001').variant.bits, '110')
  assert.equal(G.parse('00000000-0000-4000-e000-000000000001').variant.bits, '111')
  assert.equal(G.parse('00000000-0000-4000-c000-000000000001').version, undefined)
  const v9 = G.parse('00000000-0000-9000-8000-000000000001')
  assert.equal(v9.version, 9)
  assert.match(v9.versionName, /定められていない/)
})

test('桁数・文字・ハイフンの位置の誤りを、位置つきのエラーにする', () => {
  assert.match(G.parse('').error, /入れて/)
  assert.match(G.parse('017f22e2-79b0-7cc3-98c4-dc0c0c07398').error, /31 桁/)
  assert.match(G.parse('017f22e2-79b0-7cc3-98c4-dc0c0c07398g').error, /「g」.*36文字目/)
  assert.match(G.parse('017f22e279b0-7cc3-98c4-dc0c-0c07398f').error, /ハイフンの位置/)
})

test('ULID を読み、I・L・O を数字として扱い、128 ビットを超えるものはエラーにする', () => {
  const r = G.parse('01ARZ3NDEKTSV4RRFFQ69G5FAV')
  assert.equal(r.kind, 'ulid')
  assert.equal(r.time.ms, 1469922850259)
  assert.equal(G.parse('01arz3ndektsv4rrffq69g5fav').time.ms, 1469922850259)
  assert.equal(G.parse('0IARZ3NDEKTSV4RRFFQ69G5FAV').canonical, '01ARZ3NDEKTSV4RRFFQ69G5FAV')
  assert.match(G.parse('81ARZ3NDEKTSV4RRFFQ69G5FAV').error, /1 文字目は 0〜7/)
  assert.match(G.parse('01ARZ3NDEKTSV4RRFFQ69G5FAU').error, /「U」/)
})

test('作った v4・v7・ULID は、読み取りで同じ種類と時刻として読める', () => {
  const now = 1700000000123
  assert.equal(G.parse(G.v4(rand)).version, 4)
  const v7 = G.parse(G.createV7(rand, () => now)())
  assert.equal(v7.version, 7)
  assert.equal(v7.time.ms, now)
  assert.equal(G.parse(G.createUlid(rand, () => now)()).time.ms, now)
})
