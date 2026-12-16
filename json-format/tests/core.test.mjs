// JSON整形の処理 (assets/core.js) のテスト。node --test json-format/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const J = require('../assets/core.js')

function err(text) {
  const r = J.parse(text)
  assert.equal(r.ok, false, `誤りとして扱われていない: ${text}`)
  return r.error
}

test('正しい JSON は JSON.stringify と同じ形に整形・圧縮できる', () => {
  const samples = [
    '{"a":1,"b":[true,false,null],"c":{"d":"x\\ny","e":[]},"f":{}}',
    '[1,-2,3.5,1e+21,"\\u0000\\u001f\\"\\\\/","日本語😀"]',
    '"just a string"',
    '  42  ',
    '[[[[]]],{"":{"":null}}]'
  ]
  for (const s of samples) {
    const v = JSON.parse(s)
    assert.equal(J.format(s, { indent: '2' }).output, JSON.stringify(v, null, 2))
    assert.equal(J.format(s, { indent: '4' }).output, JSON.stringify(v, null, 4))
    assert.equal(J.format(s, { indent: 'tab' }).output, JSON.stringify(v, null, '\t'))
    assert.equal(J.format(s, { indent: 'min' }).output, JSON.stringify(v))
  }
})

test('数値は元の表記のまま書き出し、大きな整数も丸めない', () => {
  const r = J.format('{"id":9007199254740993,"x":1.50,"y":-0,"z":1E2}', { indent: 'min' })
  assert.equal(r.output, '{"id":9007199254740993,"x":1.50,"y":-0,"z":1E2}')
})

test('JavaScript で正確に表せない数値には注意を出し、表せる数値には出さない', () => {
  const r = J.parse('[9007199254740993, 1.00000000000000000001, 1e400, 1e-400, 9007199254740992, 0.1, 123456789012345, 1.5e300, -0]')
  assert.equal(r.ok, true)
  assert.deepEqual(r.value.v.map((v) => v.issue), ['inexact', 'inexact', 'overflow', 'underflow', 'unsafe', '', '', '', ''])
  assert.equal(r.warnings.length, 5)
  assert.match(r.warnings[0].message, /9007199254740992 に丸められます/)
  assert.equal(J.numberIssue('9007199254740993').kind, 'inexact')
  assert.equal(J.numberIssue('1.00000000000000000001').kind, 'inexact')
  assert.equal(J.numberIssue('1e400').kind, 'overflow')
  assert.equal(J.numberIssue('1e-400').kind, 'underflow')
  assert.equal(J.numberIssue('9007199254740992').kind, 'unsafe')
  assert.equal(J.numberIssue('9007199254740991'), null)
  assert.equal(J.numberIssue('0.1'), null)
  assert.equal(J.numberIssue('100.000'), null)
  assert.equal(J.numberIssue('1e21'), null)
})

test('誤りは行と文字の位置（1 始まり、サロゲートペアは 1 文字）で示す', () => {
  const e = err('{\n  "a": 1,\n  "b": 2,\n}')
  assert.equal(e.line, 3)
  assert.equal(e.col, 9)
  assert.match(e.message, /余分なカンマ/)
  const e2 = err('{"𠮷": x}')
  assert.equal(e2.line, 1)
  assert.equal(e2.col, 7)
  const e3 = err('[1,\r\n2,\r3 4]')
  assert.equal(e3.line, 3)
  assert.equal(e3.col, 3)
})

test('よくある書き間違いを見分けて、理由を日本語で返す', () => {
  assert.match(err('[1,2,]').message, /余分なカンマ/)
  assert.match(err("{'a':1}").message, /シングルクォート/)
  assert.match(err('["a",\'b\']').message, /シングルクォート/)
  assert.match(err('{"a":1 // memo\n}').message, /コメント/)
  assert.match(err('/* x */ {}').message, /コメント/)
  assert.match(err('{a:1}').message, /ダブルクォートで囲まれていません（a）/)
  assert.match(err('[NaN]').hint, /NaN/)
  assert.match(err('[-Infinity]').message, /-Infinity/)
  assert.match(err('{"a":undefined}').hint, /undefined/)
  assert.match(err('True').hint, /小文字/)
  assert.match(err('"a\nb"').message, /改行がそのまま/)
  assert.match(err('"a\tb"').message, /タブがそのまま/)
  assert.match(err('"a\u0001b"').message, /制御文字 U\+0001/)
  assert.match(err('{"a":1,　"b":2}').message, /全角スペース/)
  assert.match(err('{"a":“x”}').message, /全角のダブルクォート/)
})

test('数値の書き方の誤りを見分ける', () => {
  assert.match(err('012').message, /余分な 0/)
  assert.match(err('0x1F').message, /16 進数/)
  assert.match(err('+1').message, /\+ は付けられません/)
  assert.match(err('.5').message, /小数点の前/)
  assert.match(err('1.').message, /小数点のあと/)
  assert.match(err('1e').message, /指数/)
  assert.match(err('-').message, /「-」のあと/)
})

test('かっこの対応・カンマとコロンの抜け・余分な値を見分ける', () => {
  const e = err('{"a":[1,2}')
  assert.match(e.message, /開いているのは「\[」/)
  const u = err('{"a":{"b":1}')
  assert.match(u.message, /閉じないまま/)
  assert.match(u.hint, /1 行目 1 文字目/)
  assert.match(err('[1 2]').message, /カンマがありません/)
  assert.match(err('{"a" 1}').message, /「:」がありません/)
  assert.match(err('{"a"=1}').message, /「=」/)
  assert.match(err('{"a":1}{"b":2}').message, /余分な文字/)
  assert.match(err('1,2').hint, /\[ \]/)
  assert.match(err('[1]]').message, /多すぎます/)
  assert.match(err('"abc').message, /閉じていません/)
  assert.match(err('"\\x"').message, /\\x/)
  assert.match(err('"\\u12"').message, /16 進数 4 桁/)
  assert.match(err('').message, /空です/)
  assert.match(err('   \n ').message, /空です/)
})

test('先頭の BOM は取り除いて読み、そのことを注意として返す', () => {
  const r = J.parse('﻿{"a":1}')
  assert.equal(r.ok, true)
  assert.equal(r.bom, true)
  assert.equal(r.warnings[0].kind, 'bom')
  const e = err('﻿[1,]')
  assert.equal(e.offset, 3, 'BOM を含めた入力の中の位置を返す')
})

test('重複したキーと、対のないサロゲートには注意を出す', () => {
  const r = J.parse('{"a":1,"b":{"a":2},"a":3}')
  assert.equal(r.ok, true)
  assert.deepEqual(r.warnings.map((w) => w.kind), ['duplicate'])
  assert.equal(r.warnings[0].col, 20)
  const s = J.parse('["\\ud83d\\ude00","\\ud800","\\udc00"]')
  assert.deepEqual(s.warnings.map((w) => w.kind), ['surrogate', 'surrogate'])
})

test('キーの並べ替えは入れ子にも効き、同じキーは元の順を保つ', () => {
  const r = J.format('{"b":1,"a":{"d":1,"c":[{"z":1,"y":2}]},"B":0}', { indent: 'min', sortKeys: true })
  assert.equal(r.output, '{"B":0,"a":{"c":[{"y":2,"z":1}],"d":1},"b":1}')
  const d = J.format('{"k":1,"a":0,"k":2}', { indent: 'min', sortKeys: true })
  assert.equal(d.output, '{"a":0,"k":1,"k":2}')
})

test('ASCII 以外を \\uXXXX にすると、サロゲートペアは 2 つに分けて書く', () => {
  const r = J.format('{"名前":"é😀"}', { indent: 'min', ascii: true })
  assert.equal(r.output, '{"\\u540d\\u524d":"\\u00e9\\ud83d\\ude00"}')
  assert.deepEqual(JSON.parse(r.output), { 名前: 'é😀' })
  assert.equal(J.quote('\ud800x'), '"\\ud800x"', '対のないサロゲートはいつもエスケープする')
})

test('入れ子が深すぎるとエラーにして、例外を投げない', () => {
  const ok = '['.repeat(J.MAX_DEPTH) + ']'.repeat(J.MAX_DEPTH)
  assert.equal(J.parse(ok).ok, true)
  const deep = '['.repeat(J.MAX_DEPTH + 1) + ']'.repeat(J.MAX_DEPTH + 1)
  assert.match(err(deep).message, /深すぎ/)
  assert.match(err('x'.repeat(J.MAX_CHARS + 1)).message, /大きすぎ/)
})

test('文字列のエスケープと元に戻すことができる', () => {
  const text = 'a"b\\c\n\t日本'
  const q = J.escapeText(text)
  assert.equal(q, JSON.stringify(text))
  assert.equal(J.unescapeText(q).value, text)
  assert.equal(J.unescapeText('a\\nb').value, 'a\nb', '囲みのない中身も読む')
  assert.equal(J.unescapeText('  "x"  ').value, 'x')
  const bad = J.unescapeText('a"b')
  assert.equal(bad.ok, false)
  assert.match(bad.error.message, /エスケープされていない "/)
  assert.equal(J.unescapeText('a\\qb').error.col, 2)
  assert.equal(J.unescapeText('1').ok, true, '中身だけの 1 は文字列 "1" として読む')
})

test('UTF-8 のバイト数を数える', () => {
  for (const s of ['', 'abc', 'é', 'あ', '😀', '\ud800']) assert.equal(J.byteLength(s), Buffer.byteLength(s), s)
})

test('誤りの位置の前後を切り出す（長い行は位置のまわりだけ）', () => {
  assert.deepEqual(J.excerpt('{\n"a" 1}', 2, 5), { before: '"a" ', at: '1', after: '}' })
  const long = 'x'.repeat(200) + '!' + 'y'.repeat(200)
  const x = J.excerpt(long, 1, 201)
  assert.equal(x.at, '!')
  assert.ok(x.before.startsWith('…') && x.after.endsWith('…'))
  assert.equal(J.excerpt('[1', 1, 3).at, '')
})
