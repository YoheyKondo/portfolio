// UNIX時間変換の処理 (assets/core.js) のテスト。node --test unix-time/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const U = require('../assets/core.js')

const show = (input, unit = 'auto', opt = {}) => {
  const p = U.parseEpoch(input, unit)
  assert.ok(!p.error, p.error)
  return { p, r: U.describe(p.ns, { unit: p.unit, ...opt }) }
}

test('桁数で秒・ミリ秒・マイクロ秒・ナノ秒を見分け、境目の値も決まった側に入る', () => {
  assert.equal(U.parseEpoch('1700000000', 'auto').unit, 's')
  assert.equal(U.parseEpoch('99999999999', 'auto').unit, 's')
  assert.equal(U.parseEpoch('100000000000', 'auto').unit, 'ms')
  assert.equal(U.parseEpoch('1700000000123', 'auto').unit, 'ms')
  assert.equal(U.parseEpoch('1700000000123456', 'auto').unit, 'us')
  assert.equal(U.parseEpoch('1700000000123456789', 'auto').unit, 'ns')
  assert.equal(U.parseEpoch('-1700000000123', 'auto').unit, 'ms')
  assert.equal(U.parseEpoch('1700000000', 'ms').unit, 'ms', '単位を選んだら桁数で変えない')
})

test('秒の値を日本時間・UTC・ISO 8601・RFC 2822・HTTP-date にする', () => {
  const { r } = show('1700000000')
  assert.equal(r.utc.iso, '2023-11-14T22:13:20Z')
  assert.equal(r.jst.iso, '2023-11-15T07:13:20+09:00')
  assert.equal(r.jst.text, '2023-11-15 07:13:20')
  assert.equal(r.jst.weekday, '水')
  assert.equal(r.utc.weekday, '火')
  assert.equal(r.jst.rfc2822, 'Wed, 15 Nov 2023 07:13:20 +0900')
  assert.equal(r.httpDate, 'Tue, 14 Nov 2023 22:13:20 GMT')
  assert.equal(r.millis, '1700000000000')
  assert.equal(r.nanos, '1700000000000000000')
})

test('ミリ秒より細かい単位でも、下の桁を丸めずに書く', () => {
  assert.equal(show('1700000000123').r.utc.iso, '2023-11-14T22:13:20.123Z')
  assert.equal(show('1700000000123456').r.utc.iso, '2023-11-14T22:13:20.123456Z')
  const { r } = show('1700000000123456789')
  assert.equal(r.utc.iso, '2023-11-14T22:13:20.123456789Z')
  assert.equal(r.seconds, '1700000000')
  assert.equal(r.millis, '1700000000123')
  assert.equal(r.micros, '1700000000123456')
})

test('1970 年より前の負の値は、切り捨ての向きを誤らずに過去の日時にする', () => {
  assert.equal(show('-1').r.utc.iso, '1969-12-31T23:59:59Z')
  assert.equal(show('-1').r.jst.rfc2822, 'Thu, 01 Jan 1970 08:59:59 +0900')
  const half = show('-1.5', 's').r
  assert.equal(half.utc.iso, '1969-12-31T23:59:58.500Z')
  assert.equal(half.seconds, '-2', '秒は小さいほうへ切り捨てる')
  assert.equal(show('-1', 'ms').r.utc.iso, '1969-12-31T23:59:59.999Z')
  assert.equal(show('-62135596800').r.utc.iso, '0001-01-01T00:00:00Z')
})

test('符号付き 32 ビットの秒の上限と下限（2038年問題）を見分ける', () => {
  assert.equal(U.INT32_MAX, 2147483647)
  const max = show('2147483647').r
  assert.equal(max.utc.iso, '2038-01-19T03:14:07Z')
  assert.equal(max.int32, 'ok')
  assert.equal(show('2147483648').r.int32, 'over')
  const min = show('-2147483648').r
  assert.equal(min.utc.iso, '1901-12-13T20:45:52Z')
  assert.equal(min.int32, 'ok')
  assert.equal(show('-2147483649').r.int32, 'under')
})

test('区切りの , と _ と空白は読み飛ばし、数字でないものと細かすぎる端数はエラーにする', () => {
  assert.equal(U.parseEpoch('1,700,000,000', 'auto').ns, 1700000000000000000n)
  assert.equal(U.parseEpoch(' 1_700_000_000 ', 'auto').ns, 1700000000000000000n)
  assert.match(U.parseEpoch('', 'auto').error, /数字を入れて/)
  assert.match(U.parseEpoch('12a', 'auto').error, /数字だけ/)
  assert.match(U.parseEpoch('1.5', 'ns').error, /細かすぎ/)
  assert.match(U.parseEpoch('1'.repeat(26), 'auto').error, /桁が多すぎ/)
  assert.equal(U.parseEpoch('1.1234567890', 's').ns, 1123456789n, '末尾の 0 は細かさに数えない')
})

test('Date で表せない範囲は、例外ではなくエラーで返す', () => {
  const p = U.parseEpoch('8640000000001', 's')
  assert.match(U.describe(p.ns, { unit: 's' }).error, /範囲を超えて/)
  assert.ok(!U.describe(U.parseEpoch('8640000000000', 's').ns, { unit: 's' }).error)
  assert.equal(show('253402300800', 's').r.utc.iso, '+010000-01-01T00:00:00Z', '1 万年からは 6 桁の年')
  assert.equal(show('253402300800', 's').r.httpDate, null, 'HTTP-date は 4 桁の年でしか書けない')
})

test('選んだ時間帯の時差は夏時間を反映する', () => {
  const winter = show('1704067200', 's', { tz: 'America/New_York' }).r
  assert.equal(winter.zone.iso, '2023-12-31T19:00:00-05:00')
  const summer = show('1719792000', 's', { tz: 'America/New_York' }).r
  assert.equal(summer.zone.iso, '2024-06-30T20:00:00-04:00')
  assert.equal(show('1704067200', 's', { tz: 'Asia/Tokyo' }).r.zone, undefined, '日本時間と UTC は別に出すので重ねない')
})

test('いまからの相対表記を、前と後で書き分ける', () => {
  const now = 1700000000000
  assert.equal(U.relative(now, now), 'いま')
  assert.equal(U.relative(now - 30 * 1000, now), '30 秒前')
  assert.equal(U.relative(now + 5 * 60 * 1000, now), '5 分後')
  assert.equal(U.relative(now - 3 * 3600 * 1000, now), '3 時間前')
  assert.equal(U.relative(now + 2 * 86400 * 1000, now), '2 日後')
  assert.equal(U.relative(now - 400 * 86400 * 1000, now), '約 1 年前')
})

test('時差の書かれた ISO 8601 は、その時差で読む', () => {
  const a = U.parseDateTime('2024-01-02T03:04:05+09:00', 'UTC')
  assert.equal(a.ns, 1704132245000000000n)
  assert.equal(a.explicitOffset, true)
  assert.equal(U.parseDateTime('2024-01-01T18:04:05Z', 'Asia/Tokyo').ns, 1704132245000000000n)
  assert.equal(U.parseDateTime('2024-01-01t18:04:05z', 'Asia/Tokyo').ns, 1704132245000000000n, '小文字の t と z も読む')
  assert.equal(U.parseDateTime('20240102T030405+0900', 'UTC').ns, 1704132245000000000n, '区切りのない基本形式も読む')
  assert.equal(U.parseDateTime('2024-01-01T23:04:05-05', 'UTC').ns, 1704168245000000000n)
  const f = U.parseDateTime('2024-01-01T00:00:00.123456789Z', 'UTC')
  assert.equal(f.ns, 1704067200123456789n)
  assert.equal(U.secondsText(f.ns), '1704067200.123456789')
})

test('時差のない日時は選んだ時間帯で読み、日付だけなら 0 時にする', () => {
  assert.equal(U.parseDateTime('2024-01-02 03:04:05', 'Asia/Tokyo').ns, 1704132245000000000n)
  assert.equal(U.parseDateTime('2024/1/2', 'Asia/Tokyo').ns, 1704121200000000000n)
  assert.equal(U.parseDateTime('2024-01-02', 'UTC').dateOnly, true)
  assert.equal(U.parseDateTime('1969-12-31 23:59:59', 'UTC').ns, -1000000000n)
  assert.equal(U.secondsText(U.parseDateTime('1969-12-31T23:59:59.5Z', 'UTC').ns), '-0.5')
})

test('夏時間でとばされる時刻はエラー、2 回ある時刻は早いほうにして知らせる', () => {
  assert.match(U.parseDateTime('2024-03-10 02:30', 'America/New_York').error, /存在しません/)
  const twice = U.parseDateTime('2024-11-03 01:30', 'America/New_York')
  assert.equal(twice.ns, 1730611800000000000n)
  assert.match(twice.note, /2 回/)
})

test('ない日付・範囲外の時刻・うるう秒・知らない時間帯はエラーにする', () => {
  assert.match(U.parseDateTime('2023-02-29', 'UTC').error, /29日はありません/)
  assert.ok(!U.parseDateTime('2024-02-29', 'UTC').error, 'うるう年の 2 月 29 日は読める')
  assert.match(U.parseDateTime('2024-13-01', 'UTC').error, /月は/)
  assert.match(U.parseDateTime('2024-01-01 24:00', 'UTC').error, /時は/)
  assert.match(U.parseDateTime('2024-01-01 00:00:60', 'UTC').error, /うるう秒/)
  assert.match(U.parseDateTime('2024-01-01T00:00+25:00', 'UTC').error, /時差は/)
  assert.match(U.parseDateTime('2024-01-01', 'Mars/Base').error, /知りません/)
  assert.match(U.parseDateTime('きのう', 'UTC').error, /形が読めません/)
  assert.match(U.parseDateTime('', 'UTC').error, /入れて/)
})

test('まとめて変換は、数と日時の行を混ぜて読み、読めない行もほかの行を止めない', () => {
  const t = U.batch('1700000000\n2024-01-02 03:04:05\nabc\n\n1700000000123\n', { unit: 'auto', tz: 'Asia/Tokyo' })
  assert.equal(t.rows.length, 5)
  assert.deepEqual(t.rows[0], ['1700000000', '秒', '2023-11-15 07:13:20 +09:00', '2023-11-14T22:13:20Z', '1700000000', '1700000000000'])
  assert.equal(t.rows[1][4], '1704132245')
  assert.equal(t.rows[2][1], 'エラー')
  assert.equal(t.rows[4][1], 'ミリ秒')
  assert.equal(t.errors, 1)
  assert.equal(U.toTsv(t).split('\n')[0], '入力\t種類\t日本時間\tUTC（ISO 8601）\t秒\tミリ秒')
  assert.match(U.batch('1\n'.repeat(U.MAX_BATCH_LINES + 1)).error, /行が多すぎ/)
})
