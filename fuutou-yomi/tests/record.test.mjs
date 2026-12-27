// DMARC・SPF レコードの点検 (assets/record.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/record.js')

const codes = (r) => r.findings.map((f) => f.code).sort()
const lv = (r, code) => (r.findings.find((f) => f.code === code) || {}).lv

test('貼り付けの引用符と「名前 TTL IN TXT」を外し、分かれた文字列をつなげる', () => {
  assert.equal(C.normalizeTxt('_dmarc.example.jp. 300 IN TXT "v=DMARC1; p=none; " "rua=mailto:a@example.jp"'), 'v=DMARC1; p=none; rua=mailto:a@example.jp')
  assert.equal(C.normalizeTxt('  v=spf1 -all  '), 'v=spf1 -all')
})

test('DMARC: 整ったレコードには指摘を出さない', () => {
  const r = C.checkDmarc('v=DMARC1; p=reject; sp=reject; np=reject; rua=mailto:dmarc@example.jp', 'example.jp')
  assert.deepEqual(codes(r), [])
})

test('DMARC: pct・rf・ri と rua のサイズ指定を古い書き方として示し、pct=0 は t=y を案内する', () => {
  const r = C.checkDmarc('v=DMARC1; p=quarantine; pct=0; rf=afrf; ri=86400; rua=mailto:d@example.jp!10m', 'example.jp')
  assert.deepEqual(codes(r), ['np-missing', 'pct', 'rf', 'ri', 'rua-size', 'sp-missing'])
  assert.equal(lv(r, 'pct'), 'm')
  assert.match(r.findings.find((f) => f.code === 'pct').detail, /t=y/)
})

test('DMARC: v=DMARC1 が先頭にない、p が変な値、レコードが 2 つは要修正', () => {
  assert.equal(lv(C.checkDmarc('p=none; v=DMARC1; rua=mailto:a@example.jp'), 'v'), 'h')
  assert.equal(lv(C.checkDmarc('v=dmarc1; p=none; rua=mailto:a@example.jp'), 'v'), 'h')
  assert.equal(lv(C.checkDmarc('v=DMARC1; p=block; rua=mailto:a@example.jp'), 'p-bad'), 'h')
  assert.equal(lv(C.checkDmarc('v=DMARC1; p=none; rua=mailto:a@example.jp\nv=DMARC1; p=reject'), 'multi'), 'h')
})

test('DMARC: p がなくても rua があれば p=none 扱いとして見直し、どちらもなければ要修正', () => {
  assert.equal(lv(C.checkDmarc('v=DMARC1; rua=mailto:a@example.jp'), 'p-missing'), 'm')
  assert.equal(lv(C.checkDmarc('v=DMARC1; adkim=r'), 'p-missing'), 'h')
})

test('DMARC: rua がない・mailto でない・外部ドメインへ送る場合を示す', () => {
  assert.ok(codes(C.checkDmarc('v=DMARC1; p=none')).includes('rua-missing'))
  assert.ok(codes(C.checkDmarc('v=DMARC1; p=none; rua=https://example.jp/r')).includes('rua-scheme'))
  const ext = C.checkDmarc('v=DMARC1; p=none; rua=mailto:x@reports.example.net', 'example.jp')
  assert.match(ext.findings.find((f) => f.code === 'rua-external').detail, /example\.jp\._report\._dmarc\.reports\.example\.net/)
  assert.ok(!codes(C.checkDmarc('v=DMARC1; p=none; rua=mailto:x@mail.example.co.jp', 'example.co.jp')).includes('rua-external'))
})

test('DMARC: t=y・psd=y・strict・ruf・知らないタグ・重複を示す', () => {
  const r = C.checkDmarc('v=DMARC1; p=reject; np=reject; sp=reject; t=y; psd=y; adkim=s; ruf=mailto:f@example.jp; fo=1; foo=bar; p=none; rua=mailto:a@example.jp')
  assert.deepEqual(codes(r), ['adkim-strict', 'dup', 'psd-y', 'ruf', 't-y', 'unknown'])
})

test('DMARC: 何も貼らなければ点検しない', () => {
  assert.equal(C.checkDmarc('  \n').ok, false)
})

test('SPF: DNS を引く書き方を数え、10 を超えると要修正', () => {
  const many = 'v=spf1 ' + Array.from({ length: 11 }, (_, k) => 'include:s' + k + '.example.net').join(' ') + ' -all'
  const r = C.checkSpf(many)
  assert.equal(r.lookups, 11)
  assert.equal(lv(r, 'lookups-over'), 'h')
  const near = C.checkSpf('v=spf1 a mx include:a.example.net include:b.example.net exists:%{i}.example.net include:c.example.net include:d.example.net redirect=_spf.example.net')
  assert.equal(near.lookups, 8)
  assert.ok(codes(near).includes('lookups-near'))
  assert.equal(C.checkSpf('v=spf1 ip4:192.0.2.0/24 ip6:2001:db8::/32 -all').lookups, 0)
})

test('SPF: +all・?all・all なし・all のあとの書き方・ptr・2 つのレコードを示す', () => {
  assert.equal(lv(C.checkSpf('v=spf1 +all'), 'plus-all'), 'h')
  assert.equal(lv(C.checkSpf('v=spf1 ?all'), 'neutral-all'), 'm')
  assert.equal(lv(C.checkSpf('v=spf1 ip4:192.0.2.1'), 'no-all'), 'm')
  assert.ok(codes(C.checkSpf('v=spf1 -all ip4:192.0.2.1')).includes('after-all'))
  assert.equal(lv(C.checkSpf('v=spf1 ptr -all'), 'ptr'), 'm')
  assert.equal(lv(C.checkSpf('v=spf1 -all\nv=spf1 ~all'), 'multi'), 'h')
  assert.deepEqual(codes(C.checkSpf('v=spf1 redirect=_spf.example.net')), [])
})

test('SPF: 読めない書き方と IP の誤りは要修正', () => {
  assert.equal(lv(C.checkSpf('v=spf1 inculde:example.net -all'), 'mech-unknown'), 'h')
  assert.equal(lv(C.checkSpf('v=spf1 ip4:300.1.1.1 -all'), 'ip4'), 'h')
  assert.equal(lv(C.checkSpf('v=spf1 ip6:zz -all'), 'ip6'), 'h')
  assert.equal(lv(C.checkSpf('v=spf1 include: -all'), 'no-domain'), 'h')
})

test('SPF: -all だけの整ったレコードには指摘を出さない', () => {
  assert.deepEqual(codes(C.checkSpf('"v=spf1 include:_spf.example.net " "ip4:192.0.2.0/24 -all"')), [])
})
