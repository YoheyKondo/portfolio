// 差分ドリルの計算部分 (assets/drill.js) と問題集 (assets/problems.js) のテスト。
// node --test sabun-drill/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'

const require = createRequire(import.meta.url)
// drill.js は問題集 (SabunProblems) を前提にするので、先に読み込む
const P = require('../assets/problems.js')
const D = require('../assets/drill.js')
const { PROBLEMS, CATS } = P
const N = PROBLEMS.length

// 答えの行を、主な理由の分類つきで全部選んだ回答
function perfectPicks(p) {
  const picks = {}
  for (const a of p.answers) picks[a.line] = [a.cats[0]]
  return picks
}

test('日付: 日本時間 (UTC+9) の日付を返し、日本の0時で日付が変わる', () => {
  // UTC 14:59:59 は日本時間 23:59:59、UTC 15:00 は日本時間の翌日 0:00
  assert.equal(D.jstDateStr(Date.UTC(2026, 11, 14, 14, 59, 59)), '2026-12-14')
  assert.equal(D.jstDateStr(Date.UTC(2026, 11, 14, 15, 0, 0)), '2026-12-15')
  assert.equal(D.jstDateStr(Date.UTC(2026, 11, 31, 15, 0, 0)), '2027-01-01')
  assert.equal(D.addDays('2024-02-28', 1), '2024-02-29')
  assert.equal(D.addDays('2027-01-01', -1), '2026-12-31')
  assert.equal(D.isDateStr('2026-02-29'), false)
  assert.equal(D.isDateStr('2024-02-29'), true)
  assert.equal(D.isDateStr('2026-1-01'), false)
  assert.equal(D.formatJa('2026-12-14'), '12月14日（月）')
})

test('今日の問題: 2026-12-14 を1問目として1日1問ずつ進み、全問で一巡する', () => {
  assert.equal(D.START, '2026-12-14')
  assert.equal(D.indexForDate('2026-12-14', N), 0)
  assert.equal(D.indexForDate('2026-12-15', N), 1)
  // 開始日より前の日も、一巡の最後の問題に戻る
  assert.equal(D.indexForDate('2026-12-13', N), N - 1)
  assert.equal(D.indexForDate(D.addDays('2026-12-14', N), N), 0)
})

test('過去の問題: 今日から全問分の日付を新しい順に並べ、どの問題もちょうど1回ずつ出る', () => {
  const list = D.schedule('2026-12-20', N)
  assert.equal(list.length, N)
  assert.deepEqual(list[0], { date: '2026-12-20', index: 6 })
  assert.deepEqual(list[6], { date: '2026-12-14', index: 0 })
  assert.deepEqual(list[7], { date: '2026-12-13', index: N - 1 })
  // 存在しない問題を指さない
  for (const x of list) assert.ok(PROBLEMS[x.index], `${x.date} の問題がある`)
  assert.equal(new Set(list.map((x) => x.index)).size, N)
})

test('連続日数: 今日 (まだなら昨日) からさかのぼって、毎日の1問を解いた日が続く数', () => {
  const days = { '2026-12-11': { id: 'd01' }, '2026-12-13': { id: 'd02' }, '2026-12-14': { id: 'd03' } }
  assert.equal(D.streak(days, '2026-12-14'), 2)
  // 今日まだ解いていなくても、昨日までの連続は途切れない
  assert.equal(D.streak(days, '2026-12-15'), 2)
  // 昨日も解いていなければ0
  assert.equal(D.streak(days, '2026-12-16'), 0)
  assert.equal(D.streak({}, '2026-12-14'), 0)
})

test('採点: 答えの行を選べれば見逃しなし、答えでない行は誤指摘、理由の分類が合ったかも数える', () => {
  const p = PROBLEMS.find((x) => x.id === 'd01')
  const ok = D.grade(p, { 10: ['端数処理'] }, false)
  assert.equal(ok.found, 1)
  assert.equal(ok.reasonOk, 1)
  assert.equal(ok.perfect, true)
  // 2行目は答えでない (誤指摘)。理由の分類も違う
  const ng = D.grade(p, { 10: ['日付・暦'], 2: ['その他'] }, false)
  assert.equal(ng.found, 1)
  assert.equal(ng.reasonOk, 0)
  assert.deepEqual(ng.wrongLines, [2])
  assert.equal(ng.perfect, false)
  // 問題のある差分を承認すると、選んでいた指摘も数えない
  const ap = D.grade(p, { 10: ['端数処理'] }, true)
  assert.equal(ap.found, 0)
  assert.equal(ap.perfect, false)
})

test('採点: 問題なしの回は「承認する」だけが正解、消された行 (alt) の指摘も正解にする', () => {
  const noBug = PROBLEMS.filter((p) => p.noBug)
  assert.ok(noBug.length > 0)
  for (const p of noBug) {
    assert.equal(D.grade(p, {}, true).perfect, true, `${p.id} は承認で正解`)
    assert.equal(D.grade(p, {}, false).perfect, false, `${p.id} は承認しないと不正解`)
  }
  // alt のある答えは、その行の代わりに alt の行を選んでも見逃しなし
  for (const p of PROBLEMS) {
    for (const a of p.answers) {
      for (const n of a.alt || []) {
        const picks = perfectPicks(p)
        delete picks[a.line]
        picks[n] = [a.cats[0]]
        assert.equal(D.grade(p, picks, false).perfect, true, `${p.id} の ${n}行目は ${a.line}行目の代わりになる`)
      }
    }
  }
})

test('保存値: 壊れた状態は空に戻し、壊れた項目だけを捨てて残りの成績は残す', () => {
  assert.deepEqual(D.cleanState('garbage', PROBLEMS), D.emptyState())
  assert.deepEqual(D.cleanState(null, PROBLEMS), D.emptyState())
  const raw = JSON.parse(JSON.stringify({
    rec: {
      constructor: { first: { found: 1, total: 1, wrong: 0, reasonOk: 1, hits: [true] } },
      d01: {
        first: { found: 1, total: 1, wrong: 0, reasonOk: 5, hits: [true], perfect: true, date: 'bad' },
        // 知らない分類・範囲外の行・変更のない行 (1行目) の指摘は捨てる
        last: { picks: { 10: ['端数処理', 'x', '端数処理'], 999: ['その他'], 1: ['その他'] }, approved: 0 }
      },
      // 答えの数が問題と合わない成績は捨てる
      d02: { first: { found: 1, total: 1, wrong: 0, reasonOk: 1, hits: [true] } },
      zz: { first: { found: 0, total: 0, wrong: 0, reasonOk: 0, hits: [] } }
    },
    days: { '2026-12-14': { id: 'd01', perfect: 1 }, bad: { id: 'd01' }, '2026-12-15': { id: 'zz' }, '2026-12-16': { id: '__proto__' } }
  }))
  const st = D.cleanState(raw, PROBLEMS)
  assert.deepEqual(Object.keys(st.rec), ['d01'])
  assert.equal(st.rec.d01.first.reasonOk, 1)
  assert.equal(st.rec.d01.first.date, '')
  assert.deepEqual(st.rec.d01.last, { picks: { 10: ['端数処理'] }, approved: false })
  assert.deepEqual(st.days, { '2026-12-14': { id: 'd01', perfect: true } })
})

test('成績: 最初の回答で数え、指摘すべき行ごとに主な分類で集計し、苦手な分類を出す', () => {
  const st = D.emptyState()
  const d01 = PROBLEMS.find((x) => x.id === 'd01')
  const d02 = PROBLEMS.find((x) => x.id === 'd02')
  st.rec.d01 = { first: { found: 1, total: 1, wrong: 0, reasonOk: 1, hits: [true], perfect: true }, last: null }
  // d02 は2行のうち1行だけ見つけた
  st.rec.d02 = { first: { found: 1, total: 2, wrong: 1, reasonOk: 1, hits: [true, false], perfect: false }, last: null }
  assert.equal(d01.answers[0].cats[0], '端数処理')
  assert.deepEqual(d02.answers.map((a) => a.cats[0]), ['日付・暦', '日付・暦'])
  const s = D.stats(st, PROBLEMS, CATS)
  assert.equal(s.solved, 2)
  assert.equal(s.found, 2)
  assert.equal(s.total, 3)
  assert.equal(s.wrong, 1)
  assert.equal(s.perfect, 1)
  assert.deepEqual(s.weak, { cat: '日付・暦', found: 1, total: 2, rate: 0.5 })
  // 何も解いていなければ率は出さない
  assert.equal(D.stats(D.emptyState(), PROBLEMS, CATS).rate, null)
})

test('問題集: どの問題も必要な項目を持ち、id は重ならない', () => {
  assert.equal(new Set(PROBLEMS.map((p) => p.id)).size, N)
  PROBLEMS.forEach((p, i) => {
    assert.equal(p.no, i + 1)
    for (const k of ['id', 'fn', 'title', 'file', 'rule', 'diff', 'point', 'guide']) {
      assert.equal(typeof p[k], 'string', `${p.id} の ${k}`)
      assert.ok(p[k].length > 0, `${p.id} の ${k} が空でない`)
    }
    assert.ok(Array.isArray(p.tags) && p.tags.length > 0, `${p.id} の tags`)
    assert.ok(Number.isInteger(p.minutes) && p.minutes > 0, `${p.id} の minutes`)
    // 問題なしの回だけが答えを持たない。問題のある回は直した例を持つ
    if (p.noBug) assert.equal(p.answers.length, 0, `${p.id} は答えなし`)
    else {
      assert.ok(p.answers.length > 0, `${p.id} は答えあり`)
      assert.ok(p.fixedCode.length > 0, `${p.id} は直した例あり`)
    }
    // 解説記事は実在するページを指す
    assert.ok(existsSync(new URL(`../guide/${p.guide}.html`, import.meta.url)), `${p.id} の解説 ${p.guide}`)
  })
})

test('問題集: 答えの行は差分の中の足した行か消した行で、match の文字列を含み、分類は決まった一覧から選ぶ', () => {
  for (const p of PROBLEMS) {
    for (const a of p.answers) {
      for (const n of [a.line].concat(a.alt || [])) {
        const row = p.lines[n - 1]
        assert.ok(row, `${p.id} の ${n}行目がある`)
        assert.notEqual(row.t, ' ', `${p.id} の ${n}行目は変更のある行`)
      }
      if (a.match) assert.ok(p.lines[a.line - 1].code.includes(a.match), `${p.id} の ${a.line}行目に ${a.match}`)
      assert.ok(a.cats.length > 0 && a.cats.every((c) => CATS.includes(c)), `${p.id} の分類`)
    }
    for (const note of p.notes || []) assert.ok(p.lines[note.line - 1], `${p.id} の解説の ${note.line}行目がある`)
    // 全部の答えを選べば見逃しなし (問題なしの回は承認)
    assert.equal(D.grade(p, perfectPicks(p), !!p.noBug).perfect, true, `${p.id} は満点を取れる`)
  }
})
