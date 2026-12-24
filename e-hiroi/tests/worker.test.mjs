import { test } from 'node:test'
import assert from 'node:assert/strict'
import W, { handle, parseEntryUrl, parseImageUrl, extractImages, extractTitle, sliceEntryBody, sameKey, allowedOrigins } from '../worker/index.mjs'

const KEY = '0123456789abcdef-test'
const ENV = { ACCESS_KEY: KEY, ALLOWED_ORIGINS: 'https://yoheykondo.github.io' }
const ORIGIN = 'https://yoheykondo.github.io'
const img = (blog, file, q = '') => `https://stat.ameba.jp/user_images/20240101/10/${blog}/ab/cd/j/${file}.jpg${q}`

function req(path, { origin = ORIGIN, key = KEY, method = 'GET' } = {}) {
  const headers = {}
  if (origin) headers.Origin = origin
  if (key) headers['X-Access-Key'] = key
  return new Request('https://relay.example.workers.dev' + path, { method, headers })
}

// 読み先を記録し、決めた答えを返す偽の fetch
function fakeFetch(answer) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    return answer(url, init)
  }
  fn.calls = calls
  return fn
}

const PAGE = `<!DOCTYPE html><html><head><title>ほかのタイトル</title>
<meta property="og:title" content="冬の旅 &amp; 写真｜abcのブログ"></head><body>
<header><img src="https://stat.ameba.jp/user_images/20240101/10/abc/ab/cd/j/o9999.jpg"></header>
<div class="skin" data-uranus-component="entryBody" id="entryBody">
  <p>本文</p>
  <div><a href="https://stat.ameba.jp/user_images/20240101/10/abc/ab/cd/j/o0800060012345678901.jpg"><img src="${img('abc', 't02200165_0800060012345678901', '?caw=800')}"></a></div>
  <img src="//stat.ameba.jp/user_images/20240101/10/abc/ab/cd/j/o0002.jpg?caw=800">
  <img src="https://stat100.ameba.jp/blog/ucs/img/char/char3/001.png">
  <img data-src="${img('abc', 'o0003')}">
  <img src="${img('other', 'o0004')}">
  <img src="https://evil.example/user_images/20240101/10/abc/ab/cd/j/o5.jpg">
</div>
<aside><img src="${img('abc', 'o7777')}"></aside>
</body></html>`

test('記事の URL は ameblo.jp の記事ページだけを、組み直した形で受け付ける', () => {
  assert.deepEqual(parseEntryUrl('https://ameblo.jp/abc/entry-12345678901.html?x=1#y'),
    { blogId: 'abc', entryId: '12345678901', url: 'https://ameblo.jp/abc/entry-12345678901.html' })
  for (const bad of ['https://ameblo.jp/abc/', 'https://ameblo.jp/abc/entry-123456.html/../../x', 'https://evil.example/abc/entry-123456.html',
    'https://ameblo.jp.evil.example/abc/entry-123456.html', 'https://ameblo.jp:444/abc/entry-123456.html', 'file:///etc/passwd', '', null])
    assert.equal(parseEntryUrl(bad), null, String(bad))
})

test('画像の URL は stat.ameba.jp の投稿画像だけで、小さい版は元の大きさに直す', () => {
  assert.deepEqual(parseImageUrl(img('abc', 't02200165_0800060012345678901', '?caw=800')),
    { blogId: 'abc', url: img('abc', 'o0800060012345678901') })
  assert.equal(parseImageUrl('//stat.ameba.jp/user_images/20240101/10/abc/ab/cd/j/o1.png').url, 'https://stat.ameba.jp/user_images/20240101/10/abc/ab/cd/j/o1.png')
  for (const bad of ['https://stat100.ameba.jp/blog/ucs/img/char/char3/001.png', 'https://stat.ameba.jp/other/x.jpg',
    'https://stat.ameba.jp/user_images/20240101/10/abc/ab/cd/j/o1.svg', 'https://stat.ameba.jp.evil.example/user_images/20240101/10/abc/ab/cd/j/o1.jpg',
    'https://evil.example/?u=https://stat.ameba.jp/user_images/20240101/10/abc/ab/cd/j/o1.jpg', null])
    assert.equal(parseImageUrl(bad), null, String(bad))
})

test('本文の要素だけを切り出す（入れ子の div も数える）', () => {
  const body = sliceEntryBody(PAGE)
  assert.ok(body.startsWith('<div class="skin"'))
  assert.ok(body.trimEnd().endsWith('</div>'))
  assert.ok(!body.includes('o7777') && !body.includes('o9999'))
  assert.equal(sliceEntryBody('<div>本文なし</div>'), null)
})

test('本文の画像を、記事を書いた人のものだけ、出てきた順に重ねず拾う', () => {
  assert.deepEqual(extractImages(PAGE, 'abc'), [
    img('abc', 'o0800060012345678901'),
    'https://stat.ameba.jp/user_images/20240101/10/abc/ab/cd/j/o0002.jpg',
    img('abc', 'o0003'),
  ])
  // 本文の目印がないページでも、記事のブログ ID の画像だけを拾う
  const noBody = `<img src="${img('abc', 'o1')}"><img src="${img('zzz', 'o2')}">`
  assert.deepEqual(extractImages(noBody, 'abc'), [img('abc', 'o1')])
})

test('題名は og:title を優先し、文字参照を戻す', () => {
  assert.equal(extractTitle(PAGE), '冬の旅 & 写真｜abcのブログ')
  assert.equal(extractTitle('<title> a\n b </title>'), 'a b')
  assert.equal(extractTitle(''), '')
})

test('合言葉の比較と、許すページの Origin', () => {
  assert.ok(sameKey('abc', 'abc'))
  assert.ok(!sameKey('abc', 'abd'))
  assert.ok(!sameKey('abc', 'abcd'))
  assert.ok(!sameKey(null, 'abc'))
  assert.deepEqual(allowedOrigins({}), ['https://yoheykondo.github.io'])
  assert.deepEqual(allowedOrigins({ ALLOWED_ORIGINS: 'https://a.example/, http://localhost:8000' }), ['https://a.example', 'http://localhost:8000'])
})

test('許していないページ・Origin なし・合言葉の違い・未設定は、アメブロを読まずに断る', async () => {
  const f = fakeFetch(() => new Response('x'))
  const path = '/entry?url=' + encodeURIComponent('https://ameblo.jp/abc/entry-123456.html')
  assert.equal((await handle(req(path, { origin: 'https://evil.example' }), ENV, f)).status, 403)
  assert.equal((await handle(req(path, { origin: '' }), ENV, f)).status, 403)
  assert.equal((await handle(req(path, { key: 'wrong-key-wrong-key' }), ENV, f)).status, 401)
  assert.equal((await handle(req(path, { key: '' }), ENV, f)).status, 401)
  assert.equal((await handle(req(path), { ALLOWED_ORIGINS: ORIGIN }, f)).status, 500)
  assert.equal((await handle(req(path), { ...ENV, ACCESS_KEY: 'short' }, f)).status, 500)
  assert.equal((await handle(req(path, { method: 'POST' }), ENV, f)).status, 405)
  assert.equal(f.calls.length, 0)
})

test('前もっての確認（OPTIONS）には、許したページにだけ CORS の答えを返す', async () => {
  const res = await handle(req('/entry', { method: 'OPTIONS', key: '' }), ENV, fakeFetch(() => null))
  assert.equal(res.status, 204)
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN)
  assert.match(res.headers.get('Access-Control-Allow-Headers'), /X-Access-Key/)
})

test('記事は組み直した URL の 1 ページだけを、リダイレクトをたどらずに読む', async () => {
  const f = fakeFetch(() => new Response(PAGE, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
  const res = await handle(req('/entry?url=' + encodeURIComponent('https://ameblo.jp/abc/entry-12345678901.html?utm=1')), ENV, f)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN)
  const body = await res.json()
  assert.equal(body.blogId, 'abc')
  assert.equal(body.entryId, '12345678901')
  assert.equal(body.title, '冬の旅 & 写真｜abcのブログ')
  assert.equal(body.images.length, 3)
  assert.equal(f.calls.length, 1)
  assert.equal(f.calls[0].url, 'https://ameblo.jp/abc/entry-12345678901.html')
  assert.equal(f.calls[0].init.redirect, 'manual')
})

test('記事でない URL は読まずに断り、読めなかったときは理由を返す', async () => {
  const f = fakeFetch(() => new Response('', { status: 301, headers: { Location: 'https://evil.example/' } }))
  assert.equal((await handle(req('/entry?url=' + encodeURIComponent('https://evil.example/x')), ENV, f)).status, 400)
  assert.equal(f.calls.length, 0)
  const r = await handle(req('/entry?url=' + encodeURIComponent('https://ameblo.jp/abc/entry-123456.html')), ENV, f)
  assert.equal(r.status, 502)
  assert.match((await r.json()).error, /HTTP 301/)
  const notHtml = fakeFetch(() => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
  assert.equal((await handle(req('/entry?url=' + encodeURIComponent('https://ameblo.jp/abc/entry-123456.html')), ENV, notHtml)).status, 502)
  const boom = fakeFetch(() => { throw new Error('network') })
  assert.equal((await handle(req('/entry?url=' + encodeURIComponent('https://ameblo.jp/abc/entry-123456.html')), ENV, boom)).status, 502)
})

test('画像は投稿画像だけを、写真の形式に限って返す', async () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
  const f = fakeFetch(() => new Response(jpeg, { status: 200, headers: { 'Content-Type': 'image/jpeg' } }))
  const res = await handle(req('/image?u=' + encodeURIComponent(img('abc', 't02200165_0800060012345678901', '?caw=800'))), ENV, f)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('Content-Type'), 'image/jpeg')
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN)
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [...jpeg])
  assert.equal(f.calls[0].url, img('abc', 'o0800060012345678901'))
  assert.equal(f.calls[0].init.redirect, 'manual')
  assert.equal(f.calls[0].init.headers.Referer, 'https://ameblo.jp/abc/')

  const svg = fakeFetch(() => new Response('<svg/>', { status: 200, headers: { 'Content-Type': 'image/svg+xml' } }))
  assert.equal((await handle(req('/image?u=' + encodeURIComponent(img('abc', 'o1'))), ENV, svg)).status, 502)
  const big = fakeFetch(() => new Response('x', { status: 200, headers: { 'Content-Type': 'image/png', 'Content-Length': String(30 * 1024 * 1024) } }))
  assert.equal((await handle(req('/image?u=' + encodeURIComponent(img('abc', 'o1'))), ENV, big)).status, 502)
  const none = fakeFetch(() => new Response('x'))
  assert.equal((await handle(req('/image?u=' + encodeURIComponent('https://evil.example/a.jpg')), ENV, none)).status, 400)
  assert.equal((await handle(req('/nothing'), ENV, none)).status, 404)
  assert.equal(none.calls.length, 0)
})

test('Workers の入口は handle に渡す', () => {
  assert.equal(typeof W.fetch, 'function')
})
