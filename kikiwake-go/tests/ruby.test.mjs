// キキワケ号のふりがな (assets/ruby.js) と、画面に出す文のふりがなのテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const R = require('../assets/ruby.js')
const V = require('../assets/vehicles.js')
const Q = require('../assets/quiz.js')

const HIRA = /^[\u3041-\u3096ー]+$/

test('{漢字|かな} を、ふりがなの付いた区切りと付かない区切りに分ける', () => {
  assert.deepEqual(R.parse('{音|おと}を{聞|き}く'), [
    { text: '音', rt: 'おと' }, { text: 'を' }, { text: '聞', rt: 'き' }, { text: 'く' }
  ])
  assert.deepEqual(R.parse('ピーポー'), [{ text: 'ピーポー' }])
  assert.deepEqual(R.parse(''), [])
})

test('plain はふりがなを外した文を返す', () => {
  assert.equal(R.plain('119{番|ばん}に{電話|でんわ}する'), '119番に電話する')
  assert.equal(R.plain('かなだけ'), 'かなだけ')
})

test('hasBareKanji はふりがなのない漢字だけを見つける', () => {
  assert.equal(R.hasBareKanji('{車|くるま}が{走|はし}る'), false)
  assert.equal(R.hasBareKanji('{車|くるま}が走る'), true)
  assert.equal(R.hasBareKanji('サイレン'), false)
})

test('名前と読みから、漢字の塊ごとにふりがなを付ける', () => {
  assert.equal(R.fromYomi('消防車（ポンプ車）', 'しょうぼうしゃ（ぽんぷしゃ）'), '{消防車|しょうぼうしゃ}（ポンプ{車|しゃ}）')
  assert.equal(R.fromYomi('田植え機', 'たうえき'), '{田植|たう}え{機|き}')
  assert.equal(R.fromYomi('タクシー', 'たくしー'), 'タクシー')
  // 英字も子どもには読めないので、続く漢字とまとめてふりがなを付ける
  assert.equal(R.fromYomi('移動ATM車', 'いどうえーてぃーえむしゃ'), '{移動ATM車|いどうえーてぃーえむしゃ}')
  assert.equal(R.fromYomi('救急救命車（DMAT車）', 'きゅうきゅうきゅうめいしゃ（でぃーまっとしゃ）'), '{救急救命車|きゅうきゅうきゅうめいしゃ}（{DMAT車|でぃーまっとしゃ}）')
  // 読みが名前に当てはまらないときは、名前全体に読みを付ける
  assert.equal(R.fromYomi('救急車', 'ちがう（よみ）'), '{救急車|ちがう（よみ）}')
})

test('どの乗り物の名前も、漢字の塊ごとにひらがなのふりがなが付き、外すと元の名前に戻る', () => {
  for (const v of V.VEHICLES) {
    const m = R.fromYomi(v.name, v.yomi)
    assert.equal(R.plain(m), v.name, v.id)
    assert.equal(R.hasBareKanji(m), false, v.id)
    assert.ok(!m.startsWith('{' + v.name + '|') || !/[^\u4e00-\u9fffA-Za-z]/.test(v.name), `${v.id} は名前と読みが合っていない`)
    for (const seg of R.parse(m)) if (seg.rt) assert.match(seg.rt, HIRA, v.id)
  }
})

/* 図鑑・クイズで画面に出す文。5歳の子どもでも読めるよう、漢字にはすべてひらがなのふりがなを付ける */
function screenTexts() {
  const list = []
  for (const g of V.GROUPS) list.push([g.id, g.name], [g.id, g.note])
  for (const [k, s] of Object.entries(V.SOUNDS)) list.push([k, s.word], [k, s.note])
  for (const v of V.VEHICLES) {
    for (const k of ['intro', 'hint', 'trivia']) list.push([v.id + '.' + k, v[k]])
    v.usage.forEach((u, i) => list.push([v.id + '.usage' + i, u]))
  }
  for (const m of Q.MODES) list.push(['mode ' + m.id, m.name])
  for (const n of [10, 8, 5, 4]) list.push(['message ' + n, Q.message(n, 10)])
  return list
}

test('図鑑とクイズに出す文の漢字には、すべてふりがなが付いている', () => {
  for (const [where, s] of screenTexts()) assert.equal(R.hasBareKanji(s), false, `${where}: ${R.plain(s)}`)
})

test('ふりがなはひらがなだけで書かれ、{ } の書き方がくずれていない', () => {
  for (const [where, s] of screenTexts()) {
    for (const seg of R.parse(s)) {
      if (seg.rt) assert.match(seg.rt, HIRA, `${where}: ${seg.text}|${seg.rt}`)
      else assert.ok(!/[{}|]/.test(seg.text), `${where}: ${s}`)
    }
  }
})

test('トップページの文の漢字にも、すべてふりがなが付いている（運営者向けのフッターは除く）', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  const body = html.slice(html.indexOf('<body>'), html.indexOf('<footer'))
  const text = body.replace(/<ruby>[^<]*<rt>[^<]*<\/rt><\/ruby>/g, '').replace(/<[^>]*>/g, ' ')
  assert.equal(/[\u4e00-\u9fff\u3005]/.test(text), false, text.match(/\S*[\u4e00-\u9fff]\S*/g)?.join(' '))
  for (const m of body.matchAll(/<rt>([^<]*)<\/rt>/g)) assert.match(m[1], HIRA)
})

test('画面の文字（app.js の文）の漢字にもふりがなが付いている（読み上げ用の aria-label・alt・title は除く）', () => {
  const src = readFileSync(new URL('../assets/app.js', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const literals = [...src.matchAll(/'([^'\\\n]*)'/g)].map((m) => m[1])
  const attrLines = src.split('\n').filter((l) => /aria-label|\.alt|\.title|pic\(/.test(l)).join('\n')
  for (const s of literals) {
    if (!R.hasBareKanji(s)) continue
    assert.ok(attrLines.includes("'" + s + "'"), `ふりがなのない文: ${s}`)
  }
})
