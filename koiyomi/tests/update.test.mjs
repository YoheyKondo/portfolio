// 新しい版のお知らせ (assets/update.js) と、版を書いた 2 か所 (version.json・index.html) のテスト。
// 影走り・星屑飛行 (kagebashiri/tests/update.test.mjs など) も同じ中身。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const app = new URL('../', import.meta.url)
const { newerVersion, NOTE_MAX } = createRequire(import.meta.url)('../assets/update.js')
const version = JSON.parse(readFileSync(new URL('version.json', app), 'utf8'))
const html = readFileSync(new URL('index.html', app), 'utf8')

test('サーバーの版がページの版より大きいときだけ、お知らせを出す', () => {
  assert.deepEqual(newerVersion(1, { version: 2, note: '話を足しました' }), { version: 2, note: '話を足しました' })
  assert.equal(newerVersion(2, { version: 2, note: 'x' }), null)
  assert.equal(newerVersion(3, { version: 2, note: 'x' }), null)
})

test('version.json が壊れていても、お知らせを出さずに止まらない', () => {
  for (const data of [null, undefined, 'x', 5, [], {}, { version: '2' }, { version: 1.5 }, { version: NaN }]) {
    assert.equal(newerVersion(1, data), null, JSON.stringify(data))
  }
  assert.equal(newerVersion(NaN, { version: 2 }), null)
})

test('更新内容の一行は前後の空白を除き、長すぎれば切る。なければ空にする', () => {
  assert.equal(newerVersion(1, { version: 2, note: '  直しました \n' }).note, '直しました')
  assert.equal(newerVersion(1, { version: 2, note: 'あ'.repeat(NOTE_MAX + 10) }).note.length, NOTE_MAX)
  assert.equal(newerVersion(1, { version: 2 }).note, '')
  assert.equal(newerVersion(1, { version: 2, note: 3 }).note, '')
})

test('version.json は正の整数の版と、短い更新内容を持つ', () => {
  assert.ok(Number.isInteger(version.version) && version.version >= 1)
  assert.equal(typeof version.note, 'string')
  assert.ok(version.note.length <= NOTE_MAX)
})

test('index.html に書いた版が version.json と同じ (上げ忘れると、新しいページでもお知らせが出続ける)', () => {
  const m = html.match(/<meta name="app-version" content="(\d+)">/)
  assert.ok(m, 'index.html に <meta name="app-version"> がない')
  assert.equal(Number(m[1]), version.version)
})

test('index.html がお知らせの部品と update.js を読み込み、sw.js が update.js を保存する', () => {
  for (const cls of ['upd-msg', 'upd-note', 'upd-go', 'upd-close']) assert.ok(html.includes(`class="${cls}"`), cls)
  assert.ok(html.includes('id="upd"'))
  assert.ok(html.includes('<script src="assets/update.js"></script>'))
  assert.ok(readFileSync(new URL('sw.js', app), 'utf8').includes("'assets/update.js'"))
})
