// 主人公の部位と、斜め撃ち・遮蔽・装填のテスト。描画に依存しない座標で確認する。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const H = require('../assets/hero.js')
const U = require('../../ugoki/ugoki.js')

// 揺らしてよいのは髪・服の裾・小物と、呼吸と反動による胴・腕・頭の動きだけ（依頼の方針。体の部位だけを揺らす部位は作らない）
const ALLOWED = /^(body|arm_[lr]|hand_r|peony|gun|head|hair_top|hair_back_base|hair_back_\d|hair_side_[lr]|earring_[lr]|braid_[lr]|bow|ribbon_[lr])$/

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

const P = require('../assets/shooter.js')
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
for (const hero of ['momiji', 'rin']) {
  const path = 'assets/rig/' + hero + '/'
  const read = (file) => readFileSync(new URL('../' + path + file, import.meta.url))
  const data = JSON.parse(read('rig.json'))
  const make = () => P.model(U.createRig(data.parts), data)
  test(hero + ' の本番素材は透過 PNG で、大きさ・親子・保存先がそろう', () => {
    assert.deepEqual(U.validateManifest(data), [])
    assert.deepEqual(data.canvas, [1024, 1434])
    assert.ok(sw.includes(path + 'rig.json'))
    const { rig } = make()
    for (const id of ['body', 'arm_l', 'arm_r', 'hand_r', 'gun', 'head', 'hair_top', 'hair_back_1', 'hair_back_2', 'hair_back_3']) {
      assert.ok(rig.part(id), id)
    }
    assert.equal(rig.part('gun').parent, 'arm_r')
    assert.deepEqual(rig.part('gun').pivot, rig.part('hand_r').pivot)
    assert.ok(rig.part('gun').z < rig.part('hand_r').z)
    for (const part of data.parts) {
      assert.match(part.id, ALLOWED)
      assert.ok(sw.includes(path + part.file))
      const png = read(part.file)
      assert.equal(png.toString('ascii', 1, 4), 'PNG')
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], data.canvas)
      assert.equal(png[25], 6, 'RGBA')
      for (const p of [part.pivot, ...(part.strand?.points || []), data.muzzle, data.chamber, data.barrel]) {
        assert.ok(p.every((v, i) => v >= 0 && v < data.canvas[i]))
      }
    }
  })
  test(hero + ' は狙いを変えても握りがずれず、銃身の延長に標的がある', () => {
    const m = make(), p = P.pose()
    for (const target of [[270, 108], [430, 180], [330, 134]]) {
      for (let i = 0; i < 45; i++) P.move(m, p, 1 / 60, { target, exposed: true, reduce: true })
      const grip = m.rig.part('gun').pivot
      const at = (v) => P.point(m, p, 'gun', v)
      const hand = P.point(m, p, 'hand_r', grip)
      assert.ok(Math.hypot(at(grip)[0] - hand[0], at(grip)[1] - hand[1]) < 0.01)
      const [x, y] = at(m.muzzle), [bx, by] = at(data.barrel)
      assert.ok(x > bx && x < target[0])
      assert.ok(Math.abs(y + (target[0] - x) * (y - by) / (x - bx) - target[1]) < 1)
    }
  })
  test(hero + ' は発砲後に隠れ、動きを減らしたときは髪の遅れと呼吸を止める', () => {
    const m = make(), p = P.pose()
    P.kick(p, hero, 0, [350, 130])
    P.move(m, p, 0.016, { exposed: true, wind: 1 })
    assert.ok(P.point(m, p, 'gun', m.muzzle)[1] < 226)
    const hair = m.rig.part('hair_back_2').strand
    for (let i = 0; i < 60; i++) P.move(m, p, 1 / 60, { exposed: false, reload: true, reduce: true })
    assert.ok(p.expo < 0.01 && p.reload > 0.99 && p.recoil < 0.001)
    assert.deepEqual(hair.points, hair.restWorld)
    assert.equal(m.rig.state.breathAmount, 0)
    assert.equal(m.rig.state.idleAmount, 0)
    assert.equal(p.stance, 'reload')
    assert.equal(P.frame(m, p).sway, 0)
    assert.ok(P.frame(m, p).muzzle[1] < 226)
  })
  test(hero + ' は片膝をついて装填し、足を地面に残して構える', () => {
    const m = make(), p = P.pose()
    for (const [progress, expected] of [[0, 'cover'], [0.2, 'reload'], [0.75, 'reload'], [0.94, 'cover']]) {
      P.move(m, p, 1 / 60, { exposed: false, reload: progress > 0, progress, wind: 1 })
      assert.equal(p.stance, expected)
      const f = P.frame(m, p)
      assert.ok(Math.abs(f.y + data.poses[expected].base * f.sy - 267) < 0.01)
      assert.equal(!!f.cartridge, expected === 'reload')
    }
    P.kick(p, hero, 0.2, [280, 150])
    P.move(m, p, 1 / 60, { exposed: true })
    assert.equal(p.stance, 'ready')
    assert.ok(P.frame(m, p).muzzle[0] < 220)
    for (let i = 0; i < 10; i++) P.move(m, p, 1 / 60, { exposed: true })
    assert.equal(p.stance, 'aim')
    assert.equal(P.frame(m, p), null)
    for (let i = 0; i < 15; i++) P.move(m, p, 1 / 60, { exposed: false })
    assert.equal(p.stance, 'cover')
  })
  test(hero + ' は反動中も左手を石垣に置き、右手と銃が同じ角度を保つ', () => {
    const m = make(), p = P.pose()
    for (const target of [[265, 65], [360, 200], [298, 142]]) {
      P.kick(p, hero, 0, target)
      for (let i = 0; i < 25; i++) {
        P.move(m, p, 1 / 60, { exposed: true, target, wind: 0.8 })
        const [x, y] = P.point(m, p, 'arm_l', data.palm)
        assert.ok(Math.hypot(x - 151, y - 226) < 0.001)
        assert.deepEqual(m.rig.part('gun').world, m.rig.part('hand_r').world)
      }
    }
  })
  test(hero + ' のしゃがみ・構え・装填の各原画はオフラインで読める', () => {
    for (const name of ['cover', 'ready', 'reload']) {
      const def = data.poses[name]
      assert.equal(def.file, name + '.webp')
      assert.ok(sw.includes(path + def.file))
      const bytes = read(def.file)
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP')
      assert.equal(bytes.toString('ascii', 12, 16), 'VP8X')
      assert.ok(bytes[20] & 0x10, '透過あり')
      const width = bytes.readUIntLE(24, 3) + 1, height = bytes.readUIntLE(27, 3) + 1
      assert.ok(def.base <= height && def.base > 0)
      for (const [x, y] of [def.muzzle, def.chamber, ...(def.hair || [])]) {
        assert.ok(x >= 0 && x < width && y >= 0 && y < height)
      }
    }
  })
}

test('戦場と射撃のファイルをオフラインで使えるよう保存する', () => {
  for (const file of ['action.js', 'shooter.js', 'field/mist.webp', 'field/foes.webp', 'field/wall.webp']) {
    assert.ok(sw.includes('assets/' + file))
    assert.ok(readFileSync(new URL('../assets/' + file, import.meta.url)).length)
  }
})
