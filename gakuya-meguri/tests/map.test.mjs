// 劇場の部屋 (assets/map.js) が、つながり・置く物の数・出口の高さで食い違っていないかのテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { ROOMS, START, ITEMS, STORY } = require('../assets/map.js')
const R = require('../assets/rules.js')

test('どの部屋も高さ 12 マスで、行の長さがそろっている', () => {
  for (const [id, d] of Object.entries(ROOMS)) {
    assert.equal(d.map.length, R.ROOM_H, id)
    assert.equal(new Set(d.map.map((r) => r.length)).size, 1, id)
    assert.ok(d.map[0].length >= 18, `${id} は画面の幅以上`)
  }
})

test('扉・拾う物・立て札の数が、地形の中の文字の数と合う', () => {
  for (const [id, d] of Object.entries(ROOMS)) {
    const count = (c) => d.map.join('').split(c).length - 1
    assert.equal(count('d'), (d.doors || []).length, `${id} の扉`)
    assert.equal(count('k'), (d.items || []).length, `${id} の拾う物`)
    assert.equal(count('s'), (d.signs || []).length, `${id} の立て札`)
    assert.equal(count('n'), d.npc ? 1 : 0, `${id} の仲間`)
    for (const it of d.items || []) assert.ok(ITEMS[it], it)
  }
})

test('扉は行き先の部屋に戻りの扉があり、左右の出口は向こうの部屋と対になっている', () => {
  for (const [id, d] of Object.entries(ROOMS)) {
    for (const door of d.doors || []) {
      const to = ROOMS[door.to]
      assert.ok(to, `${id} → ${door.to}`)
      assert.ok((to.doors || []).some((b) => b.id === door.toDoor && b.to === id && b.toDoor === door.id), `${id} の扉 ${door.id} の戻り`)
    }
    if (d.right) assert.equal(ROOMS[d.right].left, id)
    if (d.left) assert.equal(ROOMS[d.left].right, id)
    const w = d.map[0].length
    for (const y of R.EXIT_ROWS) {
      if (d.right) assert.notEqual(d.map[y][w - 1], '#', `${id} の右の出口 ${y} 行目`)
      if (d.left) assert.notEqual(d.map[y][0], '#', `${id} の左の出口 ${y} 行目`)
    }
    // 出口のない側は壁で閉じている
    if (!d.right) for (let y = 0; y < 12; y++) assert.equal(d.map[y][w - 1], '#', `${id} の右端 ${y} 行目`)
    if (!d.left) for (let y = 0; y < 12; y++) assert.equal(d.map[y][0], '#', `${id} の左端 ${y} 行目`)
  }
})

test('はじめの部屋からすべての部屋へ行ける', () => {
  const seen = new Set([START.room])
  const q = [START.room]
  while (q.length) {
    const d = ROOMS[q.shift()]
    const next = [d.left, d.right, ...(d.doors || []).map((x) => x.to)].filter(Boolean)
    for (const n of next) if (!seen.has(n)) { seen.add(n); q.push(n) }
  }
  assert.deepEqual([...seen].sort(), Object.keys(ROOMS).sort())
})

test('欠片は 3 つ、鍵は倉庫に 1 つ。扉の鍵の判定（rules.js）と同じ場所にある', () => {
  const where = []
  for (const [id, d] of Object.entries(ROOMS)) (d.items || []).forEach((k, i) => where.push(`${k}:${id}:${i}`))
  assert.deepEqual(where.filter((w) => w.startsWith('shard')).sort(), ['shard:balcony:0', 'shard:naraku:0', 'shard:storage:1'])
  assert.ok(where.includes('key:storage:0'))
})

test('会話は話すキャラと表情が決まりの中にある', () => {
  for (const [name, lines] of Object.entries(STORY)) {
    for (const [who, face, text] of lines) {
      assert.ok(R.CHARS[who], `${name}: ${who}`)
      assert.ok(R.FACES.includes(face), `${name}: ${face}`)
      assert.ok(text.length > 0 && text.length < 60, `${name}: 長さ`)
    }
  }
})
