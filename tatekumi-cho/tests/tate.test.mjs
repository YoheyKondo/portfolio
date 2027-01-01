// タテクミ帖の組版の計算 (assets/tate.js) のテスト。node --test tatekumi-cho/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const T = require('../assets/tate.js')

const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a} ≠ ${b}`)

test('長音・かっこ・ダッシュは回して置き、句読点と小書きの仮名は右上へ寄せる種類になる', () => {
  assert.equal(T.classify('ー').kind, 'rot')
  assert.equal(T.classify('「').kind, 'rot')
  assert.equal(T.classify('(').kind, 'rot')
  assert.equal(T.classify('(').ch, '（')
  assert.equal(T.classify('、').kind, 'punct')
  assert.equal(T.classify('。').kind, 'punct')
  assert.equal(T.classify('ゃ').kind, 'small')
  assert.equal(T.classify('ッ').kind, 'small')
  assert.equal(T.classify('猫').kind, 'up')
})

test('半角の英字は全角にして立て、全角スペースは1字分、半角スペースは半字分あける', () => {
  assert.deepEqual(T.classify('A'), { ch: 'Ａ', kind: 'up', adv: 1 })
  assert.deepEqual(T.tokenize('　').map(t => [t.kind, t.adv]), [['space', 1]])
  assert.deepEqual(T.tokenize(' ').map(t => [t.kind, t.adv]), [['space', 0.5]])
})

test('2桁の数字と「!?」は1字分の枠に横に並べ（縦中横）、1桁と3桁以上は全角で1字ずつ立てる', () => {
  assert.deepEqual(T.tokenize('12月').map(t => [t.ch, t.kind]), [['12', 'tcy'], ['月', 'up']])
  assert.deepEqual(T.tokenize('!?').map(t => [t.ch, t.kind]), [['!?', 'tcy']])
  assert.deepEqual(T.tokenize('3日').map(t => t.ch), ['３', '日'])
  assert.deepEqual(T.tokenize('2027').map(t => t.ch), ['２', '０', '２', '７'])
})

test('結合する濁点と異体字セレクタは前の字と1字にまとめる', () => {
  const toks = T.tokenize('か\u3099葛\u{e0100}')
  assert.equal(toks.length, 2)
  assert.equal(toks[0].ch, 'か\u3099')
  assert.equal(toks[1].ch, '葛\u{e0100}')
})

test('前後の空行は落とし、途中の空行は空の列として残す', () => {
  assert.deepEqual(T.splitLines('\n\n一行目\r\n\n三行目\n\n'), ['一行目', '', '三行目'])
  assert.deepEqual(T.splitLines(''), [])
})

test('列は右から左へ並び、1列目の字は塊の右上から下へ字の大きさ×(1+字間)ずつ進む', () => {
  const L = T.layoutColumns(['あい', 'う'], 10, 0.1, 2, 0, 0)
  assert.equal(L.glyphs.length, 3)
  near(L.glyphs[0].x, -5, '1列目の中心')
  near(L.glyphs[0].y, 5, '1字目の中心')
  near(L.glyphs[1].y, 16, '2字目は 11mm 下')
  near(L.glyphs[2].x, -25, '2列目は行送り 20mm 左')
  near(L.width, 30, '幅 = (列数-1)×行送り + 字の大きさ')
  near(L.height, 21, '高さは最後の字の字間を含めない')
})

test('縦書きの作品は右からタイトル・作者・本文の順に並び、作者名の下の端はタイトルにそろえる', () => {
  const doc = { ...T.DEFAULTS, track: 0, lead: 1.5 }
  const L = T.layoutBlock({ title: 'あいうえ', author: '春', text: 'かきくけこ\nさし', size: 20 }, doc)
  const s = 20 * T.PT_MM
  const ts = s * T.TITLE_RATIO
  const as = s * T.AUTHOR_RATIO
  const t = L.glyphs.find(g => g.ch === 'あ')
  const a = L.glyphs.find(g => g.ch === '春')
  const k = L.glyphs.find(g => g.ch === 'か')
  near(t.size, ts, 'タイトルは大きめ')
  near(t.x, -ts / 2, 'タイトルはいちばん右の列')
  near(t.y, ts / 2, 'タイトルは上の端から')
  near(a.size, as, '作者名は小さく')
  near(a.x, -(ts + s * 0.45 + as / 2), '作者名はタイトルの左')
  near(a.y + as / 2, 4 * ts, '作者名の下の端はタイトルの下の端')
  near(k.x, -(ts + s * 0.45 + as + s * 0.9 + s / 2), '本文は作者名の左から')
  near(k.y, s / 2, '本文は上の端から')
  near(L.w, ts + s * 0.45 + as + s * 0.9 + 1.5 * s + s, '幅はタイトル・作者・本文の列の合計')
  near(L.h, 5 * s, '高さはいちばん長い列')
})

test('タイトルも作者もない作品は本文だけを右上から置く', () => {
  const doc = { ...T.DEFAULTS, track: 0, lead: 1.5 }
  const s = 20 * T.PT_MM
  const L = T.layoutBlock({ text: 'あいう', size: 20 }, doc)
  near(L.glyphs[0].x, -s / 2, '本文の1列目は右の端')
  near(L.w, s, '幅は1列分')
})

test('句ごとの大きさを指定しなければ全体の大きさを使い、題は題の大きさを使う', () => {
  const doc = { ...T.DEFAULTS, size: 20, titleSize: 36 }
  near(T.layoutBlock({ text: 'あ' }, doc).size, 20 * T.PT_MM, '句')
  near(T.layoutBlock({ text: 'あ', size: 12 }, doc).size, 12 * T.PT_MM, '句ごとの指定')
  near(T.layoutBlock({ text: 'あ', kind: 'title' }, doc).size, 36 * T.PT_MM, '題')
})

test('A4 は縦 210×297mm、横向きは 297×210mm', () => {
  assert.deepEqual(T.paper({ orient: 'portrait' }), { w: 210, h: 297 })
  assert.deepEqual(T.paper({ orient: 'landscape' }), { w: 297, h: 210 })
})

function docWith(n, extra = {}) {
  const d = T.emptyDoc()
  for (let i = 0; i < n; i++) d.items.push({ id: 'q' + i, text: '五七五の　句をここに　置いてみる', author: '作者', size: null, font: null, page: 0, x: 0, y: 0 })
  return { ...d, ...extra }
}

test('自動で並べると、句は余白の内側に右から左へ並び、重ならない', () => {
  const d = T.autoArrange(docWith(12))
  const P = T.paper(d)
  const boxes = d.items.map(it => ({ page: it.page, ...T.bbox(it, d) }))
  for (const b of boxes) {
    assert.ok(b.right <= P.w - d.margin + 1e-6, '右の余白')
    assert.ok(b.left >= d.margin - 1e-6, '左の余白')
    assert.ok(b.top >= d.margin - 1e-6 && b.bottom <= P.h - d.margin + 1e-6, '上下の余白')
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j]
    if (a.page !== b.page) continue
    const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    assert.ok(!overlap, `句 ${i} と ${j} が重なっている`)
  }
  assert.ok(d.items[0].x > d.items[1].x, '2句目は1句目の左')
  assert.equal(d.manual, false)
})

test('1ページに入らない数はページを足して送る', () => {
  const many = T.autoArrange(docWith(40))
  assert.ok(many.pages > 1)
  assert.equal(many.pages, Math.max(...many.items.map(it => it.page)) + 1)
})

test('段の数は設定で決めず、いちばん長い作品が入るだけ自動で決める', () => {
  const d = docWith(10)
  d.items[0].text = Array(20).fill('あ').join('') // 1段に1つしか入らない長さ
  const a = T.autoArrange({ ...d, tiers: 3 })
  assert.equal(new Set(a.items.filter(it => it.page === 0).map(it => it.y)).size, 1, '長い作品があれば1段')
  assert.equal(T.sanitize({ items: [], tiers: 2 }).tiers, undefined, '保存値に段の数を残さない')
})

test('PDF に出さない作品は一覧に残し、紙面の並びと当たり判定から外す', () => {
  const d = docWith(3)
  d.items[1].print = false
  const a = T.autoArrange(d)
  assert.equal(a.items.length, 3, '作品は消えない')
  assert.deepEqual(T.blocksOf(a).map(b => b.id), ['q0', 'q2'])
  assert.ok(a.items[2].x > T.bbox(a.items[2], a).w, '3番目は2番目の場所を詰めて並ぶ')
  assert.ok(T.bbox(a.items[0], a).left > a.items[2].x, '3番目は1番目のすぐ左')
  const b = T.bbox(a.items[0], a)
  assert.equal(T.hitTest(a, 0, (b.left + b.right) / 2, (b.top + b.bottom) / 2), 'q0')
})

test('PDF に出すかは保存値に残り、指定がなければ出す', () => {
  const s = T.sanitize({ items: [{ text: 'あ', print: false }, { text: 'い' }] })
  assert.equal(s.items[0].print, false)
  assert.equal(s.items[1].print, true)
})

test('作品のタイトルは保存値に残り、タイトルのない古い形の保存値もタイトルなしで読める', () => {
  const s = T.sanitize({ v: 2, items: [{ title: '月', author: '作詞　誰か', text: 'でた　でた' }] })
  assert.equal(s.v, 2)
  assert.deepEqual([s.items[0].title, s.items[0].author, s.items[0].text], ['月', '作詞　誰か', 'でた　でた'])
  const old = T.sanitize({ v: 1, items: [{ text: 'あいう', author: '春風' }] })
  assert.equal(old.items[0].title, '')
  assert.equal(old.items[0].text, 'あいう')
  assert.equal(T.sanitize({ items: [{ title: 'x'.repeat(100), text: 'あ' }] }).items[0].title.length, T.LIMITS.name)
  assert.equal(T.sanitize({ items: [{ title: 123, text: 'あ' }] }).items[0].title, '')
})

test('題があれば1ページ目の右端に置き、句はその左から並べる', () => {
  const d = docWith(3)
  d.title = { text: '句会', size: null, font: null, page: 0, x: 0, y: 0 }
  const a = T.autoArrange(d)
  const P = T.paper(a)
  assert.equal(a.title.x, P.w - a.margin)
  const t = T.bbox({ ...a.title, kind: 'title' }, a)
  assert.ok(T.bbox(a.items[0], a).right < t.left, '1句目は題より左')
})

test('自動で並べても元の文書は変えない', () => {
  const d = docWith(2)
  T.autoArrange(d)
  assert.equal(d.items[0].x, 0)
})

test('指した点に重なる句を返し、何もなければ null', () => {
  const d = T.autoArrange(docWith(2))
  const b = T.bbox(d.items[1], d)
  assert.equal(T.hitTest(d, 0, (b.left + b.right) / 2, (b.top + b.bottom) / 2), 'q1')
  assert.equal(T.hitTest(d, 0, 1, 1), null)
  assert.equal(T.hitTest(d, 1, (b.left + b.right) / 2, (b.top + b.bottom) / 2), null, '別のページ')
})

test('位置は紙からはみ出さないように収め、0.5mm 単位に丸める', () => {
  const P = { w: 210, h: 297 }
  assert.deepEqual(T.clampPos(300, -5, 20, 100, P), { x: 210, y: 0 })
  assert.deepEqual(T.clampPos(5, 290, 20, 100, P), { x: 20, y: 197 })
  assert.deepEqual(T.clampPos(100.26, 50.74, 20, 100, P), { x: 100.5, y: 50.5 })
})

test('まとめての入力は空行で作品に分け、「#」で始まる行をタイトル、「―」で始まる最後の行を作者名にする', () => {
  const r = T.parseBulk('# 雪\n一句目の\n二行目\n― 春風\n\n\n二句目だけ\n\n＃ 題だけ')
  assert.deepEqual(r, [{ title: '雪', text: '一句目の\n二行目', author: '春風' }, { title: '', text: '二句目だけ', author: '' }])
  assert.deepEqual(T.parseBulk('\n\n'), [])
})

test('保存値が壊れていれば null、値の一部がおかしければ既定値に戻す', () => {
  assert.equal(T.sanitize(null), null)
  assert.equal(T.sanitize('x'), null)
  assert.equal(T.sanitize({ items: 'x' }), null)
  const s = T.sanitize({ items: [{ text: 'あ', x: 'x', page: 99, size: 999, font: 'nai' }, { text: '   ' }, 5], pages: 2, font: 'nai', track: -1 })
  assert.equal(s.items.length, 1)
  assert.equal(s.items[0].page, 1, 'ページは範囲に収める')
  assert.equal(s.items[0].size, null)
  assert.equal(s.items[0].font, null)
  assert.equal(s.font, T.DEFAULTS.font)
  assert.equal(s.track, 0)
  assert.equal(s.title.text, '')
})

test('保存値の id が重なっていたり変な形なら付け直す', () => {
  const s = T.sanitize({ items: [{ id: 'a', text: 'あ' }, { id: 'a', text: 'い' }, { id: 'title', text: 'う' }, { id: '<x>', text: 'え' }] })
  const ids = s.items.map(it => it.id)
  assert.equal(new Set(ids).size, 4)
  assert.equal(ids[0], 'a')
  assert.ok(!ids.includes('title'))
  assert.ok(ids.every(id => /^[A-Za-z0-9_-]+$/.test(id)))
})

test('見本の文書は検査を通り、位置が入っている', () => {
  const d = T.sampleDoc()
  const s = T.sanitize(JSON.parse(JSON.stringify(d)))
  assert.equal(s.items.length, d.items.length)
  assert.ok(s.items.every(it => it.x > 0 && it.y > 0))
})

test('ファイル名は使えない字を除き、題がなければ「作品集」にする', () => {
  assert.equal(T.fileName('新春/句会:2027'), '新春句会2027.pdf')
  assert.equal(T.fileName(''), '作品集.pdf')
})

test('一覧の見出しは列を「／」でつなぎ、タイトルがあればタイトルを出す', () => {
  assert.equal(T.preview('おせち箱\n数の子だけが\n\n先に減る'), 'おせち箱／数の子だけが／先に減る')
  assert.equal(T.label({ title: '月', text: 'でた　でた' }), '月')
  assert.equal(T.label({ title: '', text: 'あいう\nえお' }), 'あいう／えお')
  assert.equal(T.label({ text: 'あ'.repeat(50) }), 'あ'.repeat(40) + '…')
})

test('横書きでは字を回さず寄せず、半角の英数字は半分ほどの幅で送る', () => {
  const t = T.tokenizeYoko('ー、ゃA 　')
  assert.deepEqual(t.map(x => x.kind), ['up', 'up', 'up', 'up', 'space', 'space'])
  assert.deepEqual(t.map(x => x.adv), [1, 1, 1, 0.55, 0.5, 1])
  assert.equal(t[3].ch, 'A', '全角にしない')
})

test('横書きの塊は行を上から下へ並べ、右上の角を原点に字を左へ置く', () => {
  const doc = { ...T.DEFAULTS, dir: 'yoko', track: 0, lead: 1.5 }
  const s = 20 * T.PT_MM
  const L = T.layoutBlock({ text: 'あいう\nえ', size: 20 }, doc)
  near(L.w, 3 * s, '幅はいちばん長い行')
  near(L.h, 1.5 * s + s, '高さ = (行数-1)×行送り + 字の大きさ')
  near(L.glyphs[0].x, -3 * s + s / 2, '1字目は左端')
  near(L.glyphs[0].y, s / 2, '1行目')
  near(L.glyphs[3].y, 1.5 * s + s / 2, '2行目は行送り分下')
  assert.ok(L.glyphs.every(g => g.x < 0 && g.kind === 'up'))
})

test('横書きの作品は上からタイトル・作者・本文の順に並び、作者名は右の端にそろえる', () => {
  const doc = { ...T.DEFAULTS, dir: 'yoko', track: 0, lead: 1.5 }
  const s = 20 * T.PT_MM
  const ts = s * T.TITLE_RATIO
  const as = s * T.AUTHOR_RATIO
  const L = T.layoutBlock({ title: 'あい', author: '春', text: 'かきくけこ', size: 20 }, doc)
  const t = L.glyphs.find(g => g.ch === 'あ')
  const a = L.glyphs.find(g => g.ch === '春')
  const k = L.glyphs.find(g => g.ch === 'か')
  near(L.w, 5 * s, '幅はいちばん長い行')
  near(t.x, -L.w + ts / 2, 'タイトルは左の端から')
  near(t.y, ts / 2, 'タイトルは上の行')
  near(a.x + as / 2, 0, '作者名の右の端')
  near(a.y, ts + s * 0.35 + as / 2, '作者名はタイトルの下')
  near(k.y, ts + s * 0.35 + as + s * 0.8 + s / 2, '本文は作者名の下')
  near(L.h, ts + s * 0.35 + as + s * 0.8 + s, '高さは3つの合計')
})

test('横書きで自動で並べると、上から下へ並び、余白の内側で重ならない', () => {
  const d = T.autoArrange(docWith(30, { dir: 'yoko', orient: 'landscape' }))
  const P = T.paper(d)
  const boxes = d.items.map(it => ({ page: it.page, ...T.bbox(it, d) }))
  for (const b of boxes) {
    assert.ok(b.left >= d.margin - 1e-6 && b.right <= P.w - d.margin + 1e-6, '左右の余白')
    assert.ok(b.top >= d.margin - 1e-6 && b.bottom <= P.h - d.margin + 1e-6, '上下の余白')
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j]
    if (a.page !== b.page) continue
    assert.ok(!(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom), `句 ${i} と ${j} が重なっている`)
  }
  assert.ok(d.items[1].y > d.items[0].y, '2句目は1句目の下')
  assert.equal(d.pages, Math.max(...d.items.map(it => it.page)) + 1)
})

test('横書きの題は1ページ目の左上に置き、句はその下から並べる', () => {
  const d = docWith(2, { dir: 'yoko' })
  d.title = { text: '句会', size: null, font: null, page: 0, x: 0, y: 0 }
  const a = T.autoArrange(d)
  const t = T.bbox({ ...a.title, kind: 'title' }, a)
  near(t.left, a.margin, '左の余白', 0.26)
  assert.ok(T.bbox(a.items[0], a).top > t.bottom)
})

test('書く向きと用紙の向きは保存値に残り、知らない値は縦書き・A4縦に戻す', () => {
  const s = T.sanitize({ items: [], dir: 'yoko', orient: 'landscape' })
  assert.equal(s.dir, 'yoko')
  assert.equal(s.orient, 'landscape')
  const bad = T.sanitize({ items: [], dir: 'naname', orient: 'x' })
  assert.equal(bad.dir, 'tate')
  assert.equal(bad.orient, 'portrait')
})

test('追加用の JSON は作品の配列か items を読み、text（別名 lyrics）が空の作品は落とす', () => {
  const r = T.parseAddition({ items: [
    { title: ' 朝のうた ', author: '作詞　見本', text: '1まどを\n\nあける\n\n' },
    { title: 'なし' },
    { lyrics: '別名でも読む' },
    'へんな値',
  ] })
  assert.deepEqual(r, [
    { title: '朝のうた', author: '作詞　見本', text: '1まどを\n\nあける' },
    { title: '', author: '', text: '別名でも読む' },
  ])
  assert.deepEqual(T.parseAddition([{ text: 'あ' }]), [{ title: '', author: '', text: 'あ' }])
  assert.equal(T.parseAddition({ title: 'x' }), null)
  assert.equal(T.parseAddition(null), null)
  assert.deepEqual(T.parseAddition({ items: [] }), [])
})

test('作業内容のファイルも追加用として読め、位置や書体は持ち込まない', () => {
  const r = T.parseAddition(T.sampleDoc())
  assert.equal(r.length, 4)
  assert.deepEqual(Object.keys(r[0]).sort(), ['author', 'text', 'title'])
})

test('作品を足すと今の作品は残して後ろに足し、自動の並べ方なら並べ直す', () => {
  const d = T.sampleDoc()
  const before = d.items.map(i => i.id)
  const r = T.addItems(d, [{ title: '月', author: '', text: 'でた　でた' }])
  assert.deepEqual(r.doc.items.slice(0, 4).map(i => i.id), before)
  assert.equal(r.doc.items.length, 5)
  assert.equal(r.doc.items[4].title, '月')
  assert.equal(r.doc.items[4].print, true)
  assert.deepEqual(r.added, [r.doc.items[4].id])
  assert.equal(d.items.length, 4, '元の文書は変えない')
  assert.ok(T.sanitize(JSON.parse(JSON.stringify(r.doc))))
})

test('手で並べた紙面に足すと、ほかの作品の位置は動かさず最後のページの左上に置く', () => {
  const d = { ...T.sampleDoc(), manual: true, pages: 2 }
  const pos = d.items.map(i => [i.page, i.x, i.y])
  const r = T.addItems(d, [{ title: '', author: '', text: 'あいう' }])
  assert.deepEqual(r.doc.items.slice(0, 4).map(i => [i.page, i.x, i.y]), pos)
  const it = r.doc.items[4]
  assert.equal(it.page, 1)
  assert.equal(it.y, d.margin)
  assert.ok(it.x - T.layoutBlock(it, d).w >= d.margin - 0.5)
})

test('作品の数の上限を超える分は足さない', () => {
  const d = T.emptyDoc()
  const many = Array.from({ length: T.LIMITS.items + 5 }, (_, i) => ({ title: '', author: '', text: 'あ' + i }))
  const r = T.addItems(d, many)
  assert.equal(r.doc.items.length, T.LIMITS.items)
  assert.equal(r.added.length, T.LIMITS.items)
})

test('歌詞だけの書き出しはタイトル・作者・本文だけを持ち、そのまま追加用として読める', () => {
  const d = T.addItems(T.emptyDoc(), [{ title: '月', author: '作詞　誰か', text: 'でた' }]).doc
  const out = T.exportAddition(d)
  assert.deepEqual(out.items, [{ title: '月', author: '作詞　誰か', text: 'でた' }])
  assert.deepEqual(T.parseAddition(JSON.parse(JSON.stringify(out))), out.items)
})

test('画面に載せた追加用の JSON の見本は、そのまま読み込める', async () => {
  const { readFileSync } = await import('node:fs')
  for (const page of ['../index.html', '../add.html']) {
    const html = readFileSync(new URL(page, import.meta.url), 'utf8')
    const m = html.match(/<pre><code>([\s\S]*?)<\/code><\/pre>/)
    assert.ok(m, `${page} に見本がある`)
    const r = T.parseAddition(JSON.parse(m[1]))
    assert.equal(r.length, 2)
    assert.equal(r[0].title, '朝のうた')
  }
})

// ---- ダブルタップのメニュー（ページを移す・PDFに出さない） ----

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

test('同じ作品を短い間にほぼ同じ場所で2回押したときだけダブルタップになる', () => {
  const first = { id: 'a', t: 1000, x: 100, y: 100 }
  assert.equal(T.isDoubleTap(first, { id: 'a', t: 1300, x: 110, y: 105 }), true)
  assert.equal(T.isDoubleTap(first, { id: 'b', t: 1300, x: 100, y: 100 }), false, 'ちがう作品')
  assert.equal(T.isDoubleTap(first, { id: 'a', t: 1000 + T.DOUBLE_TAP.ms + 1, x: 100, y: 100 }), false, '間があきすぎ')
  assert.equal(T.isDoubleTap(first, { id: 'a', t: 1200, x: 160, y: 100 }), false, '離れすぎ')
  assert.equal(T.isDoubleTap(null, { id: 'a', t: 1200, x: 100, y: 100 }), false, '1回目がない')
  assert.equal(T.isDoubleTap({ id: null, t: 1000, x: 0, y: 0 }, { id: null, t: 1100, x: 0, y: 0 }), false, '作品のない所')
})

test('作品をほかのページへ移すと、そのページの空いた場所に置き、手で並べた扱いになる（元の文書は変えない）', () => {
  const d0 = T.sampleDoc()
  const d1 = T.moveToPage(d0, d0.items[0].id, 1) // 1ページしかないので新しいページ
  assert.equal(d1.pages, 2)
  const a = T.moveToPage(d1, d0.items[1].id, 1)
  const moved = a.items.filter(it => it.page === 1)
  assert.equal(moved.length, 2)
  assert.equal(a.manual, true)
  const [r1, r2] = moved.map(it => T.bbox({ ...it, kind: 'verse' }, a))
  assert.equal(overlaps(r1, r2), false, '移した先でほかの作品と重ならない')
  const P = T.paper(a)
  for (const r of [r1, r2]) assert.ok(r.left >= a.margin - 0.01 && r.right <= P.w - a.margin + 0.01 && r.bottom <= P.h - a.margin + 0.01, '余白の内側に置く')
  assert.equal(d0.pages, 1)
  assert.equal(d0.items[0].page, 0)
  assert.equal(d0.manual, false)
})

test('横書きでも、移した先ではほかの作品と重ならない', () => {
  const d0 = T.autoArrange({ ...T.sampleDoc(), dir: 'yoko' })
  const d1 = T.moveToPage(T.moveToPage(d0, d0.items[0].id, 1), d0.items[1].id, 1)
  const [r1, r2] = d1.items.filter(it => it.page === 1).map(it => T.bbox({ ...it, kind: 'verse' }, d1))
  assert.equal(overlaps(r1, r2), false)
})

test('題もほかのページへ移せる', () => {
  const d0 = T.sampleDoc()
  const d1 = T.moveToPage(d0, 'title', 1)
  assert.equal(d1.title.page, 1)
  assert.equal(d1.pages, 2)
})

test('今と同じページ・ない作品・範囲の外のページを指したときは何も変えない', () => {
  const d0 = T.sampleDoc()
  const id = d0.items[0].id
  for (const [i, p] of [[id, 0], ['nai', 0], [id, -1], [id, 5], [id, 1.5]]) {
    const d = T.moveToPage(d0, i, p)
    assert.equal(d.pages, d0.pages)
    assert.deepEqual(d.items.map(it => [it.page, it.x, it.y]), d0.items.map(it => [it.page, it.x, it.y]))
  }
})

test('ページ数が上限のときは、新しいページを足して移すことはしない', () => {
  const d0 = { ...T.sampleDoc(), pages: T.LIMITS.pages, manual: true }
  const d = T.moveToPage(d0, d0.items[0].id, T.LIMITS.pages)
  assert.equal(d.pages, T.LIMITS.pages)
  assert.equal(d.items[0].page, 0)
})

test('PDFに出さないにすると一覧には残り、自動の並べ方なら残りの作品を並べ直す（元の文書は変えない）', () => {
  const d0 = T.sampleDoc()
  const id = d0.items[0].id
  const d = T.setPrint(d0, [id], false)
  assert.equal(d.items.length, d0.items.length)
  assert.equal(d.items[0].print, false)
  assert.ok(!T.blocksOf(d).some(b => b.id === id), '紙面には出ない')
  assert.equal(d.items[1].x, d0.items[0].x, '次の作品が空いた所へ詰まる')
  assert.notEqual(d0.items[0].print, false)
})

test('手で並べた紙面でPDFに戻すと、今ないページを指していた作品は最後のページに置く', () => {
  const d0 = { ...T.sampleDoc(), manual: true }
  d0.items[0].print = false
  d0.items[0].page = 3
  const d = T.setPrint(d0, [d0.items[0].id], true)
  assert.equal(d.items[0].print, true)
  assert.equal(d.items[0].page, d.pages - 1)
})
