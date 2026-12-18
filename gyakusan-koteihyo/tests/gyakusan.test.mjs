// ギャクサン工程表の逆算 (assets/gyakusan.js) と祝日データ (assets/holidays.js) のテスト。
// 日付は文字列で渡すので、テストを動かす端末のタイムゾーンには左右されない
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const G = require('../assets/gyakusan.js')
const { HOLIDAYS, HOLIDAY_YEARS } = require('../assets/holidays.js')

const weekdayCal = (o = {}) => G.makeCalendar({ offWeekdays: [0, 6], holidays: true, newYear: false, ...o })
const plan = (deadline, days, cal = weekdayCal(), extra = {}) =>
  G.schedule({ deadline, steps: days.map((d, i) => ({ name: 'S' + (i + 1), days: d })), ...extra }, cal)
const spans = (r) => r.rows.map((x) => `${x.start}..${x.end}`)

test('日付は「-」「/」「.」「年月日」と全角数字で読み、実在しない日付は読まない', () => {
  assert.equal(G.parseDate('2027-01-08'), '2027-01-08')
  assert.equal(G.parseDate('2027/1/8'), '2027-01-08')
  assert.equal(G.parseDate('２０２７年１月８日'), '2027-01-08')
  assert.equal(G.parseDate('2027-02-29'), null)
  assert.equal(G.parseDate('2028-02-29'), '2028-02-29')
  assert.equal(G.parseDate('2027-13-01'), null)
  assert.equal(G.parseDate(''), null)
  assert.equal(G.parseDate(null), null)
})

test('祝日は2025〜2027年の分を持ち、振替休日と国民の休日も休みとして数える', () => {
  assert.deepEqual(HOLIDAY_YEARS, { from: 2025, to: 2027 })
  for (const d of Object.keys(HOLIDAYS)) {
    assert.equal(G.parseDate(d), d, `${d} は実在する日付`)
    const y = +d.slice(0, 4)
    assert.ok(y >= 2025 && y <= 2027, `${d} はデータの範囲内`)
  }
  assert.equal(HOLIDAYS['2026-09-22'], '国民の休日')
  assert.equal(HOLIDAYS['2027-03-22'], '振替休日')
  // 日曜の祝日の翌日は振替休日（2026年の憲法記念日は日曜で、5/4・5/5も祝日なので5/6）
  assert.equal(G.weekday('2026-05-03'), 0)
  assert.equal(HOLIDAYS['2026-05-06'], '振替休日')
})

test('休みの理由を、祝日・年末年始・自社の休み・曜日の順で返す', () => {
  const cal = G.makeCalendar({ offWeekdays: [0, 6], holidays: true, newYear: true, extraDays: ['2027-08-13'] })
  assert.equal(cal.reason('2027-01-01'), '祝日（元日）')
  assert.equal(cal.reason('2026-12-29'), '年末年始')
  assert.equal(cal.reason('2027-01-03'), '年末年始')
  assert.equal(cal.reason('2027-08-13'), '自社の休み')
  assert.equal(cal.reason('2027-01-09'), '土曜')
  assert.equal(cal.reason('2027-01-08'), null)
  assert.equal(cal.isWork('2026-12-28'), true)
})

test('祝日を休みにしない設定では、平日の祝日も営業日として数える', () => {
  const cal = weekdayCal({ holidays: false })
  assert.equal(cal.isWork('2027-03-22'), true)
})

test('最後の工程は締め切り日に終わり、前の工程は1つ前の営業日に終わるよう、土日を飛ばして逆算する', () => {
  // 2027-01-15 は金曜。5日・3日の工程
  const r = plan('2027-01-15', [5, 3])
  assert.equal(r.ok, true)
  assert.deepEqual(spans(r), ['2027-01-05..2027-01-12', '2027-01-13..2027-01-15'])
  assert.equal(r.start, '2027-01-05')
  assert.equal(r.totalDays, 8)
  // 1/11 は成人の日なので、1つめの工程は 1/5〜1/12 の5営業日（1/5・6・7・8・12）
  assert.equal(G.countWork('2027-01-05', '2027-01-12', weekdayCal()), 5)
})

test('締め切り日が休みなら、その前の営業日に終え、そう書いた注意を返す', () => {
  const r = plan('2027-03-21', [1]) // 春分の日（日曜）
  assert.deepEqual(spans(r), ['2027-03-19..2027-03-19'])
  assert.equal(r.end, '2027-03-19')
  assert.equal(r.notes.length, 1)
  assert.match(r.notes[0], /祝日（春分の日）なので、その前の営業日（3\/19（金））/)
})

test('「締め切り日の前の営業日までに終える」を選ぶと、締め切り日を作業日に入れない', () => {
  const r = plan('2027-01-18', [2], weekdayCal(), { finishBefore: true }) // 月曜。前の営業日は金曜 1/15
  assert.deepEqual(spans(r), ['2027-01-14..2027-01-15'])
  assert.equal(r.notes.length, 0)
})

test('年末年始と自社の休みを飛ばし、曜日の休みは選んだものだけにする', () => {
  const cal = G.makeCalendar({ offWeekdays: [0], holidays: true, newYear: true, extraDays: ['2027-01-05'] })
  // 日曜だけ休み。土曜 1/9 は営業日、1/5 は自社の休み、12/29〜1/3 は年末年始
  const r = G.schedule({ deadline: '2027-01-09', steps: [{ name: 'A', days: 6 }] }, cal)
  assert.deepEqual(spans(r), ['2026-12-28..2027-01-09'])
})

test('工程の名前と日数を整え、壊れた入力でも止まらない', () => {
  assert.deepEqual(G.normalizeSteps([{ name: ' 制作\n ', days: '3' }, { name: '', days: -2 }, { days: 9999 }, null]), [
    { name: '制作', days: 3 },
    { name: '工程2', days: 1 },
    { name: '工程3', days: 250 },
    { name: '工程4', days: 1 },
  ])
  assert.equal(G.normalizeSteps('x').length, 0)
  assert.equal(G.normalizeSteps(Array.from({ length: 40 }, () => ({ name: 'a', days: 1 }))).length, 30)
  assert.equal(G.normalizeSteps([{ name: 'あ'.repeat(60), days: 1 }])[0].name.length, 40)
})

test('計算できない入力は、理由を日本語で返す', () => {
  assert.equal(plan('', [1]).error, '締め切り日を入れてください')
  assert.equal(plan('2027-01-15', []).error, '工程を1つ以上入れてください')
  const allOff = G.makeCalendar({ offWeekdays: [0, 1, 2, 3, 4, 5, 6] })
  assert.equal(plan('2027-01-15', [1], allOff).error, '休む曜日がすべて選ばれているので、営業日がありません')
})

test('今日から終える日までの営業日が工程の合計より少なければ、足りない日数を返す', () => {
  const cal = weekdayCal()
  const r = plan('2027-01-15', [5, 3])
  const ok = G.feasibility(r, '2027-01-04', cal)
  assert.equal(ok.late, false)
  assert.equal(ok.available, 9) // 1/4〜1/15 の平日10日から成人の日を引く
  assert.equal(ok.slack, 1)
  const late = G.feasibility(r, '2027-01-08', cal)
  assert.equal(late.late, true)
  assert.equal(late.available, 5)
  assert.equal(late.slack, -3)
  // 締め切りを過ぎていれば、使える営業日は 0
  assert.equal(G.feasibility(r, '2027-02-01', cal).available, 0)
})

test('祝日のデータがない年に計算の範囲がかかると、その年を返す', () => {
  assert.deepEqual(G.yearsWithoutHolidayData('2027-11-01', '2028-02-01'), [2028])
  assert.deepEqual(G.yearsWithoutHolidayData('2026-01-01', '2027-12-31'), [])
})

test('自社の休みの欄は、1日・期間・メモ付きの行を読み、読めない行と長すぎる期間を知らせる', () => {
  const r = G.parseOffDays('2027/8/13〜2027/8/16 夏季休業\n\n2027-05-06\nあいう\n2027-01-01~2028-12-31')
  assert.deepEqual(r.days, ['2027-08-13', '2027-08-14', '2027-08-15', '2027-08-16', '2027-05-06'])
  assert.deepEqual(r.errors.map((e) => e.text), ['あいう', '2027-01-01~2028-12-31'])
  // 逆向きの期間は入れ替えて読む
  assert.deepEqual(G.parseOffDays('2027-08-02〜2027-08-01').days, ['2027-08-01', '2027-08-02'])
})

test('CSV は工程と締め切りを1行ずつ書き、カンマや数式に見える名前を守る', () => {
  const r = G.schedule({ deadline: '2027-01-15', steps: [{ name: '構成, 台割', days: 2 }, { name: '=SUM(A1)', days: 1 }] }, weekdayCal())
  const csv = G.toCSV(r)
  assert.equal(
    csv,
    '番号,工程,開始日,終了日,営業日数\r\n' +
      '1,"構成, 台割",2027-01-13,2027-01-14,2\r\n' +
      "2,'=SUM(A1),2027-01-15,2027-01-15,1\r\n" +
      ',締め切り,2027-01-15,2027-01-15,\r\n',
  )
})

test('予定ファイルは工程ごとの終日の予定（終わりは翌日）と締め切りを書き、記号をエスケープする', () => {
  const r = G.schedule({ deadline: '2027-01-15', steps: [{ name: '入稿; 校正, 確認', days: 2 }] }, weekdayCal())
  const ics = G.toICS(r, { stamp: '20261218T000000Z', uid: 'u' })
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'))
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'))
  assert.match(ics, /DTSTART;VALUE=DATE:20270114\r\nDTEND;VALUE=DATE:20270116\r\nSUMMARY:入稿\\; 校正\\, 確認/)
  assert.match(ics, /SUMMARY:締め切り/)
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2)
  // 折り返した行も含め、どの行も75オクテットを超えない
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75, line)
})

test('長い行は75オクテットごとに折り返し、日本語の文字や絵文字の途中で切らない', () => {
  const folded = G.fold('DESCRIPTION:' + 'あ'.repeat(40) + '😀'.repeat(5))
  const parts = folded.split('\r\n ')
  assert.ok(parts.length > 1)
  assert.equal(parts.join(''), 'DESCRIPTION:' + 'あ'.repeat(40) + '😀'.repeat(5))
  parts.forEach((p, i) => assert.ok(Buffer.byteLength(p) <= (i ? 74 : 75)))
})

test('貼り付け用の文字は締め切りと各工程の期間を1行ずつ並べる', () => {
  const r = plan('2027-01-15', [5, 3])
  assert.equal(
    G.toText(r),
    '締め切り：2027年1月15日（金）\n1/5（火）〜1/12（火）　S1（5営業日）\n1/13（水）〜1/15（金）　S2（3営業日）',
  )
})
