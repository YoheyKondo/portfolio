// 集計レポートの読み取りと集計 (assets/report.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { reportXml } from './helpers.mjs'

const require = createRequire(import.meta.url)
const X = require('../assets/xml.js')
const R = require('../assets/report.js')

const rep = (o) => R.parseReport(X.parse(reportXml(o)), 'f.xml')
const day = 86400
const D0 = 1798329600 // 2026-12-27 00:00 UTC

test('RFC 9990 の形式を読み、事業者・期間・ポリシー・行をそろえる', () => {
  const r = rep({ p: 'quarantine', extraPol: '<sp>none</sp><np>reject</np><testing>y</testing><discovery_method>treewalk</discovery_method>',
    records: [{ ip: '192.0.2.1', count: 5, dkim: 'pass', spf: 'fail', disp: 'pass', reason: 'policy_test_mode', from: 'Example.JP', authDkim: [['example.jp', 'pass']], authSpf: [['bounce.example.net', 'pass']] }] })
  assert.equal(r.format, 'new')
  assert.equal(r.org, 'mail.example')
  assert.equal(r.begin, D0)
  assert.deepEqual([r.policy.p, r.policy.sp, r.policy.np, r.policy.testing, r.policy.discovery], ['quarantine', 'none', 'reject', 'y', 'treewalk'])
  const x = r.records[0]
  assert.deepEqual([x.ip, x.count, x.disposition, x.dkim, x.spf, x.headerFrom], ['192.0.2.1', 5, 'pass', 'pass', 'fail', 'example.jp'])
  assert.deepEqual(x.reasons, ['policy_test_mode'])
  assert.deepEqual(x.authDkim[0], { domain: 'example.jp', selector: 's1', result: 'pass' })
})

test('名前空間のない古い形式（RFC 7489）も読み、pct を残す', () => {
  const r = rep({ ns: false, extraPol: '<pct>50</pct>', records: [{ ip: '192.0.2.1', count: 1, dkim: 'fail', spf: 'pass' }] })
  assert.equal(r.format, 'old')
  assert.equal(r.policy.pct, '50')
})

test('集計レポートでない XML は NotAggregate にする', () => {
  assert.throws(() => R.parseReport(X.parse('<html/>')), R.NotAggregate)
  assert.throws(() => R.parseReport(X.parse('<feedback><record/></feedback>')), R.NotAggregate)
})

test('通数が読めない行は飛ばし、その旨を warn に残す', () => {
  const r = rep({ records: [{ ip: '192.0.2.1', count: 'x', dkim: 'pass', spf: 'pass' }, { ip: '192.0.2.2', count: 2, dkim: 'pass', spf: 'pass' }] })
  assert.equal(r.records.length, 1)
  assert.match(r.warn.join(), /1 行飛ばしました/)
})

test('集計: DKIM か SPF のどちらかが合格なら DMARC 合格として数え、送信元を通数の多い順に並べる', () => {
  const a = rep({ id: 'a', records: [
    { ip: '192.0.2.1', count: 90, dkim: 'pass', spf: 'pass' },
    { ip: '198.51.100.7', count: 8, dkim: 'fail', spf: 'fail', authSpf: [['198.51.100.7', 'none']] },
    { ip: '203.0.113.5', count: 2, dkim: 'pass', spf: 'fail' }] })
  const b = rep({ id: 'b', org: 'other.example', begin: D0 + day, records: [{ ip: '192.0.2.1', count: 10, dkim: 'fail', spf: 'pass' }] })
  const s = R.summarize([b, a])
  assert.equal(s.domain, 'example.jp')
  assert.equal(s.total, 110)
  assert.equal(s.pass, 102)
  assert.equal(s.days, 2)
  assert.deepEqual(s.sources.map((x) => x.ip), ['192.0.2.1', '198.51.100.7', '203.0.113.5'])
  const top = s.sources[0]
  assert.equal(top.kind, 'ok')
  assert.deepEqual(top.byDate, [{ date: '2026-12-27', count: 90, pass: 90 }, { date: '2026-12-28', count: 10, pass: 10 }])
  assert.deepEqual(top.byOrg.map((o) => o.org), ['mail.example', 'other.example'])
  assert.equal(s.sources[1].kind, 'none')
  assert.ok(s.sources[1].hints.includes('no-auth'))
  assert.ok(s.sources[2].hints.includes('forward'))
  assert.deepEqual(s.orgs.map((o) => o.org), ['mail.example', 'other.example'])
})

test('集計: 複数のドメインがあれば通数の多いドメインを選び、指定もできる', () => {
  const a = rep({ id: 'a', domain: 'a.example', records: [{ ip: '192.0.2.1', count: 1, dkim: 'pass', spf: 'pass' }] })
  const b = rep({ id: 'b', domain: 'b.example', records: [{ ip: '192.0.2.1', count: 5, dkim: 'pass', spf: 'pass' }] })
  assert.equal(R.summarize([a, b]).domain, 'b.example')
  assert.equal(R.summarize([a, b], 'a.example').total, 1)
  assert.deepEqual(R.summarize([a, b]).domains.map((d) => d.domain), ['b.example', 'a.example'])
})

test('原因の推定: DKIM・SPF は通っても From と合っていなければ、そう示す', () => {
  const s = R.summarize([rep({ records: [{ ip: '192.0.2.9', count: 4, dkim: 'fail', spf: 'fail', authDkim: [['mailer.example.net', 'pass']], authSpf: [['bounce.example.net', 'pass']] }] })])
  assert.deepEqual(s.sources[0].hints.sort(), ['dkim-unaligned', 'spf-unaligned'])
  assert.equal(s.sources[0].kind, 'mis')
})

test('原因の推定: 自分のドメインの DKIM が fail なら署名の壊れを示す', () => {
  const s = R.summarize([rep({ records: [{ ip: '192.0.2.9', count: 1, dkim: 'fail', spf: 'pass', authDkim: [['mail.example.jp', 'fail']] }] })])
  assert.ok(s.sources[0].hints.includes('dkim-broken'))
})

test('組織ドメインの見積もり: 2 段の公開サフィックス（co.jp など）を考える', () => {
  assert.equal(R.orgDomain('mail.news.example.co.jp'), 'example.co.jp')
  assert.equal(R.orgDomain('a.b.example.com'), 'example.com')
  assert.ok(R.aligned('bounce.example.jp', 'example.jp'))
  assert.ok(!R.aligned('example.net', 'example.jp'))
})

const sumOf = (rows, opts = {}) => {
  const reps = []
  for (let k = 0; k < (opts.days || 7); k++) reps.push(rep({ id: 'd' + k, begin: D0 + k * day, p: opts.p || 'none', extraPol: opts.extraPol || '', records: rows }))
  return R.summarize(reps)
}

test('段階の目安: 合格が1通でもある送信元の合格率が 98% 以上なら次へ進める', () => {
  const s = sumOf([{ ip: '192.0.2.1', count: 99, dkim: 'pass', spf: 'pass' }, { ip: '192.0.2.1', count: 1, dkim: 'fail', spf: 'fail' }, { ip: '203.0.113.66', count: 50, dkim: 'fail', spf: 'fail' }])
  assert.equal(s.stage.level, 'go')
  assert.equal(s.stage.next, 'quarantine')
  assert.equal(s.stage.legitRate, 0.99)
  assert.deepEqual(s.stage.unknown, { sources: 1, count: 350 })
  assert.equal(s.stage.few, false)
})

test('段階の目安: From と合っていないだけの送信元（設定不足の送信サービス）は失敗として合格率に入れる', () => {
  const st = sumOf([{ ip: '192.0.2.1', count: 90, dkim: 'pass', spf: 'pass' }, { ip: '198.51.100.25', count: 10, dkim: 'fail', spf: 'fail', authDkim: [['mailer.example.net', 'pass']] }]).stage
  assert.equal(st.legitRate, 0.9)
  assert.equal(st.level, 'wait')
  assert.deepEqual(st.misaligned, { sources: 1, count: 70 })
  assert.deepEqual(st.unknown, { sources: 0, count: 0 })
})

test('段階の目安: 95〜98% はもう少し、95% 未満は待つ、reject で 98% 以上は維持', () => {
  const rows = (ok) => [{ ip: '192.0.2.1', count: ok, dkim: 'pass', spf: 'pass' }, { ip: '192.0.2.1', count: 100 - ok, dkim: 'fail', spf: 'fail' }]
  assert.equal(sumOf(rows(96)).stage.level, 'almost')
  assert.equal(sumOf(rows(90)).stage.level, 'wait')
  assert.equal(sumOf(rows(100), { p: 'quarantine' }).stage.next, 'reject')
  const k = sumOf(rows(100), { p: 'reject' }).stage
  assert.deepEqual([k.level, k.next], ['keep', ''])
})

test('段階の目安: 合格が 1 通もなければ nopass、通数や日数が少なければ few', () => {
  assert.equal(sumOf([{ ip: '192.0.2.1', count: 30, dkim: 'fail', spf: 'fail' }]).stage.level, 'nopass')
  assert.equal(sumOf([{ ip: '192.0.2.1', count: 30, dkim: 'pass', spf: 'pass' }], { days: 2 }).stage.few, true)
  assert.equal(R.summarize([]).stage.level, 'nodata')
})

test('古い形式の pct（100 以外）と t=y を拾う', () => {
  const s = R.summarize([rep({ ns: false, extraPol: '<pct>20</pct>', records: [{ ip: '192.0.2.1', count: 1, dkim: 'pass', spf: 'pass' }] }),
    rep({ id: 'n', extraPol: '<testing>y</testing>', records: [{ ip: '192.0.2.1', count: 1, dkim: 'pass', spf: 'pass' }] })])
  assert.deepEqual(s.pctSeen, ['20'])
  assert.equal(s.testing, true)
  assert.deepEqual([s.oldFormat, s.newFormat], [1, 1])
})

test('文章にすると、推定である旨とドメイン・通数・送信元が入る', () => {
  const t = R.toText(sumOf([{ ip: '192.0.2.1', count: 20, dkim: 'pass', spf: 'pass' }]))
  assert.match(t, /推定/)
  assert.match(t, /example\.jp/)
  assert.match(t, /192\.0\.2\.1 {2}140通/)
})
