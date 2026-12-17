/* ウツシエ：招待リンクと返事コードの作り方・読み方、見せる側と見る側の合図、画面に出す言葉（画面と WebRTC に依存しない部分）
   ブラウザでは window.Utsushie、Node では module.exports として使う。外部ライブラリなし。
   圧縮は CompressionStream（deflate-raw）、確認コードは crypto.subtle を使う（どちらもブラウザと Node 18 以降に標準である）。
   コードの形はイトデンワ（ito-denwa/）と同じ考え方だが、作品フォルダごとに独立させるため共有せずに持つ
   （片方を直したときに、もう片方の公開ページが黙って変わらないように） */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Utsushie = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ---------- 外部とのやりとり ---------- */

// 自分のグローバル IP アドレスとポートを知るために問い合わせる STUN サーバー（外部への送信はこれだけ）。
// イトデンワと同じ送り先にそろえている。TURN（中継サーバー）は置かない。無料で使える公開の TURN はなく、
// 自前で置くと固定費がかかるため。送り先を変えるときは about.html の「外部送信について」と README も直す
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

// TCP の経路候補を落とす。映像は UDP でつながるのが普通で、TCP 候補は招待リンクを長くするだけのことが多い。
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

// expected を渡すと、別の種類のコードを貼ったときに kind-mismatch で知らせる。
// 中身は映像の枠（m=video）がある SDP に限る。この作品のコードは必ず画面の映像を含むため、それ以外は壊れたものとして断る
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
  if (nl < 0 || !ID_RE.test(id) || !/^v=0\r?\n/.test(sdp) || !/^m=video /m.test(sdp)) throw new CodeError('broken');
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

/* ---------- 見せる側と見る側の合図（データチャネル） ---------- */

// 見せる側から見る側へ、今の状態を知らせる。映像が止まっただけでは、一時停止なのか回線の不調なのか
// 見る側には区別がつかないため、言葉で送る。見る側から送るのは「見るのをやめた」だけ
const SIGNALS = ['live', 'paused', 'stopped', 'bye'];
const SURFACES = ['monitor', 'window', 'browser', ''];
const MAX_SIGNAL = 512;

function makeSignal(type, extra) {
  if (!SIGNALS.includes(type)) throw new TypeError('合図の種類が違う: ' + type);
  const msg = { t: type };
  if (type === 'live' && extra) {
    if (SURFACES.includes(extra.surface)) msg.surface = extra.surface;
    if (typeof extra.audio === 'boolean') msg.audio = extra.audio;
  }
  return JSON.stringify(msg);
}

// 相手から届いた文字を読む。形が違うものは null にして無視する（相手のページが別の版でも止まらないように）
function readSignal(text) {
  if (typeof text !== 'string' || text.length > MAX_SIGNAL) return null;
  let v;
  try { v = JSON.parse(text); } catch (e) { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v) || !SIGNALS.includes(v.t)) return null;
  const out = { type: v.t };
  if (v.t === 'live') {
    out.surface = SURFACES.includes(v.surface) ? v.surface : '';
    out.audio = v.audio === true;
  }
  return out;
}

/* ---------- 画面の送り出しに使えるか ---------- */

// 送り出しに使えるかを、ブラウザが持っている機能で判定する（端末名で決めると、対応した新しい版を締め出すため）。
// Android の Chrome・Firefox は、かつて getDisplayMedia を持っていても必ず NotAllowedError で失敗していたので、
// 持っていても失敗したときは shareErrorText で同じ案内に寄せる
function shareSupport(env) {
  const e = env || {};
  if (e.isSecureContext === false) return 'insecure';
  const md = e.mediaDevices;
  if (!md || typeof md.getDisplayMedia !== 'function') return 'no-api';
  return 'ok';
}

function surfaceLabel(surface) {
  switch (surface) {
    case 'monitor': return '画面全体';
    case 'window': return 'ウィンドウ';
    case 'browser': return 'タブ';
    default: return '画面';
  }
}

function sizeLabel(w, h) {
  if (!(w > 0) || !(h > 0)) return '';
  return Math.round(w) + '×' + Math.round(h);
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

const NO_SHARE_TEXT = 'この端末のブラウザは、画面の送り出しに対応していません（Android のブラウザなど）。パソコンの Chrome・Edge・Firefox・Safari で開いてください。見る側としては、この端末でも使えます。';

// getDisplayMedia の失敗を、見せる側の言葉にする。support は shareSupport の結果
function shareErrorText(err, support, audioWanted) {
  if (support === 'insecure') return 'このページは安全な接続（https）で開いたときだけ画面を共有できます。公開ページのアドレスから開き直してください。';
  if (support === 'no-api') return NO_SHARE_TEXT;
  const name = err && err.name;
  if (name === 'NotAllowedError') return '画面の共有が始まりませんでした。選ぶ画面で「キャンセル」を押したか、ブラウザかパソコンの設定で画面の収録が許可されていないようです（Mac は「システム設定」の「プライバシーとセキュリティ」にある画面収録の項目で、使っているブラウザを許可します）。スマートフォンでこの表示になったときは、その端末は送り出しに対応していません。';
  if (name === 'NotFoundError') return '共有できる画面が見つかりませんでした。';
  if (name === 'NotReadableError' || name === 'AbortError') return '選んだ画面を読み取れませんでした。ほかのアプリが画面を使っていないか確かめて、やり直してください。';
  if (name === 'InvalidStateError') return 'ボタンを押したあとすぐでないと、画面を選べません。もう一度ボタンを押してください。';
  if (name === 'TypeError' && audioWanted) return 'このブラウザは音の共有に対応していないようです。「音も送る」のチェックを外したので、もう一度ボタンを押してください（音を送れるのは Chrome と Edge です）。';
  return '画面を共有できませんでした（' + (name || 'エラー') + '）。';
}

/* ---------- 音 ---------- */

// 選んだ画面に音が入っているかを、見せる側に伝える。音は Chrome と Edge だけが送れ、
// タブは「タブの音声も共有する」をオンにしたとき、画面全体は Windows と ChromeOS だけ（MDN の互換性データ）。
// wanted：「音も送る」を選んだか、hasTrack：選んだ画面に音のトラックがあるか、surface：displaySurface
// 返り値は { tone, text }。音を送れているときは null
function audioCheck(wanted, hasTrack, surface) {
  if (!wanted) return { tone: 'warn', text: '音は送っていません。音も見せたいときは、最初の画面で「音も送る」にチェックを入れて始め直してください。' };
  if (hasTrack) return null;
  const tab = '音を流しているタブ（YouTube など）を「タブ」から選び、選ぶ窓の「タブの音声も共有する」をオンにしてください';
  let text;
  if (surface === 'browser') text = '選んだタブの音が入っていません。「画面を選び直す」で同じタブを選び、選ぶ窓の「タブの音声も共有する」をオンにしてください。';
  else if (surface === 'window') text = 'ウィンドウを選ぶと、音が入らないことがほとんどです。「画面を選び直す」で、' + tab + '。';
  else if (surface === 'monitor') text = '画面全体の音を送れるのは Windows と ChromeOS の Chrome・Edge だけで、選ぶ窓の「システムの音声も共有する」をオンにしたときです。Mac では「画面を選び直す」で、' + tab + '。';
  else text = '選んだ画面には音が入っていません。音を送れるのは Chrome と Edge です。「画面を選び直す」で、' + tab + '。';
  return { tone: 'warn', text: text + '音を流す側は、そのタブの音をミュートしないでください。' };
}

// RTCPeerConnection.connectionState を、画面の言葉にする。role は 'host'（見せる側）か 'guest'（見る側）
function connectionMessage(state, role) {
  switch (state) {
    case 'new':
    case 'connecting': return { tone: 'wait', text: 'つないでいます…' };
    case 'connected': return { tone: 'ok', text: role === 'host' ? '相手に画面が映っています' : 'つながりました' };
    case 'disconnected': return { tone: 'warn', text: '通信が途切れています。電波のよい場所で少し待つと戻ることがあります。' };
    case 'failed': return { tone: 'bad', text: 'つながりませんでした。最初からやり直してください。' };
    case 'closed': return { tone: 'end', text: '共有を終えました' };
    default: return { tone: 'wait', text: '' };
  }
}

// 見る側に出す、見せる側の今の状態
function remoteShareMessage(signal) {
  if (!signal) return { tone: 'wait', text: '画面が届くのを待っています…' };
  switch (signal.type) {
    case 'live': return { tone: 'ok', text: '相手の' + surfaceLabel(signal.surface) + 'を映しています' + (signal.audio ? '（音つき）' : '（音は送られていません）') };
    case 'paused': return { tone: 'warn', text: '相手が共有を一時停止しています。止める直前の画面のまま表示しています。' };
    case 'stopped': return { tone: 'warn', text: '相手の画面の共有が止まりました。相手が画面を選び直すと、また映ります。' };
    case 'bye': return { tone: 'end', text: '相手が共有を終えました' };
    default: return { tone: 'wait', text: '' };
  }
}

function lengthLabel(n) {
  return n.toLocaleString('ja-JP') + '字';
}

return {
  ICE_SERVERS, GATHER_TIMEOUT_MS, KINDS, VERSION, MAX_TEXT, MAX_SIGNAL, CodeError,
  makeId, slimSdp, countCandidates, reachability, fingerprintOf,
  toBase64Url, fromBase64Url, encodeCode, decodeCode, extractCode, inviteUrl,
  safetyCode, makeSignal, readSignal, shareSupport, surfaceLabel, sizeLabel,
  codeMessage, shareErrorText, audioCheck, connectionMessage, remoteShareMessage, lengthLabel, NO_SHARE_TEXT,
};
});
