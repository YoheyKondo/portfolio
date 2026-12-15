// 影走りのステージの地形 (assets/levels.js) のテスト。npm test (node --test) か node --test 'kagebashiri/tests/*.test.mjs' で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

// levels.js はブラウザで <script> として読み、window.Kage に地形を置くだけなので、window だけ用意して動かす
const ctx = { window: {} }
vm.createContext(ctx)
vm.runInContext(readFileSync(new URL('../assets/levels.js', import.meta.url), 'utf8'), ctx)
const { STAGES, ROWS } = ctx.window.Kage

// game.js の SOLID と同じ。乗れる・張り付ける地形
const SOLID = new Set(['#', '=', '|', 'B', '?', 'S', 'R', 'U'])
const GROUND_ROW = 10 // 地面の上面の行。これより下に固い地形がない列は底なしの穴

const maps = STAGES.flatMap((s) => [
  { name: s.no + ' ' + s.name, rows: s.rows },
  ...(s.room ? [{ name: s.room.no + ' ' + s.room.name, rows: s.room.rows }] : []),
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

test('三の幕は天守の階段の先まで床が続き、階段を上がりきる位置の下にも床がある', () => {
  const rows = STAGES[2].rows
  const y = rows.findIndex((r) => r.includes('D'))
  assert.ok(y >= 0, '三の幕に D がない')
  const x = rows[y].indexOf('D')
  // 階段の絵は D から 2 マスにかかり、入口はその右の壁にある (art.js の drawStairs)
  for (let c = x; c < rows[0].length; c++) assert.ok(!isPit(rows, c), `${c} 列目が穴`)
})
