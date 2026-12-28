// ローマ字・かなの打ち方の判定 (assets/kana.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const K = createRequire(import.meta.url)('../assets/kana.js')

// keys を順に打ち、全部受け付けて打ち終わったか
function typeAll(word, keys) {
  const st = K.start(word)
  for (const k of keys) if (!K.feed(st, k)) return `「${k}」で止まった（${st.typed}）`
  return st.done ? 'done' : `打ち終わっていない（${st.typed}）`
}

test('よく使われる打ち方はどれでも打てる', () => {
  for (const [word, ways] of Object.entries({
    'しずく': ['shizuku', 'sizuku', 'cizuku', 'sizuku'],
    'ちず': ['chizu', 'tizu'],
    'つき': ['tsuki', 'tuki'],
    'ふね': ['fune', 'hune'],
    'じかん': ['jikann', 'zikann', 'jikan\''],
    'しゃしん': ['shashinn', 'syasinn', 'sixyasinn'],
    'ちょうちん': ['chouchinn', 'tyoutinn', 'cyoutinn'],
    'こえ': ['koe', 'coe'],
    'ふぁん': ['fann'],
  })) {
    for (const w of ways) assert.equal(typeAll(word, w), 'done', `${word} を ${w}`)
  }
})

test('「っ」は次の子音を重ねても、xtu・ltu でも打てる', () => {
  assert.equal(typeAll('かっぱ', 'kappa'), 'done')
  assert.equal(typeAll('かっぱ', 'kaxtupa'), 'done')
  assert.equal(typeAll('かっぱ', 'kaltsupa'), 'done')
  assert.equal(typeAll('まっちゃ', 'maccha'), 'done')
  assert.equal(typeAll('まっちゃ', 'mattya'), 'done')
  // 母音を重ねることはできない
  assert.notEqual(typeAll('かっぱ', 'kaappa'), 'done')
})

test('「ん」は次が子音なら n 1 つでよく、母音・y・n の前と言葉の終わりは nn が要る', () => {
  assert.equal(typeAll('かんばん', 'kanbann'), 'done')
  assert.equal(typeAll('かんばん', 'kannbann'), 'done')
  assert.notEqual(typeAll('かんばん', 'kanban'), 'done', '終わりの「ん」は n 1 つでは打ち終わらない')
  assert.notEqual(typeAll('ほんや', 'honya'), 'done', 'ny は「にゃ」になるので、ほんや は honnya')
  assert.equal(typeAll('ほんや', 'honnya'), 'done')
  assert.notEqual(typeAll('きんえん', 'kinenn'), 'done')
  assert.equal(typeAll('きんえん', 'kinnenn'), 'done')
})

test('かなでも打てる（フリック入力・日本語入力の変換前のかな）。打ち方を途中で混ぜることはできない', () => {
  assert.equal(typeAll('きゃく', 'きゃく'), 'done')
  assert.equal(typeAll('かっぱ', 'かっぱ'), 'done')
  assert.equal(typeAll('ともしび', 'ともshiび'), 'done', '単位の切れ目なら混ぜてよい')
  assert.notEqual(typeAll('しずく', 'sいずく'), 'done', '「し」の途中で、かなに替えることはできない')
  assert.equal(typeAll('カガリ', 'kagari'), 'done', 'カタカナはひらがなとして扱う')
})

test('違うキーは受け付けず、状態を変えない', () => {
  const st = K.start('もり')
  assert.equal(K.feed(st, 'x'), false)
  assert.equal(st.typed, '')
  assert.equal(K.feed(st, 'M'), true, '大文字は小文字として扱う')
  assert.equal(st.typed, 'm')
})

test('案内は打った分と残りに分かれ、残りは打ち始めに合う打ち方を出す', () => {
  const st = K.start('しずく')
  assert.deepEqual(K.guide(st), { done: '', rest: 'shizuku' })
  K.feed(st, 's')
  K.feed(st, 'i')
  assert.deepEqual(K.guide(st), { done: 'si', rest: 'zuku' })
  assert.equal(K.expected(st), 'z')
  assert.equal(K.romajiOf('かんばん'), 'kanbann')
  assert.equal(K.romajiOf('ほんや'), 'honnya')
  assert.equal(K.romajiOf('かっぱ'), 'kappa')
})

test('打ち始めの文字は、ローマ字の候補の頭と、かなの 1 文字目', () => {
  assert.deepEqual([...K.firstKeys('しずく')].sort(), ['c', 's', 'し'])
  assert.deepEqual([...K.firstKeys('ちず')].sort(), ['c', 't', 'ち'])
  assert.deepEqual([...K.firstKeys('かっぱ')].sort(), ['c', 'k', 'か'])
})

test('打てない文字を含む言葉は、表に入れられないと分かる', () => {
  assert.equal(K.typeable('ほし'), true)
  assert.equal(K.typeable('星'), false)
  assert.equal(K.typeable(''), false)
})
