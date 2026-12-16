// 開発小道具の共通部分のテスト。node --test devkit/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rewrite } from '../sync-nav.mjs'

const require = createRequire(import.meta.url)
const TOOLS = require('../tools.js')
const root = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url))

test('一覧のフォルダ名は重複せず、URL に使える形になっている', () => {
  const slugs = TOOLS.map((t) => t.slug)
  assert.equal(new Set(slugs).size, slugs.length)
  for (const t of TOOLS) {
    assert.match(t.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/)
    assert.ok(t.name && t.note, t.slug)
  }
})

test('一覧のツールはすべてフォルダがあり、「ほかの道具」が一覧と一致している', () => {
  for (const t of TOOLS) {
    const file = root(`${t.slug}/index.html`)
    assert.ok(existsSync(file), `${t.slug}/index.html がない`)
    const html = readFileSync(file, 'utf8')
    assert.equal(rewrite(html, t.slug), html, `${t.slug}/index.html の「ほかの道具」が古い（node devkit/sync-nav.mjs で直す）`)
    assert.match(html, /<script src="\.\.\/devkit\/devkit\.js"><\/script>/, `${t.slug} が devkit.js を読んでいない`)
  }
})

test('各ツールは外部への通信の API を使わない', () => {
  for (const t of TOOLS) {
    for (const f of ['assets/core.js', 'assets/app.js']) {
      const file = root(`${t.slug}/${f}`)
      if (!existsSync(file)) continue
      const src = readFileSync(file, 'utf8')
      assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/, `${t.slug}/${f}`)
    }
  }
})
