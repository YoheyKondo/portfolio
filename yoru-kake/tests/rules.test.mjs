// 遊びの決まり (assets/rules.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const R = createRequire(import.meta.url)('../assets/rules.js')

test('通常攻撃は 4 段で、最後の段（コンボフィニッシュ）がいちばん強い', () => {
  assert.equal(R.COMBO.length, 4)
  assert.deepEqual(R.COMBO.map((c) => c.frame), ['atk1', 'atk2', 'atk3', 'fin'])
  const fin = R.COMBO[3]
  for (const c of R.COMBO.slice(0, 3)) assert.ok(fin.dmg > c.dmg && fin.reach > c.reach)
  for (const c of R.COMBO) assert.ok(c.act[0] < c.act[1] && c.act[1] <= c.dur, c.frame)
})

test('攻撃を押すと、受付の間なら次の段、早すぎれば持ち越し、遅すぎれば 1 段目に戻る', () => {
  assert.equal(R.nextCombo(-1, 0), 0)
  assert.equal(R.nextCombo(0, R.COMBO[0].next - 1), -1)
  assert.equal(R.nextCombo(0, R.COMBO[0].next), 1)
  assert.equal(R.nextCombo(2, R.COMBO[2].dur), 3)
  assert.equal(R.nextCombo(1, R.COMBO[1].dur + R.COMBO_GRACE + 1), 0)
  assert.equal(R.nextCombo(3, 5), -1, 'フィニッシュの途中では出せない')
  assert.equal(R.nextCombo(3, R.COMBO[3].dur), 0, 'フィニッシュの後は 1 段目から')
})

test('ゲージは種類ごとに増え、0 から最大までに収まる', () => {
  assert.equal(R.addGauge(0, 'hit'), R.GAUGE.hit)
  assert.equal(R.addGauge(R.GAUGE_MAX - 1, 'kill'), R.GAUGE_MAX)
  assert.equal(R.addGauge(NaN, 'hurt'), R.GAUGE.hurt)
  assert.equal(R.addGauge(10, 'nothing'), 10)
})

test('立ち絵の表情: 倒れた > 被弾 > 技 > 撃破・取得 > 体力が少ない > 操作なし > 通常', () => {
  const base = { hp: 5, maxHp: 5, down: false, hurtT: 0, skillT: 0, joyT: 0, joyKind: 'smile', idleT: 0 }
  assert.equal(R.pickFace(base), 'normal')
  assert.equal(R.pickFace({ ...base, idleT: 300 }), 'think')
  assert.equal(R.pickFace({ ...base, hp: 2, idleT: 300 }), 'trouble')
  assert.equal(R.pickFace({ ...base, hp: 2, joyT: 10 }), 'smile')
  assert.equal(R.pickFace({ ...base, joyT: 10, joyKind: 'wink' }), 'wink')
  assert.equal(R.pickFace({ ...base, joyT: 10, skillT: 5 }), 'fired')
  assert.equal(R.pickFace({ ...base, skillT: 5, hurtT: 5 }), 'surprise')
  assert.equal(R.pickFace({ ...base, hurtT: 5, down: true }), 'cry')
})

test('表情の名前は、立ち絵の画像に並べた 8 種のどれか', () => {
  const H = createRequire(import.meta.url)('../assets/heroes.js')
  for (const f of ['normal', 'smile', 'surprise', 'fired', 'think', 'trouble', 'cry', 'wink']) assert.ok(H.TALK.includes(f), f)
  assert.equal(H.TALK.length, 8)
})

test('歩きは待機・歩き・走りのこまを順に回し、跳ぶこまは上昇・頂点・下降の 3 つ', () => {
  assert.deepEqual([0, 10, 20, 30, 40].map(R.walkFrame), ['idleB', 'walk', 'run', 'walk', 'idleB'])
  assert.equal(R.walkFrame(-5), 'idleB')
  assert.equal(R.jumpFrame(-6), 'jumpUp')
  assert.equal(R.jumpFrame(0), 'jumpTop')
  assert.equal(R.jumpFrame(5), 'jumpDown')
})

test('保存が壊れていても既定値に戻し、知らないキャラ名はツバキにする', () => {
  const def = { best: 0, reached: 0, cleared: false, muted: false, hero: 'tsubaki' }
  for (const t of [null, '', '{', '[]', '5', 'null', '"x"']) assert.deepEqual(R.parseSave(t, 3), def, String(t))
  assert.deepEqual(R.parseSave(JSON.stringify({ best: 12.7, reached: 2, cleared: true, muted: true, hero: 'yuki' }), 3),
    { best: 12, reached: 2, cleared: true, muted: true, hero: 'yuki' })
  const bad = R.parseSave(JSON.stringify({ best: -1, reached: 3, cleared: 'yes', hero: 'x' }), 3)
  assert.deepEqual(bad, def)
})

test('攻撃の当たりは、向いている側に伸びる', () => {
  const p = { x: 100, y: 50, w: 16, h: 44, facing: 1 }
  const r = R.hitBox(p, 30)
  assert.ok(r.x >= p.x + p.w - 4 && r.w === 30)
  const l = R.hitBox({ ...p, facing: -1 }, 30)
  assert.ok(l.x + l.w <= p.x + 4)
  assert.ok(R.overlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 }))
  assert.ok(!R.overlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 }))
})

test('2 人とも技を 3 つずつ持ち、絵のこまはシートの「スキル例」のどれか', () => {
  for (const id of ['tsubaki', 'yuki']) {
    const h = R.HEROES[id]
    assert.deepEqual(Object.keys(h.skills), ['skill', 'move', 'special'])
    const frames = Object.values(h.skills).map((s) => s.frame).sort()
    assert.deepEqual(frames, ['sk1', 'sk2', 'sk3'], id)
    assert.equal(R.PARTNER[R.PARTNER[id]], id)
  }
})
