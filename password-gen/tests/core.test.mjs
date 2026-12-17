// パスワード生成の処理 (assets/core.js) のテスト。node --test password-gen/tests/ で実行する
// 一様さの検定は本物の乱数（Node の webcrypto）を使う。偶然で落ちないよう、有意水準はごく小さくしている
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { webcrypto } from 'node:crypto'

const require = createRequire(import.meta.url)
const P = require('../assets/core.js')
const fill = (arr) => webcrypto.getRandomValues(arr)
const ALL = { length: 16, upper: true, lower: true, digits: true, symbols: true }

// 自由度 df のカイ二乗分布の上側確率がおよそ 1e-6 になる値（Wilson–Hilferty の近似）
function chiLimit(df) {
  const z = 4.753
  return df * (1 - 2 / (9 * df) + z * Math.sqrt(2 / (9 * df))) ** 3
}
function chiSquare(counts, expected) {
  return counts.reduce((a, c) => a + (c - expected) ** 2 / expected, 0)
}

test('0〜n-1 の整数は一様に出る（カイ二乗検定、n = 94・10・7）', () => {
  for (const n of [94, 10, 7]) {
    const rand = P.makeRandom(fill)
    const draws = n * 5000
    const counts = new Array(n).fill(0)
    for (let i = 0; i < draws; i++) counts[rand(n)]++
    const chi = chiSquare(counts, draws / n)
    assert.ok(chi < chiLimit(n - 1), `n=${n} chi=${chi.toFixed(1)}`)
  }
})

test('割り切れない端の値は捨てて引き直す（剰余の偏りを作らない）', () => {
  // n = 3 のとき 2^32 を 3 で割った余りは 1 なので、最大値 4294967295 だけを捨てる
  const seq = [4294967295, 4294967295, 7]
  let k = 0
  const rand = P.makeRandom((arr) => { for (let i = 0; i < arr.length; i++) arr[i] = k < seq.length ? seq[k++] : 0 })
  assert.equal(rand(3), 7 % 3)
  // 4294967294 は捨てずに使う
  const rand2 = P.makeRandom((arr) => arr.fill(4294967294))
  assert.equal(rand2(3), 4294967294 % 3)
})

test('作ったパスワードの各位置の文字は一様に出る', () => {
  const opt = { length: 8, digits: true, count: 50 }
  const counts = Array.from({ length: 8 }, () => new Array(10).fill(0))
  for (let i = 0; i < 200; i++) {
    for (const pw of P.generate(opt, fill).passwords) for (let p = 0; p < 8; p++) counts[p][Number(pw[p])]++
  }
  for (const c of counts) assert.ok(chiSquare(c, 1000) < chiLimit(9))
})

test('各種類を必ず含めるときも、条件を満たすものの中で一様になる（作り直しで偏らない）', () => {
  // 長さ 4、数字 10 文字と記号 1 文字（!）。条件を満たすのは 11^4 − 10^4 − 1 = 4640 通り。
  // どれも同じ確率で出るなら、! の位置の並び（14 通り）は ! が j 個のとき 10^(4−j) / 4640 の割合で出る
  const opt = { length: 4, digits: true, symbols: true, symbolList: '!', requireEach: true, count: 50 }
  assert.equal(P.buildSets(opt)[1].chars, '!')
  const seen = new Map()
  const N = 40000
  for (let i = 0; i < N / 50; i++) {
    for (const pw of P.generate(opt, fill).passwords) {
      assert.ok(/\d/.test(pw) && pw.includes('!'), pw)
      const key = pw.replace(/\d/g, '0')
      seen.set(key, (seen.get(key) || 0) + 1)
    }
  }
  assert.equal(seen.size, 14)
  let chi = 0
  for (const [key, c] of seen) {
    const j = key.split('!').length - 1
    const expected = N * 10 ** (4 - j) / 4640
    chi += (c - expected) ** 2 / expected
  }
  assert.ok(chi < chiLimit(13), `chi=${chi.toFixed(1)}`)
})

test('各種類を必ず含める設定では、どのパスワードにもすべての種類が入る', () => {
  const opt = { ...ALL, length: 4, requireEach: true, count: 50 }
  for (let i = 0; i < 40; i++) {
    for (const pw of P.generate(opt, fill).passwords) {
      assert.match(pw, /[A-Z]/)
      assert.match(pw, /[a-z]/)
      assert.match(pw, /[0-9]/)
      assert.match(pw, /[^A-Za-z0-9]/)
    }
  }
})

test('長さ・数・似た文字の除外・記号の一覧の指定を守る', () => {
  const r = P.generate({ ...ALL, length: 128, count: 50, excludeLookalike: true, symbolList: '-_' }, fill)
  assert.equal(r.passwords.length, 50)
  for (const pw of r.passwords) {
    assert.equal(pw.length, 128)
    assert.doesNotMatch(pw, /[Il1|O0o]/)
    assert.match(pw, /^[A-Za-z0-9_-]+$/)
  }
  assert.equal(r.poolSize, 26 + 26 + 10 - 6 + 2)
})

test('記号の一覧は ASCII の記号だけに絞り、重複を除く', () => {
  assert.deepEqual(P.cleanSymbols('!!@ aあ#9'), { symbols: '!@#', dropped: true })
  assert.equal(P.cleanSymbols(P.SYMBOLS).symbols.length, 32)
})

test('条件が足りない・範囲外の設定はエラーにする', () => {
  assert.match(P.generate({ length: 16 }, fill).error, /1 つ以上/)
  assert.match(P.generate({ ...ALL, length: 3 }, fill).error, /4〜128/)
  assert.match(P.generate({ ...ALL, length: 129 }, fill).error, /4〜128/)
  assert.match(P.generate({ ...ALL, length: 8.5 }, fill).error, /4〜128/)
  assert.match(P.generate({ ...ALL, count: 51 }, fill).error, /1〜50/)
  assert.match(P.generate({ length: 8, symbols: true, symbolList: 'abc' }, fill).error, /記号に使える文字がありません/)
  assert.match(P.generate({ ...ALL, length: 4, requireEach: true, digits: true, upper: true, lower: true, symbols: true, count: 1 }, fill).passwords[0], /./)
})

test('安全な乱数が使えないときは、Math.random に頼らず作らない', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true })
  try {
    assert.equal(P.systemFill(), null)
    assert.match(P.generate(ALL).error, /安全な乱数/)
  } finally {
    Object.defineProperty(globalThis, 'crypto', saved)
  }
  assert.ok(P.generate(ALL).passwords)
})

test('情報量は 長さ × log2(文字の種類数)、各種類を必ず含めるときは包除原理で数える', () => {
  assert.equal(P.entropy({ length: 10, digits: true }).bits, 10 * Math.log2(10))
  assert.ok(Math.abs(P.entropy({ ...ALL, length: 16 }).bits - 16 * Math.log2(94)) < 1e-9)
  // 長さ 4、数字 10 と記号 1：11^4 通りのうち、数字だけの 10^4 と記号だけの 1 を除いた 4640 通り
  const e = P.entropy({ length: 4, digits: true, symbols: true, symbolList: '!', requireEach: true })
  assert.equal(e.combinations, 4640n)
  assert.ok(Math.abs(e.bits - Math.log2(4640)) < 1e-9)
  // 128 文字でも BigInt で計算できる
  const big = P.entropy({ ...ALL, length: 128, requireEach: true })
  assert.ok(big.bits > 838 && big.bits < 16 * 8 * Math.log2(94))
})

test('強さの目安の区切り', () => {
  assert.deepEqual([39.9, 40, 63.9, 64, 99.9, 100].map((b) => P.strength(b).label), ['弱い', 'ふつう', 'ふつう', '強い', '強い', 'とても強い'])
})
