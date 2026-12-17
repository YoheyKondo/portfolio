// サブネット計算の処理 (assets/core.js) のテスト。node --test cidr-calc/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/core.js')

const run = (text) => {
  const p = C.parseInput(text)
  assert.ok(!p.error, `${text}: ${p.error}`)
  return C.analyze(p.v, p.addr, p.prefix)
}
const f = (r, x) => C.format(r.v, x)

test('/24 はネットワーク・ブロードキャストを除いた 254 個が使える', () => {
  const r = run('192.168.1.0/24')
  assert.equal(f(r, r.network), '192.168.1.0')
  assert.equal(f(r, r.broadcast), '192.168.1.255')
  assert.equal(f(r, r.firstHost), '192.168.1.1')
  assert.equal(f(r, r.lastHost), '192.168.1.254')
  assert.equal(r.total, 256n)
  assert.equal(r.usable, 254n)
  assert.equal(f(r, r.mask), '255.255.255.0')
  assert.equal(f(r, r.wildcard), '0.0.0.255')
})

test('/31 は RFC 3021 のとおり 2 つともホスト、/32 は 1 つだけ', () => {
  const a = run('10.0.0.0/31')
  assert.equal(a.usable, 2n)
  assert.equal(a.broadcast, null)
  assert.equal(f(a, a.firstHost), '10.0.0.0')
  assert.equal(f(a, a.lastHost), '10.0.0.1')
  const b = run('10.0.0.7/32')
  assert.equal(b.usable, 1n)
  assert.equal(f(b, b.firstHost), '10.0.0.7')
  assert.equal(run('10.0.0.0/30').usable, 2n)
})

test('/0 と 255.255.255.255 でも符号が反転せずに計算できる', () => {
  const r = run('0.0.0.0/0')
  assert.equal(r.total, 4294967296n)
  assert.equal(f(r, r.broadcast), '255.255.255.255')
  assert.equal(f(r, r.mask), '0.0.0.0')
  assert.equal(f(run('255.255.255.255/32'), run('255.255.255.255/32').network), '255.255.255.255')
})

test('アドレスとネットマスク、/ のあとのネットマスク、アドレスだけの形を読める', () => {
  assert.equal(C.parseInput('192.168.1.10 255.255.255.0').prefix, 24)
  assert.equal(C.parseInput('192.168.1.10/255.255.240.0').prefix, 20)
  const bare = C.parseInput('8.8.8.8')
  assert.equal(bare.prefix, 32)
  assert.match(bare.notes[0], /\/32/)
  assert.equal(C.parseInput('2001:db8::1').prefix, 128)
})

test('ワイルドカードマスクは読み替え、1 が続かないネットマスクはエラーにする', () => {
  const w = C.parseInput('10.0.0.0 0.0.0.255')
  assert.equal(w.prefix, 24)
  assert.match(w.notes[0], /ワイルドカード/)
  assert.match(C.parseInput('10.0.0.0 255.0.255.0').error, /続いていません/)
})

test('ネットワークアドレスでない入力に気づき、直した CIDR を示す', () => {
  const r = run('192.168.1.10/24')
  assert.equal(r.hostBitsSet, true)
  assert.equal(r.cidr, '192.168.1.0/24')
  assert.equal(run('192.168.1.0/24').hostBitsSet, false)
})

test('壊れた入力はエラーにして、例外を投げない', () => {
  for (const s of ['1.2.3', '1.2.3.256', '01.2.3.4', '1.2.3.4/33', '1.2.3.4/x', 'abc', '1.2.3.4 5 6', '1..2.3', '2001:db8::/129', '1::2::3', ':::', 'g::', '2001:db8:: ffff::', 'x'.repeat(300)]) {
    const p = C.parseInput(s)
    assert.ok(p.error, s)
  }
  assert.equal(C.parseInput('   ').empty, true)
})

test('種類：RFC 1918・共有アドレス・ループバック・リンクローカル・マルチキャスト・説明書き用を見分ける', () => {
  const kind = (s) => run(s).kind
  assert.equal(kind('10.1.0.0/16').privateUse, true)
  assert.equal(kind('172.31.0.0/16').privateUse, true)
  assert.equal(kind('172.32.0.0/16').privateUse, false)
  assert.equal(kind('192.168.0.0/16').within.rfc, 'RFC 1918')
  assert.equal(kind('100.64.0.0/10').within.kind, 'shared')
  assert.equal(kind('100.64.0.0/10').privateUse, false)
  assert.equal(kind('127.0.0.1').within.kind, 'loopback')
  assert.equal(kind('169.254.1.1').within.kind, 'linklocal')
  assert.equal(kind('224.0.0.5').within.kind, 'multicast')
  assert.match(kind('224.0.0.5').within.label, /ローカルネットワーク制御/)
  assert.equal(kind('203.0.113.0/24').within.kind, 'doc')
  assert.equal(kind('255.255.255.255').within.kind, 'broadcast')
  assert.equal(kind('8.8.8.8').within, null)
  // 範囲が特別な範囲より広いときは、含んでいるものを並べる
  assert.ok(kind('0.0.0.0/0').contains.length > 5)
  // 一部だけ重なる 10.0.0.0/7 は「中に入る」とは言わない
  assert.equal(kind('10.0.0.0/7').within, null)
})

test('AWS VPC：/16〜/28 だけを認め、先頭 4 つと最後の 1 つを予約として除く', () => {
  const r = run('10.0.0.0/24')
  const a = C.aws(4, r.network, 24)
  assert.equal(a.ok, true)
  assert.deepEqual(a.reserved.map((x) => C.formatIPv4(x.addr)), ['10.0.0.0', '10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.255'])
  assert.equal(a.usable, 251n)
  assert.equal(C.formatIPv4(a.firstHost), '10.0.0.4')
  assert.equal(C.formatIPv4(a.lastHost), '10.0.0.254')
  assert.equal(C.aws(4, 0n, 28).usable, 11n)
  assert.equal(C.aws(4, 0n, 29).ok, false)
  assert.equal(C.aws(4, 0n, 15).ok, false)
  assert.equal(C.aws(6, 0n, 64).ok, true)
  assert.equal(C.aws(6, 0n, 62).ok, false)
  assert.equal(C.aws(6, 0n, 40).ok, false)
})

test('分割：N 個は 2 の累乗に切り上げ、/x 指定はその長さで並べ、一覧は上限で打ち切る', () => {
  const r = run('10.0.0.0/16')
  const s = C.split(4, r.network, 16, 'count', 3)
  assert.equal(s.newPrefix, 18)
  assert.equal(s.count, 4n)
  assert.match(s.note, /4 個/)
  assert.deepEqual(s.rows.map((x) => x.cidr), ['10.0.0.0/18', '10.0.64.0/18', '10.0.128.0/18', '10.0.192.0/18'])
  const t = C.split(4, r.network, 16, 'prefix', 28)
  assert.equal(t.count, 4096n)
  assert.equal(t.rows.length, C.MAX_SPLIT_ROWS)
  assert.equal(t.truncated, true)
  assert.ok(C.split(4, r.network, 16, 'prefix', 15).error)
  assert.ok(C.split(4, r.network, 16, 'prefix', 33).error)
  assert.ok(C.split(4, 0n, 31, 'count', 4).error)
  assert.ok(C.split(4, 0n, 8, 'count', 0).error)
  assert.ok(C.split(4, 0n, 8, 'count', 1.5).error)
  const v6 = C.split(6, C.parseIPv6('2001:db8::').value, 32, 'prefix', 64)
  assert.equal(v6.count, 4294967296n)
  assert.equal(v6.rows[1].cidr, '2001:db8:0:1::/64')
})

test('範囲に入るか・2 つの CIDR の重なりを判定する', () => {
  const r = run('10.0.0.0/16')
  assert.equal(C.contains(r, '10.0.255.255').inside, true)
  assert.equal(C.contains(r, '10.1.0.0').inside, false)
  assert.ok(C.contains(r, '2001:db8::1').error)
  assert.equal(C.relation(r, run('10.0.128.0/17')), 'a-contains-b')
  assert.equal(C.relation(run('10.0.128.0/17'), r), 'b-contains-a')
  assert.equal(C.relation(r, run('10.1.0.0/16')), 'disjoint')
  assert.equal(C.relation(r, run('10.0.5.5/16')), 'same')
  assert.equal(C.relation(r, run('::/0')), 'version')
})

test('IPv6 を RFC 5952 の短縮形にし、範囲と数を BigInt で出す', () => {
  const g = (s) => C.formatIPv6(C.parseIPv6(s).value)
  assert.equal(g('2001:0DB8:0000:0000:0000:0000:0002:0001'), '2001:db8::2:1')
  assert.equal(g('2001:db8:0:1:1:1:1:1'), '2001:db8:0:1:1:1:1:1')
  assert.equal(g('2001:db8:0:0:1:0:0:1'), '2001:db8::1:0:0:1')
  assert.equal(g('1:0:0:2:0:0:0:3'), '1:0:0:2::3')
  assert.equal(g('::'), '::')
  assert.equal(g('1:2:3:4:5:6:7::'), '1:2:3:4:5:6:7:0')
  assert.equal(g('::ffff:c000:0201'), '::ffff:192.0.2.1')
  assert.equal(C.explodeIPv6(C.parseIPv6('::1').value), '0000:0000:0000:0000:0000:0000:0000:0001')
  const r = run('2001:db8::/32')
  assert.equal(f(r, r.last), '2001:db8:ffff:ffff:ffff:ffff:ffff:ffff')
  assert.equal(r.total, 2n ** 96n)
  assert.equal(C.groupDigits(r.total), '79,228,162,514,264,337,593,543,950,336')
  assert.equal(run('fe80::1%eth0').kind.within.kind, 'linklocal')
  assert.equal(run('fd12::/16').kind.within.kind, 'ula')
  assert.equal(run('ff02::1').kind.within.kind, 'multicast')
})

test('2 進数の表示は 32 / 128 桁', () => {
  assert.equal(C.bitString(4, C.parseIPv4('192.168.1.1').value), '11000000101010000000000100000001')
  assert.equal(C.bitString(6, 1n).length, 128)
})
