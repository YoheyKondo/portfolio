// 偽のブラウザで game.js を動かし、6 回の戦いを最後まで通すテスト（描画は何もしない偽の canvas）。
// 自動の操作: 敵が光ったら下スワイプ（見切り）、高い所の敵にはジャンプ、ほかはタップ、ときどきダッシュ
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const app = new URL('../', import.meta.url)
const FILES = ['assets/sprites.js', 'assets/rules.js', 'assets/fx.js', 'assets/game.js']

function fakeCtx() {
  const grad = { addColorStop() {} }
  const target = { createLinearGradient: () => grad, createRadialGradient: () => grad, measureText: () => ({ width: 10 }) }
  return new Proxy(target, {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: () => true,
  })
}
function boot(reduce = false) {
  const els = new Map()
  const stored = {}
  const el = (id) => ({
    id, textContent: '', innerHTML: '', hidden: false, dataset: {}, children: [], childElementCount: 0, tabIndex: 0, width: 0, height: 0, offsetWidth: 1,
    style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, addEventListener() {}, append(...a) { this.children.push(...a) }, appendChild(c) { this.children.push(c); this.childElementCount = this.children.length; return c },
    focus() {}, setPointerCapture() {}, querySelector: () => null, closest: () => null, getContext: () => fakeCtx(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844 }),
  })
  const win = {
    console, Math, JSON, Promise, Set, Map, Array, Object, Number, String, Error,
    location: { search: '?debug' }, navigator: {}, performance: { now: () => 0 }, devicePixelRatio: 2,
    localStorage: { getItem: (k) => stored[k] ?? null, setItem: (k, v) => { stored[k] = v } },
    requestAnimationFrame() {}, setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, addEventListener() {},
    YM_AUDIO: { unlock() {}, play() {}, music() {}, setMuted() {} },
    matchMedia: () => ({ matches: reduce }),
    Image: class { set src(v) { this.width = 1024; this.height = 400; queueMicrotask(() => this.onload && this.onload()) } },
    document: {
      getElementById: (id) => { if (id === 'gate') return null; if (!els.has(id)) els.set(id, el(id)); return els.get(id) },
      querySelector: () => null, querySelectorAll: () => [], createElement: () => el('x'), addEventListener() {}, body: el('body'),
    },
  }
  win.window = win
  const ctx = vm.createContext(win)
  for (const f of FILES) vm.runInContext(readFileSync(new URL(f, app), 'utf8'), ctx, { filename: f })
  return { win, els, stored }
}

function autoPlay(D, frames) {
  let k = 0
  for (let i = 0; i < frames; i++) {
    const G = D.G
    if (G.phase === 'done') return i
    const P = D.P
    const alive = G.enemies.filter((e) => !e.dead && e.spawnT > 0.3)
    if (i % 6 === 0 && alive.length) {
      const danger = alive.find((e) => e.st === 'tell' && Math.abs(e.x - P.x) < 220)
      const high = alive.find((e) => e.y < 330)
      if (G.gauge >= 100) D.act('hold')
      else if (danger && k++ % 2 === 0) D.act('down')
      else if (high && P.ground && i % 30 === 0) D.act('up')
      else if (!P.ground) D.act('tap')
      else if (i % 90 === 0) D.act(alive[0].x < P.x ? 'left' : 'right')
      else D.act('tap')
    }
    D.step(1)
  }
  return frames
}

test('6 回の戦いを最後まで通すと、結果の画面が出て、自己ベストが保存される', async () => {
  const { win, els, stored } = boot()
  await new Promise((r) => setTimeout(r, 20))
  const D = win.yubiDebug
  assert.ok(D, '?debug で動作確認の口が出る')
  for (const id of ['a', 'c', 'f']) {
    D.start(id)
    // 倒されずに最後まで行けるように体力を多くする（ここで確かめるのは、戦いが順に進んで終わること）
    D.G.hp = D.G.maxHp = 99
    const used = autoPlay(D, 60 * 60 * 8)
    const G = D.G
    assert.equal(G.phase, 'done', `${id}: 終わらない（${used} こま、戦い ${G.battle + 1}）`)
    assert.equal(G.cleared, true)
    assert.equal(G.battle, 5)
    assert.ok(G.score > 1000, `${id}: 点数 ${G.score}`)
    assert.ok(G.maxCombo >= 3)
    assert.equal(els.get('result').hidden, false, '結果の画面が出る')
    const save = JSON.parse(stored['yubi-mai-v1'])
    assert.equal(save.best[id], G.score)
    assert.equal(save.lastChar, id)
  }
})

test('体力がなくなると倒れて、結果の画面に「ここまで」と困った顔が出る', async () => {
  const { win, els } = boot()
  await new Promise((r) => setTimeout(r, 20))
  const D = win.yubiDebug
  D.start('b')
  D.step(100)
  D.G.hp = 1
  D.spawn('hop', 1)
  // 何もしないで当たるのを待つ
  for (let i = 0; i < 60 * 20 && D.G.phase !== 'done'; i++) D.step(1)
  assert.equal(D.G.phase, 'done')
  assert.equal(D.G.cleared, false)
  assert.equal(els.get('resHead').textContent, 'ここまで')
  assert.equal(els.get('resFace').dataset.char, 'b')
})

test('見切り: 敵の体当たりの直前に下スワイプすると、当たらずにスローと会心になる', async () => {
  const { win } = boot()
  await new Promise((r) => setTimeout(r, 20))
  const D = win.yubiDebug
  D.start('d')
  D.step(100)
  D.G.enemies.length = 0
  D.spawn('hop', 1)
  const e = D.G.enemies[0]
  e.x = D.P.x + 130
  e.spawnT = 1
  e.cool = 0
  let dodged = false
  for (let i = 0; i < 60 * 6; i++) {
    if (!dodged && e.st === 'go') { D.act('down'); dodged = true }
    D.step(1)
    if (D.G.perfects) break
  }
  assert.equal(D.G.perfects, 1)
  assert.equal(D.P.crit, true)
  assert.equal(D.G.hp, D.G.maxHp)
  assert.ok(D.fx.slowLeft > 0)
})

test('端末で動きを減らす設定にしていると、当たっても画面が揺れない', async () => {
  for (const reduce of [false, true]) {
    const { win } = boot(reduce)
    await new Promise((r) => setTimeout(r, 20))
    const D = win.yubiDebug
    D.start('c')
    D.step(100)
    D.G.enemies.length = 0
    D.spawn('puff', 1)
    const e = D.G.enemies[0]
    e.x = D.P.x + 60
    e.y = 470
    e.spawnT = 1
    D.act('tap')
    let maxShake = 0
    for (let i = 0; i < 30; i++) { D.step(1); maxShake = Math.max(maxShake, D.fx.trauma) }
    assert.ok(D.G.combo >= 1, '攻撃が当たる')
    if (reduce) assert.equal(maxShake, 0)
    else assert.ok(maxShake > 0)
  }
})
