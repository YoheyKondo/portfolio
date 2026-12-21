// ミツトモシのゲームの進み (assets/sim.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const SIM = require('../assets/sim.js')
const WD = require('../assets/world.js')

// 敵のいない部屋で、決めた場所に敵を 1 体だけ置いて確かめる
function lab(heroes, opts = {}) {
  const s = SIM.newState({ heroes, seed: 1 })
  s.lit = Object.fromEntries(WD.LANTERN_ROOMS.map((id) => [id, true]))
  SIM.enterRoom(s, 'izumi', null)
  s.players.forEach((p, i) => { p.x = 80 + i * 40; p.y = 140 })
  s.msgT = 0
  if (opts.enemy) {
    s.enemies.push({ id: 999, type: opts.enemy, x: opts.ex, y: opts.ey, hp: 50, maxHp: 50, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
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

test('剣士の攻撃は、向いている側の敵にだけ当たる', () => {
  const s = lab(['ken'], { enemy: 'koke', ex: 94, ey: 140 })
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
  const s = lab(['ken'], { enemy: 'koke', ex: 94, ey: 140 })
  s.players[0].dir = 'r'
  run(s, 1, { atk: true })
  run(s, 14)
  const after = enemy(s).hp
  assert.ok(after >= 50 - 6 && after < 50, String(after))
})

test('押したまま 45 刻み溜めて離すと溜め攻撃になり、溜めきる前に離すと出ない', () => {
  const s = lab(['ken'])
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

test('剣士の回転斬りは後ろの敵にも当たる', () => {
  const s = lab(['ken'], { enemy: 'toge', ex: 62, ey: 140 })
  s.players[0].dir = 'r'
  run(s, 1, { atk: true })
  run(s, 20 + SIM.CHARGE_FULL, { atk: true })
  const before = enemy(s).hp
  run(s, 1, {})
  run(s, 25)
  assert.ok(enemy(s).hp < before)
})

test('槍使いの溜め攻撃は前へ突っ込み、その間は攻撃を受けない', () => {
  const s = lab(['yari'])
  const p = s.players[0]
  p.dir = 'r'
  run(s, 1, { atk: true })
  run(s, 25 + SIM.CHARGE_FULL, { atk: true })
  const x0 = p.x
  run(s, 1, {})
  run(s, 3)
  const hp = s.heroes.yari.hp
  s.enemies.push({ id: 5, type: 'kitsune', x: p.x, y: p.y, hp: 9, maxHp: 9, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  run(s, 2)
  assert.equal(s.heroes.yari.hp, hp, '突進中に痛手を受けた')
  run(s, 12)
  assert.ok(p.x > x0 + 30, `${p.x} - ${x0}`)
})

test('術師は光の玉で離れた敵を撃ち、溜めると MP を 4 使って仲間ごと回復する', () => {
  const s = lab(['jutsu', 'ken'], { enemy: 'koke', ex: 80, ey: 80 })
  s.players[0].dir = 'u'
  run(s, 1, { atk: true })
  run(s, 30)
  assert.ok(enemy(s).hp < 50, '光の玉が当たらなかった')

  s.heroes.ken.hp = 5
  s.players[1].x = 100
  const mp = s.heroes.jutsu.mp
  run(s, 1, [{ atk: true }, {}])
  run(s, 25 + SIM.CHARGE_FULL, [{ atk: true }, {}])
  run(s, 1, [{}, {}])
  run(s, 10, [{}, {}])
  assert.equal(s.heroes.jutsu.mp, mp - SIM.HEAL_MP)
  assert.ok(s.heroes.ken.hp > 5)
})

test('術師の MP が足りないときは、溜めても回復せずに光の玉を撃つ', () => {
  const s = lab(['jutsu'])
  s.heroes.jutsu.mp = 1
  run(s, 1, { atk: true })
  run(s, 25 + SIM.CHARGE_FULL, { atk: true })
  run(s, 1, {})
  assert.equal(s.players[0].atkKind, 'jutsu')
  assert.equal(s.heroes.jutsu.mp, 1)
  assert.match(s.msg, /MP/)
})

test('経験値でレベルが上がり、上がった分だけ体力が増える。控えの主人公にも半分入る', () => {
  const s = lab(['ken'])
  const hp = s.heroes.ken.hp
  SIM.gainXp(s, WD.xpToNext(1))
  assert.equal(s.heroes.ken.lv, 2)
  assert.equal(s.heroes.ken.hp, hp + WD.HEROES.ken.grow.hp)
  assert.equal(s.heroes.yari.xp, Math.floor(WD.xpToNext(1) / 2))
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
  SIM.enterRoom(s, 'iriguchi', 'e')
  assert.equal(s.enemies.length, 0)
})

test('参道の茨は、五つの灯籠がすべて灯るまで通れない', () => {
  const s = SIM.newState({ seed: 5 })
  s.lit = {}
  SIM.enterRoom(s, 'sando', 'w')
  const gx = 9 * 16 + 8, gy = 10 * 16 + 8
  assert.equal(SIM.blocked(s, gx, gy, 5), true)
  s.lit = Object.fromEntries(WD.LANTERN_ROOMS.map((id) => [id, true]))
  assert.equal(SIM.blocked(s, gx, gy, 5), false)
})

test('東の出口から出ると、隣の部屋の西の端に立つ', () => {
  const s = SIM.newState({ seed: 5 })
  s.enemies = []
  s.lit.iriguchi = true
  const p = s.players[0]
  p.x = WD.W - 12; p.y = 5 * 16 + 8
  run(s, 40, { mx: 1 })
  assert.equal(s.room, 'komichi')
  assert.ok(p.x < 60, String(p.x))
  assert.equal(p.dir, 'r')
})

test('2 人のとき、倒れた仲間はそばに立つと起き上がり、2 人とも倒れるとやられる', () => {
  const s = lab(['ken', 'yari'])
  const [a, b] = s.players
  s.heroes.yari.hp = 1
  s.enemies.push({ id: 7, type: 'kitsune', x: b.x, y: b.y, hp: 99, maxHp: 99, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  run(s, 1, [{}, {}])
  assert.equal(b.down, true)
  assert.equal(s.mode, 'play')
  s.enemies = []
  a.x = b.x + 10; a.y = b.y
  run(s, SIM.REVIVE_FRAMES + 2, [{}, {}])
  assert.equal(b.down, false)
  assert.ok(s.heroes.yari.hp > 0)
  for (const p of s.players) { s.heroes[p.hero].hp = 1; p.inv = 0 }
  s.enemies.push({ id: 8, type: 'koke', x: a.x, y: a.y, hp: 99, maxHp: 99, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  b.x = a.x; b.y = a.y
  run(s, 1, [{}, {}])
  assert.equal(s.mode, 'over')
})

test('1 人のときは体力が 0 になるとやられ、やり直すと戻り先で体力が満ちる', () => {
  const s = lab(['ken'])
  s.checkpoint = 'izumi'
  s.heroes.ken.hp = 1
  s.enemies.push({ id: 7, type: 'koke', x: s.players[0].x, y: s.players[0].y, hp: 9, maxHp: 9, dir: 'd', st: 'idle', t: 999, kx: 0, ky: 0, hurt: 0, hitBy: [], vx: 0, vy: 0, z: 0 })
  run(s, 1)
  assert.equal(s.mode, 'over')
  const lv = s.heroes.ken.lv
  SIM.retry(s)
  assert.equal(s.mode, 'play')
  assert.equal(s.room, 'izumi')
  assert.equal(s.heroes.ken.hp, WD.heroStats('ken', lv).maxHp)
})

test('リング型メニュー：1 人のときだけ交代が出て、回復の実は減った体力にだけ使える', () => {
  const solo = lab(['ken'])
  const kinds = SIM.menuEntries(solo, 0).map((e) => e.k + (e.hero || e.item || ''))
  assert.deepEqual(kinds, ['itemherb', 'itemether', 'swapyari', 'swapjutsu', 'close'])
  assert.equal(SIM.applyAct(solo, 0, { k: 'item', item: 'herb' }), false, '満タンでも使えた')
  solo.heroes.ken.hp = 3
  const n = solo.inv.herb
  assert.equal(SIM.applyAct(solo, 0, { k: 'item', item: 'herb' }), true)
  assert.equal(solo.inv.herb, n - 1)
  assert.ok(solo.heroes.ken.hp > 3)
  assert.equal(SIM.applyAct(solo, 0, { k: 'swap', hero: 'jutsu' }), true)
  assert.equal(solo.players[0].hero, 'jutsu')

  const coop = lab(['ken', 'yari'])
  assert.ok(!SIM.menuEntries(coop, 1).some((e) => e.k === 'swap'))
  assert.equal(SIM.applyAct(coop, 1, { k: 'swap', hero: 'jutsu' }), false)
})

test('メニューを開いている間は時間が止まる', () => {
  const s = lab(['ken'], { enemy: 'koke', ex: 120, ey: 140 })
  const tick = s.tick
  run(s, 30, { menu: true, mx: 1 })
  assert.equal(s.tick, tick)
  assert.equal(s.players[0].x, 80)
})

test('朽ち木の主：疲れている間は 2 倍効き、倒すと記録して少し後にクリアになる', () => {
  const s = SIM.newState({ seed: 9 })
  s.lit = Object.fromEntries(WD.LANTERN_ROOMS.map((id) => [id, true]))
  SIM.enterRoom(s, 'yashiro', 'n')
  const boss = s.enemies.find((e) => e.type === 'nushi')
  assert.ok(boss)
  const p = s.players[0]
  p.x = boss.x; p.y = boss.y + 28; p.dir = 'u'
  boss.st = 'tired'; boss.t = 999
  s.heroes.ken.lv = 10 // 攻撃力 12。疲れていなければ 10〜11、疲れていれば 2 倍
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
  assert.equal(s.beaten, true)
  assert.equal(s.enemies.filter((e) => e.type === 'nushi').length, 0)
  run(s, 200)
  assert.equal(s.mode, 'clear')
  SIM.enterRoom(s, 'yashiro', 'n')
  assert.equal(s.enemies.length, 0, '倒した後もボスが出た')
})

test('保存値を読み戻すとレベル・持ち物・灯籠が続き、体力は満タンで始まる', () => {
  const s = SIM.newState({ seed: 2 })
  s.heroes.yari.lv = 4
  s.heroes.yari.xp = 3
  s.inv.herb = 5
  s.lit.iriguchi = true
  s.checkpoint = 'iriguchi'
  s.players[0].hero = 'yari'
  const sv = SIM.loadSave(JSON.parse(JSON.stringify(SIM.saveData(s))))
  const t = SIM.newState({ save: sv, seed: 2 })
  assert.equal(t.heroes.yari.lv, 4)
  assert.equal(t.heroes.yari.hp, WD.heroStats('yari', 4).maxHp)
  assert.equal(t.inv.herb, 5)
  assert.equal(t.players[0].hero, 'yari')
  assert.equal(t.room, 'iriguchi')
  assert.equal(t.enemies.length, 0)
})

test('壊れた保存値は読まないか、合わない所を既定値に戻す', () => {
  for (const raw of [null, 3, 'x', [], {}, { v: 2 }]) assert.equal(SIM.loadSave(raw), null, JSON.stringify(raw))
  const sv = SIM.loadSave({ v: 1, heroes: { ken: { lv: 99, xp: 5 }, yari: { lv: 3, xp: 9999 }, jutsu: 'x' }, inv: { herb: 50, ether: -1 }, lit: { komichi: 1, sawa: true, nope: true }, checkpoint: 'yashiro', hero: 'boss', beaten: 'yes' })
  assert.deepEqual(sv.heroes.ken, { lv: 1, xp: 0 })
  assert.deepEqual(sv.heroes.yari, { lv: 3, xp: WD.xpToNext(3) - 1 })
  assert.deepEqual(sv.inv, { herb: 2, ether: 1 })
  assert.deepEqual(sv.lit, { sawa: true })
  assert.equal(sv.checkpoint, WD.START_ROOM, '敵の残る部屋が戻り先になった')
  assert.equal(sv.hero, 'ken')
  assert.equal(sv.beaten, false)
  // 読んだ結果から、そのまま始められる
  assert.equal(SIM.newState({ save: sv }).mode, 'play')
})

test('描く側へ渡す様子は JSON にでき、小さい', () => {
  const s = SIM.newState({ seed: 4, heroes: ['ken', 'jutsu'] })
  run(s, 120, [{ mx: 1, atk: true }, { my: -1 }])
  const snap = SIM.snapshot(s)
  const text = JSON.stringify(snap)
  assert.deepEqual(JSON.parse(text), snap)
  assert.ok(text.length < 6000, String(text.length))
  assert.equal(snap.players.length, 2)
  assert.equal(snap.heroes.jutsu.lv, 1)
})

test('同じ種と同じ入力なら、同じ進み方をする', () => {
  const play = () => {
    const s = SIM.newState({ seed: 77 })
    for (let i = 0; i < 600; i++) SIM.step(s, [{ mx: Math.sin(i / 30), my: Math.cos(i / 40), atk: i % 20 < 8 }])
    return JSON.stringify(SIM.snapshot(s))
  }
  assert.equal(play(), play())
})
