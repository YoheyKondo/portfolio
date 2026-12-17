/* ふたり将棋：画面の切り替え、盤の描画と操作、RTCPeerConnection とデータの通り道（DataChannel）、端末への保存。
   ルールは rules.js、1 局の進みは game.js、時計は clock.js、棋譜は kif.js、招待リンクとメッセージの形は link.js */
(function () {
'use strict';
const R = window.ShogiRules;
const C = window.ShogiClock;
const K = window.ShogiKif;
const G = window.ShogiGame;
const L = window.ShogiLink;
const $ = (id) => document.getElementById(id);
const now = () => performance.now();

/* ---------- 端末への保存 ---------- */

const STORE_KEY = 'futari-shogi-v1';
const HISTORY_MAX = 30;

function loadStore() {
  const base = { name: '', main: 600, byo: 30, side: 'r', current: null, history: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return base;
    if (typeof raw.name === 'string') base.name = L.cleanName(raw.name);
    if (L.MAIN_CHOICES.includes(raw.main)) base.main = raw.main;
    if (L.BYO_CHOICES.includes(raw.byo)) base.byo = raw.byo;
    if (['r', 'b', 'w'].includes(raw.side)) base.side = raw.side;
    // 続きの対局は、相手とつなぎ直すときに使う（終わった対局は history へ移す）
    if (raw.current && G.revive(raw.current) && !raw.current.result) base.current = raw.current;
    if (Array.isArray(raw.history)) base.history = raw.history.filter((h) => G.revive(h)).slice(0, HISTORY_MAX);
  } catch (e) {}
  return base;
}

let store = loadStore();

function saveStore() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) {}
}

/* ---------- 状態 ---------- */

const S = {
  pc: null,
  dc: null,
  role: null,         // 'host'（招待した）| 'guest'（招待された）
  header: null,       // 招待の中身（招待した側は自分で作ったもの）
  peerName: '',
  game: null,
  live: false,        // 相手とつながって対局中か
  connected: false,
  turnStart: 0,       // 今の手番が始まった時刻（performance.now）
  sel: null,          // 選んでいる駒 { from } か { drop: 種類 }
  targets: [],        // 選んだ駒の行き先
  focus: 0,           // キーボードで選んでいる盤のマス（画面の位置 0〜80）
  myUndoAsk: -1,      // 自分が待ったを申し込んだときの手数
  review: null,       // 棋譜を見ているときの手数（null は最新）
  rematchAsked: false,
  ticker: 0,
  dropped: false,     // 対局中に接続が切れた
  dialogBusy: false,
};

/* ---------- 画面 ---------- */

function show(viewId) {
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== viewId;
  document.body.dataset.view = viewId;
  const h = document.querySelector('#' + viewId + ' h1, #' + viewId + ' h2');
  if (h && viewId !== 'v-game') { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  window.scrollTo(0, 0);
}

function fail(text) {
  closePeer();
  $('errText').textContent = text;
  show('v-error');
}

const sideLabel = (side) => K.SIDE_NAME[side] + '（' + K.SIDE_MARK[side] + '）';
const displayName = (g, side) => g.names[side] || K.SIDE_NAME[side];

/* ---------- 最初の画面 ---------- */

function renderStart() {
  $('myName').value = store.name;
  $('selMain').value = String(store.main);
  $('selByo').value = String(store.byo);
  for (const r of document.querySelectorAll('input[name="side"]')) r.checked = r.value === store.side;
  const cur = store.current && G.revive(store.current);
  $('resumeCard').hidden = !cur;
  if (cur) {
    $('resumeText').textContent = displayName(cur, 1 - cur.mySide) + 'さんとの対局（' + cur.moves.length + '手まで、あなたは' + sideLabel(cur.mySide) + '）が途中です。';
  }
  renderHistory();
}

function renderHistory() {
  const list = $('histList');
  list.textContent = '';
  $('history').hidden = store.history.length === 0;
  store.history.forEach((raw, i) => {
    const g = G.revive(raw);
    if (!g) return;
    const li = document.createElement('li');
    const head = document.createElement('p');
    head.className = 'hist-head';
    const when = document.createElement('time');
    when.dateTime = g.start.toISOString();
    when.textContent = K.stamp(g.start).slice(0, 16);
    head.append(when, document.createTextNode('　' + K.SIDE_MARK[0] + displayName(g, 0) + ' 対 ' + K.SIDE_MARK[1] + displayName(g, 1)));
    const sub = document.createElement('p');
    sub.className = 'hist-sub';
    sub.textContent = resultSummary(g) + '（' + g.moves.length + '手）';
    const row = document.createElement('div');
    row.className = 'row';
    const view = button('盤で見る', 'btn ghost small', () => openReview(g));
    const kif = button('.kif で保存', 'btn ghost small', () => downloadKif(g));
    const del = button('消す', 'btn ghost small', async () => {
      if (!(await ask('この棋譜を消しますか？', '端末から消すと、元に戻せません。', '消す', 'やめる'))) return;
      store.history.splice(i, 1);
      saveStore();
      renderHistory();
    });
    row.append(view, kif, del);
    li.append(head, sub, row);
    list.append(li);
  });
}

function button(text, cls, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.textContent = text;
  b.addEventListener('click', onClick);
  return b;
}

function readSetup() {
  store.name = L.cleanName($('myName').value);
  store.main = Number($('selMain').value);
  store.byo = Number($('selByo').value);
  const side = document.querySelector('input[name="side"]:checked');
  store.side = side ? side.value : 'r';
  if (!L.MAIN_CHOICES.includes(store.main)) store.main = 600;
  if (!L.BYO_CHOICES.includes(store.byo)) store.byo = 30;
  saveStore();
}

function pickSide(pref) {
  if (pref === 'b') return R.BLACK;
  if (pref === 'w') return R.WHITE;
  // 振り駒：歩を 5 枚振って表（歩）が多ければ振った側が先手。ここでは振る人を招待した側とみなす
  const coins = globalThis.crypto.getRandomValues(new Uint8Array(5));
  let fu = 0;
  for (const c of coins) if (c & 1) fu++;
  return fu >= 3 ? R.BLACK : R.WHITE;
}

/* ---------- 接続 ---------- */

function newPc() {
  const pc = new RTCPeerConnection({ iceServers: L.ICE_SERVERS });
  // 両者で同じ番号の通り道を決め打ちにする（negotiated）。招待する側だけが作る形より、受ける側の待ち合わせが要らない
  const dc = pc.createDataChannel('shogi', { negotiated: true, id: 0, ordered: true });
  dc.addEventListener('open', onOpen);
  dc.addEventListener('message', (e) => onMessage(e.data));
  dc.addEventListener('close', onDrop);
  pc.addEventListener('connectionstatechange', () => {
    const st = pc.connectionState;
    if (pc !== S.pc) return;
    if ((st === 'failed' || st === 'closed') && !S.live && S.role === 'host' && document.body.dataset.view === 'v-invite') onHostFail();
    else if (st === 'failed' || st === 'closed') onDrop();
    else if (st === 'disconnected') setStatus();
  });
  S.pc = pc;
  S.dc = dc;
  return pc;
}

function waitGathering(pc) {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const timer = setTimeout(done, L.GATHER_TIMEOUT_MS);
    function done() {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    }
    function check() { if (pc.iceGatheringState === 'complete') done(); }
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function closePeer() {
  S.connected = false;
  if (S.dc) { try { S.dc.close(); } catch (e) {} }
  if (S.pc) { try { S.pc.close(); } catch (e) {} }
  S.dc = null;
  S.pc = null;
}

function send(msg) {
  if (!S.dc || S.dc.readyState !== 'open') return false;
  try { S.dc.send(JSON.stringify(msg)); return true; } catch (e) { return false; }
}

/* ---------- 招待する側 ---------- */

async function startHost(resumeGame) {
  $('errHost').textContent = '';
  if (!resumeGame) readSetup();
  S.role = 'host';
  const g = resumeGame;
  S.header = g
    ? { id: L.makeId(), name: store.name, main: g.main, byo: g.byo, hostSide: g.mySide, resume: g.id }
    : { id: L.makeId(), name: store.name, main: store.main, byo: store.byo, hostSide: pickSide(store.side), resume: '' };
  $('inviteKicker').textContent = g ? 'つなぎ直す' : '招待する側';
  $('gatherHost').hidden = false;
  $('inviteBox').hidden = true;
  $('replyIn').value = '';
  $('replyErr').textContent = '';
  $('btnConnect').disabled = false;
  $('connectingHost').hidden = true;
  show('v-invite');
  try {
    closePeer();
    const pc = newPc();
    await pc.setLocalDescription(await pc.createOffer());
    await waitGathering(pc);
    const sdp = pc.localDescription.sdp;
    const code = await L.encodeCode('invite', S.header, sdp);
    const url = L.inviteUrl(location.href, code);
    $('inviteOut').value = url;
    $('inviteLen').textContent = url.length.toLocaleString('ja-JP') + '字';
    $('inviteSummary').textContent = (g ? '続きの対局（' + g.moves.length + '手まで）' : L.timeLabel(S.header.main, S.header.byo)) +
      '。あなたは' + sideLabel(S.header.hostSide) + 'です。';
    $('localOnlyHost').hidden = L.reachability(sdp) === 'internet';
    $('btnShareInvite').hidden = !navigator.share;
    $('gatherHost').hidden = true;
    $('inviteBox').hidden = false;
  } catch (e) {
    fail('招待リンクを作れませんでした。ページを開き直してやり直してください（' + (e && e.name || 'エラー') + '）。');
  }
}

async function connectHost() {
  const err = $('replyErr');
  err.textContent = '';
  const btn = $('btnConnect');
  btn.disabled = true;
  try {
    const r = await L.decodeCode($('replyIn').value, 'reply');
    if (r.header.id !== S.header.id) throw new L.CodeError('id-mismatch');
    S.peerName = r.header.name;
    await S.pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
  } catch (e) {
    btn.disabled = false;
    if (e instanceof L.CodeError) err.textContent = L.codeMessage(e);
    else if (S.pc && S.pc.signalingState === 'stable') err.textContent = 'この招待リンクには、もう返事コードを貼りました。もう一度つなぐときは、最初の画面から招待リンクを作り直してください。';
    else err.textContent = '返事コードを読み込めませんでした。相手に返事コードを作り直してもらってください（' + (e && e.name || 'エラー') + '）。';
    return;
  }
  $('connectingHost').hidden = false;
}

// 返事コードを貼った後につながらなかったとき（会社や学校のネットワーク・時間が空きすぎた など）
function onHostFail() {
  $('connectingHost').hidden = true;
  $('replyErr').textContent = 'つながりませんでした。時間が空いたか、ネットワークが直接の接続を通さないようです。最初の画面から招待リンクを作り直すか、別のネットワーク（スマートフォンのモバイル回線など）で試してください。';
}

/* ---------- 招待された側 ---------- */

function showGuest() {
  const h = S.header;
  const dl = $('guestTerms');
  dl.textContent = '';
  const add = (dt, dd) => {
    const a = document.createElement('dt');
    a.textContent = dt;
    const b = document.createElement('dd');
    b.textContent = dd;
    dl.append(a, b);
  };
  add('招待した人', h.name || '（名前なし）');
  if (h.resume) {
    const g = G.revive(store.current);
    add('対局', '続きの対局（' + g.moves.length + '手まで）');
  } else {
    add('持ち時間', L.timeLabel(h.main, h.byo));
  }
  add('あなたの手番', sideLabel(1 - h.hostSide));
  $('guestName').value = store.name;
  $('guestNameField').hidden = !!h.resume;
  show('v-guest');
}

async function makeReply() {
  closePeer();
  const pc = newPc();
  await pc.setRemoteDescription({ type: 'offer', sdp: S.inviteSdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await waitGathering(pc);
  const sdp = pc.localDescription.sdp;
  const code = await L.encodeCode('reply', { id: S.header.id, name: store.name }, sdp);
  $('replyOut').value = code;
  $('replyLen').textContent = code.length.toLocaleString('ja-JP') + '字';
  $('localOnlyGuest').hidden = L.reachability(sdp) === 'internet';
  $('btnShareReply').hidden = !navigator.share;
  $('gatherGuest').hidden = true;
  $('replyBox').hidden = false;
  $('guestState').textContent = '相手が返事コードを貼るのを待っています…';
  $('btnRemake').hidden = true;
  pc.addEventListener('connectionstatechange', () => {
    if (pc === S.pc && pc.connectionState === 'failed' && !S.live) {
      $('guestState').textContent = 'つながりませんでした。時間が空いたか、ネットワークが直接の接続を通さないようです。返事コードを作り直して送り直すか、別のネットワーク（スマートフォンのモバイル回線など）で試してください。';
      $('btnRemake').hidden = false;
    }
  });
}

async function startGuest() {
  if (!S.header.resume) {
    store.name = L.cleanName($('guestName').value);
    saveStore();
  }
  S.role = 'guest';
  $('gatherGuest').hidden = false;
  $('replyBox').hidden = true;
  show('v-reply');
  try {
    await makeReply();
  } catch (e) {
    fail('返事コードを作れませんでした。招待リンクが古いか、このブラウザでは相手の形式を読めないようです（' + (e && e.name || 'エラー') + '）。');
  }
}

/* ---------- つながったとき ---------- */

function onOpen() {
  S.connected = true;
  const h = S.header;
  if (h.resume) {
    const g = G.revive(store.current);
    if (!g || g.id !== h.resume) return fail('続きの対局がこの端末に見つかりませんでした。新しく招待リンクを作ってください。');
    S.game = g;
  } else if (!S.game || S.game.id !== h.id || S.game.result) {
    const mySide = S.role === 'host' ? h.hostSide : 1 - h.hostSide;
    const names = ['', ''];
    names[mySide] = store.name;
    names[1 - mySide] = S.role === 'host' ? S.peerName : h.name;
    S.game = G.create({ id: h.id, mySide, names, main: h.main, byo: h.byo, start: new Date() });
    shelveCurrent(S.game.id);
  }
  S.live = true;
  S.dropped = false;
  S.review = null;
  S.myUndoAsk = -1;
  S.rematchAsked = false;
  send({ t: 'hello', game: S.game.id, ply: G.ply(S.game), name: store.name });
  sendSync();
  saveCurrent();
  S.turnStart = now();
  enterGame();
}

function sendSync() {
  const g = S.game;
  send({ t: 'sync', game: g.id, moves: g.moves, spent: g.spent, clocks: g.clocks });
}

function onDrop() {
  if (!S.connected && !S.live) return;
  const wasLive = S.live && S.game && !S.game.result;
  S.connected = false;
  if (wasLive) {
    // 時計を止める（考えていた分は数えない。つなぎ直した後、両者の時計を手を指した時点にそろえて再開する）
    saveCurrent();
    S.dropped = true;
  }
  S.live = false;
  closeDialogs();
  render();
}

/* ---------- メッセージ ---------- */

function onMessage(raw) {
  const m = L.cleanMessage(raw);
  const g = S.game;
  if (!m || !g) return;
  switch (m.t) {
    case 'hello':
      if (m.game !== g.id) return fail('相手は別の対局を開いているようです。最初の画面から招待し直してください。');
      if (m.name && !g.names[1 - g.mySide]) g.names[1 - g.mySide] = m.name;
      break;
    case 'sync': {
      if (m.game !== g.id) return;
      const pick = G.pickSync(g.moves, m.moves, S.role === 'host');
      if (pick === 'theirs' && !G.adopt(g, m)) return notice('相手の棋譜を読み直せませんでした。最初の画面から新しく対局を始めてください。');
      S.turnStart = now();
      saveCurrent();
      if (g.result) onGameEnd();
      break;
    }
    case 'move': {
      const r = G.playTheirs(g, m);
      if (!r.ok) {
        if (r.reason === 'illegal') notice('相手から届いた手を読めませんでした。両方の画面を最初の画面に戻し、つなぎ直してください。');
        return;
      }
      S.turnStart = now();
      S.myUndoAsk = -1;
      clearSel();
      afterMove();
      if (document.hidden) document.title = '● 相手が指しました｜ふたり将棋';
      break;
    }
    case 'undo-ask':
      onUndoAsk(m);
      break;
    case 'undo-yes':
      if (S.myUndoAsk === m.ply && m.ply === G.ply(g)) {
        G.undo(g, G.undoCount(g, g.mySide));
        S.turnStart = now();
        clearSel();
        saveCurrent();
        S.myUndoAsk = -1;
        flash('待ったが受け入れられました');
      }
      break;
    case 'undo-no':
      if (S.myUndoAsk === m.ply) {
        S.myUndoAsk = -1;
        flash('待ったは断られました');
      }
      break;
    case 'resign':
      if (m.ply === G.ply(g)) { G.resign(g, 1 - g.mySide); onGameEnd(); }
      break;
    case 'flag':
      if (m.ply === G.ply(g)) { G.flag(g, 1 - g.mySide); onGameEnd(); }
      break;
    case 'declare':
      if (m.ply === G.ply(g) && G.turn(g) !== g.mySide) { G.declare(g, 1 - g.mySide); onGameEnd(); }
      break;
    case 'rematch-ask':
      onRematchAsk();
      break;
    case 'rematch-yes':
      if (S.rematchAsked) startRematch(m.game);
      break;
    case 'rematch-no':
      if (S.rematchAsked) { S.rematchAsked = false; $('btnRematch').disabled = false; flash('相手は今回はやめておくそうです'); }
      break;
    case 'bye':
      if (!g.result) {
        G.abort(g);
        onGameEnd('相手が対局をやめました。');
      }
      closePeer();
      S.live = false;
      render();
      break;
  }
  render();
}

/* ---------- 対局の画面 ---------- */

function enterGame() {
  $('dropBanner').hidden = true;
  show('v-game');
  buildBoard();
  render();
  if (!S.ticker) S.ticker = setInterval(tick, 200);
}

function buildBoard() {
  const flip = S.game.mySide === R.WHITE;
  const files = $('files');
  const ranks = $('ranks');
  files.textContent = '';
  ranks.textContent = '';
  for (let i = 0; i < 9; i++) {
    const f = document.createElement('span');
    f.textContent = K.ZEN[flip ? i + 1 : 9 - i];
    files.append(f);
    const r = document.createElement('span');
    r.textContent = K.KAN[flip ? 9 - i : i + 1];
    ranks.append(r);
  }
  const board = $('board');
  if (board.children.length === 81) return;
  board.textContent = '';
  for (let d = 0; d < 81; d++) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sq';
    b.dataset.d = String(d);
    b.tabIndex = d === S.focus ? 0 : -1;
    board.append(b);
  }
}

const sqOfDisplay = (d) => (S.game.mySide === R.WHITE ? 80 - d : d);

function viewState() {
  const g = S.game;
  const at = S.review === null ? g.moves.length : S.review;
  return { at, state: g.rec.states[at], last: at > 0 ? g.rec.moves[at - 1] : null };
}

function canAct() {
  const g = S.game;
  return g && S.live && S.connected && !g.result && S.review === null && G.turn(g) === g.mySide && S.myUndoAsk < 0 && !S.dialogBusy;
}

function render() {
  const g = S.game;
  if (!g || document.body.dataset.view !== 'v-game') return;
  const { at, state, last } = viewState();
  const me = g.mySide;
  const them = 1 - me;
  $('markMe').textContent = K.SIDE_MARK[me];
  $('markThem').textContent = K.SIDE_MARK[them];
  $('nameMe').textContent = displayName(g, me) + '（あなた）';
  $('nameThem').textContent = displayName(g, them);
  $('pMe').classList.toggle('on', !g.result && state.turn === me && S.review === null);
  $('pThem').classList.toggle('on', !g.result && state.turn === them && S.review === null);

  // 盤
  const checkSq = R.inCheck(state, state.turn) ? R.findKing(state, state.turn) : -1;
  const targets = new Set(S.targets);
  const board = $('board');
  for (const b of board.children) {
    const d = Number(b.dataset.d);
    const sq = sqOfDisplay(d);
    const p = state.board[sq];
    b.textContent = '';
    b.className = 'sq';
    if (last && (last.to === sq)) b.classList.add('last');
    if (last && !last.drop && last.from === sq) b.classList.add('from');
    if (S.sel && S.sel.from === sq) b.classList.add('sel');
    if (targets.has(sq)) b.classList.add('to');
    if (sq === checkSq) b.classList.add('check');
    let label = K.squareName(sq);
    if (p) {
      const pc = document.createElement('span');
      pc.className = 'pc' + (p.side !== me ? ' rev' : '') + (R.UNPROMOTE[p.type] ? ' pro' : '');
      pc.textContent = p.type === 'OU' && p.side === R.WHITE ? '王' : K.FACE[p.type];
      pc.setAttribute('aria-hidden', 'true');
      b.append(pc);
      label += ' ' + (p.side === me ? 'あなたの' : '相手の') + K.NAME[p.type];
    }
    if (targets.has(sq)) label += '（ここへ動かせます）';
    b.setAttribute('aria-label', label);
  }

  renderHand($('handMe'), state, me, true);
  renderHand($('handThem'), state, them, false);
  renderClocks();
  setStatus();

  // 操作
  const live = S.live && S.connected && !g.result && S.review === null;
  $('acts').hidden = !!g.result || !S.live;
  $('btnUndo').disabled = !live || S.myUndoAsk >= 0 || G.undoCount(g, me) === 0;
  $('btnUndo').textContent = S.myUndoAsk >= 0 ? '待ったの返事を待っています…' : '待った';
  $('btnResign').disabled = !live;
  const dec = R.declaration(g.rec.state);
  $('btnDeclare').hidden = !(live && G.turn(g) === me && dec.ok);
  $('dropBanner').hidden = !(S.dropped && !g.result);
  if (!(S.live && S.connected)) $('btnRematch').hidden = true;

  // 終局と棋譜
  $('result').hidden = !g.result;
  $('review').hidden = S.review === null && !g.result && S.live;
  const range = $('rvRange');
  range.max = String(g.moves.length);
  range.value = String(at);
  $('rvAt').textContent = at === 0 ? '開始の局面' : at + '手目 ' + K.moveLabel(g.rec, at - 1);
  renderMoveList(at);
}

function renderHand(el, state, side, mine) {
  el.textContent = '';
  const hand = state.hands[side];
  let any = false;
  for (const t of R.HAND_TYPES) {
    const n = hand[t];
    if (!n) continue;
    any = true;
    const b = document.createElement(mine ? 'button' : 'span');
    if (mine) {
      b.type = 'button';
      b.addEventListener('click', () => onHand(t));
      b.disabled = !canAct();
    }
    b.className = 'hp' + (mine && S.sel && S.sel.drop === t ? ' sel' : '');
    const pc = document.createElement('span');
    pc.className = 'pc' + (mine ? '' : ' rev');
    pc.textContent = K.FACE[t];
    pc.setAttribute('aria-hidden', 'true');
    b.append(pc);
    if (n > 1) {
      const c = document.createElement('span');
      c.className = 'cnt';
      c.textContent = String(n);
      c.setAttribute('aria-hidden', 'true');
      b.append(c);
    }
    if (!mine) b.setAttribute('role', 'img');
    b.setAttribute('aria-label', K.NAME[t] + (n > 1 ? n + '枚' : '') + (mine ? '（打つ）' : ''));
    el.append(b);
  }
  if (!any) {
    const none = document.createElement('span');
    none.className = 'none';
    none.textContent = '持ち駒なし';
    el.append(none);
  }
}

function clockFor(side) {
  const g = S.game;
  if (!C.hasClock(g.rule)) return { text: '', inByo: false, low: false };
  const left = G.clock(g)[side];
  const running = S.live && S.connected && !g.result && G.turn(g) === side;
  const elapsed = running ? now() - S.turnStart : 0;
  const v = C.view(g.rule, left, elapsed);
  const text = v.inByo ? '秒読み ' + C.format(v.remain, true) : C.format(v.remain, false);
  return { text, inByo: v.inByo, low: running && v.remain <= 10000, flagged: v.flagged };
}

function renderClocks() {
  const g = S.game;
  if (!g) return;
  for (const [id, side] of [['clockMe', g.mySide], ['clockThem', 1 - g.mySide]]) {
    const c = clockFor(side);
    const el = $(id);
    el.textContent = c.text;
    el.hidden = !c.text;
    el.classList.toggle('byo', c.inByo);
    el.classList.toggle('low', !!c.low);
  }
}

function setStatus(text) {
  const el = $('status');
  if (!el || !S.game) return;
  if (text) { el.textContent = text; return; }
  const g = S.game;
  let t = '';
  if (g.result) t = resultSummary(g);
  else if (S.review !== null) t = '棋譜を見ています（最新の局面に戻ると指せます）';
  else if (!S.connected) t = '相手との接続が切れています';
  else if (S.pc && S.pc.connectionState === 'disconnected') t = '通信が途切れています。電波のよい場所で少し待つと戻ることがあります';
  else if (G.turn(g) === g.mySide) t = 'あなたの番です' + (R.inCheck(g.rec.state, g.mySide) ? '。王手されています' : '');
  else t = '相手の番です' + (R.inCheck(g.rec.state, 1 - g.mySide) ? '（王手をかけています）' : '');
  if (el.textContent !== t) el.textContent = t;
}

let flashTimer = 0;
function flash(text) {
  setStatus(text);
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => setStatus(), 3000);
}

function renderMoveList(at) {
  const g = S.game;
  const ol = $('moveList');
  $('kifuCount').textContent = g.moves.length ? g.moves.length + '手' : '';
  if (ol.children.length !== g.moves.length || ol.dataset.game !== g.id) {
    ol.textContent = '';
    ol.dataset.game = g.id;
    for (let i = 0; i < g.moves.length; i++) {
      const li = document.createElement('li');
      const b = button(K.moveLabel(g.rec, i), 'mv', () => setReview(i + 1));
      li.append(b);
      ol.append(li);
    }
  }
  [...ol.children].forEach((li, i) => li.firstChild.classList.toggle('now', i + 1 === at));
}

/* ---------- 盤の操作 ---------- */

function clearSel() {
  S.sel = null;
  S.targets = [];
}

function onSquare(d) {
  S.focus = d;
  if (!canAct()) return;
  const g = S.game;
  const sq = sqOfDisplay(d);
  const legal = R.legalMoves(g.rec.state);
  if (S.sel && S.targets.includes(sq)) {
    const cands = legal.filter((m) => m.to === sq && (S.sel.drop ? m.drop && m.type === S.sel.drop : m.from === S.sel.from));
    return choose(cands);
  }
  const p = g.rec.state.board[sq];
  if (p && p.side === g.mySide && !(S.sel && S.sel.from === sq)) {
    const ts = legal.filter((m) => m.from === sq).map((m) => m.to);
    S.sel = { from: sq };
    S.targets = [...new Set(ts)];
  } else clearSel();
  render();
}

function onHand(type) {
  if (!canAct()) return;
  const g = S.game;
  if (S.sel && S.sel.drop === type) { clearSel(); return render(); }
  const ts = R.legalMoves(g.rec.state).filter((m) => m.drop && m.type === type).map((m) => m.to);
  S.sel = { drop: type };
  S.targets = ts;
  render();
}

async function choose(cands) {
  if (!cands.length) return;
  let m = cands[0];
  if (cands.length > 1) {
    const yes = await askPromote(cands[0].type);
    if (yes === null) return;
    m = cands.find((c) => c.promote === yes) || cands[0];
  }
  playMine(R.toUsi(m));
}

function playMine(usi) {
  const g = S.game;
  const before = G.ply(g);
  const elapsed = now() - S.turnStart;
  const r = G.playMine(g, usi, elapsed);
  clearSel();
  if (!r.ok) {
    if (r.reason === 'flag') { send({ t: 'flag', ply: before }); onGameEnd(); }
    render();
    return;
  }
  send({ t: 'move', usi, ply: before, left: r.left, spent: g.spent[g.spent.length - 1] });
  S.turnStart = now();
  afterMove();
  render();
}

function afterMove() {
  saveCurrent();
  if (S.game.result) onGameEnd();
}

function onBoardKey(e) {
  const t = e.target.closest('.sq');
  if (!t) return;
  let d = Number(t.dataset.d);
  const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 };
  if (moves[e.key] !== undefined) {
    const n = d + moves[e.key];
    if ((e.key === 'ArrowLeft' && d % 9 === 0) || (e.key === 'ArrowRight' && d % 9 === 8) || n < 0 || n > 80) return;
    d = n;
  } else if (e.key === 'Home') d = d - (d % 9);
  else if (e.key === 'End') d = d - (d % 9) + 8;
  else if (e.key === 'Escape') { clearSel(); render(); return; }
  else return;
  e.preventDefault();
  focusSquare(d);
}

function focusSquare(d) {
  const board = $('board');
  for (const b of board.children) b.tabIndex = Number(b.dataset.d) === d ? 0 : -1;
  S.focus = d;
  board.children[d].focus();
}

/* ---------- ダイアログ ---------- */

// 同じダイアログが開いていたら（確認の途中で待ったが届いた など）、前のものを「やめる」として閉じてから開く
async function openDialog(dlg) {
  if (dlg.open) {
    const closed = new Promise((r) => dlg.addEventListener('close', r, { once: true }));
    dlg.close('');
    await closed;
  }
  return new Promise((resolve) => {
    S.dialogBusy = true;
    const done = () => {
      dlg.removeEventListener('close', done);
      S.dialogBusy = false;
      resolve(dlg.returnValue);
      render();
    };
    dlg.returnValue = '';
    dlg.addEventListener('close', done);
    dlg.showModal();
  });
}

async function askPromote(type) {
  $('promoYes').textContent = '成る（' + K.FACE[R.PROMOTE[type]] + '）';
  $('promoNo').textContent = '成らない（' + K.FACE[type] + '）';
  const v = await openDialog($('dlgPromote'));
  if (v === 'yes') return true;
  if (v === 'no') return false;
  return null;
}

let askToken = 0;
async function ask(title, text, yes, no) {
  $('dlgAskTitle').textContent = title;
  $('dlgAskText').textContent = text;
  $('askYes').textContent = yes;
  $('askNo').textContent = no;
  const token = ++askToken;
  const v = await openDialog($('dlgAsk'));
  if (token !== askToken) return null;
  return v === 'yes';
}

function closeDialogs() {
  for (const d of document.querySelectorAll('dialog[open]')) d.close('');
}

function notice(text) {
  ask('お知らせ', text, '閉じる', '閉じる');
}

/* ---------- 待った・投了・入玉宣言 ---------- */

function askUndo() {
  const g = S.game;
  if (!S.live || g.result || S.myUndoAsk >= 0 || G.undoCount(g, g.mySide) === 0) return;
  S.myUndoAsk = G.ply(g);
  send({ t: 'undo-ask', ply: S.myUndoAsk });
  clearSel();
  render();
}

async function onUndoAsk(m) {
  const g = S.game;
  const n = G.undoCount(g, 1 - g.mySide);
  if (g.result || m.ply !== G.ply(g) || n === 0) { send({ t: 'undo-no', ply: m.ply }); return; }
  clearSel();
  const yes = await ask('待ったを求められました', '相手が' + n + '手戻したいそうです。受け入れますか？', '受け入れる', '断る');
  if (yes && m.ply === G.ply(g) && !g.result && S.connected) {
    G.undo(g, n);
    S.turnStart = now();
    saveCurrent();
    send({ t: 'undo-yes', ply: m.ply });
  } else {
    send({ t: 'undo-no', ply: m.ply });
  }
  render();
}

async function resign() {
  const g = S.game;
  if (!(await ask('投了しますか？', 'この対局はあなたの負けになります。', '投了する', '続ける'))) return;
  if (g.result || !S.live) return;
  const at = G.ply(g);
  G.resign(g, g.mySide);
  send({ t: 'resign', ply: at });
  onGameEnd();
  render();
}

async function declare() {
  const g = S.game;
  const d = R.declaration(g.rec.state);
  const text = '敵陣の駒は玉のほかに' + d.count + '枚、点数は' + d.points + '点（' + d.need + '点以上で勝ち）です。宣言すると対局が終わります。';
  if (!(await ask('入玉宣言をしますか？', text, '宣言する', 'やめる'))) return;
  if (g.result || !canAct()) return;
  const at = G.ply(g);
  G.declare(g, g.mySide);
  send({ t: 'declare', ply: at });
  onGameEnd();
  render();
}

function tick() {
  const g = S.game;
  if (!g || document.body.dataset.view !== 'v-game') return;
  renderClocks();
  if (!S.live || !S.connected || g.result || G.turn(g) !== g.mySide) return;
  const v = C.view(g.rule, G.clock(g)[g.mySide], now() - S.turnStart);
  if (v.flagged) {
    const at = G.ply(g);
    closeDialogs();
    G.flag(g, g.mySide);
    send({ t: 'flag', ply: at });
    onGameEnd();
    render();
  }
}

/* ---------- 終局 ---------- */

function resultSummary(g) {
  const r = g.result;
  if (!r) return '';
  const end = K.ENDINGS[r.reason] ? K.ENDINGS[r.reason].label : '';
  if (r.winner === null) return r.reason === 'sennichite' ? '千日手（引き分け）' : '中断';
  const mine = g.mySide === r.winner;
  return end + 'で' + K.SIDE_NAME[r.winner] + 'の勝ち' + (mine ? '（あなたの勝ち）' : '（あなたの負け）');
}

// 新しい対局を始めるときに、途中のままの別の対局があれば「中断」として棋譜に移す（上書きで消さないように）
function shelveCurrent(exceptId) {
  const old = store.current && G.revive(store.current);
  if (!old || old.id === exceptId) return;
  G.abort(old);
  store.history.unshift(G.serialize(old));
  store.history = store.history.slice(0, HISTORY_MAX);
  store.current = null;
  saveStore();
}

function saveCurrent() {
  const g = S.game;
  if (!g || g.result) return;
  store.current = G.serialize(g);
  saveStore();
}

function onGameEnd(extra) {
  const g = S.game;
  if (!g || !g.result) return;
  closeDialogs();
  clearSel();
  S.myUndoAsk = -1;
  if (!store.history.some((h) => h.id === g.id && h.start === g.start.toISOString())) {
    store.history.unshift(G.serialize(g));
    store.history = store.history.slice(0, HISTORY_MAX);
  }
  if (store.current && store.current.id === g.id) store.current = null;
  saveStore();
  const r = g.result;
  $('resultTitle').textContent = r.winner === null ? (r.reason === 'sennichite' ? '千日手' : '中断') : (r.winner === g.mySide ? 'あなたの勝ち' : 'あなたの負け');
  $('resultText').textContent = (extra ? extra + ' ' : '') + resultSummary(g) + '。' + g.moves.length + '手で終わりました。棋譜はこの端末に残しました。';
  $('resultNote').textContent = '';
  $('btnRematch').hidden = !(S.live && S.connected);
  $('btnRematch').disabled = false;
  $('btnRematch').textContent = '手番を入れ替えてもう一局';
  S.rematchAsked = false;
  render();
}

function downloadKif(g) {
  const text = K.toKif(g, L.timeLabel(g.main, g.byo));
  const blob = new Blob(['﻿' + text], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = K.fileName(g);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function copyKif() {
  const g = S.game;
  try {
    await navigator.clipboard.writeText(K.toKif(g, L.timeLabel(g.main, g.byo)));
    $('resultNote').textContent = '棋譜（KIF 形式）をコピーしました。';
  } catch (e) {
    $('resultNote').textContent = 'コピーできませんでした。「棋譜を保存」でファイルにしてください。';
  }
}

function askRematch() {
  if (!S.live || !S.connected) return;
  S.rematchAsked = true;
  $('btnRematch').disabled = true;
  $('btnRematch').textContent = '相手の返事を待っています…';
  send({ t: 'rematch-ask' });
}

async function onRematchAsk() {
  const yes = await ask('もう一局どうですか？', '相手が手番を入れ替えてもう一局指したいそうです。', '指す', 'やめておく');
  if (yes && S.live && S.connected) {
    const id = L.makeId();
    send({ t: 'rematch-yes', game: id });
    startRematch(id);
  } else send({ t: 'rematch-no' });
}

function startRematch(id) {
  const old = S.game;
  const mySide = 1 - old.mySide;
  const names = ['', ''];
  names[mySide] = old.names[old.mySide];
  names[1 - mySide] = old.names[1 - old.mySide];
  S.game = G.create({ id, mySide, names, main: old.main, byo: old.byo, start: new Date() });
  S.header = Object.assign({}, S.header, { id, resume: '' });
  S.rematchAsked = false;
  S.review = null;
  S.myUndoAsk = -1;
  S.turnStart = now();
  saveCurrent();
  enterGame();
  flash('新しい対局です。あなたは' + sideLabel(mySide) + 'です');
}

/* ---------- 棋譜を見る ---------- */

function setReview(at) {
  const g = S.game;
  const n = Math.max(0, Math.min(g.moves.length, at));
  S.review = S.live && !g.result && n === g.moves.length ? null : n;
  clearSel();
  render();
}

function openReview(g) {
  closePeer();
  S.live = false;
  S.dropped = false;
  S.game = g;
  S.review = g.moves.length;
  enterGame();
  $('resultTitle').textContent = '保存した棋譜';
  $('resultText').textContent = K.stamp(g.start).slice(0, 16) + '　' + resultSummary(g) + '（' + g.moves.length + '手）';
  $('btnRematch').hidden = true;
  $('resultNote').textContent = '';
}

async function goHome() {
  const g = S.game;
  if (g && !g.result && S.live) {
    if (!(await ask('対局をやめますか？', '「中断」として棋譜に残し、相手にも知らせます。', 'やめる', '続ける'))) return;
    G.abort(g);
    send({ t: 'bye' });
    onGameEnd();
  } else if (S.live) send({ t: 'bye' });
  closePeer();
  S.live = false;
  S.dropped = false;
  S.game = null;
  history.replaceState(null, '', location.pathname + location.search);
  renderStart();
  show('v-start');
}

/* ---------- コピーと共有 ---------- */

async function copyText(textarea, out) {
  const text = textarea.value;
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    textarea.focus();
    textarea.select();
    out.textContent = '選択しました。長押し（または Ctrl+C）でコピーしてください。';
    return;
  }
  out.textContent = 'コピーしました（' + text.length.toLocaleString('ja-JP') + '字）。';
}

async function share(text, out) {
  try {
    await navigator.share({ text });
  } catch (e) {
    if (e && e.name !== 'AbortError') out.textContent = '共有の画面を開けませんでした。コピーして送ってください。';
  }
}

/* ---------- はじめ ---------- */

async function boot() {
  $('noJs').hidden = true;
  $('setup').addEventListener('submit', (e) => { e.preventDefault(); startHost(null); });
  $('guestForm').addEventListener('submit', (e) => { e.preventDefault(); startGuest(); });
  $('btnConnect').addEventListener('click', connectHost);
  $('btnRemake').addEventListener('click', () => { $('replyBox').hidden = true; $('gatherGuest').hidden = false; makeReply().catch(() => fail('返事コードを作り直せませんでした。')); });
  $('btnCopyInvite').addEventListener('click', () => copyText($('inviteOut'), $('copiedInvite')));
  $('btnCopyReply').addEventListener('click', () => copyText($('replyOut'), $('copiedReply')));
  $('btnShareInvite').addEventListener('click', () => share('ふたり将棋で一局どうですか。このリンクを開いて、出てきた返事コードを送り返してください。\n' + $('inviteOut').value, $('copiedInvite')));
  $('btnShareReply').addEventListener('click', () => share($('replyOut').value, $('copiedReply')));
  $('replyIn').addEventListener('input', () => { $('replyErr').textContent = ''; });

  $('btnResume').addEventListener('click', () => { const g = G.revive(store.current); if (g) startHost(g); });
  $('btnResumeView').addEventListener('click', () => { const g = G.revive(store.current); if (g) { openReview(g); $('result').hidden = true; } });
  $('btnResumeDrop').addEventListener('click', async () => {
    if (!(await ask('この対局をやめますか？', '「中断」として棋譜に残します。相手の端末には続きが残ったままになります。', 'やめる', '残しておく'))) return;
    const g = G.revive(store.current);
    if (g) { G.abort(g); store.history.unshift(G.serialize(g)); store.history = store.history.slice(0, HISTORY_MAX); }
    store.current = null;
    saveStore();
    renderStart();
  });

  const board = $('board');
  board.addEventListener('click', (e) => { const b = e.target.closest('.sq'); if (b) onSquare(Number(b.dataset.d)); });
  board.addEventListener('keydown', onBoardKey);
  $('btnUndo').addEventListener('click', askUndo);
  $('btnResign').addEventListener('click', resign);
  $('btnDeclare').addEventListener('click', declare);
  $('btnKif').addEventListener('click', () => downloadKif(S.game));
  $('btnKifCopy').addEventListener('click', copyKif);
  $('btnRematch').addEventListener('click', askRematch);
  $('btnHome').addEventListener('click', goHome);
  $('btnDropHome').addEventListener('click', goHome);
  $('rvFirst').addEventListener('click', () => setReview(0));
  $('rvPrev').addEventListener('click', () => setReview(viewState().at - 1));
  $('rvNext').addEventListener('click', () => setReview(viewState().at + 1));
  $('rvLast').addEventListener('click', () => setReview(S.game.moves.length));
  $('rvRange').addEventListener('input', (e) => setReview(Number(e.target.value)));
  $('logo').addEventListener('click', (e) => {
    if (document.body.dataset.view !== 'v-game') return;
    e.preventDefault();
    goHome();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = TITLE; });

  // 対局中や返事を待っている間に閉じかけたときに止める
  window.addEventListener('beforeunload', (e) => {
    if ((S.live && S.game && !S.game.result) || (S.pc && !S.live && S.pc.connectionState !== 'closed' && document.body.dataset.view !== 'v-start')) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  if (typeof RTCPeerConnection === 'undefined' || typeof CompressionStream === 'undefined') {
    renderStart();
    show('v-start');
    $('btnHost').disabled = true;
    $('btnResume').disabled = true;
    $('errHost').textContent = 'このブラウザでは対局をつなげません。最新の Chrome・Safari・Firefox で開いてください（保存した棋譜は見られます）。';
    return;
  }

  const hash = location.hash.slice(1);
  renderStart();
  if (!hash) return show('v-start');
  try {
    const r = await L.decodeCode(decodeURIComponent(hash), 'invite');
    S.header = r.header;
    S.inviteSdp = r.sdp;
    if (r.header.resume) {
      const g = G.revive(store.current);
      if (!g || g.id !== r.header.resume) {
        return fail('このつなぎ直しリンクの対局は、この端末に残っていません。相手に新しく招待リンクを作ってもらってください。');
      }
      if (g.mySide === r.header.hostSide) return fail('このつなぎ直しリンクは、あなた自身が作ったものです。相手に送ってください。');
    }
    showGuest();
  } catch (e) {
    if (e instanceof L.CodeError && e.reason === 'kind-mismatch') {
      fail('これは返事コードです。招待リンクを送ってくれた人の画面に貼ってもらうものなので、相手に送り返してください。');
    } else if (e instanceof L.CodeError && e.reason === 'other-app') {
      fail(L.codeMessage(e));
    } else {
      fail('招待リンクが途中で切れているか、形が違うようです。送られてきたリンクを最後までコピーして開き直してください。');
    }
  }
}

const TITLE = document.title;
boot();
})();
