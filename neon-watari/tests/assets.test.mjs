// 絵のこまの位置 (assets/sprites.js)・ページの部品・service worker の保存一覧のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const app = new URL('../', import.meta.url)
const require = createRequire(import.meta.url)
const { SPRITES } = require('../assets/sprites.js')
const { ORDER } = require('../assets/rules.js')
const html = readFileSync(new URL('index.html', app), 'utf8')
const css = readFileSync(new URL('assets/style.css', app), 'utf8')
const sw = readFileSync(new URL('sw.js', app), 'utf8')
const game = readFileSync(new URL('assets/game.js', app), 'utf8')

// WebP（VP8X の形）の幅と高さを読む
function webpSize(path) {
  const b = readFileSync(new URL(path, app))
  assert.equal(b.toString('ascii', 0, 4), 'RIFF')
  assert.equal(b.toString('ascii', 12, 16), 'VP8X', `${path} は透明のある WebP にする`)
  return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)]
}

// game.js の poseOf が返す動き
const POSES = ['idle', 'walk', 'run', 'dash', 'up', 'fall', 'land', 'atk1', 'atk2', 'atk3', 'skill', 'hurt', 'down', 'turn']

test('こまはすべて画像の中に収まり、どのキャラにもゲームで使う動きがある', () => {
  for (const id of ORDER) {
    const s = SPRITES[id]
    assert.ok(s, id)
    const [w, h] = webpSize(`assets/chars/${id}.webp`)
    assert.deepEqual(s.size, [w, h], id)
    for (const [x, y, fw, fh, ax] of s.frames) {
      assert.ok(x >= 0 && y >= 0 && x + fw <= w && y + fh <= h, `${id} のこま ${x},${y}`)
      assert.ok(ax >= 0 && ax <= fw)
    }
    for (const p of POSES) {
      assert.ok(s.poses[p] && s.poses[p].length, `${id} の ${p}`)
      for (const i of s.poses[p]) assert.ok(i >= 0 && i < s.frames.length)
    }
    // 拡大していない（シートの絵を縮めただけ）: 待機のこまは 100 点まで
    assert.ok(s.idleH <= 100 && s.idleH > 60)
  }
  for (const p of POSES) assert.ok(p.startsWith('atk') || game.includes(`'${p}'`), p)
})

test('どのキャラにも、バストアップと表情の画像がある', () => {
  for (const id of ORDER) {
    for (const f of [`${id}-bust.jpg`, `${id}-faces.jpg`]) assert.doesNotThrow(() => readFileSync(new URL('assets/chars/' + f, app)), f)
    assert.ok(css.includes(`url("chars/${id}-faces.jpg")`), id)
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
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', app), 'utf8'))
  for (const icon of manifest.icons) assert.doesNotThrow(() => readFileSync(new URL(icon.src, app)), icon.src)
})

test('game.js が使う id は、どれもページにある', () => {
  for (const m of game.matchAll(/\$\('#([A-Za-z]+)'\)/g)) assert.ok(html.includes(`id="${m[1]}"`), m[1])
  for (const id of ['loading', 'title', 'howto', 'pause', 'clear', 'over', 'ending']) assert.ok(html.includes(`id="${id}"`), id)
})

// hidden 属性は display を指定したクラスに負けるので、そのクラスには [hidden] のときの display:none が要る
test('hidden で隠して出す要素は、クラスに display があっても hidden のときに消える', () => {
  const classes = new Set()
  for (const m of html.matchAll(/<[a-z]+\b[^>]*\bclass="([^"]+)"[^>]*\shidden(?=[\s>])[^>]*>/g)) {
    for (const c of m[1].split(/\s+/)) classes.add(c)
  }
  assert.ok(classes.has('story'))
  for (const c of classes) {
    const setsDisplay = new RegExp('(^|[},\\s])\\.' + c + '\\{[^}]*\\bdisplay:(?!none)', 'm').test(css)
    if (!setsDisplay) continue
    assert.match(css, new RegExp('\\.' + c + '\\[hidden\\][^{]*\\{display:none\\}'), '.' + c + '[hidden]{display:none} がない')
  }
})
