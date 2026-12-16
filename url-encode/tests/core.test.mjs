// URLエンコードの処理 (assets/core.js) のテスト。node --test url-encode/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { domainToUnicode } from 'node:url'

const require = createRequire(import.meta.url)
const E = require('../assets/core.js')

// ASCII の全文字・日本語・絵文字・結合文字・制御文字
const ascii = Array.from({ length: 128 }, (_, i) => String.fromCharCode(i)).join('')
const samples = [ascii, 'こんにちは 世界', '𠮷野家🍣', 'é = é', 'a+b c&d=e/f?g#h', '100% 本気', '']

test('encodeURIComponent と encodeURI の方式は、JavaScript の組み込み関数と同じ結果になる', () => {
  for (const s of samples) {
    assert.equal(E.encode(s, 'component').text, encodeURIComponent(s))
    assert.equal(E.encode(s, 'uri').text, encodeURI(s))
  }
})

test('RFC 3986 の方式は、英数字と - _ . ~ だけを残す（PHP の rawurlencode と同じ）', () => {
  assert.equal(E.encode("!'()*~ -_.", 'rfc3986').text, '%21%27%28%29%2A~%20-_.')
  // php -r 'echo rawurlencode("foo @+%/");' の結果
  assert.equal(E.encode('foo @+%/', 'rfc3986').text, 'foo%20%40%2B%25%2F')
  for (const s of samples) {
    const want = encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
    assert.equal(E.encode(s, 'rfc3986').text, want)
  }
})

test('フォーム形式は URLSearchParams と同じく、空白を + にして * - . _ を残す', () => {
  for (const s of samples) {
    const usp = new URLSearchParams([['k', s]]).toString().slice(2)
    assert.equal(E.encode(s, 'form').text, usp, JSON.stringify(s.slice(0, 20)))
  }
})

test('PHP の urlencode の方式は、空白を + にし、* と ~ もエンコードする', () => {
  // php -r 'echo urlencode("Data123!@-_ +");' の結果
  assert.equal(E.encode('Data123!@-_ +', 'php').text, 'Data123%21%40-_+%2B')
  assert.equal(E.encode('* ~', 'php').text, '%2A+%7E')
})

test('片割れのサロゲートは、例外ではなく位置つきのエラーにする', () => {
  assert.match(E.encode('ab\uD800c', 'component').error, /3文字目に片割れのサロゲート（U\+D800）/)
  assert.match(E.encode('\uDFFF', 'form').error, /1文字目.*U\+DFFF/)
  assert.equal(E.encode('🍣', 'component').text, '%F0%9F%8D%A3', '対になったサロゲートは 1 文字として扱う')
})

test('方式による違いの表は、書き方が変わる文字だけを出てきた順に並べる', () => {
  const r = E.diffChars('ab c*~')
  assert.deepEqual(r.rows.map((x) => x.ch), ['（空白）', '*', '~'])
  assert.deepEqual(r.rows[0].encs, ['%20', '%20', '%20', '+', '+'])
  assert.deepEqual(r.rows[1].encs, ['*', '*', '%2A', '*', '%2A'])
  assert.deepEqual(r.rows[2].encs, ['~', '~', '~', '%7E', '%7E'])
  assert.deepEqual(E.diffChars('abc日本').rows, [], '英数字と日本語はどの方式でも同じ')
  assert.equal(E.diffChars(ascii, 5).rows.length, 5)
  assert.ok(E.diffChars(ascii, 5).more > 0)
})

test('正しい入力のデコードは decodeURIComponent と同じになり、+ は選んだときだけ空白にする', () => {
  for (const s of samples) {
    const enc = encodeURIComponent(s)
    assert.equal(E.decode(enc).text, decodeURIComponent(enc))
    assert.deepEqual(E.decode(enc).errors, [])
  }
  assert.equal(E.decode('a+b%2Bc').text, 'a+b+c')
  assert.equal(E.decode('a+b%2Bc', { plus: true }).text, 'a b+c')
  assert.equal(E.decode('%e3%81%82').text, 'あ', '小文字の 16 進数も読む')
})

test('% のあとに 16 進数 2 桁がないところは、そのまま残して位置を返す（PHP の urldecode と同じ結果）', () => {
  // php -r 'echo urldecode("a+b%2Bc%zz%");' の結果は「a b+c%zz%」
  const r = E.decode('a+b%2Bc%zz%', { plus: true })
  assert.equal(r.text, 'a b+c%zz%')
  assert.deepEqual(r.errors.map((e) => e.pos), [8, 11])
  assert.match(r.errors[0].msg, /8文字目の「%zz」/)
  assert.equal(E.decode('%4').text, '%4')
})

test('UTF-8 として正しくないバイト列は、TextDecoder と同じく U+FFFD に置き換えて位置を返す', () => {
  const cases = ['%FF', '%E3%81', '%E3%81a', '%C0%AF', '%ED%A0%80', '%F4%90%80%80', '%82%A0', '%E3%81%82%E3']
  for (const s of cases) {
    const bytes = []
    s.replace(/%([0-9A-F]{2})|(.)/g, (_, h, c) => { bytes.push(h ? parseInt(h, 16) : c.charCodeAt(0)) })
    const r = E.decode(s)
    assert.equal(r.text, new TextDecoder().decode(new Uint8Array(bytes)), s)
    assert.ok(r.errors.length > 0, s)
  }
  assert.match(E.decode('ok%82%A0').errors[0].msg, /3文字目からの「%82」/)
})

test('Punycode のドメイン名を Unicode の形に戻す（Node の domainToUnicode と同じ）', () => {
  for (const host of ['www.xn--bcher-kva.de', 'xn--r8jz45g.xn--zckzah', 'xn--wgv71a119e.jp', 'example.com', 'xn--ls8h.la']) {
    assert.equal(E.hostToUnicode(host), domainToUnicode(host), host)
  }
  assert.equal(E.hostToUnicode('xn--!!!.com'), 'xn--!!!.com', '読めないラベルはそのまま')
})

test('URL をスキーム・ユーザー・ホスト・ポート・パス・クエリ・フラグメントに分ける', () => {
  const r = E.breakdown('https://user:p%40ss@例え.テスト:8443/a/b%20c/%E3%81%82?q=1&q=2&x=a+b%2Bc&flag&=v#top%20x')
  assert.equal(r.scheme, 'https')
  assert.equal(r.username, 'user')
  assert.equal(r.passwordText, 'p@ss')
  assert.equal(r.hostname, 'xn--r8jz45g.xn--zckzah')
  assert.equal(r.hostUnicode, '例え.テスト')
  assert.equal(r.port, '8443')
  assert.deepEqual(r.segments.map((s) => s.text), ['a', 'b c', 'あ'])
  assert.deepEqual(r.query.map((p) => [p.key, p.value, p.nth]), [['q', '1', 1], ['q', '2', 2], ['x', 'a b+c', 1], ['flag', '', 1], ['', 'v', 1]])
  assert.equal(r.query[0].repeated, true)
  assert.equal(r.query[3].hasEq, false)
  assert.equal(r.fragmentText, 'top x')
})

test('クエリの分解は URLSearchParams と同じキーと値を、同じ順で返す', () => {
  for (const q of ['a=1&b=2&a=3', 'x=%E6%9D%B1%E4%BA%AC+%E9%A7%85&y=a%2Bb', '&&k=&=v&k', 'e=%zz&f=%E3%81']) {
    assert.deepEqual(E.parseQuery('?' + q).map((p) => [p.key, p.value]), [...new URLSearchParams(q)], q)
  }
})

test('既定のポートは省かれたことを示し、壊れた URL はエラーにする', () => {
  const r = E.breakdown('HTTPS://Example.COM:443/x/../y')
  assert.equal(r.port, '')
  assert.equal(r.defaultPort, '443')
  assert.equal(r.hostname, 'example.com')
  assert.equal(r.normalized, true)
  assert.deepEqual(r.segments.map((s) => s.raw), ['y'])
  assert.equal(E.breakdown('mailto:a@example.com').segments, null, '区切りのないパス')
  assert.match(E.breakdown('example.com/path').error, /スキームから/)
  assert.match(E.breakdown('').error, /入れて/)
})

test('クエリ文字列を「キー=値」の行から作り、空白の書き方を選べる', () => {
  const lines = 'q=東京 駅\npage=2\n\ntag=a&b=c\nflag'
  assert.equal(E.buildQuery(lines, { space: 'plus' }).text, 'q=%E6%9D%B1%E4%BA%AC+%E9%A7%85&page=2&tag=a%26b%3Dc&flag')
  assert.equal(E.buildQuery(lines, { space: 'pct', question: true }).text, '?q=%E6%9D%B1%E4%BA%AC%20%E9%A7%85&page=2&tag=a%26b%3Dc&flag')
  const pairs = [['q', '東京 駅'], ['a*b', "it's (ok)"], ['', 'x']]
  assert.equal(E.buildQuery(pairs.map((p) => p.join('=')).join('\n')).text, new URLSearchParams(pairs).toString())
  assert.equal(E.buildQuery('').text, '')
  assert.equal(E.buildQuery('', { question: true }).text, '', '空なら ? も付けない')
  assert.match(E.buildQuery('a=\uD800').errors[0], /1行目/)
  assert.match(E.buildQuery('a=1\n'.repeat(E.MAX_LINES + 1)).error, /行が多すぎ/)
})
