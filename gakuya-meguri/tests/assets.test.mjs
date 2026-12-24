// 絵のこまの位置 (assets/sprites.js)・ページの部品・service worker の保存一覧のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const app = new URL('../', import.meta.url)
const require = createRequire(import.meta.url)
const { SPRITES } = require('../assets/sprites.js')
const { CHARS } = require('../assets/rules.js')
const html = readFileSync(new URL('index.html', app), 'utf8')
const css = readFileSync(new URL('assets/style.css', app), 'utf8')
const sw = readFileSync(new URL('sw.js', app), 'utf8')

// PNG の幅と高さ（IHDR）を読む
function pngSize(path) {
  const b = readFileSync(new URL(path, app))
  return [b.readUInt32BE(16), b.readUInt32BE(20)]
}

test('こまはすべて画像の中に収まり、どのキャラにもゲームで使う動きがある', () => {
  for (const id of Object.keys(CHARS)) {
    const s = SPRITES[id]
    assert.ok(s, id)
    const [w, h] = pngSize(`assets/chars/${id}.png`)
    for (const [x, y, fw, fh] of s.frames) {
      assert.ok(x >= 0 && y >= 0 && x + fw <= w && y + fh <= h, `${id} のこま ${x},${y}`)
    }
    for (const m of ['idle', 'walk', 'run', 'jump', 'attack', 'skill', 'damage', 'down']) {
      assert.ok(s.motions[m] && s.motions[m].length, `${id} の ${m}`)
      for (const i of s.motions[m]) assert.ok(i >= 0 && i < s.frames.length)
    }
  }
})

test('sw.js は assets の中のファイルと絵をすべて保存する', () => {
  const files = [
    ...readdirSync(new URL('assets/', app)).filter((f) => /\.(js|css)$/.test(f)).map((f) => 'assets/' + f),
    ...readdirSync(new URL('assets/chars/', app)).map((f) => 'assets/chars/' + f),
  ]
  for (const f of files) assert.ok(sw.includes(`'${f}'`), f)
})

test('ページが読み込む script と絵は、どれも実在する', () => {
  for (const m of html.matchAll(/(?:src|href)="(assets\/[^"]+|icons\/[^"]+|manifest\.json)"/g)) {
    assert.doesNotThrow(() => readFileSync(new URL(m[1], app)), m[1])
  }
})

// hidden 属性は display を指定したクラスに負けるので、そのクラスには [hidden] のときの display:none が要る（ヨルカケで起きた重なり）
test('hidden で隠して出す要素は、クラスに display があっても hidden のときに消える', () => {
  const classes = new Set()
  for (const m of html.matchAll(/<[a-z]+\b[^>]*\bclass="([^"]+)"[^>]*\shidden(?=[\s>])[^>]*>/g)) {
    for (const c of m[1].split(/\s+/)) classes.add(c)
  }
  assert.ok(classes.has('talk'))
  for (const c of classes) {
    const setsDisplay = new RegExp('(^|[},\\s])\\.' + c + '\\{[^}]*\\bdisplay:(?!none)', 'm').test(css)
    if (!setsDisplay) continue
    assert.match(css, new RegExp('\\.' + c + '\\[hidden\\][^{]*\\{display:none\\}'), '.' + c + '[hidden]{display:none} がない')
  }
})
