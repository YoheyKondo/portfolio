// マスメ寸法の寸法の計算 (assets/sunpo.js) のテスト。node --test masume-sunpo/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const S = require('../assets/sunpo.js')

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} ≠ ${b}`)

test('1マスは「距離÷300」と印刷方法の最小の大きいほうで、おすすめはその1.25倍を0.05mm単位で切り上げる', () => {
  // 25文字 → 型番2（25マス）。距離 1.5m なら距離で決まり 1マス 5mm、おすすめ 6.25mm
  const r = S.plan({ text: 'https://example.com/abcde', level: 'M', distance: 1500, method: 'large' })
  assert.equal(r.version, 2)
  assert.equal(r.modules, 25)
  assert.equal(r.limitedBy, 'distance')
  near(r.minModule, 5, '最小')
  near(r.module, 6.25, 'おすすめ')
  near(r.min.code, 125, '最小のコードの幅')
  near(r.recommended.quiet, 25, 'おすすめの余白')
  near(r.recommended.total, 6.25 * 33, 'おすすめの余白込みの幅')
})

test('近くで読むものは印刷の細かさで決まる', () => {
  const r = S.plan({ text: 'https://example.com/', level: 'M', distance: 50, method: 'laser' })
  assert.equal(r.limitedBy, 'print')
  near(r.minModule, 0.35, '0.33mm を 0.05mm 単位に切り上げ')
})

test('感熱ラベルプリンターでは1マスをドット（203dpi）の整数倍にそろえる', () => {
  const dot = 25.4 / 203
  const r = S.plan({ text: 'https://example.com/', level: 'M', distance: 100, method: 'thermal' })
  for (const m of [r.minModule, r.module]) near(m / dot, Math.round(m / dot), 'ドットの整数倍')
  assert.ok(r.minModule >= 0.375)
})

test('置ける幅が足りるか、その幅なら何mmまで離れて読めるかを出す', () => {
  const base = { text: 'https://example.com/abcde', level: 'M', distance: 1000, method: 'large' }
  const wide = S.plan({ ...base, space: 200 })
  assert.equal(wide.fit.ok, true)
  assert.equal(wide.fit.comfortable, true)
  near(wide.fit.maxDistance, (200 / 33) * 300, '読める距離')
  assert.equal(wide.notes[0].level, 'ok')

  const narrow = S.plan({ ...base, space: 100 })
  assert.equal(narrow.fit.ok, false)
  assert.equal(narrow.notes[0].level, 'ng')
  assert.match(narrow.notes[0].text, /足りません/)

  const tiny = S.plan({ ...base, space: 10 })
  assert.equal(tiny.fit.printable, false)
  assert.equal(tiny.fit.maxDistance, 0)
  assert.match(tiny.notes[0].text, /細かく/)
})

test('中身が空のとき・長すぎるときは寸法を出さない', () => {
  const empty = S.plan({ text: '' })
  assert.equal(empty.empty, true)
  assert.equal(empty.version, 0)
  assert.equal(empty.min, undefined)
  const long = S.plan({ text: 'a'.repeat(3000), level: 'L' })
  assert.equal(long.tooLong, true)
  assert.equal(long.min, undefined)
})

test('壊れた入力は既定値と範囲に収める', () => {
  const n = S.normalize({ text: 5, level: 'Z', method: 'x', distance: -3, space: 'abc' })
  assert.deepEqual(n, { text: '', level: 'M', method: 'laser', distance: 300, space: 0 })
  assert.equal(S.normalize({ distance: 1e9 }).distance, S.LIMITS.distanceMax)
  assert.equal(S.normalize({ distance: 1 }).distance, S.LIMITS.distanceMin)
  assert.equal(S.normalize(null).level, 'M')
})

test('中身が長いと注意を出し、遠くて誤り訂正が L なら M 以上をすすめる', () => {
  const r = S.plan({ text: 'https://example.com/' + 'a'.repeat(300), level: 'L', distance: 2000, method: 'large' })
  assert.ok(r.version >= 10)
  assert.ok(r.notes.some((n) => /URL を短く/.test(n.text)))
  assert.ok(r.notes.some((n) => /M 以上/.test(n.text)))
})

test('用途の初期値はすべて知っている印刷方法と誤り訂正レベルを指す', () => {
  for (const [key, u] of Object.entries(S.USES)) {
    assert.ok(S.METHODS[u.method], key)
    assert.ok(['L', 'M', 'Q', 'H'].includes(u.level), key)
    assert.ok(u.distance >= S.LIMITS.distanceMin && u.distance <= S.LIMITS.distanceMax, key)
  }
})

test('色: 黒と白は十分、白黒反転と薄い色は読めない恐れとして返す', () => {
  const ok = S.colorCheck('#000000', '#ffffff')
  assert.equal(ok.level, 'ok')
  near(ok.ratio, 21, '黒と白の比')
  const inv = S.colorCheck('#ffffff', '#000000')
  assert.equal(inv.inverted, true)
  assert.equal(inv.level, 'ng')
  assert.equal(S.colorCheck('#999999', '#ffffff').level, 'ng')
  assert.equal(S.colorCheck('#777777', '#ffffff').level, 'warn')
  assert.equal(S.colorCheck('#12', '#fff').ok, false)
})

test('表示用の数値と距離', () => {
  assert.equal(S.fmt(1.25, 1), '1.3')
  assert.equal(S.fmt(12, 1), '12')
  assert.equal(S.fmt(0.375, 2), '0.38')
  assert.equal(S.fmtDistance(350), '35cm')
  assert.equal(S.fmtDistance(1250), '1.3m')
})

test('行き先: URL ならドメインを示し、http と前後の空白に注意を出す', () => {
  const a = S.describeTarget('https://example.com/menu?t=1')
  assert.equal(a.kind, 'url')
  assert.equal(a.host, 'example.com')
  assert.deepEqual(a.issues, [])
  const b = S.describeTarget('http://example.com/ \n')
  assert.equal(b.host, 'example.com')
  assert.equal(b.issues.length, 2)
  const c = S.describeTarget('営業時間 10時から')
  assert.equal(c.kind, 'text')
  assert.equal(S.describeTarget(''), null)
})
