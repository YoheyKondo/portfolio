// ミツトモシのゲームの進み (assets/sim.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const SIM = require('../assets/sim.js')
const WD = require('../assets/world.js')

// 座標は地図の画素。O は確かめに使う泉の区画の左上（区画の中の位置に足して使う）
const O = WD.roomOrigin('izumi')
const ALL_LIT = () => Object.fromEntries(WD.LANTERN_ROOMS.map((id) => [id, true]))

// 敵のいない区画（泉）で、決めた場所に敵を 1 体だけ置いて確かめる。ex, ey は泉の区画の中の位置
function lab(heroes, opts = {}) {
  const s = SIM.newState({ heroes, seed: 1 })
  s.lit = ALL_LIT()
  SIM.enterRoom(s, 'izumi')
  s.players.forEach((p, i) => { p.x = O.x + 80 + i * 40; p.y = O.y + 140 })
  s.msgT = 0
  if (opts.enemy) {
    s.enemies.push({ id: 999, type: opts.enemy, x: O.x + opts.ex, y: O.y + opts.ey, hp: 50, maxHp: 50, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  }
  return s
}
const run = (s, n, inp) => { for (let i = 0; i < n; i++) SIM.step(s, Array.isArray(inp) ? inp : [inp || {}]) }
const enemy = (s) => s.enemies.find((e) => e.id === 999)

test('始めは森の入口の決まった場所に立ち、入口の敵が出ている', () => {
  const s = SIM.newState({ seed: 3 })
  assert.equal(s.room, 'iriguchi')
  assert.equal(s.players.length, 1)
  assert.equal(s.coop, false)
  assert.deepEqual([s.players[0].x, s.players[0].y], [WD.START_POS.x, WD.START_POS.y])
  assert.equal(s.enemies.length, WD.ROOMS.iriguchi.enemies.length)
})

test('リンの攻撃は、向いている側の敵にだけ当たる', () => {
  const s = lab(['rin'], { enemy: 'koke', ex: 94, ey: 140 })
  s.players[0].dir = 'l'
  run(s, 1, { atk: true })
  run(s, 14)
  assert.equal(enemy(s).hp, 50, '後ろの敵に当たった')
  s.players[0].dir = 'r'
  run(s, 6)
  run(s, 1, { atk: true })
  run(s, 14)
  assert.ok(enemy(s).hp < 50)
})

test('1 回の振りは同じ敵に 1 度だけ当たる', () => {
  const s = lab(['rin'], { enemy: 'koke', ex: 94, ey: 140 })
  s.players[0].dir = 'r'
  run(s, 1, { atk: true })
  run(s, 14)
  const after = enemy(s).hp
  assert.ok(after >= 50 - 6 && after < 50, String(after))
})

test('押したまま 45 刻み溜めて離すと溜め攻撃になり、溜めきる前に離すと出ない', () => {
  const s = lab(['rin'])
  run(s, 1, { atk: true })
  run(s, 20, { atk: true }) // 最初の振りが終わる
  run(s, 10, { atk: true })
  run(s, 1, {})
  assert.equal(s.players[0].atkKind, '', '溜めきる前に溜め攻撃が出た')
  run(s, 20)
  run(s, 1, { atk: true })
  run(s, 20 + SIM.CHARGE_FULL, { atk: true })
  assert.equal(s.players[0].charge, SIM.CHARGE_FULL)
  run(s, 1, {})
  assert.equal(s.players[0].atkKind, 'ken2')
})

test('リンの回転斬りは後ろの敵にも当たる', () => {
  const s = lab(['rin'], { enemy: 'toge', ex: 62, ey: 140 })
  s.players[0].dir = 'r'
  run(s, 1, { atk: true })
  run(s, 20 + SIM.CHARGE_FULL, { atk: true })
  const before = enemy(s).hp
  run(s, 1, {})
  run(s, 25)
  assert.ok(enemy(s).hp < before)
})

test('トウカの溜め攻撃は前へ突っ込み、その間は攻撃を受けない', () => {
  const s = lab(['touka'])
  const p = s.players[0]
  p.dir = 'r'
  run(s, 1, { atk: true })
  run(s, 25 + SIM.CHARGE_FULL, { atk: true })
  const x0 = p.x
  run(s, 1, {})
  run(s, 3)
  const hp = s.heroes.touka.hp
  s.enemies.push({ id: 5, type: 'kitsune', x: p.x, y: p.y, hp: 9, maxHp: 9, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  run(s, 2)
  assert.equal(s.heroes.touka.hp, hp, '突進中に痛手を受けた')
  run(s, 12)
  assert.ok(p.x > x0 + 30, `${p.x} - ${x0}`)
})

test('ユキは光の玉で離れた敵を撃ち、溜めると MP を 4 使って仲間ごと回復する', () => {
  const s = lab(['yuki', 'rin'], { enemy: 'koke', ex: 80, ey: 80 })
  s.players[0].dir = 'u'
  run(s, 1, { atk: true })
  run(s, 30)
  assert.ok(enemy(s).hp < 50, '光の玉が当たらなかった')

  s.heroes.rin.hp = 5
  s.players[1].x = O.x + 100
  const mp = s.heroes.yuki.mp
  run(s, 1, [{ atk: true }, {}])
  run(s, 25 + SIM.CHARGE_FULL, [{ atk: true }, {}])
  run(s, 1, [{}, {}])
  run(s, 10, [{}, {}])
  assert.equal(s.heroes.yuki.mp, mp - SIM.HEAL_MP)
  assert.ok(s.heroes.rin.hp > 5)
})

test('ユキの MP が足りないときは、溜めても回復せずに光の玉を撃つ', () => {
  const s = lab(['yuki'])
  s.heroes.yuki.mp = 1
  run(s, 1, { atk: true })
  run(s, 25 + SIM.CHARGE_FULL, { atk: true })
  run(s, 1, {})
  assert.equal(s.players[0].atkKind, 'jutsu')
  assert.equal(s.heroes.yuki.mp, 1)
  assert.match(s.msg, /MP/)
})

test('経験値でレベルが上がり、上がった分だけ体力が増える。控えの主人公にも半分入る', () => {
  const s = lab(['rin'])
  const hp = s.heroes.rin.hp
  SIM.gainXp(s, WD.xpToNext(1))
  assert.equal(s.heroes.rin.lv, 2)
  assert.equal(s.heroes.rin.hp, hp + WD.HEROES.rin.grow.hp)
  assert.equal(s.heroes.touka.xp, Math.floor(WD.xpToNext(1) / 2))
  assert.ok(s.saveNow)
})

test('部屋の敵を全部倒すと灯籠が灯り、戻り先になり、その部屋には敵がもう出ない', () => {
  const s = SIM.newState({ seed: 5 })
  for (const e of s.enemies) e.hp = 0
  s.enemies = []
  run(s, 1)
  assert.equal(s.lit.iriguchi, true)
  assert.equal(s.checkpoint, 'iriguchi')
  assert.ok(s.saveNow)
  SIM.enterRoom(s, 'iriguchi')
  assert.equal(s.enemies.filter((e) => e.zone === 'iriguchi').length, 0)
})

test('参道の茨は、森の灯籠がすべて灯るまで通れない（ほかのエリアの灯籠は関係ない）', () => {
  const s = SIM.newState({ seed: 5 })
  s.lit = {}
  const o = WD.roomOrigin('sando')
  const gx = o.x + 9 * 16 + 8, gy = o.y + 10 * 16 + 8
  assert.equal(SIM.blocked(s, gx, gy, 5), true)
  for (const id of WD.AREA_LANTERNS.mori) s.lit[id] = true
  assert.equal(SIM.blocked(s, gx, gy, 5), false)
})

test('封じの門は、そのエリアのボスを倒すまで通れない', () => {
  const s = SIM.newState({ seed: 5 })
  const o = WD.roomOrigin('yashiro')
  const gx = o.x + 19 * 16 + 8, gy = o.y + 5 * 16 + 8
  assert.equal(SIM.blocked(s, gx, gy, 5), true)
  s.beaten.mori = true
  assert.equal(SIM.blocked(s, gx, gy, 5), false)
})

test('地図は切れ目なくつながり、歩いて隣の区画へ入ると名前が出て、近い区画の敵が出る', () => {
  const s = SIM.newState({ seed: 5 })
  s.lit.iriguchi = true
  s.enemies = []
  const p = s.players[0]
  const o = WD.roomOrigin('iriguchi')
  p.x = o.x + WD.W - 12; p.y = o.y + 5 * 16 + 8
  run(s, 40, { mx: 1 })
  assert.equal(s.room, 'komichi')
  assert.ok(p.x > o.x + WD.W, String(p.x))
  assert.equal(p.dir, 'r')
  assert.equal(s.msg, WD.ROOMS.komichi.name)
  assert.ok(s.enemies.some((e) => e.zone === 'komichi'), '入った区画の敵が出ていない')
})

test('遠く離れた区画の敵は消え、戻るとまた全部出る', () => {
  const s = SIM.newState({ seed: 5 })
  const n = s.enemies.filter((e) => e.zone === 'iriguchi').length
  assert.ok(n > 0)
  s.enemies.find((e) => e.zone === 'iriguchi').hp = 1
  const p = s.players[0]
  const far = WD.roomOrigin('izumi')
  p.x = far.x + 160; p.y = far.y + 90
  run(s, 1)
  assert.equal(s.enemies.filter((e) => e.zone === 'iriguchi').length, 0, '離れても敵が残った')
  p.x = WD.START_POS.x; p.y = WD.START_POS.y
  run(s, 1)
  const back = s.enemies.filter((e) => e.zone === 'iriguchi')
  assert.equal(back.length, n)
  assert.ok(back.every((e) => e.hp === e.maxHp))
})

test('2 人のときは、画面に 2 人とも収まる距離より離れられない（呼び寄せはしない）', () => {
  const s = SIM.newState({ seed: 5, heroes: ['rin', 'touka'] })
  s.lit = ALL_LIT()
  SIM.enterRoom(s, 'komichi')
  s.enemies = []
  const [a, b] = s.players
  const o = WD.roomOrigin('komichi')
  a.x = o.x + 20; a.y = o.y + 5 * 16 + 8
  b.x = a.x + 100; b.y = a.y
  run(s, 400, [{}, { mx: 1 }])
  assert.ok(b.x - a.x <= WD.W - 20, String(b.x - a.x))
  assert.ok(b.x - a.x > WD.W - 40, '離れられる所まで歩けていない')
  assert.equal(a.x, o.x + 20, '止まっている方が引き寄せられた')
})

test('1 人のとき、ヘルプの仲間が画面の外へ出たら自分の近くへ呼び寄せる', () => {
  const s = SIM.newState({ seed: 5, heroes: ['rin'], helper: 'touka' })
  s.lit = ALL_LIT()
  SIM.enterRoom(s, 'komichi')
  s.enemies = []
  const [me, pal] = s.players
  pal.x = me.x + WD.W; pal.y = me.y
  run(s, 1)
  assert.ok(Math.abs(pal.x - me.x) <= 20 && Math.abs(pal.y - me.y) <= 20, `${pal.x},${pal.y} / ${me.x},${me.y}`)
})

test('2 人のとき、倒れた仲間はそばに立つと起き上がり、2 人とも倒れるとやられる', () => {
  const s = lab(['rin', 'touka'])
  const [a, b] = s.players
  s.heroes.touka.hp = 1
  s.enemies.push({ id: 7, type: 'kitsune', x: b.x, y: b.y, hp: 99, maxHp: 99, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  run(s, 1, [{}, {}])
  assert.equal(b.down, true)
  assert.equal(s.mode, 'play')
  s.enemies = []
  a.x = b.x + 10; a.y = b.y
  run(s, SIM.REVIVE_FRAMES + 2, [{}, {}])
  assert.equal(b.down, false)
  assert.ok(s.heroes.touka.hp > 0)
  for (const p of s.players) { s.heroes[p.hero].hp = 1; p.inv = 0 }
  s.enemies.push({ id: 8, type: 'koke', x: a.x, y: a.y, hp: 99, maxHp: 99, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  b.x = a.x; b.y = a.y
  run(s, 1, [{}, {}])
  assert.equal(s.mode, 'over')
})

test('1 人のときは体力が 0 になるとやられ、やり直すと戻り先で体力が満ちる', () => {
  const s = lab(['rin'])
  s.checkpoint = 'izumi'
  s.heroes.rin.hp = 1
  s.enemies.push({ id: 7, type: 'koke', x: s.players[0].x, y: s.players[0].y, hp: 9, maxHp: 9, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  run(s, 1)
  assert.equal(s.mode, 'over')
  const lv = s.heroes.rin.lv
  SIM.retry(s)
  assert.equal(s.mode, 'play')
  assert.equal(s.room, 'izumi')
  assert.equal(s.heroes.rin.hp, WD.heroStats('rin', lv).maxHp)
})

test('メニュー：1 人のときだけ交代が出て、回復の実は減った体力にだけ使える', () => {
  const solo = lab(['rin'])
  const kinds = SIM.menuEntries(solo, 0).map((e) => e.k + (e.hero || e.item || ''))
  assert.deepEqual(kinds, ['itemherb', 'itemether', ...WD.HERO_IDS.filter((id) => id !== solo.players[0].hero).map((id) => 'swap' + id), 'close'])
  assert.equal(SIM.applyAct(solo, 0, { k: 'item', item: 'herb' }), false, '満タンでも使えた')
  solo.heroes.rin.hp = 3
  const n = solo.inv.herb
  assert.equal(SIM.applyAct(solo, 0, { k: 'item', item: 'herb' }), true)
  assert.equal(solo.inv.herb, n - 1)
  assert.ok(solo.heroes.rin.hp > 3)
  assert.equal(SIM.applyAct(solo, 0, { k: 'swap', hero: 'yuki' }), true)
  assert.equal(solo.players[0].hero, 'yuki')

  const coop = lab(['rin', 'touka'])
  assert.ok(!SIM.menuEntries(coop, 1).some((e) => e.k === 'swap'))
  assert.equal(SIM.applyAct(coop, 1, { k: 'swap', hero: 'yuki' }), false)
})

test('メニューを開いている間は時間が止まる', () => {
  const s = lab(['rin'], { enemy: 'koke', ex: 120, ey: 140 })
  const tick = s.tick
  run(s, 30, { menu: true, mx: 1 })
  assert.equal(s.tick, tick)
  assert.equal(s.players[0].x, O.x + 80)
})

// ボスの区画の真ん中に立って、ボスを出す
function bossRoom(id, beaten) {
  const s = SIM.newState({ seed: 9, heroes: ['rin'] })
  s.lit = ALL_LIT()
  s.beaten = Object.assign({}, beaten)
  SIM.enterRoom(s, id)
  const o = WD.roomOrigin(id)
  s.players[0].x = o.x + WD.W / 2; s.players[0].y = o.y + 8 * 16 + 8
  run(s, 1)
  return s
}

test('朽ち木の主：疲れている間は 2 倍効き、倒すと森の封じが解けるが、クリアにはならない', () => {
  const s = bossRoom('yashiro', {})
  const boss = s.enemies.find((e) => e.type === 'nushi')
  assert.ok(boss)
  const p = s.players[0]
  p.x = boss.x; p.y = boss.y + 28; p.dir = 'u'
  boss.st = 'tired'; boss.t = 999
  s.heroes.rin.lv = 10 // 攻撃力 12。疲れていなければ 10〜11、疲れていれば 2 倍
  const hp0 = boss.hp
  run(s, 1, { atk: true })
  run(s, 12)
  const tired = hp0 - boss.hp
  assert.ok(tired >= 20, String(tired))
  boss.hp = 1
  p.inv = 999
  run(s, 20)
  p.x = boss.x
  run(s, 1, { atk: true })
  run(s, 12)
  assert.deepEqual(s.beaten, { mori: true })
  assert.equal(s.enemies.filter((e) => e.type === 'nushi').length, 0)
  assert.match(s.msg, /霧の沼/)
  run(s, 200)
  assert.equal(s.mode, 'play', '最初のボスでクリアになった')
  SIM.enterRoom(s, 'yashiro')
  run(s, 1)
  assert.ok(!s.enemies.some((e) => e.type === 'nushi'), '倒した後もボスが出た')
})

test('沼の主は跳びかかる前に輪を出し、降りた所の周りを打つ。空にいる間は攻撃が当たらない', () => {
  const s = bossRoom('numaboss', { mori: true })
  const boss = s.enemies.find((e) => e.type === 'oogama')
  assert.ok(boss, '沼の主が出ていない')
  const p = s.players[0]
  boss.st = 'jump'; boss.t = 60; boss.n = 1
  p.inv = 0
  const hp0 = s.heroes.rin.hp
  run(s, 30)
  assert.ok(boss.z > 10, '跳んでいない')
  const bhp = boss.hp
  s.shots.push({ id: 1e6, k: 'arrow', x: boss.x, y: boss.y, vx: 0, vy: 0, t: 5, atk: 9, mult: 1, mine: true, owner: 0 })
  run(s, 1)
  assert.equal(boss.hp, bhp, '空にいる沼の主に当たった')
  run(s, 30)
  assert.ok(s.heroes.rin.hp < hp0, '降りた所にいたのに痛手を受けない')
})

test('最後のエリアの火の主を倒すとクリアになる', () => {
  const s = bossRoom('yamaboss', { mori: true, numa: true })
  const boss = s.enemies.find((e) => e.type === 'enryu')
  assert.ok(boss, '火の主が出ていない')
  const p = s.players[0]
  s.heroes.rin.lv = 20
  p.inv = 9999
  boss.hp = 1; boss.st = 'tired'; boss.t = 999
  p.x = boss.x; p.y = boss.y + 28; p.dir = 'u'
  run(s, 1, { atk: true })
  run(s, 12)
  assert.equal(s.beaten.yama, true)
  run(s, 200)
  assert.equal(s.mode, 'clear')
})

test('保存値を読み戻すとレベル・持ち物・灯籠が続き、体力は満タンで始まる', () => {
  const s = SIM.newState({ seed: 2 })
  s.heroes.touka.lv = 4
  s.heroes.touka.xp = 3
  s.inv.herb = 5
  s.lit.iriguchi = true
  s.checkpoint = 'iriguchi'
  s.players[0].hero = 'touka'
  const sv = SIM.loadSave(JSON.parse(JSON.stringify(SIM.saveData(s))))
  const t = SIM.newState({ save: sv, seed: 2 })
  assert.equal(t.heroes.touka.lv, 4)
  assert.equal(t.heroes.touka.hp, WD.heroStats('touka', 4).maxHp)
  assert.equal(t.inv.herb, 5)
  assert.equal(t.players[0].hero, 'touka')
  assert.equal(t.room, 'iriguchi')
  assert.equal(t.enemies.length, 0)
})

test('壊れた保存値は読まないか、合わない所を既定値に戻す', () => {
  for (const raw of [null, 3, 'x', [], {}, { v: 2 }]) assert.equal(SIM.loadSave(raw), null, JSON.stringify(raw))
  const sv = SIM.loadSave({ v: 1, heroes: { ken: { lv: 99, xp: 5 }, yari: { lv: 3, xp: 9999 }, jutsu: 'x' }, inv: { herb: 50, ether: -1 }, lit: { komichi: 1, sawa: true, nope: true }, checkpoint: 'yashiro', hero: 'boss', beaten: { mori: 'yes', numa: true, nope: true } })
  assert.deepEqual(sv.heroes.rin, { lv: 1, xp: 0 })
  assert.deepEqual(sv.heroes.touka, { lv: 3, xp: WD.xpToNext(3) - 1 })
  assert.deepEqual(sv.inv, { herb: 2, ether: 1 })
  assert.deepEqual(sv.lit, { sawa: true })
  assert.equal(sv.checkpoint, WD.START_ROOM, '敵の残る部屋が戻り先になった')
  assert.equal(sv.hero, WD.HERO_IDS[0])
  assert.deepEqual(sv.beaten, { numa: true })
  // エリアが 1 つだった頃の保存（倒したら true）は、森のボスを倒した物として読む
  assert.deepEqual(SIM.loadSave({ v: 1, beaten: true }).beaten, { mori: true })
  // 読んだ結果から、そのまま始められる
  assert.equal(SIM.newState({ save: sv }).mode, 'play')
})

test('描く側へ渡す様子は JSON にでき、小さい', () => {
  const s = SIM.newState({ seed: 4, heroes: ['rin', 'yuki'] })
  run(s, 120, [{ mx: 1, atk: true }, { my: -1 }])
  const snap = SIM.snapshot(s)
  const text = JSON.stringify(snap)
  assert.deepEqual(JSON.parse(text), snap)
  assert.ok(text.length < 6000, String(text.length))
  assert.equal(snap.players.length, 2)
  assert.equal(snap.heroes.yuki.lv, 1)
})

test('同じ種と同じ入力なら、同じ進み方をする', () => {
  const play = () => {
    const s = SIM.newState({ seed: 77 })
    for (let i = 0; i < 600; i++) SIM.step(s, [{ mx: Math.sin(i / 30), my: Math.cos(i / 40), atk: i % 20 < 8 }])
    return JSON.stringify(SIM.snapshot(s))
  }
  assert.equal(play(), play())
})

test('歩くのをやめるとその刻みで止まり、振っている間は流れない', () => {
  const s = lab(['rin'])
  const p = s.players[0]
  run(s, 10, { mx: 1 })
  const x = p.x
  run(s, 1, {})
  assert.equal(p.x, x, '手を離した後も進んだ')
  assert.equal(p.walk, 0)
  run(s, 1, { mx: 1, atk: true })
  const x2 = p.x
  run(s, 8, { mx: 1, atk: true })
  assert.equal(p.x, x2, '振っている間に流れた')
})

test('足の運びは進んだ距離で増える（速さに合わせて足が動く）', () => {
  const s = lab(['rin'])
  run(s, 10, { mx: 1 })
  const w = s.players[0].walk
  assert.ok(Math.abs(w - 10 * WD.heroStats('rin', 1).spd) < 0.01, String(w))
})

test('斜めに歩いても、今の向きが含まれていれば向きを変えない', () => {
  const s = lab(['rin'])
  const p = s.players[0]
  run(s, 1, { mx: 1 })
  assert.equal(p.dir, 'r')
  run(s, 5, { mx: 0.7, my: -0.7 })
  assert.equal(p.dir, 'r')
  run(s, 1, { my: -1 })
  assert.equal(p.dir, 'u')
})

test('壁の角に少しだけ掛かったときは、通れる側へ寄せて進める', () => {
  const s = SIM.newState({ seed: 1 })
  s.lit = Object.fromEntries(WD.LANTERN_ROOMS.map((id) => [id, true]))
  // 左上だけが壁で、右・下・右下が通れる所を探す
  let spot = null
  let o = null
  for (const room of Object.keys(WD.ROOMS)) {
    SIM.enterRoom(s, room)
    s.enemies = []
    o = WD.roomOrigin(room)
    const c = (x, y) => SIM.blocked(s, o.x + x * 16 + 8, o.y + y * 16 + 8, 7)
    for (let tx = 1; tx < WD.COLS - 2 && !spot; tx++) {
      for (let ty = 1; ty < WD.ROWS - 3 && !spot; ty++) {
        if (c(tx, ty) && !c(tx + 1, ty) && !c(tx, ty + 1) && !c(tx + 1, ty + 1) && !c(tx + 1, ty - 1) && !c(tx + 1, ty + 2) && !c(tx, ty + 2)) spot = [tx, ty]
      }
    }
    if (spot) break
  }
  assert.ok(spot, '確かめる場所が見つからなかった')
  const p = s.players[0]
  // 体の左の端が、壁のマスに 2 画素だけ掛かるように立つ
  p.x = o.x + (spot[0] + 1) * 16 + SIM.BODY - 2
  p.y = o.y + (spot[1] + 1) * 16 + 8
  run(s, 12, { my: -1 })
  assert.ok(p.y < o.y + (spot[1] + 1) * 16 + 2, '角に引っ掛かったまま進めなかった')
})

test('ダッシュは短く飛び出し、その間は攻撃を受けず、3 秒たつまで次は出ない', () => {
  const s = lab(['rin'])
  const p = s.players[0]
  p.dir = 'r'
  const x0 = p.x
  run(s, 1, { dash: true })
  run(s, SIM.DASH_FRAMES, {})
  assert.ok(p.x > x0 + 25, `${p.x} - ${x0}`)
  // 2 回目は出ない
  const x1 = p.x
  run(s, 1, { dash: true })
  run(s, SIM.DASH_FRAMES, {})
  assert.ok(Math.abs(p.x - x1) < 1, '続けて出た')
  run(s, SIM.DASH_CD, {})
  const x2 = p.x
  run(s, 1, { dash: true })
  run(s, SIM.DASH_FRAMES, {})
  assert.ok(p.x > x2 + 25, '3 秒後にまた出なかった')
})

test('ダッシュ中は敵に触れても痛手を受けず、押したままでは続けて出ない', () => {
  const s = lab(['rin'])
  const p = s.players[0]
  p.dir = 'r'
  run(s, 1, { dash: true })
  const hp = s.heroes.rin.hp
  s.enemies.push({ id: 5, type: 'kitsune', x: p.x + 4, y: p.y, hp: 9, maxHp: 9, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  run(s, 2, { dash: true })
  assert.equal(s.heroes.rin.hp, hp)
  assert.equal(p.dleft, 0)
})

test('ダッシュは歩いている向きへ出る（止まっていれば向いている向き）', () => {
  const s = lab(['rin'])
  const p = s.players[0]
  p.dir = 'r'
  const y0 = p.y
  run(s, 1, { my: -1, dash: true })
  run(s, SIM.DASH_FRAMES, {})
  assert.ok(p.y < y0 - 20, String(p.y))
})

test('スズはダッシュを 2 回続けられ、3 回目は 3 秒待つ', () => {
  const s = lab(['suzu'])
  const p = s.players[0]
  p.dir = 'r'
  const x0 = p.x
  run(s, 1, { dash: true })
  run(s, SIM.DASH_FRAMES, {})
  run(s, 1, { dash: true })
  run(s, SIM.DASH_FRAMES, {})
  assert.ok(p.x > x0 + 55, `${p.x} - ${x0}`)
  const x1 = p.x
  run(s, 1, { dash: true })
  run(s, SIM.DASH_FRAMES, {})
  assert.ok(Math.abs(p.x - x1) < 1, '3 回目が出た')
  run(s, SIM.DASH_CD, {})
  assert.equal(p.dleft, 2)
})

test('ブーメランは前へ飛んで戻り、行きと帰りで同じ敵に 2 回当たる。飛んでいる間は次を投げない', () => {
  const s = lab(['mao'], { enemy: 'koke', ex: 116, ey: 140 })
  const p = s.players[0]
  p.dir = 'r'
  let hits = 0, last = enemy(s).hp
  const count = (n, inp) => {
    for (let i = 0; i < n; i++) {
      run(s, 1, inp)
      const e = enemy(s)
      e.x = O.x + 116; e.y = O.y + 140; e.kx = e.ky = 0 // 押し戻されても同じ場所に置く
      if (e.hp < last) { hits++; last = e.hp }
    }
  }
  count(1, { atk: true })
  count(6)
  assert.equal(s.shots.filter((sh) => sh.k === 'boom').length, 1)
  count(1, { atk: true }) // 飛んでいる間は投げない
  count(3)
  assert.equal(s.shots.filter((sh) => sh.k === 'boom').length, 1)
  for (let i = 0; i < 150 && s.shots.length; i++) count(1)
  assert.equal(s.shots.length, 0, '戻ってこなかった')
  assert.equal(hits, 2)
})

test('マオの溜めは大きなブーメランで、飛んでくる胞子を払う', () => {
  const s = lab(['mao'])
  const p = s.players[0]
  p.dir = 'r'
  run(s, 1, { atk: true })
  run(s, 20 + SIM.CHARGE_FULL, { atk: true })
  run(s, 1, {})
  run(s, 6)
  const big = s.shots.find((sh) => sh.k === 'boom2')
  assert.ok(big, '大きいブーメランが出なかった')
  s.shots.push({ id: 1e6, k: 'spore', x: big.x + 2, y: big.y, vx: -1, vy: 0, t: 60, atk: 3, mine: false })
  run(s, 1)
  assert.ok(!s.shots.some((sh) => sh.k === 'spore'), '胞子を払えなかった')
})

test('スズの溜めは連続突きで、同じ敵に何度も当たる', () => {
  const s = lab(['suzu'], { enemy: 'kitsune', ex: 93, ey: 140 })
  const e = enemy(s)
  e.hp = e.maxHp = 200
  s.players[0].dir = 'r'
  run(s, 1, { atk: true })
  run(s, 12, { atk: true })
  run(s, SIM.CHARGE_FULL, { atk: true })
  const hp = e.hp
  let hits = 0, last = hp
  run(s, 1, {})
  for (let i = 0; i < 30; i++) {
    run(s, 1)
    e.x = s.players[0].x + 13 // 押し戻されても前に置き続ける
    e.kx = e.ky = 0
    if (e.hp < last) { hits++; last = e.hp }
  }
  assert.ok(hits >= 4, String(hits))
})

test('前の顔ぶれ（剣士・槍使い・術師）の保存値は今の主人公に置き換えて読み、ほかの主人公はいちばん低いレベルで加わる', () => {
  const sv = SIM.loadSave({ v: 1, heroes: { ken: { lv: 6, xp: 0 }, yari: { lv: 4, xp: 0 }, jutsu: { lv: 5, xp: 0 } }, inv: { herb: 1, ether: 0 }, lit: {}, opened: {}, checkpoint: 'iriguchi', beaten: false, hero: 'rin' })
  assert.deepEqual(sv.heroes.rin, { lv: 6, xp: 0 })
  assert.deepEqual(sv.heroes.touka, { lv: 4, xp: 0 })
  assert.deepEqual(sv.heroes.yuki, { lv: 5, xp: 0 })
  assert.deepEqual(sv.heroes.mao, { lv: 4, xp: 0 })
  assert.deepEqual(sv.heroes.suzu, { lv: 4, xp: 0 })
  assert.equal(SIM.loadSave({ v: 1, heroes: {}, hero: 'jutsu' }).hero, 'yuki', '前の主人公の名前で保存した最後の主人公')
})

test('前の格闘家と爪使いは同じスズにまとまり、高い方のレベルを引き継ぐ', () => {
  const sv = SIM.loadSave({ v: 1, heroes: { kaku: { lv: 3, xp: 0 }, tsume: { lv: 7, xp: 2 } }, hero: 'tsume' })
  assert.deepEqual(sv.heroes.suzu, { lv: 7, xp: 2 })
  assert.equal(sv.hero, 'suzu')
})

test('スズからリンに交代すると、続けて出せるダッシュは 1 回までになる', () => {
  const s = lab(['suzu'])
  assert.equal(s.players[0].dleft, 2)
  SIM.applyAct(s, 0, { k: 'swap', hero: 'rin' })
  assert.equal(s.players[0].dleft, 1)
})

test('キララは矢をまっすぐ射り、溜めると 3 本を広げて放つ', () => {
  const s = lab(['kirara'], { enemy: 'koke', ex: 150, ey: 140 })
  s.players[0].dir = 'r'
  run(s, 1, { atk: true })
  run(s, 7)
  assert.equal(s.shots.filter((sh) => sh.k === 'arrow').length, 1)
  run(s, 20)
  assert.ok(enemy(s).hp < 50, '矢が当たらなかった')
  run(s, 1, { atk: true })
  run(s, 25 + SIM.CHARGE_FULL, { atk: true })
  s.shots = []
  run(s, 1, {})
  run(s, 6)
  assert.equal(s.shots.filter((sh) => sh.k === 'arrow').length, 3)
})

test('シズクは水の弾を飛ばし、溜めると前を広くなぎ払うが、後ろには当たらない', () => {
  const s = lab(['shizuku'], { enemy: 'koke', ex: 150, ey: 140 })
  s.players[0].dir = 'r'
  run(s, 1, { atk: true })
  run(s, 6)
  assert.equal(s.shots.filter((sh) => sh.k === 'bolt').length, 1)
  run(s, 30)
  assert.ok(enemy(s).hp < 50, '水の弾が当たらなかった')
  const w = lab(['shizuku'], { enemy: 'koke', ex: 80 + 24, ey: 140 + 22 })
  w.enemies.push({ ...enemy(w), id: 998, x: O.x + 80 - 20, y: O.y + 140 })
  w.players[0].dir = 'r'
  run(w, 1, { atk: true })
  run(w, 30 + SIM.CHARGE_FULL, { atk: true })
  run(w, 1, {})
  run(w, 16)
  assert.ok(enemy(w).hp < 50, '前の斜めの敵に当たらなかった')
  assert.equal(w.enemies.find((e) => e.id === 998).hp, 50, '後ろの敵に当たった')
})

test('スミレの溜めは墨の輪で周りを打ち、輪の中の敵はしばらく半分の速さでしか動かない', () => {
  const s = lab(['sumire'], { enemy: 'koke', ex: 80 + 30, ey: 140 })
  run(s, 1, { atk: true })
  run(s, 30 + SIM.CHARGE_FULL, { atk: true })
  run(s, 1, {})
  run(s, 12)
  const e = enemy(s)
  assert.ok(e.hp < 50, '墨の輪が当たらなかった')
  assert.ok(e.slow > 100, String(e.slow))
  // 遅い間は、動きの残り時間が 2 刻みに 1 しか減らない
  e.t = 40
  run(s, 10)
  assert.equal(e.t, 35)
})

test('スミレは打たれても押し戻されにくい', () => {
  const push = (hero) => {
    const s = lab([hero], { enemy: 'kitsune', ex: 80 + 6, ey: 140 })
    run(s, 1)
    return Math.abs(s.players[0].kx) + Math.abs(s.players[0].ky)
  }
  assert.ok(push('sumire') < push('rin') * 0.6, `${push('sumire')} / ${push('rin')}`)
})

test('ホノカは火の玉を飛ばし、溜めると炎の波が並んだ敵を通り抜けてまとめて焼く', () => {
  const s = lab(['honoka'], { enemy: 'koke', ex: 150, ey: 140 })
  s.players[0].dir = 'r'
  run(s, 1, { atk: true })
  run(s, 6)
  assert.equal(s.shots.filter((sh) => sh.k === 'bolt').length, 1)
  const w = lab(['honoka'], { enemy: 'koke', ex: 130, ey: 140 })
  w.enemies.push({ ...enemy(w), id: 998, hitBy: [], x: O.x + 170, y: O.y + 140 })
  w.players[0].dir = 'r'
  run(w, 1, { atk: true })
  run(w, 30 + SIM.CHARGE_FULL, { atk: true })
  run(w, 1, {})
  run(w, 7)
  assert.equal(w.shots.filter((sh) => sh.k === 'flame').length, 1)
  for (const e of w.enemies) { e.t = 999 }
  run(w, 30)
  assert.ok(enemy(w).hp < 50, '手前の敵に当たらなかった')
  assert.ok(w.enemies.find((e) => e.id === 998).hp < 50, '炎が奥の敵まで届かなかった')
})

test('絵の左右の向きは、最後に左右へ歩いた向きのまま、上下に歩いても変わらない', () => {
  const s = lab(['rin'])
  const p = s.players[0]
  run(s, 3, { mx: -1, my: 0 })
  assert.equal(p.face, 'l')
  run(s, 5, { mx: 0, my: 1 })
  assert.equal(p.face, 'l')
  run(s, 3, { mx: 1, my: 0 })
  assert.equal(p.face, 'r')
  assert.equal(SIM.snapshot(s).players[0].face, 'r')
})

test('ツバキの鞭は槍より遠く（約 45 画素先）まで届く', () => {
  const s = lab(['tsubaki'], { enemy: 'koke', ex: 80 + 47, ey: 140 })
  s.players[0].dir = 'r'
  run(s, 1, { atk: true })
  run(s, 18)
  assert.ok(enemy(s).hp < 50)
  const y = lab(['touka'], { enemy: 'koke', ex: 80 + 47, ey: 140 })
  y.players[0].dir = 'r'
  run(y, 1, { atk: true })
  run(y, 18)
  assert.equal(enemy(y).hp, 50, '槍が届いた')
})

test('1 人のとき、ヘルプの仲間を連れて行ける。自分と同じ主人公は連れて行かない', () => {
  const s = SIM.newState({ seed: 1, heroes: ['rin'], helper: 'kirara' })
  assert.deepEqual(s.players.map((p) => p.hero), ['rin', 'kirara'])
  assert.equal(s.helper, true)
  assert.equal(s.coop, false, '2 人で遊ぶ扱いになった')
  assert.equal(SIM.newState({ seed: 1, heroes: ['rin'], helper: 'rin' }).players.length, 1)
  assert.equal(SIM.newState({ seed: 1, heroes: ['rin'], helper: 'nope' }).players.length, 1)
  // メニューの交代に、仲間の主人公は出さない
  assert.ok(!SIM.menuEntries(s, 0).some((e) => e.hero === 'kirara'))
  assert.ok(SIM.menuEntries(s, 0).some((e) => e.hero === 'shizuku'))
})

test('ヘルプの仲間は、近くの敵に向かって攻撃して倒す', () => {
  const s = lab(['rin'])
  const t = SIM.newState({ seed: 1, heroes: ['rin'], helper: 'touka' })
  t.lit = s.lit
  SIM.enterRoom(t, 'izumi')
  t.players[0].x = O.x + 40; t.players[0].y = O.y + 140
  t.players[1].x = O.x + 120; t.players[1].y = O.y + 140
  t.enemies.push({ id: 999, type: 'koke', x: O.x + 150, y: O.y + 120, hp: 8, maxHp: 8, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  run(t, 240)
  assert.ok(!t.enemies.some((e) => e.id === 999), '仲間が敵を倒さなかった')
})

test('ヘルプの仲間は、倒れた自分のそばへ来て起こす', () => {
  const s = SIM.newState({ seed: 1, heroes: ['rin'], helper: 'yuki' })
  s.lit = Object.fromEntries(WD.LANTERN_ROOMS.map((id) => [id, true]))
  SIM.enterRoom(s, 'izumi')
  const [me, pal] = s.players
  me.x = O.x + 60; me.y = O.y + 140; pal.x = O.x + 140; pal.y = O.y + 140
  me.down = true; s.heroes.rin.hp = 0
  run(s, 300)
  assert.equal(me.down, false, '起こしに来なかった')
})

test('今いる区画は 1 人目の足もとで決まり、ヘルプの仲間が先に隣へ入っても変わらない', () => {
  const s = SIM.newState({ seed: 1, heroes: ['rin'], helper: 'suzu' })
  s.enemies = []
  const pal = s.players[1]
  const o = WD.roomOrigin(WD.START_ROOM)
  pal.x = o.x + WD.W + 4; pal.y = o.y + 5 * 16 + 8
  s.players[0].x = o.x + WD.W - 40; s.players[0].y = pal.y
  SIM.step(s, [{}])
  assert.equal(s.room, WD.START_ROOM)
})

test('通して遊ぶ：エリアごとに灯籠を灯すと門が開き、主を倒すと次のエリアへ、最後の主でクリアになる', () => {
  const s = SIM.newState({ seed: 11 })
  s.heroes.rin.lv = 20
  const p = s.players[0]
  const killAll = (zone) => { for (const e of s.enemies) if (e.zone === zone) e.hp = 0; s.enemies = s.enemies.filter((e) => e.hp > 0) }
  for (const area of WD.AREA_IDS) {
    for (const id of WD.AREA_LANTERNS[area]) {
      SIM.enterRoom(s, id)
      s.enemies = []
      s.spawned = {}
      p.x = WD.roomOrigin(id).x + WD.W / 2; p.y = WD.roomOrigin(id).y + WD.H / 2
      run(s, 1)
      assert.ok(s.enemies.some((e) => e.zone === id), `${id} の敵が出ない`)
      killAll(id)
      run(s, 1)
      assert.equal(s.lit[id], true, `${id} の灯籠が灯らない`)
    }
    assert.ok(SIM.areaLit(s, area))
    const room = WD.AREAS[area].bossRoom
    const o = WD.roomOrigin(room)
    s.enemies = []
    s.spawned = {}
    p.x = o.x + WD.W / 2; p.y = o.y + 8 * 16 + 8; p.inv = 99999
    run(s, 1)
    const boss = s.enemies.find((e) => e.type === WD.AREAS[area].boss)
    assert.ok(boss, `${area} の主が出ない`)
    boss.hp = 1; boss.st = 'tired'; boss.t = 999; boss.z = 0
    p.x = boss.x; p.y = boss.y + 28; p.dir = 'u'
    run(s, 1, { atk: true })
    run(s, 12)
    assert.equal(s.beaten[area], true, `${area} の主を倒せない`)
  }
  run(s, 200)
  assert.equal(s.mode, 'clear')
})
