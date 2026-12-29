import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const Input = require('../assets/input.js')
const P = require('../assets/shooter.js')
const U = require('../../ugoki/ugoki.js')
const Batch = require('../assets/batch.js')
const source = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')

test('縦の上下に 48 と 76 を残して収まり、高密度の画面でも画素倍率は 2 まで', () => {
  for (const [w, h, safe] of [[360, 800, 48], [375, 667, 20], [375, 812, 84], [393, 852, 93], [430, 932, 93]]) {
    const room = h - safe - 48 - 76
    const view = Input.viewport(w, room, 3, true)
    assert.equal(view.ratio, 2)
    assert.ok(view.width * view.scale <= w + 0.001)
    assert.ok(view.height * view.scale <= room + 0.001)
    assert.ok(view.scale * Input.layer(true, 318).scale * view.ratio <= 2.2)
    for (const z of [0.02, 0.45, 0.95]) {
      const e = Input.enemy({ x: 237, z }, 'kiri', view)
      assert.ok(e.y >= 170 && e.y < 400)
      assert.ok(34 * 1.1 * e.scale * view.scale >= 36)
    }
  }
  assert.equal(Input.viewport(1280, 720, 1, false).width, 480)
})

test('撃ち手の表示は縦横とも拡大し、接地と照準の座標を維持する', () => {
  const vertical = Input.layer(true, 318), horizontal = Input.layer(false, 267)
  assert.equal(vertical.scale, 0.88)
  assert.equal(horizontal.scale, 1.1)
  assert.equal(Input.world(vertical, [100, 318])[1], 554)
  assert.deepEqual(Input.world(horizontal, [0, 267]), [0, 267])
  for (const layer of [vertical, horizontal]) {
    const target = [240, 177], result = Input.world(layer, Input.local(layer, target))
    assert.ok(result.every((v, i) => Math.abs(v - target[i]) < 1e-8))
  }
})

test('縦の初弾は指の位置、その後は 40 点上を狙う。石垣・画面左端・マウスを分ける', () => {
  const view = Input.viewport(405, 630, 3, true)
  const rect = { width: 405, height: 630, left: 10, top: 30 }
  const pointer = (x, y, first, pointerType = 'touch') => Input.pointer(rect, view, { clientX: x, clientY: y, pointerType }, first)
  const down = pointer(245, 282, true), move = pointer(245, 282, false)
  assert.ok(Math.abs((down.point[1] - move.point[1]) * view.scale - 40) < 1e-8)
  assert.deepEqual(pointer(245, 282, false, 'mouse').point, down.point)
  assert.equal(pointer(90, 43, false).point[1], 0)
  assert.equal(pointer(16, 510, true).ignore, true)
  assert.equal(pointer(40, 510, true).peek, true)
  assert.equal(move.peek, false)
  assert.ok(down.assist * view.scale >= 22)
})

test('追加した処理は通信が切れても起動し、タイピングの記録とコードは保持する', () => {
  for (const file of ['assets/input.js', 'assets/batch.js', 'assets/kana.js', 'assets/words.js']) {
    assert.ok(source('index.html').includes('src="' + file + '"'))
    assert.ok(source('sw.js').includes("'" + file + "'"))
  }
  assert.ok(source('index.html').includes('class="pick controls" hidden'))
  assert.ok(!source('assets/game.js').includes("getItem(R.STORE + '.mode')"))
})

for (const hero of ['momiji', 'rin', 'kohaku', 'ginba_rino']) {
  const data = JSON.parse(source('assets/rig/' + hero + '/rig.json'))
  function make(compression) {
    const motion = { ...data.motion, compression }
    return P.model(U.createRig(data.parts), { ...data, motion })
  }
  test(hero + ' の圧縮は上下の揺れより先に頂点を迎え、袖や背中、照準を動かさない', () => {
    const response = (compression) => {
      const m = make(compression), p = P.pose(), target = [332, 97]
      const step = () => P.move(m, p, 1 / 240, { exposed: true, target })
      for (let i = 0; i < 160; i++) step()
      P.kick(p, hero, 1, target)
      let peak = 0, low = 0, compressionAt = 0, lowAt = 0, muzzle
      for (let j = 1; j <= 360; j++) {
        step()
        const { mesh, weights } = m.cloth
        if (j === 6) muzzle = P.point(m, p, 'gun', m.muzzle)
        if (!m.rig.part('chest').mesh) continue
        weights.forEach((weight, i) => {
          if (!weight) assert.deepEqual(mesh.src[i], mesh.dst[i])
        })
        const index = 4 * (mesh.cols + 1) - 1
        const dx = mesh.src[index][0] - mesh.dst[index][0] - 3.2 * m.motion.bounce * (p.fabric + (p.trailing - p.fabric) * m.cloth.delay[index])
        if (dx > peak) { peak = dx; compressionAt = j }
        if (p.fabric > low) { low = p.fabric; lowAt = j }
      }
      assert.equal(p.squeeze, 0)
      assert.equal(m.rig.part('chest').mesh, null)
      return { peak, lowAt, compressionAt, muzzle }
    }
    const normal = response(data.motion.compression), large = response(0.15)
    assert.ok(normal.compressionAt > 0 && normal.compressionAt < normal.lowAt)
    assert.ok(normal.peak > 3 && large.peak > 2 * normal.peak)
    assert.deepEqual(large.muzzle, normal.muzzle)
    assert.throws(() => make(0.17), /圧縮/)
  })

  test(hero + ' の縦画面で足元と照準を合わせ、銃が上がるまで弾道を待つ', () => {
    const m = make(0.16), p = P.pose(), target = [216, -115]
    const step = (exposed) => P.move(m, p, 1 / 120, { portrait: true, exposed, target })
    step(false)
    P.kick(p, hero, 0, target)
    let fired = false
    for (let i = 0; i < 120; i++) {
      step(i < 60)
      const ground = P.ground(m, p), layer = Input.layer(true, ground)
      if (ground >= 267) assert.equal(Input.world(layer, [100, ground])[1], 554)
      if (!P.barrelOut(p)) continue
      fired = true
      assert.equal(p.stance, 'aim')
      assert.ok(p.sight >= 0.78)
      const tip = P.point(m, p, 'gun', m.muzzle)
      const world = Input.world(layer, tip)
      assert.ok(Math.abs(Input.local(layer, world)[1] - tip[1]) < 1e-8)
    }
    assert.ok(fired)
    assert.equal(p.stance, 'cover')
    P.move(m, p, 1 / 60, { exposed: true, portrait: true, reduce: true })
    assert.equal(p.squeeze, 0)
    assert.equal(p.pressure, 0)
  })

  test(hero + ' の関節・毛束・身頃が一つの頂点列に収まり、描画装置がない場合も継続できる', () => {
    const m = make(0.16), p = P.pose()
    // 原画の縦横比と余白も配信データのまま検査する。
    const size = (file) => {
      const bytes = readFileSync(new URL('../assets/rig/' + hero + '/' + file, import.meta.url))
      assert.equal(bytes.toString('ascii', 12, 16), 'VP8X')
      return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 }
    }
    m.atlas = size('atlas.webp')
    m.sources = new Map(data.parts.map((part) => [part.id, part]))
    for (const key of Object.keys(data.poses)) m.frames[key] = { body: size(data.poses[key].file) }
    const page = Batch.layout(m)
    assert.ok(page.height <= 2048)
    const emit = Batch.geometry(U, m, page)
    for (let i = 0; i < 180; i++) {
      if (i >= 28 && i < 120 && !(i % 5)) P.kick(p, hero, i / 60, [248, -87])
      P.move(m, p, 1 / 60, { portrait: true, exposed: i < 120 })
      const frame = P.frame(m, p), batch = emit(frame)
      assert.ok(batch.length > 0 && batch.length <= 4096 * 8 && batch.length % 24 === 0 && batch.every(Number.isFinite))
      assert.equal(Batch.draw(null, m, frame, 1, 0, 0), false)
      const mesh = m.rig.part('chest').mesh
      if (!mesh) continue
      for (let j = mesh.cols + 1; j < mesh.dst.length; j++) {
        assert.ok(mesh.dst[j][1] > mesh.dst[j - mesh.cols - 1][1])
        if (j % (mesh.cols + 1)) assert.ok(mesh.dst[j][0] > mesh.dst[j - 1][0])
      }
    }
  })
}
