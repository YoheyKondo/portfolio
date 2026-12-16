// 本将棋のルール (assets/rules.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const R = createRequire(import.meta.url)('../assets/rules.js')

// 局面を作る。pieces は { '5i': 'bOU', '5a': 'wOU' } の形（b が先手、w が後手）
function make (pieces, hands = [{}, {}], turn = R.BLACK) {
  const s = R.initialState()
  s.board.fill(null)
  for (const [at, code] of Object.entries(pieces)) {
    s.board[R.usiToSq(at)] = { side: code[0] === 'b' ? R.BLACK : R.WHITE, type: code.slice(1) }
  }
  for (const side of [0, 1]) for (const t of R.HAND_TYPES) s.hands[side][t] = hands[side][t] || 0
  s.turn = turn
  return s
}

function perft (s, depth) {
  if (depth === 0) return 1
  let n = 0
  for (const m of R.legalMoves(s)) n += perft(R.applyMove(s, m), depth - 1)
  return n
}

const usis = (s) => R.legalMoves(s).map(R.toUsi)

test('初形からの手の数が、よく知られた値と一致する（3 手まで）', () => {
  const s = R.initialState()
  assert.equal(perft(s, 1), 30)
  assert.equal(perft(s, 2), 900)
  assert.equal(perft(s, 3), 25470)
})

test('二歩：歩のある筋には歩を打てない', () => {
  const s = make({ '5i': 'bOU', '5a': 'wOU', '7g': 'bFU' }, [{ FU: 1 }, {}])
  const drops = usis(s).filter((u) => u.startsWith('P*'))
  assert.ok(drops.length > 0)
  assert.ok(drops.every((u) => u[2] !== '7'), '7筋に打てない')
  assert.ok(drops.includes('P*6e'))
  // と金は歩に数えない
  const t = make({ '5i': 'bOU', '5a': 'wOU', '7g': 'bTO' }, [{ FU: 1 }, {}])
  assert.ok(usis(t).includes('P*7e'))
})

test('打ち歩詰め：歩を打って詰ます手は指せないが、ほかの駒なら打てる', () => {
  const pieces = { '5i': 'bOU', '1a': 'wOU', '2c': 'bKI', '3b': 'bGI' }
  const s = make(pieces, [{ FU: 1, KI: 1 }, {}])
  const list = usis(s)
  assert.ok(!list.includes('P*1b'), '歩を打って詰ますのは反則')
  assert.ok(list.includes('G*1b'), '金なら打って詰ませてよい')
  assert.ok(list.includes('P*1c'))
  // 詰みにならない歩の王手は打てる（玉の逃げ道を空ける）
  const open = make({ '5i': 'bOU', '1a': 'wOU', '2c': 'bKI' }, [{ FU: 1 }, {}])
  assert.ok(usis(open).includes('P*1b'))
})

test('行き所のない駒：成らずに進めない・打てない', () => {
  const s = make({ '5i': 'bOU', '5a': 'wOU', '2b': 'bFU', '2d': 'bKE', '8b': 'bKY' }, [{ FU: 1, KE: 1, KY: 1 }, {}])
  const list = usis(s)
  assert.ok(list.includes('2b2a+') && !list.includes('2b2a'), '歩は1段目で成るしかない')
  assert.ok(list.includes('2d1b+') && !list.includes('2d1b'), '桂は2段目で成るしかない')
  assert.ok(list.includes('8b8a+') && !list.includes('8b8a'), '香は1段目で成るしかない')
  for (const p of ['P', 'L']) assert.ok(!list.some((u) => u.startsWith(p + '*') && u[3] === 'a'), p + 'は1段目に打てない')
  assert.ok(!list.some((u) => u.startsWith('N*') && (u[3] === 'a' || u[3] === 'b')), '桂は1・2段目に打てない')
  // 後手は向きが逆
  const w = make({ '5i': 'bOU', '5a': 'wOU', '3h': 'wFU' }, [{}, { FU: 1 }], R.WHITE)
  const wl = usis(w)
  assert.ok(wl.includes('3h3i+') && !wl.includes('3h3i'))
  assert.ok(!wl.some((u) => u.startsWith('P*') && u[3] === 'i'))
})

test('成り：敵陣に入る・出る・中で動くときは成るか選べ、成った駒は成れない', () => {
  const s = make({ '5i': 'bOU', '5a': 'wOU', '8h': 'bKA', '2d': 'bFU', '9c': 'bUM' })
  const list = usis(s)
  assert.ok(list.includes('8h3c+') && list.includes('8h3c'), '角が敵陣に入る')
  assert.ok(list.includes('2d2c+') && list.includes('2d2c'), '歩が敵陣に入る')
  assert.ok(!list.includes('8h7g+'), '敵陣の外では成れない')
  assert.ok(list.every((u) => !u.startsWith('9c') || !u.endsWith('+')), '馬は成れない')
  assert.ok(!R.legalMoves(make({ '5i': 'bOU', '5a': 'wOU', '5e': 'bKI' })).some((m) => m.promote), '金は成れない')
})

test('王手を放っておく手・自分の玉を取られる形にする手は指せない', () => {
  // 5筋の飛車に王手されている。玉が逃げるか、間に駒を入れるか、飛車を取るしかない
  const s = make({ '5i': 'bOU', '5a': 'wHI', '1a': 'wOU', '9i': 'bKY', '4h': 'bKI' }, [{ FU: 1 }, {}])
  assert.ok(R.inCheck(s, R.BLACK))
  const list = usis(s)
  assert.ok(!list.includes('9i9h'), '王手と関係のない手は指せない')
  assert.ok(list.includes('P*5e'), '合い駒はできる')
  assert.ok(list.includes('4h5h'), '金で合い駒')
  assert.ok(!list.includes('5i5h'), '飛車の利きに逃げられない')
  // ピン：4h の金が動くと玉が取られる
  const pin = make({ '5i': 'bOU', '5a': 'wHI', '1a': 'wOU', '5h': 'bKI' })
  assert.ok(!usis(pin).some((u) => u.startsWith('5h') && !u.startsWith('5h5g')), '金は飛車の筋から外れられない')
})

test('USI の指し手は合法な手だけを読み、書き戻すと同じ文字になる', () => {
  const s = R.initialState()
  for (const m of R.legalMoves(s)) assert.deepEqual(R.toUsi(R.fromUsi(s, R.toUsi(m))), R.toUsi(m))
  assert.equal(R.fromUsi(s, '7g7e'), null)
  assert.equal(R.fromUsi(s, 'P*5e'), null)
  assert.equal(R.fromUsi(s, 'x'), null)
})

test('詰み：指せる手がなくなったら、手番でない側の勝ち', () => {
  // 打ち歩詰めのテストと同じ形で、金を打って詰ます
  const s = make({ '5i': 'bOU', '1a': 'wOU', '2c': 'bKI', '3b': 'bGI' }, [{ KI: 1 }, {}])
  const m = R.fromUsi(s, 'G*1b')
  const n = R.applyMove(s, m)
  const rec = { states: [s, n], moves: [m], checks: [R.inCheck(n, n.turn)], state: n }
  assert.deepEqual(R.judge(rec), { reason: 'mate', winner: R.BLACK })
})

function play (start, list) {
  const states = [start]
  const moves = []
  const checks = []
  let s = start
  for (const u of list) {
    const m = R.fromUsi(s, u)
    assert.ok(m, u + ' が指せる')
    s = R.applyMove(s, m)
    moves.push(m)
    checks.push(R.inCheck(s, s.turn))
    states.push(s)
  }
  return { states, moves, checks, state: s }
}

test('千日手：同じ局面が 4 回で引き分け（3 回ではまだ続く）', () => {
  const cycle = ['2h3h', '8b7b', '3h2h', '7b8b']
  const three = R.replay([...cycle, ...cycle])
  assert.equal(R.judge(three), null)
  const four = R.replay([...cycle, ...cycle, ...cycle])
  assert.deepEqual(R.judge(four), { reason: 'sennichite', winner: null })
})

test('連続王手の千日手：王手をかけ続けた側の負け', () => {
  const start = make({ '9i': 'bOU', '3i': 'bHI', '1a': 'wOU' })
  // 先手は飛車で王手をかけ続け、後手の玉は 1a と 2a を行き来する。
  // 1i に飛車・1a に玉の局面が、1 手目・5 手目・9 手目・13 手目の後に出る
  const cycle = ['2i1i', '1a2a', '1i2i', '2a1a']
  const moves = ['3i1i', '1a2a', '1i2i', '2a1a', ...cycle, ...cycle]
  const rec9 = play(start, moves.slice(0, 9))
  assert.equal(R.judge(rec9), null)
  const rec13 = play(start, [...moves.slice(0, 12), '2i1i'])
  assert.deepEqual(R.judge(rec13), { reason: 'perpetual', winner: R.WHITE })
})

test('入玉宣言（27 点法）：先手は 28 点、後手は 27 点から', () => {
  const zone = { '5a': 'bOU', '9c': 'bHI', '8c': 'bKA', '7c': 'bTO', '6c': 'bTO', '4c': 'bTO', '3c': 'bTO', '2c': 'bTO', '1c': 'bTO', '9b': 'bTO', '8b': 'bTO', '5i': 'wOU' }
  const ok = R.declaration(make(zone, [{ FU: 10 }, {}]))
  assert.equal(ok.count, 10)
  assert.equal(ok.points, 28)
  assert.equal(ok.ok, true)
  assert.equal(R.declaration(make(zone, [{ FU: 9 }, {}])).ok, false, '27 点では足りない')
  // 敵陣の駒が 9 枚では足りない
  const nine = Object.assign({}, zone)
  delete nine['8b']
  assert.equal(R.declaration(make(nine, [{ FU: 11 }, {}])).ok, false)
  // 玉が敵陣にいなければ宣言できない
  const out = Object.assign({}, zone)
  delete out['5a']
  out['5e'] = 'bOU'
  assert.equal(R.declaration(make(out, [{ FU: 10 }, {}])).ok, false)
  // 後手は 27 点でよい（盤を 180 度回した形）
  const flip = {}
  for (const [at, code] of Object.entries(zone)) {
    const sq = 80 - R.usiToSq(at)
    flip[R.sqToUsi(sq)] = (code[0] === 'b' ? 'w' : 'b') + code.slice(1)
  }
  const w = R.declaration(make(flip, [{}, { FU: 9 }], R.WHITE))
  assert.equal(w.points, 27)
  assert.equal(w.ok, true)
})
