/* テワタシ：招待リンクと返事コードの作り方・読み方、ファイルの受け渡しの決まりごと（画面と WebRTC に依存しない部分）
   ブラウザでは window.Tewatashi、Node では module.exports として使う。外部ライブラリなし。
   圧縮は CompressionStream（deflate-raw）、確認コードは crypto.subtle を使う（どちらもブラウザと Node 18 以降に標準である）
   つなぎ方はイトデンワ（../ito-denwa/）と同じ。共通のファイルにしないのは、片方だけ直したときにもう片方の公開ページを壊さないため */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Tewatashi = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ---------- 外部とのやりとり ---------- */

// 自分のグローバル IP アドレスとポートを知るために問い合わせる STUN サーバー（外部への送信はこれだけ）。
// TURN（中継サーバー）は置かない。無料で使える公開の TURN はなく、自前で置くと費用がかかるため（2026-12-16 ユーザー決定：固定費 0 円）。
// 送り先を変えるときは about.html の「外部送信について」も直す
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];

// 経路の候補集め（ICE gathering）を待つ上限。STUN が応えないネットワークでも画面が止まらないように打ち切る
const GATHER_TIMEOUT_MS = 5000;

/* ---------- コードの形 ---------- */

// 招待コードは F、返事コードは G で始める。イトデンワ（I / R）のコードを貼られても、別のアプリのものだと分かるように
const KINDS = { invite: 'F', reply: 'G' };
const FOREIGN = { I: 'ito-denwa', R: 'ito-denwa' };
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

// TCP の経路候補を落とす。データチャネルも UDP でつながるのが普通で、TCP 候補は招待リンクを長くするだけのことが多い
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
  if (FOREIGN[parts.letter]) throw new CodeError('other-app');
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
  if (nl < 0 || !ID_RE.test(id) || !/^v=0\r?\n/.test(sdp) || !/^m=application /m.test(sdp)) throw new CodeError('broken');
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

/* ---------- 受け渡しの決まりごと ---------- */

// 1 回に送るかたまり。16 KiB にするのは、ブラウザの組み合わせによって受け取れる 1 通の大きさが違い、
// 小さいほうがどの組み合わせでも確実に届くため（大きくしても速さはほとんど変わらない）
const CHUNK = 16 * 1024;
// ファイルから一度に読み出す量。16 KiB ずつ読むと読み出しの待ちが増えて遅くなるので、まとめて読んでから分ける
const READ_BLOCK = 1024 * 1024;
// 送信待ちがこれを超えたら止め、LOW_WATER まで減ったら再開する（全部を一度に積むとメモリを使い切るため）
const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;
// 受け取る側は全部をメモリに置いてから保存するので、大きすぎると端末が落ちる。
// LARGE を超えたら注意を出し、LIMIT を超えたら送らない（どちらも目安。端末のメモリ次第で、これより小さくても失敗することがある）
const LARGE = 500 * 1024 * 1024;
const LIMIT = 2 * 1024 * 1024 * 1024;
// 文字のメッセージの上限（UTF-8 で 1 文字最大 3 バイトでも 1 通に収まる長さ）
const MAX_MESSAGE_CHARS = 4000;
const MAX_NAME = 120;
const PROTOCOL = 1;

function sizeVerdict(size) {
  if (!Number.isFinite(size) || size < 0) return 'unknown';
  if (size > LIMIT) return 'too-large';
  if (size > LARGE) return 'large';
  return 'ok';
}

// 相手から届いたファイル名を、保存してよい形にする。
// フォルダの区切りや制御文字を消し、先頭の点（隠しファイル）と長すぎる名前を避ける。拡張子はできるだけ残す
function safeName(name) {
  let s = String(name == null ? '' : name)
    .replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '');
  if (!s) return 'ファイル';
  const chars = Array.from(s);
  if (chars.length <= MAX_NAME) return s;
  const dot = s.lastIndexOf('.');
  const ext = dot > 0 ? Array.from(s.slice(dot)) : [];
  const keepExt = ext.length > 0 && ext.length <= 16 ? ext : [];
  return chars.slice(0, MAX_NAME - keepExt.length).join('') + keepExt.join('');
}

function safeMime(mime) {
  const s = String(mime || '');
  return /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(s) && s.length <= 100 ? s.toLowerCase() : 'application/octet-stream';
}

const FILE_ID_RE = /^[a-z0-9]{1,16}$/;

// 相手から届いた文字のメッセージ（制御用）を読み、形が違うものは null にする。
// 相手のブラウザが書き換えられていても、こちらの画面が壊れないように中身を一つずつ確かめる
function parseControl(raw) {
  if (typeof raw !== 'string' || raw.length > 20000) return null;
  let m;
  try { m = JSON.parse(raw); } catch (e) { return null; }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
  switch (m.t) {
    case 'hello':
      return Number.isInteger(m.v) ? { t: 'hello', v: m.v } : null;
    case 'text':
      if (typeof m.body !== 'string' || !m.body || m.body.length > MAX_MESSAGE_CHARS) return null;
      return { t: 'text', body: m.body };
    case 'file':
      if (!FILE_ID_RE.test(String(m.id)) || !Number.isSafeInteger(m.size) || m.size < 0) return null;
      return { t: 'file', id: m.id, name: safeName(m.name), size: m.size, mime: safeMime(m.mime) };
    case 'end':
    case 'cancel':
      return FILE_ID_RE.test(String(m.id)) ? { t: m.t, id: m.id } : null;
    case 'bye':
      return { t: 'bye' };
    default:
      return null;
  }
}

function control(obj) {
  return JSON.stringify(obj);
}

// 受け取る側の帳簿。届いた順に、制御のメッセージとファイルの中身を受け、起きたことを返す。
// データチャネルは順番どおり・取りこぼしなしで届けるので（ordered かつ再送の上限なし）、
// 「file → 中身 → end」の順に来るものとして数え、合わなければ壊れたものとして捨てる
class Receiver {
  constructor() {
    this.current = null;
  }

  // 戻り値：{ type: 'start' | 'progress' | 'done' | 'cancelled' | 'refused' | 'error', ... }
  control(m) {
    if (m.t === 'file') {
      const events = [];
      if (this.current) events.push(this.abort('error', 'interrupted'));
      const verdict = sizeVerdict(m.size);
      if (verdict === 'too-large' || verdict === 'unknown') {
        events.push({ type: 'refused', id: m.id, name: m.name, size: m.size, reason: verdict });
        return events;
      }
      this.current = { id: m.id, name: m.name, size: m.size, mime: m.mime, received: 0, parts: [] };
      events.push({ type: 'start', id: m.id, name: m.name, size: m.size, mime: m.mime, large: verdict === 'large' });
      return events;
    }
    if (m.t === 'end') {
      const cur = this.current;
      if (!cur || cur.id !== m.id) return [];
      if (cur.received !== cur.size) return [this.abort('error', 'short')];
      this.current = null;
      return [{ type: 'done', id: cur.id, name: cur.name, size: cur.size, mime: cur.mime, parts: cur.parts }];
    }
    if (m.t === 'cancel') {
      if (!this.current || this.current.id !== m.id) return [];
      return [this.abort('cancelled', 'peer')];
    }
    return [];
  }

  // bytes は ArrayBuffer か Uint8Array
  data(bytes) {
    const cur = this.current;
    const n = bytes.byteLength;
    if (!cur) return [];
    if (cur.received + n > cur.size) return [this.abort('error', 'overflow')];
    cur.parts.push(bytes);
    cur.received += n;
    return [{ type: 'progress', id: cur.id, received: cur.received, size: cur.size }];
  }

  // こちらから取り消したとき・接続が切れたとき
  abort(type, reason) {
    const cur = this.current;
    this.current = null;
    if (!cur) return null;
    cur.parts = [];
    return { type: type || 'cancelled', id: cur.id, name: cur.name, reason };
  }
}

/* ---------- 画面に出す言葉と数字 ---------- */

function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return n + ' B';
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return (v >= 100 ? Math.round(v) : v.toFixed(1)) + ' ' + units[i];
}

function formatDuration(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '';
  const s = Math.ceil(sec);
  if (s < 60) return s + '秒';
  const m = Math.floor(s / 60);
  if (m < 60) return m + '分' + (s % 60 ? (s % 60) + '秒' : '');
  return Math.floor(m / 60) + '時間' + (m % 60) + '分';
}

// 進み具合。速さは始めてからの平均にする（瞬間の速さは揺れが大きく、残り時間が跳ねて読みにくいため）
function progressInfo(done, total, elapsedMs) {
  const ratio = total > 0 ? Math.min(1, done / total) : 1;
  const sec = elapsedMs / 1000;
  const rate = sec > 0.5 ? done / sec : 0;
  const remain = rate > 0 ? (total - done) / rate : NaN;
  return {
    percent: Math.floor(ratio * 100),
    label: formatBytes(done) + ' / ' + formatBytes(total),
    rate: rate > 0 ? formatBytes(rate) + '/秒' : '',
    remain: rate > 0 && done < total ? 'のこり約' + formatDuration(remain) : '',
  };
}

const CODE_MESSAGES = {
  empty: '返事コードを貼ってください。',
  broken: 'コードが途中で切れているか、別の文字が混ざっているようです。送られてきたコードを最初から最後までもう一度コピーしてください。',
  version: 'このページとは違う版のコードです。相手にこのページを開き直して、作り直してもらってください。',
  'too-large': 'コードが長すぎて読めませんでした。送られてきたものをそのまま貼ってください。',
  'kind-mismatch': 'これは招待リンクです。相手が招待リンクを開いたあとに出る「返事コード」を貼ってください。',
  'id-mismatch': 'この返事コードは、別の招待リンクへの返事です。今の招待リンクを相手に送り直し、返事コードを作り直してもらってください。',
  'other-app': 'これは通話（イトデンワ）のコードです。ファイルを送るときは、このページで作った招待リンクと返事コードを使ってください。',
};

function codeMessage(err) {
  const reason = err && err.reason;
  return CODE_MESSAGES[reason] || CODE_MESSAGES.broken;
}

function connectionMessage(state) {
  switch (state) {
    case 'new':
    case 'connecting': return { tone: 'wait', text: 'つないでいます…' };
    case 'connected': return { tone: 'ok', text: 'つながっています' };
    case 'disconnected': return { tone: 'warn', text: '通信が途切れています。電波のよい場所で少し待つと戻ることがあります。' };
    case 'failed': return { tone: 'bad', text: 'つながりが切れました。続けるときは、最初の画面から招待リンクを作り直してください。' };
    case 'closed': return { tone: 'end', text: '接続を終えました' };
    default: return { tone: 'wait', text: '' };
  }
}

function lengthLabel(n) {
  return n.toLocaleString('ja-JP') + '字';
}

return {
  ICE_SERVERS, GATHER_TIMEOUT_MS, KINDS, VERSION, MAX_TEXT, CodeError,
  makeId, slimSdp, countCandidates, reachability, fingerprintOf,
  toBase64Url, fromBase64Url, encodeCode, decodeCode, extractCode, inviteUrl, safetyCode,
  CHUNK, READ_BLOCK, HIGH_WATER, LOW_WATER, LARGE, LIMIT, MAX_MESSAGE_CHARS, PROTOCOL,
  sizeVerdict, safeName, safeMime, parseControl, control, Receiver,
  formatBytes, formatDuration, progressInfo, codeMessage, connectionMessage, lengthLabel,
};
});
