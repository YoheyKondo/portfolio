// 主人公の部位と、斜め撃ち・遮蔽・装填のテスト。描画に依存しない座標で確認する。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const H = require('../assets/hero.js')
const U = require('../../ugoki/ugoki.js')

// 胸元の布は胸郭に重なる別の絵。発砲の揺れを銃と手の支点には伝えない。
const ALLOWED = /^(bodice|chest|shoulder|body|leg_[lr]|arm_[lr]|hand_[lr]|peony|gun|head|hair_top|hair_back_base|hair_back_\d|hair_side_[lr]|earring_[lr]|braid_[lr]|bow|ribbon_[lr])$/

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
  const soleY = (f, d) => f.y + (d.sole ?? 0) * f.sx * Math.sin(f.tilt) + d.base * f.sy * Math.cos(f.tilt)
  test(hero + ' の全身の部位を透過 WebP 一枚から原寸で取り出せる', () => {
    assert.deepEqual(U.validateManifest(data), [])
    assert.deepEqual(data.canvas, [1024, 1434])
    assert.ok(sw.includes(path + 'rig.json'))
    const { rig } = make()
    for (const id of ['bodice', 'chest', 'shoulder', 'body', 'leg_l', 'leg_r', 'arm_l', 'arm_r', 'hand_l', 'hand_r', 'gun', 'head', 'hair_top', 'hair_back_1', 'hair_back_2', 'hair_back_3']) {
      assert.ok(rig.part(id), id)
    }
    assert.equal(rig.part('gun').parent, 'arm_r')
    assert.deepEqual(rig.part('gun').pivot, rig.part('hand_r').pivot)
    assert.ok(rig.part('gun').z < rig.part('hand_r').z)
    const atlas = read('atlas.webp')
    assert.equal(atlas.toString('ascii', 8, 16), 'WEBPVP8X')
    assert.ok(atlas[20] & 0x10, '透過あり')
    const width = atlas.readUIntLE(24, 3) + 1, height = atlas.readUIntLE(27, 3) + 1
    const boxes = []
    assert.equal(data.parts.length, 21)
    for (const part of data.parts) {
      assert.match(part.id, ALLOWED)
      assert.equal(part.file, 'atlas.webp')
      assert.ok(sw.includes(path + part.file))
      const [u, v, w, h, x, y] = part.rect
      assert.ok(part.rect.every((n) => Number.isInteger(n) && n >= 0))
      assert.ok(w > 0 && h > 0 && u + w <= width && v + h <= height)
      assert.ok(x + w <= data.canvas[0] && y + h <= data.canvas[1])
      for (const [a, b, c, d] of boxes) {
        assert.ok(u + w <= a || v + h <= b || u >= a + c || v >= b + d, part.id + ' の絵が別の部位に重ならない')
      }
      boxes.push(part.rect)
      for (const p of [part.pivot, ...(part.strand?.points || []), data.muzzle, data.chamber, data.barrel]) {
        assert.ok(p.every((v, i) => v >= 0 && v < data.canvas[i]))
      }
    }
  })
  test(hero + ' の背面姿勢は左右の足の間に腰を置き、右肩から銃を構える', () => {
    const { rig } = make()
    const [hipX, hipY] = rig.part('body').pivot
    const [shoulderX, shoulderY] = rig.part('shoulder').pivot
    const [handX] = rig.part('gun').pivot
    assert.ok(data.contacts.leg_l[0] < hipX && hipX < data.contacts.leg_r[0])
    assert.ok(rig.part('leg_l').pivot[0] < hipX && hipX < rig.part('leg_r').pivot[0])
    assert.ok(shoulderY < hipY && hipX < shoulderX && shoulderX < handX)
    assert.ok(handX < data.muzzle[0])
    const [x, y] = data.contacts.waist
    for (const [u, v] of [data.contacts.leg_l, data.contacts.leg_r]) {
      const sole = y + (v - hipY) * data.scale
      assert.ok(Math.abs(sole - data.rise.at(-1).ground) < 3)
      assert.ok(x + (u - hipX) * data.scale > 0)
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
    for (const [progress, expected] of [[0, 'cover'], [0.10, 'draw'], [0.2, 'reload'], [0.75, 'reload'], [0.90, 'draw'], [0.94, 'cover']]) {
      P.move(m, p, 1 / 60, { exposed: false, reload: progress > 0, progress, wind: 1 })
      assert.equal(p.stance, expected)
      const f = P.frame(m, p)
      assert.ok(Math.abs(soleY(f, data.poses[expected]) - 267) < 0.01)
      assert.equal(!!f.cartridge, expected === 'reload')
    }
    P.kick(p, hero, 0.2, [280, 150])
    P.move(m, p, 1 / 60, { exposed: true })
    assert.equal(p.stance, 'sweep')
    assert.ok(P.frame(m, p).muzzle[0] < 220)
    for (let i = 0; i < 17; i++) P.move(m, p, 1 / 60, { exposed: true })
    assert.equal(p.stance, 'aim')
    assert.equal(P.frame(m, p), null)
    for (let i = 0; i < 19; i++) P.move(m, p, 1 / 60, { exposed: false })
    assert.equal(p.stance, 'cover')
  })
  test(hero + ' は斜め前で銃を胸に引き寄せ、膝の位置を保って装填する', () => {
    const m = make(), p = P.pose()
    const chamberX = []
    for (const progress of [0, 0.1, 0.4]) {
      P.move(m, p, 0, { exposed: false, reload: true, progress })
      const f = P.frame(m, p)
      chamberX.push(f.chamber[0])
      assert.equal(P.barrelOut(p), false)
      assert.ok(Math.abs(soleY(f, data.poses[p.stance]) - 267) < 0.01)
    }
    assert.ok(chamberX[0] < chamberX[1] && chamberX[1] < chamberX[2])
    P.move(m, p, 0, { exposed: false, reload: true, progress: 0.9, reduce: true })
    assert.equal(p.stance, 'cover')
  })
  test(hero + ' は立ち上がりの中間原画 16 枚を通り、頭頂を連続して動かして同じ道を戻る', () => {
    const m = make(), p = P.pose(), seq = []
    let last = Infinity
    for (let i = 0; i < 80; i++) {
      P.move(m, p, 1 / 240, { exposed: true })
      if (p.stance !== seq.at(-1)) seq.push(p.stance)
      const f = P.frame(m, p)
      if (!f) continue
      const [cx, cy] = data.poses[p.stance].crown
      const y = f.y + cx * f.sx * Math.sin(f.tilt) + cy * f.sy * Math.cos(f.tilt)
      if (i) assert.ok(Math.abs(last - y) < 2.1, '頭頂が急に飛ばない')
      last = y
    }
    assert.deepEqual(seq, ['cover', 'sweep', 'draw', 'lift', 'ready', 'lean', 'turn', 'press', 'plant', 'drive', 'push', 'extend', 'stride', 'height', 'brace', 'align', 'square', 'aim'])
    const back = []
    for (let i = 0; i < 80; i++) {
      P.move(m, p, 1 / 240, { exposed: false })
      if (p.stance !== back.at(-1)) back.push(p.stance)
    }
    assert.deepEqual(back, seq.reverse())
  })
  test(hero + ' は右足だけ先に踏み出し、着地した靴の横位置と原画の縦横比を保つ', () => {
    const m = make(), p = P.pose()
    const planted = data.rise.find((v) => v.pose === 'turn')
    const [wx] = m.rig.part('body').pivot
    const heel = data.contacts.waist[0] + (data.contacts.leg_r[0] - wx) * data.scale
    assert.ok(Math.abs(planted.footX - heel) < 0.001)
    assert.ok(heel - data.rise[0].footX >= 18)
    let lastFoot = 0
    for (let i = 0; i <= 300; i++) {
      p.lift = i / 300
      P.move(m, p, 0, { exposed: true })
      const f = P.frame(m, p)
      if (!f) continue
      const d = data.poses[p.stance]
      assert.equal(f.sx, d.scale)
      assert.equal(f.sy, d.scale)
      const height = d.head * f.sy
      assert.ok(height >= 42 && height <= 47, p.stance + ' の頭の大きさ')
      assert.ok(Number.isFinite(d.sole))
      const x = f.x + d.sole * f.sx * Math.cos(f.tilt) - d.base * f.sy * Math.sin(f.tilt)
      assert.ok(x >= lastFoot - 0.001 && x <= heel + 0.001, '右足が着地前に後ろへ戻らない')
      if (p.lift >= planted.at) {
        assert.ok(Math.abs(x - heel) < 0.001)
        assert.ok(soleY(f, d) > 265, p.stance + ' の靴が浮かない')
      }
      lastFoot = x
    }
    for (const key of data.rise.slice(0, -1)) {
      p.lift = key.at
      P.move(m, p, 0, { exposed: true })
      assert.equal(p.stance, key.pose)
      const f = P.frame(m, p), d = data.poses[key.pose]
      assert.ok(Math.abs(soleY(f, d) - key.ground) < 0.001, key.pose)
      assert.ok(Math.abs(f.x + d.sole * f.sx * Math.cos(f.tilt) - d.base * f.sy * Math.sin(f.tilt) - key.footX) < 0.001)
    }
  })
  test(hero + ' は 30・60・120 fps で同じ時間に同じ位置を通って構える', () => {
    for (const fps of [30, 60, 120]) {
      const m = make(), p = P.pose()
      for (let i = 1; i <= fps * 0.3; i++) {
        P.move(m, p, 1 / fps, { exposed: true })
        if (i === fps * 0.2) {
          assert.equal(p.stance, 'extend')
          assert.ok(Math.abs(p.lift - 2 / 3) < 1e-6)
        }
      }
      assert.ok(Math.abs(1 - p.lift) < 1e-6)
      assert.equal(p.stance, 'aim')
      for (let i = 0; i < Math.ceil(fps * 0.31); i++) P.move(m, p, 1 / fps, { exposed: false })
      assert.equal(p.lift, 0)
      assert.equal(p.stance, 'cover')
    }
  })
  test(hero + ' は途中で押し直しても腰の上げ下げを続け、動きを減らす場合はすぐ構える', () => {
    const m = make(), p = P.pose()
    P.move(m, p, 0.12, { exposed: true })
    const mid = p.lift
    P.move(m, p, 1 / 60, { exposed: false })
    assert.ok(p.lift < mid && p.lift > mid - 0.08)
    P.move(m, p, 1 / 60, { exposed: true })
    assert.ok(Math.abs(mid - p.lift) < 0.01)
    P.move(m, p, 0, { exposed: true, reduce: true })
    assert.equal(p.stance, 'aim')
    P.move(m, p, 0, { exposed: false, reduce: true })
    assert.equal(p.stance, 'cover')
  })
  test(hero + ' は短いタップでも射撃姿勢まで進み、銃を上に向けている間は弾道を出さない', () => {
    const m = make(), p = P.pose()
    P.kick(p, hero, 0, [350, 110])
    for (let i = 1; i <= 18; i++) {
      P.move(m, p, 1 / 60, { exposed: i < 8, finish: i / 60 < p.finishAt })
      assert.equal(P.barrelOut(p), i >= 7)
    }
    assert.equal(p.stance, 'aim')
    assert.ok(p.expo < 0.25, '見た目が戻る前に遮蔽へ入れる')
  })
  test(hero + ' は照準と反動で両手の大きさが変わらず、両足も滑らない', () => {
    const m = make(), p = P.pose()
    for (const target of [[265, 65], [360, 200], [298, 142]]) {
      P.kick(p, hero, 0, target)
      for (let i = 0; i < 25; i++) {
        P.move(m, p, 1 / 60, { exposed: true, target, wind: 0.8 })
        for (const id of ['hand_l', 'hand_r']) {
          const hand = m.rig.part(id), gun = m.rig.part('gun')
          assert.deepEqual(hand.pivot, gun.pivot)
          assert.deepEqual(hand.sheet, gun.sheet)
          const [a, b, c, d] = hand.sheet
          assert.ok(Math.abs(Math.hypot(a, b) - data.scale) < 1e-6)
          assert.ok(Math.abs(Math.hypot(c, d) - data.scale) < 1e-6)
        }
        for (const id of ['leg_l', 'leg_r']) {
          const [u, v] = data.contacts[id], st = m.rig.state
          const [px, py] = m.rig.sheetPoint(id, u, v)
          assert.ok(Math.hypot(px - st.x - u * st.scale, py - st.y - v * st.scale) < 0.001)
        }
      }
    }
  })
  test(hero + ' は銃を引くと肘、肩、胸郭、毛先が別々に動く', () => {
    const m = make(), p = P.pose(), target = [360, 114]
    const step = () => P.move(m, p, 1 / 60, { target, exposed: true })
    const strand = hero === 'rin' ? 'braid_r' : 'hair_back_2'
    for (const [part, parent] of [['chest', 'body'], ['shoulder', 'chest'], ['arm_r', 'shoulder']]) {
      assert.equal(m.rig.part(part).parent, parent)
    }
    for (let i = 0; i < 50; i++) step()
    const sample = () => ['arm_r', 'shoulder', 'chest', strand].map((id) => m.rig.state.offsets[id].rot)
    const before = sample()
    P.kick(p, hero, 1, target)
    step()
    const change = sample().map((n, i) => n - before[i])
    assert.ok(change.every((v) => Math.abs(v) > 0.002))
    assert.ok(Math.abs(change[0]) > Math.abs(change[1]))
    assert.ok(Math.abs(change[1]) > Math.abs(change[2]))
    const first = p.chest
    step()
    assert.ok(p.chest > first)
    for (let i = 0; i < 42; i++) step()
    assert.ok(sample().every((n, i) => Math.abs(n - before[i]) < 0.002))
  })
  test(hero + ' は風で髪が浮かず、銃口が出てから根元と毛先が順に浮いて戻る', () => {
    const m = make(), p = P.pose()
    const { id } = m.locks[0]
    const hair = m.rig.part(id).strand
    const height = () => hair.points.at(-1)[1] - hair.points[0][1]
    const step = (exposed) => P.move(m, p, 1 / 60, { exposed, wind: 1.4, target: [355, 113] })
    for (let i = 0; i < 120; i++) step(false)
    assert.equal(P.frame(m, p).sway, 0)
    assert.ok(height() > 50)
    const rest = height()
    P.kick(p, hero, 2, [355, 113])
    for (let i = 0; i < 5; i++) step(true)
    assert.equal(p.locks, 0)
    const roots = [], tips = []
    for (let i = 0; i < 60; i++) {
      step(true)
      roots.push(p.locks)
      tips.push(rest - height())
    }
    assert.ok(Math.max(...tips) > 12)
    assert.ok(roots.indexOf(Math.max(...roots)) < tips.indexOf(Math.max(...tips)))
    assert.ok(Math.abs(p.locks) < 0.001)
    assert.ok(Math.hypot(...hair.points.at(-1).map((v, i) => v - hair.restWorld.at(-1)[i])) < 0.2)
    for (let i = 0; i < 120; i++) {
      if (i % 4 === 0) P.kick(p, hero, 4 + i / 60, [355, 113])
      step(true)
      assert.ok(Math.abs(p.locks) < 1)
    }
    P.move(m, p, 1 / 60, { exposed: true, reduce: true })
    assert.equal(p.locks, 0)
    assert.deepEqual(hair.restWorld, hair.points)
  })
  test(hero + ' は発砲の直後に胸元が遅れて揺れ、反対に戻って収まる', () => {
    const results = []
    for (const fps of [30, 60, 120]) {
      const m = make(), p = P.pose(), target = [360, 100]
      const step = () => P.move(m, p, 1 / fps, { exposed: true, target })
      assert.equal(m.rig.part('bodice').parent, 'chest')
      for (let i = 0; i < fps; i++) step()
      assert.equal(p.fabric, 0)
      P.kick(p, hero, 1, target)
      assert.equal(p.fabric, 0)
      const samples = []
      for (let i = 1; i <= fps; i++) {
        step()
        if (i % (fps / 30) === 0) samples.push(m.rig.state.offsets.bodice.y)
      }
      assert.ok(samples[0] > 2)
      assert.ok(samples[3] < 0 && Math.abs(samples[3]) < samples[0])
      assert.ok(Math.abs(samples.at(-1)) < 0.001)
      results.push(samples.map((x) => Math.round(x * 10000)))
    }
    assert.deepEqual(results[0], results[1])
    assert.deepEqual(results[0], results[2])
  })
  test(hero + ' は連射でも振れ幅が有界で、動きを減らすと残りの反動も消える', () => {
    const m = make(), p = P.pose()
    for (let i = 0; i < 125; i++) {
      if (i % 4 === 0) P.kick(p, hero, i / 60, [360, 110])
      P.move(m, p, 1 / 60, { exposed: true })
      const panel = m.rig.state.offsets.bodice
      assert.ok(Math.abs(panel.y) <= 4.63 && Math.abs(panel.rot) < 0.09)
      assert.deepEqual(m.rig.part('hand_r').sheet, m.rig.part('gun').sheet)
    }
    P.move(m, p, 1 / 60, { exposed: true, reduce: true })
    assert.deepEqual([p.fabric, p.speed, p.impulse], [0, 0, 0])
    assert.equal(m.rig.state.offsets.bodice.rot, 0)
  })
  test(hero + ' は被弾後に肩を引いて構え直し、動きを減らす設定では揺れない', () => {
    const m = make(), p = P.pose()
    const step = (reduce = false) => P.move(m, p, 1 / 60, { exposed: true, reduce })
    for (let i = 0; i < 23; i++) step()
    P.hit(p)
    for (let i = 0; i < 4; i++) step()
    assert.ok(p.flinch > 0.9)
    assert.ok(m.rig.state.offsets.head.rot < -0.1)
    assert.ok(m.rig.state.offsets.arm_r.rot > 0.1)
    for (let i = 0; i < 16; i++) step()
    assert.equal(p.flinch, 0)
    P.hit(p)
    step(true)
    assert.equal(p.flinch, 0)
  })
  test(hero + ' の被弾と勝敗の立ち絵は透過し、オフラインでも読める', () => {
    for (const event of ['hit', 'win', 'lose']) {
      const file = 'assets/chars/' + hero + '-' + event + '.webp'
      assert.ok(sw.includes(file))
      const bytes = readFileSync(new URL('../' + file, import.meta.url))
      assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8X')
      assert.ok(bytes[20] & 0x10)
    }
  })
  test(hero + ' のしゃがみ・構え・装填の各原画はオフラインで読める', () => {
    for (const name of ['cover', 'sweep', 'draw', 'lift', 'ready', 'lean', 'turn', 'press', 'plant', 'drive', 'push', 'extend', 'stride', 'height', 'brace', 'align', 'square', 'reload']) {
      const def = data.poses[name]
      assert.equal(def.file, name + '.webp')
      assert.ok(sw.includes(path + def.file))
      const bytes = read(def.file)
      assert.equal(bytes.toString('ascii', 8, 12), 'WEBP')
      assert.equal(bytes.toString('ascii', 12, 16), 'VP8X')
      assert.ok(bytes[20] & 0x10, '透過あり')
      const width = bytes.readUIntLE(24, 3) + 1, height = bytes.readUIntLE(27, 3) + 1
      assert.ok(def.base <= height && def.base > 0)
      for (const [x, y] of [def.muzzle, def.chamber, def.crown || def.cartridge, ...(def.nape ? [def.nape] : [])]) {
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
