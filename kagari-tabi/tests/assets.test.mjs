// 絵のこまの位置 (assets/sprites.js)・ページの部品・service worker の保存一覧のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const app = new URL('../', import.meta.url)
const require = createRequire(import.meta.url)
const { SPRITE } = require('../assets/sprites.js')
const R = require('../assets/rules.js')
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

// game.js が使う動作
const CLIPS = ['walk', 'run', 'dash', 'jump', 'jab', 'combo', 'kick', 'counter', 'skill', 'hurt', 'down', 'rise', 'win', 'pickup', 'turn', 'crouch', 'low']

test('こまはすべて画像の中に収まり、原点はこまの近くにある', () => {
  const [w, h] = webpSize('assets/chars/hero.webp')
  assert.deepEqual(SPRITE.size, [w, h])
  assert.equal(SPRITE.artH, R.ART_H)
  for (const [x, y, fw, fh, ax, ay] of SPRITE.frames) {
    assert.ok(x >= 0 && y >= 0 && x + fw <= w && y + fh <= h, `こま ${x},${y}`)
    assert.ok(ax > -fw && ax < fw * 2, `原点の x ${ax}`)
    // 跳びのこまは絵の中で体が上がっているので、原点（足もと）がこまの下に出る
    assert.ok(ay > -fh && ay <= fh + SPRITE.artH * 0.4, `原点の y ${ay}`)
  }
})

test('ゲームで使う動作がそろい、どの動作もあるこまを指す', () => {
  for (const name of CLIPS) {
    const c = SPRITE.clips[name]
    assert.ok(c && c.seq.length, name)
    assert.ok(game.includes(`'${name}'`) || Object.values(R.ATTACKS).some((a) => a.clip === name), `${name} を game.js が使っていない`)
    for (const [fi, hold] of c.seq) {
      assert.ok(Number.isInteger(fi) && fi >= 0 && fi < SPRITE.frames.length, `${name} のこま ${fi}`)
      assert.ok(Number.isInteger(hold) && hold >= 1)
    }
    if (c.loop) assert.ok(c.loop[0] <= c.loop[1] && c.loop[1] < c.seq.length, name)
  }
  assert.ok(SPRITE.clips.walk.loop && SPRITE.clips.run.loop, '歩きと走りは繰り返す')
})

test('攻撃の打点・技の発動・拾う・かわすの合図が、素材の動作の中にある', () => {
  for (const a of Object.values(R.ATTACKS)) {
    assert.equal(R.eventTimes(SPRITE.clips[a.clip], 'strike').length, a.hits.length, a.clip)
  }
  assert.equal(R.eventTimes(SPRITE.clips.skill, 'cast').length, 1)
  assert.equal(R.eventTimes(SPRITE.clips.pickup, 'pickup').length, 1)
  assert.equal(R.eventTimes(SPRITE.clips.counter, 'evade').length, 1)
  // 跳ぶ動作は、空中のこま（3〜6）と着地（7〜）がある
  assert.ok(SPRITE.clips.jump.seq.length >= 10)
})

test('移動の絵は 8 列 3 段で、各セルに原点と立ち姿が収まる', () => {
  const { cell, columns, originY, artH } = R.MOTION
  assert.equal(columns, 8)
  assert.deepEqual(webpSize('assets/chars/motion.webp'), [cell * columns, cell * 3])
  assert.ok(originY >= artH && originY < cell)
  assert.ok(game.includes("'assets/chars/motion.webp'"))
})

test('止まっているとき・しゃがみ・しゃがみ攻撃のこまが、素材の動作の中にある', () => {
  // 向き替えの 5 こま目（正面）まで、しゃがみ、しゃがみ攻撃の打点
  assert.ok(SPRITE.clips.turn.seq.length > R.STAND.front)
  assert.equal(SPRITE.clips.crouch.seq.length, 1)
  assert.equal(SPRITE.clips.low.seq.filter((s) => s[2] === 'strike').length, 1)
  for (const name of Object.keys(R.ATTACKS)) assert.ok(SPRITE.clips[R.ATTACKS[name].clip], name)
})

test('足払いは専用の6こまを使い、伸ばした脚に打点を合わせて構えに戻る', () => {
  const { width, height, originX, originY, seq } = R.SWEEP
  assert.deepEqual(webpSize('assets/chars/sweep.webp'), [6 * width, height])
  assert.ok(originX > 0 && originX < width && originY > 0 && originY < height)
  assert.ok(game.includes("'assets/chars/sweep.webp'"))
  const frame = (t) => seq[R.seqIndexAt(R.SWEEP, t)][0]
  assert.deepEqual(seq.map(([i]) => i), [0, 1, 2, 3, 4, 5, 0])
  const windows = R.eventTimes(R.SWEEP, 'strike')
  assert.deepEqual(windows, [{ from: 6, to: 14 }])
  assert.deepEqual(windows, R.eventTimes(SPRITE.clips.low, 'strike'))
  assert.equal(R.clipLength(R.SWEEP), R.clipLength(SPRITE.clips.low))
  assert.equal(frame(5), 2)
  assert.equal(frame(6), 3)
  assert.equal(frame(14), 4)
  assert.equal(frame(16), 5)
  assert.equal(frame(21), 0)
})

test('リンの全動作はモミジと同じこま番号で引け、専用の移動と足払いもそろう', () => {
  const { RIN_FRAMES } = require('../assets/rin.js')
  const [w, h] = webpSize('assets/chars/rin-hero.webp')
  assert.equal(RIN_FRAMES.length, SPRITE.frames.length)
  for (const [sx, sy, fw, fh, ax, ay] of RIN_FRAMES) {
    assert.ok(sx >= 0 && sy >= 0 && fw > 0 && fh > 0 && sx + fw <= w && sy + fh <= h)
    assert.ok(ax > -fw && ax < fw * 2 && ay > -fh && ay <= fh + R.ART_H * 0.4)
  }
  for (const part of ['motion', 'sweep']) {
    assert.deepEqual(webpSize('assets/chars/rin-' + part + '.webp'), webpSize('assets/chars/' + part + '.webp'))
  }
  assert.deepEqual(webpSize('assets/chars/rin-face.webp'), [160, 160])
  webpSize('assets/chars/rin-stand.webp')
})

test('選べる主人公は、選ぶ欄・保存の決まり・絵の座標でそろっている', () => {
  assert.deepEqual([...html.matchAll(/name="hero" value="(\w+)"/g)].map((m) => m[1]), R.HEROES)
  const { HERO_FRAMES } = require('../assets/heroes.js')
  assert.deepEqual(Object.keys(HERO_FRAMES), R.HEROES.slice(2))
  for (const [id, d] of Object.entries(HERO_FRAMES)) {
    const [w, h] = webpSize(`assets/chars/${id}-hero.webp`)
    assert.deepEqual(d.size, [w, h], id)
    assert.equal(d.frames.length, SPRITE.frames.length, id)
    for (const [sx, sy, fw, fh, ax, ay] of d.frames) {
      assert.ok(sx >= 0 && sy >= 0 && fw > 0 && fh > 0 && sx + fw <= w && sy + fh <= h, id)
      assert.ok(ax > -fw && ax < fw * 2 && ay > -fh && ay <= fh + R.ART_H * 0.4, `${id} 原点`)
    }
    // 止まっているときにこちらを向くこまは、向き替えの中にある
    assert.ok(d.front >= 1 && d.front < SPRITE.clips.turn.seq.length, id)
    assert.deepEqual(webpSize(`assets/chars/${id}-face.webp`), [160, 160])
    webpSize(`assets/chars/${id}-stand.webp`)
    assert.ok(sw.includes(`'assets/chars/${id}-hero.webp'`), `${id} を sw.js に`)
  }
})

test('立ち絵と顔の画像がある', () => {
  for (const f of ['stand.webp', 'face.webp']) webpSize('assets/chars/' + f)
  assert.ok(css.includes('url("chars/face.webp")'))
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
