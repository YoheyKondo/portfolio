// マノメモリの計算部分 (assets/core.js) のテスト。node --test mano-memori/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/core.js')

// 決まった時刻で順に押したセッションを作る
function tapped(n, mode, times) {
  const s = C.createSession(n, mode)
  for (const t of times) C.tap(s, t)
  return s
}

test('文字数: 空白・改行・全角の「／」を除き、絵文字の組み合わせも1文字と数える', () => {
  assert.equal(C.countChars('こんにちは 世界\n／ABC'), 10)
  assert.equal(C.countChars('👨‍👩‍👧家族'), 3)
  // 半角の「/」は日付などに使うので数える
  assert.equal(C.countChars('日付 2026/12/15'), 12)
  assert.equal(C.countChars(null), 0)
})

test('原稿の分け方: 空行で段落に分け、「／」を間の区切りとして数える', () => {
  const p = C.parseScript('はじめまして。／よろしく\n\n二段落目です\r\n\r\n\n三', 'blank')
  assert.equal(p.paras.length, 3)
  assert.deepEqual(p.paras[0].chunks, ['はじめまして。', 'よろしく'])
  assert.deepEqual(p.paras.map((x) => x.chars), [11, 6, 1])
  assert.equal(p.totalChars, 18)
  assert.equal(p.marks, 1)
  // 改行ごとに分ける設定では、1行が1段落 (空行は数えない)
  const line = C.parseScript('一行目\n二行目\n\n三行目', 'line')
  assert.equal(line.paras.length, 3)
  assert.equal(line.totalChars, 9)
  // 長すぎる原稿は切り詰めたことを知らせる
  assert.equal(C.parseScript('あ'.repeat(C.MAX_INPUT + 1)).truncated, true)
})

test('見積もり: 話す時間は文字数÷速さ、間は段落の切れ目と「／」の数×秒', () => {
  // 900字を300字/分で3分、段落の切れ目1か所×1秒、「／」1か所×0.5秒
  const p = C.parseScript('あ'.repeat(600) + '／' + '\n\n' + 'い'.repeat(150) + '／' + 'う'.repeat(150), 'blank')
  const e = C.estimate(p, { cpm: 300, paraPause: 1, markPause: 0.5 })
  assert.equal(e.speak, 180)
  assert.equal(e.gap, 1.5)
  assert.equal(e.total, 181.5)
  assert.equal(e.paraGaps, 1)
  assert.equal(e.marks, 1)
  // 原稿がなければ0秒
  assert.deepEqual(C.estimate(null, {}), { speak: 0, gap: 0, total: 0, paraGaps: 0, marks: 0 })
  assert.equal(C.expectedSec(150, 300), 30)
  assert.equal(C.charsFor(3, 300), 900)
})

test('時間の表示: 「分:秒」(1時間以上は「時:分:秒」) と「1分4秒」の形にする', () => {
  assert.equal(C.fmtTime(59.5), '1:00')
  assert.equal(C.fmtTime(3725), '1:02:05')
  assert.equal(C.fmtTime(-3), '0:00')
  assert.equal(C.fmtJa(64), '1分4秒')
  assert.equal(C.fmtJa(38), '38秒')
  assert.equal(C.fmtJa(3600), '1時間0分')
  assert.equal(C.fmtSec1(0.46), '0.5')
})

test('原稿用紙: 段落ごとに行を改めて1マス目をあけ、数えた文字に通し番号を振る', () => {
  const g = C.gridCells(C.parseScript('あい\n\nう', 'blank'), 20, 2000)
  // 最低10行 (20マス×10行) は描く
  assert.equal(g.cells.length, 200)
  assert.equal(g.counted, 3)
  assert.equal(g.cut, false)
  assert.deepEqual(g.cells.slice(0, 3), [{ ch: '', n: 0 }, { ch: 'あ', n: 1 }, { ch: 'い', n: 2 }])
  // 2段落目は次の行の2マス目から
  assert.deepEqual(g.cells[20], { ch: '', n: 0 })
  assert.deepEqual(g.cells[21], { ch: 'う', n: 3 })
})

test('計測 (2回押し): 読む・間・読むと状態が進み、最後の段落で終わり、ひとつ戻せる', () => {
  const s = C.createSession(2, 'two')
  const states = []
  for (const t of [0, 10, 11, 21]) {
    C.tap(s, t)
    states.push(`${s.phase}:${s.index}`)
  }
  assert.deepEqual(states, ['reading:0', 'gap:0', 'reading:1', 'done:1'])
  // 終わったあとに押しても記録しない
  C.tap(s, 30)
  assert.deepEqual(s.marks, [0, 10, 11, 21])
  C.undo(s)
  assert.equal(s.phase, 'reading')
  assert.equal(s.index, 1)
  // 段落がない原稿では計測しない
  assert.equal(C.createSession(0, 'two').phase, 'empty')
})

test('計測 (1回押し): 時刻が戻っても直前の時刻にそろえ、間は測らない', () => {
  const s = tapped(3, 'one', [0, 10, 5])
  assert.deepEqual(s.marks, [0, 10, 10])
  assert.equal(s.phase, 'reading')
  assert.equal(s.index, 2)
  const r = C.computeResult([{ chars: 50 }, { chars: 60 }, { chars: 70 }], s, { cpm: 300 })
  assert.equal(r.rows.length, 2)
  assert.deepEqual(r.gaps, [])
  // 0.3秒未満の区間は押し間違いとみなして速さを出さない
  assert.equal(r.rows[1].cpm, null)
  assert.equal(r.complete, false)
})

test('計測の結果: 段落ごとの速さ (字/分) と段落のあいだの間を出し、短い間を数える', () => {
  const s = tapped(2, 'two', [0, 10, 10.2, 22])
  const r = C.computeResult([{ chars: 50 }, { chars: 60 }], s, { cpm: 300 })
  assert.equal(r.rows[0].cpm, 300)
  assert.equal(r.rows[0].expected, 10)
  assert.equal(r.rows[1].sec, 11.8)
  assert.equal(r.gaps.length, 1)
  assert.ok(Math.abs(r.gaps[0].sec - 0.2) < 1e-9)
  assert.equal(r.shortGaps, 1)
  assert.equal(r.total, 22)
  assert.equal(r.complete, true)
  // どの段落も目安の範囲だが、間が短いことを知らせる
  const a = C.advice(r, { paraPause: 1 })
  assert.equal(a.head, 'どの段落も、目安の速さに収まっています')
  assert.deepEqual(a.tips.map((t) => t.k), ['gap'])
})

test('速さの判定: 想定の速さよりちょうど1割以上の差で速い・ゆっくりとする', () => {
  assert.equal(C.classify(330, 300), 'fast')
  assert.equal(C.classify(329.9, 300), 'ok')
  assert.equal(C.classify(270, 300), 'slow')
  assert.equal(C.classify(null, 300), 'none')
  assert.deepEqual(C.band(300), { lo: 270, hi: 330 })
  // 全体の平均 (320字/分) は目安の範囲で、1段落 (360字/分) だけ速いときは、その段落を見出しにする
  const s = tapped(3, 'one', [0, 10, 20, 30])
  const r = C.computeResult([{ chars: 50 }, { chars: 50 }, { chars: 60 }], s, { cpm: 300 })
  const a = C.advice(r)
  assert.equal(a.head, '第3段落だけ、速くなっています')
  assert.equal(a.tips[0].k, 'fast')
  assert.match(a.tips[0].t, /約20%速く/)
})

test('保存値: 壊れた設定や選べない値は既定値に戻し、記録は形が違えば読まない', () => {
  assert.deepEqual(C.normalizeSettings('broken'), C.DEFAULTS)
  const s = C.normalizeSettings({ cpm: 999, mode: 'one', text: 5, cueOver: 'yes', split: 'line' })
  assert.equal(s.cpm, 300)
  assert.equal(s.mode, 'one')
  assert.equal(s.text, null)
  assert.equal(s.cueOver, false)
  assert.equal(s.split, 'line')
  assert.equal(C.normalizeRecord(null), null)
  assert.equal(C.normalizeRecord({ at: 1, total: 10, cpm: 300, avg: 1, rows: 'x' }), null)
  assert.equal(C.normalizeRecord({ at: 1, total: 10, cpm: 300, avg: 1, rows: [{ chars: -1, sec: 1, cpm: null }] }), null)
  // おかしな間だけを捨て、集計の値は記録から計算し直す
  const r = C.normalizeRecord({ at: 1, total: 10, cpm: 300, avg: null, rows: [{ chars: 1, sec: 1, cpm: null }], gaps: [{ after: 0, sec: 0.2 }, { after: -1, sec: 1 }], paraCount: 3 })
  assert.deepEqual(r.gaps, [{ after: 0, sec: 0.2 }])
  assert.equal(r.speak, 1)
  assert.equal(r.complete, false)
  assert.equal(r.estimate, null)
})
