/* イトデンワ：画面の切り替え、カメラとマイク、RTCPeerConnection の組み立て。
   コードの作り方・読み方は core.js（window.ItoDenwa）。何も保存しない（localStorage も使わない） */
(function () {
'use strict';
const D = window.ItoDenwa;
const $ = (id) => document.getElementById(id);

const state = {
  role: null,       // 'host' | 'guest'
  pc: null,
  local: null,      // 自分の MediaStream
  remote: null,     // 相手の MediaStream
  id: '',           // 招待の合い札
  invite: null,     // 受ける側：読んだ招待 { id, sdp }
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
  // 受ける側は、最初の画面（./）へ戻ると招待リンクが消えるので、同じリンクを読み込み直す
  if (state.invite) {
    const back = $('errBack');
    back.textContent = '招待リンクを開き直す';
    back.addEventListener('click', (e) => { e.preventDefault(); location.reload(); });
  }
  show('v-error');
}

/* ---------- カメラとマイク ---------- */

function mediaErrorText(err, wantCam) {
  const name = err && err.name;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'このブラウザでは通話を始められません。最新の Chrome・Safari・Firefox で開いてください。';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'マイク' + (wantCam ? 'とカメラ' : '') + 'の使用が許可されませんでした。ブラウザのアドレス欄の左にある設定から許可して、やり直してください。';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'マイク' + (wantCam ? 'かカメラ' : '') + 'が見つかりませんでした。つながっているか確かめてください。カメラがないときは「カメラも使う」を外してください。';
  if (name === 'NotReadableError' || name === 'AbortError') return 'マイク' + (wantCam ? 'かカメラ' : '') + 'をほかのアプリが使っています。そのアプリを閉じてから、やり直してください。';
  return 'マイク' + (wantCam ? 'とカメラ' : '') + 'を使えませんでした（' + (name || 'エラー') + '）。';
}

async function getMedia(wantCam) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('unsupported');
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const video = wantCam ? { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } : false;
  return navigator.mediaDevices.getUserMedia({ audio, video });
}

function showLocal() {
  const v = $('localV');
  v.srcObject = state.local;
  v.hidden = state.local.getVideoTracks().length === 0;
  const cam = $('btnCam');
  cam.disabled = state.local.getVideoTracks().length === 0;
  if (cam.disabled) cam.textContent = 'カメラなし';
}

/* ---------- 接続 ---------- */

function newPc() {
  const pc = new RTCPeerConnection({ iceServers: D.ICE_SERVERS });
  state.remote = new MediaStream();
  pc.addEventListener('track', (e) => {
    state.remote.addTrack(e.track);
    const v = $('remoteV');
    if (v.srcObject !== state.remote) v.srcObject = state.remote;
    if (e.track.kind === 'video') {
      e.track.addEventListener('mute', updateRemoteCam);
      e.track.addEventListener('unmute', updateRemoteCam);
      e.track.addEventListener('ended', updateRemoteCam);
    }
    updateRemoteCam();
    playRemote();
  });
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

// 映像が届いていないとき（相手がカメラを切った・カメラがない）は、黒い画面の代わりにそう書く。
// つながる前は映像が来ないのが普通なので、つながってからだけ出す
function updateRemoteCam() {
  const vt = state.remote ? state.remote.getVideoTracks() : [];
  const live = vt.some((t) => t.readyState === 'live' && !t.muted);
  const connected = state.pc && state.pc.connectionState === 'connected';
  $('remoteNoCam').hidden = live || !connected;
}

function playRemote() {
  const v = $('remoteV');
  const p = v.play();
  if (p && p.catch) {
    // 自動再生が止められたブラウザでは、押してもらってから音を出す
    p.then(() => { $('btnUnmute').hidden = true; }).catch(() => { $('btnUnmute').hidden = false; });
  }
}

async function onConnState() {
  const pc = state.pc;
  if (!pc || state.ended) return;
  const s = pc.connectionState;
  if (state.role === 'guest' && document.body.dataset.view === 'v-reply') {
    if (s === 'connected') enterCall();
    else if (s === 'failed') {
      $('guestState').textContent = 'つながりませんでした。時間が空いたか、ネットワークが直接の接続を通さないようです。返事コードを作り直して送り直すか、別のネットワーク（スマートフォンのモバイル回線など）で試してください。';
      $('btnRemake').hidden = false;
    }
    return;
  }
  if (s === 'closed') return endCall('相手が通話を終えました。カメラとマイクは止めました。');
  setCallState(s);
  updateRemoteCam();
  if (s === 'connected') showSafety();
}

function setCallState(s) {
  const m = D.connectionMessage(s);
  const el = $('callState');
  el.textContent = m.text;
  el.dataset.tone = m.tone;
}

async function showSafety() {
  const pc = state.pc;
  try {
    const code = await D.safetyCode(D.fingerprintOf(pc.localDescription.sdp), D.fingerprintOf(pc.remoteDescription.sdp));
    if (!code) return;
    $('safetyCode').textContent = code;
    $('safetyBox').hidden = false;
  } catch (e) {}
}

// 相手が通話を終えると、暗号化の通り道（DTLS）が閉じる
function watchRemoteClose(pc) {
  const tr = pc.getSenders().map((s) => s.transport).find(Boolean);
  if (!tr) return;
  tr.addEventListener('statechange', () => {
    if (tr.state === 'closed' && !state.ended) endCall('相手が通話を終えました。カメラとマイクは止めました。');
  });
}

function enterCall() {
  show('v-call');
  showLocal();
  setCallState(state.pc.connectionState);
  if (state.pc.connectionState === 'connected') showSafety();
  watchRemoteClose(state.pc);
  playRemote();
}

function stopAll() {
  state.ended = true;
  if (state.pc) { try { state.pc.close(); } catch (e) {} }
  if (state.local) for (const t of state.local.getTracks()) t.stop();
  for (const id of ['remoteV', 'localV']) { const v = $(id); if (v) v.srcObject = null; }
}

function endCall(text) {
  stopAll();
  $('endText').textContent = text || '通話を終えました。カメラとマイクは止めました。';
  show('v-end');
}

/* ---------- かける側 ---------- */

async function startHost() {
  const wantCam = $('camHost').checked;
  $('btnHost').disabled = true;
  $('errHost').textContent = '';
  try {
    state.local = await getMedia(wantCam);
  } catch (e) {
    // 招待リンクを開いた画面のまま案内する（別の画面へ移ると、受ける側は招待リンクを開き直す手間がかかるため）
    $('btnHost').disabled = false;
    $('errHost').textContent = mediaErrorText(e, wantCam);
    return;
  }
  state.role = 'host';
  state.ended = false;
  show('v-invite');
  try {
    state.pc = newPc();
    const at = state.local.getAudioTracks()[0];
    const vt = state.local.getVideoTracks()[0];
    // カメラがなくても相手の映像は受けられるよう、映像の枠は必ず用意する
    state.pc.addTransceiver(at || 'audio', at ? { direction: 'sendrecv', streams: [state.local] } : { direction: 'recvonly' });
    state.pc.addTransceiver(vt || 'video', vt ? { direction: 'sendrecv', streams: [state.local] } : { direction: 'recvonly' });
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
  enterCall();
}

/* ---------- 受ける側 ---------- */

async function makeReply() {
  const pc = newPc();
  state.pc = pc;
  await pc.setRemoteDescription({ type: 'offer', sdp: state.invite.sdp });
  const at = state.local.getAudioTracks()[0];
  const vt = state.local.getVideoTracks()[0];
  for (const t of pc.getTransceivers()) {
    const track = t.receiver.track.kind === 'audio' ? at : vt;
    if (track) {
      await t.sender.replaceTrack(track);
      if (t.sender.setStreams) t.sender.setStreams(state.local);
      t.direction = 'sendrecv';
    } else {
      t.direction = 'recvonly';
    }
  }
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
  if (pc.connectionState === 'connected') enterCall();
}

async function startGuest() {
  const wantCam = $('camGuest').checked;
  $('btnGuest').disabled = true;
  $('errGuest').textContent = '';
  try {
    state.local = await getMedia(wantCam);
  } catch (e) {
    // 招待リンクを開いた画面のまま案内する（別の画面へ移ると、受ける側は招待リンクを開き直す手間がかかるため）
    $('btnGuest').disabled = false;
    $('errGuest').textContent = mediaErrorText(e, wantCam);
    return;
  }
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
  if (old) { try { old.close(); } catch (e) {} }
  $('replyBox').hidden = true;
  $('gatherGuest').hidden = false;
  try {
    await makeReply();
  } catch (e) {
    fail('返事コードを作り直せませんでした（' + (e && e.name || 'エラー') + '）。');
  }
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

/* ---------- 通話中の操作 ---------- */

function toggleMic() {
  const t = state.local && state.local.getAudioTracks()[0];
  if (!t) return;
  t.enabled = !t.enabled;
  $('btnMic').textContent = t.enabled ? 'マイクを切る' : 'マイクを入れる';
}

// カメラを切るときは送るのをやめる（enabled=false だと黒い映像を送り続け、相手に「オフ」と伝わらないため）
async function toggleCam() {
  const t = state.local && state.local.getVideoTracks()[0];
  const tr = state.pc && state.pc.getTransceivers().find((x) => x.receiver.track.kind === 'video');
  if (!t || !tr) return;
  const turnOff = tr.sender.track !== null;
  try { await tr.sender.replaceTrack(turnOff ? null : t); } catch (e) { return; }
  $('btnCam').textContent = turnOff ? 'カメラを入れる' : 'カメラを切る';
  $('localV').classList.toggle('off', turnOff);
}

/* ---------- はじめ ---------- */

async function boot() {
  $('noJs').hidden = true;
  $('btnHost').addEventListener('click', startHost);
  $('btnGuest').addEventListener('click', startGuest);
  $('btnConnect').addEventListener('click', connectHost);
  $('btnRemake').addEventListener('click', remakeReply);
  $('btnCopyInvite').addEventListener('click', () => copyText($('inviteOut'), $('copiedInvite')));
  $('btnCopyReply').addEventListener('click', () => copyText($('replyOut'), $('copiedReply')));
  $('btnShareInvite').addEventListener('click', () => share('イトデンワで通話しませんか。このリンクを開いて、出てきた返事コードを送り返してください。\n' + $('inviteOut').value, $('copiedInvite')));
  $('btnShareReply').addEventListener('click', () => share($('replyOut').value, $('copiedReply')));
  $('btnMic').addEventListener('click', toggleMic);
  $('btnCam').addEventListener('click', toggleCam);
  $('btnHang').addEventListener('click', () => endCall());
  $('btnUnmute').addEventListener('click', playRemote);
  $('replyIn').addEventListener('input', () => { $('replyErr').textContent = ''; });

  // 招待リンクや通話を開いたまま閉じかけたときに止める
  window.addEventListener('beforeunload', (e) => {
    if (state.pc && !state.ended && state.pc.connectionState !== 'closed') { e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', () => { if (!state.ended) stopAll(); });

  if (typeof RTCPeerConnection === 'undefined' || typeof CompressionStream === 'undefined') {
    return fail('このブラウザでは通話を始められません。最新の Chrome・Safari・Firefox で開いてください。');
  }

  const hash = location.hash.slice(1);
  if (!hash) return show('v-start');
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
