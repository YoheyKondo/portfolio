// 遊びの決まり (assets/rules.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const R = createRequire(import.meta.url)('../assets/rules.js')
const body = (o) => ({ x: 100, y: 230, w: 18, h: 58, vx: 0, vy: 0, onGround: false, ...o })
const ground = { x: 0, y: 230, w: 400, h: 40 }

test('連続攻撃は 1 → 2 → 3 → 1 と進み、間があくと 1 段目に戻る', () => {
  assert.equal(R.nextCombo(0, 0), 1)
  assert.equal(R.nextCombo(1, 0), 2)
  assert.equal(R.nextCombo(2, R.ATTACK.chain), 3)
  assert.equal(R.nextCombo(3, 0), 1)
  assert.equal(R.nextCombo(2, R.ATTACK.chain + 1), 1)
})

test('通常攻撃は向いている側に出て、ミナモはほかの子より遠くまで届く', () => {
  const right = R.attackBox('kohaku', 1, 100, 230, 1)
  const left = R.attackBox('kohaku', 1, 100, 230, -1)
  assert.ok(right.x > 100 && left.x + left.w < 100)
  const far = R.attackBox('minamo', 1, 100, 230, 1)
  for (const id of R.ORDER) if (id !== 'minamo') assert.ok(far.w > R.attackBox(id, 1, 100, 230, 1).w, id)
  assert.ok(R.attackDamage('kohaku', 3) > R.attackDamage('kohaku', 1))
})

test('落ちてきた体は地面の上に止まり、地面に乗る', () => {
  const b = body({ y: 226, vy: 6 })
  R.moveBody(b, [ground], false)
  assert.equal(b.y, 230)
  assert.equal(b.vy, 0)
  assert.equal(b.onGround, true)
})

test('下から抜けられる足場は、下からは通り抜け、上からは乗れ、▼ と跳ぶで降りられる', () => {
  const plat = { x: 50, y: 170, w: 100, h: 10, oneway: true }
  const up = body({ y: 185, vy: -8 })
  R.moveBody(up, [plat], false)
  assert.equal(up.y, 177)
  const down = body({ y: 168, vy: 4 })
  R.moveBody(down, [plat], false)
  assert.equal(down.y, 170)
  assert.equal(down.onGround, true)
  const drop = body({ y: 168, vy: 4 })
  R.moveBody(drop, [plat], true)
  assert.equal(drop.onGround, false)
})

test('台の横からは入れず、台の下にぶつかると止まる', () => {
  const step = { x: 120, y: 190, w: 60, h: 80 }
  const b = body({ x: 105, y: 230, vx: 8 })
  R.moveBody(b, [ground, step], false)
  assert.equal(b.x, 120 - 9)
  const roof = { x: 50, y: 100, w: 100, h: 20 }
  const j = body({ y: 182, vy: -6 })
  R.moveBody(j, [roof], false)
  assert.equal(j.y - j.h, 120)
  assert.equal(j.vy, 0)
})

test('ゲージは 0 から上限の間に収まる', () => {
  assert.equal(R.gainGauge(R.GAUGE_MAX - 2, 'note'), R.GAUGE_MAX)
  assert.equal(R.gainGauge(10, 'kill'), 10 + R.GAIN.kill)
  assert.equal(R.gainGauge(10, 'nothing'), 10)
  assert.ok(R.SKILL_COST < R.GAUGE_MAX)
})

test('表情は、倒れた・被弾・技・喜び・体力が少ない の順に優先する', () => {
  const s = { down: false, hurt: 0, skill: 0, joy: 0, hp: 5 }
  assert.equal(R.pickFace(s), R.FACE.normal)
  assert.equal(R.pickFace({ ...s, hp: 2 }), R.FACE.troubled)
  assert.equal(R.pickFace({ ...s, joy: 5, hp: 2 }), R.FACE.smile)
  assert.equal(R.pickFace({ ...s, skill: 5, joy: 5 }), R.FACE.serious)
  assert.equal(R.pickFace({ ...s, hurt: 5, skill: 5 }), R.FACE.surprise)
  assert.equal(R.pickFace({ ...s, down: true, hurt: 5 }), R.FACE.troubled)
})

test('壊れた保存値は捨てて既定値に戻し、正しい値だけを読む', () => {
  for (const raw of [null, '', '{', '[]', '5', 'null', '{"lead":3}']) assert.deepEqual(R.loadSave(raw, 4), R.defaultSave(), String(raw))
  const s = R.loadSave(JSON.stringify({ lead: 'zakuro', reached: { zakuro: 2, sango: 9, kohaku: -1, x: 1 }, cleared: ['minamo', 'nobody'], best: 1234.5, mute: true }), 4)
  assert.equal(s.lead, 'zakuro')
  assert.deepEqual(s.reached, { zakuro: 2 })
  assert.deepEqual(s.cleared, ['minamo'])
  assert.equal(s.best, 1234)
  assert.equal(s.mute, true)
})

test('4 人とも性能と技の説明がそろい、名前はシートの名前を使っていない', () => {
  assert.deepEqual(R.ORDER.slice().sort(), Object.keys(R.CHARS).sort())
  const sheetNames = ['凛', '橋迫', 'さくら', '天宮', '澪', '蒼宮', 'リン', 'サクラ', 'ミオ']
  for (const id of R.ORDER) {
    const c = R.CHARS[id]
    for (const k of ['name', 'tag', 'text', 'skillName', 'skillText', 'trait']) assert.ok(typeof c[k] === 'string' && c[k].length > 0, `${id}.${k}`)
    for (const n of sheetNames) assert.ok(!c.name.includes(n), `${id} の名前`)
    assert.ok(c.run > 0 && c.jump > 0 && c.jumps >= 1)
  }
  assert.equal(R.CHARS.zakuro.jumps, 2)
  assert.equal(R.CHARS.sango.float, true)
})

test('決まった乱数は、同じ種から同じ並びを返す', () => {
  const a = R.rng(5)
  const b = R.rng(5)
  for (let i = 0; i < 5; i++) {
    const v = a()
    assert.equal(v, b())
    assert.ok(v >= 0 && v < 1)
  }
})

test('通常攻撃は、地面にいる背の低い敵（高さ 28 点のノイズ）にも、胸の高さの敵にも当たる', () => {
  const noise = { x: 130, y: 202, w: 22, h: 28 }
  const tall = { x: 130, y: 172, w: 30, h: 40 }
  for (const step of [1, 2, 3]) {
    const box = R.attackBox('kohaku', step, 110, 230, 1)
    assert.ok(R.overlap(box, noise), `${step} 段目とノイズ`)
    assert.ok(R.overlap(box, tall), `${step} 段目と高い敵`)
  }
})
