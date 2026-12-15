// ハコビミチの判定ロジック (assets/judge.js) のテスト。npm test (node --test) か node --test 'hakobimichi/tests/*.test.mjs' で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const HK = require('../assets/judge.js')

const near = (actual, expected, tol, msg) => {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || ''} 期待値 ${expected} ± ${tol} に対して ${actual}`)
}

test('maxTurnLength: 厚みのない棒が直角の角を回れる長さは (A^(2/3) + B^(2/3))^(3/2) に一致する', () => {
  // 幅 100 と 100 の角なら 2√2 × 100
  near(HK.maxTurnLength(100, 100, 0).L, 200 * Math.SQRT2, 1e-6)
  // 幅が違う角 (80 → 120) でも古典的な「はしご問題」の答えになる
  near(HK.maxTurnLength(80, 120, 0).L, (80 ** (2 / 3) + 120 ** (2 / 3)) ** 1.5, 1e-6)
})

test('maxTurnLength: 同じ幅 A の角では 45° で最小になり、長さの上限は 2√2·A − 2w', () => {
  const r = HK.maxTurnLength(90, 90, 60)
  near(r.L, 2 * Math.SQRT2 * 90 - 120, 1e-6)
  near(r.t, Math.PI / 4, 1e-6)
})

test('maxTurnLength: 奥行が通路の幅以上・幅が0以下・奥行が負なら回せない (-Infinity)', () => {
  assert.equal(HK.maxTurnLength(90, 90, 90).L, -Infinity)
  assert.equal(HK.maxTurnLength(90, 120, 95).L, -Infinity)
  assert.equal(HK.maxTurnLength(0, 90, 10).L, -Infinity)
  assert.equal(HK.maxTurnLength(90, 90, -1).L, -Infinity)
  assert.equal(HK.maxTurnLength(NaN, 90, 10).L, -Infinity)
})

test('cornerFit: 回して通せる長さの上限より短ければ通り、長ければ通らない (余裕は上限との差)', () => {
  // 90 × 90 の角、奥行 60 の荷物の上限は約 134.56cm
  const ok = HK.cornerFit(90, 90, 60, 130)
  assert.equal(ok.ok, true)
  assert.equal(ok.mode, 'turn')
  near(ok.slack, 2 * Math.SQRT2 * 90 - 120 - 130, 1e-6)
  const ng = HK.cornerFit(90, 90, 140, 60) // 寸法の順番は問わない
  assert.equal(ng.ok, false)
  assert.equal(ng.w, 60)
  assert.equal(ng.L, 140)
  near(ng.slack, 2 * Math.SQRT2 * 90 - 120 - 140, 1e-6)
})

test('cornerFit: 回せない太さでも、角の中で横にずらすだけで曲がれるなら通る (ちょうどの寸法を含む)', () => {
  // 奥行 90 = 手前の幅 90 で回せないが、長さ 150 ≤ 先の幅 200 なのでずらして曲がれる
  const s1 = HK.cornerFit(90, 200, 90, 150)
  assert.equal(s1.mode, 'slide1')
  assert.equal(s1.ok, true)
  assert.equal(s1.slack, 0)
  // 逆向き (手前が広く、先が狭い角) でも同じ
  const s2 = HK.cornerFit(200, 90, 90, 150)
  assert.equal(s2.mode, 'slide2')
  assert.equal(s2.ok, true)
  assert.equal(s2.slack, 0)
})

test('cornerFit: どちらの通路より太い荷物は通らず、足りない太さを負の余裕で返す', () => {
  const r = HK.cornerFit(90, 90, 95, 100)
  assert.equal(r.ok, false)
  assert.equal(r.mode, 'thick')
  assert.equal(r.slack, -5)
})

test('placeInCorner: 通ると判定した荷物の4隅は L 字の通路の中に収まる', () => {
  for (const [A, B, p, q] of [[90, 90, 60, 130], [100, 200, 50, 150], [90, 90, 40, 50], [90, 200, 90, 150], [200, 90, 90, 150]]) {
    const fit = HK.cornerFit(A, B, p, q)
    assert.equal(fit.ok, true)
    const pts = HK.placeInCorner(fit)
    assert.equal(pts.length, 4)
    for (const [x, y] of pts) assert.ok(HK.inCorridor(A, B, x, y, 1e-6), `${fit.mode} (${x}, ${y}) が通路の外`)
  }
})

test('checkOpening: 余裕は通路の幅から両側・高さから上側だけ引き、通る向きの中で最も余裕の大きいものを選ぶ', () => {
  const dims = { W: 180, D: 85, H: 80 }
  // ドア 90 × 200、片側の余裕 3 → 通れる幅 84・高さ 197。ふだんの向きでは奥行 85 が 1cm はみ出す
  const r = HK.checkOpening(dims, { k: 'open', w: 90, h: 200 }, false, 3)
  assert.equal(r.Wd, 84)
  assert.equal(r.Hd, 197)
  assert.equal(r.ok, true)
  assert.equal(r.v, 'W') // 幅を上下にして立てる
  assert.equal(r.hz, 'H')
  assert.equal(r.slack, 4)
  assert.equal(HK.grade(r), 'tight') // 余裕 5cm 未満はギリギリ
  // 幅 78 のドアは、どの向きでも通らない。足りないのは幅
  const ng = HK.checkOpening(dims, { k: 'open', w: 78, h: 200 }, false, 3)
  assert.equal(ng.ok, false)
  assert.equal(ng.slack, -8)
  assert.equal(ng.short, 'width')
  assert.equal(HK.grade(ng), 'ng')
})

test('evaluate: 「立てたまま」の荷物は高さを上下に固定し、天井より高ければ曲がり角を通らない', () => {
  const st = {
    type: 'upright', W: 60, D: 65, H: 180, legs: false, legH: 0, m: 3,
    segs: [{ k: 'open', w: 70, h: 190 }, { k: 'corner', a: 90, b: 90, h: 180 }]
  }
  const ev = HK.evaluate(st)
  assert.equal(ev.base[0].ok, true)
  assert.equal(ev.base[0].v, 'H')
  assert.equal(ev.base[1].ok, false)
  assert.equal(ev.base[1].ceiling, true)
  assert.equal(ev.base[1].slack, -3) // 天井 180 − 余裕 3 = 177 に対して高さ 180
  assert.equal(ev.verdict, 'ng')
})

test('evaluate: 見本の経路では脚を外せば全区間を通るので判定は「legs」', () => {
  const ev = HK.evaluate(HK.DEFAULT)
  assert.deepEqual(ev.base.map((r) => r.ok), [true, true, false])
  assert.deepEqual(ev.legs.map((r) => r.ok), [true, true, true])
  assert.equal(ev.verdict, 'legs')
  assert.equal(ev.use, ev.legs)
})

test('evaluate: 荷物の寸法が0なら noitem、有効な区間がなければ noseg、無効な区間は na として判定から外す', () => {
  assert.equal(HK.evaluate({ ...HK.DEFAULT, W: 0 }).verdict, 'noitem')
  assert.equal(HK.evaluate({ ...HK.DEFAULT, segs: [] }).verdict, 'noseg')
  assert.equal(HK.evaluate({ ...HK.DEFAULT, segs: [{ k: 'open', w: 0, h: 0 }] }).verdict, 'noseg')
  const ev = HK.evaluate({ ...HK.DEFAULT, legs: false, segs: [{ k: 'open', w: 120, h: 200 }, { k: 'corner', a: 0, b: 90, h: 240 }] })
  assert.equal(ev.base[1].invalid, true)
  assert.equal(HK.grade(ev.base[1]), 'na')
  assert.equal(ev.verdict, 'ok')
})

test('sanitize: 壊れた保存データは既定値に寄せ、範囲外・不明な値を安全な形にする', () => {
  assert.deepEqual(HK.sanitize(null), HK.DEFAULT)
  assert.deepEqual(HK.sanitize([1, 2]), HK.DEFAULT)
  assert.deepEqual(HK.sanitize('text'), HK.DEFAULT)
  const st = HK.sanitize({
    type: 'x', W: -5, D: 'abc', H: '70', legs: 'yes', m: 100,
    segs: [null, { k: 'open', w: '80', h: -1, name: 'x'.repeat(40) }, { k: 'stairs' }, { k: 'corner', a: 90 }]
  })
  assert.equal(st.type, 'free')
  assert.equal(st.W, 180) // 負の値は既定値
  assert.equal(st.D, 85) // 数値でなければ既定値
  assert.equal(st.H, 70) // 数値の文字列は数値に
  assert.equal(st.legs, true) // 真偽値でなければ既定値
  assert.equal(st.m, 30) // 片側の余裕は 30cm まで
  assert.deepEqual(st.segs, [
    { k: 'open', name: 'x'.repeat(30), w: 80, h: 0 },
    { k: 'corner', name: '曲がり角', a: 90, b: 0, h: 0 }
  ])
  // 区間は 20 個まで
  const many = HK.sanitize({ segs: Array.from({ length: 25 }, () => ({ k: 'open', w: 80, h: 200 })) })
  assert.equal(many.segs.length, 20)
})

test('sanitize: 返した値を書き換えても既定値 (DEFAULT) は変わらない', () => {
  const st = HK.sanitize(null)
  st.segs[0].w = 1
  assert.equal(HK.DEFAULT.segs[0].w, 90)
})
