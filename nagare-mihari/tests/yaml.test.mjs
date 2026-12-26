// ナガレミハリの YAML の読み取り (assets/yaml.js) のテスト。node --test nagare-mihari/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Y = require('../assets/yaml.js')
const js = (text) => {
  const r = Y.parse(text)
  assert.equal(r.ok, true, r.error && r.error.msg)
  return Y.toJS(r.doc)
}
const plain = (v) => JSON.parse(JSON.stringify(v))

test('ブロックのマップとリスト、キーと同じ字下げのリストを読む', () => {
  const v = js('on:\n  push:\n    branches: [main, "release/*"]\njobs:\n  a:\n    steps:\n    - uses: x/y@v1\n    - run: echo hi\n')
  assert.deepEqual(plain(v), { on: { push: { branches: ['main', 'release/*'] } }, jobs: { a: { steps: [{ uses: 'x/y@v1' }, { run: 'echo hi' }] } } })
})

test('| は改行を残し、|- は最後の改行を落とし、> は行を空白でつなぐ', () => {
  assert.equal(js('a: |\n  one\n  two\nb: 1\n').a, 'one\ntwo\n')
  assert.equal(js('a: |-\n  one\n\n  two\n').a, 'one\n\ntwo')
  assert.equal(js('a: >-\n  one\n  two\n\n  three\n').a, 'one two\nthree')
  // 中のコメントのような行も、文字としてそのまま残す
  assert.equal(js('a: |\n  echo 1 # x\n').a, 'echo 1 # x\n')
})

test('引用符・コメント・{ } と [ ] を読み、${{ }} を含む値は引用符なしでもそのまま残す', () => {
  const v = js("a: 'it''s'\nb: \"t\\tab\" # c\nc: ${{ github.ref }}\nd: {x: 1, y: [a, b]}\ne: x # comment\nf: a#b\n")
  assert.deepEqual(plain(v), { a: "it's", b: 't\tab', c: '${{ github.ref }}', d: { x: '1', y: ['a', 'b'] }, e: 'x', f: 'a#b' })
  // 複数行にまたがる [ ]
  assert.deepEqual(plain(js('a: [\n  x,\n  y\n]\n')), { a: ['x', 'y'] })
})

test('アンカーと別名を読み、空の値は null にする', () => {
  const v = js('base: &b\n  runs-on: ubuntu-latest\nother: *b\nempty:\nn: ~\n')
  assert.deepEqual(plain(v), { base: { 'runs-on': 'ubuntu-latest' }, other: { 'runs-on': 'ubuntu-latest' }, empty: null, n: null })
})

test('行番号を残す（キー、リストの - の行、複数行の文字列の中身の行）', () => {
  const r = Y.parse('jobs:\n  a:\n    steps:\n      - name: x\n        run: |\n          echo 1\n          echo 2\n')
  const step = Y.get(Y.get(Y.get(r.doc, 'jobs'), 'a'), 'steps').items[0]
  assert.equal(step.dashLine, 4)
  assert.equal(Y.entry(step, 'run').kLine, 5)
  assert.deepEqual(Y.get(step, 'run').srcLines, [6, 7])
})

test('書き間違いを、日本語の説明と行番号つきで返す', () => {
  assert.deepEqual(Y.parse('a: 1\n  b: 2\n').error, { msg: '字下げがずれています（前の行とそろっていません）', line: 2 })
  assert.equal(Y.parse('a:\n\tb: 1\n').error.msg, '字下げにタブ文字は使えません（空白で字下げしてください）')
  assert.equal(Y.parse('a: "x\nb: 1').error.msg, '引用符が閉じていません')
  assert.equal(Y.parse('a: [1, 2\n').error.msg, '[ ] や { } が閉じていません')
  assert.equal(Y.parse('a: *nope\n').error.msg, '別名 *nope のアンカー（&nope）が見つかりません')
  assert.equal(Y.parse('a: 1\n- b\n').error.line, 2)
  assert.equal(Y.parse('').ok, false)
})

test('同じキーが2回あれば知らせ、後ろの値を使う', () => {
  const r = Y.parse('a: 1\na: 2\n')
  assert.equal(Y.toJS(r.doc).a, '2')
  assert.equal(r.warnings.length, 1)
  assert.equal(r.warnings[0].line, 2)
})

test('長すぎる入力・深すぎる入れ子でも、固まらずにエラーを返す', () => {
  assert.equal(Y.parse('a: ' + 'x'.repeat(Y.MAX_CHARS)).ok, false)
  let deep = ''
  for (let k = 0; k < 200; k++) deep += ' '.repeat(k) + 'k:\n'
  assert.equal(Y.parse(deep).ok, false)
})
