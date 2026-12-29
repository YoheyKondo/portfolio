import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const M = require('../assets/meter.js')
const Settings = require('../assets/settings.js')
const P = require('../assets/shooter.js')
const U = require('../../ugoki/ugoki.js')
const { HEROES } = require('../assets/rules.js')

test('FPS は初期状態でオフ。破損値・文字列・上限超えを項目ごとに無視し、ゼロは残す', () => {
  for (const raw of [null, '{', '[]', '1', '{"showFps":"true"}']) {
    assert.deepEqual(Settings.normalize(raw, HEROES), { showFps: false, tuning: { momiji: {}, rin: {}, kohaku: {}, ginba_rino: {} } })
  }
  const prefs = Settings.normalize(JSON.stringify({ showFps: true, tuning: {
    momiji: { compression: 0, bounce: 1.61, sway: '0.2', hero: 'rin' },
    rin: { compression: 0.161, bounce: -1, sway: 1.6 }, kohaku: { bounce: 0.81 }, fake: { bounce: 1 },
  } }), HEROES)
  assert.deepEqual(prefs, { showFps: true, tuning: { momiji: { compression: 0 }, rin: { sway: 1.6 }, kohaku: { bounce: 0.81 }, ginba_rino: {} } })
})

test('計測のスクリプトは本体より先に読み込み、オフラインでも起動できる', () => {
  const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
  for (const file of ['assets/meter.js', 'assets/settings.js']) {
    assert.ok(read('sw.js').includes("'" + file + "'"))
    const html = read('index.html'), index = html.indexOf('src="' + file + '"')
    assert.ok(index > 0 && index < html.indexOf('src="assets/game.js"'))
  }
})

test('実時間で前コマの負荷を集計し、長い停止を50ミリ秒に丸めず、一時停止は除く', () => {
  const m = M.create()
  m.record(0, 'rise', 11)
  m.record(25, 'shot', 8)
  m.record(45, 'burst', 32)
  m.record(225, 'down', 2)
  const batch = m.record(250, 'rest', 1)
  assert.deepEqual(batch, { frames: 4, time: 250, worst: 180, work: 53, slow: 3 })
  assert.equal(M.fps(batch), 16)
  assert.equal(m.totals.rise.slow, 1)
  assert.equal(m.totals.burst.worst, 180)
  assert.equal(M.cost(m.totals.burst), '32.0')
  assert.equal(m.totals.shot.slow, 0)
  m.resume()
  m.record(75000, 'burst', 4)
  m.record(75010, 'rise', 0)
  assert.equal(m.totals.total.time, 260)
  assert.equal(m.totals.burst.frames, 2)
  assert.equal(m.totals.rest.frames, 0)
})

test('30〜120 FPS の連続描画で初回の遅延が直近約1秒から抜け、全体の集計には残る', () => {
  for (const fps of [30, 60, 90, 120]) {
    const m = M.create()
    m.record(100, 'rise', 4)
    m.record(300, 'burst', 3)
    let row
    for (let i = 1; i <= fps * 12; i++) row = m.record(300 + 1000 * i / fps, 'burst', 3) || row
    assert.equal(M.fps(row), fps)
    assert.equal(M.cost(row), '3.0')
    assert.equal(row.frames, fps)
    assert.equal(row.slow, fps === 30 ? fps : 0)
    assert.equal(m.totals.total.worst, 200)
  }
})

test('立ち上がり中の先行入力を分け、短いタップ・連射・戻り・装填を見分ける', () => {
  const g = { model: { poses: {} }, time: 0.44, pose: { lift: 1, sight: 0.45, firedAt: 0, recoil: 0.8 } }
  assert.equal(M.phase({ ...g, pose: { ...g.pose, firedAt: -1 } }, true, 1), 'rest')
  assert.equal(M.phase({ ...g, peeked: true, pose: { ...g.pose, firedAt: -1 } }, true, 1), 'rise')
  assert.equal(M.phase(g, true, 1), 'rise')
  g.pose.sight = 1
  assert.equal(M.phase(g, true, 1), 'shot')
  g.shotsHeld = 2
  assert.equal(M.phase(g, true, 1), 'burst')
  g.pose.sight = 0
  g.pose.lift = 0.3
  assert.equal(M.phase(g, false, 0.4), 'down')
  assert.equal(M.phase(g, false, 0.2), 'rest')
})

for (const hero of ['momiji', 'rin', 'kohaku', 'ginba_rino']) {
  const data = require('../assets/rig/' + hero + '/rig.json')
  function make(values) {
    const m = P.model(U.createRig(data.parts), { ...data, motion: { ...data.motion, ...values } })
    const p = P.pose(), target = [312, -120]
    p.lift = p.sight = 1
    const step = (dt, reduce = false) => P.move(m, p, dt, { exposed: true, portrait: true, target, reduce })
    step(0)
    const kick = () => P.kick(p, hero, 1, target)
    return { m, p, step, kick }
  }

  test(hero + ' は圧縮と上下揺れを独立に切り替え、上半身の反動だけを残せる', () => {
    const pose = (values) => {
      const { m, step, kick } = make(values)
      kick()
      step(1 / 30)
      const part = m.rig.part('chest')
      const i = 4 * (m.cloth.mesh.cols + 1) - 1
      const diff = part.mesh && part.mesh.dst[i].map((x, k) => x - part.mesh.src[i][k])
      return { diff, rot: part.pose.rot, gun: m.rig.part('gun').sheet, waist: m.rig.part('body').world }
    }
    const still = pose({ compression: 0, bounce: 0, sway: 0 })
    const torso = pose({ compression: 0, bounce: 0, sway: 1 })
    const squeeze = pose({ compression: 0.16, bounce: 0, sway: 1 })
    const bounce = pose({ compression: 0, bounce: 1, sway: 1 })
    assert.equal(still.diff, null)
    assert.equal(torso.diff, null)
    assert.ok(torso.rot < still.rot - 0.01)
    assert.equal(torso.waist[4], still.waist[4])
    assert.ok(squeeze.diff[0] < -5)
    assert.equal(squeeze.diff[1], 0)
    assert.ok(bounce.diff[1] > 4)
    assert.deepEqual(torso.gun, squeeze.gun)
    assert.deepEqual(torso.gun, bounce.gun)
    assert.throws(() => make({ bounce: 1.7 }), /揺れ/)
    assert.throws(() => make({ sway: -1 }), /ブレ/)
  })

  test(hero + ' は上体が引けてから反発し、刻み幅が変わっても同じ時刻に収束する', () => {
    const paths = [30, 60, 120].map((fps) => {
      const { p, kick, step } = make({})
      kick()
      const path = []
      for (let i = 1; i <= fps * 2; i++) {
        step(1 / fps)
        if (i % (fps / 30) === 0) path.push(Math.round(p.roll * 10000) + 0)
      }
      assert.ok(path[0] > 1000 && path[5] < 0)
      assert.equal(p.roll, 0)
      return path
    })
    assert.deepEqual(paths[0], paths[1])
    assert.deepEqual(paths[0], paths[2])
  })

  test(hero + ' は肩で受けた後に腰が沈み、フレーム数にかかわらず同じ軌跡を通る', () => {
    const paths = [30, 60, 120].map((fps) => {
      const { m, p, kick, step } = make({})
      kick()
      const path = []
      for (let i = 1; i <= fps * 2; i++) {
        step(1 / fps)
        if (i % (fps / 30) === 0) path.push(Math.round(p.weight * 10000) + 0)
        if (i === fps / 10) assert.ok(m.rig.state.offsets.body.x < 0 && m.rig.state.offsets.body.y > 0)
      }
      assert.equal(path[0], 0)
      assert.ok(path[2] > 0)
      assert.equal(p.weight, 0)
      return path
    })
    assert.deepEqual(paths[0], paths[1])
    assert.deepEqual(paths[0], paths[2])
    for (const values of [{ sway: 0 }, { hipShift: 0 }]) {
      const { m, p, kick, step } = make(values)
      kick()
      step(0.1)
      assert.equal(Math.abs(m.rig.state.offsets.body.x), 0)
      kick()
      step(0.01)
      step(0.01, true)
      assert.deepEqual([p.weight, p.weightSpeed, p.weightDelay, p.weightKick], [0, 0, 0, 0])
    }
    for (const values of [{ coverLean: -2.1 }, { coverLift: 3.1 }, { hipShift: -1 }, { hipShift: NaN }]) {
      assert.throws(() => make(values), /遮蔽/)
    }
  })

  test(hero + ' は全設定を最大にして連射しても服が反転せず、手と銃や足元がずれない', () => {
    const { m, p, step, kick } = make({ compression: 0.16, bounce: 1.6, sway: 1.6, hipShift: 3 })
    const area = ([x, y], [u, v], [a, b]) => (u - x) * (b - y) - (a - x) * (v - y)
    for (let i = 0; i < 180; i++) {
      if (i % 4 === 0) kick()
      step(1 / 60)
      const { cols, rows, dst } = m.cloth.mesh
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const a = y * (cols + 1) + x, b = a + cols + 1
        assert.ok(area(dst[a], dst[a + 1], dst[b + 1]) > 0)
        assert.ok(area(dst[a], dst[b + 1], dst[b]) > 0)
      }
      for (const hand of ['hand_l', 'hand_r']) assert.deepEqual(m.rig.part(hand).sheet, m.rig.part('gun').sheet)
      const st = m.rig.state
      for (const leg of ['leg_l', 'leg_r']) {
        const [x, y] = m.contacts[leg], [a, b] = m.rig.sheetPoint(leg, x, y)
        assert.ok(Math.hypot(a - st.x - x * st.scale, b - st.y - y * st.scale) < 0.001)
      }
    }
    step(0.01, true)
    assert.deepEqual([p.roll, p.rollSpeed, p.squeeze, p.fabric], [0, 0, 0, 0])
    assert.equal(m.rig.part('chest').mesh, null)
  })
}
