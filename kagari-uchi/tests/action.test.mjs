import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const D = require('../assets/action.js')
const A = require('../assets/art.js')
const R = require('../assets/rules.js')

test('銀羽リノを再選択でき、24 発を素早く装填し、中速で連射する', () => {
  const id = 'ginba_rino'
  const h = R.HEROES[id]
  assert.equal(R.normalizeSave(JSON.stringify({ hero: id })).hero, id)
  assert.equal(h.mag, 24)
  assert.equal(h.reload, 0.55)
  assert.ok(h.reload < R.HEROES.momiji.reload && h.reload < R.HEROES.rin.reload)
  assert.equal(D.fire(id, true).damage, 2)
  assert.ok(D.fire('momiji').interval < D.fire(id).interval && D.fire(id).interval < D.fire('rin').interval)
  assert.equal(h.burst, 'rapid')
  assert.equal(h.burstTime, 4)
  assert.ok(D.fire(id, false, true).interval < D.fire(id).interval)
})

test('表示幅と余白にかかわらず同じ場所を狙う', () => {
  for (const width of [375, 1280]) {
    const height = width * 9 / 16
    assert.deepEqual(D.position({ left: 10, top: 30, width, height }, 10 + width / 2, 30 + height / 2), [240, 135])
  }
})

test('照準内の最寄りの敵を選び、倒した敵と範囲外は狙わない', () => {
  const a = { x: 320, y: 160, alive: true, kind: 'kiri', scale: 1 }
  const b = { ...a, x: 330 }
  const aim = (x) => D.aim([a, b], [x, 143], A.enemyTop, 20)
  assert.equal(aim(327).enemy, b)
  assert.equal(aim(327).precise, true)
  b.alive = false
  assert.equal(aim(335).enemy, a)
  assert.equal(aim(335).precise, false)
  assert.equal(aim(345), null)
})

test('モミジの連射とリンの会心、各難しさの耐久値', () => {
  assert.ok(D.fire('momiji', false, true).interval < D.fire('momiji').interval)
  assert.ok(D.fire('momiji').interval < D.fire('rin').interval)
  assert.equal(D.fire('rin', true).damage, 2 * D.fire('rin', false).damage)
  for (const kind of Object.keys(R.ENEMIES)) {
    assert.ok(D.health(kind, 'easy') > 0)
    assert.ok(D.health(kind, 'easy') < D.health(kind, 'normal'))
    assert.ok(D.health(kind, 'normal') < D.health(kind, 'hard'))
  }
})

test('コハクの灯火銃は24発。連射時も威力は2で、会心は出ない', () => {
  const h = R.HEROES.kohaku
  assert.deepEqual([h.mag, h.reload, h.burst, h.burstTime], [24, 0.9, 'rapid', 5])
  assert.deepEqual(D.fire(h.id, true, false), { damage: 2, crit: false, interval: 0.24 })
  assert.equal(D.fire(h.id, false, true).interval, 0.24 * 0.6)
  assert.equal(R.keyScore(h.id, 0, true), R.keyScore(h.id, 0, false) * 2)
})

test('射撃は命中率と被弾で評価する', () => {
  assert.equal(D.rank({ cleared: false }), '－')
  assert.equal(D.rank({ cleared: true, keys: 10, misses: 0, hpLost: 0 }), 'S')
  assert.equal(D.rank({ cleared: true, keys: 0, misses: 0, hpLost: 5 }), 'C')
})
