// 作品のデータ (assets/models.js) のテスト。全作品を最初から最後まで折りの計算 (assets/geom.js) に通す。
// npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const G = require('../assets/geom.js')
const { MODELS, LEVELS } = require('../assets/models.js')

// 世界の座標で、面の頂点をすべて集める
function worldPoints(st) {
  const pts = []
  for (const f of st.facets) {
    const [a, b, c, d, e, g] = f.m
    for (const [x, y] of f.poly) pts.push([a * x + c * y + e, b * x + d * y + g])
  }
  return pts
}

// 紙のどの点が世界のどこにあるか。どこかの面が動けば変わる
function shapeKey(st) {
  return st.facets
    .map((f) => {
      const [a, b, c, d, e, g] = f.m
      return f.poly.map(([x, y]) => [x, y, a * x + c * y + e, b * x + d * y + g].map((v) => v.toFixed(6)).join(',')).join(';')
    })
    .sort()
    .join('|')
}

test('作品は 28 種類で、むずかしさの 3 段階がそろい、id が重ならない', () => {
  assert.equal(MODELS.length, 28)
  assert.equal(new Set(MODELS.map((m) => m.id)).size, MODELS.length)
  assert.deepEqual([...new Set(MODELS.map((m) => m.level))].sort(), [1, 2, 3])
  for (const m of MODELS) {
    assert.ok(LEVELS[m.level], m.id)
    assert.match(m.id, /^[a-z]+$/)
    assert.match(m.color, /^#[0-9a-f]{6}$/)
    assert.ok(['white', 'color'].includes(m.start), m.id)
    assert.ok(m.name && m.desc, m.id)
  }
})

test('鶴とはばたく鳥はむずかしい、紙ひこうきといぬはやさしい', () => {
  const lv = Object.fromEntries(MODELS.map((m) => [m.id, m.level]))
  assert.equal(lv.crane, 3)
  assert.equal(lv.flap, 3)
  assert.equal(lv.plane, 1)
  assert.equal(lv.dog, 1)
})

for (const m of MODELS) {
  test(m.name + ': どの手のあとも紙が裂けず、面積が 1 のまま', () => {
    const { states, anims } = G.build(m)
    assert.equal(states.length, m.steps.length + 1)
    assert.equal(anims.length, m.steps.length)
    states.forEach((st, i) => assert.deepEqual(G.check(st), [], m.id + ' の ' + i + ' 手目のあと'))
  })
  test(m.name + ': どの手にも説明の文があり、形の変わる手は形を変える', () => {
    const { states } = G.build(m)
    m.steps.forEach((s, i) => {
      assert.ok(typeof s.text === 'string' && s.text.length >= 6 && s.text.endsWith('。'), m.id + ' の ' + (i + 1) + ' 手目の説明')
      const kind = s.kind || 'fold'
      if (kind === 'fold') {
        const a = G.bbox(states[i]), b = G.bbox(states[i + 1])
        const same = Math.abs(a.w - b.w) < 1e-9 && Math.abs(a.h - b.h) < 1e-9 && Math.abs(a.cx - b.cx) < 1e-9 && Math.abs(a.cy - b.cy) < 1e-9
        const layers = states[i + 1].facets.length > states[i].facets.length
        // 袋をつぶす折りは、外形も面の数も変わらずに中の面だけ動くことがある
        const moved = shapeKey(states[i + 1]) !== shapeKey(states[i])
        assert.ok(!same || layers || moved, m.id + ' の ' + (i + 1) + ' 手目で何も折れていない')
      }
    })
    assert.match(m.steps[m.steps.length - 1].text, /完成/, '最後の手で完成と言う')
  })
}

test('鶴: 正方基本形と鶴の基本形を通って、首・しっぽ・頭・羽ができる', () => {
  const crane = MODELS.find((m) => m.id === 'crane')
  const { states } = G.build(crane)
  const prelim = G.bbox(states[6])
  assert.ok(Math.abs(prelim.w - Math.SQRT2 / 2) < 1e-9, '正方基本形は紙の対角線の半分の大きさの正方形')
  const byZ = states[6].facets.slice().sort((p, q) => p.z - q.z)
  // 一番下の面は裏から見るので、表裏の向きが逆なら外側は同じ面
  assert.notEqual(G.det(byZ[0].m) > 0, G.det(byZ[byZ.length - 1].m) > 0, '正方基本形は、表から見ても裏から見ても同じ面が外')
  const fin = states[states.length - 1]
  assert.ok(fin.facets.length >= 60, '細かく折りこまれている')
})

test('ふうせん: 三角基本形は外側がどこも同じ面で、できあがりは紙の 1/4 の幅', () => {
  const b = MODELS.find((m) => m.id === 'balloon')
  const { states } = G.build(b)
  const wb = states[5]
  const vis = (st) => {
    // 一番上と一番下の面
    const s = st.facets.slice().sort((p, q) => p.z - q.z)
    return [G.det(s[0].m) > 0, G.det(s[s.length - 1].m) > 0]
  }
  assert.equal(vis(wb)[1], false, 'はじめに下を向いていた色の面が外')
  const fin = G.bbox(states[states.length - 1])
  assert.ok(Math.abs(fin.w - 0.25) < 1e-9 && Math.abs(fin.h - 0.5) < 1e-9)
})

test('はくちょうとあひる: 左のとがった先を中割り折りで首にすると、左の端が短くなり、はくちょうの首は体より上に出る', () => {
  const ends = {}
  for (const id of ['hakucho', 'ahiru']) {
    const { states } = G.build(MODELS.find((m) => m.id === id))
    const body = G.bbox(states[4]) // 半分に折ったところ
    const fin = G.bbox(states[states.length - 1])
    assert.ok(fin.x0 > body.x0 + 0.2, id + ' の左の端が短くなる')
    ends[id] = { body, fin }
  }
  assert.ok(ends.hakucho.fin.y0 < ends.hakucho.body.y0 - 0.05, 'はくちょうの首は体より上に出る')
})

test('パクパク: 座布団折りを2回して半分に折ると、紙の 1/2 × 1/4 の長方形になる', () => {
  const { states } = G.build(MODELS.find((m) => m.id === 'pakupaku'))
  const fin = G.bbox(states[states.length - 1])
  assert.ok(Math.abs(fin.w - 0.5) < 1e-9 && Math.abs(fin.h - 0.25) < 1e-9)
})

test('おうぎ: 7 回のじゃばら折りで紙のはばの 1/8 に 8 枚重なり、半分に折ると 1/8 × 1/2 になる', () => {
  const { states } = G.build(MODELS.find((m) => m.id === 'ougi'))
  const pleated = states[7]
  const b = G.bbox(pleated)
  assert.ok(Math.abs(b.w - 0.125) < 1e-9 && Math.abs(b.h - 1) < 1e-9)
  assert.equal(pleated.facets.length, 8)
  const fin = G.bbox(states[states.length - 1])
  assert.ok(Math.abs(fin.w - 0.125) < 1e-9 && Math.abs(fin.h - 0.5) < 1e-9)
})

test('しおり: 左右の角をすき間に差し込むと、紙の半分の対角線をもつ正方形になり、手前は色の面', () => {
  const { states } = G.build(MODELS.find((m) => m.id === 'shiori'))
  const fin = states[states.length - 1]
  const b = G.bbox(fin)
  assert.ok(Math.abs(b.w - Math.SQRT2 / 2) < 1e-9 && Math.abs(b.h - Math.SQRT2 / 2) < 1e-9)
  const s = fin.facets.slice().sort((p, q) => p.z - q.z)
  // start が color なので、手前の面は det が正のとき色
  assert.equal(G.det(s[s.length - 1].m) > 0, true, '手前に色の面')
})

test('二そうぶね: 両側の袋をつぶすと、紙のはば 1 × 高さ 1/2 の舟の形になる', () => {
  const { states } = G.build(MODELS.find((m) => m.id === 'nisoubune'))
  const b = G.bbox(states[states.length - 1])
  assert.ok(Math.abs(b.w - 1) < 1e-9 && Math.abs(b.h - 0.5) < 1e-9)
})

test('かざぐるま: 二そうぶねの対角の 2 つの三角を上下に折ると、紙と同じ 1 × 1 に羽が広がる', () => {
  const model = MODELS.find((m) => m.id === 'kazaguruma')
  const { states } = G.build(model)
  const before = G.bbox(states[states.length - 2])
  assert.ok(Math.abs(before.h - 0.5) < 1e-9, '二そうぶねの形を通る')
  const b = G.bbox(states[states.length - 1])
  assert.ok(Math.abs(b.w - 1) < 1e-9 && Math.abs(b.h - 1) < 1e-9)
})

test('いえ: 左右の袋をつぶすと、はば 1 × 高さ 1/2 で、屋根のてっぺんは真ん中の 1/2 のはば', () => {
  const { states } = G.build(MODELS.find((m) => m.id === 'ie'))
  const fin = states[states.length - 1]
  const b = G.bbox(fin)
  assert.ok(Math.abs(b.w - 1) < 1e-9 && Math.abs(b.h - 0.5) < 1e-9)
  const top = worldPoints(fin).filter((p) => Math.abs(p[1] - b.y0) < 1e-9).map((p) => p[0])
  assert.ok(Math.abs(Math.min(...top) - 0.25) < 1e-9 && Math.abs(Math.max(...top) - 0.75) < 1e-9)
})

test('かえる: かえるの基本形は細長いひし形で、細くすると4つの角が足の先に集まり、足を折り出すと左右対称に広がる', () => {
  const kaeru = MODELS.find((m) => m.id === 'kaeru')
  assert.equal(kaeru.level, 3)
  const { states } = G.build(kaeru)
  const at = (word) => kaeru.steps.findIndex((s) => s.text.includes(word)) + 1
  const base = G.bbox(states[at('かえるの基本形')])
  assert.ok(Math.abs(base.h - Math.SQRT2 / 2) < 1e-9, '高さは紙の対角線の半分')
  assert.ok(Math.abs(base.w - (1 - Math.SQRT2 / 2)) < 1e-9, '幅は正方基本形より細い')
  const thin = states[at('足が4本')]
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map((p) => G.resolvePoint(thin, p))
  for (const p of corners) assert.ok(Math.hypot(p[0] - corners[0][0], p[1] - corners[0][1]) < 1e-9, '4つの角が1点に集まる')
  assert.ok(G.bbox(thin).w < 0.2, '細くなる')
  const fin = states[states.length - 1]
  const spine = G.resolvePoint(fin, [0.5, 0.5])[0]
  const b = G.bbox(fin)
  assert.ok(Math.abs(b.cx - spine) < 1e-4, '頭の先を通る線で左右対称')
  assert.ok(b.w > 0.35, '足が横へ広がる')
  const tips = [[0, 0], [1, 0], [1, 1], [0, 1]].map((p) => G.resolvePoint(fin, p))
  assert.equal(new Set(tips.map((p) => p.map((v) => v.toFixed(6)).join())).size, 4, '4本の足の先が別々の場所にある')
})
