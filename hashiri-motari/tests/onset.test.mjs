// ハシリモタリのマイクの打点検出 (assets/onset.js) のテスト。合成したクリック音で確かめる
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { OnsetDetector, SENS } = require('../assets/onset.js')

const SR = 48000

// 無音の中の指定したサンプル位置に、すぐ減衰するクリック音 (約4ms) を置いた1秒分の信号
function clicks(frames, amp) {
  const x = new Float32Array(SR)
  for (const f of frames) {
    for (let i = 0; i < 200; i++) x[f + i] = amp * Math.exp(-i / 40) * (i % 2 ? -1 : 1)
  }
  return x
}

// 再現できる疑似乱数 (毎回同じ雑音を作る)
function noise(len, amp) {
  let seed = 1
  const x = new Float32Array(len)
  for (let i = 0; i < len; i++) {
    seed = (seed * 16807) % 2147483647
    x[i] = (seed / 2147483647 - 0.5) * amp
  }
  return x
}

test('打点検出: クリック音の立ち上がりのサンプル番号を返し、無音では何も返さない', () => {
  const det = new OnsetDetector(SR, 2)
  assert.deepEqual(det.process(clicks([4800, 24000], 0.5), 0), [4800, 24000])
  assert.deepEqual(new OnsetDetector(SR, 2).process(new Float32Array(SR), 0), [])
})

test('打点検出: 70ms 以内に続く音は同じ打点とみなす', () => {
  // 24000 と 26000 は約42ms 差なのでひとつ。音が十分に減衰した 34000 (約167ms 後) は別の打点
  const det = new OnsetDetector(SR, 2)
  assert.deepEqual(det.process(clicks([24000, 26000, 34000], 0.5), 0), [24000, 34000])
})

test('打点検出: 128サンプルずつ分けて渡しても、通し番号で同じ位置を返す', () => {
  const sig = clicks([4800, 24000], 0.5)
  const det = new OnsetDetector(SR, 2)
  const out = []
  // AudioWorklet と同じく128サンプルずつ。最初のサンプルの番号は1000から
  for (let i = 0; i < SR; i += 128) out.push(...det.process(sig.subarray(i, i + 128), 1000 + i))
  assert.deepEqual(out, [5800, 25000])
})

test('打点検出: 感度が高いほど小さな音を拾う', () => {
  // 振幅0.1は感度1 (しきい値0.12) では拾わず、感度3 (0.03) では拾う
  assert.deepEqual(new OnsetDetector(SR, 1).process(clicks([4800], 0.1), 0), [])
  assert.deepEqual(new OnsetDetector(SR, 3).process(clicks([4800], 0.1), 0), [4800])
  // 知らない感度は既定の2として扱う
  const det = new OnsetDetector(SR, 2)
  det.setSens(9)
  assert.equal(det.absTh, SENS[2].abs)
})

test('打点検出: 小さな背景の雑音があってもクリックだけを打点にする', () => {
  const sig = clicks([12000, 36000], 0.5)
  const bg = noise(SR, 0.02)
  for (let i = 0; i < SR; i++) sig[i] += bg[i]
  assert.deepEqual(new OnsetDetector(SR, 3).process(sig, 0), [12000, 36000])
})
