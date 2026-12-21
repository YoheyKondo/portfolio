// 描いた画像シートから主人公の絵を読む決まり (assets/hero-sheet.js) のテスト。
// 読み込みと画面への描き込みはブラウザで確かめ、ここではシートの大きさの判定・こまの選び方・切り出す場所・描く場所を確かめる
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const HS = require('../assets/hero-sheet.js')
const WD = require('../assets/world.js')

test('シートの名前は、ゲームの 8 人の主人公とそろっている', () => {
  assert.deepEqual([...HS.IDS].sort(), [...WD.HERO_IDS].sort())
})

test('シートは横 480 × 縦 400 とその整数倍だけを使い、ほかの大きさは使わない', () => {
  assert.equal(HS.cellScale(480, 400), 1)
  assert.equal(HS.cellScale(960, 800), 2)
  assert.equal(HS.cellScale(480, 800), 0)
  assert.equal(HS.cellScale(500, 400), 0)
  assert.equal(HS.cellScale(384, 320), 0)
  assert.equal(HS.cellScale(0, 0), 0)
})

test('止まっていれば立ち、歩けば 7 画素ごとに歩き 1〜4 を順に、ダッシュ中はダッシュのこまを使う', () => {
  assert.equal(HS.column({ walk: 0, dash: 0 }), 0)
  assert.deepEqual([1, 7, 14, 21, 28, 35].map((walk) => HS.column({ walk, dash: 0 })), [1, 2, 3, 4, 1, 2])
  assert.equal(HS.column({ walk: 12, dash: 4 }), HS.COLS.indexOf('dash'))
  assert.equal(HS.COLS.length, 6)
})

test('行は上から下・上・左・右向き、列は左から立ち・歩き 4 こま・ダッシュの順に切り出す', () => {
  assert.deepEqual(HS.source('d', 0, 1, false), { x: 0, y: 0, w: 80, h: 100, flip: false })
  assert.deepEqual(HS.source('u', 5, 1, false), { x: 400, y: 100, w: 80, h: 100, flip: false })
  assert.deepEqual(HS.source('l', 2, 1, false), { x: 160, y: 200, w: 80, h: 100, flip: false })
  assert.deepEqual(HS.source('r', 4, 2, false), { x: 640, y: 600, w: 160, h: 200, flip: false })
})

test('左向きの行が空のときは、右向きの行を左右反転して使う', () => {
  assert.deepEqual(HS.source('l', 1, 1, true), { x: 80, y: 300, w: 80, h: 100, flip: true })
  assert.equal(HS.source('r', 1, 1, true).flip, false)
})

test('こまの足もと（y 98）を地面に、体の中心（x 40）を主人公の位置に合わせ、横 20 × 縦 25 で描く', () => {
  const d = HS.dest(100, 57)
  assert.equal(d.w, 20)
  assert.equal(d.h, 25)
  assert.equal(d.x + (HS.CENTER_X / HS.CELL_W) * d.w, 100)
  assert.equal(d.y + (HS.FOOT_Y / HS.CELL_H) * d.h, 57)
})

test('Node ではシートを読まず、どの主人公も今の絵のまま描く', () => {
  HS.load('assets/heroes/')
  for (const id of HS.IDS) {
    assert.equal(HS.has(id), false)
    assert.equal(HS.frame(id, 'd', 0), null)
  }
})
