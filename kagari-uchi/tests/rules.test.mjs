// 遊びの決まり (assets/rules.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const R = require('../assets/rules.js')
const K = require('../assets/kana.js')

test('言葉は、画面に出ている言葉と打ち始めが重ならないものを選ぶ', () => {
  const rand = R.rng(3)
  for (let n = 0; n < 50; n++) {
    const usedKeys = new Set(['k', 'c', 's', 't'])
    const w = R.pickWord(1, usedKeys, new Set(), rand)
    assert.ok(![...K.firstKeys(w)].some((k) => usedKeys.has(k)), w)
  }
})

test('打ち始めをすべて使っていても、同じ言葉だけは避けて選べる', () => {
  const all = new Set('abcdefghijklmnopqrstuvwxyz')
  const used = new Set(R.POOLS[2].slice(1))
  assert.equal(R.pickWord(2, all, used, R.rng(1)), R.POOLS[2][0])
})

test('苦手なキーがあると、そのキーを含む言葉が多めに出る', () => {
  const count = (focus) => {
    const rand = R.rng(9)
    let hit = 0
    for (let n = 0; n < 400; n++) if (K.romajiOf(R.pickWord(1, new Set(), new Set(), rand, focus)).includes('z')) hit++
    return hit
  }
  assert.ok(count(['z']) > count([]) + 40, `${count(['z'])} / ${count([])}`)
})

test('狙うのは、打ち始めに合う敵のうち、いちばん撃つのが近い敵', () => {
  const mk = (id, word, danger) => ({ id, alive: true, st: K.start(word), danger })
  const list = [mk(1, 'かぜ', 0.2), mk(2, 'かわ', 0.8), mk(3, 'もり', 0.95)]
  assert.equal(R.selectTarget(list, 'k').id, 2)
  assert.equal(R.selectTarget(list, 'm').id, 3)
  assert.equal(R.selectTarget(list, 'z'), null)
  assert.equal(list[1].st.typed, '', '選ぶときに状態を進めない')
  list[2].alive = false
  assert.equal(R.selectTarget(list, 'm'), null, '倒れた敵は狙わない')
})

test('つながりの倍率は上限で止まり、モミジのほうが高くまで伸びる', () => {
  assert.equal(R.comboMul('momiji', 0), 1)
  assert.equal(R.comboMul('momiji', 10000), R.comboMul('momiji', R.HEROES.momiji.comboCap))
  assert.ok(R.comboMul('momiji', 500) > R.comboMul('rin', 500))
  assert.equal(R.keyScore('momiji', 0, true), 20, 'モミジのバースト中は 1 打の得点が 2 倍')
  assert.equal(R.keyScore('rin', 0, true), 10)
})

test('会心は、リンがミスなしで打ち切ったときだけ', () => {
  assert.equal(R.wordScore('rin', 10, 0, true).crit, true)
  assert.equal(R.wordScore('rin', 10, 0, false).crit, false)
  assert.equal(R.wordScore('momiji', 10, 0, true).crit, false)
  assert.ok(R.wordScore('rin', 10, 0, true).score > R.wordScore('rin', 10, 0, false).score)
})

test('撃たれたとき: 直前に自分で隠れたら見切り、隠れていれば石垣、出ていれば体に当たる', () => {
  const now = 10
  assert.equal(R.hitResult({ cover: true, coverHp: 5, manualHideAt: now - 0.2 }, now), 'mikiri')
  assert.equal(R.hitResult({ cover: true, coverHp: 0, manualHideAt: now - 0.1 }, now), 'mikiri', '石垣が崩れていても見切りはできる')
  assert.equal(R.hitResult({ cover: true, coverHp: 5, manualHideAt: now - R.MIKIRI - 0.1 }, now), 'cover')
  assert.equal(R.hitResult({ cover: true, coverHp: 5, manualHideAt: null }, now), 'cover', '手を止めて自動で隠れたときは見切りにならない')
  assert.equal(R.hitResult({ cover: true, coverHp: 0, manualHideAt: null }, now), 'hero')
  assert.equal(R.hitResult({ cover: false, coverHp: 5, manualHideAt: now }, now), 'hero')
})

test('評価: クリアしていなければつけない。正確・速い・痛くないほど上がる', () => {
  const base = { cleared: true, diff: 'normal', keys: 300, misses: 0, kpm: 200, hpLost: 0 }
  assert.equal(R.rankOf(base), 'S')
  assert.equal(R.rankOf({ ...base, cleared: false }), '－')
  assert.equal(R.rankOf({ ...base, misses: 60, kpm: 120, hpLost: 2 }), 'B')
  assert.equal(R.rankOf({ ...base, misses: 200, kpm: 40, hpLost: 6 }), 'C')
  assert.equal(R.rankOf({ ...base, keys: 0 }), 'C', '1 打も打たずにクリアしても S にはならない')
})

test('苦手なキーは、2 回以上打ち間違えたものを多い順に 3 つまで', () => {
  assert.deepEqual(R.weakKeys({ a: 5, k: 2, s: 3, t: 1, n: 4 }).map((w) => w.key), ['a', 'n', 's'])
  assert.deepEqual(R.weakKeys({}), [])
  assert.deepEqual(R.weakKeys(null), [])
})

test('保存が壊れていても、既定値に戻して読める', () => {
  for (const raw of [null, '', '{', '[]', '5', JSON.stringify({ hero: 'x', diff: 7, cleared: 'a', best: [], focus: 'zz' })]) {
    assert.deepEqual(R.normalizeSave(raw), R.defaultSave(), String(raw))
  }
  const s = R.normalizeSave(JSON.stringify({
    hero: 'rin', diff: 'hard', muted: true, cleared: { hard: 9, easy: -1, normal: 1.5 },
    best: { 'hard:2': { score: 1200.4, rank: 'S' }, 'hard:8': { score: 5, rank: 'A' }, 'x:1': {}, 'easy:1': { score: -3 } },
    focus: ['k', 'あ', 'zz', 's', 'a', 'b'],
  }))
  assert.equal(s.hero, 'rin')
  assert.equal(s.diff, 'hard')
  assert.equal(s.muted, true)
  assert.deepEqual(s.cleared, { easy: 0, normal: 0, hard: R.STAGES.length })
  assert.deepEqual(s.best, { 'hard:2': { score: 1200, rank: 'S' } })
  assert.deepEqual(s.focus, ['k', 's', 'a'])
})

test('前のステージをクリアすると次を選べ、最高点だけを残す', () => {
  const s = R.defaultSave()
  assert.ok(R.stageOpen(s, 'normal', 1))
  assert.ok(!R.stageOpen(s, 'normal', 2))
  assert.equal(R.record(s, 'normal', 1, { cleared: true, score: 1000, rank: 'A' }), true)
  assert.ok(R.stageOpen(s, 'normal', 2))
  assert.ok(!R.stageOpen(s, 'hard', 2), '難しさごとに分ける')
  assert.equal(R.record(s, 'normal', 1, { cleared: true, score: 900, rank: 'S' }), false)
  assert.deepEqual(s.best['normal:1'], { score: 1000, rank: 'A' })
  assert.equal(R.record(s, 'normal', 2, { cleared: false, score: 0, rank: '－' }), false, '0 点の失敗は残さない')
})

test('敵とステージの表がそろっている', () => {
  for (const st of R.STAGES) {
    assert.ok(st.waves.length >= 2, st.name)
    for (const w of st.waves) {
      assert.ok(w.max >= 1)
      for (const kind of w.list.concat(w.minions || [])) assert.ok(R.ENEMIES[kind], kind)
    }
  }
  assert.ok(R.STAGES[R.STAGES.length - 1].waves.some((w) => w.list.includes('boss')), '最後のステージにボス')
  for (const d of R.DIFF_IDS) for (const kind of Object.keys(R.ENEMIES)) assert.ok(R.POOLS[R.tierFor(kind, d)].length > 0)
})
