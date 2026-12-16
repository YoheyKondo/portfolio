// こいよみの絵 (assets/art.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const A = require('../assets/art.js')
const C = require('../assets/core.js')
const S = require('../assets/story.js')

// 設計図の木をたどって、[タグ, 属性] を全部返す
function walk(node, out = []) {
  const [tag, attrs, kids] = node
  out.push([tag, attrs])
  for (const k of kids) walk(k, out)
  return out
}
const ALLOWED_TAGS = new Set(['svg', 'path', 'ellipse', 'circle', 'rect'])
const ALLOWED_ATTRS = new Set(['viewBox', 'xmlns', 'aria-hidden', 'focusable', 'd', 'fill', 'fill-opacity', 'stroke', 'stroke-width',
  'stroke-linejoin', 'stroke-linecap', 'opacity', 'cx', 'cy', 'rx', 'ry', 'r', 'x', 'y', 'width', 'height'])

test('三人と主人公を、どの表情でも描ける（使うのは決まったタグと属性だけ）', () => {
  const looks = []
  for (const hair of C.LOOKS.hair) for (const hairColor of C.LOOKS.hairColor) looks.push({ ...C.DEFAULT_LOOK, hair, hairColor })
  for (const skin of C.LOOKS.skin) for (const outfit of C.LOOKS.outfit) looks.push({ ...C.DEFAULT_LOOK, skin, outfit })
  const cases = [...C.CHARS.map((c) => [c, undefined]), ...looks.map((l) => ['me', l])]
  for (const [who, look] of cases) {
    for (const face of A.FACES) {
      for (const crop of [undefined, 'head']) {
        const nodes = walk(A.portrait(who, face, { look, crop }))
        assert.equal(nodes[0][0], 'svg')
        assert.ok(nodes.length > 10, `${who} ${face}`)
        for (const [tag, attrs] of nodes) {
          assert.ok(ALLOWED_TAGS.has(tag), tag)
          for (const [k, v] of Object.entries(attrs)) {
            assert.ok(ALLOWED_ATTRS.has(k), `${who} ${face}: ${k}`)
            assert.ok(typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && v.length > 0, `${who} ${face}: ${k}=${v}`)
            assert.ok(!/[<>"]|javascript:|url\(/i.test(String(v)), `${k}=${v}`)
          }
        }
      }
    }
  }
})

test('表情ごとに絵が変わり、顔だけの切り出しは別の範囲を見せる', () => {
  for (const who of [...C.CHARS, 'me']) {
    const drawn = new Set(A.FACES.map((f) => JSON.stringify(A.portrait(who, f))))
    assert.equal(drawn.size, A.FACES.length, who)
  }
  assert.notEqual(A.portrait('hinata', 'normal')[1].viewBox, A.portrait('hinata', 'normal', { crop: 'head' })[1].viewBox)
})

test('主人公の見た目は、選んだ髪型・色ごとに絵が変わる。知らない値は既定の見た目で描く', () => {
  const base = JSON.stringify(A.portrait('me', 'normal', { look: C.DEFAULT_LOOK }))
  for (const k of Object.keys(C.LOOKS)) {
    for (const v of C.LOOKS[k]) {
      if (v === C.DEFAULT_LOOK[k]) continue
      assert.notEqual(JSON.stringify(A.portrait('me', 'normal', { look: { ...C.DEFAULT_LOOK, [k]: v } })), base, `${k}=${v}`)
    }
  }
  assert.equal(JSON.stringify(A.portrait('me', 'normal', { look: { hair: 'mohawk', skin: '#000' } })), base)
  assert.equal(JSON.stringify(A.portrait('me', 'laugh')), base, '知らない表情はふつうの顔')
})

test('core.js の見た目の選択肢は、art.js がすべて描き分けられる', () => {
  assert.deepEqual(C.LOOKS.hair.slice().sort(), A.HAIR_STYLES.slice().sort())
  assert.deepEqual(C.LOOKS.hairColor.slice().sort(), Object.keys(A.HAIR_COLOR).sort())
  assert.deepEqual(C.LOOKS.skin.slice().sort(), Object.keys(A.SKIN).sort())
  assert.deepEqual(C.LOOKS.outfit.slice().sort(), Object.keys(A.OUTFIT).sort())
  assert.deepEqual(A.DEFAULT_LOOK, C.DEFAULT_LOOK)
})

test('セリフの表情：書いてあればそれ、なければ言葉と返事の選び方から決める', () => {
  assert.equal(A.faceOf({ say: 'こんにちは', face: 'shy' }), 'shy')
  assert.equal(A.faceOf('えっ、いいの!? 行く行く！'), 'surprise')
  assert.equal(A.faceOf('あはは、正直'), 'smile')
  assert.equal(A.faceOf('今日の閉館作業は、ひとりで静かでした'), 'normal')
  assert.equal(A.faceOf('ほんと？', 'shy'), 'shy')
  assert.equal(A.faceOf('……そうだよね', 'sad'), 'sad')
  assert.equal(A.faceOf('正論！ おやすみ！', 'sad'), 'normal', '冗談まじりの返事は、しょんぼりにしない')
  assert.equal(A.replyFace(12), 'shy')
  assert.equal(A.replyFace(6), 'smile')
  assert.equal(A.replyFace(3), 'normal')
  assert.equal(A.replyFace(0), 'sad')
})

test('物語に書いた表情は、どれも描ける表情', () => {
  const lines = []
  for (const c of C.CHARS) {
    for (const ev of [...S.EVENTS[c], ...S.FILLERS[c]]) {
      lines.push(...ev.lines)
      for (const ch of ev.choices) lines.push(...ch.reply)
    }
    for (const p of Object.keys(S.OUTINGS[c])) lines.push(...S.OUTINGS[c][p])
    lines.push(...S.INVITE[c].yes, ...S.INVITE[c].no)
  }
  for (const E of Object.values(S.ENDINGS)) lines.push(...E.lines, ...E.after)
  const faced = lines.filter((l) => l && typeof l === 'object' && 'face' in l)
  assert.ok(faced.length >= 10)
  for (const l of faced) {
    assert.ok(A.FACES.includes(l.face), l.face)
    assert.ok(typeof l.say === 'string' && l.say.length > 0)
  }
  for (const l of lines) {
    if (typeof l === 'object') assert.equal(['note', 'photo', 'say'].filter((k) => k in l).length, 1, JSON.stringify(l))
  }
})
