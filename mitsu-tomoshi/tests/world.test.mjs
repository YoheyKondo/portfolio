// ミツトモシの世界のデータ (assets/world.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const WD = createRequire(import.meta.url)('../assets/world.js')
const { ROOMS, COLS, ROWS, SOLID } = WD
const LEGEND = '#o~=.:*"_xLCSG'
const OPP = { n: 's', s: 'n', e: 'w', w: 'e' }
// 茨の門は、灯籠がすべて灯れば通れる
const walkable = (ch) => ch === 'G' || !SOLID.has(ch)

function edge(room, side) {
  const rows = ROOMS[room].rows
  const out = []
  if (side === 'n' || side === 's') {
    const r = rows[side === 'n' ? 0 : ROWS - 1]
    for (let x = 0; x < COLS; x++) if (walkable(r[x])) out.push(x)
  } else {
    for (let y = 0; y < ROWS; y++) if (walkable(rows[y][side === 'w' ? 0 : COLS - 1])) out.push(y)
  }
  return out
}

test('どの部屋も 20 文字 × 11 行で、決まった字だけを使う', () => {
  for (const [id, r] of Object.entries(ROOMS)) {
    assert.equal(r.rows.length, ROWS, id)
    for (const row of r.rows) {
      assert.equal(row.length, COLS, id + ': ' + row)
      for (const ch of row) assert.ok(LEGEND.includes(ch), `${id}: 知らない字 ${ch}`)
    }
  }
})

test('出口は隣の部屋の反対側と同じ位置に開いていて、行き来できる', () => {
  for (const [id, r] of Object.entries(ROOMS)) {
    for (const [side, to] of Object.entries(r.exits)) {
      assert.ok(ROOMS[to], `${id} の ${side} の先 ${to} がない`)
      assert.equal(ROOMS[to].exits[OPP[side]], id, `${to} から ${id} へ戻れない`)
      const here = edge(id, side)
      assert.ok(here.length >= 2, `${id} の ${side} の出口が狭い`)
      assert.deepEqual(here, edge(to, OPP[side]), `${id} の ${side} と ${to} の ${OPP[side]} の位置が違う`)
    }
  }
})

test('出口のない辺は、端のマスがふさがっている（画面の外へ歩いて出られない）', () => {
  for (const [id, r] of Object.entries(ROOMS)) {
    for (const side of ['n', 's', 'e', 'w']) {
      if (!r.exits[side]) assert.deepEqual(edge(id, side), [], `${id} の ${side} の端が開いている`)
    }
  }
})

test('敵は歩ける場所に置き、灯籠は灯籠の部屋に 1 つずつ、宝箱・泉・ボスの部屋がある', () => {
  for (const [id, r] of Object.entries(ROOMS)) {
    for (const [type, x, y] of r.enemies) {
      assert.ok(WD.ENEMIES[type], `${id}: 知らない敵 ${type}`)
      assert.ok(!SOLID.has(r.rows[y][x]), `${id}: ${type} が ${x},${y} の ${r.rows[y][x]} の上`)
    }
    const lanterns = r.rows.join('').split('L').length - 1
    assert.ok(lanterns <= 1, id)
    // 灯籠のある部屋は、敵を倒して灯す（敵がいないと灯せない）
    if (lanterns) assert.ok(r.enemies.length > 0, `${id} に敵がいない`)
  }
  assert.equal(WD.LANTERN_ROOMS.length, 5)
  assert.ok(Object.values(ROOMS).some((r) => r.spring))
  assert.ok(Object.values(ROOMS).some((r) => r.boss))
  assert.ok(Object.values(ROOMS).some((r) => r.rows.join('').includes('C')))
})

test('始まりの部屋から、すべての部屋・敵・灯籠・宝箱に歩いて行ける', () => {
  const seen = new Set()
  const key = (room, x, y) => room + ':' + x + ':' + y
  const start = [WD.START_ROOM, Math.floor(WD.START_POS.x / 16), Math.floor(WD.START_POS.y / 16)]
  const queue = [start]
  seen.add(key(...start))
  while (queue.length) {
    const [room, x, y] = queue.shift()
    for (const [dx, dy, side] of [[1, 0, 'e'], [-1, 0, 'w'], [0, 1, 's'], [0, -1, 'n']]) {
      let nr = room, nx = x + dx, ny = y + dy
      if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) {
        const to = ROOMS[room].exits[side]
        if (!to) continue
        nr = to
        nx = (nx + COLS) % COLS
        ny = (ny + ROWS) % ROWS
      }
      if (!walkable(ROOMS[nr].rows[ny][nx]) || seen.has(key(nr, nx, ny))) continue
      seen.add(key(nr, nx, ny))
      queue.push([nr, nx, ny])
    }
  }
  const reach = (room, x, y) => seen.has(key(room, x, y)) || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen.has(key(room, x + dx, y + dy)))
  for (const [id, r] of Object.entries(ROOMS)) {
    assert.ok([...seen].some((k) => k.startsWith(id + ':')), `${id} に行けない`)
    for (const [type, x, y] of r.enemies) assert.ok(reach(id, x, y), `${id} の ${type} に届かない`)
    r.rows.forEach((row, y) => {
      for (let x = 0; x < COLS; x++) if ('LCS'.includes(row[x])) assert.ok(reach(id, x, y), `${id} の ${row[x]}（${x},${y}）に届かない`)
    })
  }
})

test('レベルが上がるほど強くなり、次のレベルまでの経験値も増える', () => {
  for (const id of WD.HERO_IDS) {
    const a = WD.heroStats(id, 1), b = WD.heroStats(id, 10)
    assert.ok(b.maxHp > a.maxHp && b.atk > a.atk, id)
    assert.deepEqual(WD.heroStats(id, 99), WD.heroStats(id, WD.MAX_LV))
  }
  assert.ok(WD.xpToNext(5) > WD.xpToNext(1))
  // 術師だけが MP を持つ
  assert.ok(WD.heroStats('jutsu', 1).maxMp > 0)
  assert.equal(WD.heroStats('ken', 1).maxMp, 0)
})
