// ミツトモシのドット絵の道具 (assets/pix.js) と、主人公・地形・敵の絵 (assets/heroes-art.js・assets/field-art.js) のテスト。
// 絵の見た目そのものは画面で確かめ、ここでは大きさ・形の決まりと、どの向き・こまでも描けることを確かめる
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const PX = require('../assets/pix.js')
const HA = require('../assets/heroes-art.js')
const FA = require('../assets/field-art.js')
const WD = require('../assets/world.js')

const filled = (b) => b.d.filter((v) => v !== PX.EMPTY).length

test('楕円は中心について上下左右が対称に塗られる', () => {
  const b = new PX.Bmp(20, 20).ell(10, 10, 6, 4, '#ff0000')
  for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) {
    assert.equal(b.get(x, y), b.get(19 - x, y))
    assert.equal(b.get(x, y), b.get(x, 19 - y))
  }
  assert.equal(b.get(10, 10), 0xff0000)
  assert.equal(b.get(3, 10), PX.EMPTY)
})

test('塗り方 on はすでに色のある所だけ、under は空いた所だけを塗る', () => {
  const b = new PX.Bmp(4, 1).rect(0, 0, 2, 1, '#111111')
  b.rect(0, 0, 4, 1, '#222222', 'on')
  assert.deepEqual([...b.d], [0x222222, 0x222222, PX.EMPTY, PX.EMPTY])
  b.rect(0, 0, 4, 1, '#333333', 'under')
  assert.deepEqual([...b.d], [0x222222, 0x222222, 0x333333, 0x333333])
})

test('縁取りは色のある所に接する空いた点だけを塗り、元の色は変えない', () => {
  const bmp = new PX.Bmp(5, 5)
  bmp.set(2, 2, '#ffffff')
  bmp.outline(0.5, '#000000')
  assert.equal(bmp.get(2, 2), 0xffffff)
  for (const [x, y] of [[1, 2], [3, 2], [2, 1], [2, 3]]) assert.equal(bmp.get(x, y), 0)
  assert.equal(bmp.get(1, 1), PX.EMPTY)
})

test('左右反転は 2 回で元に戻り、RGBA は空いた点を透明にする', () => {
  const b = new PX.Bmp(3, 1)
  b.set(0, 0, '#102030')
  assert.deepEqual([...b.flipX().flipX().d], [...b.d])
  assert.equal(b.flipX().get(2, 0), 0x102030)
  const rgba = b.rgba()
  assert.deepEqual([...rgba.slice(0, 4)], [0x10, 0x20, 0x30, 255])
  assert.equal(rgba[7], 0)
})

test('8 人の主人公すべてに絵があり、どの向き・こまも決まった大きさで描ける', () => {
  assert.deepEqual(Object.keys(HA.DEFS).sort(), [...WD.HERO_IDS].sort())
  for (const id of WD.HERO_IDS) {
    for (const dir of ['d', 'u', 'r', 'l']) {
      for (const f of [0, 1, 2]) {
        const b = HA.build(id, dir, f)
        assert.equal(b.w, 64); assert.equal(b.h, 80)
        assert.ok(filled(b) > 1200, `${id} ${dir} ${f} が描けている`)
      }
    }
  }
})

test('左向きの絵は右向きの絵の左右反転で、同じ引数なら毎回同じ絵になる', () => {
  for (const id of WD.HERO_IDS) {
    assert.deepEqual([...HA.build(id, 'l', 1).d], [...HA.build(id, 'r', 1).flipX().d])
    assert.deepEqual([...HA.build(id, 'd', 2).d], [...HA.build(id, 'd', 2).d])
  }
})

test('歩きの 2 こまは立ちのこまと違い、左右の足が入れ替わる', () => {
  const stand = HA.build('ken', 'd', 0), a = HA.build('ken', 'd', 1), b = HA.build('ken', 'd', 2)
  assert.notDeepEqual([...a.d], [...stand.d])
  assert.notDeepEqual([...a.d], [...b.d])
})

test('横向きの口は顔の縁から内側にあり、前（右）どなりは肌の色になる', () => {
  for (const id of WD.HERO_IDS) {
    const d = HA.DEFS[id]
    const b = HA.build(id, 'r', 0)
    const skin = PX.hex(d.skin)
    const isMouth = (v) => [PX.hex('#8a2a32'), PX.hex('#e8808a'), PX.hex(d.lip || '#c8606a')].includes(v)
    let n = 0
    for (let y = 34; y <= 39; y++) {
      for (let x = 30; x < 48; x++) {
        if (!isMouth(b.get(x, y))) continue
        n++
        const right = b.get(x + 1, y)
        assert.ok(right === skin || isMouth(right), `${id} の口 (${x}, ${y}) の右が肌か口`)
      }
    }
    assert.ok(n >= 2, `${id} の横向きに口がある`)
  }
})

test('どの区画の地形も、どのエリアの色でも 1 マス 64 点で、すき間なく塗られる', () => {
  for (const [id, room] of Object.entries(WD.ROOMS)) {
    const b = FA.room(room.rows, { lit: true, opened: false, gateG: false, gateB: id === 'yashiro' }, room.area, room.at[0] * WD.COLS, room.at[1] * WD.ROWS)
    assert.equal(b.w, WD.COLS * FA.T, id)
    assert.equal(b.h, WD.ROWS * FA.T, id)
    assert.equal(filled(b), b.w * b.h, `${id} に塗り残しがない`)
  }
})

test('すべての敵とボスに絵がある', () => {
  for (const [k, d] of Object.entries(WD.ENEMIES)) {
    if (d.ai === 'boss') assert.equal(typeof FA.BOSS_ART[k], 'function', k)
    else assert.equal(typeof FA.ENEMY[k], 'function', k)
  }
})

test('敵とボスはどの姿でも描け、当たったときの白い写しは同じ形になる', () => {
  const states = [{}, { sq: 3 }, { aim: true }, { puff: 3 }, { crouch: true, dir: 'l', glow: true }]
  for (const [k, make] of Object.entries(FA.ENEMY)) {
    for (const st of states) {
      const b = make(st)
      assert.ok(filled(b) > 300, k)
      const w = FA.flash(b)
      assert.equal(filled(w), filled(b))
    }
  }
  for (const make of Object.values(FA.BOSS_ART)) {
    for (const st of [{}, { tired: true }, { open: true, blink: true }]) assert.ok(filled(make(st)) > 5000)
  }
})
