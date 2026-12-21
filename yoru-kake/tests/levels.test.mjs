// ステージの地形 (assets/levels.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { STAGES, ROWS, GROUND, HINTS } = createRequire(import.meta.url)('../assets/levels.js')
const SOLID = new Set(['#', '='])
const maps = STAGES.flatMap((s) => [{ name: s.name, rows: s.rows, signs: s.signs }, ...(s.room ? [{ name: s.room.name, rows: s.room.rows, signs: s.room.signs }] : [])])
const isPit = (rows, x) => rows.every((r) => !SOLID.has(r[x]))
const count = (rows, ch) => rows.join('').split(ch).length - 1

test('どのステージも 18 行で、行の長さがそろっている', () => {
  for (const { name, rows } of maps) {
    assert.equal(rows.length, ROWS, name)
    for (const r of rows) assert.equal(r.length, rows[0].length, name)
  }
})

test('開始位置は 1 つ。ステージにはゴール（門か扉）が 1 つ、部屋には影の分身が 1 体', () => {
  STAGES.forEach((s, i) => {
    assert.equal(count(s.rows, 'P'), 1, s.name)
    const last = i === STAGES.length - 1
    assert.equal(count(s.rows, last ? 'D' : 'G'), 1, s.name)
    assert.equal(!!s.room, last, s.name)
  })
  const room = STAGES[STAGES.length - 1].room
  assert.equal(count(room.rows, 'P'), 1)
  assert.equal(count(room.rows, 'X'), 1)
})

test('穴は 3 マスまで。広い穴には途中に足場がある（助走の幅跳びは約 4 マス）', () => {
  for (const { name, rows } of maps) {
    let run = 0
    let start = 0
    for (let x = 0; x <= rows[0].length; x++) {
      if (x < rows[0].length && isPit(rows, x)) {
        if (!run) start = x
        run++
        continue
      }
      if (run > 3) {
        // 穴の中の足場で区切って、どの区間も 3 マス以内か
        let gap = 0
        for (let k = start; k < start + run; k++) {
          const ledge = rows.some((r, y) => y >= GROUND - 4 && y < GROUND && r[k] === '-')
          gap = ledge ? 0 : gap + 1
          assert.ok(gap <= 3, `${name}: ${start} 列目からの穴が広すぎる`)
        }
      }
      run = 0
    }
  }
})

test('段差は 3 マスまで（跳べる高さは約 3.8 マス）', () => {
  const top = (rows, x) => { const y = rows.findIndex((r) => SOLID.has(r[x])); return y < 0 ? ROWS : y }
  for (const { name, rows } of maps) {
    for (let x = 1; x < rows[0].length; x++) {
      const a = top(rows, x - 1)
      const b = top(rows, x)
      if (a === ROWS || b === ROWS || a <= 0 || b <= 0) continue
      assert.ok(a - b <= 3, `${name}: ${x} 列目の段差が高すぎる`)
    }
  }
})

test('開始位置・月の灯・門・扉・影の分身・敵の足もとが穴ではない', () => {
  for (const { name, rows } of maps) {
    for (const r of rows) {
      for (let x = 0; x < r.length; x++) if ('PLGDXpk'.includes(r[x])) assert.ok(!isPit(rows, x), `${name}: ${x} 列目の '${r[x]}' の下が穴`)
    }
  }
})

test('立て札のヒントはどれも文が用意されている', () => {
  for (const { name, signs } of maps) for (const s of signs) assert.ok(HINTS[s.hint], `${name}: ${s.hint}`)
})
