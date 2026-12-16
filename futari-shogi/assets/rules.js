/* ふたり将棋：本将棋のルール（画面と通信に依存しない部分）
   盤・持ち駒・手番の局面、指し手の生成と合法判定（王手放置・二歩・打ち歩詰め・行き所のない駒）、
   詰み、千日手（連続王手の千日手を含む）、入玉宣言（27 点法）、指し手の文字列（USI 形式）。
   ブラウザでは window.ShogiRules、Node では module.exports として使う。外部ライブラリなし。

   マスの番号 sq は 0〜80。先手から見て左上（９一）が 0、右下（１九）が 80。
   列 col = sq % 9（0 が 9 筋）、段 row = sq / 9 の整数部（0 が一段目）。
   手番 side は 0 が先手（▲）、1 が後手（△）。駒の種類は CSA 形式の 2 文字（FU・TO など）。 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShogiRules = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const BLACK = 0;
const WHITE = 1;

// 持ち駒に入る駒（並べる順も兼ねる）
const HAND_TYPES = ['HI', 'KA', 'KI', 'GI', 'KE', 'KY', 'FU'];
const PROMOTE = { FU: 'TO', KY: 'NY', KE: 'NK', GI: 'NG', KA: 'UM', HI: 'RY' };
const UNPROMOTE = { TO: 'FU', NY: 'KY', NK: 'KE', NG: 'GI', UM: 'KA', RY: 'HI' };
const ALL_TYPES = ['FU', 'KY', 'KE', 'GI', 'KI', 'KA', 'HI', 'OU', 'TO', 'NY', 'NK', 'NG', 'UM', 'RY'];

// 先手から見た動き（dy が負なら前）。後手は dy の向きを反転する
const GOLD = [[0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0], [0, 1]];
const KING = [[0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1]];
const DIAG = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
const ORTH = [[0, -1], [-1, 0], [1, 0], [0, 1]];
const STEPS = {
  FU: [[0, -1]],
  KE: [[-1, -2], [1, -2]],
  GI: [[0, -1], [-1, -1], [1, -1], [-1, 1], [1, 1]],
  KI: GOLD, TO: GOLD, NY: GOLD, NK: GOLD, NG: GOLD,
  OU: KING,
  UM: ORTH,
  RY: DIAG,
};
const SLIDES = { KY: [[0, -1]], KA: DIAG, HI: ORTH, UM: DIAG, RY: ORTH };

const FILE_CHARS = '987654321';
const RANK_CHARS = 'abcdefghi';

/* ---------- マス ---------- */

const colOf = (sq) => sq % 9;
const rowOf = (sq) => (sq - (sq % 9)) / 9;
const sqAt = (col, row) => row * 9 + col;
const fileOf = (sq) => 9 - colOf(sq);  // 筋（1〜9）
const rankOf = (sq) => rowOf(sq) + 1;  // 段（1〜9）
const sqOf = (file, rank) => sqAt(9 - file, rank - 1);

function inZone(side, row) {
  return side === BLACK ? row <= 2 : row >= 6;
}

// その段に置くと次に動けなくなる駒（成らずに進めない・打てない）
function deadEnd(type, side, row) {
  const r = side === BLACK ? row : 8 - row;
  if (type === 'FU' || type === 'KY') return r === 0;
  if (type === 'KE') return r <= 1;
  return false;
}

/* ---------- 局面 ---------- */

function emptyHands() {
  const h = {};
  for (const t of HAND_TYPES) h[t] = 0;
  return h;
}

// 平手の初期局面
function initialState() {
  const board = new Array(81).fill(null);
  const back = ['KY', 'KE', 'GI', 'KI', 'OU', 'KI', 'GI', 'KE', 'KY'];
  for (let c = 0; c < 9; c++) {
    board[sqAt(c, 0)] = { side: WHITE, type: back[c] };
    board[sqAt(c, 2)] = { side: WHITE, type: 'FU' };
    board[sqAt(c, 6)] = { side: BLACK, type: 'FU' };
    board[sqAt(c, 8)] = { side: BLACK, type: back[c] };
  }
  board[sqAt(1, 1)] = { side: WHITE, type: 'HI' };
  board[sqAt(7, 1)] = { side: WHITE, type: 'KA' };
  board[sqAt(1, 7)] = { side: BLACK, type: 'KA' };
  board[sqAt(7, 7)] = { side: BLACK, type: 'HI' };
  return { board, hands: [emptyHands(), emptyHands()], turn: BLACK };
}

function cloneState(s) {
  return { board: s.board.slice(), hands: [Object.assign({}, s.hands[0]), Object.assign({}, s.hands[1])], turn: s.turn };
}

// 千日手の判定に使う局面の文字列（盤・両者の持ち駒・手番）
function positionKey(s) {
  let out = '';
  for (const p of s.board) out += p ? (p.side ? 'w' : 'b') + p.type : '.';
  for (const side of [BLACK, WHITE]) {
    out += '|';
    for (const t of HAND_TYPES) out += s.hands[side][t];
  }
  return out + '|' + s.turn;
}

function findKing(s, side) {
  for (let i = 0; i < 81; i++) {
    const p = s.board[i];
    if (p && p.side === side && p.type === 'OU') return i;
  }
  return -1;
}

/* ---------- 利き ---------- */

// from の駒が動けるマス（味方の駒がいるマスを除く。王手の判定にも使う）
function reach(s, from) {
  const p = s.board[from];
  if (!p) return [];
  const out = [];
  const flip = p.side === BLACK ? 1 : -1;
  const c0 = colOf(from);
  const r0 = rowOf(from);
  for (const [dx, dy] of STEPS[p.type] || []) {
    const c = c0 + dx * flip;
    const r = r0 + dy * flip;
    if (c < 0 || c > 8 || r < 0 || r > 8) continue;
    const t = s.board[sqAt(c, r)];
    if (!t || t.side !== p.side) out.push(sqAt(c, r));
  }
  for (const [dx, dy] of SLIDES[p.type] || []) {
    let c = c0 + dx * flip;
    let r = r0 + dy * flip;
    while (c >= 0 && c <= 8 && r >= 0 && r <= 8) {
      const t = s.board[sqAt(c, r)];
      if (!t) out.push(sqAt(c, r));
      else {
        if (t.side !== p.side) out.push(sqAt(c, r));
        break;
      }
      c += dx * flip;
      r += dy * flip;
    }
  }
  return out;
}

function attacked(s, sq, bySide) {
  for (let i = 0; i < 81; i++) {
    const p = s.board[i];
    if (p && p.side === bySide && reach(s, i).includes(sq)) return true;
  }
  return false;
}

function inCheck(s, side) {
  const k = findKing(s, side);
  return k >= 0 && attacked(s, k, 1 - side);
}

/* ---------- 指し手 ---------- */

// 指し手は { from, to, type, promote, drop }。from は盤上の駒なら 0〜80、打つ手なら -1。
// type は動かす前（打つなら打つ）駒の種類
function applyMove(s, m) {
  const n = cloneState(s);
  const side = s.turn;
  if (m.drop) {
    n.board[m.to] = { side, type: m.type };
    n.hands[side][m.type]--;
  } else {
    const cap = n.board[m.to];
    if (cap) n.hands[side][UNPROMOTE[cap.type] || cap.type]++;
    n.board[m.from] = null;
    n.board[m.to] = { side, type: m.promote ? PROMOTE[m.type] : m.type };
  }
  n.turn = 1 - side;
  return n;
}

function pseudoMoves(s) {
  const side = s.turn;
  const out = [];
  for (let from = 0; from < 81; from++) {
    const p = s.board[from];
    if (!p || p.side !== side) continue;
    const canPromote = !!PROMOTE[p.type];
    for (const to of reach(s, from)) {
      const zone = canPromote && (inZone(side, rowOf(from)) || inZone(side, rowOf(to)));
      if (zone) out.push({ from, to, type: p.type, promote: true, drop: false });
      if (!deadEnd(p.type, side, rowOf(to))) out.push({ from, to, type: p.type, promote: false, drop: false });
    }
  }
  const pawnCols = new Set();
  for (let i = 0; i < 81; i++) {
    const p = s.board[i];
    if (p && p.side === side && p.type === 'FU') pawnCols.add(colOf(i));
  }
  for (const type of HAND_TYPES) {
    if (!s.hands[side][type]) continue;
    for (let to = 0; to < 81; to++) {
      if (s.board[to] || deadEnd(type, side, rowOf(to))) continue;
      if (type === 'FU' && pawnCols.has(colOf(to))) continue; // 二歩
      out.push({ from: -1, to, type, promote: false, drop: true });
    }
  }
  return out;
}

// 王手を放置しない手だけ。打ち歩詰めは除く
function legalMoves(s) {
  const side = s.turn;
  const out = [];
  for (const m of pseudoMoves(s)) {
    const n = applyMove(s, m);
    if (inCheck(n, side)) continue;
    if (m.drop && m.type === 'FU' && isPawnDropMate(n)) continue;
    out.push(m);
  }
  return out;
}

// 歩を打った後の局面 n で、打たれた側に逃げ道がなければ打ち歩詰め
function isPawnDropMate(n) {
  if (!inCheck(n, n.turn)) return false;
  for (const m of pseudoMoves(n)) {
    if (!inCheck(applyMove(n, m), n.turn)) return false;
  }
  return true;
}

function sameMove(a, b) {
  return a.from === b.from && a.to === b.to && a.type === b.type && !!a.promote === !!b.promote && !!a.drop === !!b.drop;
}

function isLegal(s, m) {
  return legalMoves(s).some((x) => sameMove(x, m));
}

/* ---------- USI 形式の文字列 ---------- */

const USI_PIECE = { FU: 'P', KY: 'L', KE: 'N', GI: 'S', KI: 'G', KA: 'B', HI: 'R' };
const USI_PIECE_BACK = { P: 'FU', L: 'KY', N: 'KE', S: 'GI', G: 'KI', B: 'KA', R: 'HI' };

function sqToUsi(sq) {
  return FILE_CHARS[colOf(sq)] + RANK_CHARS[rowOf(sq)];
}

function usiToSq(text) {
  const c = FILE_CHARS.indexOf(text[0]);
  const r = RANK_CHARS.indexOf(text[1]);
  if (text.length !== 2 || c < 0 || r < 0) return -1;
  return sqAt(c, r);
}

function toUsi(m) {
  if (m.drop) return USI_PIECE[m.type] + '*' + sqToUsi(m.to);
  return sqToUsi(m.from) + sqToUsi(m.to) + (m.promote ? '+' : '');
}

// 局面 s で文字列 text が表す合法手を返す。合法でなければ null（通信で受け取った手の確かめにも使う）
function fromUsi(s, text) {
  if (typeof text !== 'string' || text.length > 6) return null;
  let m = null;
  const drop = text.match(/^([PLNSGBR])\*([1-9][a-i])$/);
  const move = text.match(/^([1-9][a-i])([1-9][a-i])(\+?)$/);
  if (drop) m = { from: -1, to: usiToSq(drop[2]), type: USI_PIECE_BACK[drop[1]], promote: false, drop: true };
  else if (move) {
    const from = usiToSq(move[1]);
    const p = s.board[from];
    if (!p) return null;
    m = { from, to: usiToSq(move[2]), type: p.type, promote: move[3] === '+', drop: false };
  } else return null;
  return legalMoves(s).find((x) => sameMove(x, m)) || null;
}

/* ---------- 入玉宣言（27 点法） ---------- */

// 日本将棋連盟のアマチュアの大会で使われる 27 点法。宣言する側の手番で、次をすべて満たせば勝ち。
//   玉が敵陣（三段目以内）にいる / 王手をかけられていない / 玉以外に 10 枚以上が敵陣にいる /
//   敵陣の駒と持ち駒の点数（飛・角・龍・馬は 5 点、ほかは 1 点。玉は数えない）が先手 28 点以上・後手 27 点以上
function declaration(s) {
  const side = s.turn;
  const k = findKing(s, side);
  const kingIn = k >= 0 && inZone(side, rowOf(k));
  let count = 0;
  let points = 0;
  const big = (t) => t === 'HI' || t === 'KA' || t === 'RY' || t === 'UM';
  for (let i = 0; i < 81; i++) {
    const p = s.board[i];
    if (!p || p.side !== side || p.type === 'OU' || !inZone(side, rowOf(i))) continue;
    count++;
    points += big(p.type) ? 5 : 1;
  }
  for (const t of HAND_TYPES) points += s.hands[side][t] * (big(t) ? 5 : 1);
  const need = side === BLACK ? 28 : 27;
  const check = inCheck(s, side);
  return { ok: kingIn && !check && count >= 10 && points >= need, kingIn, check, count, points, need };
}

/* ---------- 対局の記録と終局 ---------- */

// 対局は初期局面からの指し手の列で持つ。終局の判定もこの列から決まるので、2 台で同じ結果になる
function replay(usiList) {
  let s = initialState();
  const states = [s];
  const moves = [];
  const checks = [];
  for (const text of usiList) {
    const m = fromUsi(s, text);
    if (!m) return null;
    s = applyMove(s, m);
    moves.push(m);
    checks.push(inCheck(s, s.turn));
    states.push(s);
  }
  return { states, moves, checks, state: s };
}

// 指し手を指した直後に決まる終局。決まらなければ null。
// reason: 'mate'（詰み）/ 'no-move'（指せる手がない）/ 'sennichite'（千日手。winner は null）/ 'perpetual'（連続王手の千日手）
function judge(record) {
  const s = record.state;
  if (legalMoves(s).length === 0) {
    return { reason: inCheck(s, s.turn) ? 'mate' : 'no-move', winner: 1 - s.turn };
  }
  const keys = record.states.map(positionKey);
  const now = keys[keys.length - 1];
  const at = [];
  keys.forEach((k, i) => { if (k === now) at.push(i); });
  if (at.length < 4) return null;
  // 同じ局面が 4 回出た。最初に出てからの手がすべて王手だった側は負け
  const first = at[0];
  for (const side of [BLACK, WHITE]) {
    let made = 0;
    let allCheck = true;
    for (let j = first; j < record.moves.length; j++) {
      if (record.states[j].turn !== side) continue;
      made++;
      if (!record.checks[j]) allCheck = false;
    }
    if (made > 0 && allCheck) return { reason: 'perpetual', winner: 1 - side };
  }
  return { reason: 'sennichite', winner: null };
}

return {
  BLACK, WHITE, HAND_TYPES, ALL_TYPES, PROMOTE, UNPROMOTE,
  colOf, rowOf, sqAt, fileOf, rankOf, sqOf, inZone, deadEnd,
  initialState, cloneState, positionKey, findKing, reach, attacked, inCheck,
  applyMove, pseudoMoves, legalMoves, isLegal, sameMove,
  toUsi, fromUsi, sqToUsi, usiToSq, declaration, replay, judge,
};
});
