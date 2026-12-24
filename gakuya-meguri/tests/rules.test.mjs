// 遊びの決まり (assets/rules.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const R = require('../assets/rules.js')
const { T } = R

const room = (map, extra = {}) => R.parseRoom('t', Object.assign({ map }, extra))
const body = (x, y) => ({ x, y, w: 12, h: 30, vx: 0, vy: 0 })

test('部屋の文字から、地形と置く物を分けて読む', () => {
  const r = room(['#####', '#bdk#', '#####'], { doors: [{ id: 'a' }], items: ['key'] })
  assert.equal(r.w, 5)
  assert.equal(r.grid[1].join(''), '#...#')
  assert.equal(r.boxes.length, 1)
  assert.deepEqual([r.doors[0].id, r.doors[0].x, r.doors[0].y], ['a', 2, 1])
  assert.deepEqual([r.items[0].kind, r.items[0].x], ['key', 3])
})

test('左右に出口がある部屋は、7〜10 行目だけ端から出られる', () => {
  const r = room(Array.from({ length: 12 }, () => '....'), { right: 'next' })
  assert.equal(R.tileAt(r, 4, 8), '.')
  assert.equal(R.tileAt(r, 4, 3), '#')
  assert.equal(R.tileAt(r, -1, 8), '#', '左には出口がない')
})

test('床に落ちて止まり、板（=）は上からだけ乗れる', () => {
  const r = room(['......', '......', '..==..', '......', '######'])
  const b = body(2 * T, 0)
  for (let i = 0; i < 60; i++) { b.vy = Math.min(6, b.vy + 0.32); R.moveY(r, b, b.vy) }
  assert.ok(b.onGround)
  assert.equal(b.y + b.h, 2 * T, '板の上に立つ')
  const up = body(2 * T, 3 * T + 2)
  up.h = 12
  R.moveY(up && r, up, -20)
  assert.ok(up.y < 2 * T, '下からは板を抜けて上がれる')
})

test('ひびの壁・影の幕・閉じた格子は体を止め、開いた格子は通す', () => {
  const r = room(['.XCG.', '#####'])
  for (const x of [1, 2, 3]) assert.ok(R.hitsSolid(r, { x: x * T + 2, y: 2, w: 4, h: 4 }))
  r.gateOpen = true
  assert.ok(!R.hitsSolid(r, { x: 3 * T + 2, y: 2, w: 4, h: 4 }))
})

test('箱は押した分だけ動き、壁や別の箱に当たると止まる', () => {
  const r = room(['........#', '#########'])
  const a = r.boxes[0] || { x: 0, y: 0, w: T, h: T }
  const box = { x: 5 * T, y: 0, w: T, h: T }
  assert.equal(R.slideBox(r, box, 4, []), 4)
  const moved = R.slideBox(r, box, 100, [])
  assert.equal(box.x, 7 * T, '壁の手前で止まる')
  assert.ok(moved < 100)
  const other = { x: 2 * T, y: 0, w: T, h: T }
  const b2 = { x: 3 * T + 4, y: 0, w: T, h: T }
  R.slideBox(r, b2, -20, [other])
  assert.equal(b2.x, 3 * T, '別の箱に当たって止まる')
  void a
})

test('踏み板は、上に箱か体が乗っているときだけ押される', () => {
  const r = room(['..P..', '#####'])
  assert.ok(!R.platePressed(r, [{ x: 0, y: 0, w: T, h: T }]))
  assert.ok(R.platePressed(r, [{ x: 2 * T, y: 0, w: T, h: T }]))
})

test('崩す壁・払う幕は、つながった分をまとめて選ぶ', () => {
  const r = room(['.X..', '.X.X', '.X..'])
  assert.equal(R.connected(r, 1, 0, 'X').length, 3)
  assert.deepEqual(R.tilesInCircle(r, 3.5 * T, 1.5 * T, 6, 'X'), [[3, 1]])
})

test('連続攻撃は受付の間に押すと 2 段・3 段と進み、3 段目のあとと間があいたら 1 段目に戻る', () => {
  assert.equal(R.nextCombo(0, 99), 1)
  assert.equal(R.nextCombo(1, 10), 2)
  assert.equal(R.nextCombo(2, 10), 3)
  assert.equal(R.nextCombo(3, 5), 1)
  assert.equal(R.nextCombo(2, R.COMBO_WINDOW + 1), 1)
})

test('楽屋 2 は鍵、舞台は欠片 3 つで開く', () => {
  const s = R.defaultSave()
  assert.equal(R.doorState({ lock: 'key' }, s), 'key')
  s.flags['item:storage:0'] = true
  assert.equal(R.doorState({ lock: 'key' }, s), 'open')
  assert.equal(R.doorState({ lock: 'shards' }, s), 'shards')
  s.flags['item:storage:1'] = s.flags['item:balcony:0'] = s.flags['item:naraku:0'] = true
  assert.equal(R.shardCount(s), 3)
  assert.equal(R.doorState({ lock: 'shards' }, s), 'open')
})

test('表情は、倒れた・被弾・拾った・技・倒した・体力が少ない・放っておいた の順に選ぶ', () => {
  assert.equal(R.pickFace({ hp: 6, idle: 0 }), 'normal')
  assert.equal(R.pickFace({ hp: 6, idle: 400 }), 'think')
  assert.equal(R.pickFace({ hp: 2, idle: 0 }), 'troubled')
  assert.equal(R.pickFace({ hp: 6, hurt: true, got: true }), 'surprise')
  assert.equal(R.pickFace({ hp: 6, got: true, skill: true }), 'joy')
  for (const f of ['normal', 'think', 'troubled', 'surprise', 'joy', 'serious', 'wink']) assert.ok(R.FACES.includes(f))
})

test('保存値が壊れていたり形が違ったりしたら、既定値に戻す', () => {
  const rooms = { lobby: {}, storage: {}, stage: { boss: true } }
  for (const raw of [null, '', '{', '[]', '5', '{"v":2}']) assert.deepEqual(R.loadSave(raw, rooms), R.defaultSave())
  const s = R.loadSave(JSON.stringify({ v: 1, room: 'storage', mirror: 0, joined: ['akari', 'x'], flags: { a: true, b: 1 }, muted: true }), rooms)
  assert.equal(s.room, 'storage')
  assert.deepEqual(s.joined, ['sora', 'akari'], 'ソラはいつもいる。知らない名前は捨てる')
  assert.deepEqual(s.flags, { a: true })
  assert.equal(s.muted, true)
  assert.deepEqual(R.loadSave(JSON.stringify({ v: 1, joined: ['mio', 'suzu'] }), rooms).joined, ['sora', 'kanade'], '版 3 までの呼び名の保存も読める')
  assert.equal(R.loadSave(JSON.stringify({ v: 1, room: 'stage' }), rooms).room, 'lobby', '舞台（ボスの部屋）からは始めない')
  assert.equal(R.loadSave(JSON.stringify({ v: 1, room: 'nowhere' }), rooms).room, 'lobby')
})
