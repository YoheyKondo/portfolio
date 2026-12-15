/* イトデンワ：招待リンクと返事コードの作り方・読み方、接続の状態の言い換え（画面と WebRTC に依存しない部分）
   ブラウザでは window.ItoDenwa、Node では module.exports として使う。外部ライブラリなし。
   圧縮は CompressionStream（deflate-raw）、確認コードは crypto.subtle を使う（どちらもブラウザと Node 18 以降に標準である） */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ItoDenwa = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ---------- 外部とのやりとり ---------- */

// 自分のグローバル IP アドレスとポートを知るために問い合わせる STUN サーバー（外部への送信はこれだけ）。
// TURN（中継サーバー）は置かない。無料で使える公開の TURN はなく、自前で置くと費用がかかるため（2026-12-15 ユーザー決定）。
// 送り先を変えるときは about.html の「外部送信について」も直す
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

// 経路の候補集め（ICE gathering）を待つ上限。STUN が応えないネットワークでも画面が止まらないように打ち切る
const GATHER_TIMEOUT_MS = 5000;

/* ---------- コードの形 ---------- */

// 招待コードは I、返事コードは R で始める。取り違えて貼ったときに、どちらを貼ったのかを伝えられるように
const KINDS = { invite: 'I', reply: 'R' };
const VERSION = '1';
// 解凍した中身の上限。SDP は数 KB なので、これを超えるものは壊れているか悪意のある入力として捨てる
const MAX_TEXT = 64 * 1024;
const ID_RE = /^[a-z0-9]{6}$/;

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

/* ---------- SDP を短くする ---------- */

// TCP の経路候補を落とす。音声・映像は UDP でつながるのが普通で、TCP 候補は招待リンクを長くするだけのことが多い。
// コーデックや拡張の行は消さない（消すとブラウザの組み合わせによってはつながらなくなるため）
function slimSdp(sdp) {
  const lines = String(sdp).split(/\r?\n/);
  const kept = lines.filter((l) => !(/^a=candidate:/.test(l) && / tcp /i.test(l)));
  return kept.join('\r\n');
}

// 経路の候補を種類ごとに数える（host：端末の住所、srflx：STUN で分かった外からの住所、relay：中継）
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

function fingerprintOf(sdp) {
  const m = String(sdp).match(/^a=fingerprint:sha-256 ([0-9A-Fa-f:]+)/m);
  return m ? m[1].toUpperCase() : '';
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

/* ---------- コードを作る・読む ---------- */

async function encodeCode(kind, id, sdp) {
  if (!KINDS[kind]) throw new TypeError('kind は invite か reply');
  if (!ID_RE.test(id)) throw new TypeError('id は小文字の英数字 6 字');
  const text = id + '\n' + slimSdp(sdp);
  const packed = await pipeBytes(new TextEncoder().encode(text), new CompressionStream('deflate-raw'));
  return KINDS[kind] + VERSION + '.' + toBase64Url(packed);
}

// 貼られた文字から、コードの部分だけを取り出す。
// 招待リンクごと貼られても、LINE などで途中に改行や空白が入っても読めるようにする
function extractCode(input) {
  const text = String(input || '');
  const hash = text.indexOf('#');
  const body = (hash >= 0 ? text.slice(hash + 1) : text).replace(/\s+/g, '');
  const m = body.match(/([A-Za-z])(\d+)\.([A-Za-z0-9_-]*)/);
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
  if (parts.version !== VERSION) throw new CodeError('version');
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
  const id = text.slice(0, nl);
  const sdp = text.slice(nl + 1);
  if (nl < 0 || !ID_RE.test(id) || !/^v=0\r?\n/.test(sdp) || !/^m=(audio|video) /m.test(sdp)) throw new CodeError('broken');
  return { kind, id, sdp };
}

// 今のページのアドレスから招待リンクを作る（# より後ろはサーバーに送られない）
function inviteUrl(pageHref, code) {
  return String(pageHref).split('#')[0] + '#' + code;
}

/* ---------- 確認コード ---------- */

// 2 人の暗号鍵の指紋（DTLS fingerprint）から、両方の画面に同じ数字を出す。
// 読み上げて一致すれば、招待リンクや返事コードが途中ですり替えられていない（間に誰も入っていない）と分かる
async function safetyCode(fpA, fpB) {
  if (!fpA || !fpB) return '';
  const joined = [fpA.toUpperCase(), fpB.toUpperCase()].sort().join('|');
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(joined)));
  const n = ((hash[0] << 24) >>> 0) + (hash[1] << 16) + (hash[2] << 8) + hash[3];
  const digits = String(n % 100000000).padStart(8, '0');
  return digits.slice(0, 4) + ' ' + digits.slice(4);
}

/* ---------- 画面に出す言葉 ---------- */

const CODE_MESSAGES = {
  empty: '返事コードを貼ってください。',
  broken: 'コードが途中で切れているか、別の文字が混ざっているようです。送られてきたコードを最初から最後までもう一度コピーしてください。',
  version: 'このページとは違う版のコードです。相手にこのページを開き直して、作り直してもらってください。',
  'too-large': 'コードが長すぎて読めませんでした。送られてきたものをそのまま貼ってください。',
  'kind-mismatch': 'これは招待リンクです。相手が招待リンクを開いたあとに出る「返事コード」を貼ってください。',
  'id-mismatch': 'この返事コードは、別の招待リンクへの返事です。今の招待リンクを相手に送り直し、返事コードを作り直してもらってください。',
};

function codeMessage(err) {
  const reason = err && err.reason;
  return CODE_MESSAGES[reason] || CODE_MESSAGES.broken;
}

// RTCPeerConnection.connectionState を、通話中の画面の言葉にする
function connectionMessage(state) {
  switch (state) {
    case 'new':
    case 'connecting': return { tone: 'wait', text: 'つないでいます…' };
    case 'connected': return { tone: 'ok', text: 'つながりました' };
    case 'disconnected': return { tone: 'warn', text: '通信が途切れています。電波のよい場所で少し待つと戻ることがあります。' };
    case 'failed': return { tone: 'bad', text: 'つながりませんでした。最初からやり直してください。' };
    case 'closed': return { tone: 'end', text: '通話を終えました' };
    default: return { tone: 'wait', text: '' };
  }
}

function lengthLabel(n) {
  return n.toLocaleString('ja-JP') + '字';
}

return {
  ICE_SERVERS, GATHER_TIMEOUT_MS, KINDS, VERSION, MAX_TEXT, CodeError,
  makeId, slimSdp, countCandidates, reachability, fingerprintOf,
  toBase64Url, fromBase64Url, encodeCode, decodeCode, extractCode, inviteUrl,
  safetyCode, codeMessage, connectionMessage, lengthLabel,
};
});
