// シズクヨミの計算ロジック (assets/calc.js) のテスト。npm test (node --test) か node --test 'shizuku-yomi/tests/*.test.mjs' で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const SZ = require('../assets/calc.js')

const near = (actual, expected, tol, msg) => {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || ''} 期待値 ${expected} ± ${tol} に対して ${actual}`)
}

test('es: Magnus 型の式で、0℃ の飽和水蒸気圧は 6.112hPa、20℃ は約 23.3hPa', () => {
  assert.equal(SZ.es(0), 6.112)
  near(SZ.es(20), 23.33, 0.01)
  assert.ok(SZ.es(25) > SZ.es(20))
})

test('dewPoint: 湿度100%なら露点は室温と同じ、20℃・50%は約 9.3℃、25℃・60%は約 16.7℃', () => {
  near(SZ.dewPoint(20, 100), 20, 1e-9)
  near(SZ.dewPoint(0, 100), 0, 1e-9)
  near(SZ.dewPoint(20, 50), 9.26, 0.05)
  near(SZ.dewPoint(25, 60), 16.69, 0.05)
  // 湿度が下がるほど露点は下がる
  assert.ok(SZ.dewPoint(20, 40) < SZ.dewPoint(20, 50))
})

test('surfaceTemp: Ts = Ti − U × 0.13 × (Ti − To)。室温20℃・外0℃で単板 4.4℃、複層 11.94℃', () => {
  near(SZ.surfaceTemp(20, 0, 6.0), 4.4, 1e-9)
  near(SZ.surfaceTemp(20, 0, 3.1), 11.94, 1e-9)
  // 内外の温度差がなければ室温のまま
  assert.equal(SZ.surfaceTemp(20, 20, 6.0), 20)
  // Rsi を渡せば差し替えられる
  near(SZ.surfaceTemp(20, 0, 6.0, 0.11), 6.8, 1e-9)
})

test('glass: 種類ごとに目安の範囲の上側の U 値を使い、知らない種類は単板 (いちばん冷えやすい側) とみなす', () => {
  assert.deepEqual(SZ.GLASS.map((g) => [g.id, g.u]), [['single', 6.0], ['double', 3.1], ['lowe', 2.0], ['triple', 1.2]])
  assert.equal(SZ.glass('unknown').id, 'single')
  assert.equal(SZ.glass(undefined).id, 'single')
})

test('judge: 表面温度 − 露点 ≦ 0 は warn、0〜2℃ は mid、2℃以上は safe', () => {
  // 室温20℃・外0℃・複層ガラス (表面 11.94℃)
  const warn = SZ.judge(20, 60, 0, 'double') // 露点 約12.0℃
  assert.equal(warn.lv, 'warn')
  assert.ok(warn.gap <= 0)
  const mid = SZ.judge(20, 55, 0, 'double') // 露点 約10.7℃
  assert.equal(mid.lv, 'mid')
  assert.ok(mid.gap > 0 && mid.gap < 2)
  const safe = SZ.judge(20, 50, 0, 'double') // 露点 約9.3℃
  assert.equal(safe.lv, 'safe')
  assert.ok(safe.gap >= 2)
  // 同じ条件でもガラスの性能が上がるほど結露しにくい
  assert.equal(SZ.judge(20, 60, 0, 'single').lv, 'warn')
  assert.equal(SZ.judge(20, 60, 0, 'lowe').lv, 'safe')
})

test('judge: onset は露点がちょうど表面温度になる湿度、safe は露点を表面温度より2℃下に保てる湿度', () => {
  for (const id of ['single', 'double', 'lowe', 'triple']) {
    const r = SZ.judge(20, 50, -5, id)
    near(SZ.dewPoint(20, r.onset), r.ts, 1e-6, `${id} の onset`)
    near(SZ.dewPoint(20, r.safe), r.ts - SZ.MARGIN, 1e-6, `${id} の safe`)
    assert.ok(r.safe < r.onset)
  }
  // 室温20℃・外0℃・単板では、湿度約36%で結露しはじめる
  near(SZ.judge(20, 50, 0, 'single').onset, 35.84, 0.05)
})

test('rhLimit: 結果は 0〜100% に収め、表面が室温以上なら 100%', () => {
  assert.equal(SZ.rhLimit(20, 25), 100)
  assert.equal(SZ.rhLimit(20, 20), 100)
  const low = SZ.rhLimit(20, -40)
  assert.ok(low > 0 && low < 1)
})

test('parseNum: 全角数字・全角記号・単位 (℃・%) を許して数値にする', () => {
  assert.equal(SZ.parseNum('２０'), 20)
  assert.equal(SZ.parseNum('20℃'), 20)
  assert.equal(SZ.parseNum('−５'), -5)
  assert.equal(SZ.parseNum('ー３．５'), -3.5)
  assert.equal(SZ.parseNum(' 45 % '), 45)
  assert.equal(SZ.parseNum('45％'), 45)
  assert.equal(SZ.parseNum('+3'), 3)
  assert.equal(SZ.parseNum('.5'), 0.5)
  assert.equal(SZ.parseNum(7), 7)
})

test('parseNum: 空・数値でない文字列・指数表記・null は NaN', () => {
  for (const s of ['', 'abc', '1e3', '12-3', '20度', null, undefined]) {
    assert.ok(Number.isNaN(SZ.parseNum(s)), `${JSON.stringify(s)} が NaN にならない`)
  }
})
