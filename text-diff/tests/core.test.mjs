// テキスト差分の処理 (assets/core.js) のテスト。node --test text-diff/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const T = require('../assets/core.js')

const body = (u) => u.split('\n').slice(2).join('\n') // 先頭の --- / +++ を除いた部分

// 一致の区切りは変更前から、変化の区切りは変更後から取って、変更後の文章を組み立て直す（差分が正しいことの確かめ）
function rebuild(res) {
  const out = []
  for (const bl of res.blocks) {
    if (bl.eq) out.push(...res.a.lines.slice(bl.a, bl.a + bl.aLen))
    else out.push(...res.b.lines.slice(bl.b, bl.b + bl.bLen))
  }
  return out
}

test('最長共通部分列の長さが、素直な動的計画法と一致する', () => {
  let seed = 3
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  for (let t = 0; t < 300; t++) {
    const a = Array.from({ length: Math.floor(rnd() * 30) }, () => Math.floor(rnd() * 5))
    const b = Array.from({ length: Math.floor(rnd() * 30) }, () => Math.floor(rnd() * 5))
    const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])
    const pairs = T.lcs(a, b)
    assert.equal(pairs.length, dp[a.length][b.length])
    for (let k = 0; k < pairs.length; k++) {
      assert.equal(a[pairs[k][0]], b[pairs[k][1]])
      if (k) assert.ok(pairs[k][0] > pairs[k - 1][0] && pairs[k][1] > pairs[k - 1][1])
    }
    const blocks = T.diffSeq(a, b)
    const same = blocks.filter((x) => x.eq).reduce((n, x) => n + x.aLen, 0)
    assert.equal(same, dp[a.length][b.length], '境界をずらしても一致の数は変わらない')
  }
})

test('行に分けるとき、最後の改行の有無を覚えておく', () => {
  assert.deepEqual(T.splitLines(''), { lines: [], noEol: false })
  assert.deepEqual(T.splitLines('\n'), { lines: [''], noEol: false })
  assert.deepEqual(T.splitLines('a\nb'), { lines: ['a', 'b'], noEol: true })
  assert.deepEqual(T.splitLines('a\r\nb\r\n'), { lines: ['a\r', 'b\r'], noEol: false })
})

test('unified diff は diff -u と同じ形（範囲の書き方・文脈 3 行・塊のまとめ方）', () => {
  const a = Array.from({ length: 20 }, (_, i) => String(i + 1)).join('\n') + '\n'
  const b6 = a.replace('4\n', 'X\n').replace('11\n', 'Y\n') // あいだの同じ行が 6 行 → 1 つの塊
  assert.equal(body(T.unified(T.compare(a, b6))), '@@ -1,14 +1,14 @@\n 1\n 2\n 3\n-4\n+X\n 5\n 6\n 7\n 8\n 9\n 10\n-11\n+Y\n 12\n 13\n 14\n')
  const b7 = a.replace('4\n', 'X\n').replace('12\n', 'Y\n') // 7 行 → 2 つの塊
  assert.equal(body(T.unified(T.compare(a, b7))).match(/^@@.*@@$/gm).join(' '), '@@ -1,7 +1,7 @@ @@ -9,7 +9,7 @@')
  assert.equal(T.unified(T.compare('a\n', 'b\n'), { nameA: 'old.txt', nameB: 'new.txt' }), '--- old.txt\n+++ new.txt\n@@ -1 +1 @@\n-a\n+b\n')
})

test('空の文章・最後に改行がない文章・同じ文章を diff -u と同じに扱う', () => {
  assert.equal(body(T.unified(T.compare('', 'a\nb\n'))), '@@ -0,0 +1,2 @@\n+a\n+b\n')
  assert.equal(body(T.unified(T.compare('a\nb\n', ''))), '@@ -1,2 +0,0 @@\n-a\n-b\n')
  assert.equal(body(T.unified(T.compare('a\nb', 'a\nb\n'))), '@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+b\n')
  assert.equal(body(T.unified(T.compare('x', 'y'))), '@@ -1 +1 @@\n-x\n\\ No newline at end of file\n+y\n\\ No newline at end of file\n')
  assert.equal(T.unified(T.compare('same\nlines', 'same\nlines')), '')
  assert.equal(T.unified(T.compare('', '')), '')
  assert.equal(T.compare('a\n', 'a\n').identical, true)
})

test('同じ行を足したときは、GNU diff と同じく後ろ側を足した行とみなす', () => {
  assert.equal(body(T.unified(T.compare('a\nb\nb\nc\n', 'a\nb\nb\nb\nc\n'))), '@@ -1,4 +1,5 @@\n a\n b\n b\n+b\n c\n')
})

test('空白の量（-b）・大文字小文字（-i）の違いを無視でき、文脈の行は変更前から出す', () => {
  const r = T.compare('Foo  bar\nsame\nx\n', 'foo bar \nsame\ny\n', { ignoreWhitespace: true, ignoreCase: true })
  assert.equal(body(T.unified(r)), '@@ -1,3 +1,3 @@\n Foo  bar\n same\n-x\n+y\n')
  assert.equal(T.compare('a\tb\n', 'a b\n', { ignoreWhitespace: true }).identical, true)
  assert.equal(T.compare('a b\n', 'ab\n', { ignoreWhitespace: true }).identical, false, '空白があるかないかの違いは残る')
  assert.equal(T.compare(' a\n', 'a\n', { ignoreWhitespace: true }).identical, false, '行の頭の空白の有無も残る')
  assert.equal(T.compare('a', 'a\n', { ignoreWhitespace: true }).identical, true, '-b では最後の改行の有無も無視する')
  assert.equal(T.compare('a　\n', 'a\n', { ignoreWhitespace: true }).identical, false, '全角スペースは空白として扱わない')
})

test('空行だけの違い（-B）は数えず、ほかの変化の近くにあるときだけ unified diff に含める', () => {
  assert.equal(T.unified(T.compare('a\n\nb\n', 'a\nb\n', { ignoreBlank: true })), '')
  assert.equal(T.compare('a\n\nb\n', 'a\nb\n', { ignoreBlank: true }).identical, true)
  const a = 'a\n\nb\nc\nd\ne\nf\nline g\nh\n', b = 'a\nb\nc\nd\ne\nf\nline G\nh\n\n'
  const r = T.compare(a, b, { ignoreBlank: true })
  assert.deepEqual(r.stats, { added: 0, removed: 0, changed: 1, ignored: 2 })
  assert.equal(body(T.unified(r)), '@@ -1,9 +1,9 @@\n a\n-\n b\n c\n d\n e\n f\n-line g\n+line G\n h\n+\n')
})

test('数：変わった区切りの中で似ている行どうしを組にして変更とし、余りは追加か削除', () => {
  const r = T.compare('top\nlog.level = info\ncache = on\nend\n', 'top\nserver.tls = on\nlog.level = warn\ncache = off\nend\nextra\n')
  assert.deepEqual(r.stats, { added: 2, removed: 0, changed: 2, ignored: 0 })
  assert.deepEqual(rebuild(r), r.b.lines)
  const rows = T.rows(r)
  assert.deepEqual(rows.map((x) => x.type), ['eq', 'ins', 'chg', 'chg', 'eq', 'ins'])
  assert.deepEqual([rows[2].aNo, rows[2].bNo, rows[1].aNo, rows[1].bNo], [2, 3, undefined, 2], '足した行のあとの行も、似ている行と向かい合う')
  const far = T.compare('alpha beta\n', 'zzzz yyyy\n')
  assert.deepEqual(far.stats, { added: 1, removed: 1, changed: 0, ignored: 0 }, '似ていない行は組にしない')
  assert.deepEqual(T.pairLines(['a1', 'b2'], ['a1x', 'b2x']), [[0, 0], [1, 1]])
  assert.deepEqual(T.pairLines(['same line'], []), [[0, -1]])
})

test('変わった行の中の違う文字を示し、細切れの一致はまとめる', () => {
  const d = T.charDiff('server.port = 8080', 'server.port = 8443')
  assert.deepEqual(d.a, [{ text: 'server.port = 8', changed: false }, { text: '080', changed: true }])
  assert.deepEqual(d.b, [{ text: 'server.port = 8', changed: false }, { text: '443', changed: true }])
  const j = T.charDiff('今日は晴れです', '今日は雨です')
  assert.deepEqual(j.b, [{ text: '今日は', changed: false }, { text: '雨', changed: true }, { text: 'です', changed: false }])
  const e = T.charDiff('a😀b', 'a😁b')
  assert.deepEqual(e.a.map((s) => s.text), ['a', '😀', 'b'], 'サロゲートペアを分けない')
  const far = T.charDiff('abcdefghij', 'zyxwvutsrq')
  assert.equal(far.similar, false)
  assert.deepEqual(far.a, [{ text: 'abcdefghij', changed: true }])
})

test('上限（行数・文字数）を超えるとエラーにして、比べない', () => {
  assert.match(T.compare('x\n'.repeat(T.MAX_LINES + 1), '').error, /変更前の文章の行が多すぎます/)
  assert.match(T.compare('', 'y'.repeat(T.MAX_CHARS + 1)).error, /変更後の文章が長すぎます/)
  assert.equal(T.compare('x\n'.repeat(T.MAX_LINES), '').error, undefined)
})

test('全く違う大きな文章も、すぐに比べられる', () => {
  const a = Array.from({ length: 10000 }, (_, i) => 'a' + i).join('\n')
  const b = Array.from({ length: 10000 }, (_, i) => 'b' + i).join('\n')
  const t0 = Date.now()
  const r = T.compare(a, b)
  assert.equal(r.stats.changed, 10000)
  assert.ok(Date.now() - t0 < 2000)
})
