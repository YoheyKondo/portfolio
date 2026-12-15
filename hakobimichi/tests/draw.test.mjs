// ハコビミチの曲がり角の平面図 (assets/draw.js) のテスト。npm test (node --test) か node --test 'hakobimichi/tests/*.test.mjs' で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const HK = require('../assets/judge.js')
const HKDraw = require('../assets/draw.js')

// viewBox の幅・高さと、荷物の多角形の頂点を取り出す
const viewBox = (svg) => svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).slice(1).map(Number)
const polygon = (svg) => svg.match(/<polygon points="([^"]+)"/)[1].split(' ').map((p) => p.split(',').map(Number))

test('cornerSVG: 1つの <svg> 要素を返し、荷物を4つの頂点の多角形で描く', () => {
  const svg = HKDraw.cornerSVG(HK.cornerFit(90, 90, 60, 130))
  assert.match(svg, /^<svg viewBox="0 0 [\d.]+ [\d.]+" xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>/)
  assert.ok(svg.endsWith('</svg>'))
  assert.equal(polygon(svg).length, 4)
})

test('cornerSVG: 荷物の頂点はすべて viewBox の内側に収まる', () => {
  for (const [A, B, p, q] of [[90, 90, 60, 130], [84, 79, 60, 125], [90, 200, 90, 150], [200, 90, 90, 150]]) {
    const svg = HKDraw.cornerSVG(HK.cornerFit(A, B, p, q))
    const [vw, vh] = viewBox(svg)
    for (const [x, y] of polygon(svg)) {
      assert.ok(x >= 0 && x <= vw && y >= 0 && y <= vh, `(${x}, ${y}) が viewBox 0 0 ${vw} ${vh} の外`)
    }
  }
})

test('cornerSVG: 通る荷物と通らない荷物を塗り分ける', () => {
  const ok = HKDraw.cornerSVG(HK.cornerFit(90, 90, 60, 130))
  const ng = HKDraw.cornerSVG(HK.cornerFit(90, 90, 60, 140))
  assert.match(ok, /<polygon [^>]*fill="var\(--kraft\)"/)
  assert.match(ng, /<polygon [^>]*fill="color-mix\(in srgb,var\(--ng\) 60%,var\(--kraft\)\)"/)
})

test('cornerSVG: 寸法のラベルは入力した幅 (余裕を引く前) と、荷物の「奥行×長さ」を出す', () => {
  const fit = HK.cornerFit(90, 90, 60, 130)
  const svg = HKDraw.cornerSVG(fit, { rawA: 96, rawB: 95 })
  assert.match(svg, />手前 96cm</)
  assert.match(svg, />先 95cm</)
  assert.match(svg, />60×130</)
  // rawA・rawB がなければ判定に使った幅を出す
  assert.match(HKDraw.cornerSVG(fit), />手前 90cm</)
})

test('cornerSVG: ラベルの文字列は HTML として解釈されないようエスケープする', () => {
  const svg = HKDraw.cornerSVG(HK.cornerFit(90, 90, 60, 130), { label: '<b>&"\'' })
  assert.ok(svg.includes('&lt;b&gt;&amp;&quot;&#39;</text>'))
  assert.ok(!svg.includes('<b>'))
})
