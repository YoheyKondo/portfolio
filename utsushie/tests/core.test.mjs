// ウツシエの処理 (assets/core.js) のテスト。node --test utsushie/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const D = require('../assets/core.js')

// Chrome が画面の映像 1 本とデータチャネルを送るときの offer に近い形 (IP アドレスは文書用の 192.0.2.0/24 と 203.0.113.0/24)
const OFFER = readFileSync(new URL('./fixtures/chrome-screen-offer.sdp', import.meta.url), 'utf8').trim().split('\n').join('\r\n') + '\r\n'
const ID = 'k3x9a0'

async function rejectsWith(promise, reason) {
  await assert.rejects(promise, (e) => e instanceof D.CodeError && e.reason === reason)
}

async function codeOf(text) {
  // テスト用に、任意の中身を正しい形の招待コードに包む
  const enc = new TextEncoder().encode(text)
  const cs = new CompressionStream('deflate-raw')
  const w = cs.writable.getWriter()
  w.write(enc)
  w.close()
  const buf = new Uint8Array(await new Response(cs.readable).arrayBuffer())
  return 'I1.' + D.toBase64Url(buf)
}

test('招待コードを読むと、作ったときの合い札と SDP (TCP の候補を除く) が戻る', async () => {
  const code = await D.encodeCode('invite', ID, OFFER)
  const r = await D.decodeCode(code, 'invite')
  assert.equal(r.kind, 'invite')
  assert.equal(r.id, ID)
  assert.equal(r.sdp, D.slimSdp(OFFER))
  assert.doesNotMatch(r.sdp, / tcp /)
  assert.match(r.sdp, /^m=application /m, 'データチャネルの枠も残る')
})

test('招待コードは I1.、返事コードは R1. で始まり、URL の # の後ろにそのまま置ける文字だけを使う', async () => {
  const invite = await D.encodeCode('invite', ID, OFFER)
  const reply = await D.encodeCode('reply', ID, OFFER)
  assert.match(invite, /^I1\.[A-Za-z0-9_-]+$/)
  assert.match(reply, /^R1\.[A-Za-z0-9_-]+$/)
  assert.equal(encodeURIComponent(invite), invite)
})

test('画面共有の招待リンクは、LINE などで送れる長さ (4,000 字未満) に収まり、元の SDP より短い', async () => {
  const url = D.inviteUrl('https://yoheykondo.github.io/portfolio/utsushie/', await D.encodeCode('invite', ID, OFFER))
  assert.ok(url.length < 4000, `招待リンクが ${url.length} 字`)
  assert.ok(url.length < OFFER.length)
})

test('招待リンクは今のページのアドレスの # より後ろに入り、前の # の後ろは置き換わる', () => {
  assert.equal(D.inviteUrl('https://example.com/a/?q=1#old', 'I1.x'), 'https://example.com/a/?q=1#I1.x')
  assert.equal(D.inviteUrl('https://example.com/a/', 'I1.x'), 'https://example.com/a/#I1.x')
})

test('招待リンクごと貼っても、途中に改行や空白が入っていても読める', async () => {
  const code = await D.encodeCode('reply', ID, OFFER)
  const broken = code.slice(0, 50) + '\n ' + code.slice(50, 700) + '\r\n\t' + code.slice(700)
  assert.equal((await D.decodeCode(broken, 'reply')).id, ID)
  assert.equal((await D.decodeCode('https://example.com/utsushie/#' + code)).kind, 'reply')
  assert.equal((await D.decodeCode('返事コード：' + code + ' よろしく')).id, ID)
})

test('返事コードを待つところに招待リンクを貼ると、取り違えとして知らせる', async () => {
  const invite = await D.encodeCode('invite', ID, OFFER)
  await rejectsWith(D.decodeCode(invite, 'reply'), 'kind-mismatch')
  assert.match(D.codeMessage(new D.CodeError('kind-mismatch')), /招待リンク/)
})

test('空・途中で切れた・別の文字が混ざった・別の版のコードは、理由ごとに断る', async () => {
  const code = await D.encodeCode('reply', ID, OFFER)
  await rejectsWith(D.decodeCode('   ', 'reply'), 'empty')
  await rejectsWith(D.decodeCode(code.slice(0, code.length - 40), 'reply'), 'broken')
  await rejectsWith(D.decodeCode('R1.%%%%', 'reply'), 'broken')
  await rejectsWith(D.decodeCode('R1.', 'reply'), 'broken')
  await rejectsWith(D.decodeCode('こんにちは', 'reply'), 'broken')
  await rejectsWith(D.decodeCode(code.replace(/^R1/, 'R2'), 'reply'), 'version')
  await rejectsWith(D.decodeCode(code.replace(/^R1/, 'X1'), 'reply'), 'broken')
  for (const reason of ['empty', 'broken', 'version', 'too-large', 'id-mismatch', 'unknown']) {
    assert.ok(D.codeMessage(new D.CodeError(reason)).length > 10)
  }
})

test('解凍すると 64KB を超えるものは、展開しきる前に断る', async () => {
  await rejectsWith(D.decodeCode(await codeOf(ID + '\n' + 'v=0\r\nm=video '.padEnd(200000, 'a')), 'invite'), 'too-large')
})

test('映像の枠 (m=video) がない SDP や、合い札の形が違うものは、壊れたコードとして断る', async () => {
  await rejectsWith(D.decodeCode(await codeOf(ID + '\nv=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'), 'invite'), 'broken')
  await rejectsWith(D.decodeCode(await codeOf('BAD!!!\n' + OFFER), 'invite'), 'broken')
  await rejectsWith(D.decodeCode(await codeOf(ID + OFFER), 'invite'), 'broken')
})

test('合い札は小文字の英数字 6 字で、同じ乱数からは同じ合い札になる', () => {
  const bytes = new Uint8Array([0, 35, 36, 71, 200, 255])
  assert.equal(D.makeId(bytes), D.makeId(bytes))
  assert.match(D.makeId(bytes), /^[a-z0-9]{6}$/)
  assert.match(D.makeId(), /^[a-z0-9]{6}$/)
  assert.rejects(D.encodeCode('invite', 'ABC', OFFER), TypeError)
})

test('外から見た住所 (srflx) があればインターネット越し、端末の住所だけなら同じ Wi-Fi の中だけと判定する', () => {
  assert.deepEqual(D.countCandidates(D.slimSdp(OFFER)), { host: 4, srflx: 2, prflx: 0, relay: 0 })
  assert.equal(D.reachability(OFFER), 'internet')
  assert.equal(D.reachability(OFFER.replace(/^a=candidate:.*typ srflx.*\r\n/gm, '')), 'local-only')
  assert.equal(D.reachability('v=0\r\nm=video 9 x\r\n'), 'none')
})

test('確認コードは 2 人の指紋の順番によらず同じ 8 桁になり、指紋が違えば変わる', async () => {
  const a = D.fingerprintOf(OFFER)
  const b = 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99'
  assert.match(a, /^1A:2B/)
  const ab = await D.safetyCode(a, b)
  assert.match(ab, /^\d{4} \d{4}$/)
  assert.equal(await D.safetyCode(b, a), ab)
  assert.equal(await D.safetyCode(a.toLowerCase(), b), ab)
  assert.notEqual(await D.safetyCode(a, b.replace(/^AA/, 'AB')), ab)
  assert.equal(await D.safetyCode('', b), '')
})

test('合図は決まった種類だけを作り、届いた合図は形が違えば無視する', () => {
  assert.deepEqual(D.readSignal(D.makeSignal('live', { surface: 'browser', audio: true })), { type: 'live', surface: 'browser', audio: true })
  assert.deepEqual(D.readSignal(D.makeSignal('live', { surface: 'xxx' })), { type: 'live', surface: '', audio: false })
  assert.deepEqual(D.readSignal(D.makeSignal('paused')), { type: 'paused' })
  assert.deepEqual(D.readSignal(D.makeSignal('bye')), { type: 'bye' })
  assert.throws(() => D.makeSignal('hack'), TypeError)
  for (const bad of ['', 'null', '[]', '"live"', '{"t":"run"}', '{', 42, null, undefined, '{"t":"live"}'.padEnd(600, ' ')]) {
    assert.equal(D.readSignal(bad), null, `無視するはず: ${String(bad).slice(0, 20)}`)
  }
  assert.deepEqual(D.readSignal('{"t":"live","surface":"monitor","audio":"yes"}'), { type: 'live', surface: 'monitor', audio: false })
})

test('見る側に出す言葉は、相手の状態ごとに変わる', () => {
  assert.match(D.remoteShareMessage(null).text, /待って/)
  assert.match(D.remoteShareMessage({ type: 'live', surface: 'browser', audio: false }).text, /タブ/)
  assert.match(D.remoteShareMessage({ type: 'live', surface: 'monitor', audio: true }).text, /画面全体.*音つき/)
  assert.equal(D.remoteShareMessage({ type: 'paused' }).tone, 'warn')
  assert.match(D.remoteShareMessage({ type: 'stopped' }).text, /選び直す/)
  assert.equal(D.remoteShareMessage({ type: 'bye' }).tone, 'end')
})

test('画面の送り出しは、安全な接続で getDisplayMedia を持つブラウザだけで使えると判定する', () => {
  const md = { getDisplayMedia() {} }
  assert.equal(D.shareSupport({ isSecureContext: true, mediaDevices: md }), 'ok')
  assert.equal(D.shareSupport({ isSecureContext: true, mediaDevices: {} }), 'no-api')
  assert.equal(D.shareSupport({ isSecureContext: true }), 'no-api')
  assert.equal(D.shareSupport({ isSecureContext: false, mediaDevices: md }), 'insecure')
  assert.equal(D.shareSupport(), 'no-api')
})

test('画面共有の失敗は、理由ごとの案内になり、送り出せない端末ではスマートフォンの案内になる', () => {
  assert.match(D.shareErrorText(null, 'no-api'), /Android/)
  assert.match(D.shareErrorText(null, 'insecure'), /https/)
  assert.match(D.shareErrorText({ name: 'NotAllowedError' }, 'ok'), /キャンセル/)
  assert.match(D.shareErrorText({ name: 'InvalidStateError' }, 'ok'), /もう一度/)
  assert.match(D.shareErrorText({ name: 'NotReadableError' }, 'ok'), /読み取れません/)
  assert.match(D.shareErrorText({ name: 'WeirdError' }, 'ok'), /WeirdError/)
  assert.match(D.shareErrorText(undefined, undefined), /エラー/)
})

test('共有するものの名前と大きさを、画面の言葉にする', () => {
  assert.equal(D.surfaceLabel('monitor'), '画面全体')
  assert.equal(D.surfaceLabel('window'), 'ウィンドウ')
  assert.equal(D.surfaceLabel('browser'), 'タブ')
  assert.equal(D.surfaceLabel(undefined), '画面')
  assert.equal(D.sizeLabel(1920, 1080), '1920×1080')
  assert.equal(D.sizeLabel(0, 1080), '')
  assert.equal(D.sizeLabel(undefined, undefined), '')
})

test('接続の状態は、見せる側と見る側で合う言葉になる', () => {
  assert.match(D.connectionMessage('connected', 'host').text, /映って/)
  assert.equal(D.connectionMessage('connected', 'guest').text, 'つながりました')
  assert.equal(D.connectionMessage('failed', 'guest').tone, 'bad')
  assert.equal(D.connectionMessage('disconnected', 'host').tone, 'warn')
  assert.equal(D.connectionMessage('checking', 'host').tone, 'wait')
})

test('音を選ばなかったとき・選んだ画面に音がないときは、見せる側に理由と選び方を出す', () => {
  assert.equal(D.audioCheck(true, true, 'browser'), null)
  assert.match(D.audioCheck(false, false, 'browser').text, /「音も送る」/)
  assert.match(D.audioCheck(true, false, 'browser').text, /タブの音声も共有する/)
  assert.match(D.audioCheck(true, false, 'window').text, /ウィンドウ/)
  assert.match(D.audioCheck(true, false, 'monitor').text, /Windows.*システムの音声/)
  assert.match(D.audioCheck(true, false, '').text, /Chrome と Edge/)
  for (const s of ['browser', 'window', 'monitor', '']) assert.equal(D.audioCheck(true, false, s).tone, 'warn')
})

test('見る側には、相手が音を送っていないことも伝える', () => {
  assert.match(D.remoteShareMessage({ type: 'live', surface: 'browser', audio: false }).text, /音は送られていません/)
  assert.doesNotMatch(D.remoteShareMessage({ type: 'live', surface: 'browser', audio: true }).text, /送られていません/)
})

test('音の共有に対応しないブラウザが断ったときは、チェックを外してやり直す案内になる', () => {
  assert.match(D.shareErrorText({ name: 'TypeError' }, 'ok', true), /チェックを外した/)
  assert.doesNotMatch(D.shareErrorText({ name: 'TypeError' }, 'ok', false), /チェック/)
})
