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

test('打点検出: 大きな音のすぐあとでも、70ms を過ぎた次の打点を拾う (速い16分音符)', () => {
  // 1.0 の音のあと 75ms・87.5ms・100ms 後に続く音を、どの大きさでも別の打点として返す
  for (const gapMs of [75, 87.5, 100]) {
    const gap = Math.round(SR * gapMs / 1000)
    for (const amp2 of [1, 0.5, 0.3]) {
      const x = clicks([4800], 1)
      const y = clicks([4800 + gap], amp2)
      for (let i = 0; i < x.length; i++) x[i] += y[i]
      assert.deepEqual(new OnsetDetector(SR, 2).process(x, 0), [4800, 4800 + gap], `${gapMs}ms・音量 ${amp2}`)
    }
  }
})

test('打点検出: ゆっくり減衰する低い音 (30〜100Hz) の揺れは、ひとつの打点のまま', () => {
  // バスドラムのような余韻の長い音で、揺れの山ごとに打点を返さない
  for (const hz of [30, 40, 60, 100]) {
    const x = new Float32Array(SR)
    for (let i = 0; i < SR / 2; i++) x[4800 + i] = Math.exp(-i / (SR * 0.3)) * Math.sin(2 * Math.PI * hz * i / SR)
    const found = new OnsetDetector(SR, 2).process(x, 0)
    // sin は 0 から始まるので、しきい値を超えるのは鳴り始めの少しあと (1ms 以内)
    assert.equal(found.length, 1, `${hz}Hz: ${found}`)
    assert.ok(found[0] >= 4800 && found[0] < 4800 + SR / 1000, `${hz}Hz: ${found}`)
  }
})
