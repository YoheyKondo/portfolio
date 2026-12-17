// 立体の完成形 (assets/solid.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const S = require('../assets/solid.js')

const close = (a, b, msg) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, msg + ': ' + a + ' / ' + b))
const center = (pts) => [0, 1, 2].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length)

test('向きを変えない回しかたは、点を動かさない', () => {
  close(S.turn([0.3, -0.2, 0.5], 0, 0), [0.3, -0.2, 0.5], '回さない')
})

test('縦の軸まわりに 4 分の 1 周回すと、右の点が奥へ行く', () => {
  close(S.turn([1, 0, 0], Math.PI / 2, 0), [0, 0, -1], '右 → 奥')
})

test('pitch が正なら上から見下ろす：上の面が手前を向く', () => {
  const top = S.turn([0, 1, 0], 0, 0.5)
  assert.ok(top[2] > 0, '上の点が手前に来る')
})

test('回しても点の原点からの距離は変わらない', () => {
  const p = [0.2, 0.7, -0.4]
  const q = S.turn(p, 1.3, -0.8)
  assert.ok(Math.abs(Math.hypot(...p) - Math.hypot(...q)) < 1e-12)
})

test('見下ろす角度は、真上・真下を越えないように抑える', () => {
  assert.ok(S.clampPitch(5) < Math.PI / 2)
  assert.ok(S.clampPitch(-5) > -Math.PI / 2)
  assert.equal(S.clampPitch(0.3), 0.3)
})

for (const name of Object.keys(S.SOLIDS)) {
  test(name + ': 面の表の向きが形の外を向き、どの頂点も数になっている', () => {
    const faces = S.solidOf(name)
    assert.ok(faces.length > 0)
    const all = faces.flatMap((f) => f.pts)
    const c = center(all)
    for (const f of faces) {
      for (const p of f.pts) assert.ok(p.every(Number.isFinite), name)
      assert.ok(['A', 'B'].includes(f.out) || /^#[0-9a-f]{6}$/.test(f.out), name + ' out')
      assert.ok(['A', 'B'].includes(f.in) || /^#[0-9a-f]{6}$/.test(f.in), name + ' in')
    }
    // 閉じた立方体：どの面も外向き
    if (name === 'balloon') {
      for (const f of faces) {
        const n = S.normal(f.pts), fc = center(f.pts)
        const out = [fc[0] - c[0], fc[1] - c[1], fc[2] - c[2]]
        assert.ok(n[0] * out[0] + n[1] * out[1] + n[2] * out[2] > 0, name + ' の面が内を向いている')
      }
    }
  })

  test(name + ': どの向きから見ても、絵が遠い面から順に並び、数でない値が出ない', () => {
    const faces = S.solidOf(name)
    for (const yaw of [0, 0.7, 2, -2.5]) {
      for (const pitch of [-1.2, 0, 0.7, 1.4]) {
        const out = S.project(faces, { yaw, pitch })
        assert.ok(out.length > 0)
        for (let i = 1; i < out.length; i++) assert.ok(out[i - 1].key <= out[i].key)
        for (const f of out) {
          assert.ok(f.pts.every((q) => q.length === 2 && q.every(Number.isFinite)))
          assert.ok(f.shade > 0 && f.shade <= 1)
        }
      }
    }
  })
}

test('ふうせん（立方体）は、裏を向いた面を描かないので、どの向きでも見える面は 3 面以下', () => {
  const faces = S.solidOf('balloon')
  for (const v of [S.START, { yaw: 0, pitch: 0 }, { yaw: 1, pitch: -1 }]) {
    // 1 面は対角線で 4 つの三角に分かれている
    assert.ok(S.project(faces, v).length <= 12)
  }
})

test('ます：外から見る底と、内から見る底は、どちらか一方だけを描く', () => {
  const faces = S.solidOf('masu')
  const bottoms = (v) => S.project(faces, v).length
  // 真上から：壁 4 枚 + 底の内側の三角 4 つ。真下から：壁 4 枚 + 底の外側 1 枚
  assert.equal(bottoms({ yaw: 0.3, pitch: 1.4 }), 8)
  assert.equal(bottoms({ yaw: 0.3, pitch: -1.4 }), 5)
})

test('ます：底の 1 辺は高さの 2 倍（座ぶとん折りの正方形の半分と 4 分の 1）', () => {
  const all = S.solidOf('masu').flatMap((f) => f.pts)
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1])
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys)
  assert.ok(Math.abs(w - Math.SQRT1_2 / 2) < 1e-9)
  assert.ok(Math.abs(h - Math.SQRT1_2 / 4) < 1e-9)
})

test('見えている面が A（折り始めに上だった面）かどうかを front で返す', () => {
  const faces = [{ pts: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], out: 'A', in: 'B' }]
  assert.equal(S.project(faces, { yaw: 0, pitch: 0 })[0].front, true)
  assert.equal(S.project(faces, { yaw: Math.PI, pitch: 0 })[0].front, false)
  const colored = [{ pts: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], out: '#123456', in: 'B' }]
  assert.equal(S.project(colored, { yaw: 0, pitch: 0 })[0].color, '#123456')
})
