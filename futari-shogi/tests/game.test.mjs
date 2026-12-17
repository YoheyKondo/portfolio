// 1 局の進み (assets/game.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const G = require('../assets/game.js')

const START = new Date('2026-12-16T10:00:00+09:00')
const game = (mySide = 0, main = 600, byo = 30) => G.create({ id: 'abc123', mySide, names: ['ようへい', 'はるか'], main, byo, start: START })

// 2 台を同じように進めるための、相手の手の形（app.js が送る move メッセージと同じ）
const msg = (usi, ply, left = 600000, spent = 1000) => ({ t: 'move', usi, ply, left, spent })

test('自分の手と相手の手が、手番と手数を確かめながら記録される', () => {
  const g = game(0)
  assert.equal(G.playMine(g, '7g7f', 5000).ok, true)
  assert.equal(G.ply(g), 1)
  assert.equal(G.clock(g)[0], 595000, '持ち時間から考えた分が減る')
  assert.equal(G.playMine(g, '2g2f', 1000).reason, 'not-my-turn')
  assert.equal(G.playTheirs(g, msg('3c3d', 0)).reason, 'ply', '手数がずれた手は受けない')
  assert.equal(G.playTheirs(g, msg('3c3e', 1)).reason, 'illegal')
  assert.equal(G.playTheirs(g, msg('3c3d', 1, 598000)).ok, true)
  assert.deepEqual(G.clock(g), [595000, 598000])
  assert.deepEqual(g.spent, [5000, 1000])
  assert.equal(G.turn(g), 0)
})

test('考えた時間に端数があっても、記録と送る残り時間は整数のミリ秒になる', () => {
  const g = game(0)
  const r = G.playMine(g, '7g7f', 1234.567)
  assert.equal(r.left, 598765)
  assert.deepEqual(g.spent, [1235])
  assert.ok(Number.isInteger(G.clock(g)[0]))
})

test('相手が送ってきた残り時間は、持ち時間より大きくならない', () => {
  const g = game(0)
  G.playMine(g, '7g7f', 0)
  G.playTheirs(g, msg('3c3d', 1, 99999999))
  assert.equal(G.clock(g)[1], 600000)
})

test('持ち時間を使い切ると、秒読みの中で指す。秒読みも過ぎると時間切れで負け', () => {
  const g = game(0, 0, 10)
  assert.equal(G.playMine(g, '7g7f', 9000).ok, true)
  G.playTheirs(g, msg('3c3d', 1, 0))
  const r = G.playMine(g, '2g2f', 10500)
  assert.equal(r.ok, false)
  assert.equal(r.reason, 'flag')
  assert.deepEqual(g.result, { ply: 2, reason: 'flag', winner: 1 })
  // 切れ負け
  const k = game(0, 180, 0)
  assert.equal(G.playMine(k, '7g7f', 181000).reason, 'flag')
})

test('待った：自分の最後の手まで戻す（相手が指した後なら 2 手）', () => {
  const g = game(0)
  assert.equal(G.undoCount(g, 0), 0, 'まだ指していない')
  G.playMine(g, '7g7f', 3000)
  assert.equal(G.undoCount(g, 0), 1)
  assert.equal(G.undoCount(g, 1), 0, '後手はまだ指していない')
  G.playTheirs(g, msg('3c3d', 1, 590000))
  assert.equal(G.undoCount(g, 0), 2)
  assert.equal(G.undoCount(g, 1), 1)
  assert.equal(G.undo(g, 2), true)
  assert.equal(G.ply(g), 0)
  assert.deepEqual(G.clock(g), [600000, 600000], '時計も指す前に戻る')
  assert.equal(G.turn(g), 0)
  assert.equal(G.undo(g, 1), false)
})

test('投了・時間切れ・中断は一度だけ決まる', () => {
  const g = game(1)
  G.playTheirs(g, msg('7g7f', 0))
  G.resign(g, 1)
  assert.deepEqual(g.result, { ply: 1, reason: 'resign', winner: 0 })
  G.flag(g, 0)
  assert.equal(g.result.reason, 'resign', '後から来た終局で上書きしない')
  assert.equal(G.playMine(g, '3c3d', 0).reason, 'over')
  assert.ok(g.end instanceof Date)
  const a = game(0)
  G.abort(a)
  assert.deepEqual(a.result, { ply: 0, reason: 'abort', winner: null })
})

test('条件を満たさない入玉宣言は、宣言した側の負け。手番でなければ宣言できない', () => {
  const g = game(0)
  assert.equal(G.declare(g, 1), null)
  assert.deepEqual(G.declare(g, 0), { ply: 0, reason: 'declare-fail', winner: 1 })
})

test('千日手は指し手の記録から決まる', () => {
  const g = game(0)
  const cycle = ['2h3h', '8b7b', '3h2h', '7b8b']
  const all = [...cycle, ...cycle, ...cycle]
  all.forEach((u, i) => {
    const r = i % 2 === 0 ? G.playMine(g, u, 100) : G.playTheirs(g, msg(u, i))
    assert.equal(r.ok, true, u)
  })
  assert.deepEqual(g.result, { ply: 12, reason: 'sennichite', winner: null })
})

test('つなぎ直し：先頭が同じなら長いほう、食い違えば招待した側に合わせる', () => {
  assert.equal(G.pickSync(['7g7f'], ['7g7f', '3c3d'], true), 'theirs')
  assert.equal(G.pickSync(['7g7f', '3c3d'], ['7g7f'], false), 'mine')
  assert.equal(G.pickSync(['7g7f'], ['7g7f'], false), 'mine')
  assert.equal(G.pickSync(['7g7f'], ['2g2f'], true), 'mine')
  assert.equal(G.pickSync(['7g7f'], ['2g2f'], false), 'theirs')
})

test('つなぎ直し：相手の記録に置き換える。合わない記録は受けない', () => {
  const host = game(0)
  G.playMine(host, '7g7f', 2000)
  G.playTheirs(host, msg('3c3d', 1, 590000, 10000))
  const guest = game(1)
  G.playTheirs(guest, msg('7g7f', 0, 598000, 2000))
  const sync = { moves: host.moves, spent: host.spent, clocks: host.clocks }
  assert.equal(G.adopt(guest, sync), true)
  assert.deepEqual(guest.moves, ['7g7f', '3c3d'])
  assert.deepEqual(G.clock(guest), [598000, 590000])
  assert.equal(G.turn(guest), 0)
  assert.equal(G.adopt(guest, { moves: ['7g7f', '7g7f'], spent: [0, 0], clocks: [[0, 0], [0, 0], [0, 0]] }), false, '指せない手が並ぶ')
  assert.equal(G.adopt(guest, { moves: ['7g7f'], spent: [0], clocks: [[0, 0]] }), false, '時計の記録の数が合わない')
  assert.deepEqual(guest.moves, ['7g7f', '3c3d'], '受けなかったときは元のまま')
})

test('保存して読み戻すと同じ対局になり、壊れた保存値は null になる', () => {
  const g = game(1, 300, 10)
  G.playTheirs(g, msg('7g7f', 0, 290000))
  G.playMine(g, '3c3d', 4000)
  const saved = JSON.parse(JSON.stringify(G.serialize(g)))
  const back = G.revive(saved)
  assert.deepEqual(back.moves, g.moves)
  assert.deepEqual(back.clocks, g.clocks)
  assert.deepEqual(back.rule, { main: 300000, byo: 10000 })
  assert.equal(back.start.getTime(), START.getTime())
  assert.equal(G.turn(back), 0)
  const broken = [
    null, 'x', {}, Object.assign({}, saved, { id: 'ABC' }), Object.assign({}, saved, { mySide: 2 }),
    Object.assign({}, saved, { moves: ['7g7f', '7g7f'] }), Object.assign({}, saved, { spent: [1] }),
    Object.assign({}, saved, { clocks: [[1, 1]] }), Object.assign({}, saved, { start: 'きのう' }),
    Object.assign({}, saved, { result: { reason: 'magic', winner: 0, ply: 1 } }),
    Object.assign({}, saved, { names: ['a'] }),
  ]
  for (const o of broken) assert.equal(G.revive(o), null, JSON.stringify(o))
})
