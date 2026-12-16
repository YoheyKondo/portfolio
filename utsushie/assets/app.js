/* ウツシエ：画面の切り替え、画面の共有（getDisplayMedia）、RTCPeerConnection とデータチャネルの組み立て。
   コードの作り方・読み方と合図の形は core.js（window.Utsushie）。何も保存しない（localStorage も使わない） */
(function () {
'use strict';
const D = window.Utsushie;
const $ = (id) => document.getElementById(id);

const state = {
  role: null,        // 'host'（見せる側）| 'guest'（見る側）
  pc: null,
  dc: null,          // 合図を送り合うデータチャネル
  screen: null,      // 見せる側：共有している MediaStream
  hint: 'detail',    // 見せる側：'detail'（文字をくっきり）| 'motion'（動きをなめらかに）
  withAudio: false,  // 見せる側：音も送るか
  share: 'live',     // 見せる側：'live' | 'paused' | 'stopped'
  videoTx: null,
  audioTx: null,
  remote: null,      // 見る側：届いた MediaStream
  signal: null,      // 見る側：最後に届いた合図
  id: '',            // 招待の合い札
  invite: null,      // 見る側：読んだ招待 { id, sdp }
  ended: false,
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
  // 見る側は、最初の画面（./）へ戻ると招待リンクが消えるので、同じリンクを読み込み直す
  if (state.invite) {
    const back = $('errBack');
    back.textContent = '招待リンクを開き直す';
    back.addEventListener('click', (e) => { e.preventDefault(); location.reload(); });
  }
  show('v-error');
}

function setState(el, m) {
  el.textContent = m.text;
  el.dataset.tone = m.tone;
}

/* ---------- 画面の共有（見せる側） ---------- */

function support() {
  return D.shareSupport({ isSecureContext: window.isSecureContext, mediaDevices: navigator.mediaDevices });
}

async function pickScreen() {
  const s = support();
  if (s !== 'ok') { const e = new Error(s); e.support = s; throw e; }
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: state.hint === 'motion' ? 30 : 15 } },
    audio: state.withAudio,
    // 画面全体を選んだときに、システムの音も選べるようにする（Windows・ChromeOS の Chrome / Edge だけ。ほかでは無視される）
    systemAudio: state.withAudio ? 'include' : 'exclude',
    // このページ自体を共有すると、映した画面の中にまた映した画面が入り込むので、選択肢から外してもらう（対応するブラウザだけ）
    selfBrowserSurface: 'exclude',
    // 共有中にブラウザの「このタブを共有」で別のタブへ切り替えられるようにする（対応するブラウザだけ）
    surfaceSwitching: 'include',
  });
  const vt = stream.getVideoTracks()[0];
  // 文字をくっきり見せるか、動きを優先するかをエンコーダに伝える
  if (vt && 'contentHint' in vt) vt.contentHint = state.hint === 'motion' ? 'motion' : 'detail';
  if (vt) vt.addEventListener('ended', () => onTrackEnded(vt));
  return stream;
}

function surfaceOf(stream) {
  const vt = stream && stream.getVideoTracks()[0];
  const st = vt && vt.getSettings ? vt.getSettings() : {};
  return st.displaySurface || '';
}

function captionOf(stream) {
  const vt = stream && stream.getVideoTracks()[0];
  const st = vt && vt.getSettings ? vt.getSettings() : {};
  const parts = [D.surfaceLabel(st.displaySurface || '')];
  const size = D.sizeLabel(st.width, st.height);
  if (size) parts.push(size);
  if (stream.getAudioTracks().length) parts.push('音つき');
  return '見せているもの：' + parts.join('・');
}

function showPreview(videoId, capId) {
  const v = $(videoId);
  v.srcObject = state.screen;
  const p = v.play();
  if (p && p.catch) p.catch(() => {});
  $(capId).textContent = captionOf(state.screen);
}

// 選んだ画面に音が入っているかを、見せる側の画面（招待と共有中の両方）に出す
function showAudio() {
  const hasTrack = !!(state.screen && state.screen.getAudioTracks().length);
  const m = D.audioCheck(state.withAudio, hasTrack, surfaceOf(state.screen));
  for (const id of ['audioInvite', 'audioHost']) {
    const el = $(id);
    el.hidden = !m;
    el.textContent = m ? m.text : '';
  }
}

function currentSignal() {
  if (state.share === 'live') return D.makeSignal('live', { surface: surfaceOf(state.screen), audio: !!(state.screen && state.screen.getAudioTracks().length) });
  return D.makeSignal(state.share);
}

function sendSignal(text) {
  const dc = state.dc;
  if (dc && dc.readyState === 'open') { try { dc.send(text); } catch (e) {} }
}

// ブラウザの「共有を停止」や、共有していたウィンドウを閉じたとき
function onTrackEnded(track) {
  if (state.ended || !state.screen || !state.screen.getVideoTracks().includes(track)) return;
  state.share = 'stopped';
  sendSignal(currentSignal());
  updateHostControls();
}

async function setSending(on) {
  const vt = state.screen && state.screen.getVideoTracks()[0];
  const at = state.screen && state.screen.getAudioTracks()[0];
  // 止めるときは送るのをやめる（enabled=false だと黒い映像を送り続け、見る側に止めた直前の画面が残らないため）
  if (state.videoTx) await state.videoTx.sender.replaceTrack(on ? vt || null : null);
  if (state.audioTx) await state.audioTx.sender.replaceTrack(on ? at || null : null);
}

function updateHostControls() {
  const pause = $('btnPause');
  pause.disabled = state.share === 'stopped';
  pause.textContent = state.share === 'paused' ? '共有を再開' : '一時停止';
  $('pausedMark').hidden = state.share === 'live';
  $('pausedMark').textContent = state.share === 'stopped' ? '共有が止まっています' : '一時停止中';
  $('btnRepick').classList.toggle('pri', state.share === 'stopped');
  if (state.pc && state.pc.connectionState === 'connected') {
    if (state.share === 'stopped') setState($('hostState'), { tone: 'warn', text: '画面の共有が止まりました。「画面を選び直す」で続けられます。' });
    else if (state.share === 'paused') setState($('hostState'), { tone: 'warn', text: '一時停止しています。相手には止める直前の画面が出ています。' });
    else setState($('hostState'), D.connectionMessage('connected', 'host'));
  }
}

async function togglePause() {
  if (state.share === 'stopped') return;
  const next = state.share === 'paused' ? 'live' : 'paused';
  try { await setSending(next === 'live'); } catch (e) { return; }
  state.share = next;
  sendSignal(currentSignal());
  updateHostControls();
}

// where：'invite'（招待リンクを送る前の画面）| 'host'（共有中の画面）
async function repick(where) {
  const err = $(where === 'invite' ? 'errRepickInvite' : 'errRepick');
  err.textContent = '';
  let stream;
  try {
    stream = await pickScreen();
  } catch (e) {
    // 選び直しをやめただけなら、今の共有はそのまま続ける
    err.textContent = e && e.name === 'NotAllowedError' ? '選び直しをやめました。今の共有はそのままです。' : D.shareErrorText(e, e && e.support);
    return;
  }
  const old = state.screen;
  state.screen = stream;
  try {
    state.share = 'live';
    await setSending(true);
  } catch (e) {
    err.textContent = '選び直した画面を送れませんでした（' + (e && e.name || 'エラー') + '）。';
  }
  if (old) for (const t of old.getTracks()) t.stop();
  if (where === 'invite') showPreview('prevInvite', 'capInvite');
  else showPreview('prevHost', 'capHost');
  showAudio();
  sendSignal(currentSignal());
  updateHostControls();
}

/* ---------- 接続 ---------- */

function newPc() {
  const pc = new RTCPeerConnection({ iceServers: D.ICE_SERVERS });
  pc.addEventListener('connectionstatechange', onConnState);
  return pc;
}

// 候補集めが終わるまで待つ。終わらないネットワークでも上限で打ち切る
function waitGathering(pc) {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const timer = setTimeout(done, D.GATHER_TIMEOUT_MS);
    function done() {
      clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    }
    function check() { if (pc.iceGatheringState === 'complete') done(); }
    pc.addEventListener('icegatheringstatechange', check);
  });
}

function setupDc(dc) {
  state.dc = dc;
  dc.addEventListener('open', () => { if (state.role === 'host') sendSignal(currentSignal()); });
  dc.addEventListener('message', (e) => {
    const sig = D.readSignal(e.data);
    if (!sig) return;
    if (state.role === 'guest') onGuestSignal(sig);
    else if (sig.type === 'bye') endCall('相手が見るのをやめました。画面の共有は止めました。');
  });
  // 相手がページを閉じたときも、データチャネルが閉じて分かる
  dc.addEventListener('close', () => {
    if (state.ended) return;
    if (state.role === 'host') endCall('相手との接続が切れました。画面の共有は止めました。');
    else endCall('相手との接続が切れました。');
  });
}

async function onConnState() {
  const pc = state.pc;
  if (!pc || state.ended) return;
  const s = pc.connectionState;
  if (state.role === 'guest' && document.body.dataset.view === 'v-reply') {
    if (s === 'connected') enterWatch();
    else if (s === 'failed') {
      $('guestState').textContent = 'つながりませんでした。時間が空いたか、ネットワークが直接の接続を通さないようです。返事コードを作り直して送り直すか、別のネットワーク（スマートフォンのモバイル回線など）で試してください。';
      $('btnRemake').hidden = false;
    }
    return;
  }
  if (s === 'closed') return endCall();
  if (state.role === 'host') {
    if (s === 'connected') { tuneSender(); showSafety('safetyHost', 'safetyCodeHost'); updateHostControls(); }
    else setState($('hostState'), D.connectionMessage(s, 'host'));
  } else {
    if (s === 'connected') { showSafety('safetyGuest', 'safetyCodeGuest'); updateWatch(); }
    else setState($('watchState'), D.connectionMessage(s, 'guest'));
  }
}

// 回線が細いとき、画質と動きのどちらを守るか（文字をくっきり＝解像度を保つ）。対応しないブラウザでは何もしない
async function tuneSender() {
  const sender = state.videoTx && state.videoTx.sender;
  if (!sender || !sender.getParameters) return;
  try {
    const p = sender.getParameters();
    p.degradationPreference = state.hint === 'motion' ? 'maintain-framerate' : 'maintain-resolution';
    await sender.setParameters(p);
  } catch (e) {}
}

async function showSafety(boxId, codeId) {
  const pc = state.pc;
  try {
    const code = await D.safetyCode(D.fingerprintOf(pc.localDescription.sdp), D.fingerprintOf(pc.remoteDescription.sdp));
    if (!code) return;
    $(codeId).textContent = code;
    $(boxId).hidden = false;
  } catch (e) {}
}

function stopAll() {
  state.ended = true;
  if (state.dc) { try { state.dc.close(); } catch (e) {} }
  if (state.pc) { try { state.pc.close(); } catch (e) {} }
  if (state.screen) for (const t of state.screen.getTracks()) t.stop();
  for (const id of ['remoteV', 'prevInvite', 'prevHost']) { const v = $(id); if (v) v.srcObject = null; }
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

function endCall(text) {
  if (state.ended && document.body.dataset.view === 'v-end') return;
  stopAll();
  $('endText').textContent = text || (state.role === 'host' ? '画面の共有は止めました。' : '相手の画面の表示を終えました。');
  show('v-end');
}

// 終える前に「終えた」と相手に伝える。送り終わる前に閉じると届かないので、少しだけ待つ
function sayBye(then) {
  sendSignal(D.makeSignal('bye'));
  const dc = state.dc;
  if (!dc || dc.readyState !== 'open') return then();
  let waited = 0;
  const tick = () => {
    if (dc.bufferedAmount === 0 || waited >= 500) return then();
    waited += 50;
    setTimeout(tick, 50);
  };
  setTimeout(tick, 50);
}

/* ---------- 見せる側 ---------- */

async function startHost() {
  const hint = document.querySelector('input[name="hint"]:checked');
  state.hint = hint && hint.value === 'motion' ? 'motion' : 'detail';
  state.withAudio = $('withAudio').checked;
  $('btnHost').disabled = true;
  $('errHost').textContent = '';
  try {
    state.screen = await pickScreen();
  } catch (e) {
    $('btnHost').disabled = false;
    $('errHost').textContent = D.shareErrorText(e, e && e.support, state.withAudio);
    // 音の共有に対応しないブラウザが断ったときは、次に押したとき映像だけで始められるようにする
    if (e && e.name === 'TypeError' && state.withAudio) $('withAudio').checked = false;
    return;
  }
  state.role = 'host';
  state.ended = false;
  state.share = 'live';
  show('v-invite');
  showPreview('prevInvite', 'capInvite');
  showAudio();
  try {
    state.pc = newPc();
    setupDc(state.pc.createDataChannel('utsushie', { ordered: true }));
    const vt = state.screen.getVideoTracks()[0];
    const at = state.screen.getAudioTracks()[0];
    state.videoTx = state.pc.addTransceiver(vt, { direction: 'sendonly', streams: [state.screen] });
    // 音を選んだときだけ音の枠を作る。選び直しで音のある画面に変えても送れるよう、音がなくても枠は残す
    if (state.withAudio) state.audioTx = state.pc.addTransceiver(at || 'audio', { direction: 'sendonly', streams: [state.screen] });
    await state.pc.setLocalDescription(await state.pc.createOffer());
    await waitGathering(state.pc);
    state.id = D.makeId();
    const sdp = state.pc.localDescription.sdp;
    const code = await D.encodeCode('invite', state.id, sdp);
    const url = D.inviteUrl(location.href, code);
    $('inviteOut').value = url;
    $('inviteLen').textContent = D.lengthLabel(url.length);
    $('localOnlyHost').hidden = D.reachability(sdp) === 'internet';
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
    const r = await D.decodeCode($('replyIn').value, 'reply');
    if (r.id !== state.id) throw new D.CodeError('id-mismatch');
    await state.pc.setRemoteDescription({ type: 'answer', sdp: r.sdp });
  } catch (e) {
    btn.disabled = false;
    if (e instanceof D.CodeError) err.textContent = D.codeMessage(e);
    else if (state.pc && state.pc.signalingState === 'stable') err.textContent = 'この招待リンクには、もう返事コードを貼りました。もう一度つなぐときは、最初の画面から招待リンクを作り直してください。';
    else err.textContent = '返事コードを読み込めませんでした。相手に返事コードを作り直してもらってください（' + (e && e.name || 'エラー') + '）。';
    return;
  }
  $('prevInvite').srcObject = null;
  show('v-host');
  showPreview('prevHost', 'capHost');
  setState($('hostState'), D.connectionMessage(state.pc.connectionState, 'host'));
  if (state.pc.connectionState === 'connected') onConnState();
  updateHostControls();
}

/* ---------- 見る側 ---------- */

async function makeReply() {
  const pc = newPc();
  state.pc = pc;
  state.remote = new MediaStream();
  pc.addEventListener('track', (e) => {
    state.remote.addTrack(e.track);
    const v = $('remoteV');
    if (v.srcObject !== state.remote) v.srcObject = state.remote;
    if (document.body.dataset.view === 'v-watch') playRemote();
  });
  pc.addEventListener('datachannel', (e) => setupDc(e.channel));
  await pc.setRemoteDescription({ type: 'offer', sdp: state.invite.sdp });
  // 見る側は何も送らない（カメラもマイクも使わない）
  for (const t of pc.getTransceivers()) t.direction = 'recvonly';
  await pc.setLocalDescription(await pc.createAnswer());
  await waitGathering(pc);
  const sdp = pc.localDescription.sdp;
  const code = await D.encodeCode('reply', state.invite.id, sdp);
  $('replyOut').value = code;
  $('replyLen').textContent = D.lengthLabel(code.length);
  $('localOnlyGuest').hidden = D.reachability(sdp) === 'internet';
  $('btnShareReply').hidden = !navigator.share;
  $('gatherGuest').hidden = true;
  $('replyBox').hidden = false;
  $('guestState').textContent = '相手が返事コードを貼るのを待っています…';
  $('btnRemake').hidden = true;
  if (pc.connectionState === 'connected') enterWatch();
}

async function startGuest() {
  $('btnGuest').disabled = true;
  $('errGuest').textContent = '';
  state.role = 'guest';
  state.ended = false;
  show('v-reply');
  try {
    await makeReply();
  } catch (e) {
    fail('返事コードを作れませんでした。招待リンクが古いか、このブラウザでは相手の形式を読めないようです（' + (e && e.name || 'エラー') + '）。');
  }
}

async function remakeReply() {
  const old = state.pc;
  state.pc = null;
  state.dc = null;
  if (old) { try { old.close(); } catch (e) {} }
  $('replyBox').hidden = true;
  $('gatherGuest').hidden = false;
  try {
    await makeReply();
  } catch (e) {
    fail('返事コードを作り直せませんでした（' + (e && e.name || 'エラー') + '）。');
  }
}

function enterWatch() {
  show('v-watch');
  $('btnFull').hidden = !fullscreenWay();
  showSafety('safetyGuest', 'safetyCodeGuest');
  updateWatch();
  playRemote();
}

function playRemote() {
  const v = $('remoteV');
  // 相手が音を送っているか。合図がまだなら、音の枠が届いているかで決める
  const hasAudio = state.signal ? !!state.signal.audio : !!(state.remote && state.remote.getAudioTracks().length);
  const p = v.play();
  if (!p || !p.catch) return;
  p.then(() => { $('btnUnmute').hidden = true; }).catch(() => {
    // 音つきの自動再生が止められたブラウザでは、音を消して映像だけ先に出し、押してもらってから音を出す
    v.muted = true;
    const q = v.play();
    if (q && q.catch) q.catch(() => {});
    $('btnUnmute').hidden = !hasAudio;
  });
}

function unmute() {
  const v = $('remoteV');
  v.muted = false;
  const p = v.play();
  if (p && p.then) p.then(() => { $('btnUnmute').hidden = true; }).catch(() => { v.muted = true; });
}

function onGuestSignal(sig) {
  if (sig.type === 'bye') return endCall('相手が共有を終えました。');
  state.signal = sig;
  updateWatch();
}

function updateWatch() {
  if (state.role !== 'guest' || state.ended) return;
  const connected = state.pc && state.pc.connectionState === 'connected';
  const m = connected ? D.remoteShareMessage(state.signal) : D.connectionMessage(state.pc ? state.pc.connectionState : 'new', 'guest');
  setState($('watchState'), m);
  const msg = $('stageMsg');
  const stopped = state.signal && state.signal.type === 'stopped';
  msg.hidden = !stopped && !(state.signal && state.signal.type === 'paused');
  msg.textContent = stopped ? '相手の画面の共有が止まっています' : '一時停止中';
  $('stage').classList.toggle('dim', !msg.hidden);
  // 音が届いているのに、ブラウザが自動で音を出させてくれなかったときは「音を出す」を出す。相手が音を送っていないときは出さない
  const sound = !!(state.signal && state.signal.audio && state.remote && state.remote.getAudioTracks().length);
  $('btnUnmute').hidden = !(sound && $('remoteV').muted);
}

function updateSize() {
  const v = $('remoteV');
  $('watchMeta').textContent = v.videoWidth ? '相手の画面の大きさ ' + D.sizeLabel(v.videoWidth, v.videoHeight) : '';
}

function toggleFit() {
  const stage = $('stage');
  const actual = stage.dataset.fit !== 'actual';
  stage.dataset.fit = actual ? 'actual' : 'contain';
  const btn = $('btnFit');
  btn.setAttribute('aria-pressed', String(actual));
  btn.textContent = actual ? '画面に合わせる' : '原寸で見る';
}

// 全画面の方法。iPhone の Safari は要素の全画面に対応せず、動画だけを全画面にできる
function fullscreenWay() {
  const stage = $('stage');
  const v = $('remoteV');
  if (stage.requestFullscreen) return 'element';
  if (stage.webkitRequestFullscreen) return 'webkit';
  if (v.webkitEnterFullscreen) return 'video';
  return '';
}

function toggleFull() {
  const stage = $('stage');
  const way = fullscreenWay();
  if (document.fullscreenElement || document.webkitFullscreenElement) {
    if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    return;
  }
  try {
    if (way === 'element') stage.requestFullscreen().catch(() => {});
    else if (way === 'webkit') stage.webkitRequestFullscreen();
    else if (way === 'video') $('remoteV').webkitEnterFullscreen();
  } catch (e) {}
}

/* ---------- コピーと共有 ---------- */

async function copyText(textarea, out) {
  const text = textarea.value;
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    // クリップボードの API が使えないブラウザでは、選択して手でコピーしてもらう
    textarea.focus();
    textarea.select();
    out.textContent = '選択しました。長押し（または Ctrl+C）でコピーしてください。';
    return;
  }
  out.textContent = 'コピーしました（' + D.lengthLabel(text.length) + '）。';
}

async function share(text, out) {
  try {
    await navigator.share({ text });
  } catch (e) {
    if (e && e.name !== 'AbortError') out.textContent = '共有の画面を開けませんでした。コピーして送ってください。';
  }
}

/* ---------- はじめ ---------- */

function showStart() {
  show('v-start');
  const s = support();
  if (s !== 'ok') {
    $('goShare').hidden = true;
    $('noShareText').textContent = D.shareErrorText(null, s);
    $('noShare').hidden = false;
  }
}

async function boot() {
  $('noJs').hidden = true;
  $('btnHost').addEventListener('click', startHost);
  $('btnGuest').addEventListener('click', startGuest);
  $('btnConnect').addEventListener('click', connectHost);
  $('btnRemake').addEventListener('click', remakeReply);
  $('btnCopyInvite').addEventListener('click', () => copyText($('inviteOut'), $('copiedInvite')));
  $('btnCopyReply').addEventListener('click', () => copyText($('replyOut'), $('copiedReply')));
  $('btnShareInvite').addEventListener('click', () => share('ウツシエで画面を見せます。このリンクを開いて、出てきた返事コードを送り返してください。\n' + $('inviteOut').value, $('copiedInvite')));
  $('btnShareReply').addEventListener('click', () => share($('replyOut').value, $('copiedReply')));
  $('btnPause').addEventListener('click', togglePause);
  $('btnRepick').addEventListener('click', () => repick('host'));
  $('btnRepickInvite').addEventListener('click', () => repick('invite'));
  $('btnStopHost').addEventListener('click', () => sayBye(() => endCall()));
  $('btnStopGuest').addEventListener('click', () => sayBye(() => endCall()));
  $('btnUnmute').addEventListener('click', unmute);
  $('btnFit').addEventListener('click', toggleFit);
  $('btnFull').addEventListener('click', toggleFull);
  $('remoteV').addEventListener('resize', updateSize);
  $('remoteV').addEventListener('loadedmetadata', updateSize);
  $('replyIn').addEventListener('input', () => { $('replyErr').textContent = ''; });

  // 招待リンクや共有を開いたまま閉じかけたときに止める
  window.addEventListener('beforeunload', (e) => {
    if (state.pc && !state.ended && state.pc.connectionState !== 'closed') { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', () => { if (!state.ended) { sendSignal(D.makeSignal('bye')); stopAll(); } });

  if (typeof RTCPeerConnection === 'undefined' || typeof CompressionStream === 'undefined') {
    return fail('このブラウザでは使えません。最新の Chrome・Edge・Safari・Firefox で開いてください。');
  }

  const hash = location.hash.slice(1);
  if (!hash) return showStart();
  try {
    const r = await D.decodeCode(decodeURIComponent(hash), 'invite');
    state.invite = r;
    show('v-guest');
  } catch (e) {
    if (e instanceof D.CodeError && e.reason === 'kind-mismatch') {
      fail('これは返事コードです。招待リンクを送ってくれた人の画面に貼ってもらうものなので、相手に送り返してください。');
    } else {
      fail('招待リンクが途中で切れているか、形が違うようです。送られてきたリンクを最後までコピーして開き直してください。');
    }
  }
}

boot();
})();
