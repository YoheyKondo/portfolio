// 招待リンクと返事コード、対局中のメッセージ (assets/link.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const L = createRequire(import.meta.url)('../assets/link.js')

const SDP = [
  'v=0',
  'o=- 1 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=candidate:1 1 udp 2122260223 192.168.1.5 50000 typ host',
  'a=candidate:2 1 tcp 1518280447 192.168.1.5 9 typ host tcptype active',
  'a=candidate:3 1 udp 1686052607 203.0.113.7 50001 typ srflx raddr 192.168.1.5 rport 50000',
  'a=sctp-port:5000',
  '',
].join('\r\n')
const INVITE = { id: 'abc123', name: 'ようへい', main: 600, byo: 30, hostSide: 0, resume: '' }

const reason = (reasonName) => (e) => e instanceof L.CodeError && e.reason === reasonName

test('招待リンクを作って読み戻すと、対局の設定と SDP が戻る（TCP の候補は落とす）', async () => {
  const code = await L.encodeCode('invite', INVITE, SDP)
  assert.match(code, /^IS1\.[A-Za-z0-9_-]+$/)
  const url = L.inviteUrl('https://example.com/futari-shogi/?x=1#old', code)
  assert.equal(url, 'https://example.com/futari-shogi/?x=1#' + code)
  const r = await L.decodeCode(url, 'invite')
  assert.equal(r.kind, 'invite')
  assert.deepEqual(r.header, INVITE)
  assert.ok(r.sdp.includes('typ srflx'))
  assert.ok(!r.sdp.includes(' tcp '))
})

test('LINE などで改行や空白が入っても読める', async () => {
  const code = await L.encodeCode('reply', { id: 'abc123', name: 'はるか' }, SDP)
  const broken = code.slice(0, 20) + '\n ' + code.slice(20, 40) + '  ' + code.slice(40)
  const r = await L.decodeCode(broken, 'reply')
  assert.deepEqual(r.header, { id: 'abc123', name: 'はるか' })
})

test('取り違え・切れたコード・イトデンワのコードを見分ける', async () => {
  const invite = await L.encodeCode('invite', INVITE, SDP)
  await assert.rejects(L.decodeCode(invite, 'reply'), reason('kind-mismatch'))
  await assert.rejects(L.decodeCode('', 'reply'), reason('empty'))
  await assert.rejects(L.decodeCode(invite.slice(0, 30), 'invite'), reason('broken'))
  await assert.rejects(L.decodeCode('I2.' + invite.slice(4), 'invite'), reason('other-app'))
  await assert.rejects(L.decodeCode('IS9.' + invite.slice(4), 'invite'), reason('version'))
})

test('招待の中身の形が違うものは作らず、読まない', async () => {
  await assert.rejects(L.encodeCode('invite', Object.assign({}, INVITE, { main: 123 }), SDP), TypeError)
  await assert.rejects(L.encodeCode('invite', Object.assign({}, INVITE, { hostSide: 2 }), SDP), TypeError)
  await assert.rejects(L.encodeCode('invite', Object.assign({}, INVITE, { id: 'x' }), SDP), TypeError)
  // データの通り道（m=application）のない SDP は受けない
  const noData = await L.encodeCode('invite', INVITE, SDP.replace('m=application', 'm=audio'))
  await assert.rejects(L.decodeCode(noData, 'invite'), reason('broken'))
})

test('名前は制御文字を除き、16 字に切る', () => {
  assert.equal(L.cleanName('  よう\u0000へい\u202e '), 'ようへい')
  assert.equal(L.cleanName('あ'.repeat(30)), 'あ'.repeat(16))
  assert.equal(L.cleanName(5), '')
})

test('外からの候補がなければ、同じ Wi-Fi の中だけと見なす', () => {
  assert.equal(L.reachability(SDP), 'internet')
  assert.equal(L.reachability(SDP.replace(/^a=candidate:3.*\r\n/m, '')), 'local-only')
  assert.equal(L.reachability('v=0'), 'none')
})

test('合い札は 6 文字の英数字', () => {
  assert.match(L.makeId(), /^[a-z0-9]{6}$/)
  assert.equal(L.makeId(new Uint8Array([0, 1, 35, 36, 71, 255])), '01z0z3')
})

test('対局中のメッセージ：決まった形だけを通す', () => {
  assert.deepEqual(L.cleanMessage('{"t":"move","usi":"7g7f","ply":0,"left":599000,"spent":1000,"x":1}'), { t: 'move', usi: '7g7f', ply: 0, left: 599000, spent: 1000 })
  assert.deepEqual(L.cleanMessage({ t: 'move', usi: 'P*5e', ply: 10, left: 0, spent: 0 }).usi, 'P*5e')
  assert.deepEqual(L.cleanMessage({ t: 'move', usi: '8h2b+', ply: 2, left: 0, spent: 0 }).usi, '8h2b+')
  for (const bad of [
    'x', '{}', null, { t: 'move', usi: '7g7f<', ply: 0, left: 0, spent: 0 }, { t: 'move', usi: '7g7f', ply: -1, left: 0, spent: 0 },
    { t: 'move', usi: '7g7f', ply: 0, left: 1.5, spent: 0 }, { t: 'undo-ask' }, { t: 'rematch-yes', game: 'nope' }, { t: 'hack' },
    { t: 'sync', game: 'abc123', moves: ['7g7f'], spent: [0], clocks: [[0, 0]] },
  ]) assert.equal(L.cleanMessage(bad), null, JSON.stringify(bad))
  assert.deepEqual(L.cleanMessage({ t: 'hello', game: 'abc123', ply: 3, name: 'は\u0007るか' }), { t: 'hello', game: 'abc123', ply: 3, name: 'はるか' })
  assert.deepEqual(L.cleanMessage({ t: 'sync', game: 'abc123', moves: ['7g7f'], spent: [0], clocks: [[1, 1], [0, 1]] }).clocks, [[1, 1], [0, 1]])
  assert.deepEqual(L.cleanMessage({ t: 'bye', extra: 1 }), { t: 'bye' })
})

test('持ち時間の言い方', () => {
  assert.equal(L.timeLabel(600, 30), '持ち時間10分・秒読み30秒')
  assert.equal(L.timeLabel(300, 0), '持ち時間5分・切れ負け')
  assert.equal(L.timeLabel(0, 10), '一手10秒')
  assert.equal(L.timeLabel(0, 0), '持ち時間なし')
})
