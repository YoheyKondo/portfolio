// こまの位置 (assets/sprites.js)・ページの部品・service worker の保存一覧のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const app = new URL('../', import.meta.url)
const require = createRequire(import.meta.url)
const { SPRITES } = require('../assets/sprites.js')
const { CHARS, ORDER } = require('../assets/rules.js')
const html = readFileSync(new URL('index.html', app), 'utf8')
const css = readFileSync(new URL('assets/style.css', app), 'utf8')
const sw = readFileSync(new URL('sw.js', app), 'utf8')

// WebP（透明つき = VP8X）の幅と高さを読む
function webpSize(path) {
  const b = readFileSync(new URL(path, app))
  assert.equal(b.toString('ascii', 0, 4), 'RIFF')
  assert.equal(b.toString('ascii', 8, 12), 'WEBP')
  assert.equal(b.toString('ascii', 12, 16), 'VP8X', '透明つきの WebP')
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
}
function jpgSize(path) {
  const b = readFileSync(new URL(path, app))
  let i = 2
  while (i < b.length) {
    const m = b[i + 1]
    const len = b.readUInt16BE(i + 2)
    if (m >= 0xc0 && m <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]
    i += 2 + len
  }
  throw new Error(path)
}

const POSES = ['idle', 'run', 'dash', 'up', 'apex', 'fall', 'land', 'atk1', 'atk2', 'atk3', 'skill', 'hurt', 'down', 'win', 'pick', 'turn']

test('こまはすべて画像の中に収まり、どのキャラにもゲームで使う動きがある', () => {
  assert.deepEqual(Object.keys(SPRITES), ORDER)
  for (const id of ORDER) {
    const s = SPRITES[id]
    const [w, h] = webpSize(`assets/chars/${id}.webp`)
    for (const [x, y, fw, fh, ax, u] of s.frames) {
      assert.ok(x >= 0 && y >= 0 && x + fw <= w && y + fh <= h, `${id} のこま ${x},${y}`)
      assert.ok(ax >= 0 && ax <= fw, `${id} の中心 ${ax}`)
      assert.ok(u >= 60, '立ったときの高さ')
    }
    for (const p of POSES) {
      assert.ok(s.poses[p] && s.poses[p].length, `${id} の ${p}`)
      for (const i of s.poses[p]) assert.ok(Number.isInteger(i) && i >= 0 && i < s.frames.length)
    }
  }
})

test('バストアップの大きさは、画像の大きさと同じ値を書いてある', () => {
  for (const id of ORDER) assert.deepEqual(jpgSize(`assets/chars/${id}-bust.jpg`), SPRITES[id].bust, id)
  for (const id of ORDER) assert.deepEqual(jpgSize(`assets/chars/${id}-faces.jpg`), [192, 112], '表情は 96×112 を 2 つ')
})

test('結果の画面の顔は、6 人とも絵を持つ', () => {
  for (const id of ORDER) assert.ok(css.includes(`[data-char=${id}].res-face{background-image:url("chars/${id}-faces.jpg")}`), id)
  for (const id of ORDER) assert.ok(css.includes(`--c-${id}:${CHARS[id].color}`), `${id} の色を CSS にも書く`)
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
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', app), 'utf8'))
  for (const i of manifest.icons) assert.doesNotThrow(() => readFileSync(new URL(i.src, app)), i.src)
})

// hidden 属性は display を指定したクラスに負けるので、そのクラスには [hidden] のときの display:none が要る（ヨルカケで起きた重なり）
test('hidden で隠して出す要素は、クラスに display があっても hidden のときに消える', () => {
  const classes = new Set()
  for (const m of html.matchAll(/<[a-z]+\b[^>]*\bclass="([^"]+)"[^>]*\shidden(?=[\s>])[^>]*>/g)) {
    for (const c of m[1].split(/\s+/)) classes.add(c)
  }
  assert.ok(classes.has('cutin'))
  for (const c of classes) {
    const setsDisplay = new RegExp('(^|[},\\s])\\.' + c + '\\{[^}]*\\bdisplay:(?!none)', 'm').test(css)
    if (!setsDisplay) continue
    assert.match(css, new RegExp('\\.' + c + '\\[hidden\\][^{]*\\{display:none\\}'), '.' + c + '[hidden]{display:none} がない')
  }
})

test('シートの原寸画像はリポジトリに入れない（切り出した絵だけ）', () => {
  for (const f of readdirSync(new URL('assets/chars/', app))) assert.match(f, /^[a-f](-bust\.jpg|-faces\.jpg|\.webp)$/, f)
})
