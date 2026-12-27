// XML の読み取り (assets/xml.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const X = require('../assets/xml.js')

test('要素・属性・文字列を木にし、名前空間の接頭辞を外す', () => {
  const t = X.parse('<?xml version="1.0"?>\n<!-- c --><ns:a xmlns:ns="urn:x" ns:k="v &amp; w"><ns:b>1</ns:b><c/><b>2</b></ns:a>')
  assert.equal(t.n, 'a')
  assert.equal(t.a.k, 'v & w')
  assert.equal(t.a.xmlns, undefined)
  assert.deepEqual(X.kids(t, 'b').map((b) => b.t), ['1', '2'])
  assert.ok(X.kid(t, 'c'))
})

test('既定の名前空間は xmlns として残す', () => {
  assert.equal(X.parse('<feedback xmlns="urn:ietf:params:xml:ns:dmarc-2.0"/>').a.xmlns, 'urn:ietf:params:xml:ns:dmarc-2.0')
})

test('CDATA・文字参照・定義済みの実体を文字に戻す', () => {
  const t = X.parse('<a><![CDATA[<x>]]>&#x41;&#66;&lt;&quot;</a>')
  assert.equal(t.t, '<x>AB<"')
})

test('DOCTYPE で定義した実体は展開しない（膨らませる攻撃を受けない）', () => {
  const t = X.parse('<!DOCTYPE a [<!ENTITY x "xxxxxxxx"><!ENTITY y "&x;&x;&x;">]><a>&y;</a>')
  assert.equal(t.t, '&y;')
})

test('属性値の中の > でタグを終わりと見ない', () => {
  assert.equal(X.parse('<a k="1>2">t</a>').a.k, '1>2')
})

test('txt はパスの文字列を前後の空白を除いて返し、ないときは空文字', () => {
  const t = X.parse('<a><b><c>  x  </c></b></a>')
  assert.equal(X.txt(t, 'b/c'), 'x')
  assert.equal(X.txt(t, 'b/d'), '')
})

test('壊れた XML は行番号つきのエラーにする', () => {
  assert.throws(() => X.parse('<a>\n<b></a>'), (e) => e.line === 2)
  assert.throws(() => X.parse('<a>'), /閉じていません/)
  assert.throws(() => X.parse('<a/><b/>'), /2つ/)
  assert.throws(() => X.parse('text'), /要素の外/)
})

test('入れ子が深すぎる XML は読まない', () => {
  const deep = '<a>'.repeat(X.MAX_DEPTH + 1) + '</a>'.repeat(X.MAX_DEPTH + 1)
  assert.throws(() => X.parse(deep), /深すぎ/)
})
