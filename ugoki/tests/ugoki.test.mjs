// ウゴキ（ugoki.js）の計算の部分のテスト。node --test ugoki/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const U = require('../ugoki.js')

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps
const nearPt = (p, q, eps = 1e-6) => near(p[0], q[0], eps) && near(p[1], q[1], eps)
const run = (fn, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) fn(dt) }

test('行列: 回転と平行移動の合成は点を順に動かし、逆行列で元に戻る', () => {
  const m = U.multiply(U.translate(10, 5), U.rotate(Math.PI / 2))
  assert.ok(nearPt(U.apply(m, 1, 0), [10, 6]))
  const inv = U.invert(m)
  assert.ok(nearPt(U.apply(inv, ...U.apply(m, 3, -7)), [3, -7]))
  assert.equal(U.invert([0, 0, 0, 0, 1, 1]), null)
})

test('三角形の写し: 元の三角形の 3 つの頂点を、先の三角形の頂点へ写す', () => {
  const s = [[0, 0], [10, 0], [0, 10]]
  const d = [[5, 5], [5, 25], [-15, 5]]
  const m = U.triangleAffine(...s, ...d)
  s.forEach((p, i) => assert.ok(nearPt(U.apply(m, ...p), d[i])))
  assert.equal(U.triangleAffine([0, 0], [1, 1], [2, 2], ...d), null, 'つぶれた三角形は写せない')
})

test('角度の補間は近い向きを通る', () => {
  const deg = (d) => (d * Math.PI) / 180
  const mid = U.lerpAngle(deg(350), deg(10), 0.5)
  assert.ok(near(Math.cos(mid), 1, 1e-9), '0° を通る')
  assert.ok(near(U.lerpAngle(0, 1, 0.25), 0.25))
})

test('イージングは 0 で 0、1 で 1 から始まり終わる', () => {
  for (const [name, f] of Object.entries(U.ease)) {
    assert.ok(near(f(0), 0), name)
    assert.ok(near(f(1), 1), name)
  }
})

test('揺らぎは -1〜1 に収まり、時間でなめらかに変わる', () => {
  for (let t = 0; t < 50; t += 0.137) {
    const v = U.noise1(t, 3)
    assert.ok(v >= -1 && v <= 1)
    assert.ok(Math.abs(U.noise1(t + 0.001, 3) - v) < 0.01)
  }
  assert.equal(U.noise1(4.2, 9), U.noise1(4.2, 9), '同じ時刻と種なら同じ値')
})

test('呼吸: 0〜1 を指定の回数で繰り返し、吸うより吐くほうが長い', () => {
  const opt = { perMinute: 12, inhale: 0.4 } // 1 回 5 秒
  for (let t = 0; t < 20; t += 0.05) {
    const v = U.breath(t, opt)
    assert.ok(v >= 0 && v <= 1)
    assert.ok(near(v, U.breath(t + 5, opt), 1e-9), '5 秒ごとに同じ')
  }
  assert.ok(near(U.breath(0, opt), 0) && near(U.breath(2, opt), 1), '2 秒で吸い切る')
  // 吸い切りの前後で同じだけ時間をずらすと、吐く側のほうが大きい値が残る（ゆっくり吐く）
  assert.ok(U.breath(2 + 0.8, opt) > U.breath(2 - 0.8, opt))
})

test('まばたき: 0〜1 の閉じ具合を返し、間隔は指定の範囲で、同じ種なら同じ並びになる', () => {
  const counts = []
  for (const seed of [1, 1, 2]) {
    const b = U.createBlinker({ seed, minGap: 2, maxGap: 6, double: 0 })
    run((dt) => { const v = b.update(dt); assert.ok(v >= 0 && v <= 1) }, 60)
    counts.push(b.count)
  }
  assert.equal(counts[0], counts[1])
  for (const c of counts) assert.ok(c >= 60 / 6 - 1 && c <= 60 / 2 + 1, `60 秒で ${c} 回`)
  const b = U.createBlinker({ seed: 5, minGap: 100, maxGap: 100 })
  b.update(0.01)
  b.blink()
  let max = 0
  run((dt) => { max = Math.max(max, b.update(dt)) }, 0.3)
  assert.equal(max, 1, 'blink() ですぐに閉じる')
  assert.equal(b.update(0.5), 0, 'その後は開く')
})

test('目の差分: 閉じ具合から、ある差分の名前を選ぶ', () => {
  assert.equal(U.eyeFrame(0), 'open')
  assert.equal(U.eyeFrame(0.5), 'half')
  assert.equal(U.eyeFrame(1), 'closed')
  assert.equal(U.eyeFrame(0.6, ['open', 'closed']), 'closed', '半目がなければ開きと閉じだけで切り替える')
})

test('ばね: 目標に行き過ぎてから落ち着き、大きな刻みでも発散しない', () => {
  const s = U.createSpring({ stiffness: 200, damping: 8 })
  let peak = 0
  run((dt) => { peak = Math.max(peak, s.step(1, dt)) }, 4)
  assert.ok(peak > 1.05, '少し行き過ぎる')
  assert.ok(near(s.value, 1, 1e-3), '落ち着く')
  const t = U.createSpring({ stiffness: 2000, damping: 1 })
  for (let i = 0; i < 20; i++) t.step(1, 5)
  assert.ok(Number.isFinite(t.value) && Math.abs(t.value) < 10)
})

test('房: 根元が動くと先が遅れてついてきて、やがて元の形に戻る。区間の長さは保つ', () => {
  const rest = [[0, 0], [0, 20], [0, 40], [0, 60]]
  const s = U.createStrand({ points: rest, stiffness: [0.3, 0.08] })
  s.reset(U.IDENTITY)
  s.update(U.IDENTITY, 1 / 60)
  assert.ok(s.points.every((p, i) => nearPt(p, rest[i], 1e-9)), '動かなければ形は変わらない')
  const moved = U.translate(30, 0)
  s.update(moved, 1 / 60)
  assert.ok(nearPt(s.points[0], [30, 0]), '根元はすぐに付いていく')
  assert.ok(s.points[3][0] < 30 - 3, '先は遅れる')
  for (let i = 1; i < 4; i++) {
    const d = Math.hypot(s.points[i][0] - s.points[i - 1][0], s.points[i][1] - s.points[i - 1][1])
    assert.ok(near(d, 20, 0.2), `区間 ${i} の長さ ${d}`)
  }
  run((dt) => s.update(moved, dt), 6)
  s.points.forEach((p, i) => assert.ok(nearPt(p, [rest[i][0] + 30, rest[i][1]], 0.05)))
})

test('房: 風を当てると風下へ流れ、大きな刻みでも数が壊れない', () => {
  const s = U.createStrand({ points: [[0, 0], [0, 50], [0, 100]], stiffness: 0.2 })
  run((dt) => s.update(U.IDENTITY, dt, [20, 0]), 3)
  assert.ok(s.points[2][0] > 15 && s.points[2][0] < 25, '長さ 100 の房の先が、指定に近い分だけ風下（右）へ流れる')
  assert.ok(s.points[1][0] < s.points[2][0], '根元に近いほど流れが小さい')
  const short = U.createStrand({ points: [[0, 0], [0, 25], [0, 50]], stiffness: 0.2 })
  run((dt) => short.update(U.IDENTITY, dt, [20, 0]), 3)
  assert.ok(short.points[2][0] < s.points[2][0] * 0.7, '短い房は長い房より流れが小さい')
  s.update(U.translate(500, 0), 10)
  assert.ok(s.points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])))
  assert.throws(() => U.createStrand({ points: [[0, 0]] }))
})

test('鎖への皮付け: 鎖が元のままなら頂点は動かず、鎖を回すと頂点も同じように回る', () => {
  const rest = [[0, 0], [0, 50], [0, 100]]
  const verts = [[-5, 10], [5, 60], [0, 100]]
  assert.ok(U.skinToChain(verts, rest, rest).every((v, i) => nearPt(v, verts[i])))
  const r = U.rotate(Math.PI / 6)
  const cur = rest.map((p) => U.apply(r, ...p))
  U.skinToChain(verts, rest, cur).forEach((v, i) => assert.ok(nearPt(v, U.apply(r, ...verts[i]), 1e-6)))
})

test('格子: 指定のマス数の頂点を、四角の端から端まで並べる', () => {
  const g = U.createGrid(10, 20, 100, 40, 2, 4)
  assert.equal(g.src.length, 3 * 5)
  assert.deepEqual(g.src[0], [10, 20])
  assert.deepEqual(g.src[g.src.length - 1], [110, 60])
})

test('姿勢の補間: キーのあいだを補間し、指定がなければ前後のキーで止まり、繰り返しでは頭に戻る', () => {
  const tl = U.createTimeline([
    { t: 0, pose: { head: { rot: 0, y: 0 } } },
    { t: 1, pose: { head: { rot: 0.4, y: -10 } }, ease: 'linear' },
  ])
  assert.ok(near(tl.sample(0.5).head.rot, 0.2))
  assert.ok(near(tl.sample(0.25).head.y, -2.5))
  assert.ok(near(tl.sample(5).head.rot, 0.4))
  const loop = U.createTimeline([{ t: 0, pose: { a: { x: 0 } } }, { t: 2, pose: { a: { x: 10 } }, ease: 'linear' }], { loop: true })
  assert.ok(near(loop.sample(2.5).a.x, 2.5))
  assert.ok(near(U.createTimeline([{ t: 0, pose: { a: {} } }, { t: 1, pose: { a: { sx: 2 } }, ease: 'linear' }]).sample(0.5).a.sx, 1.5), '倍率は 1 から補間する')
})

test('こまの重ね: 2 枚の番号と混ぜる割合を返し、繰り返しでは最後から最初へつなぐ', () => {
  assert.deepEqual(U.frameBlend(0.25, 8, 4), { a: 2, b: 3, mix: 0 })
  const f = U.frameBlend(0.4375, 8, 4)
  assert.equal(f.a, 3)
  assert.equal(f.b, 0)
  assert.ok(near(f.mix, 0.5))
  assert.deepEqual(U.frameBlend(9, 8, 4, false), { a: 3, b: 3, mix: 0 })
})

test('透明な余白の切り詰め: 色のある画素を 1 画素の余白付きで囲み、全部透明なら null', () => {
  const w = 6, h = 5
  const data = new Uint8ClampedArray(w * h * 4)
  data[(2 * w + 3) * 4 + 3] = 255
  assert.deepEqual(U.alphaBounds(data, w, h), { x: 2, y: 1, w: 3, h: 3 })
  assert.equal(U.alphaBounds(new Uint8ClampedArray(w * h * 4), w, h), null)
})

const MANIFEST = {
  canvas: [400, 600],
  parts: [
    { id: 'body', file: 'body.png', pivot: [200, 420], z: 20, breath: { sy: 0.02 } },
    { id: 'head', file: 'head.png', parent: 'body', pivot: [200, 250], z: 40 },
    { id: 'eyes', frames: { open: 'eyes_open.png', closed: 'eyes_closed.png' }, parent: 'head', pivot: [200, 250], z: 45, blink: true },
    { id: 'hair_back_1', file: 'hair_back_1.png', parent: 'head', pivot: [180, 160], z: 10, strand: { points: [[180, 160], [175, 260], [170, 360]] } },
  ],
}

test('rig.json の検査: 正しい表は誤りなし、よくある間違いはそれぞれ指摘する', () => {
  assert.deepEqual(U.validateManifest(MANIFEST), [])
  const broken = JSON.parse(JSON.stringify(MANIFEST))
  broken.parts[1].parent = 'neck'
  broken.parts[2].frames = { open: 'eyes_open.png' }
  broken.parts[3].strand.points[0] = [0, 0]
  broken.parts.push({ id: 'Body', file: '../x.png', pivot: [0] })
  const errors = U.validateManifest(broken).join('\n')
  assert.match(errors, /親 neck が見つからない/)
  assert.match(errors, /open と closed が要る/)
  assert.match(errors, /strand の最初の点は pivot/)
  assert.match(errors, /id は小文字/)
  assert.match(errors, /pivot（回転の中心）/)
  assert.match(errors, /\.png か \.webp/)
  const loop = { canvas: [10, 10], parts: [{ id: 'a', file: 'a.png', pivot: [0, 0], parent: 'b' }, { id: 'b', file: 'b.png', pivot: [0, 0], parent: 'a' }] }
  assert.match(U.validateManifest(loop).join('\n'), /輪になる/)
})

// 絵の代わり（大きさだけ持つ）
const fakeImages = () => {
  const im = (w, h, x, y) => ({ img: { width: w, height: h }, x, y })
  return {
    'body.png': im(160, 260, 120, 260),
    'head.png': im(140, 150, 130, 120),
    'eyes_open.png': im(80, 20, 160, 210),
    'eyes_closed.png': im(80, 20, 160, 210),
    'hair_back_1.png': im(40, 220, 160, 150),
  }
}

test('リグ: 休みの姿勢では、素材のキャンバスの座標がそのまま画面の座標になる', () => {
  const rig = U.fromManifest(MANIFEST, fakeImages())
  rig.state.breathAmount = 0
  rig.solve()
  for (const id of ['body', 'head', 'eyes', 'hair_back_1']) {
    assert.ok(nearPt(rig.sheetPoint(id, 33, 44), [33, 44]), id)
  }
  assert.deepEqual(rig.order, ['body', 'head', 'eyes', 'hair_back_1'], '親から子の順に計算する')
  assert.deepEqual(rig.drawOrder, ['hair_back_1', 'body', 'head', 'eyes'], 'z の小さい順に描く')
})

test('リグ: 親を回すと子は親の軸のまわりを回り、胴の伸びは子の形を変えず付く位置だけ動かす', () => {
  const rig = U.fromManifest(MANIFEST, fakeImages())
  rig.state.breathAmount = 0
  rig.state.offsets.body = { rot: Math.PI / 2 }
  rig.solve()
  // 胴の軸 (200, 420) のまわりに 90° 回ると、頭の軸 (200, 250) は (370, 420) へ
  assert.ok(nearPt(rig.sheetPoint('head', 200, 250), [370, 420], 1e-6))
  rig.state.offsets.body = { sy: 1.1 }
  rig.solve()
  const head = rig.part('head')
  assert.ok(nearPt(U.apply(head.world, 0, 0), [200, 420 - 170 * 1.1], 1e-6), '頭は伸びた分だけ上に付く')
  assert.ok(near(Math.hypot(head.own[2], head.own[3]), 1), '頭の絵は伸びない')
})

test('リグ: 時間を進めると呼吸で胴が伸び、まばたきで目の差分が切り替わり、房は数のまま動く', () => {
  const rig = U.fromManifest(MANIFEST, fakeImages(), { seed: 4 })
  rig.resetPhysics()
  const frames = new Set()
  let maxSy = 1
  run((dt) => {
    rig.update(dt)
    frames.add(rig.part('eyes').frame)
    maxSy = Math.max(maxSy, rig.part('body').pose.sy)
  }, 12)
  assert.ok(frames.has('open') && frames.has('closed'))
  assert.ok(near(maxSy, 1.02, 1e-3), '吸い切ると指定の 2% 伸びる')
  assert.ok(rig.part('hair_back_1').strand.points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])))
  assert.throws(() => U.fromManifest(MANIFEST, {}), /読み込まれていない/)
})

test('素材の設計書の rig.json の例は、検査を誤りなしで通る（設計書と本体の食い違いを防ぐ）', async () => {
  const { readFileSync } = await import('node:fs')
  const doc = readFileSync(new URL('../sozai/README.md', import.meta.url), 'utf8')
  const block = doc.match(/```json\n([\s\S]*?)```/)
  assert.ok(block, '設計書に rig.json の例がある')
  assert.deepEqual(U.validateManifest(JSON.parse(block[1])), [])
})
