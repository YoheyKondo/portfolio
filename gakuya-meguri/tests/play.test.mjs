// 本体 (assets/game.js) を、画面のない偽のブラウザの中で動かして、劇場を最初から最後まで進められることを確かめる。
// 操作は ?debug の window.gakuyaDebug から入力を差し替えて送る（人がボタンを押すのと同じ道筋を通る）。
// Why not ブラウザで実際に遊ぶテスト: ヘッドレスのブラウザが CI にないため。描画は確かめず、進行と当たりだけを見る
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const app = new URL('../', import.meta.url)
const FILES = ['assets/sprites.js', 'assets/rules.js', 'assets/map.js', 'assets/audio.js', 'assets/game.js']

function el() {
  const e = {
    textContent: '', hidden: false, dataset: {}, width: 0, height: 0, src: '', offsetWidth: 0,
    style: { setProperty() {}, transform: '' },
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, addEventListener() {}, appendChild() {}, focus() {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    getContext: () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true } }),
  }
  return e
}

function boot(saved) {
  const els = new Map()
  const timers = []
  const store = new Map(saved ? [['gakuya-meguri-v1', saved]] : [])
  const win = {
    console,
    Math, JSON, Promise, Set, Map, Array, Object, Number, String, URLSearchParams, Proxy, HTMLElement: class {},
    location: { search: '?debug' },
    navigator: {},
    performance: { now: () => 0 },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    requestAnimationFrame() {},
    setTimeout: (fn) => { timers.push(fn); return timers.length },
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    addEventListener() {},
    getSelection: () => null,
    Image: class { set src(v) { this._s = v; Promise.resolve().then(() => this.onload && this.onload()) } get src() { return this._s } },
    document: {
      querySelector: (s) => { if (!els.has(s)) els.set(s, el()); return els.get(s) },
      querySelectorAll: () => [],
      createElement: () => el(),
      addEventListener() {},
      body: el(),
      hidden: false,
    },
  }
  win.window = win
  const ctx = vm.createContext(win)
  for (const f of FILES) vm.runInContext(readFileSync(new URL(f, app), 'utf8'), ctx, { filename: f })
  return { win, store, flush: () => { while (timers.length) timers.shift()() } }
}

async function start(saved) {
  const env = boot(saved)
  await new Promise((r) => setTimeout(r, 0))
  const D = env.win.gakuyaDebug
  assert.equal(D.mode, 'title')
  return { ...env, D }
}

// 入力を frames 刻みのあいだ押し続ける
function hold(env, frames, input) {
  env.D.run(frames, input)
  env.flush()
  env.D.skipTalk()
}
// 1 刻みだけ押して離す
function tap(env, act) {
  hold(env, 1, { [act]: true })
  hold(env, 2, {})
}
// 体の左端が x（点）になるまで歩く
function walkTo(env, x, extra = {}) {
  for (let i = 0; i < 900; i++) {
    const P = env.D.P
    const dx = x - P.x
    if (Math.abs(dx) < 1.2) return
    hold(env, 1, Object.assign({ [dx > 0 ? 'right' : 'left']: true }, extra))
  }
  assert.fail(`x=${x} まで歩けなかった（いま ${env.D.P.x}）`)
}
const T = 16
// ソラの 2 段ジャンプで、右上の段へ上がる（1 段目の頂上近くで 2 段目を押し、右へ寄せる）
function doubleJump(env) {
  hold(env, 2, {})
  hold(env, 1, { jump: true })
  hold(env, 15, { jump: true })
  hold(env, 1, {})
  hold(env, 1, { jump: true, right: true })
  hold(env, 40, { jump: true, right: true })
  hold(env, 20, { right: true })
}

test('はじめると、ソラがロビーに立ち、会話のあとに動かせる', async () => {
  const env = await start()
  env.D.begin(true)
  assert.equal(env.D.mode, 'play')
  assert.equal(env.D.L.id, 'lobby')
  assert.equal(env.D.cur, 'sora')
  hold(env, 30, {})
  assert.ok(env.D.P.onGround, '床に立っている')
})

test('劇場を最初から最後まで進められる（仲間 2 人・欠片 3 つ・舞台の影）', async () => {
  const env = await start()
  const { D } = env
  D.begin(true)
  hold(env, 20, {})

  // ロビーから右へ出て廊下へ
  walkTo(env, 21 * T)
  hold(env, 40, { right: true })
  assert.equal(D.L.id, 'hall')

  // 楽屋 1 でカナデが仲間になる
  walkTo(env, 7 * T + 2)
  tap(env, 'look')
  assert.equal(D.L.id, 'gakuyaA')
  walkTo(env, 7 * T)
  tap(env, 'look')
  assert.deepEqual([...D.save.joined], ['sora', 'kanade'])
  assert.equal(D.cur, 'kanade')

  // 楽屋 1 のひびの壁を崩して、のど飴を拾う
  walkTo(env, 12 * T)
  tap(env, 'skill')
  hold(env, 30, {})
  assert.equal(D.L.grid[8][14], '.', 'ひびの壁が崩れた')
  walkTo(env, 15 * T)
  hold(env, 30, { right: true })
  assert.ok(D.save.flags['item:gakuyaA:0'], 'のど飴を拾った')

  // 廊下へもどり、右端のひびの壁を崩して倉庫へ
  walkTo(env, 1 * T + 2)
  tap(env, 'look')
  assert.equal(D.L.id, 'hall')
  walkTo(env, 35 * T)
  hold(env, 60, {})
  tap(env, 'skill')
  hold(env, 30, {})
  assert.ok(D.save.flags['t:hall:38,9'], '廊下のひびの壁が崩れた')
  hold(env, 120, { right: true })
  assert.equal(D.L.id, 'storage')

  // 箱を踏み板まで押すと、格子が開く
  walkTo(env, 2 * T)
  const box1 = D.L.boxes[0]
  for (let i = 0; i < 400 && box1.x < 10 * T; i++) hold(env, 1, { right: true })
  hold(env, 2, {})
  assert.ok(D.L.gateOpen, '箱が踏み板に乗って格子が開いた')
  // 箱を跳び越えて、開いた格子の向こうへ
  hold(env, 1, { jump: true, right: true })
  hold(env, 40, { jump: true, right: true })
  hold(env, 20, { right: true })
  assert.ok(D.L.gateOpen, '跳び越えても箱は踏み板の上に残る')

  // 奥の箱を引き出して棚の手前に置き、ソラの 2 段ジャンプで棚に上がる
  walkTo(env, 27 * T - 12 - 0.5)
  const deep = D.L.boxes[1]
  for (let i = 0; i < 400 && deep.x > 16 * T; i++) hold(env, 1, { left: true, look: true })
  assert.ok(deep.x <= 16 * T, `箱を引き出せた（x=${deep.x}）`)
  // 箱の上に乗る
  D.use('sora')
  walkTo(env, deep.x - 14)
  hold(env, 1, { jump: true, right: true })
  hold(env, 10, { jump: true, right: true })
  hold(env, 30, { jump: true })
  assert.ok(D.P.onGround && D.P.y + D.P.h <= deep.y + 0.5, '箱の上に乗った')
  doubleJump(env)
  walkTo(env, 23 * T)
  assert.ok(D.save.flags['item:storage:0'], '鍵を拾った')
  assert.ok(D.save.flags['item:storage:1'], '1 つ目の欠片を拾った')

  // 楽屋 2 の鍵を開けて、アカリが仲間になる
  D.room('hall', 17, 10)
  tap(env, 'look')
  assert.equal(D.L.id, 'gakuyaB')
  walkTo(env, 7 * T)
  tap(env, 'look')
  assert.deepEqual([...D.save.joined], ['sora', 'kanade', 'akari'])
  // 声の輪で影の幕を払い、のど飴を拾う
  walkTo(env, 10 * T)
  tap(env, 'skill')
  hold(env, 50, {})
  assert.equal(D.L.grid[9][12], '.', '影の幕が消えた')

  // 二階の客席: カナデで壁、アカリで幕、ソラで高い棚の欠片
  D.room('hall', 30, 3)
  tap(env, 'look')
  assert.equal(D.L.id, 'balcony')
  D.use('kanade')
  walkTo(env, 13 * T)
  tap(env, 'skill')
  hold(env, 30, {})
  assert.equal(D.L.grid[10][16], '.')
  D.use('akari')
  walkTo(env, 25 * T)
  tap(env, 'skill')
  hold(env, 50, {})
  assert.equal(D.L.grid[10][28], '.')
  D.use('sora')
  walkTo(env, 27 * T)
  hold(env, 2, {})
  hold(env, 1, { jump: true, right: true })
  hold(env, 18, { jump: true, right: true })
  hold(env, 20, {})
  assert.ok(D.P.onGround && D.P.y + D.P.h <= 9 * T + 0.5, '低い段に乗った')
  doubleJump(env)
  assert.ok(D.save.flags['item:balcony:0'], '2 つ目の欠片を拾った')

  // 倉庫の影の幕を払って、奈落へ
  D.room('storage', 24, 10)
  D.use('akari')
  tap(env, 'skill')
  hold(env, 50, {})
  assert.equal(D.L.grid[7][28], '.', '倉庫の幕が消えた')
  D.use('sora')
  hold(env, 1, { jump: true })
  hold(env, 30, { jump: true, right: true })
  walkTo(env, 29 * T + 2)
  tap(env, 'look')
  assert.equal(D.L.id, 'naraku')

  // 奈落: 屋根の下の箱を踏み板まで引くと格子が開く
  walkTo(env, 15 * T - 12 - 0.5)
  const nbox = D.L.boxes[0]
  for (let i = 0; i < 400 && nbox.x > 8 * T; i++) hold(env, 1, { left: true, look: true })
  hold(env, 2, {})
  assert.ok(D.L.gateOpen, '格子が開いた')
  // 箱の上を跳び越えて右へ
  hold(env, 1, { jump: true, right: true })
  hold(env, 40, { jump: true, right: true })
  assert.ok(D.L.gateOpen, '箱は踏み板の上に残る')
  // 箱をしまう屋根の上に乗って、格子の向こうへ
  walkTo(env, 220)
  hold(env, 2, {})
  hold(env, 1, { jump: true, right: true })
  hold(env, 30, { jump: true, right: true })
  walkTo(env, 32 * T)
  assert.ok(D.save.flags['item:naraku:0'], '3 つ目の欠片を拾った')

  // ロビーの舞台への扉が開き、舞台の影を倒すとエンディング
  D.room('lobby', 12, 10)
  tap(env, 'look')
  assert.equal(D.L.id, 'stage')
  assert.ok(D.L.boss, '舞台に影がいる')
  D.L.boss.hp = 3
  D.L.boss.x = D.P.x + 20
  for (let i = 0; i < 200 && !D.L.boss.dead; i++) {
    D.L.boss.x = D.P.x + 16
    D.L.boss.t = 0
    D.P.invT = 99
    hold(env, 1, { attack: true })
    hold(env, 8, {})
  }
  assert.ok(D.L.boss.dead, '影を倒した')
  env.flush()
  D.skipTalk()
  env.flush()
  assert.equal(D.mode, 'ending')
  assert.equal(D.save.cleared, true)
})

test('箱を奥へ押しこんでしまっても、部屋を出て入り直せば元の場所に戻る', async () => {
  const env = await start()
  const { D } = env
  D.begin(true)
  D.room('naraku', 13, 10)
  hold(env, 10, {})
  hold(env, 120, { right: true })
  const box = D.L.boxes[0]
  assert.ok(box.x > 15 * T, '奥へ入った')
  D.room('naraku', 13, 10)
  assert.equal(D.L.boxes[0].x, 15 * T)
})

test('鍵がないと楽屋 2 に、欠片が足りないと舞台に入れない', async () => {
  const env = await start()
  const { D } = env
  D.begin(true)
  D.room('hall', 17, 10)
  tap(env, 'look')
  assert.equal(D.L.id, 'hall')
  D.room('lobby', 12, 10)
  tap(env, 'look')
  assert.equal(D.L.id, 'lobby')
})

test('倒れると、最後に触れた鏡からやり直し、拾った物は残る', async () => {
  const env = await start()
  const { D } = env
  D.begin(true)
  D.flag('item:storage:0')
  D.room('storage', 17, 10)
  hold(env, 20, { right: true })
  assert.equal(D.save.room, 'storage')
  walkTo(env, 22 * T)
  for (let i = 0; i < 6; i++) {
    D.P.invT = 0
    D.L.foes.push({ kind: 'dust', x: D.P.x, y: D.P.y + 10, w: 14, h: 12, hp: 2, vx: 0, vy: 0, stun: 0, flash: 0 })
    hold(env, 2, {})
  }
  assert.equal(D.mode, 'dying')
  hold(env, 130, {})
  assert.equal(D.mode, 'play')
  assert.equal(D.L.id, 'storage')
  assert.equal(D.hp, 6)
  assert.ok(D.save.flags['item:storage:0'])
})

test('崩した壁は記録され、つづきから始めても崩れたまま', async () => {
  const first = await start()
  first.D.begin(true)
  first.D.join(['kanade'])
  first.D.use('kanade')
  first.D.room('gakuyaA', 12, 10)
  hold(first, 10, {})
  tap(first, 'skill')
  hold(first, 30, {})
  const saved = first.store.get('gakuya-meguri-v1')
  const env = await start(saved)
  env.D.begin(false)
  env.D.room('gakuyaA', 3, 10)
  assert.equal(env.D.L.grid[8][14], '.')
})
