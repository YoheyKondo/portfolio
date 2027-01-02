// センオコシ台の処理 (assets/senokoshi.js) のテスト。node --test sen-okoshi-dai/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const S = require('../assets/senokoshi.js')

/* 文字の絵からマスクを作る（# がインク） */
function maskFrom(rows) {
  const h = rows.length, w = rows[0].length
  const m = new Uint8Array(w * h)
  rows.forEach((r, y) => { for (let x = 0; x < w; x++) m[y * w + x] = r[x] === '#' ? 1 : 0 })
  return { m, w, h }
}
/* w×h の白地に、fn(x, y) が true の画素を塗ったマスク */
function paint(w, h, fn) {
  const m = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (fn(x, y)) m[y * w + x] = 1
  return m
}
/* マスクを RGBA（白地に黒）にする */
function rgbaOf(m) {
  const d = new Uint8ClampedArray(m.length * 4)
  for (let i = 0; i < m.length; i++) {
    const v = m[i] ? 20 : 245
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v
    d[i * 4 + 3] = 255
  }
  return d
}
const ring = (cx, cy, r0, r1, skip) => (x, y) => {
  const d = Math.hypot(x - cx, y - cy)
  return d >= r0 && d <= r1 && !(skip && skip(Math.atan2(y - cy, x - cx)))
}

test('灰色: 透明な画素は白い紙の上に置いたものとして白になる', () => {
  const g = S.toGray(new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 128]), 4, 1)
  assert.deepEqual([...g], [0, 255, 255, 127])
})

test('しきい値: 大津の方法は、黒と白の 2 つの山の間に境目を置く', () => {
  const g = new Uint8Array(1000)
  for (let i = 0; i < 1000; i++) g[i] = i < 300 ? 30 : 230
  const t = S.otsu(g)
  assert.ok(t > 30 && t <= 230, `t=${t}`)
  assert.equal(S.binarize(g, t).reduce((a, b) => a + b, 0), 300)
})

test('色数: 2 色以上では、しきい値と紙の白さの間を暗い順に分ける', () => {
  assert.deepEqual(S.levelThresholds(100, 240, 1), [100])
  const two = S.levelThresholds(100, 240, 2)
  assert.equal(two.length, 2)
  assert.ok(two[0] < two[1] && two[1] < 240)
  const three = S.levelThresholds(100, 240, 3)
  assert.ok(three[0] < three[1] && three[1] < three[2])
})

test('連結成分: 斜めにだけ接する画素は、8 近傍なら 1 つ・4 近傍なら 2 つ', () => {
  const { m, w, h } = maskFrom(['#..', '.#.', '...'])
  assert.equal(S.labelComponents(m, w, h, 1, true).count, 1)
  assert.equal(S.labelComponents(m, w, h, 1, false).count, 2)
})

test('ゴミ取り: 小さな点を消し、線の中の小さな白い穴を埋める（画像の縁につながる白は埋めない）', () => {
  const { m, w, h } = maskFrom([
    '........',
    '.#####..',
    '.##.##..',
    '.#####.#',
    '........',
  ])
  const r = S.despeckle(m, w, h, 3)
  assert.equal(r.dots, 1)
  assert.equal(r.holes, 1)
  assert.equal(r.mask[2 * w + 3], 1, '穴は埋まる')
  assert.equal(r.mask[3 * w + 7], 0, '点は消える')
  assert.equal(r.mask[0], 0, '外側の白はそのまま')
})

test('距離変換: インクの画素から紙までの距離の 2 乗を返し、画像の外は紙として数える', () => {
  const { m, w, h } = maskFrom(['#####', '#####', '#####', '#####', '#####'])
  const d2 = S.sqDistToPaper(m, w, h)
  assert.equal(d2[0], 1)
  assert.equal(d2[2 * w + 2], 9)
  const inside = S.sqDistTo(paint(5, 1, (x) => x === 0), 5, 1, false)
  assert.deepEqual([...inside], [0, 1, 4, 9, 16])
})

test('細すぎる線: 下限より細い棒だけが赤になり、太い棒と面の角は数えない', () => {
  const w = 120, h = 80
  const m = paint(w, h, (x, y) => (x >= 10 && x < 110 && y >= 10 && y < 24) || (x >= 10 && x < 110 && y >= 50 && y < 53))
  const r = S.findThin(m, w, h, 8)
  assert.equal(r.resolvable, true)
  assert.equal(r.parts.length, 1)
  assert.ok(Math.abs(r.parts[0].y - 51) < 1, '細い棒の位置')
  assert.ok(r.parts[0].widthPx >= 2 && r.parts[0].widthPx <= 4, `幅 ${r.parts[0].widthPx}`)
  assert.equal(r.thin[15 * w + 50], 0, '太い棒は赤くならない')
  assert.equal(r.thin[51 * w + 50], 1, '細い棒は赤くなる')
})

test('細すぎる線: 下限がちょうどの太さの線は数えない（1 画素ぶんの誤差の範囲）', () => {
  const w = 60, h = 30
  const m = paint(w, h, (x, y) => x >= 5 && x < 55 && y >= 10 && y < 16)
  assert.equal(S.findThin(m, w, h, 6).parts.length, 0)
  assert.equal(S.findThin(m, w, h, 9).parts.length, 1)
})

test('細すぎる線: 下限が 2 画素に満たないときは測れないと返す', () => {
  const m = paint(10, 10, (x, y) => y === 5)
  const r = S.findThin(m, 10, 10, 1.5)
  assert.equal(r.resolvable, false)
  assert.equal(r.parts.length, 0)
})

test('外れる小片: ひと続きで残すときは、いちばん大きいかたまり以外を示す', () => {
  const w = 60, h = 40
  const m = paint(w, h, (x, y) => (x >= 5 && x < 35 && y >= 5 && y < 35) || (x >= 45 && x < 52 && y >= 5 && y < 12))
  const one = S.findIslands(m, w, h, 4, true)
  assert.equal(one.pieces.length, 1)
  assert.equal(one.pieces[0].detached, true)
  assert.equal(one.island[8 * w + 48], 1)
  assert.equal(one.island[20 * w + 20], 0)
  assert.equal(S.findIslands(m, w, h, 4, false).pieces.length, 0, 'ひと続きでなければ、大きさが足りるかたまりは示さない')
})

test('外れる小片: 面積が下限に満たない点は、どの加工でも小さすぎる点として示す', () => {
  const w = 40, h = 40
  const m = paint(w, h, (x, y) => (x >= 5 && x < 30 && y >= 5 && y < 30) || (x >= 35 && x < 37 && y >= 35 && y < 37))
  const r = S.findIslands(m, w, h, 10, false)
  assert.equal(r.pieces.length, 1)
  assert.equal(r.pieces[0].tiny, true)
  assert.equal(r.pieces[0].areaPx, 4)
})

test('細線化: 太い横棒は 1 画素の芯になり、両端が端点になる', () => {
  const w = 40, h = 11
  const m = paint(w, h, (x, y) => x >= 3 && x < 37 && y >= 3 && y < 8)
  const sk = S.skeletonize(m, w, h)
  let n = 0
  for (let x = 0; x < w; x++) {
    let col = 0
    for (let y = 0; y < h; y++) col += sk[y * w + x]
    assert.ok(col <= 1, `列 ${x} の芯の太さ ${col}`)
    n += col
  }
  assert.ok(n > 20)
})

test('閉じていない線: わずかに途切れた輪のすき間を 1 か所だけ見つけ、幅を見積もる', () => {
  const w = 120, h = 120
  const m = paint(w, h, ring(60, 60, 38, 42, (a) => Math.abs(a) < 0.08))
  const r = S.findGaps(m, w, h, { gapPx: 10, maxStrokePx: 20 })
  assert.equal(r.gaps.length, 1)
  const g = r.gaps[0]
  assert.ok(g.x > 90 && g.tx > 90, 'すき間は輪の右側')
  assert.ok(g.gapPx > 4 && g.gapPx < 10, `すき間 ${g.gapPx}`)
})

test('閉じていない線: 閉じた輪・塗った面・近くにほかの線がない線の端は数えない', () => {
  const w = 120, h = 120
  assert.equal(S.findGaps(paint(w, h, ring(60, 60, 38, 42)), w, h, { gapPx: 10, maxStrokePx: 20 }).gaps.length, 0)
  assert.equal(S.findGaps(paint(w, h, (x, y) => x >= 20 && x < 100 && y >= 20 && y < 100), w, h, { gapPx: 10, maxStrokePx: 20 }).gaps.length, 0)
  assert.equal(S.findGaps(paint(w, h, (x, y) => y >= 58 && y < 62 && x >= 10 && x < 110), w, h, { gapPx: 10, maxStrokePx: 20 }).gaps.length, 0)
})

test('閉じていない線: 線の先が別の線に届いていない所（T 字のすき間）を見つける', () => {
  const w = 100, h = 100
  const m = paint(w, h, (x, y) => (y >= 20 && y < 24 && x >= 10 && x < 90) || (x >= 48 && x < 52 && y >= 30 && y < 90))
  const r = S.findGaps(m, w, h, { gapPx: 10, maxStrokePx: 20 })
  assert.equal(r.gaps.length, 1)
  assert.ok(Math.abs(r.gaps[0].x - 50) <= 2)
  assert.equal(S.findGaps(m, w, h, { gapPx: 3, maxStrokePx: 20 }).gaps.length, 0, 'すき間が基準より広ければ数えない')
})

test('線起こし: 穴のある四角は、時計回りの外周と反時計回りの穴の 2 つの輪郭になる', () => {
  const { m, w, h } = maskFrom(['.....', '.###.', '.#.#.', '.###.', '.....'])
  const polys = S.traceContours(m, w, h)
  assert.deepEqual(polys, [[1, 1, 4, 1, 4, 4, 1, 4], [2, 2, 2, 3, 3, 3, 3, 2]])
  assert.ok(S.polyArea(polys[0]) > 0)
  assert.ok(S.polyArea(polys[1]) < 0)
})

test('線起こし: 斜めにだけ接するインクは 1 つの輪郭にまとめる（連結成分の 8 近傍とそろえる）', () => {
  const { m, w, h } = maskFrom(['....', '.#..', '..#.', '....'])
  const polys = S.traceContours(m, w, h)
  assert.equal(polys.length, 1)
  assert.equal(S.polyArea(polys[0]), 2)
})

test('間引き: 階段状の斜めの辺は、許す幅の中で直線になる', () => {
  const stair = []
  for (let i = 0; i < 10; i++) stair.push(i, i, i + 1, i)
  stair.push(10, 10, 0, 10)
  const s = S.simplifyClosed(stair, 1.0)
  assert.ok(s.length / 2 <= 4, `点の数 ${s.length / 2}`)
})

test('path: 座標を mm に直し、左右反転では x を幅から引く', () => {
  const sq = [0, 0, 10, 0, 10, 10, 0, 10]
  assert.equal(S.polyToD(sq, 0.5, 0, false), 'M0 0L5 0L5 5L0 5Z')
  assert.equal(S.polyToD(sq, 0.5, 20, false), 'M20 0L15 0L15 5L20 5Z')
  const smooth = S.polyToD(sq, 1, 0, true)
  assert.ok(!smooth.includes('Q'), '90 度の角は丸めない')
})

test('SVG: 幅と高さを mm で書き、カットは塗りなしの線・ほかは塗りつぶしにする', () => {
  const cut = S.buildSvg([{ d: 'M0 0L1 0L1 1Z', color: '#000000' }], 60, 40.5, 'stroke')
  assert.match(cut, /width="60mm" height="40.5mm" viewBox="0 0 60 40.5"/)
  assert.match(cut, /fill="none" stroke="#000000" stroke-width="0.1"/)
  const fill = S.buildSvg([{ d: 'M0 0L1 0L1 1Z', color: '#808080' }, { d: '', color: '#000' }], 60, 40, 'fill')
  assert.match(fill, /fill="#808080" fill-rule="evenodd"/)
  assert.equal((fill.match(/<path/g) || []).length, 1, '中身のない層は書かない')
})

test('設定: 範囲の外れた値は、加工のしかたの初期値に戻す', () => {
  const o = S.normalizeOptions({ process: 'stamp', widthMm: -3, minLineMm: 'abc', levels: 3, smooth: 'x' })
  assert.equal(o.process, 'stamp')
  assert.equal(o.widthMm, 60)
  assert.equal(o.minLineMm, S.PRESETS.stamp.minLineMm)
  assert.equal(o.levels, 1, 'スタンプは 1 色だけ')
  assert.equal(o.smooth, 'normal')
  assert.equal(S.normalizeOptions({ process: 'nope' }).process, 'cut')
  assert.equal(S.normalizeOptions({ process: 'engrave' }).levels, 2)
  assert.equal(S.normalizeOptions({ threshold: 'auto' }).threshold, null)
})

test('処理する大きさ: 長い辺を上限までに縮め、1mm あたりの画素数も上限までにする', () => {
  assert.deepEqual(S.workingSize(4000, 2000, 500), { w: 2000, h: 1000, scale: 0.5 })
  const small = S.workingSize(3000, 3000, 20)
  assert.equal(small.w, 800, '20mm なら 1mm あたり 40 画素まで')
  assert.deepEqual(S.workingSize(600, 400, 100), { w: 600, h: 400, scale: 1 })
})

test('全体: カットでは、細い線・外れた点・途切れを数え、輪郭線の SVG を mm で作る', () => {
  const w = 400, h = 300
  const m = paint(w, h, (x, y) =>
    ring(150, 150, 100, 112, (a) => Math.abs(a + Math.PI / 2) < 0.05)(x, y) ||
    (y >= 148 && y < 150 && x >= 40 && x < 260) ||
    Math.hypot(x - 340, y - 60) < 14)
  const r = S.run(rgbaOf(m), w, h, { process: 'cut', widthMm: 40 })
  assert.equal(r.mmPerPx, 0.1)
  assert.equal(r.heightMm, 30)
  assert.ok(r.thin.parts.length >= 1, '細い横線')
  assert.equal(r.islands.detached, 1, '離れた丸')
  assert.ok(r.gaps.length >= 1, '輪の途切れ')
  assert.match(r.svg, /width="40mm" height="30mm"/)
  assert.match(r.svg, /fill="none"/)
  assert.equal(r.overlay.length, w * h)
  assert.ok(r.overlay.includes(S.CODE.THIN) && r.overlay.includes(S.CODE.ISLAND))
})

test('全体: 刻印の 2 色は灰色と黒の 2 つの層にし、左右反転も書き出せる', () => {
  const w = 200, h = 100
  const d = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = x >= 20 && x < 80 && y >= 20 && y < 80 ? 20 : x >= 120 && x < 180 && y >= 20 && y < 80 ? 150 : 250
      const j = (y * w + x) * 4
      d[j] = d[j + 1] = d[j + 2] = v; d[j + 3] = 255
    }
  }
  const r = S.run(d, w, h, { process: 'engrave', widthMm: 100, levels: 2, threshold: 80, mirror: true })
  assert.equal(r.thresholds.length, 2)
  assert.match(r.svg, /fill="#808080"/)
  assert.match(r.svg, /fill="#000000"/)
  assert.ok(r.svg.indexOf('#808080') < r.svg.indexOf('#000000'), '薄い色が下')
  assert.ok(r.overlay.includes(S.CODE.LIGHT))
  /* 左右反転: 黒い四角（元は左側 10〜40mm）が右側（60〜90mm）に来る */
  const black = r.svg.split('\n').find((l) => l.includes('#000000'))
  const xs = [...black.matchAll(/[MLQ]\s?(-?[\d.]+)/g)].map((mm) => Number(mm[1]))
  assert.ok(Math.min(...xs) > 55, `x の最小 ${Math.min(...xs)}`)
})

test('全体: 何も描かれていない画像は、空の結果と中身のない SVG になる', () => {
  const w = 50, h = 50
  const r = S.run(rgbaOf(new Uint8Array(w * h)), w, h, { process: 'stamp', widthMm: 10 })
  assert.equal(r.empty, true)
  assert.doesNotMatch(r.svg, /<path/)
})
