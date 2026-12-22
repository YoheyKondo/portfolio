/* ミツトモシ：2 人で遊ぶときの、招待リンクと返事コードの作り方・読み方と、送り合うメッセージの確かめ方（画面と WebRTC に依存しない部分）。
   招待リンクと返事コードの作りは、ふたり将棋（../../futari-shogi/assets/link.js）・イトデンワと同じ（中身の見出しと版の文字が違う）。
   ブラウザでは window.MANet、Node では module.exports として使う。外部ライブラリなし */
(function (root, factory) {
  'use strict';
  const world = root.MAWorld || (typeof require === 'function' ? require('./world.js') : null);
  const api = factory(world);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MANet = api;
})(typeof self !== 'undefined' ? self : this, function (WD) {
'use strict';

/* ---------- 外部とのやりとり ---------- */

// 自分のグローバル IP アドレスとポートを知るために問い合わせる STUN サーバー（外部への送信はこれだけ）。
// イトデンワ・ふたり将棋と同じ送り先にそろえる。TURN（中継サーバー）は置かない。無料で使える公開の TURN はなく、
// 自前で置くと費用がかかるため（2026-12-15 ユーザー決定。イトデンワのとき）。
// 送り先を変えるときは about.html の「外部送信について」も直す
const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];
const GATHER_TIMEOUT_MS = 5000;

/* ---------- コードの形 ---------- */

// 招待は I、返事は R で始める。ふたり将棋（S1）・イトデンワ（1）のコードと貼り間違えたときに気づけるよう、版を T で始める（送り合う形を変えるたびに T1 → T2 → T3 → T4 と上げる）
const KINDS = { invite: 'I', reply: 'R' };
const VERSION = 'T4';
const MAX_TEXT = 64 * 1024;
const ID_RE = /^[a-z0-9]{6}$/;

class CodeError extends Error {
  constructor(reason, message) {
    super(message || reason);
    this.name = 'CodeError';
    this.reason = reason;
  }
}

function makeId(bytes) {
  const src = bytes || globalThis.crypto.getRandomValues(new Uint8Array(6));
  return Array.from(src.slice(0, 6), (b) => (b % 36).toString(36)).join('');
}

// TCP の経路候補を落とす（データの通り道は UDP でつながるのが普通で、TCP 候補は招待リンクを長くするだけのことが多い）
function slimSdp(sdp) {
  return String(sdp).split(/\r?\n/).filter((l) => !(/^a=candidate:/.test(l) && / tcp /i.test(l))).join('\r\n');
}

// 外からの住所が 1 つもなければ、同じ Wi-Fi の中でしかつながらない見込みが高い
function reachability(sdp) {
  let outer = 0, host = 0;
  for (const m of String(sdp).matchAll(/^a=candidate:.* typ (host|srflx|prflx|relay)\b/gm)) {
    if (m[1] === 'host') host++;
    else outer++;
  }
  if (outer) return 'internet';
  return host ? 'local-only' : 'none';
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

/* ---------- 招待と返事 ---------- */

// 中身は「{ id } ＋ 改行 ＋ SDP」。id は招待ごとの合い札で、返事にも同じ物を入れ、別の招待への返事を貼ったときに気づけるようにする
async function encodeCode(kind, id, sdp) {
  if (!KINDS[kind]) throw new TypeError('kind は invite か reply');
  if (!ID_RE.test(id)) throw new TypeError('id の形が違う');
  const text = JSON.stringify({ id }) + '\n' + slimSdp(sdp);
  const packed = await pipeBytes(new TextEncoder().encode(text), new CompressionStream('deflate-raw'));
  return KINDS[kind] + VERSION + '.' + toBase64Url(packed);
}

// 招待リンクごと貼られても、途中に改行や空白が入っても読めるようにする
function extractCode(input) {
  const text = String(input || '');
  const hash = text.indexOf('#');
  const body = (hash >= 0 ? text.slice(hash + 1) : text).replace(/\s+/g, '');
  const m = body.match(/([A-Za-z])([A-Za-z]?\d+)\.([A-Za-z0-9_-]*)/);
  if (!m) return null;
  return { letter: m[1].toUpperCase(), version: m[2], payload: m[3] };
}

async function decodeCode(input, expected) {
  if (!String(input || '').trim()) throw new CodeError('empty');
  const parts = extractCode(input);
  if (!parts || !parts.payload) throw new CodeError('broken');
  const kind = Object.keys(KINDS).find((k) => KINDS[k] === parts.letter);
  if (!kind) throw new CodeError('broken');
  if (parts.version !== VERSION) throw new CodeError(/^(S?\d+)$/.test(parts.version) ? 'other-app' : 'version');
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
  let id = '';
  try { id = JSON.parse(text.slice(0, nl)).id; } catch (e) { id = ''; }
  const sdp = text.slice(nl + 1);
  if (!ID_RE.test(id) || !/^v=0\r?\n/.test(sdp) || !/^m=application /m.test(sdp)) throw new CodeError('broken');
  return { kind, id, sdp };
}

function inviteUrl(pageHref, code) {
  return String(pageHref).split('#')[0] + '#' + code;
}

const CODE_MESSAGES = {
  empty: '返事コードを貼ってください。',
  broken: 'コードが途中で切れているか、別の文字が混ざっているようです。送られてきたコードを最初から最後までもう一度コピーしてください。',
  version: 'このページとは違う版のコードです。相手にこのページを開き直して、作り直してもらってください。',
  'other-app': 'ミツトモシのコードではないようです（ふたり将棋やイトデンワのコードかもしれません）。',
  'too-large': 'コードが長すぎて読めませんでした。送られてきたものをそのまま貼ってください。',
  'kind-mismatch': 'これは招待リンクです。相手が招待リンクを開いたあとに出る「返事コード」を貼ってください。',
  'id-mismatch': 'この返事コードは、別の招待リンクへの返事です。今の招待リンクを相手に送り直し、返事コードを作り直してもらってください。',
};

function codeMessage(err) {
  return CODE_MESSAGES[err && err.reason] || CODE_MESSAGES.broken;
}

/* ---------- 遊んでいる間のメッセージ ----------
   ホスト（招待した側）が進みを持ち、ゲスト（招待された側）は入力を送って、ホストから届く様子を描く。
   相手のページが古い・壊れた・悪意のある値は捨てる（形の違う物は null） */

const HERO_IDS = WD.HERO_IDS;
const ROOM_IDS = Object.keys(WD.ROOMS);
const ENEMY_IDS = Object.keys(WD.ENEMIES);
const DIRS = ['u', 'd', 'l', 'r'];
const ATK_KINDS = ['', 'ken', 'ken2', 'yari', 'yari2', 'jutsu', 'jutsu2', 'bume', 'bume2', 'kaku', 'kaku2', 'yumi', 'yumi2', 'muchi', 'muchi2', 'mizu', 'mizu2', 'fude', 'fude2', 'hono', 'hono2'];
const ENEMY_ST = ['idle', 'hop', 'rush', 'aim', 'dizzy', 'puff', 'lunge', 'crouch', 'wake', 'tired', 'seeds', 'roots', 'summon', 'jump'];
const SHOT_KINDS = ['bolt', 'spore', 'seed', 'boom', 'boom2', 'arrow', 'wisp', 'ember', 'bubble', 'flame'];
const PICK_KINDS = ['herb', 'ether'];
const FX_KINDS = ['num', 'heal', 'lvup', 'poof', 'spark', 'lit', 'chest', 'pick', 'sparkle', 'ring', 'mark', 'root', 'splash', 'flame', 'swap', 'snd'];
const SOUNDS = ['swing', 'spin', 'dash', 'bolt', 'hit', 'parry', 'down', 'hurt', 'fall', 'ready', 'heal', 'revive', 'lvup', 'lit', 'chest', 'pick', 'swap', 'rush', 'puff', 'root', 'roar', 'bossdown', 'punch'];
const MODES = ['play', 'over', 'clear'];

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const pick = (v, list) => (list.includes(v) ? v : null);

function parse(raw) {
  if (typeof raw !== 'string') return isObj(raw) ? raw : null;
  if (raw.length > 64 * 1024) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

// ゲストからの入力：歩く向き（-1〜1）・攻撃ボタン・ダッシュボタン・メニューを開いているか
function cleanInput(m) {
  const mx = num(m.mx, -1, 1), my = num(m.my, -1, 1);
  if (mx === null || my === null) return null;
  return { t: 'in', mx, my, atk: m.atk === true, dash: m.dash === true, menu: m.menu === true };
}

// メニューで選んだ物
function cleanAct(m) {
  if (m.k === 'item' && PICK_KINDS.includes(m.item)) return { t: 'act', k: 'item', item: m.item };
  return null;
}

function cleanPlayer(p) {
  if (!isObj(p)) return null;
  const hero = pick(p.hero, HERO_IDS), x = num(p.x, -16, WD.MAP_W + 16), y = num(p.y, -16, WD.MAP_H + 16), dir = pick(p.dir, DIRS);
  const kind = pick(p.atkKind, ATK_KINDS);
  if (!hero || x === null || y === null || !dir || kind === null) return null;
  return {
    hero, x, y, dir, face: p.face === 'l' ? 'l' : 'r', atkKind: kind,
    walk: num(p.walk, 0, 1e7) || 0, atk: int(p.atk, 0, 60) || 0, atkFrame: int(p.atkFrame, 0, 60) || 0,
    charge: int(p.charge, 0, 60) || 0, inv: int(p.inv, 0, 120) || 0, down: p.down === true, revive: int(p.revive, 0, 200) || 0, hurt: int(p.hurt, 0, 30) || 0,
    dash: int(p.dash, 0, 30) || 0, dcd: int(p.dcd, 0, 600) || 0, dleft: int(p.dleft, 0, 3) || 0, boomOut: p.boomOut === true,
  };
}

function cleanEnemy(e) {
  if (!isObj(e)) return null;
  const type = pick(e.type, ENEMY_IDS), x = num(e.x, -32, WD.MAP_W + 32), y = num(e.y, -32, WD.MAP_H + 32);
  const maxHp = int(e.maxHp, 1, 9999), hp = int(e.hp, 0, 9999), st = pick(e.st, ENEMY_ST), dir = pick(e.dir, DIRS);
  if (!type || x === null || y === null || !maxHp || hp === null || !st || !dir) return null;
  return { id: int(e.id, 0, 1e9) || 0, type, x, y, z: num(e.z, 0, 48) || 0, hp: Math.min(hp, maxHp), maxHp, dir, st, t: int(e.t, 0, 9999) || 0, hurt: int(e.hurt, 0, 30) || 0 };
}

function cleanFx(f) {
  if (!isObj(f)) return null;
  const k = pick(f.k, FX_KINDS), id = int(f.id, 0, 1e9), x = num(f.x, -64, WD.MAP_W + 64), y = num(f.y, -64, WD.MAP_H + 64), t = int(f.t, 0, 60);
  if (!k || id === null || x === null || y === null || t === null) return null;
  const v = k === 'snd' ? pick(f.v, SOUNDS) : num(f.v, -9999, 9999);
  if (v === null) return null;
  return { id, k, x, y, v, t };
}

const list = (arr, max, fn) => (Array.isArray(arr) && arr.length <= max ? arr.map(fn) : null);
const allOk = (arr) => arr && arr.every((x) => x !== null);

// ホストから届く様子（sim.js の snapshot と同じ形）。描くのに使う値だけを、範囲を決めて取り出す
function cleanSnapshot(m) {
  const room = pick(m.room, ROOM_IDS), mode = pick(m.mode, MODES);
  if (!room || !mode || !isObj(m.heroes) || !isObj(m.inv)) return null;
  const heroes = {};
  for (const id of HERO_IDS) {
    const h = m.heroes[id];
    if (!isObj(h)) return null;
    const lv = int(h.lv, 1, WD.MAX_LV);
    if (!lv) return null;
    const st = WD.heroStats(id, lv);
    const xp = int(h.xp, 0, 1e6), hp = int(h.hp, 0, st.maxHp), mp = int(h.mp, 0, st.maxMp);
    if (xp === null || hp === null || mp === null) return null;
    heroes[id] = { lv, xp, hp, mp };
  }
  const players = list(m.players, 2, cleanPlayer);
  const enemies = list(m.enemies, 64, cleanEnemy);
  const shots = list(m.shots, 80, (s) => (isObj(s) && pick(s.k, SHOT_KINDS) && num(s.x, -16, WD.MAP_W + 16) !== null && num(s.y, -16, WD.MAP_H + 16) !== null ? { k: s.k, x: s.x, y: s.y, a: num(s.a, -4, 4) || 0, o: int(s.o, -1, 1) === null ? -1 : int(s.o, -1, 1) } : null));
  const pickups = list(m.pickups, 20, (p) => (isObj(p) && pick(p.k, PICK_KINDS) && num(p.x, 0, WD.MAP_W) !== null && num(p.y, 0, WD.MAP_H) !== null ? { k: p.k, x: p.x, y: p.y, t: int(p.t, 0, 9999) || 0 } : null));
  const fx = list(m.fx, 120, cleanFx);
  const lit = list(m.lit, ROOM_IDS.length, (id) => pick(id, WD.LANTERN_ROOMS));
  const opened = list(m.opened, ROOM_IDS.length, (id) => pick(id, ROOM_IDS));
  const beaten = list(m.beaten, WD.AREA_IDS.length, (a) => pick(a, WD.AREA_IDS));
  if (!players || players.length !== 2 || ![players, enemies, shots, pickups, fx, lit, opened, beaten].every(allOk)) return null;
  const herb = int(m.inv.herb, 0, 9), ether = int(m.inv.ether, 0, 9);
  if (herb === null || ether === null) return null;
  return {
    v: 1, tick: int(m.tick, 0, 1e9) || 0, mode, room, coop: true, paused: m.paused === true,
    msg: typeof m.msg === 'string' ? m.msg.slice(0, 60) : '', beaten,
    checkpoint: pick(m.checkpoint, ROOM_IDS) || room,
    inv: { herb, ether }, lit, opened, heroes, players, enemies, shots, pickups, fx,
  };
}

function cleanMessage(raw) {
  const m = parse(raw);
  if (!isObj(m) || typeof m.t !== 'string') return null;
  switch (m.t) {
    case 'in':
      return cleanInput(m);
    case 'act':
      return cleanAct(m);
    case 'pick':
      // 主人公選びで、ゲストが選んだ主人公（'' は選び直し中）
      return m.hero === '' || HERO_IDS.includes(m.hero) ? { t: 'pick', hero: m.hero } : null;
    case 'lobby':
      // ホストから届く、主人公選びの様子
      if (!(m.host === '' || HERO_IDS.includes(m.host)) || !(m.guest === '' || HERO_IDS.includes(m.guest))) return null;
      return { t: 'lobby', host: m.host, guest: m.guest };
    case 'start': {
      if (!Array.isArray(m.heroes) || m.heroes.length !== 2 || !m.heroes.every((h) => HERO_IDS.includes(h)) || m.heroes[0] === m.heroes[1]) return null;
      return { t: 'start', heroes: m.heroes.slice() };
    }
    case 'st': {
      const snap = cleanSnapshot(m.s);
      return snap ? { t: 'st', s: snap } : null;
    }
    case 'retry':
    case 'title':
    case 'bye':
      return { t: m.t };
    default:
      return null;
  }
}

return {
  ICE_SERVERS, GATHER_TIMEOUT_MS, KINDS, VERSION, MAX_TEXT, CodeError,
  makeId, slimSdp, reachability, toBase64Url, fromBase64Url, encodeCode, decodeCode, extractCode, inviteUrl, codeMessage,
  cleanMessage, cleanSnapshot,
};
});
