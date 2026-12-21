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

test('乗り物は50種類以上あり、どの仲間にも4台以上ある', () => {
  assert.ok(V.VEHICLES.length >= 50, `${V.VEHICLES.length}種類`)
  for (const g of V.GROUPS) assert.ok(V.VEHICLES.filter((v) => v.group === g.id).length >= 4, g.id)
})

test('名前は重ならない', () => {
  const names = V.VEHICLES.map((v) => v.name)
  assert.equal(new Set(names).size, names.length)
})

test('図鑑に出す文（名前・読み・音・紹介・使われ方・ヒント・豆知識）がそろっている', () => {
  for (const v of V.VEHICLES) {
    for (const k of ['name', 'yomi', 'intro', 'hint', 'trivia']) {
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

test('byId・groupOf・soundOf は知らない id に null を返す', () => {
  assert.equal(V.byId('ambulance').name, '救急車')
  assert.equal(V.groupOf('ambulance').id, 'kinkyu')
  assert.equal(V.soundOf('ambulance').word, 'ピーポー ピーポー')
  assert.equal(V.byId('ufo'), null)
  assert.equal(V.groupOf('ufo'), null)
  assert.equal(V.soundOf('ufo'), null)
  assert.equal(V.isSoundLead('ufo'), false)
})

test('どの乗り物の音の種類にも、聞こえ方の言葉と楽譜がある', () => {
  for (const v of V.VEHICLES) {
    assert.ok(V.SOUNDS[v.sound]?.word && V.SOUNDS[v.sound]?.note, `${v.id}: ${v.sound}`)
    assert.ok(S.RECIPES[v.sound], `${v.id}: ${v.sound} の楽譜`)
  }
  for (const k of Object.keys(S.RECIPES)) assert.ok(V.SOUNDS[k], `楽譜 ${k} の聞こえ方`)
})

test('音の問題の正解にする乗り物は、音の種類ごとにちょうど1台', () => {
  const leads = V.VEHICLES.filter((v) => V.isSoundLead(v.id))
  assert.equal(leads.length, new Set(V.VEHICLES.map((v) => v.sound)).size)
  assert.equal(new Set(leads.map((v) => v.sound)).size, leads.length)
  assert.equal(V.isSoundLead('ambulance'), true)
  assert.equal(V.isSoundLead('ladder'), false)
})

test('どの乗り物にも、よこから・はたらく場面・アップの3枚のイラストがあり、viewBox つきの SVG になる', () => {
  assert.deepEqual([...P.ids].sort(), [...ids].sort())
  assert.equal(P.VIEWS.length, 3)
  for (const id of ids) {
    for (const view of [0, 1, 2]) {
      const s = P.svg(id, '', view)
      assert.ok(s.startsWith('<svg') && s.endsWith('</svg>'), `${id} ${view}`)
      assert.match(s, /viewBox="[\d.-]+ [\d.-]+ [\d.]+ [\d.]+"/, `${id} ${view}`)
    }
    assert.notEqual(P.svg(id, '', 1), P.svg(id, '', 0), `${id} のはたらく場面は、よこからと違う絵`)
  }
})

test('アップの切り取り範囲は絵の中に収まり、背景の場面は用意したものから選ぶ', () => {
  for (const id of ids) {
    const m = P.meta[id]
    const [x, y, w] = m.crop
    const h = w * P.H / P.W
    assert.ok(x >= 0 && y >= 0 && x + w <= P.W && y + h <= P.H + 0.5 && w >= 60, `${id} の切り取り ${m.crop}`)
    assert.ok(P.scenes.includes(m.scene), `${id} の場面 ${m.scene}`)
  }
})

test('どの仲間にも、仲間の目印の絵がある', () => {
  for (const g of V.GROUPS) assert.ok(P.emblem(g.id).startsWith('<svg'), g.id)
  assert.equal(P.emblem('ufo'), '')
})

test('絵は名前を渡すと読み上げ用の名前になり、渡さないと読み上げない飾りになる', () => {
  assert.match(P.svg('car', '乗り物の絵'), /role="img" aria-label="乗り物の絵"/)
  assert.match(P.svg('car'), /aria-hidden="true"/)
  assert.ok(!P.svg('car', '<b>"x"</b>').includes('<b>'))
  assert.equal(P.svg('ufo'), '')
})

test('クイズの絵の問題で答えがばれないよう、どの絵の中にも乗り物の名前の文字を描かない', () => {
  for (const v of V.VEHICLES) for (const view of [0, 1, 2]) assert.ok(!P.svg(v.id, '', view).includes(v.name), `${v.id} ${view}`)
})

test('どの音の種類にも楽譜があり、長さは1秒から5秒のあいだ', () => {
  for (const id of Object.keys(S.RECIPES)) {
    assert.ok(Array.isArray(S.RECIPES[id]) && S.RECIPES[id].length > 0, id)
    const d = S.duration(id)
    assert.ok(d >= 1 && d <= 5, `${id}: ${d}秒`)
  }
  assert.equal(S.duration('ufo'), 0)
})

test('音のどの部分も、開始が0秒以上・長さと音量が正で、周波数は耳に聞こえる範囲（30Hz〜8kHz）に収まる', () => {
  for (const id of Object.keys(S.RECIPES)) {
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
  const kinds = new Set(S.RECIPES.fire.map((e) => e.k))
  assert.ok(kinds.has('tone') && kinds.has('bell'))
})

test('ブラウザの外では音を鳴らせず、play は false を返す', () => {
  assert.equal(S.play('ambulance'), false)
  assert.equal(S.playing(), null)
})
