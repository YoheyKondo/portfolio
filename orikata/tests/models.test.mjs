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

test('作品は 56 種類で、むずかしさの 3 段階がそろい、id が重ならない', () => {
  assert.equal(MODELS.length, 56)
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

test('ゆりとあやめ: かえるの基本形から作り、紙の中心を通る縦の線で左右対称。ゆりは細長く、あやめは花びらが横へ広がる', () => {
  for (const id of ['yuri', 'ayame']) {
    const m = MODELS.find((x) => x.id === id)
    assert.equal(m.level, 3, id)
    assert.ok(m.steps.some((s) => s.text.includes('かえるの基本形')), id)
    const { states } = G.build(m)
    const fin = states[states.length - 1]
    const b = G.bbox(fin)
    const center = G.resolvePoint(fin, [0.5, 0.5])
    assert.ok(Math.abs(b.cx - center[0]) < 1e-6, id + ' は左右対称')
    assert.ok(Math.abs(center[1] - b.y1) < 1e-9, id + ' の紙の中心は下の端（茎の根もと）にある')
    const tips = [[0, 0], [1, 0], [1, 1], [0, 1]].map((p) => G.resolvePoint(fin, p))
    assert.equal(new Set(tips.map((p) => p.map((v) => v.toFixed(6)).join())).size, 4, id + ' の4枚の花びらの先は別々の場所')
    for (const t of tips) assert.ok(t[1] < center[1] - 0.01, id + ' の花びらの先は茎の根もとより上')
  }
  const box = (id) => G.bbox(G.build(MODELS.find((x) => x.id === id)).states.at(-1))
  assert.ok(box('yuri').h > 2 * box('yuri').w, 'ゆりは縦に細長いラッパの形')
  assert.ok(box('ayame').w > 0.5, 'あやめは花びらが横へ広がる')
})

test('金魚とうさぎ: ふうせんの表側を作り、裏で上の角に集めた2枚の先を左右対称に外へ開く。うさぎは細くしてから開くので幅がせまい', () => {
  const widths = {}
  for (const id of ['kingyo', 'usagi']) {
    const m = MODELS.find((x) => x.id === id)
    const { states } = G.build(m)
    const open = m.steps.findIndex((s) => s.text.includes('外へ開く'))
    for (const p of [[0, 0], [0, 1]]) {
      const q = G.resolvePoint(states[open], p)
      assert.ok(Math.hypot(q[0] - 0.5, q[1] - 0.5) < 1e-9, id + ': 開くまえは2枚の先が上の角にある')
    }
    const fin = states[states.length - 1]
    const r = G.resolvePoint(fin, [0, 0]), l = G.resolvePoint(fin, [0, 1])
    assert.ok(l[0] < 0.5 && r[0] > 0.5, id + ': 先が左右へ開く')
    assert.ok(Math.abs((0.5 - l[0]) - (r[0] - 0.5)) < 1e-9 && Math.abs(l[1] - r[1]) < 1e-9, id + ': 左右対称')
    assert.match(m.steps[m.steps.length - 1].text, /ふくらませ/)
    widths[id] = G.bbox(fin).w
  }
  assert.ok(Math.abs(widths.kingyo - 0.5) < 1e-9, '金魚は三角基本形と同じ 1/2 の幅')
  assert.ok(Math.abs(widths.usagi - 0.25) < 1e-9, 'うさぎは 1/4 の幅に細くなる')
})

test('立体にする手（form）は、立体の形を持つ作品の最後の手だけにあり、形は変えない', () => {
  const S = require('../assets/solid.js')
  for (const m of MODELS) {
    const forms = m.steps.map((s, i) => (s.kind === 'form' ? i : -1)).filter((i) => i >= 0)
    if (!m.solid) { assert.deepEqual(forms, [], m.id); continue }
    assert.ok(S.SOLIDS[m.solid], m.id + ' の立体 ' + m.solid)
    assert.deepEqual(forms, [m.steps.length - 1], m.id)
    const { states } = G.build(m)
    assert.equal(shapeKey(states.at(-1)), shapeKey(states.at(-2)), m.id)
  }
  assert.deepEqual(MODELS.filter((m) => m.solid).map((m) => m.id).sort(), ['balloon', 'masu'])
})

test('ます: 座ぶとん折りの正方形を、上下の辺を真ん中に合わせて細長くしてから立体にする', () => {
  const masu = MODELS.find((m) => m.id === 'masu')
  const { states } = G.build(masu)
  const blintz = G.bbox(states[4])
  assert.ok(Math.abs(blintz.w - Math.SQRT1_2) < 1e-9 && Math.abs(blintz.h - Math.SQRT1_2) < 1e-9, '座ぶとん折りを回すと 1 辺 1/√2 の正方形')
  const last = G.bbox(states.at(-1))
  assert.ok(Math.abs(last.h - Math.SQRT1_2 / 2) < 1e-9, '上下を真ん中に合わせると高さが半分')
  assert.ok(Math.abs(last.w - Math.SQRT2) < 1e-9, '左右の三角を開くと横はもとの正方形の対角線の長さ')
})

// 2026-12-26 に足した作品
const finOf = (id) => {
  const { states } = G.build(MODELS.find((m) => m.id === id))
  return { states, fin: G.bbox(states.at(-1)) }
}

test('はっぱ: 三角に折って筋の折り目を付け、開くと、もとのひし形のはばにもどり、柄を折った分だけ下が短い', () => {
  const { states, fin } = finOf('happa')
  assert.ok(Math.abs(fin.w - Math.SQRT2) < 1e-9 && fin.h < Math.SQRT2 - 0.05)
  // 筋の折り目は開いたあとも面の分かれ目として残る（三角のときより面が多い）
  assert.ok(states.at(-1).facets.length > states[1].facets.length + 10)
})

test('ボートとこいのぼり: 上と下を真ん中に合わせた細長い形から作る。ボートは 1 × 1/4、こいのぼりは尾を折り返した分だけ短い', () => {
  const boat = finOf('boat').fin
  assert.ok(Math.abs(boat.w - 1) < 1e-9 && Math.abs(boat.h - 0.25) < 1e-9)
  const koi = finOf('koinobori').fin
  assert.ok(Math.abs(koi.w - 0.86) < 1e-9 && Math.abs(koi.h - 0.5) < 1e-9)
})

test('ペンギンとはごいた: どちらも縦長。はごいたは左右対称で、両はしを折ってはばを 0.6 にそろえる', () => {
  const pen = finOf('penguin').fin
  assert.ok(pen.h > 1.5 * pen.w)
  const hago = finOf('hagoita').fin
  assert.ok(hago.h > hago.w && Math.abs(hago.cx - 0.5) < 1e-9 && Math.abs(hago.w - 0.6) < 1e-9)
})

test('とんがりぼうしとかんむり: 三角から作って左右対称。かんむりは角を外へ立てるので、とんがりぼうしより横に広い', () => {
  const hat = finOf('tongari').fin, crown = finOf('kanmuri').fin
  assert.ok(Math.abs(hat.cx - 0.5) < 1e-9 && Math.abs(crown.cx - 0.5) < 1e-9)
  assert.ok(crown.w > hat.w + 0.3)
})

test('アシカ・サギ・にわとり: 凧の形の先を首にすると左の端が右へ寄り、サギの長い首は体より上に出る', () => {
  for (const [id, half] of [['ashika', 4], ['sagi', 6], ['niwatori', 4]]) {
    const { states, fin } = finOf(id)
    const body = G.bbox(states[half])
    assert.ok(fin.x0 > body.x0 + 0.2, id + ' の左の端が短くなる')
  }
  const sagi = finOf('sagi')
  assert.ok(sagi.fin.y0 < G.bbox(sagi.states[6]).y0 - 0.2, 'サギの首は体より上に出る')
})

test('はと: はばたく鳥と同じ鶴の基本形から作るが、羽の先を折るので背が低い', () => {
  const hato = finOf('hato').fin, flap = finOf('flap').fin
  assert.ok(hato.y0 > flap.y0 + 0.2 && hato.h < flap.h)
})

test('うさぎの顔: 左右対称で、2つの耳が顔の上のふち（三角の横の線）より上に出る', () => {
  const { fin } = finOf('usagigao')
  assert.ok(Math.abs(fin.cx - 0.5) < 1e-9)
  assert.ok(fin.y0 < 0.5 - Math.SQRT1_2 / 2 - 0.25)
})

test('いかひこうき: 上の三角を下まで折り下げるので、紙ひこうきより短く、羽を広げた形になる', () => {
  const ika = finOf('ika').fin, plane = finOf('plane').fin
  assert.ok(ika.w < plane.w && ika.h > plane.h)
})
