// キキワケ号のクイズ (assets/quiz.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Q = require('../assets/quiz.js')
const V = require('../assets/vehicles.js')

test('同じ種の乱数は同じ並びになり、値は0以上1未満', () => {
  const a = Q.seeded(42), b = Q.seeded(42)
  for (let i = 0; i < 100; i++) {
    const x = a()
    assert.equal(x, b())
    assert.ok(x >= 0 && x < 1)
  }
})

test('shuffle は元の配列を変えず、同じ要素を並べ替える', () => {
  const src = [1, 2, 3, 4, 5]
  const out = Q.shuffle(src, Q.seeded(1))
  assert.deepEqual(src, [1, 2, 3, 4, 5])
  assert.deepEqual([...out].sort(), src)
})

test('1回は10問で、正解の乗り物は回の中で重ならない', () => {
  for (let seed = 0; seed < 50; seed++) {
    const r = Q.makeRound(V.VEHICLES, 'mix', Q.seeded(seed))
    assert.equal(r.length, Q.COUNT)
    assert.equal(new Set(r.map((q) => q.answer)).size, r.length)
  }
})

test('どの問題も選択肢は4つで重ならず、正解が1つだけ入っている', () => {
  for (let seed = 0; seed < 50; seed++) {
    for (const q of Q.makeRound(V.VEHICLES, 'mix', Q.seeded(seed))) {
      assert.equal(q.options.length, 4)
      assert.equal(new Set(q.options).size, 4)
      assert.equal(q.options.filter((o) => o === q.answer).length, 1)
      for (const o of q.options) assert.ok(V.byId(o), o)
    }
  }
})

test('選択肢には、正解と同じ仲間の乗り物が1つ以上まざる', () => {
  for (let seed = 0; seed < 30; seed++) {
    for (const q of Q.makeRound(V.VEHICLES, 'sound', Q.seeded(seed), 10, RULES)) {
      const g = V.byId(q.answer).group
      const same = q.options.filter((o) => o !== q.answer && V.byId(o).group === g)
      assert.ok(same.length >= 1)
    }
  }
})

test('正解の位置はかたよらず、4つのどの位置にも来る', () => {
  const pos = [0, 0, 0, 0]
  for (let seed = 0; seed < 100; seed++) {
    for (const q of Q.makeRound(V.VEHICLES, 'mix', Q.seeded(seed))) pos[q.options.indexOf(q.answer)]++
  }
  for (const n of pos) assert.ok(n > 150, `位置ごとの回数 ${pos}`)
})

test('まぜこぜでは、音・絵・使われ方の問題がほぼ同じ数ずつ出る', () => {
  const r = Q.makeRound(V.VEHICLES, 'mix', Q.seeded(7))
  const n = { sound: 0, picture: 0, usage: 0 }
  for (const q of r) n[q.kind]++
  assert.deepEqual(Object.values(n).sort(), [3, 3, 4])
})

test('「音だけ」などのモードでは、その種類の問題だけが出る。知らないモードはまぜこぜになる', () => {
  for (const m of ['sound', 'picture', 'usage']) {
    assert.ok(Q.makeRound(V.VEHICLES, m, Q.seeded(3)).every((q) => q.kind === m))
  }
  assert.equal(Q.modeOf('zzz').id, 'mix')
})

test('乗り物が問題数より少ないときは、乗り物の数だけ出す', () => {
  const few = V.VEHICLES.slice(0, 5)
  const r = Q.makeRound(few, 'mix', Q.seeded(1))
  assert.equal(r.length, 5)
  for (const q of r) assert.equal(q.options.length, 4)
})

test('正解かどうかと、正解の数を数える', () => {
  const q = { answer: 'car', kind: 'sound', options: ['car', 'truck', 'ship', 'tram'] }
  assert.equal(Q.isCorrect(q, 'car'), true)
  assert.equal(Q.isCorrect(q, 'truck'), false)
  assert.equal(Q.isCorrect(null, 'car'), false)
  assert.equal(Q.tally([{ correct: true }, { correct: false }, null, { correct: true }]), 2)
})

test('結果のひとことは、満点・8割以上・半分以上・それ未満で変わる', () => {
  const m = [10, 8, 5, 4].map((n) => Q.message(n, 10))
  assert.equal(new Set(m).size, 4)
  assert.equal(Q.message(0, 0), '')
})

test('保存した最高点は、壊れた値や範囲外の値を捨てて0に戻す', () => {
  assert.deepEqual(Q.sanitizeBest(null), { mix: 0, sound: 0, picture: 0, usage: 0 })
  assert.deepEqual(Q.sanitizeBest([1, 2]), { mix: 0, sound: 0, picture: 0, usage: 0 })
  assert.deepEqual(Q.sanitizeBest({ mix: 7, sound: 11, picture: -1, usage: '5' }), { mix: 7, sound: 0, picture: 0, usage: 0 })
  assert.deepEqual(Q.sanitizeBest({ mix: 6.9, sound: NaN }), { mix: 6, sound: 0, picture: 0, usage: 0 })
})

test('最高点は、前より多いときだけ更新する', () => {
  const a = Q.updateBest({ mix: 5 }, 'mix', 7)
  assert.equal(a.improved, true)
  assert.equal(a.best.mix, 7)
  const b = Q.updateBest(a.best, 'mix', 6)
  assert.equal(b.improved, false)
  assert.equal(b.best.mix, 7)
  assert.equal(Q.updateBest({}, 'sound', 0).improved, false)
})

const RULES = {
  canAsk: (kind, v) => (kind === 'sound' ? V.isSoundLead(v.id) : kind === 'picture' ? ['car', 'truck', 'ship'].includes(v.id) : true),
  clash: (kind, a, o) => kind === 'sound' && o.sound === a.sound,
}

test('音の問題の正解は音の種類ごとの1台で、選択肢に同じ音の乗り物は並ばない', () => {
  for (let seed = 0; seed < 40; seed++) {
    for (const q of Q.makeRound(V.VEHICLES, 'sound', Q.seeded(seed), 10, RULES)) {
      assert.equal(q.kind, 'sound')
      assert.ok(V.isSoundLead(q.answer))
      const snd = V.byId(q.answer).sound
      assert.equal(q.options.filter((o) => V.byId(o).sound === snd).length, 1)
      assert.equal(new Set(q.options).size, 4)
    }
  }
})

test('出せる乗り物が足りない種類の問題は、「使われ方」の問題にして10問そろえる', () => {
  const r = Q.makeRound(V.VEHICLES, 'picture', Q.seeded(5), 10, RULES)
  assert.equal(r.length, 10)
  const pics = r.filter((q) => q.kind === 'picture')
  assert.equal(pics.length, 3)
  for (const q of pics) assert.ok(['car', 'truck', 'ship'].includes(q.answer))
  assert.ok(r.filter((q) => q.kind !== 'picture').every((q) => q.kind === 'usage'))
  assert.equal(new Set(r.map((q) => q.answer)).size, 10)
})

test('よく似た乗り物（isLookAlike）を clash にすると、正解とよく似た乗り物は選択肢に並ばない', () => {
  const rules = { clash: (kind, a, o) => V.isLookAlike(a.id, o.id) }
  let checked = 0
  for (let seed = 0; seed < 200; seed++) {
    for (const q of Q.makeRound(V.VEHICLES, 'mix', Q.seeded(seed), 10, rules)) {
      for (const o of q.options) if (o !== q.answer) assert.equal(V.isLookAlike(q.answer, o), false, `${q.answer} と ${o}`)
      if (V.byId(q.answer).like) checked++
    }
  }
  assert.ok(checked > 0)
})
