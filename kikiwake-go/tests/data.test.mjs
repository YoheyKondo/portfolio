// キキワケ号の乗り物データ・絵のファイル・音 (assets/vehicles.js, pics/, sounds.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const V = require('../assets/vehicles.js')
const PICS = fileURLToPath(new URL('../assets/pics/', import.meta.url))
const S = require('../assets/sounds.js')
const R = require('../assets/ruby.js')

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
    const hint = R.plain(v.hint)
    assert.ok(!hint.includes(v.name), `${v.id} のヒントに名前`)
    assert.ok(!hint.includes(v.yomi), `${v.id} のヒントに読み`)
    for (const seg of R.parse(v.hint)) if (seg.rt) assert.ok(!seg.rt.includes(v.yomi), `${v.id} のヒントのふりがなに読み`)
  }
})

test('ヒントは乗り物ごとに違う文になっている', () => {
  const hints = V.VEHICLES.map((v) => v.hint)
  assert.equal(new Set(hints).size, hints.length)
})

test('byId・groupOf・soundOf は知らない id に null を返す', () => {
  assert.equal(V.byId('ambulance').name, '救急車')
  assert.equal(V.groupOf('ambulance').id, 'hataraku')
  assert.equal(V.groupOf('rescue').id, 'kinkyu')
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

/* WebP（RIFF の VP8 / VP8L / VP8X）の幅と高さを読む */
function webpSize(buf) {
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF')
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP')
  const kind = buf.toString('ascii', 12, 16)
  if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1] }
  if (kind === 'VP8X') return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1]
  throw new Error('知らない WebP の形式 ' + kind)
}

test('どの乗り物にも絵がちょうど1枚あり、余分な絵のファイルはない', () => {
  const files = readdirSync(PICS).filter((f) => !f.startsWith('.'))
  assert.deepEqual(files.sort(), ids.map((id) => id + '.webp').sort())
})

test('絵はどれも 320×200 の WebP で、1枚 40KB 以下に収まっている', () => {
  for (const id of ids) {
    const buf = readFileSync(PICS + id + '.webp')
    assert.deepEqual(webpSize(buf), [320, 200], id)
    assert.ok(buf.length <= 40 * 1024, `${id} は ${buf.length} バイト`)
  }
})

test('仲間と並びは、作者の「はたらく車・乗り物 図鑑」とその追加版と同じ（はたらく車50・きんきゅう車4・まちの車10・せんろ8・そらとうみ7・さらにいろいろ41、追加版は8種類ずつ5つの仲間）', () => {
  const count = (g) => V.VEHICLES.filter((v) => v.group === g).length
  assert.deepEqual(V.GROUPS.map((g) => [g.id, count(g.id)]), [
    ['hataraku', 50], ['kinkyu', 4], ['machi', 10], ['senro', 8], ['soraumi', 7], ['motto', 41],
    ['bousai', 8], ['infra', 8], ['kurashi', 8], ['kojo', 8], ['umi', 8]
  ])
  assert.equal(V.VEHICLES.length, 160)
  assert.equal(ids[0], 'ambulance')
  assert.equal(ids[78], 'tug')
  assert.equal(ids[79], 'dmat')
  assert.equal(ids[119], 'icebreaker')
  assert.equal(ids[120], 'bigchemical')
  assert.equal(ids[159], 'cgplane')
})

test('よく似た乗り物（like）は、どれも実在の乗り物を指し、自分自身を指さない', () => {
  for (const v of V.VEHICLES) {
    for (const o of v.like || []) {
      assert.ok(V.byId(o), `${v.id} の like ${o}`)
      assert.notEqual(o, v.id)
    }
  }
})

test('isLookAlike は like のどちら向きでも true になり、似ていない組と知らない id には false', () => {
  assert.equal(V.isLookAlike('postcar', 'mail'), true)
  assert.equal(V.isLookAlike('mail', 'postcar'), true)
  assert.equal(V.isLookAlike('mail', 'ambulance'), false)
  assert.equal(V.isLookAlike('ufo', 'mail'), false)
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
