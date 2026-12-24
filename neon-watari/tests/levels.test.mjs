// ステージ (assets/levels.js) のテスト: どのキャラでも穴を越え、足場に届き、ゴールまで行けるか
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const R = require('../assets/rules.js')
const { STAGES, STORY, BOSS, GROUND } = require('../assets/levels.js')

// いちばん跳べないキャラの、跳ぶ高さと横に届く距離（少し余裕を見る）
const reach = R.ORDER.map((id) => R.jumpReach(id))
const UP = Math.min(...reach.map((r) => r.up)) - 8
const ACROSS = Math.min(...reach.map((r) => r.across)) - 16

const top = (stage, x) => {
  const under = stage.solids.filter((s) => !s.oneway && x >= s.x && x <= s.x + s.w)
  return under.length ? Math.min(...under.map((s) => s.y)) : null
}

test('穴はどのキャラでも跳び越せる幅で、両側に地面がある', () => {
  for (const st of STAGES) {
    for (const g of st.gaps) {
      assert.ok(g.w <= ACROSS, `${st.id} の x=${g.x} の穴が広すぎる (${g.w})`)
      const left = top(st, g.x - 1)
      const right = top(st, g.x + g.w + 1)
      assert.ok(left !== null && right !== null, `${st.id} の x=${g.x}`)
      assert.ok(left - right <= UP, `${st.id} の x=${g.x} の先が高すぎる`)
    }
  }
})

test('台と足場は、下の地面から跳んで届く高さにある', () => {
  for (const st of STAGES) {
    for (const s of st.solids) {
      if (s.kind === 'ground') continue
      if (s.kind === 'step') assert.ok(GROUND - s.y <= UP, `${st.id} の台 x=${s.x}`)
      if (s.oneway) {
        const below = top(st, s.x + s.w / 2)
        const from = below === null ? GROUND : below
        assert.ok(from - s.y <= UP, `${st.id} の足場 x=${s.x} が高すぎる`)
        assert.ok(s.x >= 0 && s.x + s.w <= st.length)
      }
    }
  }
})

test('地面の敵と拾い物は、地形の上にある', () => {
  for (const st of STAGES) {
    const standable = (x, y) => st.solids.some((s) => x >= s.x - 2 && x <= s.x + s.w + 2 && Math.abs(s.y - y) < 1)
    for (const e of st.enemies) {
      assert.ok(['noise', 'drone', 'speaker'].includes(e.type), e.type)
      assert.ok(e.x > 0 && e.x < st.length)
      if (e.type !== 'drone') assert.ok(standable(e.x, e.y), `${st.id} の ${e.type} x=${e.x}`)
      else assert.ok(e.y < GROUND - 40)
    }
    for (const it of st.items) {
      assert.ok(['note', 'heart'].includes(it.type))
      assert.ok(it.x > 0 && it.x < st.length)
    }
  }
})

test('中間の灯りは地面の上にあり、ゴールは最後の地面の上にある', () => {
  for (const st of STAGES) {
    for (const cx of st.checkpoints) assert.ok(top(st, cx) !== null, `${st.id} の灯り x=${cx}`)
    assert.ok(top(st, st.length - 60) !== null, `${st.id} のゴール`)
  }
})

test('最後のステージだけにボスの部屋があり、部屋は地面の上で画面の幅がある', () => {
  STAGES.forEach((st, i) => assert.equal(!!st.boss, i === STAGES.length - 1, st.id))
  const last = STAGES[STAGES.length - 1]
  const [a, b] = last.boss.arena
  assert.equal(b - a, R.VIEW.w)
  assert.ok(b <= last.length)
  for (let x = a; x <= b; x += 20) assert.ok(top(last, Math.min(x, last.length - 1)) !== null, `x=${x}`)
  assert.ok(last.boss.x > a && last.boss.x < b)
  assert.ok(BOSS.hp > 0 && BOSS.name)
})

test('物語の会話は、どのステージにもあり、話す人と表情が正しい', () => {
  STAGES.forEach((_, i) => assert.ok(Array.isArray(STORY[i]) && STORY[i].length, `ステージ ${i}`))
  for (const lines of Object.values(STORY)) {
    for (const l of lines) {
      assert.ok(['self', 'mate1', 'mate2', 'mate3'].includes(l.who))
      assert.ok(Object.values(R.FACE).includes(l.face))
      assert.ok(l.text.length > 0 && l.text.length <= 60, l.text)
    }
  }
})

test('立て札には文がある', () => {
  for (const st of STAGES) for (const s of st.signs) assert.ok(s.text && s.x >= 0 && s.x <= st.length)
})
