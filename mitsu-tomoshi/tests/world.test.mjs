// ミツトモシの世界のデータ (assets/world.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const WD = createRequire(import.meta.url)('../assets/world.js')
const { ROOMS, COLS, ROWS, SOLID } = WD
const LEGEND = '#o~=.:*"_xLCSGB'
// 門は、灯籠を灯す・ボスを倒すと通れる
const walkable = (ch) => ch === 'G' || ch === 'B' || !SOLID.has(ch)
const NEIGHBOR = { e: [1, 0], w: [-1, 0], s: [0, 1], n: [0, -1] }
const OPP = { n: 's', s: 'n', e: 'w', w: 'e' }

// 区画の辺の、通れるマスの位置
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

test('どの区画も 20 文字 × 11 行で、決まった字だけを使い、地図の升に 1 つずつ置く', () => {
  const seen = new Set()
  for (const [id, r] of Object.entries(ROOMS)) {
    assert.equal(r.rows.length, ROWS, id)
    for (const row of r.rows) {
      assert.equal(row.length, COLS, id + ': ' + row)
      for (const ch of row) assert.ok(LEGEND.includes(ch), `${id}: 知らない字 ${ch}`)
    }
    const [cx, cy] = r.at
    assert.ok(cx >= 0 && cy >= 0 && cx < WD.MAP_CX && cy < WD.MAP_CY, id)
    assert.ok(!seen.has(cx + ',' + cy), `${id} の升が重なっている`)
    seen.add(cx + ',' + cy)
    assert.ok(WD.AREAS[r.area], id)
    assert.equal(WD.roomAtCell(cx, cy), id)
  }
})

test('隣り合う区画の境目は、通れる所が同じ位置にそろい、区画のない升へは通じない', () => {
  for (const [id, r] of Object.entries(ROOMS)) {
    for (const [side, [dx, dy]] of Object.entries(NEIGHBOR)) {
      const to = WD.roomAtCell(r.at[0] + dx, r.at[1] + dy)
      const here = edge(id, side)
      if (!to) { assert.deepEqual(here, [], `${id} の ${side} の端が、区画のない升へ開いている`); continue }
      assert.deepEqual(here, edge(to, OPP[side]), `${id} の ${side} と ${to} の ${OPP[side]} の位置が違う`)
      if (here.length) assert.ok(here.length >= 2, `${id} の ${side} の通り道が狭い`)
    }
  }
})

test('地図のマスは区画の地形と同じで、外と区画のない升は木', () => {
  const o = WD.roomOrigin('izumi')
  assert.equal(WD.tileAt(o.x / 16 + 7, o.y / 16 + 4), ROOMS.izumi.rows[4][7])
  assert.equal(WD.tileAt(-1, 0), '#')
  assert.equal(WD.tileAt(WD.MAP_COLS, 0), '#')
  assert.equal(WD.tileAt(0, 0), '#')
  assert.equal(WD.roomAt(o.x + 5, o.y + 5), 'izumi')
  assert.equal(WD.roomAt(-1, 5), null)
})

test('敵は歩ける場所に置き、灯籠は区画に 1 つまで、どのエリアにも灯籠・ボス・泉がある', () => {
  for (const [id, r] of Object.entries(ROOMS)) {
    for (const [type, x, y] of r.enemies) {
      assert.ok(WD.ENEMIES[type], `${id}: 知らない敵 ${type}`)
      assert.notEqual(WD.ENEMIES[type].ai, 'boss', `${id}: ボスを普通の敵として置いた`)
      assert.ok(!SOLID.has(r.rows[y][x]), `${id}: ${type} が ${x},${y} の ${r.rows[y][x]} の上`)
    }
    const lanterns = r.rows.join('').split('L').length - 1
    assert.ok(lanterns <= 1, id)
    // 灯籠のある区画は、敵を倒して灯す（敵がいないと灯せない）
    if (lanterns) assert.ok(r.enemies.length > 0, `${id} に敵がいない`)
  }
  for (const a of WD.AREA_IDS) {
    const rooms = Object.values(ROOMS).filter((r) => r.area === a)
    assert.ok(WD.AREA_LANTERNS[a].length >= 3, a)
    assert.ok(rooms.some((r) => r.spring), `${a} に泉がない`)
    assert.equal(rooms.filter((r) => r.boss).length, 1, `${a} のボスは 1 体`)
    assert.equal(ROOMS[WD.AREAS[a].bossRoom].boss, WD.AREAS[a].boss)
    assert.equal(WD.ENEMIES[WD.AREAS[a].boss].ai, 'boss')
  }
})

// 地図を歩いて回る。open は通れる門の種類（G 茨・B 封じ）とエリア
function walk(open) {
  const seen = new Set()
  const start = [Math.floor(WD.START_POS.x / 16), Math.floor(WD.START_POS.y / 16)]
  const queue = [start]
  seen.add(start.join(','))
  const pass = (x, y) => {
    const ch = WD.tileAt(x, y)
    if (ch === 'G' || ch === 'B') {
      const area = ROOMS[WD.roomAtCell(Math.floor(x / COLS), Math.floor(y / ROWS))].area
      return open.includes(ch + area)
    }
    return !SOLID.has(ch)
  }
  while (queue.length) {
    const [x, y] = queue.shift()
    for (const [dx, dy] of Object.values(NEIGHBOR)) {
      const nx = x + dx, ny = y + dy
      if (seen.has(nx + ',' + ny) || !pass(nx, ny)) continue
      seen.add(nx + ',' + ny)
      queue.push([nx, ny])
    }
  }
  return seen
}
const roomsIn = (seen) => new Set([...seen].map((k) => { const [x, y] = k.split(',').map(Number); return WD.roomAtCell(Math.floor(x / COLS), Math.floor(y / ROWS)) }))

test('始めは森だけを歩け、灯籠を灯すとボスへ、ボスを倒すと次のエリアへ進める', () => {
  const steps = [[], ['Gmori'], ['Gmori', 'Bmori'], ['Gmori', 'Bmori', 'Gnuma'], ['Gmori', 'Bmori', 'Gnuma', 'Bnuma'], ['Gmori', 'Bmori', 'Gnuma', 'Bnuma', 'Gyama']]
  const want = [
    (r) => r.area === 'mori' && !r.boss,
    (r) => r.area === 'mori',
    (r) => r.area === 'mori' || (r.area === 'numa' && !r.boss),
    (r) => r.area !== 'yama',
    (r) => r.area !== 'yama' || !r.boss,
    () => true,
  ]
  steps.forEach((open, i) => {
    const got = roomsIn(walk(open))
    for (const [id, r] of Object.entries(ROOMS)) assert.equal(got.has(id), want[i](r), `門 ${open.join('・') || 'なし'} で ${id}`)
  })
})

test('すべての門が開くと、すべての敵・灯籠・宝箱・泉に歩いて行ける', () => {
  const seen = walk(['Gmori', 'Bmori', 'Gnuma', 'Bnuma', 'Gyama'])
  const reach = (gx, gy) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => seen.has((gx + dx) + ',' + (gy + dy)))
  for (const [id, r] of Object.entries(ROOMS)) {
    const ox = r.at[0] * COLS, oy = r.at[1] * ROWS
    for (const [type, x, y] of r.enemies) assert.ok(reach(ox + x, oy + y), `${id} の ${type} に届かない`)
    r.rows.forEach((row, y) => {
      for (let x = 0; x < COLS; x++) if ('LCS'.includes(row[x])) assert.ok(reach(ox + x, oy + y), `${id} の ${row[x]}（${x},${y}）に届かない`)
    })
  }
})

test('どの主人公にも攻撃の作りがあり、前の顔ぶれの名前はすべて今の主人公に置き換わる', () => {
  const kinds = ['ken', 'yari', 'jutsu', 'bume', 'kaku', 'yumi', 'muchi', 'mizu', 'fude', 'hono']
  assert.deepEqual(WD.HERO_IDS.map((id) => WD.HEROES[id].kind).sort(), [...kinds].sort(), '10 人が別々の攻撃の作り')
  for (const now of Object.values(WD.LEGACY_HEROES)) assert.ok(WD.HERO_IDS.includes(now), now)
})

test('レベルが上がるほど強くなり、次のレベルまでの経験値も増える', () => {
  for (const id of WD.HERO_IDS) {
    const a = WD.heroStats(id, 1), b = WD.heroStats(id, 10)
    assert.ok(b.maxHp > a.maxHp && b.atk > a.atk, id)
    assert.deepEqual(WD.heroStats(id, 99), WD.heroStats(id, WD.MAX_LV))
  }
  assert.ok(WD.xpToNext(5) > WD.xpToNext(1))
  // 回復の輪を出すユキだけが MP を持つ
  assert.deepEqual(WD.HERO_IDS.filter((id) => WD.heroStats(id, 1).maxMp > 0), ['yuki'])
})
