// ヒザシ断面の太陽位置と断面の計算 (assets/sun.js) のテスト。npm test (node --test) か node --test 'hizashi-danmen/tests/*.test.mjs' で実行する
// 日付はすべて固定し、実行するマシンの日時・タイムゾーンには依存しない (計算は JST 固定)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const HZ = require('../assets/sun.js')
const CITIES = require('../assets/cities.js')

const near = (actual, expected, tol, msg) => {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || ''} 期待値 ${expected} ± ${tol} に対して ${actual}`)
}
const city = (id) => CITIES.find((c) => c.id === id)
const MIN = 1 / 60 // 1分 (時の単位)
const WINTER = { y: 2026, m: 12, d: 22 }
const SUMMER = { y: 2027, m: 6, d: 21 }
const EQUINOX = { y: 2027, m: 3, d: 21 }
// 障害物のない1階の掃き出し窓
const OPEN = { floor: 1, fh: 2.9, sill: 0, head: 2, balc: 0, over: false, wall: false, wallH: 1.1, bh: 0, bd: 10, room: 6 }

test('julianDayJST0: JST の0時は UT の前日15時として、J2000.0 の前日 (2451544.5) から9時間引いた値になる', () => {
  assert.equal(HZ.julianDayJST0(2000, 1, 1), 2451544.5 - 9 / 24)
  // 1・2月は前年の13・14月として扱うので、月をまたいでもちょうど1日ずつ進む
  assert.equal(HZ.julianDayJST0(2027, 3, 1) - HZ.julianDayJST0(2027, 2, 28), 1)
  assert.equal(HZ.julianDayJST0(2028, 3, 1) - HZ.julianDayJST0(2028, 2, 28), 2) // うるう年
})

test('solarParams: 赤緯は冬至で約 −23.44°、夏至で約 +23.44°、春分でほぼ 0°', () => {
  const at = (d) => HZ.solarParams(HZ.julianDayJST0(d.y, d.m, d.d) + 0.5)
  near(at(WINTER).decl, -23.44, 0.02)
  near(at(SUMMER).decl, 23.44, 0.02)
  near(at(EQUINOX).decl, 0, 0.5)
})

test('solarParams: 均時差は2月中旬に約 −14分、11月上旬に約 +16分で、1年の極値に近い', () => {
  near(HZ.solarParams(HZ.julianDayJST0(2027, 2, 11) + 0.5).eot, -14.2, 0.3)
  near(HZ.solarParams(HZ.julianDayJST0(2027, 11, 3) + 0.5).eot, 16.4, 0.3)
})

test('sunPos: 東京の南中高度は 90° − 緯度 ± 23.44° (冬至 約30.9°・夏至 約77.8°)、南中時の方位は真南', () => {
  const tk = city('tokyo')
  for (const [d, expected] of [[WINTER, 90 - tk.lat - 23.44], [SUMMER, 90 - tk.lat + 23.44], [EQUINOX, 90 - tk.lat]]) {
    const s = HZ.sunPos(d, HZ.transit(d, tk.lon), tk.lat, tk.lon)
    near(s.alt, expected, 0.5, `${d.m}月${d.d}日の高度`)
    near(s.az, 180, 0.01, `${d.m}月${d.d}日の方位`)
  }
  // 冬至はより細かく (国立天文台の値 30.9°)
  near(HZ.sunPos(WINTER, HZ.transit(WINTER, tk.lon), tk.lat, tk.lon).alt, 30.9, 0.1)
})

test('riseSet: 2026年12月22日の東京は日の出 6:47・南中 11:39・日の入り 16:32 (各2分以内)', () => {
  const tk = city('tokyo')
  const r = HZ.riseSet(WINTER, tk.lat, tk.lon)
  near(r.rise, 6 + 47 / 60, 2 * MIN, '日の出')
  near(r.transit, 11 + 39 / 60, 2 * MIN, '南中')
  near(r.set, 16 + 32 / 60, 2 * MIN, '日の入り')
  // 真太陽時の正午は経度 135° より東ほど早い：東京 (139.74°) は約19分 + 均時差ぶん早い
  assert.ok(r.transit < 12)
})

test('sunPos・riseSet: 冬至の南中高度は南の那覇ほど高く北の札幌ほど低く、昼の長さは夏至のほうが長い', () => {
  const alt = (id, d) => { const c = city(id); return HZ.sunPos(d, HZ.transit(d, c.lon), c.lat, c.lon).alt }
  assert.ok(alt('naha', WINTER) > alt('tokyo', WINTER))
  assert.ok(alt('tokyo', WINTER) > alt('sapporo', WINTER))
  const tk = city('tokyo')
  const len = (d) => { const r = HZ.riseSet(d, tk.lat, tk.lon); return r.set - r.rise }
  assert.ok(len(SUMMER) > len(EQUINOX))
  assert.ok(len(EQUINOX) > len(WINTER))
})

test('riseSet: 白夜・極夜で日の出・日の入りがない日は null を返す', () => {
  const polarNight = HZ.riseSet(WINTER, 80, 15)
  assert.equal(polarNight.rise, null)
  assert.equal(polarNight.set, null)
  const midnightSun = HZ.riseSet(SUMMER, 80, 15)
  assert.equal(midnightSun.rise, null)
  assert.equal(midnightSun.set, null)
})

test('relAngle: 太陽の方位と窓の向きの差を −180〜180° に正規化する', () => {
  assert.equal(HZ.relAngle(170, 180), -10)
  assert.equal(HZ.relAngle(10, 350), 20) // 北をまたぐ
  assert.equal(HZ.relAngle(180, 180), 0)
  assert.equal(HZ.relAngle(0, 180), -180)
})

test('section: 障害物がなければ、見かけの高度の正接で窓の上下端から床に落ちる日だまりの範囲が決まる', () => {
  // 高度 45°・正面 → tan = 1。窓の下端 0m・上端 2m なので、日だまりは窓から 0〜2m
  const r = HZ.section(OPEN, 45, 0)
  assert.equal(r.lit, true)
  near(r.near, 0, 1e-9)
  near(r.far, 2, 1e-9)
  assert.equal(r.floorLit, true)
  // 斜め 60° から当たると見かけの高度は tan = tan45° / cos60° = 2 になり、日だまりは浅くなる
  const side = HZ.section(OPEN, 45, 60)
  near(side.tp, 2, 1e-9)
  near(side.far, 1, 1e-9)
})

test('section: 夜・窓の裏側や真横 (窓面から5°以内)・前の建物・上階のバルコニーで光が遮られる理由を返す', () => {
  assert.deepEqual(HZ.section(OPEN, -1, 0), { lit: false, why: 'night' })
  assert.equal(HZ.section(OPEN, 30, 85).why, 'behind')
  assert.equal(HZ.section(OPEN, 30, -120).why, 'behind')
  assert.equal(HZ.section(OPEN, 30, 84.9).lit, true)
  // 高さ 20m の建物が 10m 先 → 高度 45° では床から 10m まで影になり、窓 (〜2m) は日が当たらない
  assert.equal(HZ.section({ ...OPEN, bh: 20, bd: 10 }, 45, 0).why, 'building')
  // 高さ 11m なら影は床から 1m まで。日が当たるのは窓の 1〜2m
  const half = HZ.section({ ...OPEN, bh: 11, bd: 10 }, 45, 0)
  assert.equal(half.lit, true)
  near(half.lo, 1, 1e-9)
  // 奥行 3m の上階バルコニーは、高い夏の太陽 (80°) を窓に届かせない
  assert.equal(HZ.section({ ...OPEN, balc: 3, over: true }, 80, 0).why, 'over')
})

test('daySpans: 障害物のない東京の南向きの窓は、冬至に日の出から日の入りまでほぼずっと直射が当たり、北向きは0時間', () => {
  const tk = city('tokyo')
  const rs = HZ.riseSet(WINTER, tk.lat, tk.lon)
  const south = HZ.daySpans(WINTER, tk, 180, OPEN)
  assert.equal(south.spans.length, 1)
  const [from, to] = south.spans[0]
  assert.ok(from >= rs.rise - MIN && to <= rs.set + MIN, `${from}〜${to} が日の出〜日の入りの外`)
  // 高度 0° より上だけを数えるので、昼の長さよりわずかに短い (15分以内)
  assert.ok(south.hours <= rs.set - rs.rise)
  near(south.hours, rs.set - rs.rise, 0.25)
  assert.equal(south.floorHours, south.hours)
  const north = HZ.daySpans(WINTER, tk, 0, OPEN)
  assert.deepEqual(north, { spans: [], hours: 0, floorHours: 0 })
})
