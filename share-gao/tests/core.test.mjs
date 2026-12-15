// シェアガオの処理 (assets/core.js) のテスト。node --test share-gao/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const G = require('../assets/core.js')

// 文字幅の代わり: 全角は 1 字 = 大きさ、半角は 0.5 倍
const measure = (s, size) => [...s].reduce((w, c) => w + (c.charCodeAt(0) < 0x80 ? size * 0.5 : size), 0)
const wrapAt = (text, chars) => G.wrap(text, chars * 10, (s) => measure(s, 10))

test('句読点・閉じ括弧・小書きの仮名・長音は行頭に来ず、前の行の最後の字と一緒に送られる', () => {
  assert.deepEqual(wrapAt('あいうえお。かきくけ', 5), ['あいうえ', 'お。かきく', 'け'])
  assert.deepEqual(wrapAt('あいうえ」かき', 4), ['あいう', 'え」かき'])
  assert.deepEqual(wrapAt('あいうえっか', 4), ['あいう', 'えっか'])
  assert.deepEqual(wrapAt('あいうえーか', 4), ['あいう', 'えーか'])
  for (const lines of [wrapAt('年末の大掃除を、30分で。終わらせる「段取り」表', 6), wrapAt('ショッピング・ガイド', 3)]) {
    for (const l of lines.slice(1)) assert.ok(!/^[、。」っッーぁ-ぉゃゅょ・]/.test(l), `行頭に禁則文字: ${l}`)
  }
})

test('開き括弧は行末に残らず、次の行へ送られる', () => {
  assert.deepEqual(wrapAt('あいう「えお」', 4), ['あいう', '「えお」'])
})

test('英数字の続きは途中で折らず、1 語で幅を超えるときだけ字ごとに折る', () => {
  assert.deepEqual(wrapAt('今日のGitHub入門', 6), ['今日のGitHub', '入門'])
  assert.deepEqual(wrapAt('今日のGitHub入門', 5), ['今日の', 'GitHub入門'])
  assert.deepEqual(wrapAt('ABCDEFGHIJKLMNOP', 4), ['ABCDEFGH', 'IJKLMNOP'])
  // 空白では空白を落として折る
  assert.deepEqual(wrapAt('Hello World Again', 6), ['Hello World', 'Again'])
  assert.deepEqual(wrapAt('Hello World Again', 4), ['Hello', 'World', 'Again'])
})

test('改行はそのまま行の区切りにし、空の行は残さない', () => {
  assert.deepEqual(wrapAt('あい\nうえ', 10), ['あい', 'うえ'])
  assert.deepEqual(wrapAt('あい\n\n\nうえ\n', 10), ['あい', 'うえ'])
  assert.deepEqual(wrapAt('', 10), [])
})

test('……のような 2 つ続きの記号は分けず、行頭にも置かない', () => {
  assert.deepEqual(G.tokenize('あ……い'), ['あ', '……', 'い'])
  assert.deepEqual(wrapAt('あいう……え', 4), ['あい', 'う……え'])
})

test('収まる中でいちばん大きな文字の大きさを選び、どうしても収まらなければ最後の行を「…」で切る', () => {
  const fit = G.fitText('あいうえおかきくけこ', { maxWidth: 400, maxLines: 2, maxSize: 100, minSize: 40, measure })
  assert.equal(fit.fits, true)
  assert.equal(fit.size, 80) // 5 字 × 80 = 400
  assert.deepEqual(fit.lines, ['あいうえお', 'かきくけこ'])
  const over = G.fitText('あ'.repeat(40), { maxWidth: 400, maxLines: 2, maxSize: 100, minSize: 40, measure })
  assert.equal(over.fits, false)
  assert.equal(over.size, 40)
  assert.equal(over.lines.length, 2)
  assert.ok(over.lines[1].endsWith('…'))
  assert.ok(measure(over.lines[1], 40) <= 400)
})

test('中央寄せはタイトルを正方形の範囲に置き、3 つの形すべてで切れない', () => {
  const lay = G.layout({ title: '年末の大掃除を30分で終わらせる段取り表', label: '暮らし', site: 'くらしの手順メモ', align: 'center', maxSize: 84 }, measure)
  for (const el of lay.elements) {
    assert.ok(el.x >= G.REGIONS.square.x && el.x + el.w <= G.REGIONS.square.x + G.REGIONS.square.w, `${el.kind} が正方形の外`)
  }
  const j = G.judge(lay)
  assert.equal(j.wide.status, 'ok')
  assert.equal(j.square.status, 'ok')
  assert.equal(j.thumb.status, 'ok')
  assert.match(G.describe('square', j), /収まっています/)
})

test('左寄せの長いタイトルは、正方形で左右が切れると判定する', () => {
  const lay = G.layout({ title: 'シェア画像のタイトルが正方形で切れる理由と、切れない作り方の手順', label: '', site: 'メモ', align: 'left', maxSize: 84 }, measure)
  const j = G.judge(lay)
  assert.equal(j.wide.status, 'ok')
  assert.ok(['cut', 'hidden'].includes(j.square.status))
  assert.ok(['cut', 'hidden'].includes(j.thumb.status))
  assert.match(G.describe('square', j), /タイトル.*切れます.*中央寄せ/)
})

test('文字が小さくなりすぎると、小さいサムネイルでは読みにくいと判定する', () => {
  const lay = G.layout({ title: 'あ'.repeat(60), align: 'center', maxSize: 84 }, measure)
  assert.equal(lay.size, 40)
  assert.equal(lay.fits, false)
  const j = G.judge(lay)
  assert.equal(j.square.status, 'ok')
  assert.equal(j.thumb.status, 'small')
  assert.equal(j.thumb.textPx, 7.6) // 40 × 120 / 630
  assert.match(G.describe('thumb', j), /約7.6px/)
})

test('範囲の端との関係を、収まる・端に近い・欠ける・見えないの 4 つに分ける', () => {
  const r = { x: 100, y: 0, w: 200, h: 100 }
  assert.equal(G.placement({ x: 150, y: 20, w: 50, h: 20 }, r), 'ok')
  assert.equal(G.placement({ x: 105, y: 20, w: 50, h: 20 }, r), 'edge')
  assert.equal(G.placement({ x: 90, y: 20, w: 50, h: 20 }, r), 'cut')
  assert.equal(G.placement({ x: 0, y: 20, w: 50, h: 20 }, r), 'hidden')
  assert.equal(G.placement({ x: 150, y: 90, w: 50, h: 20 }, r), 'cut')
})

test('2:1 の枠では上下が 15px ずつ欠ける', () => {
  assert.deepEqual(G.REGIONS.wide21, { x: 0, y: 15, w: 1200, h: 600 })
  assert.equal(G.placement({ x: 10, y: 5, w: 100, h: 30 }, G.REGIONS.wide21), 'cut')
})

test('タイトルが空でも案内の文字で割り付け、壊れない', () => {
  const lay = G.layout({ title: '   ', align: 'nonsense', maxSize: Number.NaN }, measure)
  assert.equal(lay.align, 'center')
  assert.ok(lay.lines.length >= 1)
  assert.ok(lay.size >= 40 && lay.size <= 120)
})

test('コントラスト比を WCAG 2 の式で出し、塗りの上の文字色を選ぶ', () => {
  assert.equal(G.contrast('#000', '#fff'), 21)
  assert.equal(G.contrast('#ffffff', '#ffffff'), 1)
  assert.equal(G.contrast('#767676', '#ffffff'), 4.54)
  assert.equal(G.contrast('red', '#fff'), null)
  assert.equal(G.inkOn('#16235c'), '#ffffff')
  assert.equal(G.inkOn('#f2c94c'), '#111111')
})

test('metaタグは値をエスケープし、画像の大きさと代わりのテキストを入れる', () => {
  const tags = G.metaTags({ title: 'A & B "引用" <tag>', desc: '説明\n改行', pageUrl: 'https://example.org/a?x=1&y=2', imageUrl: '', site: 'サイト' })
  assert.match(tags, /<meta property="og:title" content="A &amp; B &quot;引用&quot; &lt;tag&gt;">/)
  assert.match(tags, /og:description" content="説明 改行"/)
  assert.match(tags, /og:url" content="https:\/\/example.org\/a\?x=1&amp;y=2"/)
  assert.match(tags, /og:image" content="https:\/\/example.com\/share.png"/)
  assert.match(tags, /og:image:width" content="1200"/)
  assert.match(tags, /og:image:height" content="630"/)
  assert.match(tags, /og:image:alt" content="A &amp; B/)
  assert.match(tags, /<meta name="twitter:card" content="summary_large_image">/)
  assert.doesNotMatch(G.metaTags({ title: 't' }), /og:description|og:site_name/)
})

test('保存値の形が違う項目は既定値に戻す', () => {
  assert.deepEqual(G.normalizeState(null), G.DEFAULTS)
  assert.deepEqual(G.normalizeState('壊れた値'), G.DEFAULTS)
  assert.deepEqual(G.normalizeState([1, 2]), G.DEFAULTS)
  const s = G.normalizeState({ title: 123, align: 'right', font: 'comic', maxSize: 999, bg: 'blue', fg: '#ABC', dim: 5, label: 'x'.repeat(100) })
  assert.equal(s.title, G.DEFAULTS.title)
  assert.equal(s.align, 'center')
  assert.equal(s.font, 'murecho')
  assert.equal(s.maxSize, 120)
  assert.equal(s.bg, G.DEFAULTS.bg)
  assert.equal(s.fg, '#aabbcc')
  assert.equal(s.dim, 0.9)
  assert.equal(s.label.length, 40)
})

test('文字数は絵文字や外字も 1 字に数える', () => {
  assert.equal(G.charCount('𠮷野家🍣'), 4)
  assert.equal(G.charCount(undefined), 0)
})
