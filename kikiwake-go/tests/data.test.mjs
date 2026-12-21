// キキワケ号の乗り物データ・絵・音 (assets/vehicles.js, pictures.js, sounds.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const V = require('../assets/vehicles.js')
const P = require('../assets/pictures.js')
const S = require('../assets/sounds.js')

const ids = V.VEHICLES.map((v) => v.id)

test('乗り物の id は重ならず、どれも決まった仲間のどれかに入っている', () => {
  assert.equal(new Set(ids).size, ids.length)
  const groups = new Set(V.GROUPS.map((g) => g.id))
  for (const v of V.VEHICLES) assert.ok(groups.has(v.group), `${v.id} の仲間 ${v.group}`)
})

test('どの仲間にも乗り物が1台以上あり、4択の選択肢が作れるだけの台数がある', () => {
  for (const g of V.GROUPS) assert.ok(V.VEHICLES.some((v) => v.group === g.id), g.id)
  assert.ok(V.VEHICLES.length >= 4)
})

test('図鑑に出す文（名前・読み・音・紹介・使われ方・ヒント・豆知識）がそろっている', () => {
  for (const v of V.VEHICLES) {
    for (const k of ['name', 'yomi', 'sound', 'soundNote', 'intro', 'hint', 'trivia']) {
      assert.ok(typeof v[k] === 'string' && v[k].length > 0, `${v.id}.${k}`)
    }
    assert.ok(Array.isArray(v.usage) && v.usage.length >= 2, `${v.id}.usage`)
  }
})

test('クイズのヒントには、その乗り物の名前も読みも書かれていない（答えがばれない）', () => {
  for (const v of V.VEHICLES) {
    assert.ok(!v.hint.includes(v.name), `${v.id} のヒントに名前`)
    assert.ok(!v.hint.includes(v.yomi), `${v.id} のヒントに読み`)
  }
})

test('ヒントは乗り物ごとに違う文になっている', () => {
  const hints = V.VEHICLES.map((v) => v.hint)
  assert.equal(new Set(hints).size, hints.length)
})

test('byId と groupOf は知らない id に null を返す', () => {
  assert.equal(V.byId('ambulance').name, '救急車')
  assert.equal(V.groupOf('ambulance').id, 'kinkyu')
  assert.equal(V.byId('ufo'), null)
  assert.equal(V.groupOf('ufo'), null)
})

test('どの乗り物にも絵があり、viewBox つきの SVG になる', () => {
  for (const id of ids) {
    const s = P.svg(id)
    assert.ok(s.startsWith('<svg') && s.endsWith('</svg>'), id)
    assert.ok(s.includes(`viewBox="0 0 ${P.W} ${P.H}"`), id)
  }
  assert.deepEqual([...P.ids].sort(), [...ids].sort())
})

test('絵は名前を渡すと読み上げ用の名前になり、渡さないと読み上げない飾りになる', () => {
  assert.match(P.svg('car', '乗り物の絵'), /role="img" aria-label="乗り物の絵"/)
  assert.match(P.svg('car'), /aria-hidden="true"/)
  assert.ok(!P.svg('car', '<b>"x"</b>').includes('<b>'))
  assert.equal(P.svg('ufo'), '')
})

test('クイズの絵の問題で答えがばれないよう、絵の中に乗り物の名前の文字を描かない', () => {
  for (const v of V.VEHICLES) assert.ok(!P.svg(v.id).includes(v.name), v.id)
})

test('どの乗り物にも音があり、長さは1秒から5秒のあいだ', () => {
  for (const id of ids) {
    assert.ok(Array.isArray(S.RECIPES[id]) && S.RECIPES[id].length > 0, id)
    const d = S.duration(id)
    assert.ok(d >= 1 && d <= 5, `${id}: ${d}秒`)
  }
  assert.equal(S.duration('ufo'), 0)
})

test('音のどの部分も、開始が0秒以上・長さと音量が正で、周波数は耳に聞こえる範囲（30Hz〜8kHz）に収まる', () => {
  for (const id of ids) {
    for (const e of S.RECIPES[id]) {
      assert.ok(e.t >= 0, `${id} t`)
      assert.ok(e.gain > 0 && e.gain <= 1, `${id} gain`)
      if (e.k === 'bell') assert.ok(e.decay > 0, `${id} decay`)
      else assert.ok(e.dur > 0, `${id} dur`)
      for (const f of S.frequencies(e)) assert.ok(f >= 30 && f <= 8000, `${id}: ${f}Hz`)
      if (e.k === 'tone') {
        assert.equal(e.path[0][0], 0, `${id} path の始まり`)
        assert.ok(e.path.at(-1)[0] <= e.dur + 1e-9, `${id} path が長さを超えない`)
      }
    }
  }
})

test('救急車の音は、960Hz と 770Hz の2つの高さを交互に鳴らす', () => {
  const fs = S.RECIPES.ambulance.map((e) => e.path[0][1])
  assert.deepEqual(fs, [960, 770, 960, 770, 960, 770])
})

test('消防車の音には、サイレンに鐘（カンカン）が重なっている', () => {
  const kinds = new Set(S.RECIPES.firetruck.map((e) => e.k))
  assert.ok(kinds.has('tone') && kinds.has('bell'))
})

test('ブラウザの外では音を鳴らせず、play は false を返す', () => {
  assert.equal(S.play('ambulance'), false)
  assert.equal(S.playing(), null)
})
