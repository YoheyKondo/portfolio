// 主人公の部位と、斜め撃ち・遮蔽・装填のテスト。描画に依存しない座標で確認する。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'

const require = createRequire(import.meta.url)
const H = require('../assets/hero.js')
const U = require('../../ugoki/ugoki.js')

// 胸元は身頃に描き込み、布の伸縮を銃と手の支点には伝えない。
const ALLOWED = /^(hair_back|chest|shoulder|body|leg_[lr]|arm_[lr]|hand_[lr]|peony|gun|head|hair_top|hair_back_base|hair_back_\d|hair_side_[lr]|earring_[lr]|braid_[lr]|bow|ribbon_[lr])$/

for (const hero of ['momiji', 'rin', 'kohaku', 'ginba_rino']) {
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
for (const hero of ['momiji', 'rin', 'kohaku', 'ginba_rino']) {
  const path = 'assets/rig/' + hero + '/'
  const read = (file) => readFileSync(new URL('../' + path + file, import.meta.url))
  const data = JSON.parse(read('rig.json'))
  const make = () => P.model(U.createRig(data.parts), data)
  test(hero + ' の立ち上がり原画で靴底、薬室、銃口が動作の基準点と一致する', () => {
    for (const key of data.rise) {
      const pose = data.poses[key.pose]
      if (!pose) continue // 原画の間の補間点と、部位を合成する射撃姿勢
      const project = ([x, y]) => [
        key.x + (x - pose.crown[0]) * pose.scale,
        key.y + (y - pose.crown[1]) * pose.scale,
      ]
      const check = (name, point, [x, y]) => {
        const [u, v] = project(point)
        assert.ok(Math.hypot(u - x, v - y) < 0.01, key.pose + ' の' + name)
      }
      check('靴底', [pose.sole, pose.base], [key.footX, key.ground])
      check('薬室', pose.chamber, key.joints.chamber)
      check('銃口', pose.muzzle, key.joints.muzzle)
    }
  })

  test(hero + ' は片膝と靴を固定し、顔と銃を一緒に動かしながら踏み出す', () => {
    const m = make(), p = P.pose()
    for (let i = 0; i < 84; i++) P.move(m, p, 1 / 60, {})
    const f = P.frame(m, p)
    assert.equal(f.key.faces.length, 6)
    const delta = (i) => f.dst[i].map((v, k) => v - f.key.src[i][k])
    const [x, y] = delta(2)
    assert.ok(y < -1 && x * data.motion.coverLean > 0)
    for (const i of [0, 1, 4, 14, 15]) {
      const [a, b] = delta(i)
      assert.ok(Math.hypot(a - x, b - y) < 1e-6)
    }
    for (const i of [9, 10, 11, 12, 13]) assert.deepEqual(f.dst[i], f.key.src[i])
    P.move(m, p, 0.00001, { exposed: true })
    const next = P.frame(m, p)
    assert.ok(p.lift > 0)
    for (const key of ['muzzle', 'chamber', 'nape', 'heel']) {
      assert.ok(Math.hypot(...next[key].map((v, k) => v - f[key][k])) < 0.01)
    }
    P.move(m, p, 1 / 60, { reduce: true })
    const still = P.frame(m, p)
    assert.equal(still.key.src, still.dst)
  })

  test(hero + ' は長い戦闘中に被弾しても呼吸の途中から速くなる', () => {
    const m = make(), p = P.pose()
    m.rig.state.time = 91
    m.rig.state.breathPerMinute = data.breathPerMinute
    P.move(m, p, 0, {})
    const start = m.rig.state.breath
    p.stress = 1
    P.move(m, p, 1 / 60, {})
    assert.ok(Math.abs(m.rig.state.breath - start) < 0.04)
  })

  test(hero + ' の選択と調整を画面に登録し、顔と立ち絵をオフラインでも読める', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    assert.ok(html.includes('data-hero="' + hero + '"'))
    assert.ok(html.includes('id="adjust' + hero[0].toUpperCase() + hero.slice(1) + '"'))
    for (const name of ['stand', 'face']) {
      const file = 'assets/chars/' + (hero === 'momiji' ? '' : hero + '-') + name + '.webp'
      assert.ok(sw.includes(file))
      assert.equal(readFileSync(new URL('../' + file, import.meta.url)).toString('ascii', 8, 12), 'WEBP')
    }
  })
  test(hero + ' の全身の部位を透過 WebP 一枚から原寸で取り出せる', () => {
    assert.deepEqual(U.validateManifest(data), [])
    assert.deepEqual(data.canvas, [1024, 1434])
    assert.ok(sw.includes(path + 'rig.json'))
    const { rig } = make()
    for (const id of ['chest', 'shoulder', 'body', 'leg_l', 'leg_r', 'arm_l', 'arm_r', 'hand_l', 'hand_r', 'gun', 'head', 'hair_top', ...(hero === 'rin' ? ['braid_l', 'braid_r'] : ['hair_back'])]) {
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
    assert.equal(data.parts.length, { momiji: 13, rin: 17, kohaku: 14, ginba_rino: 13 }[hero])
    assert.ok(!rig.part('bodice'))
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
    const hair = m.rig.part(m.locks[0].id)
    for (let i = 0; i < 60; i++) P.move(m, p, 1 / 60, { exposed: false, reload: true, reduce: true })
    assert.ok(p.expo < 0.01 && p.reload > 0.99 && p.recoil < 0.001)
    assert.equal(hair.mesh, null)
    assert.equal(m.rig.state.breathAmount, 0)
    assert.equal(m.rig.state.idleAmount, 0)
    assert.equal(p.stance, 'reload')
    assert.equal(P.frame(m, p).sway, 0)
    assert.ok(P.frame(m, p).muzzle[1] < 226)
  })
  test(hero + ' は装填前に銃を胸元に引き、手元から同じ経路で立ち上がれる', () => {
    const m = make(), p = P.pose()
    const x = P.frame(m, p).chamber[0]
    const path = []
    for (let i = 1; i <= 60; i++) {
      P.move(m, p, 1 / 120, { exposed: false, reload: true, progress: i / 120 })
      const f = P.frame(m, p)
      if (path.at(-1) !== p.stance) path.push(p.stance)
      assert.equal(P.barrelOut(p), false)
      assert.ok(Math.abs(f.heel[1] - 267) < 0.01)
      assert.equal(!!f.cartridge, p.stance === 'reload')
    }
    assert.deepEqual(path, ['cover', 'sweep', 'draw', 'reload'])
    assert.ok(P.frame(m, p).chamber[0] > x)
    assert.equal(p.tuck, 1)
    P.kick(p, hero, 1, [350, 120])
    for (let i = 0; i < 48; i++) {
      P.move(m, p, 1 / 120, { exposed: true })
      assert.ok(p.lift >= m.path.draw.at)
    }
    assert.equal(p.stance, 'aim')
    assert.equal(P.frame(m, p), null)
    P.move(m, p, 0, { exposed: false, reload: true, progress: 0.9, reduce: true })
    assert.equal(p.stance, 'cover')
  })
  test(hero + ' は中間原画 12 枚を往復し、絵のない時刻も肘と膝を補間する', () => {
    const m = make(), p = P.pose(), seq = [], back = []
    const expected = ['cover', 'sweep', 'draw', 'lift', 'ready', 'lean', 'turn', 'plant', 'drive', 'extend', 'stride', 'brace', 'align', 'aim']
    const hands = new Set(), knees = new Set()
    const area = ([x, y], [u, v], [a, b]) => (u - x) * (b - y) - (v - y) * (a - x)
    for (const exposed of [true, false]) {
      const path = exposed ? seq : back
      let last = null
      for (let i = 0; i < 240; i++) {
        P.move(m, p, 1 / 480, { exposed, target: [280, 210] })
        if (p.stance !== path.at(-1)) path.push(p.stance)
        const f = P.frame(m, p)
        if (!f) continue
        if (last) assert.ok(Math.abs(last[1] - f.joints.crown[1]) < 1.1)
        if (hero === 'ginba_rino') {
          const relative = (pts, i, axis) => pts[i][axis] - pts[0][axis]
          for (const i of [1, 16, 17, 18, 19]) {
            for (const axis of [0, 1]) {
              assert.ok(Math.abs(relative(f.dst, i, axis) - relative(f.key.src, i, axis)) < 1e-6, '頬と襟足は頭頂から離れない')
            }
          }
        }
        last = f.joints.crown
        hands.add(f.joints.elbow[0].toFixed(3))
        knees.add(f.joints.kneeL[1].toFixed(3))
        for (const [a, b, c] of f.key.faces) {
          assert.ok(area(f.dst[a], f.dst[b], f.dst[c]) > 0, '関節の周囲が裏返らない')
        }
        assert.deepEqual(f.dst[14], f.muzzle)
        assert.deepEqual(f.dst[15], f.chamber)
      }
    }
    assert.deepEqual(seq, expected)
    assert.deepEqual(back, expected.reverse())
    assert.ok(hands.size > 130 && knees.size > 95)
  })
  test(hero + ' は立ち上がり・戻り・反転・装填で顔の25点を同じ量だけ動かす', () => {
    const m = make(), p = P.pose()
    const area = ([x, y], [u, v], [a, b]) => (u - x) * (b - y) - (v - y) * (a - x)
    const checked = new Set()
    const check = () => {
      const f = P.frame(m, p)
      if (!f || !f.key.head) return
      const { key, dst } = f, src = key.src
      checked.add(key.pose)
      for (const dx of [-16, -7, 2, 11, 20]) {
        for (const dy of [8, 17, 26, 35, 44]) {
          const pt = [src[0][0] + dx, src[0][1] + dy]
          let found = false
          for (const [a, b, c] of key.faces) {
            const total = area(src[a], src[b], src[c])
            const weights = [area(pt, src[b], src[c]), area(src[a], pt, src[c]), area(src[a], src[b], pt)].map((v) => v / total)
            if (weights.some((v) => v < -1e-8)) continue
            const mapped = [0, 1].map((k) => weights[0] * dst[a][k] + weights[1] * dst[b][k] + weights[2] * dst[c][k])
            const error = Math.hypot(mapped[0] - dst[0][0] - dx, mapped[1] - dst[0][1] - dy)
            assert.ok(error < 1e-5, key.pose + ' の顔が伸縮しない: ' + dx + ',' + dy + ' (' + error + ')')
            found = true
            break
          }
          assert.ok(found, key.pose + ' の顔が格子の中にある')
        }
      }
    }
    for (const [count, state] of [[45, { exposed: true }], [18, {}], [12, { exposed: true }], [90, {}], [120, { reload: true, progress: 0.5 }], [48, { exposed: true }]]) {
      for (let i = 0; i < count; i++) {
        P.move(m, p, 1 / 120, { target: [275, 221], ...state })
        check()
      }
    }
    assert.deepEqual([...checked].sort(), Object.keys(data.poses).sort())
  })
  test(hero + ' は右足を先に送り、左足を引いて膝を伸ばす間も支え足を保つ', () => {
    const m = make(), p = P.pose()
    const planted = data.rise.find((v) => v.pose === 'turn')
    const [wx] = m.rig.part('body').pivot
    const heel = data.contacts.waist[0] + (data.contacts.leg_r[0] - wx) * data.scale
    assert.ok(Math.abs(planted.footX - heel) < 0.001)
    assert.ok(heel - data.rise[0].footX >= 18)
    let lastFoot = 0, left = Infinity
    for (let i = 0; i <= 300; i++) {
      p.lift = i / 300
      P.move(m, p, 0, { exposed: true })
      const f = P.frame(m, p)
      if (!f) continue
      const d = data.poses[p.stance]
      assert.ok(d.head * d.scale >= 42 && d.head * d.scale <= 47)
      const [x, y] = f.heel
      assert.ok(x >= lastFoot - 0.001 && x <= heel + 0.001)
      if (p.lift >= planted.at) {
        assert.ok(Math.abs(f.dst[13][0] - heel) < 0.001)
        assert.ok(y >= 267)
        left = Math.min(left, f.joints.ankleL[0])
      }
      lastFoot = x
    }
    assert.ok(planted.joints.ankleL[0] - left > 15)
    for (const key of data.rise.slice(0, -2)) {
      p.lift = key.at
      P.move(m, p, 0, { exposed: true })
      assert.deepEqual(P.frame(m, p).heel, [key.footX, key.ground])
    }
  })
  test(hero + ' は下を狙った場合も腕を引いてから隠れ、途中で撃ち直せる', () => {
    const m = make(), p = P.pose(), target = [275, 221]
    const step = (exposed, dt) => P.move(m, p, dt, { exposed, target })
    for (let i = 0; i < 60; i++) step(true, 1 / 60)
    const down = P.point(m, p, 'gun', m.muzzle)
    step(false, 1 / 60)
    const mid = P.point(m, p, 'gun', m.muzzle)
    assert.ok(p.sight > 0 && p.sight < 1 && p.lift === 1)
    assert.ok(mid[1] < down[1] && mid[1] > down[1] - 25)
    const before = p.sight
    step(true, 1 / 120)
    assert.ok(p.sight > before && p.sight < 1)
    step(false, 0.08)
    assert.ok(p.sight === 0 && p.lift < 1)
    step(false, 0.4)
    assert.equal(p.stance, 'cover')
  })
  test(hero + ' は 30・60・120・240 fps の往復で同じ時刻に同じ位置を通る', () => {
    const runs = []
    for (const fps of [30, 60, 120, 240]) {
      const m = make(), p = P.pose(), path = []
      for (const exposed of [true, false]) {
        for (let i = 1; i <= fps / 2; i++) {
          P.move(m, p, 1 / fps, { exposed })
          if (i % (fps / 30) === 0) path.push([Math.round(p.lift * 10000), Math.round(p.sight * 10000)])
        }
        assert.equal(p.stance, exposed ? 'aim' : 'cover')
      }
      runs.push(path)
    }
    for (const run of runs.slice(1)) assert.deepEqual(run, runs[0])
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
    for (let i = 1; i <= 21; i++) {
      P.move(m, p, 1 / 60, { exposed: i < 8, finish: i / 60 < p.finishAt })
      assert.equal(P.barrelOut(p), i >= 8)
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
    for (const [part, parent] of [['chest', 'body'], ['shoulder', 'chest'], ['arm_r', 'shoulder']]) {
      assert.equal(m.rig.part(part).parent, parent)
    }
    for (let i = 0; i < 50; i++) step()
    const sample = () => ['arm_r', 'shoulder', 'chest'].map((id) => m.rig.state.offsets[id].rot).concat(p.wave[0])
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
  test(hero + ' は襟足を固定し、銃口が出た後に中ほどから毛先へ反動が伝わる', () => {
    const m = make(), p = P.pose(), target = [355, 113]
    const step = (exposed) => P.move(m, p, 1 / 60, { exposed, wind: 1.4, target })
    for (let i = 0; i < 120; i++) step(false)
    assert.equal(P.frame(m, p).sway, 0)
    assert.ok(m.locks.every(({ id }) => m.rig.part(id).mesh === null))
    P.kick(p, hero, 2, target)
    for (let i = 0; i < 5; i++) step(true)
    assert.equal(p.locks, 0)
    const peaks = m.locks.map(() => ({ middle: [], tip: [] }))
    const peak = (samples) => samples.indexOf(Math.max(...samples))
    for (let i = 0; i < 85; i++) {
      step(true)
      m.locks.forEach(({ id }, k) => {
        const mesh = m.rig.part(id).mesh
        if (!mesh) return
        const { cols, rows, src, dst } = mesh, n = cols + 1
        assert.deepEqual(dst.slice(0, 2 * n), src.slice(0, 2 * n))
        const displacement = (row) => {
          const j = row * n + Math.floor(cols / 2)
          return Math.hypot(dst[j][0] - src[j][0], dst[j][1] - src[j][1])
        }
        peaks[k].middle.push(displacement(4))
        peaks[k].tip.push(displacement(rows))
      })
    }
    for (const { middle, tip } of peaks) {
      // リノのボブは根元から毛先まで約 100 px。短い毛束の跳ね過ぎも検出する。
      const distance = Math.max(...tip)
      if (hero === 'ginba_rino') assert.ok(distance > 18 && distance < 48)
      else assert.ok(distance > 100)
      assert.ok(peak(middle) < peak(tip))
    }
    if (hero === 'rin') assert.ok(peak(peaks[0].tip) < peak(peaks[1].tip))
    assert.ok(m.locks.every(({ id }) => m.rig.part(id).mesh === null))
  })
  test(hero + ' は背中と裾を保って胸元が伸び戻り、画面の更新頻度で変わらない', () => {
    const results = []
    for (const fps of [30, 60, 120, 240]) {
      const m = make(), p = P.pose(), target = [360, 100]
      const step = () => P.move(m, p, 1 / fps, { exposed: true, target })
      const part = m.rig.part('chest')
      for (let i = 0; i < fps; i++) step()
      assert.equal(part.mesh, null)
      P.kick(p, hero, 1, target)
      assert.equal(p.fabric, 0)
      const samples = []
      for (let i = 1; i <= fps; i++) {
        step()
        if (i % (fps / 30) !== 0) continue
        const mesh = part.mesh
        if (mesh) m.cloth.weights.forEach((weight, j) => {
          if (!weight) assert.deepEqual(mesh.src[j], mesh.dst[j])
        })
        const j = 4 * (m.cloth.mesh.cols + 1) - 1
        samples.push(mesh ? mesh.dst[j][1] - mesh.src[j][1] : 0)
      }
      assert.ok(samples[0] > 4)
      assert.ok(samples[3] < 0 && Math.abs(samples[3]) < samples[0])
      assert.equal(samples.at(-1), 0)
      results.push(samples.map((x) => Math.round(x * 10000)))
    }
    for (const samples of results.slice(1)) assert.deepEqual(results[0], samples)
  })
  test(hero + ' は連射でも生地と毛束が裏返らず、動きを減らすと余韻も消える', () => {
    const m = make(), p = P.pose()
    const area = ([x, y], [u, v], [a, b]) => (u - x) * (b - y) - (a - x) * (v - y)
    const parts = ['chest', 'body', ...m.locks.map(({ id }) => id)].map((id) => m.rig.part(id))
    for (let i = 0; i < 125; i++) {
      if (i % 4 === 0) P.kick(p, hero, i / 60, [360, 110])
      P.move(m, p, 1 / 60, { exposed: true })
      assert.ok(Math.abs(p.locks) < 1.1)
      for (const { mesh } of parts) {
        if (!mesh) continue
        const { rows, cols, dst } = mesh
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
          const a = y * (cols + 1) + x, b = a + cols + 1
          assert.ok(area(dst[a], dst[a + 1], dst[b + 1]) > 0)
          assert.ok(area(dst[a], dst[b + 1], dst[b]) > 0)
        }
      }
      assert.deepEqual(m.rig.part('hand_r').sheet, m.rig.part('gun').sheet)
    }
    P.move(m, p, 1 / 60, { exposed: true, reduce: true })
    assert.deepEqual([p.fabric, p.trailing, p.speed, p.impulse, p.locks, ...p.wave], Array(5 + p.wave.length).fill(0))
    P.move(m, p, 1 / 60, { exposed: true })
    assert.ok(parts.every((part) => part.mesh === null))
  })
  test(hero + ' は部位表だけで毛先と生地の遅れを調整でき、照準は変わらない', () => {
    const run = (hairStepMs, clothLagMs) => {
      const m = P.model(U.createRig(data.parts), { ...data, motion: { ...data.motion, hairStepMs, clothLagMs } })
      const p = P.pose(), target = [320, 95]
      const step = () => P.move(m, p, 1 / 60, { target, exposed: true })
      for (let i = 0; i < 60; i++) step()
      P.kick(p, hero, 1, target)
      for (let i = 0; i < 3; i++) step()
      return { hair: p.wave[7], fabric: p.trailing, muzzle: P.point(m, p, 'gun', m.muzzle) }
    }
    const quick = run(7, 8), slow = run(16, 32)
    assert.ok(quick.hair > slow.hair && quick.fabric > slow.fabric)
    assert.deepEqual(quick.muzzle, slow.muzzle)
    assert.throws(() => run(0, 18), /応答時間/)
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
    assert.equal(Object.keys(data.poses).length, 14)
    for (const removed of ['press', 'push', 'height', 'square']) {
      assert.ok(!sw.includes(path + removed + '.webp'))
      assert.ok(data.rise.some((key) => key.pose === removed))
    }
    for (const name of ['cover', 'sweep', 'draw', 'lift', 'ready', 'lean', 'turn', 'plant', 'drive', 'extend', 'stride', 'brace', 'align', 'reload']) {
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
  for (const file of ['action.js', 'stance.js', 'shooter.js', 'field/mist.webp', 'field/foes.webp', 'field/wall.webp']) {
    assert.ok(sw.includes('assets/' + file))
    assert.ok(readFileSync(new URL('../assets/' + file, import.meta.url)).length)
  }
})

test('ウゴキは格子の有無によらず親と画面の変換を各一回だけ適用する', () => {
  const rig = U.createRig([{ id: 'cloth', pivot: [0, 0], image: { img: {}, x: 0, y: 0 } }])
  rig.state.x = 5
  rig.solve()
  const grid = U.createGrid(0, 0, 50, 60, 1, 1)
  grid.dst = grid.src.map(([x, y]) => [x + 2, y + 3])
  const draw = (mesh) => {
    const calls = []
    let matrix
    const noop = () => {}
    rig.part('cloth').mesh = mesh
    rig.draw({
      save: noop, restore: noop, beginPath: noop, rect: noop, moveTo: noop, lineTo: noop, closePath: noop, clip: noop,
      setTransform: (...args) => { matrix = args },
      drawImage: () => calls.push(matrix),
    }, [2, 0, 0, 2, 0, 0])
    return calls
  }
  const moved = [2, 0, 0, 2, 14, 6]
  assert.deepEqual(draw(grid), [moved, moved])
  const pinned = U.createGrid(0, 0, 50, 60, 4, 6)
  pinned.startCol = pinned.startRow = 1
  pinned.endRow = 5
  assert.equal(draw(pinned).length, 1 + 3 * 4 * 2)
  assert.deepEqual(draw(null), [[2, 0, 0, 2, 10, 0]])
})

// 追加キャラや別衣装も登録順や名前に依存せず検査する。
for (const entry of readdirSync(new URL('../assets/rig/', import.meta.url), { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  const hero = entry.name
  const data = JSON.parse(readFileSync(new URL('../assets/rig/' + hero + '/rig.json', import.meta.url)))
  const make = () => P.model(U.createRig(data.parts), data)
  test(hero + ' の衣装に反動の種類と必要な支点が指定されている', () => {
    const { lowerStyle, waist, hem } = data.motion
    assert.ok(['skirt', 'fitted'].includes(lowerStyle))
    if (lowerStyle === 'skirt') {
      assert.ok(Number.isFinite(waist) && Number.isFinite(hem) && 0 < waist && waist < hem && hem <= 1)
    }
  })
  test(hero + ' の連射で裾の波とパンツの弾性を区別し、格子を折り返さない', () => {
    const m = make(), p = P.pose(), part = m.rig.part('body')
    const step = () => P.move(m, p, 1 / 60, { exposed: true })
    for (let i = 0; i < 60; i++) step()
    let difference = 0, peak = 0
    for (let i = 0; i < 90; i++) {
      if (i % 7 === 0) P.kick(p, hero, 1 + i / 60, [350, 100])
      step()
      if (!part.mesh) continue
      const { src, dst, cols, rows } = part.mesh, stride = cols + 1
      const delta = (r, c, axis) => dst[r * stride + c][axis] - src[r * stride + c][axis]
      if (m.lower.style === 'skirt') {
        difference = Math.max(difference, Math.abs(delta(rows, 1, 0) - delta(rows, cols - 1, 0)))
        peak = Math.max(peak, Math.abs(delta(rows, 1, 0)))
      } else {
        assert.equal(delta(5, 4, 1), 0)
        difference = Math.max(difference, Math.abs(delta(5, 1, 0) - delta(5, 3, 0)))
        peak = Math.max(peak, Math.abs(delta(5, 2, 1)))
      }
      for (let j = stride; j < dst.length; j++) {
        if (j % stride) assert.ok(dst[j][0] > dst[j - 1][0])
        assert.ok(dst[j][1] > dst[j - stride][1])
      }
    }
    assert.ok(difference > 2 && peak > 8)
    P.move(m, p, 1 / 60, { exposed: true, reduce: true })
    assert.equal(p.lowerWave.length, 0)
  })
  test(hero + ' の腰部は衣装ごとの格子で反動を受け、支点を変形させず静止に戻る', () => {
    const m = make(), p = P.pose(), part = m.rig.part('body')
    assert.equal(m.lower.style, data.motion.lowerStyle)
    for (let i = 0; i < 120; i++) P.move(m, p, 1 / 120, { exposed: true })
    P.kick(p, hero, 1, [350, 100])
    let peak = 0
    for (let i = 0; i < 240; i++) {
      P.move(m, p, 1 / 120, { exposed: true })
      if (!part.mesh) continue
      const { src, dst } = part.mesh
      m.lower.weights.forEach((w, j) => {
        if (!w) assert.deepEqual(dst[j], src[j])
        peak = Math.max(peak, Math.hypot(dst[j][0] - src[j][0], dst[j][1] - src[j][1]))
      })
    }
    assert.ok(peak > 2 && peak < 25)
    assert.equal(part.mesh, null)
    P.kick(p, hero, 4, [350, 100])
    P.move(m, p, 1 / 60, { exposed: true, reduce: true })
    assert.equal(part.mesh, null)
  })
  test(hero + 'の腰部は発砲から40ミリ秒後に動き、反転を経て減衰する', () => {
    const m = make(), p = P.pose()
    const step = () => P.move(m, p, 1 / 120, { exposed: true })
    for (let i = 0; i < 120; i++) step()
    P.kick(p, hero, 1, [330, 120])
    const values = Array.from({ length: 200 }, () => { step(); return p.rebound })
    assert.deepEqual(values.slice(0, 4), [0, 0, 0, 0])
    assert.ok(values[4] > 0 && Math.max(...values) > 0.5 && Math.min(...values) < -0.1)
    assert.equal(values.at(-1), 0)
    P.kick(p, hero, 3, [330, 120])
    for (let i = 0; i < 10; i++) step()
    P.move(m, p, 1 / 120, { exposed: true, reduce: true })
    assert.deepEqual([p.rebound, p.reboundSpeed], [0, 0])
  })
}
