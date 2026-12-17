// 文字数カウントの処理 (assets/core.js) のテスト。node --test char-count/tests/ で実行する
// 見えない文字は、ソースに直接書くと見落とすため String.fromCodePoint で作る
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/core.js')
const ch = (...cps) => String.fromCodePoint(...cps)

const FAMILY = ch(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467, 0x200d, 0x1f466)
const THUMB = ch(0x1f44d, 0x1f3fd) // 肌の色つき
const FLAG_JP = ch(0x1f1ef, 0x1f1f5)
const E_ACUTE = 'e' + ch(0x301) // 結合文字
const KIRA = ch(0x20bb7) // 𠮷

test('絵文字（肌の色・ZWJ・国旗）と結合文字は見た目どおり 1 文字と数える', () => {
  for (const [s, g, cp, u16, u8] of [[FAMILY, 1, 7, 11, 25], [THUMB, 1, 2, 4, 8], [FLAG_JP, 1, 2, 4, 8], [E_ACUTE, 1, 2, 2, 3], [KIRA + '野家', 3, 3, 4, 10]]) {
    const r = C.analyze(s)
    assert.deepEqual([r.graphemes, r.codePoints, r.utf16, r.utf8, r.utf16Bytes], [g, cp, u16, u8, u16 * 2], s)
    assert.equal(r.utf8, new TextEncoder().encode(s).length)
  }
})

test('Intl.Segmenter がないときのおおよその区切りも、よくある絵文字と結合文字はまとめる', () => {
  for (const s of [FAMILY, THUMB, FLAG_JP + FLAG_JP, E_ACUTE, 'か' + ch(0x3099), 'ｶ' + ch(0xff9e), 'a\r\nb']) {
    assert.equal(C.analyze(s, { fallback: true }).graphemes, C.analyze(s).graphemes, s)
  }
  assert.equal(C.analyze('a', { fallback: true }).approx, true)
})

test('行・空でない行・改行の種類・段落を数える', () => {
  const r = C.analyze('一行目\r\n二行目\n\n  \n四段落目\r五')
  assert.equal(r.lines, 6)
  assert.equal(r.breaks, 5)
  assert.deepEqual([r.crlf, r.lf, r.cr], [1, 3, 1])
  assert.equal(r.lineEndings.mixed, true)
  assert.equal(r.nonEmptyLines, 4)
  assert.equal(r.paragraphs, 2)
  assert.equal(C.analyze('').lines, 0)
  assert.equal(C.analyze('a\n').lines, 2)
  assert.deepEqual(C.lineEndingPositions('a\r\nb\nc\r\n', 'LF').map((p) => p.line), [2])
})

test('空白・改行を除いた数、半角と全角、単語を数える', () => {
  const r = C.analyze('Hello world\tｶﾀｶﾅ' + ch(0x3000) + '日本語' + ch(0xa0) + 'x\n')
  assert.equal(r.noSpace, 10 + 4 + 3 + 1)
  assert.equal(r.words, 5) // 全角スペースとノーブレークスペースも区切りとして扱う
  // 半角：Hello world（空白込み 11）＋ 半角カナ 4 ＋ x。タブ・改行はどちらにも入れない
  assert.equal(r.half, 11 + 4 + 1)
  assert.equal(r.full, 1 + 3 + 1)
  assert.equal(C.analyze('吾輩は猫である。名前はまだ無い。').words, 1)
})

test('4 バイトの文字・見えない文字・特殊な空白・制御文字を、行と列の位置つきで見つける', () => {
  const text = 'ab' + ch(0x200b) + 'c\n' + ch(0x3000) + THUMB + ch(0xa0) + ch(7) + ch(0xfeff) + ch(0x2003) + ch(0xfffd)
  const r = C.analyze(text)
  const at = (k) => r.issues[k].items.map((x) => [x.line, x.col])
  assert.deepEqual(at('invisible'), [[1, 3], [2, 5]])
  assert.deepEqual(at('ideographic'), [[2, 1]])
  assert.deepEqual(at('astral'), [[2, 2]])
  assert.equal(r.issues.astral.items[0].codes, 'U+1F44D U+1F3FD')
  assert.deepEqual(at('nbsp'), [[2, 3]])
  assert.deepEqual(at('control'), [[2, 4]])
  assert.deepEqual(at('space'), [[2, 6]])
  assert.deepEqual(at('replacement'), [[2, 7]])
  assert.equal(text.slice(r.issues.invisible.items[0].index, r.issues.invisible.items[0].index + 1), ch(0x200b))
})

test('絵文字をつなぐ ZWJ とタブは、気をつけたい文字に入れない', () => {
  const r = C.analyze(FAMILY + '\t' + FAMILY)
  assert.equal(r.issues.invisible.count, 0)
  assert.equal(r.issues.control.count, 0)
  assert.equal(r.issues.astral.count, 2)
  assert.equal(C.analyze('a' + ch(0x200d) + 'b').issues.invisible.count, 1)
})

test('対になっていないサロゲートは壊れた文字として示し、UTF-8 では 3 バイト（U+FFFD）と数える', () => {
  const s = String.fromCharCode(0xd800) + 'x'
  const r = C.analyze(s)
  assert.equal(r.issues.broken.count, 1)
  assert.equal(r.utf8, new TextEncoder().encode(s).length)
  assert.equal(r.utf8, 4)
})

test('上限：残りの数と、超えた位置（見た目の文字の境目）を出す', () => {
  const r = C.analyze('あいう\nえお', { limit: 4, unit: 'grapheme' })
  assert.equal(r.limit.over, true)
  assert.equal(r.limit.total, 6)
  assert.equal(r.limit.remaining, -2)
  assert.deepEqual([r.limit.cut, r.limit.line, r.limit.col], [4, 2, 1])
  const b = C.analyze('ab' + THUMB + 'c', { limit: 5, unit: 'utf8' })
  // 絵文字の途中では切らない：ab（2 バイト）までが内側
  assert.deepEqual([b.limit.cut, b.limit.fitted, b.limit.total], [2, 2, 11])
  const ok = C.analyze('abc', { limit: 10, unit: 'utf16' })
  assert.deepEqual([ok.limit.over, ok.limit.remaining, ok.limit.cut], [false, 7, -1])
  assert.equal(C.analyze(FAMILY, { limit: 7, unit: 'codepoint' }).limit.over, false)
})

test('分けて数えても、まとめて数えたときと同じ結果になる', () => {
  const unit = '吾輩は猫である。' + THUMB + FLAG_JP + E_ACUTE + ch(0x200b) + ' word\r\n\r\n'
  const text = unit.repeat(4000)
  const whole = C.analyze(text, { limit: 12345, unit: 'utf8' })
  const cuts = C.safeCuts(text, 5000)
  assert.ok(cuts.length > 10)
  const c = C.createCounter({ limit: 12345, unit: 'utf8' })
  let pos = 0
  for (const cut of [...cuts, text.length]) { c.feed(text.slice(pos, cut), pos); pos = cut }
  assert.deepEqual(c.result(), whole)
  // 改行のない長い 1 行でも、ASCII やかな漢字のあいだで切る
  assert.ok(C.safeCuts('あ'.repeat(30000), 5000).length > 3)
})

test('上限を超える長さは詳しく数えず、その旨を返す', () => {
  const r = C.analyze('a'.repeat(C.MAX_UNITS + 1))
  assert.equal(r.tooLarge, true)
})
