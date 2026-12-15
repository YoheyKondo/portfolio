// イトデンワの処理 (assets/core.js) のテスト。node --test ito-denwa/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const D = require('../assets/core.js')

// Chrome が音声と映像を 1 本ずつ送るときの offer に近い形 (IP アドレスは文書用の 203.0.113.0/24)
const OFFER = readFileSync(new URL('./fixtures/chrome-offer.sdp', import.meta.url), 'utf8').trim().split('\n').join('\r\n') + '\r\n'
const ID = 'k3x9a0'

async function rejectsWith(promise, reason) {
  await assert.rejects(promise, (e) => e instanceof D.CodeError && e.reason === reason)
}

test('招待コードを読むと、作ったときの合い札と SDP (TCP の候補を除く) が戻る', async () => {
  const code = await D.encodeCode('invite', ID, OFFER)
  const r = await D.decodeCode(code, 'invite')
  assert.equal(r.kind, 'invite')
  assert.equal(r.id, ID)
  assert.equal(r.sdp, D.slimSdp(OFFER))
  assert.match(r.sdp, /^v=0\r\n/)
  assert.doesNotMatch(r.sdp, / tcp /)
  assert.equal(D.countCandidates(r.sdp).srflx, 2)
})

test('招待コードは I1.、返事コードは R1. で始まり、URL の # の後ろにそのまま置ける文字だけを使う', async () => {
  const invite = await D.encodeCode('invite', ID, OFFER)
  const reply = await D.encodeCode('reply', ID, OFFER)
  assert.match(invite, /^I1\.[A-Za-z0-9_-]+$/)
  assert.match(reply, /^R1\.[A-Za-z0-9_-]+$/)
  assert.equal(encodeURIComponent(invite), invite)
})

test('音声と映像の招待リンクは、LINE などで送れる長さ (4,000 字未満) に収まる', async () => {
  const url = D.inviteUrl('https://yoheykondo.github.io/portfolio/ito-denwa/', await D.encodeCode('invite', ID, OFFER))
  assert.ok(url.length < 4000, `招待リンクが ${url.length} 字`)
  assert.ok(url.length < OFFER.length, '圧縮して元の SDP より短くなる')
})

test('招待リンクは今のページのアドレスの # より後ろに入り、前の # の後ろは置き換わる', () => {
  assert.equal(D.inviteUrl('https://example.com/a/?q=1#old', 'I1.x'), 'https://example.com/a/?q=1#I1.x')
  assert.equal(D.inviteUrl('https://example.com/a/', 'I1.x'), 'https://example.com/a/#I1.x')
})

test('招待リンクごと貼っても、途中に改行や空白が入っていても読める', async () => {
  const code = await D.encodeCode('reply', ID, OFFER)
  const broken = code.slice(0, 50) + '\n ' + code.slice(50, 900) + '\r\n\t' + code.slice(900)
  assert.equal((await D.decodeCode(broken, 'reply')).id, ID)
  assert.equal((await D.decodeCode('https://example.com/ito-denwa/#' + code)).kind, 'reply')
  assert.equal((await D.decodeCode('返事コード：' + code + ' よろしく')).id, ID)
})

test('返事コードを待つところに招待リンクを貼ると、取り違えとして知らせる', async () => {
  const invite = await D.encodeCode('invite', ID, OFFER)
  await rejectsWith(D.decodeCode(invite, 'reply'), 'kind-mismatch')
  assert.match(D.codeMessage(new D.CodeError('kind-mismatch')), /招待リンク/)
})

test('途中で切れたコード・別の文字が混ざったコード・空の入力は、それぞれの理由で断る', async () => {
  const code = await D.encodeCode('reply', ID, OFFER)
  await rejectsWith(D.decodeCode(code.slice(0, Math.floor(code.length / 2)), 'reply'), 'broken')
  await rejectsWith(D.decodeCode(code.slice(0, 3) + 'AAAA' + code.slice(7), 'reply'), 'broken')
  await rejectsWith(D.decodeCode('R1.' + D.toBase64Url(new TextEncoder().encode('ただの文字')), 'reply'), 'broken')
  await rejectsWith(D.decodeCode('R1.', 'reply'), 'broken')
  await rejectsWith(D.decodeCode('こんにちは', 'reply'), 'broken')
  await rejectsWith(D.decodeCode('   ', 'reply'), 'empty')
  await rejectsWith(D.decodeCode(code.replace(/^R1/, 'R2'), 'reply'), 'version')
  await rejectsWith(D.decodeCode(code.replace(/^R1/, 'X1'), 'reply'), 'broken')
})

test('SDP でない中身 (合い札や v=0 の行がない) は、解凍できても断る', async () => {
  const pack = async (text) => {
    const cs = new CompressionStream('deflate-raw')
    const w = cs.writable.getWriter()
    w.write(new TextEncoder().encode(text)); w.close()
    return 'R1.' + D.toBase64Url(new Uint8Array(await new Response(cs.readable).arrayBuffer()))
  }
  await rejectsWith(D.decodeCode(await pack('no-id-line'), 'reply'), 'broken')
  await rejectsWith(D.decodeCode(await pack(ID + '\nhello'), 'reply'), 'broken')
  await rejectsWith(D.decodeCode(await pack('ABC\n' + OFFER), 'reply'), 'broken')
})

test('解凍すると極端に大きくなるコードは、全部を展開する前に断る', async () => {
  const cs = new CompressionStream('deflate-raw')
  const w = cs.writable.getWriter()
  w.write(new TextEncoder().encode(ID + '\nv=0\r\nm=audio ' + 'a'.repeat(D.MAX_TEXT * 4))); w.close()
  const bomb = 'R1.' + D.toBase64Url(new Uint8Array(await new Response(cs.readable).arrayBuffer()))
  assert.ok(bomb.length < 2000)
  await rejectsWith(D.decodeCode(bomb, 'reply'), 'too-large')
})

test('encodeCode は種類と合い札の形が違うと作らない', async () => {
  await assert.rejects(D.encodeCode('other', ID, OFFER), TypeError)
  await assert.rejects(D.encodeCode('invite', 'ABC', OFFER), TypeError)
})

test('合い札は小文字の英数字 6 字になる', () => {
  assert.equal(D.makeId(new Uint8Array([0, 35, 36, 255, 10, 71])), '0z03az')
  for (let i = 0; i < 20; i++) assert.match(D.makeId(), /^[a-z0-9]{6}$/)
})

test('slimSdp は TCP の経路候補だけを落とし、ほかの行は順番ごと残す', () => {
  const slim = D.slimSdp(OFFER)
  const before = OFFER.split('\r\n')
  const after = slim.split('\r\n')
  assert.equal(before.length - after.length, 4)
  assert.deepEqual(after, before.filter((l) => !(l.startsWith('a=candidate:') && l.includes(' tcp '))))
})

test('外から見た住所 (srflx) があればインターネット越し、host だけなら同じネットワークの中だけと判定する', () => {
  assert.equal(D.reachability(OFFER), 'internet')
  const hostOnly = OFFER.split('\r\n').filter((l) => !/typ srflx/.test(l)).join('\r\n')
  assert.equal(D.reachability(hostOnly), 'local-only')
  const none = OFFER.split('\r\n').filter((l) => !l.startsWith('a=candidate:')).join('\r\n')
  assert.equal(D.reachability(none), 'none')
  assert.deepEqual(D.countCandidates(OFFER), { host: 8, srflx: 2, prflx: 0, relay: 0 })
})

test('暗号鍵の指紋 (sha-256) を SDP から取り出す', () => {
  assert.match(D.fingerprintOf(OFFER), /^6B:8B:5D:EA(:[0-9A-F]{2}){28}$/)
  assert.equal(D.fingerprintOf('v=0\r\n'), '')
})

test('確認コードは 2 人のどちらの側で計算しても同じ 4 桁 + 4 桁になり、指紋が変わると変わる', async () => {
  const a = '6B:8B:5D:EA:59:04'
  const b = '01:02:03:04:05:06'
  const fromHost = await D.safetyCode(a, b)
  const fromGuest = await D.safetyCode(b, a.toLowerCase())
  assert.match(fromHost, /^\d{4} \d{4}$/)
  assert.equal(fromHost, fromGuest)
  assert.notEqual(await D.safetyCode(a, '01:02:03:04:05:07'), fromHost)
  assert.equal(await D.safetyCode('', b), '')
})

test('接続の状態ごとに、通話中の画面に出す言葉と色の種類が決まっている', () => {
  assert.deepEqual(D.connectionMessage('connected'), { tone: 'ok', text: 'つながりました' })
  assert.equal(D.connectionMessage('connecting').tone, 'wait')
  assert.equal(D.connectionMessage('disconnected').tone, 'warn')
  assert.equal(D.connectionMessage('failed').tone, 'bad')
  assert.equal(D.connectionMessage('closed').tone, 'end')
  assert.equal(D.connectionMessage('unknown').text, '')
})

test('理由の分からないエラーには、コードを貼り直す案内を出す', () => {
  assert.equal(D.codeMessage(new Error('x')), D.codeMessage(new D.CodeError('broken')))
  assert.match(D.codeMessage(new D.CodeError('id-mismatch')), /別の招待リンク/)
})

test('STUN の送り先は 1 つで、TURN (中継) は使わない', () => {
  assert.equal(D.ICE_SERVERS.length, 1)
  for (const s of D.ICE_SERVERS) assert.match(String(s.urls), /^stun:/)
})
