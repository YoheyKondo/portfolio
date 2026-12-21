// 絵の道具 (assets/pixel.js)・敵の絵 (assets/enemies.js)・主人公の画像の情報 (assets/heroes.js) のテスト。npm test で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const P = require('../assets/pixel.js')
const E = require('../assets/enemies.js')
const H = require('../assets/heroes.js')

// PNG の幅と高さ（IHDR）を読む
const pngSize = (file) => {
  const b = readFileSync(new URL('../' + file, import.meta.url))
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }
}

test('輪郭: 塗った形のまわりを 1 点の暗い線で囲み、下側は 2 点の太さにする', () => {
  const img = P.create(9, 9)
  P.rect(img, 3, 3, 3, 3, '#ffffff')
  P.outline(img, '#2a1838', null, true)
  const at = (x, y) => Array.from(img.data.slice((y * 9 + x) * 4, (y * 9 + x) * 4 + 4))
  assert.deepEqual(at(4, 2), [42, 24, 56, 255], '上')
  assert.deepEqual(at(2, 4), [42, 24, 56, 255], '左')
  assert.deepEqual(at(4, 7), [42, 24, 56, 255], '下の 2 点目')
  assert.equal(at(1, 4)[3], 0, '2 点目は下だけ')
  assert.deepEqual(at(4, 4), [255, 255, 255, 255], '中は塗ったまま')
})

test('玉の塗りは左上が明るく、右下が暗い', () => {
  const ramp = ['#ffffff', '#aaaaaa', '#555555', '#000000']
  const img = P.create(20, 20)
  P.ball(img, 10, 10, 8, 8, ramp)
  const lum = (x, y) => img.data[(y * 20 + x) * 4]
  assert.ok(lum(6, 6) > lum(14, 14))
})

test('左右反転は、同じ形を鏡に写す', () => {
  const img = P.create(4, 1)
  P.set(img, 0, 0, [255, 0, 0])
  const m = P.mirror(img)
  assert.equal(m.data[3 * 4], 255)
  assert.equal(m.data[3], 0)
})

test('影の分身の色は、明るさの順を保ったまま紫の段に置き換わる', () => {
  const dark = P.shadowColor(10, 10, 10)
  const light = P.shadowColor(250, 250, 250)
  assert.ok(dark[0] + dark[1] + dark[2] < light[0] + light[1] + light[2])
  for (const c of [dark, light]) assert.ok(c[2] >= c[0] && c[2] >= c[1], '青みのある紫')
  const out = P.shadowize(new Uint8ClampedArray([255, 255, 255, 0, 20, 20, 20, 255]))
  assert.equal(out[3], 0, '透明な点は透明のまま')
  assert.equal(out[7], 255)
})

test('敵の絵はどれもこまの大きさがそろい、輪郭がある', () => {
  for (const [name, make] of Object.entries(E)) {
    if (typeof make !== 'function') continue
    const frames = make()
    assert.ok(frames.length >= 1, name)
    for (const f of frames) {
      assert.equal(f.w, frames[0].w, name)
      assert.equal(f.h, frames[0].h, name)
      let line = 0
      let filled = 0
      for (let i = 0; i < f.data.length; i += 4) {
        if (!f.data[i + 3]) continue
        filled++
        if (f.data[i] === 42 && f.data[i + 1] === 24 && f.data[i + 2] === 56) line++
      }
      assert.ok(filled > 40 && line > 10, name)
    }
  }
})

test('主人公のこまは画像の中に収まり、頭の中心と足もとがこまの中にある', () => {
  const need = ['idleA', 'idleB', 'walk', 'run', 'dash', 'jumpUp', 'jumpTop', 'jumpDown', 'atk1', 'atk2', 'atk3', 'fin', 'sk1', 'sk2', 'sk3', 'hurtS', 'hurtL', 'stun', 'ko', 'win', 'joy', 'item', 'rest']
  for (const [id, s] of Object.entries(H.SPRITES)) {
    const size = pngSize(s.img)
    for (const name of need) {
      const f = s.frames[name]
      assert.ok(f, `${id} ${name}`)
      const [x, y, w, h, ax, ay] = f
      assert.ok(x >= 0 && y >= 0 && x + w <= size.w && y + h <= size.h, `${id} ${name} が画像の外`)
      assert.ok(ax >= 0 && ax <= w && ay === h, `${id} ${name} の基準点`)
    }
    for (const n of [1, 2]) {
      const c = pngSize(s.img.replace('.png', '-clear' + n + '.png'))
      assert.ok(c.w >= 100 && c.h >= 150, `${id} のクリアの立ち絵 ${n}`)
    }
    const talk = pngSize(s.talk)
    assert.deepEqual(talk, { w: H.TALK_W * H.TALK.length, h: H.TALK_H }, `${id} の立ち絵`)
  }
})

test('ライバル 4 人の弾とコウモリの絵があり、6 人とも技の光の色を持つ', () => {
  for (const k of ['heart', 'star', 'aqua', 'fire', 'bell', 'batShot']) {
    const list = E[k]()
    assert.ok(list.length >= 1, k)
    for (const img of list) assert.ok(img.w >= 12 && img.h >= 10 && img.data.some((v, i) => i % 4 === 3 && v > 0), k)
  }
  for (const id of Object.keys(H.SPRITES)) {
    assert.ok(H.FX[id], id)
    for (const ramp of [H.FX[id].slash, H.FX[id].fin]) assert.ok(ramp.length === 4 && ramp.every((c) => /^#[0-9a-f]{6}$/.test(c)), id)
  }
})
