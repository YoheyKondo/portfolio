// オトナラシの測定ロジック (assets/loudness.js) のテスト。
// 期待値は ITU-R BS.1770-5 の係数表と、EBU Tech 3341 / 3342 の試験信号の考え方（1kHz の正弦波の組み合わせ）による
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const L = require('../assets/loudness.js')

const FS = 48000
const db = (d) => Math.pow(10, d / 20)

// [秒数, ピーク(dBFS)] の区間を並べた 1kHz の正弦波（位相は区間をまたいで連続）
function tone(parts, fs = FS, freq = 1000) {
  const n = parts.reduce((s, [sec]) => s + Math.round(sec * fs), 0)
  const x = new Float32Array(n)
  let i = 0
  for (const [sec, dbfs] of parts) {
    const a = dbfs === null ? 0 : db(dbfs)
    const end = i + Math.round(sec * fs)
    for (; i < end; i++) x[i] = a * Math.sin(2 * Math.PI * freq * i / fs)
  }
  return x
}
// 左右に同じ信号がある 2 チャンネルの測定（解析は 1 回で済ませる）
const stereo = (x, fs = FS) => { const c = L.analyzeChannel(x, fs); return L.combine([c, c], fs) }
const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} が ${expected} ±${tol} の外`)

test('48kHz の K 特性の係数が BS.1770-5 の表 1・表 2 の値と一致する', () => {
  const k = L.kWeighting(48000)
  const pre = [...k.pre.b, ...k.pre.a]
  const want = [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]
  pre.forEach((v, i) => near(v, want[i], 1e-10, `前段の係数 ${i}`))
  assert.deepEqual(k.rlb.b, [1, -2, 1])
  near(k.rlb.a[0], -1.99004745483398, 1e-10, 'RLB の a1')
  near(k.rlb.a[1], 0.99007225036621, 1e-10, 'RLB の a2')
})

test('トゥルーピークの補間フィルタは 4 相 × 12 タップで、各相の係数の和は 1 に近い（直流をほぼそのまま通す）', () => {
  assert.equal(L.TP_PHASES.length, 4)
  for (const ph of L.TP_PHASES) {
    assert.equal(ph.length, 12)
    near(ph.reduce((s, v) => s + v, 0), 1, 0.03, '係数の和')
  }
  // 相 2・3 は相 1・0 を逆に並べたもの（表の対称性）
  assert.deepEqual(L.TP_PHASES[3], [...L.TP_PHASES[0]].reverse())
  assert.deepEqual(L.TP_PHASES[2], [...L.TP_PHASES[1]].reverse())
})

test('片チャンネルだけの 997Hz・0dBFS の正弦波は −3.01 LKFS になる（BS.1770-5 の説明どおり）', () => {
  const x = tone([[5, 0]], FS, 997)
  near(L.measure([x], FS).integrated, -3.01, 0.05, 'モノラル')
  // 左右 2 チャンネルのうち片方だけに音がある場合も同じ
  near(L.measure([x, new Float32Array(x.length)], FS).integrated, -3.01, 0.05, '左だけ')
})

test('左右に −23dBFS・1kHz の正弦波があれば −23.0 LUFS、−33dBFS なら −33.0 LUFS（EBU Tech 3341 の試験 1・2）', () => {
  near(stereo(tone([[20, -23]])).integrated, -23, 0.1, '−23dBFS')
  near(stereo(tone([[20, -33]])).integrated, -33, 0.1, '−33dBFS')
})

test('相対ゲートで静かな部分が除かれ、−36/−23/−36dBFS の並びは −23.0 LUFS になる（Tech 3341 の試験 3）', () => {
  near(stereo(tone([[10, -36], [60, -23], [10, -36]])).integrated, -23, 0.1, '試験 3')
})

test('絶対ゲート（−70 LUFS）でほぼ無音の部分が除かれ、−72/−36/−23/−36/−72dBFS は −23.0 LUFS になる（試験 4）', () => {
  near(stereo(tone([[10, -72], [10, -36], [60, -23], [10, -36], [10, -72]])).integrated, -23, 0.1, '試験 4')
})

test('100ms の区切りに合わない長さの区間をまたいでも、−26/−20/−26dBFS は −23.0 LUFS になる（試験 5）', () => {
  near(stereo(tone([[20, -26], [20.1, -20], [20, -26]])).integrated, -23, 0.1, '試験 5')
})

test('44.1kHz でも同じ信号は同じラウドネスになる（係数をサンプリング周波数から作るため）', () => {
  near(stereo(tone([[20, -23]], 44100), 44100).integrated, -23, 0.1, '44.1kHz')
})

test('完全な無音や 400ms に満たない音は −∞ になり、短すぎることが分かる', () => {
  const silent = L.measure([new Float32Array(FS * 2)], FS)
  assert.equal(silent.integrated, -Infinity)
  assert.equal(silent.truePeak, -Infinity)
  const short = L.measure([tone([[0.3, -10]])], FS)
  assert.equal(short.tooShort, true)
  assert.equal(short.integrated, -Infinity)
})

test('ラウドネスレンジ: −20dBFS と −30dBFS を 20 秒ずつ並べると約 10 LU（EBU Tech 3342 の試験 1）', () => {
  near(stereo(tone([[20, -20], [20, -30]])).lra, 10, 1, 'LRA')
  near(stereo(tone([[30, -23]])).lra, 0, 0.1, '一定の音')
})

test('トゥルーピーク: 標本の間に山がある fs/4 の正弦波は、サンプルピークより約 3dB 高く測れる', () => {
  // 12kHz（fs/4）を 45° ずらすと、標本は ±0.707 にしか来ないが、波の山は 1.0（0dBTP）
  const n = FS * 2
  const x = new Float32Array(n)
  for (let i = 0; i < n; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * 12000 * i / FS + Math.PI / 4)
  const r = L.measure([x], FS)
  near(r.samplePeak, -9.03, 0.05, 'サンプルピーク')
  // 振幅 0.5 = −6.02dBTP。EBU Tech 3341 のトゥルーピークの許容（+0.2 / −0.4dB）の中に入る
  assert.ok(r.truePeak <= -6.02 + 0.2 && r.truePeak >= -6.02 - 0.4, `トゥルーピーク ${r.truePeak}`)
})

test('トゥルーピークはサンプルピークを下回らず、低い周波数ではほぼ同じ値になる', () => {
  const r = L.measure([tone([[2, -6]], FS, 100)], FS)
  assert.ok(r.truePeak >= r.samplePeak)
  near(r.truePeak, -6, 0.05, '100Hz')
})

test('5.1ch（6 チャンネル）は LFE を数えず、サラウンドの左右に 1.41 の重みを掛ける', () => {
  assert.deepEqual(L.channelWeights(6), [1, 1, 1, 0, 1.41, 1.41])
  assert.deepEqual(L.channelWeights(2), [1, 1])
  assert.deepEqual(L.channelWeights(1), [1])
  assert.deepEqual(L.channelWeights(1, { monoAsStereo: true }), [2])
  const x = tone([[5, -20]])
  const c = L.analyzeChannel(x, FS)
  const z = L.analyzeChannel(new Float32Array(x.length), FS)
  // LFE だけに音があるときは無音と同じ扱い
  assert.equal(L.combine([z, z, z, c, z, z], FS).integrated, -Infinity)
  // サラウンド左だけ = 前方左だけ + 10·log10(1.41)
  const front = L.combine([c, z, z, z, z, z], FS).integrated
  const surround = L.combine([z, z, z, z, c, z], FS).integrated
  near(surround - front, 10 * Math.log10(1.41), 0.01, 'サラウンドの重み')
})

test('モノラルを左右 2 チャンネルとして数えると、ちょうど +3.01dB 大きく測れる', () => {
  const x = tone([[10, -20]])
  const a = L.measure([x], FS).integrated
  const b = L.measure([x], FS, { monoAsStereo: true }).integrated
  near(b - a, 3.01, 0.01, '差')
})

test('推移の列は 1 秒ごとの短時間ラウドネスで、一定の音なら統合ラウドネスとほぼ同じ値が並ぶ', () => {
  const r = stereo(tone([[10, -23]]))
  assert.equal(r.series.length, 8) // 3 秒目から 10 秒目まで
  assert.equal(r.series[0][0], 3)
  for (const [, v] of r.series) near(v, -23, 0.1, '短時間')
  near(r.shortTermMax, -23, 0.1, '短時間の最大')
  near(r.momentaryMax, -23, 0.1, '瞬時の最大')
  near(r.duration, 10, 1e-9, '長さ')
})

test('中央値・最小・最大・ばらつきの幅を、測れなかったファイルを除いて求める', () => {
  const s = L.summarize([{ integrated: -18 }, { integrated: -14 }, { integrated: -Infinity }, { integrated: -16.5 }, { integrated: -20 }])
  assert.equal(s.count, 4)
  assert.equal(s.median, -17.25)
  assert.equal(s.min, -20)
  assert.equal(s.max, -14)
  assert.equal(s.spread, 6)
  assert.equal(L.median([3, 1, 2]), 2)
  assert.ok(Number.isNaN(L.summarize([]).median))
})

test('補正量は目標との差で、上げるとピークの上限を超えるときは、上げられる量も分かる', () => {
  const p = L.plan({ integrated: -20, truePeak: -3 }, -16, -1)
  assert.equal(p.gain, 4)
  assert.equal(p.peakAfter, 1)
  assert.equal(p.over, true)
  assert.equal(p.headroom, 2)
  const q = L.plan({ integrated: -12, truePeak: -0.5 }, -16, -1)
  assert.equal(q.gain, -4)
  assert.equal(q.over, false) // 下げるだけならピークは上限の内側に入る
  assert.equal(L.plan({ integrated: -Infinity, truePeak: -Infinity }, -16, -1), null)
  // ちょうど上限なら超えていない
  assert.equal(L.plan({ integrated: -18, truePeak: -3 }, -16, -1).over, false)
})

test('表示は小数 1 桁で、マイナスは「−」、補正量には + や ± を付ける', () => {
  assert.equal(L.fmt(-16.04), '−16.0')
  assert.equal(L.fmt(2.25, true), '+2.3')
  assert.equal(L.fmt(-0.04, true), '±0.0')
  assert.equal(L.fmt(-Infinity), '−∞')
  assert.equal(L.fmt(NaN), '—')
  assert.equal(L.fmtTime(65), '1:05')
  assert.equal(L.fmtTime(3725), '1:02:05')
})

test('一括コピーのテキストはタブ区切りで、ファイル名の改行やタブは空白にし、測れなかった理由も残す', () => {
  const rows = [
    { name: '第1回\tまえがき.mp3', result: { integrated: -19.04, truePeak: -1.5 } },
    { name: '第2回.m4a', result: { integrated: -15.6, truePeak: -4 } },
    { name: '壊れた.wav', result: null, error: '読めない形式です' }
  ]
  const lines = L.toText(rows, -16, -1).split('\n')
  assert.equal(lines.length, 5)
  assert.match(lines[0], /^ファイル\t統合ラウドネス/)
  assert.equal(lines[1], '第1回 まえがき.mp3\t-19.0\t-1.5\t+3.0\t1.5\tピークが -1.0 dBTP を超える（上げられるのは +0.5 dB まで）')
  assert.equal(lines[2], '第2回.m4a\t-15.6\t-4.0\t-0.4\t-4.4\t')
  assert.equal(lines[3], '壊れた.wav\t\t\t\t\t読めない形式です')
  assert.equal(lines[4], '目標\t-16.0 LUFS\tピークの上限\t-1.0 dBTP')
})
