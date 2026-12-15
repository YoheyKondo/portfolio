// イタジカンの計算ロジック (assets/calc.js) のテスト。npm test (node --test) か node --test 'itajikan/tests/*.test.mjs' で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ITJ = require('../assets/calc.js')

// 参加者 1人分の入力
const person = (n, a, l, d = true, k = 10) => ({ n, a, l, d, k })
// 18:00〜20:00 の会、3人とも最初から最後まで居て全員飲む
const BASE = { title: 'テスト', total: 1000, st: '18:00', en: '20:00', base: 0, soft: 70, unit: 100, mode: 'even', dir: 'round', org: 0 }
const THREE = [person('a', '18:00', '20:00'), person('b', '18:00', '20:00'), person('c', '18:00', '20:00')]
const amounts = (x) => x.rows.map((r) => r.amt)

test('toM・windowOf・hm: 時刻を分にし、終了が開始より前なら日付をまたいだ会とみなす', () => {
  assert.equal(ITJ.toM('18:30'), 1110)
  assert.equal(ITJ.toM(' 9:05 '), 545)
  for (const bad of ['24:00', '18:60', '1830', '', null]) assert.equal(ITJ.toM(bad), null)
  assert.deepEqual(ITJ.windowOf('22:00', '02:00'), { s: 1320, e: 1560, dur: 240 })
  assert.equal(ITJ.windowOf('10:00', '10:00'), null)
  assert.equal(ITJ.hm(150), '2時間30分')
  assert.equal(ITJ.hm(45), '45分')
  assert.equal(ITJ.hm(0), '0分')
})

test('compute: 見本の入力では、均等割合20%・飲まない人7割・居た時間で按分した額になる', () => {
  // 30000円のうち 6000円を6人で均等 (1000円ずつ)、残り 24000円を「居た分 × 飲む割合」で按分
  // 重み：150分×100 が4人、150分×70 (Bさん) が1人、90分×100 が2人 → 合計 73500
  const x = ITJ.compute({ ...ITJ.defaults(), mode: 'even' })
  assert.equal(x.ok, true)
  const raw = x.rows.map((r) => r.raw)
  assert.ok(Math.abs(raw[0] - (1000 + 24000 * 15000 / 73500)) < 0.01)
  assert.ok(Math.abs(raw[2] - (1000 + 24000 * 10500 / 73500)) < 0.01)
  assert.ok(Math.abs(raw[3] - (1000 + 24000 * 9000 / 73500)) < 0.01)
  assert.deepEqual(x.rows.map((r) => r.stay), [150, 150, 150, 90, 90, 150])
})

test('compute (1円単位): 全員を切り捨ててから、端数の大きい人から1円ずつ足し、合計は会計とぴったり同じ', () => {
  const x = ITJ.compute({ ...ITJ.defaults(), mode: 'even' })
  // 切り捨て後 29995円。端数 .959 の3人と .776 の2人に1円ずつ
  assert.deepEqual(amounts(x), [5898, 5898, 4428, 3939, 3939, 5898])
  assert.equal(x.sum, 30000)
  assert.equal(x.surplus, 0)
  // 割り切れない 1000円 ÷ 3人は、端数が同じなら先の人から 1円多く
  assert.deepEqual(amounts(ITJ.compute({ ...BASE, P: THREE })), [334, 333, 333])
})

test('compute (幹事が持つ): 幹事以外を丸め単位に丸め、幹事が残りを払うので合計は会計とぴったり同じ', () => {
  const expected = {
    round: [6000, 5900, 4400, 3900, 3900, 5900],
    ceil: [5700, 5900, 4500, 4000, 4000, 5900],
    floor: [6200, 5800, 4400, 3900, 3900, 5800]
  }
  for (const dir of ITJ.DIRS) {
    const x = ITJ.compute({ ...ITJ.defaults(), mode: 'kanji', dir })
    assert.deepEqual(amounts(x), expected[dir], dir)
    assert.equal(x.sum, 30000, dir)
    // 幹事以外は 100円単位
    assert.ok(x.rows.filter((r) => !r.org).every((r) => r.amt % 100 === 0), dir)
  }
  // 端数調整は「実際に払う額 − 按分した額」(四捨五入)
  const x = ITJ.compute({ ...BASE, mode: 'kanji', P: THREE })
  assert.deepEqual(amounts(x), [400, 300, 300])
  assert.equal(x.rows[0].adj, 67)
})

test('compute (幹事が持つ): 切り上げると幹事がマイナスになるときは、ほかの人を切り捨てに切り替えて警告する', () => {
  const x = ITJ.compute({ ...BASE, mode: 'kanji', dir: 'ceil', unit: 1000, P: THREE })
  assert.deepEqual(amounts(x), [1000, 0, 0])
  assert.equal(x.sum, 1000)
  assert.ok(x.warns.some((w) => w.includes('切り捨て')))
})

test('compute (切り上げて預かる): 全員を丸め単位に切り上げ、合計 = 会計 + 余り', () => {
  const x = ITJ.compute({ ...ITJ.defaults(), mode: 'pool', unit: 100 })
  assert.deepEqual(amounts(x), [5900, 5900, 4500, 4000, 4000, 5900])
  assert.equal(x.surplus, 200)
  assert.equal(x.sum, x.total + x.surplus)
  // ちょうど割り切れれば余りは出ない
  const even = ITJ.compute({ ...BASE, total: 900, mode: 'pool', P: THREE })
  assert.deepEqual(amounts(even), [300, 300, 300])
  assert.equal(even.surplus, 0)
})

test('compute: どの丸め方・単位でも、幹事が持つ・1円単位なら合計は会計と一致し、預かるなら余りは 0 以上', () => {
  // 割り切れにくい額と、時間・飲む/飲まない・傾斜がばらばらな参加者
  const P = [
    person('幹事', '18:00', '20:00', true, 12),
    person('a', '18:20', '20:00', false, 10),
    person('b', '18:00', '19:10', true, 8),
    person('c', '19:45', '20:00', true, 15),
    person('d', '18:00', '20:00', false, 5),
    person('e', '18:05', '19:55', true, 20),
    person('f', '18:00', '20:00', true, 10)
  ]
  for (const total of [1, 999, 12345, 98765]) {
    for (const unit of ITJ.UNITS) {
      for (const dir of ITJ.DIRS) {
        for (const base of [0, 30, 100]) {
          const input = { ...BASE, total, unit, dir, base, P }
          const kanji = ITJ.compute({ ...input, mode: 'kanji' })
          assert.equal(kanji.sum, total, `kanji ${total} ${unit} ${dir} ${base}`)
          assert.ok(kanji.rows.every((r) => r.amt >= 0))
          assert.equal(ITJ.compute({ ...input, mode: 'even' }).sum, total)
          const pool = ITJ.compute({ ...input, mode: 'pool' })
          assert.ok(pool.surplus >= 0)
          assert.equal(pool.sum, total + pool.surplus)
          assert.ok(pool.rows.every((r) => r.amt % unit === 0))
        }
      }
    }
  }
})

test('compute: 傾斜は比で効き、日付をまたぐ会でも居た時間で按分する', () => {
  // 全額を均等 (base 100) にして、傾斜 ×2.0 と ×1.0 → 2:1
  const tilt = ITJ.compute({ ...BASE, total: 3000, base: 100, P: [person('a', '18:00', '20:00', true, 20), person('b', '18:00', '20:00', true, 10)] })
  assert.deepEqual(amounts(tilt), [2000, 1000])
  // 23:00〜01:00 の会で、0:00 に来た人は 60分
  const late = ITJ.compute({ ...BASE, total: 6000, st: '23:00', en: '01:00', P: [person('a', '23:00', '01:00'), person('b', '00:00', '01:00')] })
  assert.deepEqual(late.w, { s: 1380, e: 1500, dur: 120 })
  assert.deepEqual(late.rows.map((r) => r.stay), [120, 60])
  assert.deepEqual(amounts(late), [4000, 2000])
})

test('compute: 全員の居た時間が0分なら傾斜だけで分け、帰った時刻が来た時刻より前の人は警告する', () => {
  const zero = ITJ.compute({ ...BASE, P: [person('a', '18:00', '18:00'), person('b', '19:00', '19:00')] })
  assert.deepEqual(amounts(zero), [500, 500])
  assert.ok(zero.warns.some((w) => w.includes('全員の居た時間が0分')))
  const inv = ITJ.compute({ ...BASE, P: [person('a', '18:00', '20:00'), person('b', '19:30', '19:00')] })
  assert.equal(inv.rows[1].inv, true)
  assert.equal(inv.rows[1].stay, 0)
  assert.deepEqual(amounts(inv), [1000, 0])
  assert.ok(inv.warns.some((w) => w.includes('「b」の「帰った」が「来た」より前')))
})

test('compute: 会計が0円や開始と終了が同じ時刻のときは計算せず、エラーを返す', () => {
  const noTotal = ITJ.compute({ ...BASE, total: 0, P: THREE })
  assert.equal(noTotal.ok, false)
  assert.deepEqual(noTotal.errs, ['会計の合計を1円以上で入れてください。'])
  const sameTime = ITJ.compute({ ...BASE, en: '18:00', P: THREE })
  assert.equal(sameTime.ok, false)
  assert.ok(sameTime.errs[0].includes('開始と終了'))
})

test('normState: 壊れた保存値や範囲外の値は、既定値と選べる値に寄せる', () => {
  assert.deepEqual(ITJ.normState(null), ITJ.defaults())
  const s = ITJ.normState({
    total: -5, unit: 7, mode: 'x', dir: 'y', base: 15, soft: 100, org: 9,
    P: [null, { n: 'x'.repeat(30), a: 'bad', l: '21:00', k: 3 }]
  })
  assert.equal(s.total, 0)
  assert.equal(s.unit, 100) // 選択肢にない単位は既定値
  assert.equal(s.mode, 'kanji')
  assert.equal(s.dir, 'round')
  assert.equal(s.base, 20)
  assert.equal(s.soft, 100)
  assert.equal(s.org, 0) // 参加者の範囲外の幹事は先頭に
  assert.deepEqual(s.P, [{ n: 'x'.repeat(20), a: '18:30', l: '21:00', d: true, k: 10 }])
  assert.equal(ITJ.normState({ total: 1e12 }).total, 99999999)
  assert.equal(ITJ.normState({ total: '1234.9' }).total, 1234)
  assert.equal(ITJ.normState({ P: Array.from({ length: 70 }, () => ({})) }).P.length, ITJ.MAX_PEOPLE)
})

test('shareText・remindText: 貼り付け用の文章に各人の額と理由を載せ、催促には幹事と集金済みの人を含めない', () => {
  const x = ITJ.compute(ITJ.defaults())
  const text = ITJ.shareText(x).split('\n')
  assert.equal(text[0], '【飲み会の会費】18:30〜21:00')
  assert.equal(text[1], '会計 30,000円／6人')
  assert.ok(text.includes('・幹事：6,000円（2時間30分・端数調整+102円）'))
  assert.ok(text.includes('・Bさん：4,400円（2時間30分・飲まない）'))
  const remind = ITJ.remindText(x, [false, true, false, true, true, true])
  assert.equal(remind, '【飲み会の会費・まだの方】\n・Bさん：4,400円\n幹事まで、都合のよいときにお願いします。')
  assert.equal(ITJ.remindText(x, [false, true, true, true, true, true]), '')
})
