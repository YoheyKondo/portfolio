// ステージの地形 (assets/levels.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const { STAGES, ROWS, GROUND, HINTS, STORY } = createRequire(import.meta.url)('../assets/levels.js')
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

test('3 章・9 ステージで、各章の最後のステージだけが扉の先にボスの部屋を持つ（2026-12-23 ユーザー決定）', () => {
  assert.equal(STAGES.length, 9)
  STAGES.forEach((s, i) => {
    assert.equal(s.chapter, Math.floor(i / 3) + 1, s.name)
    assert.equal(count(s.rows, 'P'), 1, s.name)
    const end = i % 3 === 2
    assert.equal(count(s.rows, end ? 'D' : 'G'), 1, s.name)
    assert.equal(!!s.room, end, s.name)
    if (end) {
      assert.equal(count(s.room.rows, 'P'), 1, s.room.name)
      assert.equal(count(s.room.rows, 'X'), 1, s.room.name)
      assert.ok(s.room.boss && (s.room.boss.mate || s.room.boss.id) && s.room.boss.hp > 0, s.room.name + ' のボス')
    }
  })
  assert.deepEqual(STAGES.filter((s) => s.room && s.room.final).map((s) => s.no), ['3-3'], '最後の部屋のボスでエンディング')
  for (const s of STAGES) if (s.story) assert.ok(STORY[s.story] && STORY[s.story].length > 0, s.story)
  for (const s of STAGES) if (s.room && s.room.after) assert.ok(STORY[s.room.after], s.room.after)
  for (const lines of Object.values(STORY)) for (const l of lines) assert.ok(['lead', 'mate'].includes(l.who) && l.text.length > 0)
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
