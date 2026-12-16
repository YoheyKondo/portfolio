// 棋譜 (assets/kif.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const K = require('../assets/kif.js')
const R = require('../assets/rules.js')

test('マスの名前は筋が全角数字、段が漢数字', () => {
  assert.equal(K.squareName(R.usiToSq('7g')), '７七')
  assert.equal(K.squareName(R.usiToSq('1a')), '１一')
})

test('指し手の表示：同・成・不成・打と、元のマス', () => {
  // 角交換：7六歩 3四歩 2二角成 同銀 4五角打
  const rec = R.replay(['7g7f', '3c3d', '8h2b+', '3a2b', 'B*4e'])
  assert.equal(K.moveLabel(rec, 0), '▲７六歩')
  assert.equal(K.moveLabel(rec, 2), '▲２二角成')
  assert.equal(K.moveLabel(rec, 3), '△同\u3000銀')
  assert.equal(K.moveLabel(rec, 4), '▲４五角打')
  const m = Object.assign({ side: 0 }, rec.moves[2])
  assert.equal(K.moveText(m, -1), '２二角成(88)')
  // 敵陣に入って成らなかった手は「不成」
  const rec2 = R.replay(['7g7f', '3c3d', '8h2b'])
  assert.equal(K.moveLabel(rec2, 2), '▲２二角不成')
})

test('KIF 形式で書き出す：見出し、指し手と消費時間、終局', () => {
  const game = {
    start: new Date(2026, 11, 16, 10, 0, 0),
    end: new Date(2026, 11, 16, 10, 5, 0),
    names: ['ようへい', ''],
    moves: ['7g7f', '3c3d', '8h2b+', '3a2b'],
    spent: [3000, 65000, 1000, 2000],
    result: { reason: 'resign', winner: 1, ply: 4 },
  }
  const text = K.toKif(game, '持ち時間10分・秒読み30秒')
  const lines = text.split('\r\n')
  assert.ok(text.endsWith('\r\n'))
  assert.ok(lines.includes('開始日時：2026/12/16 10:00:00'))
  assert.ok(lines.includes('手合割：平手'))
  assert.ok(lines.includes('先手：ようへい'))
  assert.ok(lines.includes('後手：後手'), '名前がなければ「後手」')
  assert.ok(lines.includes('持ち時間：持ち時間10分・秒読み30秒'))
  assert.ok(lines.includes('手数----指手---------消費時間--'))
  assert.ok(lines.some((l) => /^ {3}1 ７六歩\(77\)/.test(l) && l.endsWith('( 0:03/00:00:03)')))
  assert.ok(lines.some((l) => /^ {3}2 ３四歩\(33\)/.test(l) && l.endsWith('( 1:05/00:01:05)')))
  assert.ok(lines.some((l) => /^ {3}4 同\u3000銀\(31\)/.test(l)))
  assert.ok(lines.includes('   5 投了'))
  assert.ok(lines.includes('まで4手で後手の勝ち'))
})

test('終局の書き方：詰み・千日手・中断', () => {
  const base = { start: new Date(2026, 11, 16), end: null, names: ['', ''], moves: [], spent: [] }
  assert.ok(K.toKif(Object.assign({}, base, { result: { reason: 'mate', winner: 0 } })).includes('   1 詰み'))
  assert.ok(K.toKif(Object.assign({}, base, { result: { reason: 'sennichite', winner: null } })).includes('まで0手で千日手'))
  assert.ok(K.toKif(Object.assign({}, base, { result: { reason: 'abort', winner: null } })).includes('まで0手で中断'))
  for (const reason of Object.keys(K.ENDINGS)) assert.ok(K.ENDINGS[reason].kif && K.ENDINGS[reason].label)
})

test('ファイル名に使えない文字を名前から除く', () => {
  const name = K.fileName({ start: new Date(2026, 11, 16, 9, 5), names: ['a/b:c', ''] })
  assert.equal(name, 'shogi-20261216-0905-abc-後手.kif')
})
