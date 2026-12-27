// ステージ (assets/levels.js) のテスト: 穴を越え、足場に届き、ゴールやボスの部屋まで行けるか
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const R = require('../assets/rules.js')
const { STAGES, STORY, BOSS } = require('../assets/levels.js')
const GROUND = R.VIEW.ground

// 跳ぶ高さと、走って横に届く距離（少し余裕を見る）
const { up, across } = R.jumpReach()
const UP = up - 12
const ACROSS = across - 20

const top = (stage, x) => {
  const under = stage.solids.filter((s) => !s.oneway && x >= s.x && x <= s.x + s.w)
  return under.length ? Math.min(...under.map((s) => s.y)) : null
}

test('穴は跳び越せる幅で、両側に地面があり、先が高すぎない', () => {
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

test('台の段と足場は、下から跳んで届く高さにある', () => {
  for (const st of STAGES) {
    const steps = st.solids.filter((s) => !s.oneway).sort((a, b) => a.x - b.x)
    for (let i = 1; i < steps.length; i++) {
      const a = steps[i - 1]
      const b = steps[i]
      if (a.x + a.w === b.x) assert.ok(a.y - b.y <= UP, `${st.id} の x=${b.x} の段が高すぎる`)
    }
    for (const s of st.solids) {
      if (!s.oneway) continue
      const below = top(st, s.x + s.w / 2)
      const from = below === null ? GROUND : below
      assert.ok(from - s.y <= UP, `${st.id} の足場 x=${s.x} が高すぎる`)
      assert.ok(s.x >= 0 && s.x + s.w <= st.length)
    }
  }
})

test('地面の敵と拾い物は、地形の上にある。飛ぶ敵は宙にいる', () => {
  for (const st of STAGES) {
    const standable = (x, y) => st.solids.some((s) => x >= s.x - 2 && x <= s.x + s.w + 2 && Math.abs(s.y - y) < 1)
    for (const e of st.enemies) {
      assert.ok(['kiri', 'hibana', 'ishi'].includes(e.type), e.type)
      assert.ok(e.x > 0 && e.x < st.length)
      if (e.type === 'hibana') assert.ok(e.y < GROUND - 40, `${st.id} の火の粉 x=${e.x}`)
      else assert.ok(standable(e.x, e.y), `${st.id} の ${e.type} x=${e.x}`)
    }
    for (const it of st.items) {
      assert.ok(['gem', 'heart', 'crystal'].includes(it.type), it.type)
      assert.ok(it.x > 0 && it.x < st.length)
      if (it.type === 'crystal') assert.ok(standable(it.x, it.y), `${st.id} の大きな紫晶 x=${it.x}`)
    }
  }
})

test('ボスのないステージには大きな紫晶が 1 つずつあり、ゴールの門の手前にある', () => {
  for (const st of STAGES.filter((s) => !s.boss)) {
    const c = st.items.filter((i) => i.type === 'crystal')
    assert.equal(c.length, 1, st.id)
    assert.ok(c[0].x < st.length - 90, st.id)
  }
})

test('篝火は地面の上にあり、ゴールの門は最後の地面の上にある', () => {
  for (const st of STAGES) {
    assert.ok(st.checkpoints.length >= 1, st.id)
    for (const cx of st.checkpoints) assert.ok(top(st, cx) !== null, `${st.id} の篝火 x=${cx}`)
    assert.ok(top(st, st.length - 60) !== null, `${st.id} のゴール`)
  }
})

test('最後のステージだけにボスの部屋があり、部屋は地面の上で画面の幅がある', () => {
  STAGES.forEach((st, i) => assert.equal(!!st.boss, i === STAGES.length - 1, st.id))
  const last = STAGES[STAGES.length - 1]
  const [a, b] = last.boss.arena
  assert.equal(b - a, R.VIEW.w)
  assert.ok(b <= last.length)
  for (let x = a; x <= b; x += 20) assert.ok(top(last, Math.min(x, last.length - 1)) === GROUND, `x=${x}`)
  assert.ok(last.boss.x > a && last.boss.x < b)
  assert.ok(BOSS.hp > 0 && BOSS.name)
})

test('物語の会話はどのステージの始めにもあり、話すのは主人公とヒノコだけ', () => {
  STAGES.forEach((_, i) => assert.ok(STORY[i] && STORY[i].length, `ステージ ${i}`))
  assert.ok(STORY.boss.length)
  for (const lines of Object.values(STORY)) {
    for (const l of lines) {
      assert.ok(['self', 'hino'].includes(l.who))
      assert.ok(l.text.length > 0 && l.text.length <= 60, l.text)
    }
  }
})

test('倒せる敵の経験値で、1 つ目のステージの終わりまでに技を覚えられる', () => {
  const s = { lv: 1, exp: 0 }
  const st = STAGES[0]
  for (const e of st.enemies) R.gainExp(s, R.EXP[e.type])
  R.gainExp(s, R.EXP.crystal)
  assert.ok(s.lv >= R.UNLOCK.skill, `レベル ${s.lv}`)
})
