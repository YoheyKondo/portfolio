// ネツタンカの計算 (assets/netsu.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const N = require('../assets/netsu.js')

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≒ ${b}`)
const S = (o = {}) => N.sanitize({ ...N.DEFAULTS, ...o })

test('燃料の熱1kWhあたりの円は、単価を1単位の熱量（MJ÷3.6）で割った値になる', () => {
  const rows = N.fuelPerKWh(S())
  const by = Object.fromEntries(rows.map((r) => [r.key, r]))
  near(by.elec.yenPerKWh, 31)
  near(by.kerosene.yenPerKWh, 120 / (36.6 / 3.6))
  near(by.citygas.yenPerKWh, 170 / (45 / 3.6))
  near(by.lpg.yenPerKWh, 700 / (100 / 3.6))
  assert.deepEqual(rows.map((r) => r.key), ['elec', 'kerosene', 'citygas', 'lpg'])
})

test('ガスの熱量を変えると、ガスの熱1kWhあたりの円もそれに合わせて変わる', () => {
  const by = Object.fromEntries(N.fuelPerKWh(S({ mjCitygas: 41.86 })).map((r) => [r.key, r]))
  near(by.citygas.yenPerKWh, 170 / (41.86 / 3.6))
})

test('要る熱は、熱の逃げやすさ×床の広さ（1畳1.62m²）×室温と外の差で決まり、外が暖かければ0', () => {
  near(N.heatNeedKW(S({ tatami: 10, building: 'rc', outdoor: 0, room: 20 })), (3.5 * 16.2 * 20) / 1000)
  assert.equal(N.heatNeedKW(S({ outdoor: 20, room: 18 })), 0)
  // 断熱のよい家ほど要る熱は少ない
  const keys = N.BUILDING_KEYS
  const needs = keys.map((b) => N.heatNeedKW(S({ building: b })))
  for (let i = 1; i < needs.length; i++) assert.ok(needs[i] < needs[i - 1])
})

test('エアコンの効率は外が7℃のときを基準にし、外が冷えるほど下がるが1は下回らない', () => {
  near(N.copAt(4, 7), 4)
  assert.ok(N.copAt(4, 10) > 4)
  assert.ok(N.copAt(4, 2) < N.copAt(4, 5))
  let prev = Infinity
  for (let t = 20; t >= -20; t--) {
    const c = N.copAt(4, t)
    assert.ok(c <= prev + 1e-12, `${t}℃で効率が上がらない`)
    prev = c
  }
  assert.equal(N.copAt(2, -20), 1)
  // 表の外の気温は端の値で止める
  near(N.copFactor(-40), N.copFactor(-20))
  near(N.copFactor(40), N.copFactor(20))
})

test('エアコンの1時間の費用は、要る熱÷その外気温での効率×電気の単価', () => {
  const s = S({ tatami: 8, building: 'wood', outdoor: 5, room: 20 })
  const r = N.heaterHour(s, 'aircon')
  const need = (4.5 * 8 * 1.62 * 15) / 1000
  near(r.needKW, need)
  near(r.yen, (need / N.copAt(4, 5)) * 31)
  assert.equal(r.short, false)
})

test('石油ファンヒーターは灯油の量（L）と送風の電気を足して計算する', () => {
  const s = S({ fanW: 15 })
  const r = N.heaterHour(s, 'kerofan')
  const liters = ((r.outKW / 0.93) * 3.6) / 36.6
  near(r.amount, liters)
  assert.equal(r.unit, 'L')
  near(r.yen, liters * 120 + 0.015 * 31)
})

test('ガスファンヒーターは選んだガスの種類（都市ガス・LPガス）の単価と熱量で計算する', () => {
  const city = N.heaterHour(S({ gas: 'citygas' }), 'gasfan')
  const lp = N.heaterHour(S({ gas: 'lpg' }), 'gasfan')
  assert.equal(city.fuel, 'citygas')
  assert.equal(lp.fuel, 'lpg')
  assert.match(city.name, /都市ガス/)
  assert.match(lp.name, /LPガス/)
  near(city.amount, ((city.outKW / 0.9) * 3.6) / 45)
  near(lp.amount, ((lp.outKW / 0.92) * 3.6) / 100)
})

test('電気ヒーターは最大1.2kWまでしか出せず、足りないときは暖めきれない印を付けて1.2kW分で計算する', () => {
  const big = S({ tatami: 20, building: 'old', outdoor: 0, room: 20 })
  const r = N.heaterHour(big, 'oil')
  assert.equal(r.short, true)
  near(r.outKW, 1.2)
  near(r.yen, 1.2 * 31)
  const small = N.heaterHour(S({ tatami: 4.5, building: 'hi', outdoor: 10 }), 'ceramic')
  assert.equal(small.short, false)
})

test('こたつは部屋を暖めず、決めた消費電力のぶんの電気代になる', () => {
  const r = N.heaterHour(S({ kotatsuW: 150 }), 'kotatsu')
  assert.equal(r.personal, true)
  near(r.yen, 0.15 * 31)
  assert.equal(r.yenPerHeatKWh, null)
})

test('外のほうが暖かいときは、部屋を暖める暖房の費用は0になる（送風の電気も数えない）', () => {
  const s = S({ outdoor: 20, room: 18 })
  for (const k of ['aircon', 'kerofan', 'gasfan', 'oil', 'ceramic']) assert.equal(N.heaterHour(s, k).yen, 0, k)
})

test('くらべた結果は部屋を暖める暖房が安い順で、こたつは最後に置き、月額は1時間×時間×日数', () => {
  const s = S({ hours: 6, days: 30 })
  const c = N.compare(s)
  assert.equal(c.rows.length, 6)
  assert.equal(c.rows[c.rows.length - 1].key, 'kotatsu')
  const room = c.rows.slice(0, 5)
  for (let i = 1; i < room.length; i++) assert.ok(room[i].yen >= room[i - 1].yen)
  for (const r of c.rows) near(r.month, r.yen * 6 * 30)
})

test('組み合わせは、室温を下げた主な暖房とこたつの月額を、下げる前の月額とくらべる', () => {
  const s = S({ comboMain: 'aircon', room: 20, comboRoom: 17, comboKotatsu: true, hours: 8, days: 30 })
  const c = N.combo(s)
  near(c.baseMonth, N.heaterHour(s, 'aircon').yen * 240)
  near(c.comboMonth, (N.heaterHour(s, 'aircon', 17).yen + 0.15 * 31) * 240)
  near(c.diff, c.comboMonth - c.baseMonth)
  const noKot = N.combo({ ...s, comboKotatsu: false })
  assert.equal(noKot.kotatsu, null)
  assert.ok(noKot.comboMonth < c.comboMonth)
})

test('保存値や URL から読んだ値は、範囲外・壊れた値・知らない選択肢を既定値に戻す', () => {
  const s = N.sanitize({ tatami: '99999', building: 'castle', outdoor: 'abc', room: 22, gas: 'x', comboMain: 'kotatsu', comboKotatsu: '0', pElec: '３５' })
  assert.equal(s.tatami, N.DEFAULTS.tatami)
  assert.equal(s.building, N.DEFAULTS.building)
  assert.equal(s.outdoor, N.DEFAULTS.outdoor)
  assert.equal(s.room, 22)
  assert.equal(s.gas, 'citygas')
  assert.equal(s.comboMain, 'aircon')
  assert.equal(s.comboKotatsu, false)
  assert.equal(s.pElec, 35)
  assert.deepEqual(N.sanitize(null), N.DEFAULTS)
  assert.deepEqual(N.sanitize('壊れた値'), N.DEFAULTS)
})

test('条件付き URL は既定値と違う項目だけを書き、読み戻すと同じ条件になる', () => {
  assert.equal(N.toQuery(N.DEFAULTS), '')
  const s = S({ tatami: 12, building: 'old', outdoor: -5, pKerosene: 135, gas: 'lpg', comboKotatsu: false })
  const q = N.toQuery(s)
  assert.match(q, /t=12/)
  assert.doesNotMatch(q, /pe=/)
  assert.deepEqual(N.fromQuery('?' + q), s)
  assert.equal(N.fromQuery(''), null)
  assert.equal(N.fromQuery('?utm_source=x'), null)
  // 壊れた % を含む値は無視する
  const broken = N.fromQuery('?t=%E0%A4%A&h=4')
  assert.equal(broken.tatami, N.DEFAULTS.tatami)
  assert.equal(broken.hours, 4)
})

test('金額は1円単位（1時間は100円未満なら小数1桁）で表す', () => {
  assert.equal(N.yen(1234.4), '1,234円')
  assert.equal(N.yen1(3.14), '3.1円')
  assert.equal(N.yen1(0), '0.0円')
  assert.equal(N.yen1(150.6), '151円')
})
