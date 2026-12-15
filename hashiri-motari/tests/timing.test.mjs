// ハシリモタリの計算部分 (assets/timing.js) のテスト。node --test hashiri-motari/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const T = require('../assets/timing.js')

// 浮動小数の誤差を許して比べる
const near = (actual, expected, eps = 1e-6) => {
  assert.ok(Math.abs(actual - expected) < eps, `${actual} は ${expected} に近いはず`)
}

// 拍0を時刻10秒、120 BPM (1拍 = 0.5秒) とする地図
const map120 = () => T.makeTempoMap(10, [{ beat: 0, bpm: 120 }])

test('テンポの地図: 拍と時刻を行き来でき、途中でテンポが変わってもつながる', () => {
  const m = map120()
  assert.equal(T.beatToTime(m, 4), 12)
  assert.equal(T.timeToBeat(m, 12), 4)
  // 拍0〜4は60 BPM (1拍1秒)、拍4から120 BPM (1拍0.5秒)
  const m2 = T.makeTempoMap(0, [{ beat: 0, bpm: 60 }, { beat: 4, bpm: 120 }])
  assert.equal(T.beatToTime(m2, 6), 5)
  assert.equal(T.timeToBeat(m2, 5), 6)
  assert.equal(T.bpmAt(m2, 3.9), 60)
  assert.equal(T.bpmAt(m2, 4), 120)
  // 最初のテンポが拍0から始まらない地図は作らない
  assert.throws(() => T.makeTempoMap(0, [{ beat: 2, bpm: 100 }]))
})

test('ズレ: いちばん近いグリッドからの差をミリ秒で返し、補正値の分だけ早めて測る', () => {
  const m = map120()
  // 8分のグリッド (250ms 間隔) で、拍0.5 (10.25秒) から 20ms 遅い打点はもたり +20ms
  const late = T.classifyHit(m, 10.27, { sub: 2 })
  assert.equal(late.valid, true)
  assert.equal(late.beat, 0.5)
  near(late.offsetMs, 20)
  // 拍0 (10秒) より 100ms 早い打点は走り −100ms
  const early = T.classifyHit(m, 9.9, { sub: 1 })
  assert.equal(early.beat, 0)
  near(early.offsetMs, -100)
  // 補正 20ms なら、10.52秒の入力は拍1 (10.5秒) ちょうどとみなす
  const cal = T.classifyHit(m, 10.52, { sub: 1, latencyMs: 20 })
  assert.equal(cal.beat, 1)
  near(cal.offsetMs, 0)
})

test('ズレ: グリッド間隔の40%より離れた打点とちょうど中間は数えず、中間は前のグリッドに付ける', () => {
  const m = map120()
  // 250ms 間隔の 40% = 100ms までは有効
  assert.equal(T.classifyHit(m, 10.1, { sub: 2 }).valid, true)
  const far = T.classifyHit(m, 10.105, { sub: 2 })
  assert.equal(far.valid, false)
  assert.equal(far.reason, 'between')
  // ちょうど中間 (125ms) は前のグリッド (拍0) に付いたうえで判定外
  const mid = T.classifyHit(m, 10.125, { sub: 2 })
  assert.equal(mid.beat, 0)
  near(mid.offsetMs, 125)
  assert.equal(mid.reason, 'between')
})

test('ズレ: カウント中と計測の終わりより後の打点は判定しない', () => {
  const m = map120()
  // 計測は拍4〜8。拍3 (11.5秒) はカウント中、拍9 (14.5秒) は終わりの後
  assert.equal(T.classifyHit(m, 11.5, { startBeat: 4, endBeat: 8 }).reason, 'count-in')
  assert.equal(T.classifyHit(m, 14.5, { startBeat: 4, endBeat: 8 }).reason, 'after-end')
  assert.equal(T.classifyHit(m, 12.01, { startBeat: 4, endBeat: 8 }).valid, true)
  assert.equal(T.classifyHit(m, NaN).valid, false)
})

test('集計: 平均・標本標準偏差・中央値を出し、数値でない値は除く', () => {
  const s = T.stats([-10, 0, 10, 20, NaN])
  assert.equal(s.n, 4)
  assert.equal(s.mean, 5)
  near(s.sd, Math.sqrt(500 / 3))
  assert.equal(s.median, 5)
  assert.equal(s.min, -10)
  assert.equal(s.max, 20)
  assert.deepEqual(T.stats([]), { n: 0, mean: 0, sd: 0, median: 0, min: 0, max: 0 })
})

test('集計: 楽器ごとに表拍・裏拍、前半・後半に分け、判定外や知らない楽器は数えない', () => {
  const hits = []
  // スネアは表拍で、前半 −10ms・後半 −20ms
  for (let b = 0; b < 16; b++) hits.push({ inst: 'snare', beat: b, offsetMs: b < 8 ? -10 : -20, valid: true })
  // キックは裏拍で +2ms
  for (let b = 0; b < 8; b++) hits.push({ inst: 'kick', beat: b + 0.5, offsetMs: 2, valid: true })
  hits.push({ inst: 'kick', beat: 3, offsetMs: 300, valid: false }, { inst: 'cowbell', beat: 1, offsetMs: 0, valid: true }, null)
  const sum = T.summarize(hits, { startBeat: 0, endBeat: 16 })
  assert.equal(sum.valid, 24)
  assert.equal(sum.invalid, 3)
  assert.deepEqual(sum.order, ['kick', 'snare'])
  assert.equal(sum.insts.snare.mean, -15)
  assert.deepEqual(sum.insts.snare.first, { n: 8, mean: -10 })
  assert.deepEqual(sum.insts.snare.second, { n: 8, mean: -20 })
  assert.deepEqual(sum.insts.kick.off, { n: 8, mean: 2 })
  assert.equal(sum.insts.kick.on.n, 0)
  // 見出しはいちばんずれた楽器、提案は走りと後半の変化
  assert.equal(T.headline(sum), 'スネアが平均 −15ms 走っています')
  assert.equal(T.leadLine(sum), 'キックはほぼ拍どおり、スネアは走り気味。')
  const tips = T.tips(sum, { bpm: 100 })
  assert.deepEqual(tips.map((t) => t.title), ['スネアは「待つ」意識で', 'スネアは後半ほど走る'])
  assert.match(tips[0].body, /88 BPM/)
})

test('表示: ズレは符号付きの整数ミリ秒で、0 は ±0ms、数値でなければダッシュ', () => {
  assert.equal(T.fmtMs(-12.4), '−12ms')
  assert.equal(T.fmtMs(7.6), '+8ms')
  assert.equal(T.fmtMs(0.3), '±0ms')
  assert.equal(T.fmtMs(-3.26, true), '−3.3ms')
  assert.equal(T.fmtMs(NaN), '–')
  assert.equal(T.headline(T.summarize([])), '判定できる打点がありませんでした')
})

test('計測の範囲: 終わりは指定秒数のあとの小節の頭まで切り上げ、だんだん速くは指定の拍ごとに上げて上限で止める', () => {
  // 120 BPM で 60秒 = 120拍 = 30小節ちょうど
  assert.equal(T.computeEndBeat(T.makeTempoMap(0, [{ beat: 0, bpm: 120 }]), 4, 60, 4), 124)
  // 61秒 = 122拍 → 31小節に切り上げ
  assert.equal(T.computeEndBeat(T.makeTempoMap(0, [{ beat: 0, bpm: 120 }]), 4, 61, 4), 128)
  // 計測開始 (拍4) から16拍ごとに +4 BPM
  const r = T.rampMap(0, 100, { startBeat: 4, everyBeats: 16, step: 4 })
  assert.equal(T.bpmAt(r, 19), 100)
  assert.equal(T.bpmAt(r, 20), 104)
  assert.equal(T.bpmAt(r, 36), 108)
  near(T.beatToTime(r, 20), 12)
  assert.equal(T.bpmAt(r, 100000), T.BPM_MAX)
})

test('遅れの補正: 最初の数打を捨てて外れ値を除いた中央値を使い、打点が少なすぎるときは使わない', () => {
  // 最初の4打 (100ms) は捨て、500ms の外れ値は除く
  const r = T.calibrate([100, 100, 100, 100, 30, 32, 28, 31, 29, 30, 33, 27, 500])
  assert.equal(r.ok, true)
  assert.equal(r.latencyMs, 30)
  assert.equal(r.n, 8)
  assert.deepEqual(T.calibrate([1, 2, 3]), { ok: false, reason: 'few', n: 0 })
  // 範囲 (−200〜400ms) を超える値は使わない
  assert.equal(T.calibrate(Array(12).fill(450)).reason, 'range')
})

test('メトロノームの予約: 呼ぶたびに未予約のクリックだけを返し、小節の頭を区別して終わりで止まる', () => {
  // 60 BPM、8分グリッド (裏のクリックは鳴らさない)、拍4で終わり
  const s = T.makeScheduler(T.makeTempoMap(0, [{ beat: 0, bpm: 60 }]), { sub: 2, endBeat: 4 })
  const first = s.pull(2.6)
  assert.deepEqual(first.map((c) => [c.beat + 0, c.time, c.kind]), [[0, 0, 'bar'], [1, 1, 'beat'], [2, 2, 'beat']])
  const rest = s.pull(100)
  assert.deepEqual(rest.map((c) => [c.beat, c.kind]), [[3, 'beat'], [4, 'bar']])
  assert.deepEqual(s.pull(200), [])
})

test('MIDI: ノートオンとベロシティ0のノートオフを読み分け、General MIDI の音番号を楽器に割り当てる', () => {
  assert.deepEqual(T.parseMidi([0x99, 38, 100]), { type: 'on', note: 38, vel: 100, ch: 10 })
  assert.equal(T.parseMidi([0x99, 38, 0]).type, 'off')
  assert.equal(T.parseMidi([0xF8]), null)
  assert.equal(T.parseMidi(null), null)
  assert.equal(T.noteToInst(36), 'kick')
  assert.equal(T.noteToInst(38), 'snare')
  // 上書きの割り当てが既定より優先され、ignore は数えない
  assert.equal(T.noteToInst(38, { 38: 'ignore' }), null)
  assert.equal(T.noteToInst(26, { 26: 'tom' }), 'tom')
  assert.deepEqual(T.notesFor('kick', {}), [35, 36])
})

test('保存値: 壊れた設定は既定値に戻し、範囲外の数値は範囲に収め、知らない値は捨てる', () => {
  assert.deepEqual(T.normalizeSettings('garbage'), T.DEFAULTS)
  assert.deepEqual(T.normalizeSettings(null), T.DEFAULTS)
  const s = T.normalizeSettings({ bpm: 999, src: 'bad', drill: 'nope', dur: 45, lat: { midi: 1000, mic: 'x' }, map: { 38: 'tom', x: 'kick', 200: 'kick', 40: 'mic' } })
  assert.equal(s.bpm, T.BPM_MAX)
  assert.equal(s.src, 'key')
  assert.equal(s.drill, '8beat')
  assert.equal(s.dur, 60)
  assert.deepEqual(s.lat, { midi: T.LAT_MAX, mic: 0, key: 0 })
  assert.deepEqual(s.map, { 38: 'tom' })
  // 既定値のオブジェクトを書き換えない
  assert.deepEqual(T.DEFAULTS.map, {})
})

test('保存値: 履歴は壊れた項目だけを捨て、前回の計測は保存の形と往復できる', () => {
  const meta = { d: '2026-12-01T00:00:00Z', drill: '8beat', src: 'key', bpm: 100, n: 2 }
  const hist = T.normalizeHistory([meta, { d: 'x' }, null, { ...meta, bpm: 999 }, { ...meta, bpmEnd: 'fast' }])
  assert.equal(hist.length, 1)
  assert.equal(hist[0].bpmEnd, 100)
  assert.equal(hist[0].sub, 2)
  assert.deepEqual(T.normalizeHistory('broken'), [])

  const hits = [
    { inst: 'snare', beat: 4.0004, offsetMs: -12.34, valid: true },
    { inst: 'kick', beat: 5, offsetMs: 3, valid: false }
  ]
  const packed = JSON.parse(JSON.stringify(T.packLast(meta, hits, 4, 8)))
  assert.deepEqual(packed.hits, [[1, 4, -12.3]])
  const last = T.normalizeLast(packed)
  assert.deepEqual(last.hits, [{ inst: 'snare', beat: 4, offsetMs: -12.3, valid: true }])
  assert.equal(last.startBeat, 4)
  assert.equal(last.endBeat, 8)
  // 範囲が逆・長すぎる・打点が配列でない保存値は読まない
  assert.equal(T.normalizeLast({ ...packed, endBeat: 2 }), null)
  assert.equal(T.normalizeLast({ ...packed, endBeat: 4 + T.LAST_MAX_SPAN + 1 }), null)
  assert.equal(T.normalizeLast({ ...packed, hits: 'x' }), null)
  assert.equal(T.normalizeLast(null), null)
})
