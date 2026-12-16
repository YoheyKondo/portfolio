// CRON式メーカーの処理 (assets/core.js) のテスト。node --test cron-builder/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/core.js')

const iso = (ms) => new Date(ms).toISOString().slice(0, 16)
const runsUtc = (expr, fmt, from, n = 5, off = 0) => C.nextRuns(C.parse(expr, fmt).spec, off, Date.parse(from), n).map(iso)

test('crontab の5つの欄を読み、名前・範囲・間隔・7=日曜を値にする', () => {
  const p = C.parse('*/15 9-17 1,15 jan-mar mon,wed,7', 'crontab')
  assert.ok(p.ok, p.error)
  assert.deepEqual([...p.spec.min.vals], [0, 15, 30, 45])
  assert.deepEqual([...p.spec.hour.vals], [9, 10, 11, 12, 13, 14, 15, 16, 17])
  assert.deepEqual([...p.spec.mon.vals], [1, 2, 3])
  assert.deepEqual([...p.spec.dow.vals].sort(), [0, 1, 3])
  assert.deepEqual([...C.parse('0 0 * * 5-7', 'crontab').spec.dow.vals].sort(), [0, 5, 6])
})

test('6つ目以降はコマンドとして読み、GitHub Actions の貼り付け（- cron: \'…\'）も読む', () => {
  const p = C.parse('0 3 * * * /usr/bin/backup --all', 'crontab')
  assert.equal(p.command, '/usr/bin/backup --all')
  assert.equal(C.parse("- cron: '30 5 * * 1-5'", 'gha').spec.fields.join(' '), '30 5 * * 1-5')
})

test('壊れた式は、どの欄の何が悪いかを日本語で返し、例外を投げない', () => {
  assert.equal(C.parse('', 'crontab').error, '式が空です')
  assert.match(C.parse('0 9 * *', 'crontab').error, /欄が足りません.*いまは 4 つ/)
  assert.match(C.parse('60 9 * * *', 'crontab').error, /分の欄の 60 は範囲の外です。0〜59/)
  assert.match(C.parse('0 9 * * 8', 'crontab').error, /0=日曜〜6=土曜（7 も日曜）/)
  assert.match(C.parse('0 9 * * 7', 'gha').error, /GitHub Actions の曜日は 0=日曜〜6=土曜/)
  assert.match(C.parse('0 9 * 13 *', 'crontab').error, /月の欄の 13/)
  assert.match(C.parse('0 9 5-1 * *', 'crontab').error, /大きい値から小さい値/)
  assert.match(C.parse('0 9 1,,2 * *', 'crontab').error, /空の項目/)
  assert.match(C.parse('*/0 * * * *', 'crontab').error, /1 以上の数/)
  assert.match(C.parse('0 9 * * L', 'crontab').error, /EventBridge の書き方で、crontab では使えません/)
  assert.match(C.parse('0 9 ? * *', 'gha').error, /「\?」は EventBridge の書き方/)
  assert.match(C.parse('0 9 * * FOO', 'crontab').error, /曜日の欄の「FOO」を読めません/)
  assert.match(C.parse('cron(0 9 * * ? *)', 'crontab').error, /EventBridge を選んで/)
  assert.match(C.parse('x'.repeat(400), 'crontab').error, /長すぎます/)
})

test('日本語の説明：平日・n分ごと・毎月・月の指定・第n曜日', () => {
  const ex = (e, f = 'crontab') => C.explain(C.parse(e, f))
  assert.equal(ex('0 9 * * 1-5'), '平日（月〜金） 9:00')
  assert.equal(ex('*/5 * * * *'), '5分ごと')
  assert.equal(ex('* * * * *'), '毎分')
  assert.equal(ex('15 * * * *'), '毎時 15分')
  assert.equal(ex('0 9,18 * * 6,0'), '土日 9:00・18:00')
  assert.equal(ex('30 7 1 * *'), '毎月1日 7:30')
  assert.equal(ex('0 0 25 12 *'), '12月の25日 0:00')
  assert.equal(ex('0 9-17 * * *'), '毎日 9〜17時の 0分')
  assert.equal(ex('cron(0 8 ? * 3#2 *)', 'eb'), '毎月第2火曜 8:00')
  assert.equal(ex('cron(15 10 ? * 6L 2026-2027)', 'eb'), '2026〜2027年の毎月最後の金曜 10:15')
  assert.equal(ex('cron(0 9 L * ? *)', 'eb'), '毎月末日 9:00')
  assert.equal(ex('cron(0 9 15W * ? *)', 'eb'), '毎月15日に最も近い平日 9:00')
})

test('@ の短縮形を5つの欄として読み、@reboot は「起動するたびに1回」で時刻を持たない', () => {
  for (const [m, f] of [['@yearly', '0 0 1 1 *'], ['@annually', '0 0 1 1 *'], ['@monthly', '0 0 1 * *'], ['@weekly', '0 0 * * 0'], ['@daily', '0 0 * * *'], ['@midnight', '0 0 * * *'], ['@hourly', '0 * * * *']]) {
    const p = C.parse(m, 'crontab')
    assert.ok(p.ok, m)
    assert.equal(p.spec.fields.join(' '), f, m)
  }
  assert.ok(C.parse('@midnight', 'crontab').notes.some((n) => /cronie の man ページには載っていません/.test(n)))
  const r = C.parse('@reboot /opt/start.sh', 'crontab')
  assert.equal(r.kind, 'reboot')
  assert.equal(r.command, '/opt/start.sh')
  assert.match(C.explain(r), /^起動するたびに1回/)
  assert.match(C.parse('@daily', 'gha').error, /@ の短縮形を使えません.*0 0 \* \* \*/)
  assert.match(C.parse('@every 5m', 'crontab').error, /という短縮形はありません/)
  assert.equal(C.convert(r, 'eb').ok, false)
  assert.match(C.convert(r, 'gha').error, /同じ意味の書き方がありません/)
})

test('% は \\% にし、すでに \\% のところは二重にしない。cron が実際に動かす部分も求める', () => {
  assert.deepEqual(C.escapePercent('date +%Y%m%d'), { text: 'date +\\%Y\\%m\\%d', count: 3 })
  assert.deepEqual(C.escapePercent('date +\\%H'), { text: 'date +\\%H', count: 0 })
  assert.deepEqual(C.cronCommand('date +%Y-%m'), { command: 'date +', stdin: 'Y-\nm' })
  assert.deepEqual(C.cronCommand(C.escapePercent('echo 100% done').text), { command: 'echo 100% done', stdin: null })
  const off = C.buildLine({ exprs: ['0 0 * * *'], command: 'date +%F', escape: false })
  assert.equal(off.text, '0 0 * * * date +%F')
  assert.ok(off.notes.some((n) => n.includes('「date +」だけ')))
})

test('crontab の1行：出力・flock・ユーザーの欄・MAILTO・CRON_TZ を組み立てる', () => {
  const base = { exprs: ['0 3 * * *'], command: "pg_dump db > /bk/$(date +%F).sql" }
  assert.equal(C.buildLine({ ...base, output: 'discard' }).text, '0 3 * * * { pg_dump db > /bk/$(date +\\%F).sql; } >/dev/null 2>&1')
  assert.equal(C.buildLine({ ...base, command: '/bin/job', output: 'log', logPath: '/var/log/job.log' }).text, '0 3 * * * /bin/job >> /var/log/job.log 2>&1')
  assert.equal(C.buildLine({ exprs: ['*/5 * * * *'], command: "echo 'a' | tee x", flock: true, lockPath: '/tmp/a.lock', output: 'discard' }).text,
    "*/5 * * * * flock -n /tmp/a.lock -c 'echo '\\''a'\\'' | tee x' >/dev/null 2>&1")
  assert.equal(C.buildLine({ ...base, command: '/bin/job', sys: true, user: 'www-data' }).text, '0 3 * * * www-data /bin/job')
  assert.deepEqual(C.buildLine({ ...base, sys: true, user: '' }).errors, ['/etc/crontab や /etc/cron.d に書くときは、実行するユーザー名が要ります'])
  assert.equal(C.buildLine({ ...base, command: '/bin/job', output: 'mail', mailTo: 'ops@example.com', cronTz: 'Asia/Tokyo' }).text, 'CRON_TZ=Asia/Tokyo\nMAILTO=ops@example.com\n0 3 * * * /bin/job')
  assert.match(C.buildLine({ ...base, output: 'mail', mailTo: 'a b' }).errors[0], /形が正しくありません/)
  assert.equal(C.buildLine({ exprs: ['@reboot'], command: '' }).text, '@reboot /path/to/command')
})

test('日と曜日の両方を絞ると「どちらか」に当たる日に動き、* で始まる欄があると「両方」になる', () => {
  // 30 4 1,15 * 5：毎月1日と15日、それに毎週金曜（crontab(5) の例）
  assert.deepEqual(runsUtc('30 4 1,15 * 5', 'crontab', '2026-12-16T00:00Z', 4), ['2026-12-18T04:30', '2026-12-25T04:30', '2027-01-01T04:30', '2027-01-08T04:30'])
  assert.ok(C.warnings(C.parse('30 4 1,15 * 5', 'crontab'))[0].includes('どちらかに当たる日'))
  // 0 0 */2 * sun：奇数日に当たる日曜だけ（Debian の man ページの例）
  assert.deepEqual(runsUtc('0 0 */2 * sun', 'crontab', '2026-12-16T00:00Z', 3), ['2026-12-27T00:00', '2027-01-03T00:00', '2027-01-17T00:00'])
  // 書式を切り替えても、* から書かずに「どちらか」の規則を保つ
  assert.deepEqual(C.convert(C.parse('0 0 1-31/2 * 0', 'crontab'), 'gha').exprs, ['0 0 1/2 * 0'])
})

test('EventBridge：? の決まり、曜日は 1=日曜、L・W・# と年の欄', () => {
  assert.match(C.parse('cron(0 9 * * * *)', 'eb').error, /両方を「\*」にはできません/)
  assert.match(C.parse('cron(0 9 1 * MON *)', 'eb').error, /どちらか一方を「\?」/)
  assert.match(C.parse('cron(0 9 ? * ? *)', 'eb').error, /両方を「\?」にはできません/)
  assert.match(C.parse('cron(0 9 * * ?)', 'eb').error, /6つの欄.*年の欄/)
  assert.match(C.parse('cron(0 9 ? * 3#1,6#3 *)', 'eb').error, /# を使うときは/)
  assert.match(C.parse('cron(0 9 ? * 2#6 *)', 'eb').error, /1〜5/)
  assert.match(C.parse('cron(0 9 ? * 0 *)', 'eb').error, /1=日曜〜7=土曜/)
  assert.match(C.parse('cron(0 9 L * ? 1969)', 'eb').error, /年の欄の 1969/)
  assert.deepEqual([...C.parse('cron(0 9 ? * 2-6 *)', 'eb').spec.dow.vals], [1, 2, 3, 4, 5])
  // L：2月の末日はうるう年で 29 日
  assert.deepEqual(runsUtc('cron(0 9 L 2 ? *)', 'eb', '2027-01-01T00:00Z', 2), ['2027-02-28T09:00', '2028-02-29T09:00'])
  // W：2027年5月1日は土曜なので月曜の3日、2027年1月31日は日曜なので金曜の29日（月をまたがない）
  assert.equal(C.nearestWeekday(2027, 5, 1), 3)
  assert.equal(C.nearestWeekday(2027, 1, 31), 29)
  assert.deepEqual(runsUtc('cron(0 8 1W * ? *)', 'eb', '2027-05-01T00:00Z', 1), ['2027-05-03T08:00'])
  // #：2027年2月の第2火曜は9日。6L：2026年12月の最後の金曜は25日
  assert.deepEqual(runsUtc('cron(0 8 ? * 3#2 *)', 'eb', '2027-02-01T00:00Z', 1), ['2027-02-09T08:00'])
  assert.deepEqual(runsUtc('cron(15 10 ? * 6L 2026-2027)', 'eb', '2026-12-01T00:00Z', 2), ['2026-12-25T10:15', '2027-01-29T10:15'])
  // 年の欄がすべて過ぎていれば、次の実行はない
  assert.deepEqual(runsUtc('cron(0 0 1 1 ? 2020)', 'eb', '2026-12-01T00:00Z'), [])
})

test('rate()：値が 1 なら単数形、2 以上なら複数形。値は1以上の整数', () => {
  assert.deepEqual(C.parse('rate(1 minute)', 'eb').rate.minutes, 1)
  assert.deepEqual(C.parse('rate(5 minutes)', 'eb').rate.minutes, 5)
  assert.equal(C.parse('rate(2 days)', 'eb').rate.minutes, 2880)
  assert.match(C.parse('rate(1 hours)', 'eb').error, /単数形にします：rate\(1 hour\)/)
  assert.match(C.parse('rate(5 hour)', 'eb').error, /複数形にします：rate\(5 hours\)/)
  assert.match(C.parse('rate(0 minutes)', 'eb').error, /1 以上の整数/)
  assert.match(C.parse('rate(1.5 hours)', 'eb').error, /1 以上の整数/)
  assert.match(C.parse('rate(3 weeks)', 'eb').error, /minute\(s\)・hour\(s\)・day\(s\)/)
  assert.match(C.parse('rate(5)', 'eb').error, /rate\(値 単位\)/)
  assert.deepEqual(C.rateExpr(1, 'minute'), { expr: 'rate(1 minute)' })
  assert.deepEqual(C.rateExpr(5, 'minutes'), { expr: 'rate(5 minutes)' })
  assert.equal(C.explain(C.parse('rate(1 day)', 'eb')), '1日ごと（作った時刻から数える）')
  assert.deepEqual(C.rateRuns({ minutes: 90 }, 0, 2), [90 * 60e3, 180 * 60e3])
  assert.deepEqual(C.convert(C.parse('rate(15 minutes)', 'eb'), 'crontab').exprs, ['*/15 * * * *'])
  assert.equal(C.convert(C.parse('rate(7 minutes)', 'eb'), 'crontab').ok, false)
})

test('日本時間→UTC：0〜8時の分は前の日にずれ、曜日と日付も1つ前になる', () => {
  const sh = (e, f, d = -9) => { const r = C.shift(C.parse(e, f).spec, d, f); return { exact: r.exact, lines: r.lines.map((q) => C.toExpr(q, f)), reason: r.reason } }
  assert.deepEqual(sh('0 8 * * 1-5', 'crontab'), { exact: true, lines: ['0 23 * * 0-4'], reason: undefined })
  assert.deepEqual(sh('0 10 * * 1-5', 'crontab').lines, ['0 1 * * 1-5'])
  // 2時間ごと：日をまたぐ分とまたがない分を1行にまとめられる
  assert.deepEqual(sh('0 */2 * * *', 'crontab').lines, ['0 1-23/2 * * *'])
  // 毎月1日 7:30 は UTC で前月の末日。EventBridge なら L で正確に書ける
  assert.deepEqual(sh('cron(30 7 1 * ? *)', 'eb'), { exact: true, lines: ['cron(30 22 L * ? *)'], reason: undefined })
  // crontab には末日の書き方がないので、2月の分が正確に直らないと伝える
  const c = sh('30 7 1 * *', 'crontab')
  assert.equal(c.exact, false)
  assert.match(c.reason, /同じ意味の式にできません.*2024\/02\/28/)
  // 3月の毎日 8:00（日本時間）は、UTC では2月の末日と3月1〜30日
  assert.deepEqual(sh('cron(0 8 * 3 ? *)', 'eb').lines, ['cron(0 23 L 2 ? *)', 'cron(0 23 1-30 3 ? *)'])
  // UTC→日本時間：毎月末日 20:00 UTC は、日本時間の翌月1日 5:00
  assert.deepEqual(sh('cron(0 20 L * ? *)', 'eb', 9).lines, ['cron(0 5 1 * ? *)'])
  // # を使う式は前の日にずらすと書けないので、行を出さずに理由を返す
  const n = sh('cron(0 8 ? * 3#2 *)', 'eb')
  assert.equal(n.exact, false)
  assert.deepEqual(n.lines, [])
  assert.match(n.reason, /W・LW・#・nL/)
})

test('書き出し：EventBridge は Scheduler の時間帯とルール用の UTC の式、GitHub Actions は timezone と UTC の形', () => {
  const eb = C.ebSnippets(C.parse('cron(0 9 ? * MON-FRI *)', 'eb'), 'jst')
  assert.match(eb[0].code, /--schedule-expression "cron\(0 9 \? \* MON-FRI \*\)"/)
  assert.match(eb[0].code, /--schedule-expression-timezone "Asia\/Tokyo"/)
  assert.match(eb[1].code, /^aws events put-rule --name my-rule --schedule-expression "cron\(0 0 \? \* MON-FRI \*\)"$/)
  assert.doesNotMatch(C.ebSnippets(C.parse('rate(5 minutes)', 'eb'), 'jst')[0].code, /timezone/)
  const g = C.ghaSnippets(C.parse('0 8 * * 1-5', 'gha'), 'jst')
  assert.equal(g[0].code, "on:\n  schedule:\n    - cron: '0 8 * * 1-5'\n      timezone: \"Asia/Tokyo\"")
  assert.equal(g[1].code, "on:\n  schedule:\n    - cron: '0 23 * * 0-4'")
  assert.equal(C.ghaSnippets(C.parse('0 8 * * 1-5', 'gha'), 'utc').length, 1)
  const ct = C.crontabExprs(C.parse('0 8 * * 1-5', 'crontab'), 'jst', 'utc', 'ctz')
  assert.deepEqual([ct.exprs, ct.cronTz], [['0 8 * * 1-5'], 'Asia/Tokyo'])
})

test('次の実行：月末・年末をまたぎ、2月29日はうるう年だけ、31日は31日のある月だけ', () => {
  assert.deepEqual(runsUtc('0 0 29 2 *', 'crontab', '2026-12-16T00:00Z', 3), ['2028-02-29T00:00', '2032-02-29T00:00', '2036-02-29T00:00'])
  assert.deepEqual(runsUtc('0 12 31 * *', 'crontab', '2027-01-31T12:00Z', 3), ['2027-03-31T12:00', '2027-05-31T12:00', '2027-07-31T12:00'])
  assert.deepEqual(runsUtc('59 23 31 12 *', 'crontab', '2026-12-31T23:58Z', 2), ['2026-12-31T23:59', '2027-12-31T23:59'])
  assert.deepEqual(runsUtc('0 0 1 1 *', 'crontab', '2026-12-31T23:59Z', 1), ['2027-01-01T00:00'])
  // 日本時間で読む：日本時間の 1月1日 0:00 は UTC の前年 12月31日 15:00
  assert.deepEqual(runsUtc('0 0 1 1 *', 'crontab', '2026-06-01T00:00Z', 1, 9), ['2026-12-31T15:00'])
  // ちょうどその分は数えず、次から数える
  assert.deepEqual(runsUtc('*/30 * * * *', 'crontab', '2027-02-28T23:30Z', 2), ['2027-03-01T00:00', '2027-03-01T00:30'])
  assert.equal(C.fmtTime(Date.parse('2028-02-29T00:00Z'), 9), '2028/02/29（火）09:00')
})

test('組み立て：よく使う形と欄ごとの指定から、書式ごとの式を作る', () => {
  const b = (name, a, f) => C.buildExpr(C.preset(name, a), f)
  assert.deepEqual(b('weekday', { h: 9, m: 0 }, 'crontab'), { expr: '0 9 * * 1-5' })
  assert.deepEqual(b('weekday', { h: 9, m: 0 }, 'eb'), { expr: 'cron(0 9 ? * MON-FRI *)' })
  assert.deepEqual(b('stepMin', { n: 15 }, 'eb'), { expr: 'cron(0/15 * * * ? *)' })
  assert.deepEqual(b('stepMin', { n: 15 }, 'gha'), { expr: '*/15 * * * *' })
  assert.deepEqual(b('monthEnd', { h: 23, m: 30 }, 'eb'), { expr: 'cron(30 23 L * ? *)' })
  assert.match(b('monthEnd', { h: 23, m: 30 }, 'crontab').error, /EventBridge だけ/)
  assert.deepEqual(b('yearly', { mon: 4, d: 1, h: 0, m: 0 }, 'crontab'), { expr: '0 0 1 4 *' })
  assert.deepEqual(b('weekly', { w: 0, h: 6, m: 5 }, 'eb'), { expr: 'cron(5 6 ? * SUN *)' })
  assert.deepEqual(C.buildField('min', { mode: 'step', start: 5, every: 10 }, 'crontab'), { raw: '5-59/10' })
  assert.deepEqual(C.buildField('dow', { mode: 'nth', w: 5, k: 3 }, 'eb'), { raw: '6#3' })
  assert.match(C.buildField('hour', { mode: 'range', from: 18, to: 9 }, 'crontab').error, /はじめを終わり以下/)
  assert.match(C.buildField('dom', { mode: 'list', vals: [] }, 'crontab').error, /1つ以上/)
  assert.match(C.buildExpr({ ...C.preset('daily', {}), dom: { mode: 'list', vals: [1] }, dow: { mode: 'list', vals: [1] } }, 'eb').error, /同時に絞れません/)
  // 作った式は、その書式でそのまま読める
  for (const f of ['crontab', 'eb', 'gha']) for (const name of ['everyMin', 'hourly', 'daily', 'weekly', 'monthly', 'yearly']) {
    const r = b(name, { h: 7, m: 45, w: 3, d: 10, mon: 6 }, f)
    assert.ok(C.parse(r.expr, f).ok, f + ' ' + name)
  }
})

test('書式の切り替え：曜日の番号を直し、表せないものははっきり断る', () => {
  assert.deepEqual(C.convert(C.parse('0 9 * * 1-5', 'crontab'), 'eb').exprs, ['cron(0 9 ? * MON-FRI *)'])
  assert.deepEqual(C.convert(C.parse('cron(0 9 ? * 2-6 *)', 'eb'), 'gha').exprs, ['0 9 * * 1-5'])
  const split = C.convert(C.parse('30 4 1,15 * 5', 'crontab'), 'eb')
  assert.deepEqual(split.exprs, ['cron(30 4 1,15 * ? *)', 'cron(30 4 ? * FRI *)'])
  assert.match(C.convert(C.parse('0 0 */2 * 0', 'crontab'), 'eb').error, /両方に当たる日だけ動く式は EventBridge では書けません/)
  assert.match(C.convert(C.parse('cron(0 9 L * ? *)', 'eb'), 'crontab').error, /L・W・# を使った式は crontab では書けません/)
  const y = C.convert(C.parse('cron(0 9 1 * ? 2027)', 'eb'), 'crontab')
  assert.deepEqual(y.exprs, ['0 9 1 * *'])
  assert.ok(y.notes.some((n) => n.includes('年の欄')))
  assert.deepEqual(C.convert(C.parse('@weekly', 'crontab'), 'gha').exprs, ['0 0 * * 0'])
  assert.deepEqual(C.convert(C.parse('@weekly', 'crontab'), 'crontab').exprs, ['@weekly'])
})

test('GitHub Actions：5分より短い間隔と、混み合う時間の遅れを注意する', () => {
  assert.ok(C.warnings(C.parse('*/2 * * * *', 'gha')).some((w) => w.includes('最短の間隔は5分')))
  assert.ok(!C.warnings(C.parse('*/5 * * * *', 'gha')).some((w) => w.includes('最短の間隔は5分')))
  assert.match(C.parse('0 9 * * * extra', 'gha').error, /5つの欄/)
})
