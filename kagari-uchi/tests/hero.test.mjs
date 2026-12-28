// 背中側の主人公の部位の表 (assets/hero.js) のテスト。絵は描かず（ブラウザが要るため）、表の形だけを確かめる
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const H = require('../assets/hero.js')
const U = require('../../ugoki/ugoki.js')

// 揺らしてよいのは髪・服の裾・小物と、呼吸と反動による胴・腕・頭の動きだけ（依頼の方針。体の部位だけを揺らす部位は作らない）
const ALLOWED = /^(body|arm_[lr]|gun|head|hair_top|hair_back_base|hair_back_\d|hair_side_[lr]|earring_[lr]|braid_[lr]|bow|ribbon_[lr])$/

for (const hero of ['momiji', 'rin']) {
  test(`${hero}: 部位の表はウゴキのリグに組め、親・房の根元がそろっている`, () => {
    const defs = H.rigDefs(hero, () => null)
    const ids = defs.map((d) => d.id)
    assert.equal(new Set(ids).size, ids.length, 'id は重ならない')
    for (const d of defs) {
      assert.match(d.id, ALLOWED, `${d.id} は決めた部位のどれか`)
      if (d.parent) assert.ok(ids.includes(d.parent), `${d.id} の親 ${d.parent}`)
      if (d.strand) assert.deepEqual(d.strand.points[0], d.pivot, `${d.id} の房は軸から始まる`)
      assert.ok(d.pivot.every((v, i) => v >= 0 && v <= H.SHEET[i]), `${d.id} の軸はキャンバスの中`)
    }
    const rig = U.createRig(defs)
    rig.resetPhysics()
    rig.update(0.016)
    assert.ok(rig.part('gun') && rig.part('arm_r'), '銃は右腕に付く')
    assert.equal(rig.part('gun').parent, 'arm_r')
  })
}

test('game.js は ugoki.js より後に hero.js を読み、sw.js が ugoki.js を保存する', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.ok(html.indexOf('src="../ugoki/ugoki.js"') < html.indexOf('src="assets/hero.js"'))
  assert.ok(html.indexOf('src="assets/hero.js"') < html.indexOf('src="assets/game.js"'))
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
  for (const f of ['../ugoki/ugoki.js', 'assets/kana.js', 'assets/words.js', 'assets/rules.js', 'assets/hero.js', 'assets/art.js', 'assets/audio.js', 'assets/game.js']) {
    assert.ok(sw.includes(`'${f}'`), `${f} を PRECACHE に入れる`)
    assert.ok(html.includes(`src="${f}"`), `${f} を読む`)
  }
})
