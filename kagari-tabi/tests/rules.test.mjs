// 遊びの決まり (assets/rules.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const R = require('../assets/rules.js')

const clip = { seq: [[10, 1, ''], [11, 2, 'strike'], [12, 3, ''], [13, 1, 'land']] }
const looped = { seq: [[0, 1, ''], [1, 2, ''], [2, 2, ''], [3, 2, '']], loop: [1, 3] }

test('こまの長さは素材の 1/30 秒を、1 秒 60 回の刻みに直して数える', () => {
  assert.equal(R.clipLength(clip), (1 + 2 + 3 + 1) * 2)
  assert.equal(R.clipLength(clip, 2), (3 + 1) * 2)
})

test('時間からこまを選ぶ。繰り返しのない動作は最後のこまで止まる', () => {
  assert.equal(R.seqIndexAt(clip, 0), 0)
  assert.equal(R.seqIndexAt(clip, 1), 0)
  assert.equal(R.seqIndexAt(clip, 2), 1)
  assert.equal(R.seqIndexAt(clip, 5), 1)
  assert.equal(R.seqIndexAt(clip, 6), 2)
  assert.equal(R.seqIndexAt(clip, 13), 3)
  assert.equal(R.seqIndexAt(clip, 999), 3)
  assert.equal(R.seqIndexAt(clip, -5), 0)
  // 途中のこまから始める
  assert.equal(R.seqIndexAt(clip, 0, 2), 2)
})

test('繰り返す動作は、最後まで行くと繰り返しの始めに戻る', () => {
  // 0(2) 1(4) 2(4) 3(4) → 1 に戻る
  assert.equal(R.seqIndexAt(looped, 1), 0)
  assert.equal(R.seqIndexAt(looped, 2), 1)
  assert.equal(R.seqIndexAt(looped, 13), 3)
  assert.equal(R.seqIndexAt(looped, 14), 1)
  assert.equal(R.seqIndexAt(looped, 14 + 12), 1)
  for (let t = 0; t < 400; t++) assert.ok(R.seqIndexAt(looped, t) <= 3)
})

test('打点の合図が出ている間を、当たる時間として返す', () => {
  assert.deepEqual(R.eventTimes(clip, 'strike'), [{ from: 2, to: 2 + 4 + 2 }])
  assert.deepEqual(R.eventTimes(clip, 'cast'), [])
})

test('攻 を続けて押すと ジャブ → 連撃 → 前蹴り。間があくとジャブに戻る', () => {
  assert.equal(R.nextAttack('', 99), 'jab')
  assert.equal(R.nextAttack('jab', 0), 'combo')
  assert.equal(R.nextAttack('combo', R.CHAIN), 'kick')
  assert.equal(R.nextAttack('kick', 0), 'jab')
  assert.equal(R.nextAttack('jab', R.CHAIN + 1), 'jab')
})

test('攻撃の当たる四角は、向きで左右が入れ替わる', () => {
  const h = R.ATTACKS.jab.hits[0]
  const r = R.hitBox(h, 100, 230, 1)
  const l = R.hitBox(h, 100, 230, -1)
  assert.equal(r.x, 100 + h.x0)
  assert.equal(l.x + l.w, 100 - h.x0)
  assert.equal(r.w, l.w)
  assert.equal(r.y, 230 + h.y0)
  assert.ok(R.overlap(r, { x: 120, y: 180, w: 10, h: 10 }))
  assert.ok(!R.overlap(l, { x: 120, y: 180, w: 10, h: 10 }))
})

test('連撃の当たりは打点の数と同じ 3 つ', () => {
  assert.equal(R.ATTACKS.combo.hits.length, 3)
})

test('経験値がたまるとレベルが上がり、余りは次へ持ち越す', () => {
  const s = { lv: 1, exp: 0 }
  assert.equal(R.gainExp(s, R.expNeed(1) - 1), 0)
  assert.equal(s.lv, 1)
  assert.equal(R.gainExp(s, 1), 1)
  assert.deepEqual(s, { lv: 2, exp: 0 })
  // 一度にいくつも上がる
  assert.equal(R.gainExp(s, R.expNeed(2) + R.expNeed(3) + 5), 2)
  assert.deepEqual(s, { lv: 4, exp: 5 })
})

test('レベルは上限で止まり、それ以上は経験値をためない', () => {
  const s = { lv: R.LV_MAX - 1, exp: 0 }
  R.gainExp(s, 100000)
  assert.equal(s.lv, R.LV_MAX)
  assert.equal(s.exp, 0)
})

test('レベルと強化で、体力・攻撃・魔力が伸びる', () => {
  const a = R.statsFor(1, 0, 0)
  const b = R.statsFor(5, 2, 3)
  assert.deepEqual(a, { maxHp: 6, atk: 1, maxMp: 60 })
  assert.ok(b.maxHp === 6 + 4 + 4)
  assert.ok(b.atk > a.atk && b.maxMp > a.maxMp)
  assert.ok(a.maxMp >= R.SKILL_COST)
})

test('覚える技は、決めたレベルで 1 つずつ', () => {
  assert.deepEqual(R.learnedAt(R.UNLOCK.counter), ['counter'])
  assert.deepEqual(R.learnedAt(R.UNLOCK.skill), ['skill'])
  assert.deepEqual(R.learnedAt(1), [])
  assert.ok(R.UNLOCK.counter < R.UNLOCK.skill && R.UNLOCK.skill < R.UNLOCK.pierce)
})

test('休憩所の値段は買うたびに上がり、上限を超えると買えない', () => {
  assert.equal(R.shopCost('hp', 0), R.SHOP.hp.base)
  assert.ok(R.shopCost('hp', 1) > R.shopCost('hp', 0))
  assert.equal(R.shopCost('hp', R.SHOP.hp.max), null)
  assert.equal(R.shopCost('atk', R.SHOP.atk.max), null)
  assert.equal(R.shopCost('nope', 0), null)
})

test('魔力は上限と 0 の間に収まる', () => {
  assert.equal(R.gainMp(58, 60, 'kill'), 60)
  assert.equal(R.gainMp(0, 60, 'hit'), R.MP_GAIN.hit)
  assert.equal(R.gainMp(10, 60, 'crystal'), 60)
  assert.equal(R.gainMp(10, 60, 'nope'), 10)
})

test('地面に落ちた体は上面で止まり、横の壁は抜けない', () => {
  const solids = [{ x: 0, y: 230, w: 200, h: 40 }, { x: 100, y: 190, w: 40, h: 80 }]
  const b = { x: 50, y: 225, w: 18, h: 70, vx: 0, vy: 8, onGround: false }
  R.moveBody(b, solids, false)
  assert.equal(b.y, 230)
  assert.ok(b.onGround)
  b.vx = 60
  b.vy = 0
  R.moveBody(b, solids, false)
  assert.equal(b.x, 100 - 9)
})

test('下から抜けられる足場は、上から落ちたときだけ乗れて、降りる指示で素通りする', () => {
  const solids = [{ x: 0, y: 160, w: 100, h: 10, oneway: true }]
  const up = { x: 50, y: 175, w: 18, h: 70, vx: 0, vy: -8 }
  R.moveBody(up, solids, false)
  assert.equal(up.y, 167)
  const down = { x: 50, y: 158, w: 18, h: 70, vx: 0, vy: 4 }
  R.moveBody(down, solids, false)
  assert.equal(down.y, 160)
  const drop = { x: 50, y: 160, w: 18, h: 70, vx: 0, vy: 4 }
  R.moveBody(drop, solids, true)
  assert.equal(drop.y, 164)
})

test('壊れた保存値や形の違う保存値は、既定値に戻す', () => {
  const d = R.defaultSave()
  for (const raw of [null, '', '{', '[]', '5', 'null']) assert.deepEqual(R.loadSave(raw, 4), d, String(raw))
  const odd = R.loadSave(JSON.stringify({ stage: 9, lv: 0, exp: -1, gems: 'x', upHp: 99, upAtk: 1.5, best: -3, mute: 'yes' }), 4)
  assert.deepEqual(odd, d)
})

test('正しい保存値は読み込む。経験値は今のレベルの必要量より小さい物だけ', () => {
  const s = R.loadSave(JSON.stringify({ v: 1, stage: 2, lv: 4, exp: 10, gems: 33, upHp: 1, upAtk: 2, best: 40, cleared: 1, mute: true }), 4)
  assert.deepEqual(s, { v: 1, hero: 'momiji', stage: 2, lv: 4, exp: 10, gems: 33, upHp: 1, upAtk: 2, best: 40, cleared: 1, mute: true })
  assert.equal(R.loadSave(JSON.stringify({ lv: 2, exp: R.expNeed(2) }), 4).exp, 0)
})

test('主人公の選択だけを切り替え、古い保存や不正な名前でも進行と強化を残す', () => {
  const old = { stage: 2, lv: 4, exp: 8, gems: 13, upHp: 2, upAtk: 1, cleared: 1, best: 25, mute: true }
  for (const hero of [undefined, null, 'momiji', 'rin', 'constructor', ['rin']]) {
    const s = R.loadSave(JSON.stringify({ ...old, hero }), 4)
    assert.deepEqual(s, { v: 1, ...old, hero: hero === 'rin' ? 'rin' : 'momiji' })
  }
})

test('歩きと走りは同じ距離で左右の接地がそろい、両足で一巡する', () => {
  const step = R.MOTION.step
  for (const running of [false, true]) {
    const base = running ? 8 : 0
    const frames = Array.from({ length: 200 }, (_, i) => R.strideFrame(i * step / 100, running))
    assert.deepEqual([...new Set(frames)], Array.from({ length: 8 }, (_, i) => base + i))
    assert.equal(frames[100], base + 4)
    assert.equal(R.strideFrame(2 * step, running), base)
  }
})

test('通常の跳びは踏み切りから下降まで順に進み、小さな跳びでも頂点が速度の反転に合う', () => {
  const frames = Array.from({ length: 36 }, (_, i) => R.jumpFrame(-R.PHYS.jump + (i + 1) * R.PHYS.g, true))
  assert.deepEqual([...new Set(frames)], [16, 17, 18, 19, 20, 21])
  assert.equal(R.jumpFrame(0, true), 19)
  assert.equal(R.jumpFrame(-3, true), 18)
  assert.equal(R.jumpFrame(3, true), 20)
  assert.equal(R.jumpFrame(R.PHYS.maxFall, true), 21)
  assert.equal(R.jumpFrame(0.5, false), 20, '足場から降りたときは跳び上がらない')
})

test('着地は静止時だけ沈み込み、移動中は 3 刻みで次の一歩へ移る', () => {
  const poses = (moving) => Array.from({ length: R.MOTION.landing + 1 }, (_, i) =>
    R.landingFrame(R.MOTION.landing - i, moving))
  assert.deepEqual(poses(false), [22, 22, 23, 23, 23, 23, 22, 22, 22, null])
  assert.deepEqual(poses(true), [22, 22, 22, null, null, null, null, null, null, null])
})

test('スティックは、少し倒すと歩き、大きく倒すと走る。ほとんど倒さなければ止まる', () => {
  const r = R.STICK.radius
  assert.deepEqual(
    (({ left, right, down, run }) => ({ left, right, down, run }))(R.stickInput(r * 0.1, 0)),
    { left: false, right: false, down: false, run: false },
  )
  const walk = R.stickInput(r * 0.5, 0)
  assert.equal(walk.right, true)
  assert.equal(walk.run, false)
  const run = R.stickInput(-r * 2, 0)
  assert.equal(run.left, true)
  assert.equal(run.run, true)
  assert.equal(run.nx, -1)
})

test('スティックの下は、横より下に大きく倒したときだけ', () => {
  const r = R.STICK.radius
  assert.equal(R.stickInput(0, r).down, true)
  assert.equal(R.stickInput(r, r * 0.6).down, false)
  assert.equal(R.stickInput(0, r * 0.3).down, false)
})

test('攻撃の届く範囲は、絵を大きくした分だけ伸びる', () => {
  assert.ok(R.DRAW_H > 84)
  assert.equal(R.ATTACKS.jab.hits[0].x1, Math.round(34 * R.BODY_K))
  assert.equal(R.AIR_KICK.y0, Math.round(-48 * R.BODY_K))
  // 下の端は前のまま（背の低い敵にも当たる）
  assert.equal(R.ATTACKS.jab.hits[0].y1, -34)
  // 当たる体の四角は、立ち姿の絵の高さに近い
  assert.ok(R.HURT.h <= R.DRAW_H && R.HURT.h >= R.DRAW_H * 0.7)
})

test('しゃがみ攻撃は足もとだけに当たり、コマンド技は高く浮かせる', () => {
  const low = R.ATTACKS.low.hits[0]
  assert.equal(low.y1, 0)
  assert.ok(-low.y0 < R.HURT.crouchH)
  assert.ok(R.ATTACKS.rising.hits[0].up < R.ATTACKS.kick.hits[0].up)
})

test('足払いは左右とも前方の足もとに届き、背後や空中の敵には当たらない', () => {
  const hit = R.ATTACKS.low.hits[0]
  for (const dir of [1, -1]) {
    const box = R.hitBox(hit, 100, 230, dir)
    const enemy = (dx, lift) => ({ x: 100 + dir * dx - 5, y: 210 - lift, w: 10, h: 20 })
    assert.ok(R.overlap(box, enemy(50, 0)))
    assert.ok(!R.overlap(box, enemy(-20, 0)))
    assert.ok(!R.overlap(box, enemy(80, 0)))
    assert.ok(!R.overlap(box, enemy(28, 26)))
  }
})

test('止まっていると、少しあとから向き替えのこまで正面を向き、そのまま待つ', () => {
  assert.equal(R.standFrame(0), 0)
  assert.equal(R.standFrame(R.STAND.turnAfter - 1), 0)
  assert.equal(R.standFrame(R.STAND.turnAfter), 1)
  assert.equal(R.standFrame(10000), R.STAND.front)
})

test('コマンド技は 下 を離してから前に倒して攻めたときだけ。下を押したままや、時間がたったら出ない', () => {
  assert.equal(R.isCommand(3, 1, 1), true)
  assert.equal(R.isCommand(3, -1, -1), true)
  assert.equal(R.isCommand(0, 1, 1), false)
  assert.equal(R.isCommand(3, -1, 1), false)
  assert.equal(R.isCommand(3, 0, 1), false)
  assert.equal(R.isCommand(R.COMMAND.within + 1, 1, 1), false)
})

test('続けて当てると回数が増え、間があくと 1 に戻る', () => {
  assert.equal(R.comboAfterHit(0, -999, 100), 1)
  assert.equal(R.comboAfterHit(3, 100, 100 + R.COMBO.gap), 4)
  assert.equal(R.comboAfterHit(3, 100, 101 + R.COMBO.gap), 1)
})

test('しゃがんで構えると、正面からの攻撃だけ痛さが半分になる（1 なら受けない）', () => {
  assert.equal(R.guardedDamage(2, true, 1, 100, 120), 1)
  assert.equal(R.guardedDamage(1, true, 1, 100, 120), 0)
  assert.equal(R.guardedDamage(2, true, 1, 100, 80), 2)
  assert.equal(R.guardedDamage(2, false, 1, 100, 120), 2)
  assert.equal(R.guardedDamage(2, true, -1, 100, 80), 1)
})

test('保存した主人公は、選べる主人公のときだけ読み込む', () => {
  for (const id of R.HEROES) assert.equal(R.loadSave(JSON.stringify({ hero: id }), 4).hero, id)
  assert.equal(R.loadSave(JSON.stringify({ hero: 'someone' }), 4).hero, 'momiji')
})

test('止まっているときにこちらを向くこまは、主人公ごとに替えられる', () => {
  assert.equal(R.standFrame(10000, 5), 5)
  assert.equal(R.standFrame(10000), R.STAND.front)
})

test('昇り膝は、回避の身をかがめたこまから前蹴りの膝上げ・打点へつなぎ、打点が 2 つある', () => {
  const clips = {
    counter: { seq: [[1, 1, ''], [2, 2, ''], [3, 1, ''], [4, 2, 'evade'], [5, 1, '']] },
    kick: { seq: [[10, 1, ''], [11, 2, ''], [12, 2, ''], [13, 2, ''], [14, 2, 'strike'], [15, 2, ''], [16, 1, 'land'], [17, 3, '']] },
  }
  const k = R.kneeClip(clips)
  assert.deepEqual(k.seq.map((s) => s[0]), [4, 12, 13, 14, 15, 16, 17])
  assert.equal(R.eventTimes(k, 'strike').length, 2)
  assert.equal(R.ATTACKS.knee.hits.length, 2)
})

test('昇り膝はシオンショットのあとのレベルで覚え、シオンショットより魔力が少なくてすむ', () => {
  assert.ok(R.UNLOCK.knee > R.UNLOCK.skill)
  assert.ok(R.KNEE_COST < R.SKILL_COST)
  assert.deepEqual(R.learnedAt(R.UNLOCK.knee), ['knee'])
})

test('残像は替わった直後がいちばん濃く、決めた刻みで消える', () => {
  assert.equal(R.ghostAlpha(0), R.GHOST.alpha)
  assert.ok(R.ghostAlpha(2) < R.ghostAlpha(1))
  assert.equal(R.ghostAlpha(R.GHOST.life), 0)
})

test('振り抜きの弧は当たる四角の高さに出て、足払いは低い弧になる', () => {
  const punch = R.swingOf(R.ATTACKS.jab.hits[0])
  assert.ok(punch.dy < -20 && !punch.low)
  assert.equal(R.swingOf(R.ATTACKS.low.hits[0]).low, true)
})

test('待機中の呼吸と重心は小さく、髪と裾は違う遅れで追いつき、移動開始時に戻る', () => {
  let motion = null
  for (let t = 1; t <= 1800; t++) {
    motion = R.idleMotion(t, motion)
    assert.ok(Math.abs(motion.lift) <= 1.5 && Math.abs(motion.lean) < 0.014)
    assert.ok(Math.abs(motion.hair.pos) < 2 && Math.abs(motion.hem.pos) < 2)
    if (t === 22) {
      assert.ok(motion.hair.pos > 0 && motion.hair.pos < motion.hem.pos)
      assert.ok(motion.hem.pos < 1)
    }
  }
  assert.equal(R.idleMotion(0, motion), null)
})

test('左右どちらからも斜めと正面を通る。再反転では途中から戻る', () => {
  for (const from of [-1, 1]) {
    let turn = R.nextTurn(null, from, -from, 0, true)
    const frames = []
    for (let i = 0; i < 12; i++) {
      assert.equal(turn.from, from)
      frames.push(turn.frame)
      if (i === 6) assert.equal(R.nextTurn(turn, -from, from, 0, true).frame, 3)
      turn = R.nextTurn(turn, -from, -from, 0, true)
    }
    assert.deepEqual(frames, [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6])
    assert.equal(turn, null)
    assert.equal(R.nextTurn(null, from, from, 120, false), null)
    assert.equal(R.nextTurn(null, from, from, 120, true).frame, 3)
    assert.equal(R.nextTurn(null, from, -from, 120, true).frame, 5)
  }
})

test('長い軌跡は蹴り脚だけに付き、足払いでは地面を越えない', () => {
  const a = R.ATTACKS
  for (const h of [a.jab.hits[0], ...a.combo.hits.slice(0, 2), a.counter.hits[0], a.rising.hits[0], a.knee.hits[0]]) {
    assert.equal(R.kickPath(h), null)
  }
  for (const h of [a.combo.hits[2], a.kick.hits[0], a.knee.hits[1], R.AIR_KICK]) {
    const path = R.kickPath(h)
    assert.ok(path[7] < path[1] && path[6] > path[0])
  }
  const low = R.kickPath(a.low.hits[0])
  assert.ok(low[7] < 0 && low[7] > low[1])
})
