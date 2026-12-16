// 時計 (assets/clock.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const C = createRequire(import.meta.url)('../assets/clock.js')

test('持ち時間なし・秒読みなしなら時計を出さない', () => {
  assert.equal(C.hasClock({ main: 0, byo: 0 }), false)
  assert.equal(C.hasClock({ main: 0, byo: 10000 }), true)
  assert.deepEqual(C.view({ main: 0, byo: 0 }, 0, 99999), { remain: 0, inByo: false, flagged: false })
})

test('持ち時間のうちは減り、使い切ると秒読みに入り、秒読みも過ぎると時間切れ', () => {
  const rule = { main: 60000, byo: 10000 }
  assert.deepEqual(C.view(rule, 60000, 20000), { remain: 40000, inByo: false, flagged: false })
  assert.deepEqual(C.view(rule, 60000, 63000), { remain: 7000, inByo: true, flagged: false })
  assert.equal(C.view(rule, 60000, 70000).flagged, true)
  // 切れ負け
  assert.equal(C.view({ main: 60000, byo: 0 }, 1000, 1000).flagged, true)
})

test('秒読みの中で指したら、持ち時間は 0 のままで、次の手でまた秒読みが満タンになる', () => {
  const rule = { main: 60000, byo: 10000 }
  assert.deepEqual(C.afterMove(rule, 5000, 9000), { left: 0, flagged: false })
  assert.deepEqual(C.afterMove(rule, 0, 9999), { left: 0, flagged: false })
  assert.equal(C.afterMove(rule, 0, 10000).flagged, true)
  assert.deepEqual(C.afterMove(rule, 60000, 1500), { left: 58500, flagged: false })
})

test('表示：m:ss、1 時間以上は h:mm:ss、秒読みは秒だけ（切り上げ）', () => {
  assert.equal(C.format(600000, false), '10:00')
  assert.equal(C.format(59001, false), '1:00')
  assert.equal(C.format(5000, false), '0:05')
  assert.equal(C.format(3723000, false), '1:02:03')
  assert.equal(C.format(9100, true), '10')
  assert.equal(C.format(-5, true), '0')
})
