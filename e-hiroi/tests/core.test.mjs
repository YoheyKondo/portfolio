import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const E = createRequire(import.meta.url)('../assets/core.js')

test('アメブロの記事の URL は、記事のアドレスに組み直す（クエリ・# は捨てる）', () => {
  const a = E.classifyInput(' https://ameblo.jp/some-blog_1/entry-12876543210.html?frm=theme#cbox ')
  assert.deepEqual(a, { kind: 'ameblo', blogId: 'some-blog_1', entryId: '12876543210', url: 'https://ameblo.jp/some-blog_1/entry-12876543210.html' })
  assert.equal(E.classifyInput('http://s.ameblo.jp/abc/entry-123456.html').url, 'https://ameblo.jp/abc/entry-123456.html')
})

test('記事でないアメブロのページ、ほかのサイト、偽のホストは断る', () => {
  assert.equal(E.classifyInput('https://ameblo.jp/abc/').kind, 'ameblo-not-entry')
  assert.equal(E.classifyInput('https://ameblo.jp/abc/entrylist.html').kind, 'ameblo-not-entry')
  assert.equal(E.classifyInput('https://ameblo.jp/abc/entry-1.html').kind, 'ameblo-not-entry')
  for (const bad of ['https://ameblo.jp.example.com/abc/entry-123456.html', 'https://example.com/ameblo.jp/abc/entry-123456.html',
    'https://user@ameblo.jp/abc/entry-123456.html', 'https://ameblo.jp:8443/abc/entry-123456.html', 'ftp://ameblo.jp/abc/entry-123456.html', 'ameblo.jp/abc'])
    assert.equal(E.classifyInput(bad).kind, 'other', bad)
  assert.equal(E.classifyInput('').kind, 'empty')
  assert.equal(E.classifyInput(null).kind, 'empty')
})

test('Instagram は投稿の URL から公式の埋め込みの URL だけを作る', () => {
  assert.deepEqual(E.classifyInput('https://www.instagram.com/p/AbC_12-xy/?igsh=zz'),
    { kind: 'instagram', type: 'p', code: 'AbC_12-xy', embedUrl: 'https://www.instagram.com/p/AbC_12-xy/embed/' })
  assert.equal(E.classifyInput('https://instagram.com/reel/Zyx987654').embedUrl, 'https://www.instagram.com/reel/Zyx987654/embed/')
  assert.equal(E.classifyInput('https://www.instagram.com/someone/').kind, 'instagram-not-post')
})

test('中継の URL は https だけ（手元の localhost は http も可）で、末尾の / を落とす', () => {
  assert.equal(E.normalizeRelayUrl('https://e-hiroi-relay.example.workers.dev/'), 'https://e-hiroi-relay.example.workers.dev')
  assert.equal(E.normalizeRelayUrl('http://localhost:8787'), 'http://localhost:8787')
  for (const bad of ['http://example.com', 'https://a.example?x=1', 'https://a.example/#x', 'https://u:p@a.example', 'javascript:alert(1)', '', null])
    assert.equal(E.normalizeRelayUrl(bad), null, String(bad))
})

test('壊れた保存値は既定値に戻す', () => {
  assert.deepEqual(E.parseSettings('{"relay":"https://r.example/","key":"0123456789abcdef"}'), { relay: 'https://r.example', key: '0123456789abcdef' })
  for (const bad of [null, '', '{', '[]', '"x"', '{"relay":5,"key":{}}', '{"relay":"http://evil.example"}'])
    assert.deepEqual(E.parseSettings(bad), { relay: '', key: '' }, String(bad))
})

test('中継の答えは形を確かめ、投稿画像の URL だけを残す', () => {
  const ok = E.parseEntryResponse({ blogId: 'abc', entryId: '123456', title: 't', images: [
    'https://stat.ameba.jp/user_images/20240101/10/abc/aa/bb/j/o1.jpg', 'javascript:alert(1)', 'https://evil.example/x.jpg', 5] })
  assert.deepEqual(ok.images, ['https://stat.ameba.jp/user_images/20240101/10/abc/aa/bb/j/o1.jpg'])
  assert.equal(E.parseEntryResponse({ blogId: '../x', entryId: '123456', images: [] }), null)
  assert.equal(E.parseEntryResponse({ blogId: 'abc', entryId: '123456' }), null)
  assert.equal(E.parseEntryResponse(null), null)
})

test('保存するファイル名は ブログID_記事番号_順番.拡張子', () => {
  assert.equal(E.fileName('abc', '123456', 0, 'https://stat.ameba.jp/x/o1.jpeg'), 'abc_123456_01.jpg')
  assert.equal(E.fileName('abc', '123456', 11, 'https://stat.ameba.jp/x/o1.PNG'), 'abc_123456_12.png')
})

test('CRC32 は既知の値と一致する', () => {
  assert.equal(E.crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  assert.equal(E.crc32(new Uint8Array(0)), 0)
})

// ZIP の中身を、仕様どおりに中央ディレクトリから読み戻す
function readZip(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const end = buf.length - 22
  assert.equal(v.getUint32(end, true), 0x06054b50)
  const count = v.getUint16(end + 10, true)
  let p = v.getUint32(end + 16, true)
  const out = []
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50)
    const flags = v.getUint16(p + 8, true)
    const method = v.getUint16(p + 10, true)
    const crc = v.getUint32(p + 16, true)
    const size = v.getUint32(p + 20, true)
    const nameLen = v.getUint16(p + 28, true)
    const local = v.getUint32(p + 42, true)
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen))
    assert.equal(v.getUint32(local, true), 0x04034b50)
    const lname = v.getUint16(local + 26, true)
    const data = buf.subarray(local + 30 + lname, local + 30 + lname + size)
    out.push({ name, flags, method, crc, data })
    p += 46 + nameLen
  }
  return out
}

test('ZIP は無圧縮で、名前（UTF-8）と中身と CRC を読み戻せる', () => {
  const a = new Uint8Array([1, 2, 3, 250])
  const b = new TextEncoder().encode('画像の代わり')
  const zip = E.makeZip([{ name: 'abc_123456_01.jpg', data: a }, { name: 'ふたつめ.png', data: b }], new Date(2026, 11, 24, 10, 30))
  const files = readZip(zip)
  assert.deepEqual(files.map((f) => f.name), ['abc_123456_01.jpg', 'ふたつめ.png'])
  assert.deepEqual([...files[0].data], [...a])
  assert.deepEqual([...files[1].data], [...b])
  for (const f of files) {
    assert.equal(f.method, 0)
    assert.equal(f.flags & 0x0800, 0x0800)
    assert.equal(f.crc, E.crc32(f.data))
  }
  assert.equal(readZip(E.makeZip([])).length, 0)
})
