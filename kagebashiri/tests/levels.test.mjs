// 影走りのステージの地形 (assets/levels.js) のテスト。npm test (node --test) か node --test 'kagebashiri/tests/*.test.mjs' で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

// levels.js はブラウザで <script> として読み、window.Kage に地形を置くだけなので、window だけ用意して動かす
const ctx = { window: {} }
vm.createContext(ctx)
vm.runInContext(readFileSync(new URL('../assets/levels.js', import.meta.url), 'utf8'), ctx)
const { STAGES, ROWS, MEN } = ctx.window.Kage

// game.js の SOLID と同じ。乗れる・張り付ける地形
const SOLID = new Set(['#', '=', '|', 'B', '?', 'S', 'R', 'U'])
const GROUND_ROW = 10 // 地面の上面の行。これより下に固い地形がない列は底なしの穴

const maps = STAGES.flatMap((s) => [
  { name: s.label + ' ' + s.name, rows: s.rows },
  ...(s.room ? [{ name: s.room.label + ' ' + s.room.name, rows: s.room.rows }] : []),
])
const isPit = (rows, x) => x >= 0 && x < rows[0].length && rows.every((r, y) => y < GROUND_ROW || !SOLID.has(r[x]))

test('どのステージも 12 行で、行の長さがそろっている', () => {
  for (const { name, rows } of maps) {
    assert.equal(rows.length, ROWS, name)
    for (const r of rows) assert.equal(r.length, rows[0].length, name)
  }
})

test('宙に浮いた壁が底なしの穴に面していない (張り付いたまま下りると穴に落ちるため)', () => {
  for (const { name, rows } of maps) {
    for (let x = 0; x < rows[0].length; x++) {
      if (!isPit(rows, x)) continue
      for (const side of [x - 1, x + 1]) {
        const wall = rows.filter((r, y) => y < GROUND_ROW && SOLID.has(r[side])).length
        assert.ok(!(wall >= 2 && isPit(rows, side)), `${name}: ${side} 列目の壁の下が穴で、${x} 列目の穴に面している`)
      }
    }
  }
})

test('天守の階段・鳥居・灯籠・ボスの下が底なしの穴ではない', () => {
  for (const { name, rows } of maps) {
    for (const r of rows) {
      for (let x = 0; x < r.length; x++) {
        if ('DTLX'.includes(r[x])) assert.ok(!isPit(rows, x), `${name}: ${x} 列目の '${r[x]}' の下が穴`)
      }
    }
  }
})

test('三面で、各面は三つの幕からなり、三の幕だけがボスの部屋を持つ', () => {
  assert.equal(MEN.length, 3)
  assert.equal(STAGES.length, MEN.length * 3)
  STAGES.forEach((s, i) => {
    assert.equal(s.men, MEN[Math.floor(i / 3)], s.label)
    const last = i % 3 === 2
    assert.equal(!!s.room, last, `${s.label}: ボスの部屋の有無`)
    if (last) {
      assert.ok(s.room.boss && s.room.bossName, `${s.label}: ボスの種類と名前`)
      assert.ok(s.room.rows.some((r) => r.includes('X')), `${s.label}: ボスの出る位置 X`)
    }
  })
  assert.equal(new Set(STAGES.filter((s) => s.room).map((s) => s.room.boss)).size, MEN.length, 'ボスは面ごとに違う')
})

test('どの幕にも始まりの位置があり、出口（鳥居か階段）がある', () => {
  for (const s of STAGES) {
    assert.equal(s.rows.join('').split('P').length - 1, 1, `${s.label}: P は一つ`)
    const goal = s.rows.some((r) => r.includes('T'))
    const stairs = s.rows.some((r) => r.includes('D'))
    assert.ok(goal !== stairs, `${s.label}: 鳥居 T か階段 D のどちらか一つ`)
    assert.equal(stairs, !!s.room, `${s.label}: 階段はボスの部屋へ続く幕だけ`)
    if (s.room) assert.equal(s.room.rows.join('').split('P').length - 1, 1, `${s.room.label}: P は一つ`)
  }
})

// 主人公の幅跳びは 5 マス弱（体の幅の分だけ、5 マスの穴までは渡れる）。それより広い穴は、途中に足場がないと渡れない
test('6 マス以上の底なしの穴には、途中に足場がある', () => {
  for (const { name, rows } of maps) {
    const w = rows[0].length
    for (let x = 0; x < w;) {
      if (!isPit(rows, x)) { x++; continue }
      let e = x
      while (e < w && isPit(rows, e)) e++
      // 端の穴（ボスの部屋の海など）は渡る必要がない
      if (x > 0 && e < w && e - x > 5) {
        const step = rows.some((r, y) => y < GROUND_ROW && [...r.slice(x, e)].some((c) => c === '-' || SOLID.has(c)))
        assert.ok(step, `${name}: ${x}〜${e - 1} 列目の穴に足場がない`)
      }
      x = e
    }
  }
})

test('大蛇の部屋には井戸が二つ以上ある（同じ井戸から続けて出ないため）', () => {
  const room = STAGES.find((s) => s.room && s.room.boss === 'orochi').room
  assert.ok(room.rows.join('').split('O').length - 1 >= 2)
})

test('階段のある幕は、階段の先まで床が続く', () => {
  for (const s of STAGES.filter((st) => st.room)) {
    const rows = s.rows
    const y = rows.findIndex((r) => r.includes('D'))
    assert.ok(y >= 0, `${s.label}に D がない`)
    const x = rows[y].indexOf('D')
    // 階段の絵は D から 2 マスにかかり、入口はその右の壁にある (art.js の drawStairs)
    for (let c = x; c < rows[0].length; c++) assert.ok(!isPit(rows, c), `${s.label}: ${c} 列目が穴`)
  }
})

test('面の選択: ボスを倒した面だけを、その面の一の幕から選べる', () => {
  const sel = ctx.window.Kage.selectableMen
  assert.deepEqual(JSON.parse(JSON.stringify(sel(0))), [])
  assert.deepEqual(JSON.parse(JSON.stringify(sel(1))), [{ men: '一の面', stage: 0 }])
  assert.deepEqual(JSON.parse(JSON.stringify(sel(2))).map((m) => m.stage), [0, 3])
  assert.deepEqual(JSON.parse(JSON.stringify(sel(3))).map((m) => m.stage), [0, 3, 6])
  for (const m of sel(3)) assert.equal(STAGES[m.stage].no, '一の幕', m.men)
})

test('面の選択: 壊れた保存の値（範囲外・数でない）では選べる面が増えない', () => {
  const sel = ctx.window.Kage.selectableMen
  assert.equal(sel(99).length, MEN.length)
  assert.equal(sel(-1).length, 0)
  assert.equal(sel('3').length, 0)
  assert.equal(sel(undefined).length, 0)
})
