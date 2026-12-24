// 遊びの決まり (assets/rules.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const R = createRequire(import.meta.url)('../assets/rules.js')

test('6 人そろっていて、名前・色・体力・技を持つ', () => {
  assert.deepEqual(R.ORDER, ['a', 'b', 'c', 'd', 'e', 'f'])
  const names = new Set()
  const kinds = new Set()
  for (const id of R.ORDER) {
    const c = R.CHARS[id]
    assert.match(c.name, /^[ァ-ヶー]+$/, id)
    assert.match(c.color, /^#[0-9a-f]{6}$/)
    assert.ok(c.hp >= 5 && c.hp <= 9)
    assert.ok(c.dash >= 120 && c.reach >= 90)
    assert.ok(c.skill.name && c.skill.text)
    names.add(c.name)
    kinds.add(c.skill.kind)
  }
  assert.equal(names.size, 6, '名前が重ならない')
  assert.equal(kinds.size, 6, '技は 6 人とも違う')
})

test('シートに書かれた名前は使わない', () => {
  const all = JSON.stringify(R.CHARS)
  for (const w of ['澪', '鈴', '凛', 'りあ', 'さくら', '蒼宮', '橋迫', '宙音', '天宮']) assert.ok(!all.includes(w), w)
})

test('指が一定の長さ動けばスワイプ。長いほうの向きにし、縦をやや優先する', () => {
  assert.equal(R.classifySwipe(10, 5), null)
  assert.equal(R.classifySwipe(40, 0), 'right')
  assert.equal(R.classifySwipe(-40, 10), 'left')
  assert.equal(R.classifySwipe(0, -40), 'up')
  assert.equal(R.classifySwipe(5, 40), 'down')
  assert.equal(R.classifySwipe(30, -28), 'up', '斜め上は上')
  assert.equal(R.classifySwipe(40, -20), 'right')
})

test('動かさずに短く離せばタップ、長く置いたら（長押しは置いている間に出るので）何もしない', () => {
  assert.equal(R.classifyRelease(3, 0.1), 'tap')
  assert.equal(R.classifyRelease(3, R.HOLD + 0.1), null)
  assert.equal(R.classifyRelease(R.SWIPE + 1, 0.1), null)
})

test('連続攻撃は間をあけずにタップすると 3 段まで進み、間があくと 1 段目に戻る', () => {
  assert.equal(R.nextComboStep(-1, 0), 0)
  assert.equal(R.nextComboStep(0, 0.1), 1)
  assert.equal(R.nextComboStep(1, 0.1), 2)
  assert.equal(R.nextComboStep(2, 0.1), 0, '3 段目のあとは 1 段目')
  assert.equal(R.nextComboStep(0, R.COMBO_GAP + 0.01), 0)
})

test('攻撃の強さ: 3 段目は強く、会心は倍。クレハの 3 段目はさらに強い', () => {
  assert.equal(R.attackDamage('a', 0, false), 1)
  assert.equal(R.attackDamage('a', 2, false), 2)
  assert.equal(R.attackDamage('a', 0, true), 2)
  assert.ok(R.attackDamage('e', 2, false) > R.attackDamage('a', 2, false) * 1.4)
  assert.ok(R.attackDamage('c', 0, false) > R.attackDamage('a', 0, false))
})

test('攻撃は向いている側の、足もとから頭の少し上までに当たる', () => {
  const h = 200
  assert.ok(R.inAttackRange(100, 500, 1, 110, h, 180, 420, 20))
  assert.ok(!R.inAttackRange(100, 500, -1, 110, h, 180, 420, 20), '後ろには当たらない')
  assert.ok(!R.inAttackRange(100, 500, 1, 110, h, 260, 420, 20), '遠すぎる')
  assert.ok(!R.inAttackRange(100, 500, 1, 110, h, 160, 200, 20), '高すぎる')
  assert.ok(R.inAttackRange(100, 500, 1, 110, h, 90, 480, 20), '体に重なっていれば少し後ろでも当たる')
})

test('見切りは下スワイプの直後だけ。その後もよけている間は当たらない', () => {
  assert.equal(R.dodgeResult(0.05), 'perfect')
  assert.equal(R.dodgeResult(R.PERFECT), 'perfect')
  assert.equal(R.dodgeResult(R.PERFECT + 0.05), 'safe')
  assert.equal(R.dodgeResult(R.DODGE + 0.01), 'none')
  assert.equal(R.dodgeResult(-1), 'none')
  assert.ok(R.gaugeGain('d', 'perfect') > R.gaugeGain('a', 'perfect'), 'モカは見切りでゲージが多くたまる')
})

test('戦いは 6 回で、最後はざわめきの主だけ。出てくる時刻は順に並ぶ', () => {
  assert.equal(R.BATTLES.length, 6)
  assert.deepEqual(R.BATTLES[5].list.map((s) => s[1]), ['boss'])
  for (const b of R.BATTLES) {
    assert.ok(b.par > 0 && b.name)
    for (let i = 1; i < b.list.length; i++) assert.ok(b.list[i][0] >= b.list[i - 1][0], b.name)
    for (const [, type, side] of b.list) {
      assert.ok(R.ENEMY[type], type)
      assert.ok(side === 1 || side === -1)
    }
  }
})

test('敵は時刻が来た順に出し、同時に出ている数の上限を守る', () => {
  const list = [[0, 'puff', 1], [1, 'hop', 1], [1, 'puff', -1], [5, 'dive', 1]]
  assert.deepEqual(R.dueSpawns(list, 0, 0.5, 0), [0])
  assert.deepEqual(R.dueSpawns(list, 1, 2, 0), [1, 2])
  assert.deepEqual(R.dueSpawns(list, 1, 2, R.MAX_ALIVE - 1), [1])
  assert.deepEqual(R.dueSpawns(list, 1, 2, R.MAX_ALIVE), [])
  assert.deepEqual(R.dueSpawns(list, 3, 4, 0), [])
})

test('点数: 連続が長いほど 1 回の点が増え、早く無傷でクリアするとボーナス', () => {
  assert.equal(R.hitScore(0), 10)
  assert.ok(R.hitScore(20) > R.hitScore(4))
  assert.equal(R.hitScore(1000), 100, '上限がある')
  assert.equal(R.clearBonus(30, 20, true), 200)
  assert.equal(R.clearBonus(30, 20, false), 700)
  assert.equal(R.clearBonus(30, 50, true), 0)
})

test('評価: 点が高いほど上で、クリアできなかったときは B まで', () => {
  assert.equal(R.rankOf(30000, true), 'S')
  assert.equal(R.rankOf(20000, true), 'A')
  assert.equal(R.rankOf(12000, true), 'B')
  assert.equal(R.rankOf(100, true), 'C')
  assert.equal(R.rankOf(30000, false), 'B')
  assert.equal(R.rankOf(100, false), 'C')
})

test('保存: 壊れた値や知らない形は捨てて既定値に戻し、正しい値だけを残す', () => {
  for (const t of [null, '', '{', '[]', '"x"', '{"v":2}', '5']) assert.deepEqual(R.parseSave(t), R.defaultSave(), String(t))
  const s = R.parseSave(JSON.stringify({ v: 1, muted: true, lastChar: 'e', best: { a: 1234.7, b: -5, c: 'x', z: 9, d: 1e9 } }))
  assert.equal(s.muted, true)
  assert.equal(s.lastChar, 'e')
  assert.deepEqual(s.best, { a: 1234 })
  assert.equal(R.parseSave(JSON.stringify({ v: 1, lastChar: 'z' })).lastChar, 'a')
})
