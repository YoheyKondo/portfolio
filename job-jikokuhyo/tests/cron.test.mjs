// ジョブ時刻表の cron 処理 (assets/cron.js) のテスト。node --test job-jikokuhyo/tests/ で実行する
// 「次に動く日時」は端末の時計や時刻帯に左右されないよう、基準の日時をすべて UTC で固定して渡す
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const J = require('../assets/cron.js')

const iso = (ms) => new Date(ms).toISOString()
const spec = (expr, dialect = 'std') => {
  const r = J.parse(expr, dialect)
  assert.equal(r.ok, true, r.error)
  return r.spec
}
const errorOf = (expr, dialect = 'std') => J.parse(expr, dialect).error

test('貼り付けた行から YAML の「- cron:」や引用符を取り除き、cron(…) の形なら EventBridge の書式とみなす', () => {
  assert.equal(J.clean('  - cron: "0 9 * * 1-5"'), '0 9 * * 1-5')
  assert.equal(J.clean("'*/5 * * * *'"), '*/5 * * * *')
  assert.equal(J.clean('schedule:　0 9 * * *'), '0 9 * * *') // 全角空白も区切りとして読む
  assert.equal(J.detect('cron(0 9 ? * MON-FRI *)'), 'eb')
  assert.equal(J.detect('0 9 * * *'), 'std')
})

test('読めない式を、理由を日本語で示して断る', () => {
  assert.equal(errorOf(''), '式が空です')
  assert.equal(errorOf('0 9 * *'), '欄の数が足りません。5つの欄を空白で区切って書きます（いまは 4 つ）')
  assert.equal(errorOf('60 * * * *'), '分の欄の 60 は範囲外です。0〜59 で書きます')
  assert.equal(errorOf('0 9 * * 8'), '曜日の欄の 8 は範囲外です。0〜7 で書きます（0=日曜〜6=土曜、7も日曜）')
  assert.equal(errorOf('0 9 * * 5-1'), '「5-1」は大きい値から小さい値への範囲です。小さい値から書いてください')
  assert.equal(errorOf('*/0 * * * *'), '「*/0」の / のあとは1以上の数で書きます')
  assert.equal(errorOf('0 9 L * *'), '「L」の L・W・# は、この書式では使えません（Cloudflare や EventBridge の書式で使えます）')
  assert.equal(errorOf('@reboot'), '@reboot は起動したときに1回動かす指定で、時刻の指定ではありません')
  assert.equal(errorOf('rate(5 minutes)', 'eb'), 'rate() や at() は cron 式ではありません。cron(…) の形で入れてください')
})

test('crontab の行の6つ目以降はコマンドとして読み飛ばし、@daily などの略記は5欄の式として読む', () => {
  const p = spec('0 9 * * * /x.sh')
  assert.deepEqual(p.fields, ['0', '9', '*', '*', '*'])
  assert.equal(p.command, '/x.sh')
  assert.deepEqual(p.notes, ['6つ目以降（/x.sh）は実行するコマンドとして読み飛ばしました'])
  const daily = spec('@daily')
  assert.deepEqual(daily.fields, ['0', '0', '*', '*', '*'])
  // 曜日の 7 は日曜 (0) として読む
  assert.deepEqual([...spec('0 0 * * 5-7').dow.vals].sort(), [0, 5, 6])
})

test('EventBridge の式では、日と曜日のどちらか一方だけを ? にする決まりを守らせる', () => {
  const eb = J.parse('cron(0 9 ? * MON-FRI *)', 'eb')
  assert.equal(eb.ok, true)
  assert.equal(J.describe(eb.spec), '平日（月〜金） 9:00')
  assert.equal(errorOf('cron(0 9 * * MON *)', 'eb'), 'EventBridge では、日と曜日のどちらか一方を ? にします（例: cron(0 9 ? * MON-FRI *)）')
  assert.equal(errorOf('cron(0 9 ? * ? *)', 'eb'), '日と曜日の両方を ? にはできません。どちらか一方だけ ? にします')
  assert.equal(errorOf('cron(0 9 ? * MON *)', 'std'), 'cron(…) の形は EventBridge の書式です。書式で EventBridge を選んでください')
})

test('日本時間の式から、基準の時刻より後に動く日時を UTC のミリ秒で返す', () => {
  // 2026-01-02 (金) 09:30 JST。この日の 9:00 は過ぎているので、次は週明けの月曜
  const from = Date.UTC(2026, 0, 2, 0, 30)
  const runs = J.nextRuns(spec('0 9 * * 1-5'), J.JST, from, 3)
  assert.deepEqual(runs.map(iso), ['2026-01-05T00:00:00.000Z', '2026-01-06T00:00:00.000Z', '2026-01-07T00:00:00.000Z'])
  assert.deepEqual(runs.slice(0, 1).map((ms) => J.fmt(ms, J.JST)), ['2026/01/05（月）09:00'])
  // 基準の時刻ちょうどの回は含めない
  assert.deepEqual(J.nextRuns(spec('0 9 * * *'), 0, Date.UTC(2026, 0, 1, 9, 0), 1).map(iso), ['2026-01-02T09:00:00.000Z'])
})

test('日と曜日の両方を絞った式は「どちらかに当たる日」に動き、そのことを注意として示す', () => {
  const p = spec('0 0 13 * 5')
  assert.deepEqual(J.nextRuns(p, 0, Date.UTC(2026, 0, 1), 4).map(iso), [
    '2026-01-02T00:00:00.000Z', // 金曜
    '2026-01-09T00:00:00.000Z', // 金曜
    '2026-01-13T00:00:00.000Z', // 13日 (火曜)
    '2026-01-16T00:00:00.000Z' // 金曜
  ])
  assert.equal(J.describe(p), '毎月13日と、毎週金曜（どちらかに当たる日） 0:00')
  assert.ok(J.warnings(p).includes('日と曜日の両方を指定すると、「両方に当たる日」ではなく「どちらかに当たる日」に動きます。'))
  // 31日の指定と、5分より細かい間隔も注意する
  const w = J.warnings(spec('* * 31 * *'))
  assert.ok(w.some((s) => s.startsWith('29〜31日の指定は')))
  assert.ok(w.some((s) => s.startsWith('GitHub Actions で使う式なら、最短の間隔は5分です')))
})

test('L (末日)・W (近い平日)・# (第何曜日) を、うるう年や月の曜日に合わせて当てはめる', () => {
  const last = spec('0 9 L * *', 'cf')
  assert.equal(J.describe(last), '毎月末日 9:00')
  assert.deepEqual(J.nextRuns(last, 0, Date.UTC(2024, 1, 1), 3).map(iso),
    ['2024-02-29T09:00:00.000Z', '2024-03-31T09:00:00.000Z', '2024-04-30T09:00:00.000Z'])
  // EventBridge の曜日は 1=日曜 なので 2#1 は第1月曜
  const nth = spec('cron(0 10 ? * 2#1 *)', 'eb')
  assert.equal(J.describe(nth), '毎月第1月曜 10:00')
  assert.deepEqual(J.nextRuns(nth, 0, Date.UTC(2026, 0, 1), 3).map(iso),
    ['2026-01-05T10:00:00.000Z', '2026-02-02T10:00:00.000Z', '2026-03-02T10:00:00.000Z'])
  // 2026年2月15日と3月15日は日曜なので、翌日の月曜に動く
  const w = spec('cron(0 10 15W * ? *)', 'eb')
  assert.deepEqual(J.nextRuns(w, 0, Date.UTC(2026, 1, 1), 3).map(iso),
    ['2026-02-16T10:00:00.000Z', '2026-03-16T10:00:00.000Z', '2026-04-15T10:00:00.000Z'])
})

test('近い平日は月をまたがず、月の日数はうるう年の規則 (100年・400年) に従う', () => {
  assert.equal(J.nearestWeekday(2026, 2, 1), 2) // 2026-02-01 は日曜 → 2日 (月)
  assert.equal(J.nearestWeekday(2026, 8, 1), 3) // 2026-08-01 は土曜 → 前月に戻らず 3日 (月)
  assert.equal(J.nearestWeekday(2026, 5, 31), 29) // 2026-05-31 は日曜で末日 → 29日 (金)
  assert.equal(J.nearestWeekday(2026, 2, 30), -1) // その月にない日
  assert.equal(J.lastWeekday(2026, 1), 30) // 2026-01-31 は土曜
  assert.deepEqual([J.dim(2024, 2), J.dim(2023, 2), J.dim(2100, 2), J.dim(2000, 2)], [29, 28, 28, 29])
})

test('式を日本語の説明にする (間隔・範囲・月の指定)', () => {
  assert.equal(J.describe(spec('*/15 9-17 * * 1-5')), '平日（月〜金） 9〜17時のあいだ 15分ごと')
  assert.equal(J.describe(spec('0 */2 * * *')), '毎日 0時から2時間ごと（22時まで）の0分')
  assert.equal(J.describe(spec('30 8 1 1,4,7,10 *')), '1・4・7・10月の1日 8:30')
  assert.equal(J.describe(spec('0 0 * * 0,6')), '土日 0:00')
})

test('日本時間の式を UTC の式に直し、日付をまたぐときは曜日や日付も1つ前にずらす', () => {
  const toUtc = (expr, opt) => {
    const r = J.shift(spec(expr), -J.JST, opt)
    return { exact: r.exact, lines: r.lines.map(J.toStd), dayShift: r.dayShift }
  }
  assert.deepEqual(toUtc('0 9 * * 1-5'), { exact: true, lines: ['0 0 * * 1-5'], dayShift: 0 })
  assert.deepEqual(toUtc('30 8 * * 1-5'), { exact: true, lines: ['30 23 * * 0-4'], dayShift: -1 })
  assert.deepEqual(toUtc('0 8,10 * * *'), { exact: true, lines: ['0 1,23 * * *'], dayShift: -1 })
  assert.deepEqual(toUtc('0 8 15 * *'), { exact: true, lines: ['0 23 14 * *'], dayShift: -1 })
  // 毎月1日の朝は、UTC では前月の末日。5欄では月ごとに分けるしかなく、3月1日 (前日が2月28日か29日) は表せない
  const first = J.shift(spec('0 8 1 * *'), -J.JST, {})
  assert.equal(first.exact, false)
  assert.deepEqual(first.lines.map(J.toStd), ['0 23 30 4,6,9,11 *', '0 23 31 1,3,5,7,8,10,12 *'])
  assert.deepEqual(first.dropped, ['3月1日'])
  // L が使える Cloudflare では、末日の L で1行に書ける
  const cf = J.shift(spec('0 8 1 * *'), -J.JST, { allowL: true })
  assert.equal(cf.exact, true)
  assert.deepEqual(cf.lines.map(J.toCF), ['0 23 L * *'])
})

test('正確に変換できたと示した UTC の式は、元の日本時間の式と1年分まったく同じ日時に動く', () => {
  const from = Date.UTC(2025, 11, 31, 15, 0) // 2026-01-01 00:00 JST
  const until = Date.UTC(2026, 11, 31, 15, 0) // 2027-01-01 00:00 JST
  const within = (a) => a.filter((t) => t < until)
  for (const expr of ['0 9 * * 1-5', '30 8 * * 1-5', '0 8 * * *', '0 8 15 * *', '0 8 31 * *', '15 0-23/6 * * *', '0 8 13 * 5']) {
    const p = spec(expr)
    const r = J.shift(p, -J.JST, {})
    assert.equal(r.exact, true, expr)
    const jst = within(J.nextRuns(p, J.JST, from, 2000))
    const utc = within([...new Set(r.lines.flatMap((l) => J.nextRuns(l, 0, from, 2000)))].sort((a, b) => a - b))
    assert.ok(jst.length > 0, expr)
    assert.deepEqual(utc, jst, expr)
  }
})

test('各サービスの書式で書き出す (EventBridge は ? と英3文字の曜日、Cloudflare は英3文字の曜日、間隔は / で)', () => {
  const p = spec('0 9 * * 1-5')
  assert.equal(J.toStd(p), '0 9 * * 1-5')
  assert.equal(J.toEB(p), 'cron(0 9 ? * MON-FRI *)')
  assert.equal(J.toCF(p), '0 9 * * MON-FRI')
  assert.equal(J.toEB(spec('0 8 1 * *')), 'cron(0 8 1 * ? *)')
  assert.equal(J.fmtSet(new Set([0, 15, 30, 45]), 0, 59, 'std'), '*/15')
  assert.equal(J.fmtSet(new Set([5, 20, 35, 50]), 0, 59, 'std'), '5-50/15')
  assert.equal(J.fmtSet(new Set([5, 20, 35, 50]), 0, 59, 'eb'), '5/15')
  assert.equal(J.fmtSet(new Set([1, 2, 3, 5]), 0, 59, 'std'), '1-3,5')
  // L・W・# は標準の5欄では書けない
  assert.throws(() => J.toStd(spec('0 9 L * *', 'cf')), /L・W・# は標準の5欄では書けません/)
})

test('画面の入力は壊れた値でも既定値に戻してそろえ、書き出しに GitHub Actions の5分の制限や Cloudflare の L を反映する', () => {
  assert.deepEqual(J.normalize(null), {
    f: 'weekday', tm: '09:00', wd: [1], dom: 1, ev: 15, from: 0, to: 23, eh: 3, ehm: 0, scope: 'all', t: ['crontab', 'gha', 'ebs', 'k8s', 'cf']
  })
  const n = J.normalize({ f: 'bad', tm: '25:00', wd: [9, '3', 3], dom: 40, ev: 7, from: 20, to: 5, scope: 'x', t: ['cf', 'zzz', 'crontab'] })
  assert.deepEqual([n.f, n.tm, n.wd, n.dom, n.ev, n.from, n.to, n.scope, n.t],
    ['weekday', '09:00', [3], 1, 15, 5, 20, 'all', ['crontab', 'cf']])

  const every2 = J.exportAll({ f: 'everyMin', ev: 2, from: 9, to: 17, scope: 'weekday' })
  assert.equal(every2.jstLine, '*/2 9-17 * * 1-5')
  assert.equal(every2.targets.gha.notes[0], 'GitHub Actions の定期実行は、最短で5分に1回です。2分ごとは指定できません。')

  const monthly = J.exportAll({ f: 'monthly', tm: '08:00', dom: 1 })
  assert.equal(monthly.label, '毎月1日 8:00')
  assert.equal(monthly.targets.cf.blocks[0].code, '[triggers]\ncrons = ["0 23 L * *"]')
  assert.equal(monthly.targets.ebs.blocks[0].code, 'ScheduleExpression: "cron(0 8 1 * ? *)"\nScheduleExpressionTimezone: "Asia/Tokyo"')
})
