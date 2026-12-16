/* ふたり将棋：招待リンクと返事コードの作り方・読み方、対局中に送り合うメッセージの確かめ方（画面と WebRTC に依存しない部分）
   招待リンクと返事コードの作りは、イトデンワ（../../ito-denwa/）の招待リンク方式と同じ（中身に対局の設定が入る点が違う）。
   ブラウザでは window.ShogiLink、Node では module.exports として使う。外部ライブラリなし。
   圧縮は CompressionStream（deflate-raw）を使う（ブラウザと Node 18 以降に標準である） */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShogiLink = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ---------- 外部とのやりとり ---------- */

// 自分のグローバル IP アドレスとポートを知るために問い合わせる STUN サーバー（外部への送信はこれだけ）。
// イトデンワと同じ送り先にそろえている。TURN（中継サーバー）は置かない。無料で使える公開の TURN はなく、
// 自前で置くと費用がかかるため（2026-12-15 ユーザー決定。将棋も同じ方針: 2026-12-16 ユーザー決定）。
// 送り先を変えるときは about.html の「外部送信について」も直す
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

// 経路の候補集め（ICE gathering）を待つ上限。STUN が応えないネットワークでも画面が止まらないように打ち切る
const GATHER_TIMEOUT_MS = 5000;

/* ---------- コードの形 ---------- */

// 招待コードは I、返事コードは R で始める。取り違えて貼ったときに、どちらを貼ったのかを伝えられるように。
// イトデンワのコードと貼り間違えたときに気づけるよう、版の数字の代わりに S（将棋）を付ける
const KINDS = { invite: 'I', reply: 'R' };
const VERSION = 'S1';
// 解凍した中身の上限。SDP は数 KB なので、これを超えるものは壊れているか悪意のある入力として捨てる
const MAX_TEXT = 64 * 1024;
const ID_RE = /^[a-z0-9]{6}$/;
const NAME_MAX = 16;

// 持ち時間と秒読みの選べる値（秒）。0 は「なし」
const MAIN_CHOICES = [0, 180, 300, 600, 900, 1800];
const BYO_CHOICES = [0, 10, 30, 60];

class CodeError extends Error {
  constructor(reason, message) {
    super(message || reason);
    this.name = 'CodeError';
    this.reason = reason;
  }
}

// 招待ごとの合い札。返事コードにも同じものを入れ、別の招待への返事を貼ったときに気づけるようにする
function makeId(bytes) {
  const src = bytes || globalThis.crypto.getRandomValues(new Uint8Array(6));
  return Array.from(src.slice(0, 6), (b) => (b % 36).toString(36)).join('');
}

// 名前は表示にしか使わないが、相手から届くので形をそろえる（制御文字・前後の空白を除き、長さを切る）
function cleanName(value) {
  if (typeof value !== 'string') return '';
  return Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim()).slice(0, NAME_MAX).join('');
}

/* ---------- SDP を短くする ---------- */

// TCP の経路候補を落とす。データの通り道は UDP でつながるのが普通で、TCP 候補は招待リンクを長くするだけのことが多い
function slimSdp(sdp) {
  return String(sdp).split(/\r?\n/).filter((l) => !(/^a=candidate:/.test(l) && / tcp /i.test(l))).join('\r\n');
}

function countCandidates(sdp) {
  const count = { host: 0, srflx: 0, prflx: 0, relay: 0 };
  for (const m of String(sdp).matchAll(/^a=candidate:.* typ (host|srflx|prflx|relay)\b/gm)) count[m[1]]++;
  return count;
}

// 外からの住所が 1 つもなければ、同じ Wi-Fi の中でしかつながらない見込みが高い
function reachability(sdp) {
  const c = countCandidates(sdp);
  if (c.srflx + c.relay + c.prflx > 0) return 'internet';
  if (c.host > 0) return 'local-only';
  return 'none';
}

/* ---------- 圧縮と base64url ---------- */

async function pipeBytes(bytes, stream, limit) {
  const writer = stream.writable.getWriter();
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.length;
    if (limit && total > limit) {
      reader.cancel().catch(() => {});
      throw new CodeError('too-large');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  if (!/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) throw new CodeError('broken');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* ---------- 招待と返事の中身 ---------- */

// 招待：{ id, name, main, byo, hostSide, resume }。resume は切れた対局をつなぎ直すときの対局の番号（なければ ''）
// 返事：{ id, name }
function cleanHeader(kind, h) {
  if (!h || typeof h !== 'object' || !ID_RE.test(h.id)) return null;
  const out = { id: h.id, name: cleanName(h.name) };
  if (kind === 'reply') return out;
  if (!MAIN_CHOICES.includes(h.main) || !BYO_CHOICES.includes(h.byo) || (h.hostSide !== 0 && h.hostSide !== 1)) return null;
  out.main = h.main;
  out.byo = h.byo;
  out.hostSide = h.hostSide;
  out.resume = typeof h.resume === 'string' && ID_RE.test(h.resume) ? h.resume : '';
  return out;
}

async function encodeCode(kind, header, sdp) {
  if (!KINDS[kind]) throw new TypeError('kind は invite か reply');
  const h = cleanHeader(kind, header);
  if (!h) throw new TypeError('header の形が違う');
  const text = JSON.stringify(h) + '\n' + slimSdp(sdp);
  const packed = await pipeBytes(new TextEncoder().encode(text), new CompressionStream('deflate-raw'));
  return KINDS[kind] + VERSION + '.' + toBase64Url(packed);
}

// 貼られた文字から、コードの部分だけを取り出す。
// 招待リンクごと貼られても、LINE などで途中に改行や空白が入っても読めるようにする
function extractCode(input) {
  const text = String(input || '');
  const hash = text.indexOf('#');
  const body = (hash >= 0 ? text.slice(hash + 1) : text).replace(/\s+/g, '');
  const m = body.match(/([A-Za-z])([A-Za-z]?\d+)\.([A-Za-z0-9_-]*)/);
  if (!m) return null;
  return { letter: m[1].toUpperCase(), version: m[2], payload: m[3] };
}

// expected を渡すと、別の種類のコードを貼ったときに kind-mismatch で知らせる
async function decodeCode(input, expected) {
  if (!String(input || '').trim()) throw new CodeError('empty');
  const parts = extractCode(input);
  if (!parts || !parts.payload) throw new CodeError('broken');
  const kind = Object.keys(KINDS).find((k) => KINDS[k] === parts.letter);
  if (!kind) throw new CodeError('broken');
  if (parts.version !== VERSION) throw new CodeError(/^\d+$/.test(parts.version) ? 'other-app' : 'version');
  if (expected && kind !== expected) throw new CodeError('kind-mismatch', kind);
  let bytes;
  try {
    bytes = await pipeBytes(fromBase64Url(parts.payload), new DecompressionStream('deflate-raw'), MAX_TEXT);
  } catch (e) {
    if (e instanceof CodeError) throw e;
    throw new CodeError('broken');
  }
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { throw new CodeError('broken'); }
  const nl = text.indexOf('\n');
  if (nl < 0) throw new CodeError('broken');
  let header = null;
  try { header = cleanHeader(kind, JSON.parse(text.slice(0, nl))); } catch (e) { header = null; }
  const sdp = text.slice(nl + 1);
  if (!header || !/^v=0\r?\n/.test(sdp) || !/^m=application /m.test(sdp)) throw new CodeError('broken');
  return { kind, header, sdp };
}

// 今のページのアドレスから招待リンクを作る（# より後ろはサーバーに送られない）
function inviteUrl(pageHref, code) {
  return String(pageHref).split('#')[0] + '#' + code;
}

/* ---------- 対局中のメッセージ ---------- */

// 相手から届いたメッセージの形を確かめる。違えば null（相手のページが古い・壊れた値は捨てる）。
// 指し手が合法かどうかは、受け取った側がルール（rules.js）で確かめる
const USI_RE = /^([PLNSGBR]\*[1-9][a-i]|[1-9][a-i][1-9][a-i]\+?)$/;
const MAX_PLY = 2000;
const MAX_MS = 24 * 3600 * 1000;
const nat = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;

function cleanMessage(raw) {
  let m = raw;
  if (typeof raw === 'string') {
    if (raw.length > 64 * 1024) return null;
    try { m = JSON.parse(raw); } catch (e) { return null; }
  }
  if (!m || typeof m !== 'object' || typeof m.t !== 'string') return null;
  switch (m.t) {
    case 'hello':
      if (!ID_RE.test(m.game) || !nat(m.ply, MAX_PLY)) return null;
      return { t: 'hello', game: m.game, ply: m.ply, name: cleanName(m.name) };
    case 'sync': {
      // つなぎ直したときに、招待した側が対局の全体を送る
      if (!ID_RE.test(m.game) || !Array.isArray(m.moves) || m.moves.length > MAX_PLY || !m.moves.every((x) => typeof x === 'string' && USI_RE.test(x))) return null;
      if (!Array.isArray(m.spent) || m.spent.length !== m.moves.length || !m.spent.every((x) => nat(x, MAX_MS))) return null;
      // clocks[i] は i 手目を指す前の両者の残りの持ち時間
      const pair = (c) => Array.isArray(c) && c.length === 2 && c.every((x) => nat(x, MAX_MS));
      if (!Array.isArray(m.clocks) || m.clocks.length !== m.moves.length + 1 || !m.clocks.every(pair)) return null;
      return { t: 'sync', game: m.game, moves: m.moves.slice(), spent: m.spent.slice(), clocks: m.clocks.map((c) => c.slice()) };
    }
    case 'move':
      // ply はこの手を指す前の手数。left は指した側の残りの持ち時間（ミリ秒）、spent はこの手に使った時間
      if (typeof m.usi !== 'string' || !USI_RE.test(m.usi) || !nat(m.ply, MAX_PLY) || !nat(m.left, MAX_MS) || !nat(m.spent, MAX_MS)) return null;
      return { t: 'move', usi: m.usi, ply: m.ply, left: m.left, spent: m.spent };
    case 'undo-ask':
    case 'undo-yes':
    case 'undo-no':
      if (!nat(m.ply, MAX_PLY)) return null;
      return { t: m.t, ply: m.ply };
    case 'resign':
    case 'flag':
    case 'declare':
      // flag：自分の持ち時間が切れた（負けを伝える）。declare：入玉宣言
      if (!nat(m.ply, MAX_PLY)) return null;
      return { t: m.t, ply: m.ply };
    case 'rematch-ask':
    case 'rematch-yes':
    case 'rematch-no':
      if (m.t === 'rematch-yes' && !ID_RE.test(m.game)) return null;
      return m.t === 'rematch-yes' ? { t: m.t, game: m.game } : { t: m.t };
    case 'bye':
      return { t: 'bye' };
    default:
      return null;
  }
}

/* ---------- 画面に出す言葉 ---------- */

const CODE_MESSAGES = {
  empty: '返事コードを貼ってください。',
  broken: 'コードが途中で切れているか、別の文字が混ざっているようです。送られてきたコードを最初から最後までもう一度コピーしてください。',
  version: 'このページとは違う版のコードです。相手にこのページを開き直して、作り直してもらってください。',
  'other-app': 'ふたり将棋のコードではないようです（イトデンワのコードかもしれません）。ふたり将棋で作ったものを貼ってください。',
  'too-large': 'コードが長すぎて読めませんでした。送られてきたものをそのまま貼ってください。',
  'kind-mismatch': 'これは招待リンクです。相手が招待リンクを開いたあとに出る「返事コード」を貼ってください。',
  'id-mismatch': 'この返事コードは、別の招待リンクへの返事です。今の招待リンクを相手に送り直し、返事コードを作り直してもらってください。',
};

function codeMessage(err) {
  const reason = err && err.reason;
  return CODE_MESSAGES[reason] || CODE_MESSAGES.broken;
}

function timeLabel(main, byo) {
  if (!main && !byo) return '持ち時間なし';
  const parts = [];
  parts.push(main ? '持ち時間' + main / 60 + '分' : '持ち時間なし');
  parts.push(byo ? '秒読み' + byo + '秒' : '切れ負け');
  if (!main) return '一手' + byo + '秒';
  return parts.join('・');
}

return {
  ICE_SERVERS, GATHER_TIMEOUT_MS, KINDS, VERSION, MAX_TEXT, NAME_MAX, MAIN_CHOICES, BYO_CHOICES, CodeError,
  makeId, cleanName, slimSdp, countCandidates, reachability,
  toBase64Url, fromBase64Url, encodeCode, decodeCode, extractCode, inviteUrl,
  cleanMessage, codeMessage, timeLabel,
};
});
