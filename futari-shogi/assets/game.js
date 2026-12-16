/* ふたり将棋：1 局の進み（指し手・時計・待った・終局・つなぎ直したときの突き合わせ）
   画面と通信に依存しない部分。2 台がそれぞれ同じ規則でこの記録を進めるので、指し手の列が同じなら局面と終局も同じになる。
   ブラウザでは window.ShogiGame、Node では module.exports として使う */
(function (root, factory) {
  'use strict';
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./rules.js') : root.ShogiRules, node ? require('./clock.js') : root.ShogiClock);
  if (node) module.exports = api;
  else root.ShogiGame = api;
})(typeof self !== 'undefined' ? self : this, function (R, C) {
'use strict';

// opts: { id, mySide, names: [先手, 後手], main, byo（秒）, start: Date }
function create(opts) {
  const rule = { main: opts.main * 1000, byo: opts.byo * 1000 };
  return {
    id: opts.id,
    mySide: opts.mySide,
    names: opts.names.slice(),
    main: opts.main,
    byo: opts.byo,
    rule,
    start: opts.start || new Date(),
    end: null,
    moves: [],
    spent: [],
    // clocks[i] は i 手目を指す前の両者の残りの持ち時間（待ったで戻すときに使う）
    clocks: [[rule.main, rule.main]],
    result: null,
    rec: R.replay([]),
  };
}

const clock = (g) => g.clocks[g.clocks.length - 1];
const turn = (g) => g.rec.state.turn;
const ply = (g) => g.moves.length;

function finish(g, result, at) {
  if (g.result) return g.result;
  g.result = Object.assign({ ply: g.moves.length }, result);
  g.end = at || new Date();
  return g.result;
}

// 指し手を記録に足す（自分の手も相手の手も通る）。left は指した側の、指し終えた後の残りの持ち時間
function push(g, usi, spent, left) {
  if (g.result) return { ok: false, reason: 'over' };
  const s = g.rec.state;
  const m = R.fromUsi(s, usi);
  if (!m) return { ok: false, reason: 'illegal' };
  const mover = s.turn;
  const next = clock(g).slice();
  next[mover] = left;
  g.moves.push(usi);
  g.spent.push(spent);
  g.clocks.push(next);
  const n = R.applyMove(s, m);
  g.rec.moves.push(m);
  g.rec.checks.push(R.inCheck(n, n.turn));
  g.rec.states.push(n);
  g.rec.state = n;
  const j = R.judge(g.rec);
  if (j) finish(g, j);
  return { ok: true, move: m, result: g.result };
}

// 自分が指す。elapsed は考えた時間。持ち時間が切れていれば指せずに負けになる
function playMine(g, usi, elapsedMs) {
  if (g.result) return { ok: false, reason: 'over' };
  // 送るメッセージと保存値は整数のミリ秒にそろえる（相手の側の確かめで小数は捨てられる）
  const elapsed = Math.max(0, Math.round(elapsedMs));
  if (turn(g) !== g.mySide) return { ok: false, reason: 'not-my-turn' };
  const left = clock(g)[g.mySide];
  const after = C.afterMove(g.rule, left, elapsed);
  if (after.flagged) {
    finish(g, { reason: 'flag', winner: 1 - g.mySide });
    return { ok: false, reason: 'flag', result: g.result };
  }
  if (!R.fromUsi(g.rec.state, usi)) return { ok: false, reason: 'illegal' };
  const r = push(g, usi, elapsed, after.left);
  return Object.assign(r, { left: after.left });
}

// 相手から届いた指し手。手数がずれている・相手の手番でない・合法でないものは受け付けない
function playTheirs(g, msg) {
  if (g.result) return { ok: false, reason: 'over' };
  if (msg.ply !== ply(g)) return { ok: false, reason: 'ply' };
  if (turn(g) === g.mySide) return { ok: false, reason: 'not-their-turn' };
  const cap = Math.max(g.rule.main, 0);
  return push(g, msg.usi, msg.spent, Math.min(msg.left, cap));
}

/* ---------- 待った ---------- */

// side が待ったを求めたとき、何手戻すか。自分の最後の手まで戻す（相手が指した後なら 2 手）。戻せなければ 0
function undoCount(g, side) {
  const n = ply(g);
  if (n === 0) return 0;
  const lastMover = g.rec.states[n - 1].turn;
  if (lastMover === side) return 1;
  if (n >= 2 && g.rec.states[n - 2].turn === side) return 2;
  return 0;
}

function undo(g, count) {
  if (g.result || count < 1 || count > ply(g)) return false;
  const usi = g.moves.slice(0, ply(g) - count);
  const rec = R.replay(usi);
  if (!rec) return false;
  g.moves = usi;
  g.spent = g.spent.slice(0, usi.length);
  g.clocks = g.clocks.slice(0, usi.length + 1);
  g.rec = rec;
  return true;
}

/* ---------- 投了・時間切れ・入玉宣言 ---------- */

function resign(g, side) {
  return finish(g, { reason: 'resign', winner: 1 - side });
}

function flag(g, side) {
  return finish(g, { reason: 'flag', winner: 1 - side });
}

// 宣言は手番の側だけができる。条件を満たさない宣言は、宣言した側の負け（27 点法の決まり）
function declare(g, side) {
  if (g.result) return g.result;
  if (turn(g) !== side) return null;
  const d = R.declaration(g.rec.state);
  return finish(g, d.ok ? { reason: 'declare', winner: side } : { reason: 'declare-fail', winner: 1 - side });
}

// 相手がいなくなった・続きをやめたとき（棋譜には「中断」と書く）
function abort(g) {
  return finish(g, { reason: 'abort', winner: null });
}

/* ---------- つなぎ直し ---------- */

// つなぎ直したときに、両者が持っている指し手の列を突き合わせて、どちらを使うか決める。
// 片方がもう片方の先頭と同じなら長いほう（切れる直前の手が届いていなかった）。食い違えば招待した側に合わせる
function pickSync(mine, theirs, iInvited) {
  const prefix = (a, b) => a.length <= b.length && a.every((x, i) => x === b[i]);
  if (prefix(mine, theirs)) return theirs.length > mine.length ? 'theirs' : 'mine';
  if (prefix(theirs, mine)) return 'mine';
  return iInvited ? 'mine' : 'theirs';
}

// 相手の記録に置き換える。手が合法に並ばない・時計の記録の数が合わなければ置き換えない
function adopt(g, sync) {
  const rec = R.replay(sync.moves);
  if (!rec || sync.spent.length !== sync.moves.length || sync.clocks.length !== sync.moves.length + 1) return false;
  const cap = g.rule.main;
  g.moves = sync.moves.slice();
  g.spent = sync.spent.slice();
  g.clocks = sync.clocks.map((c) => [Math.min(c[0], cap), Math.min(c[1], cap)]);
  g.rec = rec;
  const j = R.judge(rec);
  if (j) finish(g, j);
  return true;
}

/* ---------- 保存と読み込み ---------- */

function serialize(g) {
  return {
    id: g.id, mySide: g.mySide, names: g.names, main: g.main, byo: g.byo,
    start: g.start.toISOString(), end: g.end ? g.end.toISOString() : null,
    moves: g.moves, spent: g.spent, clocks: g.clocks, result: g.result,
  };
}

const REASONS = ['resign', 'mate', 'no-move', 'flag', 'sennichite', 'perpetual', 'declare', 'declare-fail', 'abort'];
const nat = (v) => Number.isInteger(v) && v >= 0 && v <= 24 * 3600 * 1000;

// 保存した対局を読み戻す。形が違えば null（壊れた保存値で画面が出なくならないように）
function revive(o) {
  try {
    if (!o || typeof o !== 'object' || !/^[a-z0-9]{6}$/.test(o.id) || (o.mySide !== 0 && o.mySide !== 1)) return null;
    if (!Array.isArray(o.names) || o.names.length !== 2 || !o.names.every((n) => typeof n === 'string' && n.length <= 32)) return null;
    if (!nat(o.main) || !nat(o.byo)) return null;
    if (!Array.isArray(o.moves) || !Array.isArray(o.spent) || o.spent.length !== o.moves.length || !o.spent.every(nat)) return null;
    if (!Array.isArray(o.clocks) || o.clocks.length !== o.moves.length + 1 || !o.clocks.every((c) => Array.isArray(c) && c.length === 2 && c.every(nat))) return null;
    const start = new Date(o.start);
    if (isNaN(start)) return null;
    const end = o.end ? new Date(o.end) : null;
    if (end && isNaN(end)) return null;
    let result = null;
    if (o.result) {
      const r = o.result;
      if (!REASONS.includes(r.reason) || !(r.winner === null || r.winner === 0 || r.winner === 1) || !Number.isInteger(r.ply)) return null;
      result = { reason: r.reason, winner: r.winner, ply: r.ply };
    }
    const rec = R.replay(o.moves);
    if (!rec) return null;
    return {
      id: o.id, mySide: o.mySide, names: o.names.slice(), main: o.main, byo: o.byo,
      rule: { main: o.main * 1000, byo: o.byo * 1000 },
      start, end, moves: o.moves.slice(), spent: o.spent.slice(), clocks: o.clocks.map((c) => c.slice()), result, rec,
    };
  } catch (e) {
    return null;
  }
}

return { create, clock, turn, ply, push, playMine, playTheirs, undoCount, undo, resign, flag, declare, abort, pickSync, adopt, serialize, revive, finish };
});
