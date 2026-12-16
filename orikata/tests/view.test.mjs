// 見せ方の計算 (assets/view.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const G = require('../assets/geom.js')
const V = require('../assets/view.js')
const { MODELS } = require('../assets/models.js')

test('全作品の全部の手で、動きの最後がちょうど折ったあとの形になる', () => {
  for (const m of MODELS) {
    const { anims } = G.build(m)
    anims.forEach((a, i) => {
      if (a.kind === 'crease' || a.kind === 'note') return
      for (const f of a.facets) {
        const got = V.facetPoints(a, f, 1)
        f.poly.forEach((q, j) => {
          const w = G.apply(f.m1, q)
          const d = Math.hypot(got[j][0] - w[0], got[j][1] - w[1], got[j][2])
          assert.ok(d < 1e-9, m.id + ' の ' + (i + 1) + ' 手目: ずれ ' + d)
        })
      }
    })
  }
})

test('動きの最初は折るまえの形で、折り目を付ける手は最後にもとの形へもどる', () => {
  for (const m of MODELS) {
    const { anims } = G.build(m)
    anims.forEach((a, i) => {
      for (const t of [0, 1]) {
        if (t === 1 && a.kind !== 'crease') continue
        const fr = V.frame(a, t)
        const want = a.facets.flatMap((f) => f.poly.map((q) => G.apply(f.m0, q)))
        const got = fr.flatMap((f) => f.pts)
        const sum = (ps) => ps.reduce((s, p) => s + p[0] * 3.1 + p[1] * 7.3, 0)
        if (a.kind === 'rotate' || a.kind === 'turn') { if (t === 0) assert.ok(Math.abs(sum(got) - sum(want)) < 1e-6, m.id + ' ' + i); continue }
        assert.ok(Math.abs(sum(got) - sum(want)) < 1e-6, m.id + ' の ' + (i + 1) + ' 手目 t=' + t)
      }
    })
  }
})

test('動きの最後に見えている面の表裏が、折ったあとの形と同じになる', () => {
  for (const m of MODELS) {
    const { anims } = G.build(m)
    anims.forEach((a, i) => {
      if (a.kind === 'crease' || a.kind === 'note') return
      const want = a.facets.map((f) => G.det(f.m1) > 0).sort()
      const got = V.frame(a, 1).map((f) => f.front).sort()
      assert.deepEqual(got, want, m.id + ' の ' + (i + 1) + ' 手目')
    })
  }
})

test('動きの途中に、数でない座標が出ない', () => {
  for (const m of MODELS) {
    const { anims } = G.build(m)
    for (const a of anims) {
      for (const t of [0.05, 0.3, 0.5, 0.51, 0.8, 0.97]) {
        for (const f of V.frame(a, t)) for (const q of f.pts) assert.ok(Number.isFinite(q[0]) && Number.isFinite(q[1]), m.id)
      }
    }
  }
})

test('次の一手の案内: 折る手には折り線と矢印が、裏返す・向きを変える手には出ない', () => {
  for (const m of MODELS) {
    const { anims } = G.build(m)
    anims.forEach((a, i) => {
      const g = V.guide(a)
      if (a.kind === 'fold' || a.kind === 'crease') {
        assert.ok(g.lines.length >= 1, m.id + ' の ' + (i + 1) + ' 手目に折り線がない')
        assert.ok(g.arrows.length >= 1, m.id + ' の ' + (i + 1) + ' 手目に矢印がない')
        for (const l of g.lines) assert.ok(['v', 'm', 'in'].includes(l.mode))
      } else {
        assert.equal(g.lines.length + g.arrows.length, 0)
      }
    })
  }
})

test('半分に折る手の折り線は、紙のはしからはしまで引かれる', () => {
  const a = G.applyStep(G.newPaper(0), { line: { onto: [[0, 0], [0, 1]] } }).anim
  const g = V.guide(a)
  assert.equal(g.lines.length, 1)
  const l = g.lines[0]
  assert.ok(Math.abs(Math.hypot(l.a[0] - l.b[0], l.a[1] - l.b[1]) - 1) < 1e-5)
  assert.ok(Math.abs(l.a[1] - 0.5) < 1e-9 && Math.abs(l.b[1] - 0.5) < 1e-9)
})

test('枠: 形を余白付きで画面に収め、小さな形は大きくしすぎない', () => {
  const v = V.fit({ x0: 0, y0: 0, x1: 1, y1: 0.5 }, 100, 100, 0.1, Infinity)
  assert.equal(v.s, 80)
  assert.deepEqual([v.cx, v.cy], [0.5, 0.25])
  assert.equal(V.fit({ x0: 0, y0: 0, x1: 0.01, y1: 0.01 }, 100, 100, 0.1, 300).s, 300)
  const a = { s: 1, cx: 0, cy: 0 }, b = { s: 2, cx: 1, cy: 1 }, c = { s: 3, cx: 2, cy: 2 }
  assert.deepEqual(V.viewAt(a, b, c, 0), a)
  assert.deepEqual(V.viewAt(a, b, c, 0.5), b)
  assert.deepEqual(V.viewAt(a, b, c, 1), c)
})
