// 打つ言葉の表 (assets/words.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const W = require('../assets/words.js')
const K = require('../assets/kana.js')
const R = require('../assets/rules.js')

test('表の言葉はすべてひらがなだけで、打てて、重ならない', () => {
  const all = W.WORDS.concat(W.PHRASES)
  for (const w of all) {
    assert.match(w, /^[\u3041-\u3096ー]+$/, w)
    assert.ok(K.typeable(w), w)
    assert.ok(!/^[んっー]/.test(w), `${w} は「ん」「っ」「ー」で始まらない`)
  }
  assert.equal(new Set(all).size, all.length, '同じ言葉を 2 回入れない')
})

test('どの段にも、打ち始めの文字を散らせるだけの数がある', () => {
  for (const t of [1, 2, 3]) {
    assert.ok(R.POOLS[t].length >= 20, `段 ${t} は ${R.POOLS[t].length} 語`)
    const firsts = new Set(R.POOLS[t].map((w) => K.romajiOf(w)[0]))
    assert.ok(firsts.size >= 8, `段 ${t} の打ち始めは ${firsts.size} 種類`)
  }
  assert.ok(R.POOLS[4].length >= 5)
  for (const p of R.POOLS[4]) assert.ok(R.keysOf(p) >= 15, `ボスの言葉 ${p} は長い`)
})

test('段は打鍵数で決まる', () => {
  assert.equal(R.tierOf('ほし'), 1)
  assert.equal(R.tierOf('ちょうちん'), 2)
  assert.equal(R.tierOf('まよなかのかぜ'), 3)
})
