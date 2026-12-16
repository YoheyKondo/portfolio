// 折りの計算 (assets/geom.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const G = createRequire(import.meta.url)('../assets/geom.js')
const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps

test('はじめの紙は 1 枚の正方形で、表が見えていて、破れも面積の狂いもない', () => {
  const st = G.newPaper(0)
  assert.equal(st.facets.length, 1)
  assert.ok(G.det(st.facets[0].m) > 0)
  assert.deepEqual(G.check(st), [])
  const b = G.bbox(G.newPaper(45))
  assert.ok(close(b.w, Math.SQRT2, 1e-9) && close(b.h, Math.SQRT2, 1e-9), '45 度回すと角が上下左右に来る')
})

test('半分に谷折りすると、面が 2 つに分かれ、動いた側は裏が見えて一番上に重なる', () => {
  const { state } = G.applyStep(G.newPaper(0), { line: { onto: [[0, 0], [0, 1]] } })
  assert.equal(state.facets.length, 2)
  assert.deepEqual(G.check(state), [])
  const b = G.bbox(state)
  assert.ok(close(b.w, 1) && close(b.h, 0.5))
  const top = state.facets.slice().sort((a, b) => b.z - a.z)[0]
  assert.ok(G.det(top.m) < 0, '折り返した面は裏が見える')
  assert.ok(G.inPoly(top.poly, [0.5, 0.1], 0), '上の辺のある側が折り返された')
})

test('山折りでは、折り返した面がうしろ（一番下）に回る', () => {
  const { state } = G.applyStep(G.newPaper(0), { line: { onto: [[0, 0], [0, 1]] }, mode: 'm' })
  const bottom = state.facets.slice().sort((a, b) => a.z - b.z)[0]
  assert.ok(G.inPoly(bottom.poly, [0.5, 0.1], 0))
})

test('折り目を付ける (crease) と、形はもとのままで、折り筋の分だけ面が分かれる', () => {
  const { state, anim } = G.applyStep(G.newPaper(0), { kind: 'crease', line: { thru: [[0.5, 0], [0.5, 1]] }, move: [0, 0.5] })
  assert.equal(state.facets.length, 2)
  assert.ok(state.facets.every((f) => G.det(f.m) > 0))
  assert.ok(close(G.bbox(state).w, 1))
  assert.ok(anim.facets.some((f) => f.rots.length === 1), 'アニメーションでは一度折る')
})

test('裏返すと表裏と重なりが入れかわり、向きを変えると形が回る', () => {
  let st = G.applyStep(G.newPaper(0), { line: { onto: [[0, 0], [0, 1]] } }).state
  const before = st.facets.map((f) => [f.id, f.z])
  st = G.applyStep(st, { kind: 'turn' }).state
  assert.deepEqual(G.check(st), [])
  const top = st.facets.slice().sort((a, b) => b.z - a.z)[0]
  assert.equal(top.id, before.slice().sort((a, b) => a[1] - b[1])[0][0], '一番下だった面が一番上に来る')
  const r = G.applyStep(st, { kind: 'rotate', angle: 90 }).state
  const b = G.bbox(r)
  assert.ok(close(b.w, 0.5) && close(b.h, 1))
})

test('pick を付けると、その点の面とつながった面だけを折る', () => {
  let st = G.applyStep(G.newPaper(0), { line: { onto: [[0, 0], [0, 1]] } }).state
  // 2 枚重ねの右下の角のうち、上の 1 枚だけを折る
  st = G.applyStep(st, { line: { thru: [{ f: [0.7, 1] }, { f: [1, 0.7] }] }, move: { f: [0.95, 0.95] }, pick: [{ f: [0.95, 0.95] }] }).state
  assert.deepEqual(G.check(st), [])
  assert.equal(st.facets.length, 3, '上の層だけが切り分けられる')
})

test('紙が裂けた形と面積の狂いを見つける', () => {
  const st = G.applyStep(G.newPaper(0), { kind: 'crease', line: { thru: [[0.5, 0], [0.5, 1]] }, move: [0, 0.5] }).state
  const torn = G.cloneState(st)
  torn.facets[0].m = [1, 0, 0, 1, 0.2, 0]
  assert.ok(G.check(torn).some((e) => e.includes('破れ')))
  const half = G.cloneState(st)
  half.facets.pop()
  assert.ok(G.check(half).some((e) => e.includes('面積')))
})

test('読めない手順は、どこが読めないかを言って止まる', () => {
  assert.throws(() => G.applyStep(G.newPaper(0), { kind: 'fly' }), /kind/)
  assert.throws(() => G.applyStep(G.newPaper(0), { line: { thru: [[0, 0], [1, 1]] }, move: [0.5, 0.5] }), /折り線の上/)
  assert.throws(() => G.build({ id: 'x', steps: [{ line: { thru: [[0, 0], [1, 1]] }, pick: [[3, 3]], move: [1, 0] }] }), /x の 1 手目/)
})
