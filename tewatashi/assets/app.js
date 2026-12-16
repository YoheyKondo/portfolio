/* テワタシ：画面の切り替え、RTCPeerConnection とデータチャネルの組み立て、ファイルの送り出しと受け取り。
   コードの作り方・読み方と受け渡しの決まりごとは core.js（window.Tewatashi）。何も保存しない（localStorage も使わない） */
(function () {
'use strict';
const T = window.Tewatashi;
const $ = (id) => document.getElementById(id);

const state = {
  role: null,       // 'host' | 'guest'
  pc: null,
  dc: null,
  id: '',           // 招待の合い札
  invite: null,     // 招待された側：読んだ招待 { id, sdp }
  ended: false,
  entered: false,   // 受け渡しの画面に入ったか
  queue: [],        // 送る順番待ち { id, file, item, cancelled }
  sending: null,
  receiver: new T.Receiver(),
  incoming: null,   // 受け取り中の { id, item, started }
  urls: [],         // 保存用に作った blob: の URL（終えるときに消す）
  seq: 0,
};

/* ---------- 画面 ---------- */

function show(viewId) {
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== viewId;
  document.body.dataset.view = viewId;
  const h = document.querySelector('#' + viewId + ' h1, #' + viewId + ' h2');
  if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  window.scrollTo(0, 0);
}

function fail(text) {
  stopAll();
  $('errText').textContent = text;
  // 招待された側は、最初の画面（./）へ戻ると招待リンクが消えるので、同じリンクを読み込み直す
  if (state.invite) {
    const back = $('errBack');
    back.textContent = '招待リンクを開き直す';
    back.addEventListener('click', (e) => { e.preventDefault(); location.reload(); });
  }
  show('v-error');
}

function errName(e) {
  return (e && e.name) || 'エラー';
}

/* ---------- 接続 ---------- */

function newPc() {
  const pc = new RTCPeerConnection({ iceServers: T.ICE_SERVERS });
  pc.addEventListener('connectionstatechange', onConnState);
  return pc;
}

// 候補集めが終わるまで待つ。終わらないネットワークでも上限で打ち切る
function waitGathering(pc) {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const timer = setTimeout(done, T.GATHER_TIMEOUT_MS);
    function done() {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    }
    function check() { if (pc.iceGatheringState === 'complete') done(); }
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function onConnState() {
  const pc = state.pc;
  if (!pc || state.ended) return;
  const s = pc.connectionState;
  if (!state.entered) {
    if (s === 'failed') {
      const text = 'つながりませんでした。時間が空いたか、ネットワークが直接の接続を通さないようです。別のネットワーク（スマートフォンのモバイル回線など）で、最初からやり直してください。';
      if (state.role === 'guest') { $('guestState').textContent = text; $('btnRemake').hidden = false; }
      else $('hostState').textContent = text;
    }
    return;
  }
  setRoomState(s);
  if (s === 'failed' || s === 'closed') stopTransfers('つながりが切れたため止まりました');
}

function setRoomState(s) {
  const m = T.connectionMessage(s);
  const el = $('roomState');
  el.textContent = m.text;
  el.dataset.tone = m.tone;
}

function setupChannel(dc) {
  state.dc = dc;
  dc.binaryType = 'arraybuffer';
  dc.bufferedAmountLowThreshold = T.LOW_WATER;
  dc.addEventListener('open', enterRoom);
  dc.addEventListener('message', onMessage);
  dc.addEventListener('close', () => {
    if (state.ended) return;
    if (state.entered) endRoom('相手が接続を終えたか、通信が切れました。');
  });
  if (dc.readyState === 'open') enterRoom();
}

async function showSafety() {
  const pc = state.pc;
  try {
    const code = await T.safetyCode(T.fingerprintOf(pc.localDescription.sdp), T.fingerprintOf(pc.remoteDescription.sdp));
    if (!code) return;
    $('safetyCode').textContent = code;
    $('safetyBox').hidden = false;
  } catch (e) { /* 確認コードが出せなくても受け渡しはできる */ }
}

function enterRoom() {
  if (state.entered || state.ended) return;
  state.entered = true;
  show('v-room');
  setRoomState(state.pc.connectionState === 'connected' ? 'connected' : 'connecting');
  showSafety();
  send(T.control({ t: 'hello', v: T.PROTOCOL }));
}

function stopAll() {
  state.ended = true;
  if (state.dc) { try { state.dc.close(); } catch (e) { /* 閉じ済み */ } }
  if (state.pc) { try { state.pc.close(); } catch (e) { /* 閉じ済み */ } }
}

function endRoom(text) {
  stopTransfers('接続を終えたため止まりました');
  stopAll();
  for (const u of state.urls) URL.revokeObjectURL(u);
  state.urls = [];
  $('endText').textContent = (text ? text + ' ' : '') + '受け取ったファイルで、まだ保存していないものは消えました。';
  show('v-end');
}

function bye() {
  send(T.control({ t: 'bye' }));
  endRoom('');
}

function send(data) {
  const dc = state.dc;
  if (!dc || dc.readyState !== 'open') return false;
  try { dc.send(data); return true; } catch (e) { return false; }
}

/* ---------- 招待する側 ---------- */

async function startHost() {
  $('btnHost').disabled = true;
  state.role = 'host';
  state.ended = false;
  show('v-invite');
  try {
    state.pc = newPc();
    // 順番どおり・取りこぼしなし（ordered: true、再送の上限なし）で送る。ファイルの組み立てはこれに頼っている
    setupChannel(state.pc.createDataChannel('tewatashi', { ordered: true }));
    await state.pc.setLocalDescription(await state.pc.createOffer());
    await waitGathering(state.pc);
    state.id = T.makeId();
    const sdp = state.pc.localDescription.sdp;
    const code = await T.encodeCode('invite', state.id, sdp);
    const url = T.inviteUrl(location.href, code);
    $('inviteOut').value = url;
    $('inviteLen').textContent = T.lengthLabel(url.length);
    $('localOnlyHost').hidden = T.reachability(sdp) === 'internet';
    $('btnShareInvite').hidden = !navigator.share;
    $('gatherHost').hidden = true;
    $('inviteBox').hidden = false;
  } catch (e) {
    fail('招待リンクを作れませんでした。ページを開き直してやり直してください（' + errName(e) + '）。');
  }
}

async function connectHost() {
  const err = $('replyErr');
  err.textContent = '';
  const btn = $('btnConnect');
  btn.disabled = true;
  try {
    const r = await T.decodeCode($('replyIn').value, 'reply');
    if (r.id !== state.id) throw new T.CodeError('id-mismatch');
    await state.pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
  } catch (e) {
    btn.disabled = false;
    if (e instanceof T.CodeError) err.textContent = T.codeMessage(e);
    else if (state.pc && state.pc.signalingState === 'stable') err.textContent = 'この招待リンクには、もう返事コードを貼りました。もう一度つなぐときは、最初の画面から招待リンクを作り直してください。';
    else err.textContent = '返事コードを読み込めませんでした。相手に返事コードを作り直してもらってください（' + errName(e) + '）。';
    return;
  }
  $('hostState').textContent = 'つないでいます…';
}

/* ---------- 招待された側 ---------- */

async function makeReply() {
  const pc = newPc();
  state.pc = pc;
  pc.addEventListener('datachannel', (e) => setupChannel(e.channel));
  await pc.setRemoteDescription({ type: 'offer', sdp: state.invite.sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await waitGathering(pc);
  const sdp = pc.localDescription.sdp;
  const code = await T.encodeCode('reply', state.invite.id, sdp);
  $('replyOut').value = code;
  $('replyLen').textContent = T.lengthLabel(code.length);
  $('localOnlyGuest').hidden = T.reachability(sdp) === 'internet';
  $('btnShareReply').hidden = !navigator.share;
  $('gatherGuest').hidden = true;
  $('replyBox').hidden = false;
  $('guestState').textContent = '相手が返事コードを貼るのを待っています…';
  $('btnRemake').hidden = true;
}

async function startGuest() {
  $('btnGuest').disabled = true;
  state.role = 'guest';
  state.ended = false;
  show('v-reply');
  try {
    await makeReply();
  } catch (e) {
    fail('返事コードを作れませんでした。招待リンクが古いか、このブラウザでは相手の形式を読めないようです（' + errName(e) + '）。');
  }
}

async function remakeReply() {
  const old = state.pc;
  state.pc = null;
  state.dc = null;
  if (old) { try { old.close(); } catch (e) { /* 閉じ済み */ } }
  $('replyBox').hidden = true;
  $('gatherGuest').hidden = false;
  try {
    await makeReply();
  } catch (e) {
    fail('返事コードを作り直せませんでした（' + errName(e) + '）。');
  }
}

/* ---------- コピーと共有 ---------- */

async function copyText(text, out, select) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    // クリップボードの API が使えないブラウザでは、選択して手でコピーしてもらう
    if (select) { select.focus(); select.select(); }
    out.textContent = '選択しました。長押し（または Ctrl+C）でコピーしてください。';
    return;
  }
  out.textContent = 'コピーしました（' + T.lengthLabel(text.length) + '）。';
}

async function share(text, out) {
  try {
    await navigator.share({ text });
  } catch (e) {
    if (e && e.name !== 'AbortError') out.textContent = '共有の画面を開けませんでした。コピーして送ってください。';
  }
}

/* ---------- やりとりの記録（画面だけ。保存しない） ---------- */

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function addLog(node) {
  $('logEmpty').hidden = true;
  $('log').prepend(node);
}

function textItem(who, body) {
  const li = el('li', 'item msg ' + who);
  li.append(el('span', 'who', who === 'me' ? 'あなた' : '相手'));
  li.append(el('p', 'body', body));
  if (who === 'peer') {
    const row = el('div', 'item-row');
    const btn = el('button', 'btn small ghost', 'コピー');
    btn.type = 'button';
    const out = el('span', 'note-line');
    out.setAttribute('role', 'status');
    btn.addEventListener('click', () => copyText(body, out, null));
    row.append(btn, out);
    li.append(row);
  }
  addLog(li);
}

// ファイル 1 件ぶんの行。進み具合のバーと、取り消し・保存のボタンを持つ
function fileItem(who, name, size) {
  const li = el('li', 'item file ' + who);
  li.append(el('span', 'who', who === 'me' ? 'あなた → 相手' : '相手 → あなた'));
  const title = el('p', 'fname');
  title.append(el('span', 'nm', name), el('span', 'sz', T.formatBytes(size)));
  li.append(title);
  const bar = el('div', 'bar-track');
  const fill = el('div', 'bar-fill');
  bar.append(fill);
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', name + ' の進み具合');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  bar.setAttribute('aria-valuenow', '0');
  li.append(bar);
  const status = el('p', 'fstat', who === 'me' ? '順番を待っています' : '受け取っています');
  li.append(status);
  const row = el('div', 'item-row');
  const cancel = el('button', 'btn small ghost', '取り消す');
  cancel.type = 'button';
  row.append(cancel);
  li.append(row);
  addLog(li);
  return { li, fill, bar, status, row, cancel, last: 0 };
}

function setProgress(item, done, total, startedAt, verb) {
  // 画面の書き換えは 0.2 秒に 1 回まで（16 KiB ごとに書き換えると、送る速さが落ちるため）
  const now = performance.now();
  if (done < total && now - item.last < 200) return;
  item.last = now;
  const p = T.progressInfo(done, total, now - startedAt);
  item.fill.style.transform = 'scaleX(' + (p.percent / 100) + ')';
  item.bar.setAttribute('aria-valuenow', String(p.percent));
  item.status.textContent = verb + ' ' + p.percent + '%（' + p.label + (p.rate ? '・' + p.rate : '') + (p.remain ? '・' + p.remain : '') + '）';
}

function finishItem(item, tone, text) {
  item.li.dataset.tone = tone;
  item.status.textContent = text;
  item.cancel.remove();
  if (tone === 'ok') {
    item.fill.style.transform = 'scaleX(1)';
    item.bar.setAttribute('aria-valuenow', '100');
  }
}

/* ---------- 送る ---------- */

function addFiles(list) {
  $('sendErr').textContent = '';
  if (!state.entered || state.ended) return;
  for (const file of Array.from(list || [])) {
    const verdict = T.sizeVerdict(file.size);
    const item = fileItem('me', T.safeName(file.name), file.size);
    if (verdict === 'too-large') {
      finishItem(item, 'bad', '2 GB を超えるファイルは送れません。圧縮して分けるか、ほかの方法で送ってください。');
      continue;
    }
    if (verdict === 'large') item.li.append(el('p', 'warn small-warn', '大きなファイルです。相手の端末のメモリが足りないと、途中で止まったり保存できなかったりします。'));
    const job = { id: (++state.seq).toString(36) + T.makeId().slice(0, 4), file, item, cancelled: false };
    item.cancel.addEventListener('click', () => cancelSend(job));
    state.queue.push(job);
  }
  pump();
}

function cancelSend(job) {
  if (job.cancelled) return;
  job.cancelled = true;
  const i = state.queue.indexOf(job);
  if (i >= 0) state.queue.splice(i, 1);
  if (state.sending === job) send(T.control({ t: 'cancel', id: job.id }));
  finishItem(job.item, 'end', '取り消しました');
}

// 送信待ちが減るまで待つ。チャネルが閉じたら待つのをやめる
function drain(dc) {
  return new Promise((resolve) => {
    if (dc.bufferedAmount <= T.LOW_WATER || dc.readyState !== 'open') return resolve();
    function done() {
      dc.removeEventListener('bufferedamountlow', done);
      dc.removeEventListener('close', done);
      resolve();
    }
    dc.addEventListener('bufferedamountlow', done);
    dc.addEventListener('close', done);
  });
}

async function pump() {
  if (state.sending) return;
  while (state.queue.length && !state.ended) {
    const job = state.queue.shift();
    state.sending = job;
    try {
      await sendFile(job);
    } catch (e) {
      if (!job.cancelled) finishItem(job.item, 'bad', '送れませんでした（' + errName(e) + '）。ファイルを読めないか、つながりが切れたようです。');
      job.cancelled = true;
    }
    state.sending = null;
  }
}

async function sendFile(job) {
  const dc = state.dc;
  const file = job.file;
  const started = performance.now();
  if (!send(T.control({ t: 'file', id: job.id, name: file.name, size: file.size, mime: file.type }))) throw new Error('closed');
  job.item.status.textContent = '送っています 0%';
  let offset = 0;
  while (offset < file.size) {
    const block = new Uint8Array(await file.slice(offset, offset + T.READ_BLOCK).arrayBuffer());
    for (let at = 0; at < block.length; at += T.CHUNK) {
      if (job.cancelled) return;
      if (dc.readyState !== 'open') throw new Error('closed');
      if (dc.bufferedAmount > T.HIGH_WATER) await drain(dc);
      if (job.cancelled) return;
      // subarray は元の 1 MB を共有するので、送るぶんだけを slice で切り出す
      dc.send(block.slice(at, at + T.CHUNK));
    }
    offset += block.length;
    // 相手に届いたぶん（まだ送信待ちのものを引いた量）を出す
    setProgress(job.item, Math.max(0, offset - dc.bufferedAmount), file.size, started, '送っています');
  }
  if (!send(T.control({ t: 'end', id: job.id }))) throw new Error('closed');
  // 送信待ちがはけるまで待ってから「送りました」にする（はける前に閉じると相手に届かないため）
  while (dc.bufferedAmount > 0 && dc.readyState === 'open' && !job.cancelled) {
    await new Promise((r) => setTimeout(r, 100));
    setProgress(job.item, Math.max(0, file.size - dc.bufferedAmount), file.size, started, '送っています');
  }
  if (!job.cancelled) finishItem(job.item, 'ok', '送りました（' + T.formatBytes(file.size) + '）');
}

function sendMessage() {
  const box = $('msgIn');
  const body = box.value;
  if (!body.trim()) return;
  if (body.length > T.MAX_MESSAGE_CHARS) return;
  if (!send(T.control({ t: 'text', body }))) {
    $('sendErr').textContent = 'つながっていないため送れませんでした。';
    return;
  }
  textItem('me', body);
  box.value = '';
  updateCount();
}

function updateCount() {
  $('msgCount').textContent = $('msgIn').value.length.toLocaleString('ja-JP') + ' / ' + T.MAX_MESSAGE_CHARS.toLocaleString('ja-JP') + '字';
}

/* ---------- 受け取る ---------- */

function onMessage(e) {
  if (typeof e.data === 'string') {
    const m = T.parseControl(e.data);
    if (!m) return;
    if (m.t === 'text') return textItem('peer', m.body);
    if (m.t === 'bye') return endRoom('相手が接続を終えました。');
    if (m.t === 'cancel' && state.sending && state.sending.id === m.id) {
      state.sending.cancelled = true;
      finishItem(state.sending.item, 'end', '相手が受け取りを取り消しました');
      return;
    }
    return handle(state.receiver.control(m));
  }
  // binaryType を arraybuffer にしているので中身は ArrayBuffer で届く（別の窓で作られたものでも判定できる書き方にする）
  if (Object.prototype.toString.call(e.data) === '[object ArrayBuffer]') handle(state.receiver.data(e.data));
}

function handle(events) {
  for (const ev of events) {
    if (!ev) continue;
    if (ev.type === 'start') {
      const item = fileItem('peer', ev.name, ev.size);
      const inc = { id: ev.id, item, started: performance.now() };
      item.cancel.addEventListener('click', () => {
        send(T.control({ t: 'cancel', id: inc.id }));
        state.receiver.abort('cancelled', 'me');
        finishItem(item, 'end', '受け取りを取り消しました');
        state.incoming = null;
      });
      if (ev.large) item.li.append(el('p', 'warn small-warn', '大きなファイルです。この端末のメモリが足りないと、途中で止まることがあります。'));
      state.incoming = inc;
    } else if (ev.type === 'progress') {
      if (state.incoming && state.incoming.id === ev.id) setProgress(state.incoming.item, ev.received, ev.size, state.incoming.started, '受け取っています');
    } else if (ev.type === 'done') {
      if (!state.incoming || state.incoming.id !== ev.id) continue;
      saveReady(state.incoming.item, ev);
      state.incoming = null;
    } else if (ev.type === 'refused') {
      send(T.control({ t: 'cancel', id: ev.id }));
      const item = fileItem('peer', ev.name, ev.size);
      finishItem(item, 'bad', '大きすぎるため受け取りませんでした（2 GB まで）。');
    } else if (ev.type === 'cancelled' || ev.type === 'error') {
      if (!state.incoming || state.incoming.id !== ev.id) continue;
      const text = ev.reason === 'peer' ? '相手が送るのを取り消しました' : '途中で中身が合わなくなったため、受け取りをやめました。もう一度送ってもらってください。';
      finishItem(state.incoming.item, ev.type === 'error' ? 'bad' : 'end', text);
      state.incoming = null;
    }
  }
}

function saveReady(item, ev) {
  let url;
  try {
    url = URL.createObjectURL(new Blob(ev.parts, { type: ev.mime }));
  } catch (e) {
    finishItem(item, 'bad', '受け取りましたが、この端末のメモリが足りず、保存の準備ができませんでした。');
    return;
  }
  state.urls.push(url);
  finishItem(item, 'ok', '受け取りました（' + T.formatBytes(ev.size) + '）。保存するまで、この画面を閉じないでください。');
  const a = el('a', 'btn small', '保存する');
  a.href = url;
  a.download = ev.name;
  item.row.append(a);
}

function stopTransfers(text) {
  if (state.sending && !state.sending.cancelled) { state.sending.cancelled = true; finishItem(state.sending.item, 'bad', text); }
  for (const job of state.queue) { job.cancelled = true; finishItem(job.item, 'bad', text); }
  state.queue = [];
  if (state.incoming) {
    state.receiver.abort('error', 'closed');
    finishItem(state.incoming.item, 'bad', text);
    state.incoming = null;
  }
}

/* ---------- ドラッグで渡す ---------- */

function setupDrop() {
  const drop = $('drop');
  for (const name of ['dragenter', 'dragover']) {
    drop.addEventListener(name, (e) => { e.preventDefault(); drop.classList.add('over'); });
  }
  for (const name of ['dragleave', 'drop']) {
    drop.addEventListener(name, () => drop.classList.remove('over'));
  }
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
  });
  // 画面のほかの場所に落としたとき、ブラウザがファイルを開いてページを離れないようにする
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());
}

/* ---------- はじめ ---------- */

async function boot() {
  $('noJs').hidden = true;
  $('btnHost').addEventListener('click', startHost);
  $('btnGuest').addEventListener('click', startGuest);
  $('btnConnect').addEventListener('click', connectHost);
  $('btnRemake').addEventListener('click', remakeReply);
  $('btnCopyInvite').addEventListener('click', () => copyText($('inviteOut').value, $('copiedInvite'), $('inviteOut')));
  $('btnCopyReply').addEventListener('click', () => copyText($('replyOut').value, $('copiedReply'), $('replyOut')));
  $('btnShareInvite').addEventListener('click', () => share('テワタシでファイルを渡したいです。このリンクを開いて、出てきた返事コードを送り返してください。\n' + $('inviteOut').value, $('copiedInvite')));
  $('btnShareReply').addEventListener('click', () => share($('replyOut').value, $('copiedReply')));
  $('replyIn').addEventListener('input', () => { $('replyErr').textContent = ''; });
  $('fileIn').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  $('btnMsg').addEventListener('click', sendMessage);
  $('msgIn').addEventListener('input', updateCount);
  $('msgIn').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendMessage(); } });
  $('btnBye').addEventListener('click', bye);
  setupDrop();

  // 招待リンクを作ったまま・受け渡し中に閉じかけたときに止める
  window.addEventListener('beforeunload', (e) => {
    if (state.pc && !state.ended && state.pc.connectionState !== 'closed') { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', () => { if (!state.ended) { send(T.control({ t: 'bye' })); stopAll(); } });

  if (typeof RTCPeerConnection === 'undefined' || typeof CompressionStream === 'undefined') {
    return fail('このブラウザでは使えません。最新の Chrome・Safari・Firefox で開いてください。');
  }

  const hash = location.hash.slice(1);
  if (!hash) return show('v-start');
  try {
    const r = await T.decodeCode(decodeURIComponent(hash), 'invite');
    state.invite = r;
    show('v-guest');
  } catch (e) {
    if (e instanceof T.CodeError && e.reason === 'kind-mismatch') {
      fail('これは返事コードです。招待リンクを送ってくれた人の画面に貼ってもらうものなので、相手に送り返してください。');
    } else if (e instanceof T.CodeError && e.reason === 'other-app') {
      fail(T.codeMessage(e));
    } else {
      fail('招待リンクが途中で切れているか、形が違うようです。送られてきたリンクを最後までコピーして開き直してください。');
    }
  }
}

boot();
})();
