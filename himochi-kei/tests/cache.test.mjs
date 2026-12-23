// ヒモチ計の読み取りと計算 (assets/cache.js) のテスト。node --test himochi-kei/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/cache.js')
const S = require('../assets/samples.js')

const lane = (r, id) => r.lanes.find((l) => l.id === id)
const codes = (r) => r.warnings.map((w) => w.code)
const NOW = Date.parse('Tue, 23 Dec 2026 03:00:00 GMT')

test('curl -I の出力から、ステータスとヘッダーを読む（同じ名前は全部残す）', () => {
  const h = C.parseHeaders('HTTP/2 200\r\nCache-Control: max-age=60\r\nSet-Cookie: a=1\r\nset-cookie: b=2\r\n\r\n')
  assert.equal(h.status, 200)
  assert.deepEqual(h.headers['cache-control'], ['max-age=60'])
  assert.deepEqual(h.headers['set-cookie'], ['a=1', 'b=2'])
})

test('curl -v の出力はリクエストの行を飛ばし、リダイレクトがあれば最後の応答を読む', () => {
  const s = S.SAMPLES.find((x) => x.name.startsWith('curl -v'))
  const h = C.parseHeaders(s.text)
  assert.equal(h.status, 200)
  assert.equal(h.responses, 2)
  assert.deepEqual(h.headers['cache-control'], ['max-age=86400'])
  assert.equal(h.headers.host, undefined)
})

test('開発者ツールの「名前」「値」が行を分けた形と、値だけの貼り付けも読める', () => {
  const h = C.parseHeaders('cache-control\npublic, max-age=120\nage\n30')
  assert.deepEqual(h.headers['cache-control'], ['public, max-age=120'])
  assert.deepEqual(h.headers.age, ['30'])
  const v = C.parseHeaders('public, max-age=31536000, immutable')
  assert.equal(v.bareValue, true)
  assert.deepEqual(v.headers['cache-control'], ['public, max-age=31536000, immutable'])
  assert.equal(C.parseHeaders('こんにちは').order.length, 0)
})

test('Cache-Control は引用符の中のカンマで区切らず、書き間違い・重複・読めない秒数を見つける', () => {
  const cc = C.parseCacheControl(['private="set-cookie, x-a", maxage=10', 'max-age=20, max-age=30, s-maxage=abc'])
  assert.deepEqual(cc.privateFields, ['set-cookie', 'x-a'])
  assert.equal(cc.sec('max-age'), 20)
  assert.equal(cc.sec('s-maxage'), 0)
  const types = cc.issues.map((i) => i.type + ':' + i.name)
  assert.ok(types.includes('typo:maxage'))
  assert.ok(types.includes('duplicate:max-age'))
  assert.ok(types.includes('number:s-maxage'))
  assert.equal(C.parseCacheControl(['max-age=99999999999']).sec('max-age'), 2147483648)
})

test('HTTP の日付の3つの形を読み、0 のような値は読めないとする', () => {
  const t = Date.parse('1994-11-06T08:49:37Z')
  assert.equal(C.parseDate('Sun, 06 Nov 1994 08:49:37 GMT'), t)
  assert.equal(C.parseDate('Sunday, 06-Nov-94 08:49:37 GMT'), t)
  assert.equal(C.parseDate('Sun Nov  6 08:49:37 1994'), t)
  assert.equal(C.parseDate('0'), null)
  assert.equal(C.parseDate('-1'), null)
})

test('CDN は s-maxage、ブラウザは max-age を使い、どちらも Age を引いた残りを出す', () => {
  const r = C.analyze(S.SAMPLES[0].text)
  const br = lane(r, 'browser'), cdn = lane(r, 'cdn')
  assert.equal(br.lifetime, 60)
  assert.equal(br.stale, 300)
  assert.equal(br.remaining, 18)
  assert.equal(cdn.lifetime, 600)
  assert.equal(cdn.src, 's-maxage')
  assert.equal(cdn.remaining, 558)
  assert.equal(cdn.after, 'revalidate')
  assert.match(r.headline, /CDNはあと最長 14分18秒/)
})

test('s-maxage と stale-while-revalidate が一緒なら、古い配信を止める実装の帯を3本目に出す', () => {
  const r = C.analyze(S.SAMPLES[0].text)
  const strict = lane(r, 'cdn-strict')
  assert.ok(strict)
  assert.equal(strict.stale, 0)
  assert.equal(strict.staleWhy, 's-maxage')
  assert.ok(codes(r).includes('swr-smaxage'))
  const plain = C.analyze('Cache-Control: max-age=60, stale-while-revalidate=300')
  assert.equal(lane(plain, 'cdn-strict'), undefined)
  assert.equal(lane(plain, 'cdn').stale, 300)
})

test('must-revalidate・proxy-revalidate・no-cache があると古いまま返す時間は 0 になる', () => {
  assert.equal(lane(C.analyze('Cache-Control: max-age=60, must-revalidate, stale-while-revalidate=300'), 'browser').stale, 0)
  const pr = C.analyze('Cache-Control: max-age=60, proxy-revalidate, stale-while-revalidate=300')
  assert.equal(lane(pr, 'browser').stale, 300)
  assert.equal(lane(pr, 'cdn').stale, 0)
  const nc = C.analyze('Cache-Control: no-cache, max-age=600, stale-while-revalidate=300')
  assert.equal(lane(nc, 'browser').lifetime, 0)
  assert.equal(lane(nc, 'browser').noCache, true)
  assert.match(nc.headline, /毎回オリジンに確認/)
})

test('public と Set-Cookie、Vary: Cookie を要注意として警告する', () => {
  const r = C.analyze(S.SAMPLES[0].text)
  const bad = r.warnings.filter((w) => w.sev === 'bad').map((w) => w.code)
  assert.ok(bad.includes('cookie-public'))
  assert.ok(bad.includes('vary-cookie'))
  assert.equal(r.warnings[0].sev, 'bad')
  const ok = C.analyze('Cache-Control: private, max-age=60\nSet-Cookie: a=1')
  assert.ok(codes(ok).includes('cookie-private'))
  assert.equal(lane(ok, 'cdn').stored, false)
})

test('no-store はどこにも保存せず、no-cache と一緒なら取り違えを知らせる', () => {
  const r = C.analyze(S.SAMPLES[2].text)
  assert.equal(r.lanes.every((l) => !l.stored), true)
  assert.match(r.headline, /どの層にも保存されません/)
  assert.ok(codes(r).includes('both'))
  assert.ok(codes(r).includes('expires-invalid'))
  assert.deepEqual(C.segments(r.lanes[0], 60), [{ kind: 'nostore', from: 0, to: 60 }])
})

test('指定がなく Last-Modified だけなら、経過の1割を見込みの時間にする', () => {
  const r = C.analyze(S.SAMPLES[3].text)
  const br = lane(r, 'browser')
  assert.equal(br.src, 'heuristic')
  assert.equal(br.lifetime, 30 * 86400 / 10)
  assert.ok(codes(r).includes('heuristic'))
  const s500 = C.analyze('HTTP/1.1 500 Internal Server Error\nDate: Tue, 23 Dec 2026 03:00:00 GMT\nLast-Modified: Sun, 23 Nov 2026 03:00:00 GMT')
  assert.equal(lane(s500, 'browser').lifetime, 0)
})

test('Expires は Date との差で計算し、max-age があれば使わない', () => {
  const e = C.analyze('Date: Tue, 23 Dec 2026 03:00:00 GMT\nExpires: Tue, 23 Dec 2026 04:00:00 GMT')
  assert.equal(lane(e, 'browser').lifetime, 3600)
  assert.equal(lane(e, 'browser').src, 'expires')
  const m = C.analyze('Date: Tue, 23 Dec 2026 03:00:00 GMT\nExpires: Tue, 23 Dec 2026 04:00:00 GMT\nCache-Control: max-age=10')
  assert.equal(lane(m, 'browser').lifetime, 10)
  assert.ok(codes(m).includes('expires-ignored'))
  const nd = C.analyze('Expires: Tue, 23 Dec 2026 03:10:00 GMT', { now: NOW })
  assert.equal(lane(nd, 'browser').lifetime, 600)
  assert.ok(codes(nd).includes('no-date'))
})

test('CDN-Cache-Control は CDN の計算にだけ使う', () => {
  const r = C.analyze(S.SAMPLES[4].text)
  assert.equal(lane(r, 'browser').lifetime, 10)
  assert.equal(lane(r, 'cdn').lifetime, 300)
  assert.equal(lane(r, 'cdn').stale, 60)
  assert.equal(lane(r, 'cdn').remaining, 180)
  assert.ok(codes(r).includes('cdn-cc'))
})

test('キャッシュ層を「なし」にすると、ブラウザの帯だけになる', () => {
  const r = C.analyze(S.SAMPLES[0].text, { layer: 'none' })
  assert.deepEqual(r.lanes.map((l) => l.id), ['browser'])
})

test('種類ごとの注意：HTML の immutable と長い時間、人ごとの API の共有保存', () => {
  const h = C.analyze('Content-Type: text/html\nCache-Control: public, max-age=86400, immutable')
  assert.equal(h.kind, 'html')
  assert.ok(codes(h).includes('html-immutable'))
  assert.ok(codes(h).includes('html-long'))
  const a = C.analyze('Content-Type: application/json\nCache-Control: max-age=60', { kind: 'api-private' })
  assert.ok(codes(a).includes('api-private'))
  const js = C.analyze(S.SAMPLES[1].text, { kind: 'hashed' })
  assert.equal(codes(js).includes('hashed-short'), false)
  assert.ok(codes(js).includes('etag-weak'))
})

test('Vary: *・Pragma だけ・読めない Age・ETag なしを知らせる', () => {
  const r = C.analyze('Cache-Control: max-age=60\nVary: *\nAge: abc')
  assert.ok(codes(r).includes('vary-star'))
  assert.ok(codes(r).includes('age-invalid'))
  assert.ok(codes(r).includes('no-validator'))
  assert.equal(r.age, 0)
  assert.ok(codes(C.analyze('Pragma: no-cache')).includes('pragma'))
})

test('ヘッダーがないときはエラーを返す', () => {
  assert.equal(C.analyze('').ok, false)
  assert.equal(C.analyze('こんにちは').ok, false)
})

test('時間軸の区間は範囲で切り、範囲は全部が収まる長さを選ぶ', () => {
  const l = { stored: true, lifetime: 60, stale: 300, after: 'revalidate' }
  assert.deepEqual(C.segments(l, 900), [
    { kind: 'fresh', from: 0, to: 60 },
    { kind: 'stale', from: 60, to: 360 },
    { kind: 'revalidate', from: 360, to: 900 }
  ])
  assert.deepEqual(C.segments(l, 30), [{ kind: 'fresh', from: 0, to: 30 }])
  assert.equal(C.autoRange([l], 0), 600)
  assert.equal(C.autoRange([{ stored: true, lifetime: 600, stale: 300 }], 42), 1200)
  assert.equal(C.autoRange([{ stored: true, lifetime: 31536000, stale: 0 }], 0), 31536000)
})

test('秒数を日本語の長さにする', () => {
  assert.equal(C.fmtDur(42), '42秒')
  assert.equal(C.fmtDur(858), '14分18秒')
  assert.equal(C.fmtDur(3600), '1時間')
  assert.equal(C.fmtDur(90061), '1日1時間')
  assert.equal(C.fmtDur(31536000), '1年')
  assert.equal(C.fmtDur(-30), '-30秒')
})

test('設定の書き出し：nginx の正規表現は引用符で囲み、Apache はハッシュ付きを後ろに書く', () => {
  const rows = C.resolve({})
  const ng = C.genNginx(rows)
  assert.match(ng, /location ~\* "\\\.\[0-9a-f\]\{8,\}/)
  assert.match(ng, /add_header Cache-Control "public, max-age=31536000, immutable";/)
  const ap = C.genApache(rows)
  assert.ok(ap.indexOf('\\.(m?js|css|woff2?)$') < ap.indexOf('[0-9a-f]{8,}'))
  assert.match(C.genHeaders(rows), /\/assets\/\*\n {2}Cache-Control: public, max-age=31536000, immutable/)
})

test('診断した値を書き出すときは、改行や引用符を取り除いて設定に入れる', () => {
  const rows = C.resolve({ html: 'diagnosed' }, 'max-age=60"; }\nlocation / { return 302')
  const v = rows.find((r) => r.type.id === 'html').value
  assert.doesNotMatch(v, /["\n;{}]/)
  assert.equal(C.sanitizeValue('\n'), 'no-cache')
  assert.equal(rows.find((r) => r.type.id === 'image').value, C.POLICIES.day.value)
})
