// 動きの見せ方の計算 (assets/fx.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const FX = createRequire(import.meta.url)('../assets/fx.js')

test('イージングは 0 で始まり 1 で終わり、範囲の外は端の値にする', () => {
  for (const [name, f] of Object.entries(FX.ease)) {
    assert.ok(Math.abs(f(0)) < 1e-9, name)
    assert.ok(Math.abs(f(1) - 1) < 1e-9, name)
    assert.equal(f(-1), f(0), name)
    assert.equal(f(2), f(1), name)
  }
  assert.ok(FX.ease.outBack(0.7) > 1, 'outBack は少し行き過ぎて戻る')
})

test('ばねは目標の値に落ち着く', () => {
  const s = { v: 1, vel: 0 }
  for (let i = 0; i < 300; i++) FX.spring(s, 0, 1 / 60, 260, 16)
  assert.ok(Math.abs(s.v) < 0.01)
})

test('揺れは強さの 2 乗に比例し、時間とともに 0 まで減る', () => {
  for (const v of FX.shakeOffset(0, 1, 16)) assert.equal(Math.abs(v), 0)
  const [x] = FX.shakeOffset(1, 0.37, 16)
  assert.ok(Math.abs(x) <= 16)
  assert.equal(FX.decayTrauma(0.1, 1), 0)
  assert.ok(FX.decayTrauma(1, 0.1) < 1)
})

test('こまの重ねは切り替えた直後に濃く、FADE 秒で消える', () => {
  assert.equal(FX.crossfade(0), 1)
  assert.ok(FX.crossfade(FX.FADE / 2) < 1)
  assert.equal(FX.crossfade(FX.FADE), 0)
})

test('残像は新しいほど濃い', () => {
  assert.ok(FX.trailAlpha(0, 8, 0.5) > FX.trailAlpha(4, 8, 0.5))
  assert.ok(FX.trailAlpha(8, 8, 0.5) > 0)
})

test('つぶれると横に広がり、伸びると細くなる', () => {
  const [sx, sy] = FX.squash(0.1)
  assert.ok(sy < 1 && sx > 1)
  const [sx2, sy2] = FX.squash(-0.1)
  assert.ok(sy2 > 1 && sx2 < 1)
})

test('スローは始めはゆっくりのまま、終わりに向けて元の速さへ戻る', () => {
  assert.equal(FX.timeScale(0, 1, 0.2), 1)
  assert.equal(FX.timeScale(0.9, 1, 0.2), 0.2)
  const late = FX.timeScale(0.1, 1, 0.2)
  assert.ok(late > 0.2 && late < 1)
})
