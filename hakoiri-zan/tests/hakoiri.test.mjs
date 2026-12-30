// ハコイリ算の計算 (assets/hakoiri.js) のテスト。node --test hakoiri-zan/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const H = require('../assets/hakoiri.js')

const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a} ≠ ${b}`)

const base = {
  total: 8, active: 8, moe: false, quant: 'q4', layers: 32, kvHeads: 8, headDim: 128,
  kvType: 'f16', ctxK: 32, memType: 'gpu', memGB: 24, bandwidth: 1000,
}

test('重みは「総パラメータ数 × 実効ビット数 ÷ 8」GB で、4ビット前後は実効4.8ビットで数える', () => {
  const r = H.estimate(base)
  near(r.weights, 8 * 4.8 / 8, '8B・4ビット前後')
  near(H.estimate({ ...base, quant: 'f16' }).weights, 16, '8B・16ビット')
})

test('KV キャッシュは 2 × 層 × KV ヘッド × 次元 × 精度 × トークン数で、文脈の長さに比例する', () => {
  assert.equal(H.kvBytesPerToken(32, 8, 128, 2), 131072)
  const r32 = H.estimate(base)
  near(r32.kv, 131072 * 32768 / 1e9, '32k')
  const r128 = H.estimate({ ...base, ctxK: 128 })
  near(r128.kv, r32.kv * 4, '128k は 32k の4倍')
  const q8 = H.estimate({ ...base, kvType: 'q8' })
  near(q8.kv, r32.kv * 1.0625 / 2, 'KV を8ビットにすると約半分')
})

test('余裕分は 1GB ＋ 重みの5%で、使用量は重み・KV キャッシュ・余裕分の合計', () => {
  const r = H.estimate(base)
  near(r.overhead, 1 + r.weights * 0.05, '余裕分')
  near(r.used, r.weights + r.kv + r.overhead, '合計')
})

test('使える上限は、統合メモリが容量の75%、GPU 専用が 0.5GB 引き、メインメモリだけが80%', () => {
  near(H.estimate({ ...base, memType: 'unified', memGB: 32 }).cap, 24, '統合メモリ 32GB')
  near(H.estimate({ ...base, memType: 'gpu', memGB: 24 }).cap, 23.5, 'GPU 24GB')
  near(H.estimate({ ...base, memType: 'cpu', memGB: 64 }).cap, 51.2, 'メインメモリ 64GB')
  assert.equal(H.usableGB('gpu', 0.2), 0, '上限は負にならない')
})

test('上限の9割までは「載る」、上限までは「ぎりぎり」、超えたら「載らない」', () => {
  // 既定（統合メモリ 32GB・総30B 稼働3B の MoE・4ビット前後・32k）は 23.1GB / 上限 24GB でぎりぎり
  const d = H.estimate(H.DEFAULTS)
  assert.equal(d.state, 'tight')
  assert.equal(H.estimate({ ...H.DEFAULTS, memGB: 64 }).state, 'fit')
  assert.equal(H.estimate({ ...H.DEFAULTS, memGB: 24 }).state, 'over')
})

test('MoE ではメモリは総パラメータ数で、速度は稼働パラメータ数で決まる', () => {
  const moe = H.estimate({ ...base, total: 30, active: 3, moe: true })
  const dense3 = H.estimate({ ...base, total: 3, active: 3, moe: false })
  near(moe.weights, 30 * 4.8 / 8, '重みは総数で')
  near(moe.speed.empty, dense3.speed.empty, '文脈が空のときの速さは稼働3Bの密なモデルと同じ')
})

test('速度は 帯域 × 0.6 ÷ 1トークンごとに読む量 で、文脈が満杯なら KV キャッシュの分だけ遅い', () => {
  const r = H.estimate({ ...base, bandwidth: 120 })
  near(r.speed.empty, 120 * 0.6 / 4.8, '空のとき')
  near(r.speed.full, 120 * 0.6 / (4.8 + r.kv), '満杯のとき')
  assert.ok(r.speed.full < r.speed.empty)
})

test('最大の文脈長は、上限から重みと余裕分を引いた残りを1トークンの KV キャッシュで割った長さ', () => {
  const r = H.estimate(base)
  const expected = Math.floor((r.cap - r.weights - r.overhead) * 1e9 / r.perToken)
  assert.equal(r.maxCtxTokens, expected)
  assert.equal(H.estimate({ ...base, total: 100 }).maxCtxTokens, 0, '重みだけで上限を超えれば 0')
})

test('MoE でなければ稼働パラメータは総数と同じにし、MoE でも総数を超えない', () => {
  assert.equal(H.normalize({ ...base, moe: false, active: 2 }).active, 8)
  assert.equal(H.normalize({ ...base, moe: true, active: 50 }).active, 8)
  assert.equal(H.normalize({ ...base, moe: true, active: 2 }).active, 2)
})

test('壊れた入力は既定値か範囲の端に寄せ、知らない選択肢は既定に戻す', () => {
  const s = H.normalize({ total: 'abc', quant: 'q99', memType: 'x', memGB: -5, ctxK: 1e9, layers: 3.6, kvType: null })
  assert.equal(s.total, H.DEFAULTS.total)
  assert.equal(s.quant, 'q4')
  assert.equal(s.memType, 'unified')
  assert.equal(s.memGB, H.LIMITS.memGB[0])
  assert.equal(s.ctxK, H.LIMITS.ctxK[1])
  assert.equal(s.layers, 4)
  assert.equal(s.kvType, 'f16')
  assert.equal(s.classId, 'custom')
  assert.doesNotThrow(() => H.estimate(null))
  assert.doesNotThrow(() => H.estimate({ memGB: '' }))
})

test('載らないときは、載る量子化の段階・載る文脈の長さ・KV キャッシュの8ビット化を提案する', () => {
  const tips = H.suggestions(H.DEFAULTS)
  const quant = tips.find(t => t.kind === 'quant')
  assert.equal(quant.quant.id, 'q3', '一段下の3ビット前後で載る')
  assert.equal(quant.result.state, 'fit')
  const ctx = tips.find(t => t.kind === 'ctx')
  assert.ok(ctx && ctx.ctxK < 32, '文脈を縮める案がある')
  assert.equal(ctx.result.state, 'fit')
  assert.ok(tips.some(t => t.kind === 'kv'))
  assert.deepEqual(H.suggestions({ ...H.DEFAULTS, memGB: 128 }), [], '載るときは提案しない')
})

test('逆算は区分ごと・量子化ごとに判定し、大きいビット数ほど使用量が多い', () => {
  const rv = H.reverse(H.DEFAULTS)
  assert.equal(rv.rows.length, H.SIZE_CLASSES.length)
  for (const row of rv.rows) {
    assert.equal(row.cells.length, H.REVERSE_QUANTS.length)
    for (let i = 1; i < row.cells.length; i++) assert.ok(row.cells[i].used > row.cells[i - 1].used)
  }
  const small = rv.rows.find(r => r.cls.id === 'd3')
  assert.ok(small.cells.every(c => c.state === 'fit'), '3B級は 32GB の統合メモリにどの段階でも載る')
})

test('密なモデルで載る大きさの上限は、その大きさで上限ちょうどになり、メモリが増えるほど大きい', () => {
  const m = { ...H.DEFAULTS }
  const b4 = H.maxDenseB(m, 'q4')
  const b8 = H.maxDenseB(m, 'q8')
  assert.ok(b4 > b8, '4ビットのほうが大きいモデルまで載る')
  assert.ok(H.maxDenseB({ ...m, memGB: 64 }, 'q4') > b4)
  // 求めた大きさで、使用量が上限にほぼ一致する
  const shape = H.denseShape(b4)
  const w = b4 * 4.8 / 8
  const used = w + 1 + w * 0.05 + 2 * shape * 2 * 32 * 1024 / 1e9
  near(used, 24, '上限ちょうど', 1e-3)
  assert.equal(H.maxDenseB({ ...m, memType: 'gpu', memGB: 1 }, 'q4'), 0, '余裕分だけで超えれば 0')
})

test('密なモデルの形は、区分の代表値を通り、あいだは直線でつながる', () => {
  assert.equal(H.denseShape(8), 32 * 8 * 128)
  assert.equal(H.denseShape(70), 80 * 8 * 128)
  near(H.denseShape(11), (32 * 8 * 128 + 40 * 8 * 128) / 2, '8B と 14B の中間')
})

test('条件はクエリにして読み戻せ、知らないキーや壊れた値は無視・補正する', () => {
  const s = { ...H.DEFAULTS, total: 14, active: 14, moe: false, quant: 'q8', memType: 'gpu', memGB: 16 }
  const back = H.fromQuery(`?${H.toQuery(s)}`)
  assert.deepEqual(back, H.normalize(s))
  assert.equal(H.fromQuery(''), null)
  assert.equal(H.fromQuery('?foo=1&bar=2'), null)
  const broken = H.fromQuery('?t=%E0%A4&g=abc&q=zzz&m=gpu')
  assert.equal(broken.memType, 'gpu')
  assert.equal(broken.total, H.DEFAULTS.total)
  assert.equal(broken.memGB, H.DEFAULTS.memGB)
  assert.equal(broken.quant, 'q4')
})

test('コピー用の文に、判定・使用量と上限・目安である旨が入る', () => {
  const text = H.summary(H.DEFAULTS)
  assert.match(text, /ぎりぎり/)
  assert.match(text, /使用 23\.1GB ／ 上限 24\.0GB/)
  assert.match(text, /保証するものではありません/)
})

test('表示の書式：GB は小数1桁、文脈は k トークン、速度は10未満なら小数1桁', () => {
  assert.equal(H.fmtGB(3.14159), '3.1')
  assert.equal(H.fmtGB(140.4), '140')
  assert.equal(H.fmtGB(Infinity), '—')
  assert.equal(H.fmtCtx(32768), '32k')
  assert.equal(H.fmtCtx(5000), '4.8k')
  assert.equal(H.fmtCtx(0), '0')
  assert.equal(H.fmtTps(3.84), '3.8')
  assert.equal(H.fmtTps(40.2), '40')
  assert.equal(H.fmtTps(0), '—')
  assert.equal(H.fmtB(24.9), '24')
  assert.equal(H.speedWord(40), '快適')
  assert.equal(H.speedWord(2), 'とても遅い')
})
