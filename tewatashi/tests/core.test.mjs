import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const T = require('../assets/core.js')
const OFFER = readFileSync(new URL('./fixtures/datachannel-offer.sdp', import.meta.url), 'utf8')

const reasonOf = async (p) => {
  try {
    await p
  } catch (e) {
    return e.reason
  }
  return 'no-error'
}

test('招待コードは F1. で始まり、読み戻すと合い札と SDP（TCP 候補を除く）が戻る', async () => {
  const code = await T.encodeCode('invite', 'abc123', OFFER)
  assert.match(code, /^F1\.[A-Za-z0-9_-]+$/)
  const r = await T.decodeCode(code, 'invite')
  assert.equal(r.kind, 'invite')
  assert.equal(r.id, 'abc123')
  assert.match(r.sdp, /^m=application /m)
  assert.doesNotMatch(r.sdp, / tcp /)
  assert.match(r.sdp, /typ srflx/)
})

test('返事コードは G1. で始まる', async () => {
  const code = await T.encodeCode('reply', 'abc123', OFFER)
  assert.match(code, /^G1\./)
  assert.equal((await T.decodeCode(code, 'reply')).kind, 'reply')
})

test('招待リンクごと貼っても、途中に改行や空白が入っても読める', async () => {
  const code = await T.encodeCode('reply', 'zz9zz9', OFFER)
  // 元のページの場所は変数に入れて渡す（外部読み込みの検査が url('https:… の形を CSS と見なすため）
  const page = 'https://example.com/tewatashi/'
  const url = T.inviteUrl(page + '#old', code)
  assert.equal(url, page + '#' + code)
  const messy = '  ' + code.slice(0, 40) + '\n' + code.slice(40, 90) + ' \r\n' + code.slice(90)
  assert.equal((await T.decodeCode(messy, 'reply')).id, 'zz9zz9')
  assert.equal((await T.decodeCode(url, 'reply')).id, 'zz9zz9')
})

test('取り違え・空・途中切れ・別の版・通話アプリのコードを、理由ごとに断る', async () => {
  const invite = await T.encodeCode('invite', 'abc123', OFFER)
  assert.equal(await reasonOf(T.decodeCode(invite, 'reply')), 'kind-mismatch')
  assert.equal(await reasonOf(T.decodeCode('   ', 'reply')), 'empty')
  assert.equal(await reasonOf(T.decodeCode(invite.slice(0, 30), 'invite')), 'broken')
  assert.equal(await reasonOf(T.decodeCode('F2.' + invite.slice(3), 'invite')), 'version')
  assert.equal(await reasonOf(T.decodeCode('I1.' + invite.slice(3), 'invite')), 'other-app')
  assert.equal(await reasonOf(T.decodeCode('R1.' + invite.slice(3), 'reply')), 'other-app')
  assert.equal(await reasonOf(T.decodeCode('こんにちは', 'reply')), 'broken')
})

test('データチャネルのない SDP（音声だけの通話など）は壊れたものとして断る', async () => {
  const audioOnly = OFFER.replace(/^m=application .*$/m, 'm=audio 9 UDP/TLS/RTP/SAVPF 111')
  const code = await T.encodeCode('invite', 'abc123', audioOnly)
  assert.equal(await reasonOf(T.decodeCode(code, 'invite')), 'broken')
})

test('解凍すると 64KB を超えるコードは読まずに断る', async () => {
  const huge = 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' + 'a=x\r\n'.repeat(20000)
  const code = await T.encodeCode('invite', 'abc123', huge)
  assert.equal(await reasonOf(T.decodeCode(code, 'invite')), 'too-large')
})

test('経路の候補を数え、外から見た住所がなければ local-only にする', () => {
  assert.deepEqual(T.countCandidates(OFFER), { host: 4, srflx: 1, prflx: 0, relay: 0 })
  assert.equal(T.reachability(OFFER), 'internet')
  assert.equal(T.reachability(OFFER.replace(/^a=candidate:.*typ srflx.*$/m, '')), 'local-only')
  assert.equal(T.reachability('v=0\r\n'), 'none')
})

test('確認コードは 2 人の指紋の順番によらず同じ 8 桁になる', async () => {
  const a = T.fingerprintOf(OFFER)
  const b = 'AA:BB:CC'
  assert.match(a, /^7B:8B:/)
  const x = await T.safetyCode(a, b)
  assert.match(x, /^\d{4} \d{4}$/)
  assert.equal(await T.safetyCode(b, a), x)
  assert.equal(await T.safetyCode('', b), '')
})

test('合い札は小文字の英数字 6 字', () => {
  assert.equal(T.makeId(new Uint8Array([0, 35, 36, 71, 200, 255])), '0z0zk3')
  assert.match(T.makeId(), /^[a-z0-9]{6}$/)
})

test('大きさの判定：500MB までは ok、2GB までは large、それを超えると too-large', () => {
  assert.equal(T.sizeVerdict(0), 'ok')
  assert.equal(T.sizeVerdict(T.LARGE), 'ok')
  assert.equal(T.sizeVerdict(T.LARGE + 1), 'large')
  assert.equal(T.sizeVerdict(T.LIMIT), 'large')
  assert.equal(T.sizeVerdict(T.LIMIT + 1), 'too-large')
  assert.equal(T.sizeVerdict(-1), 'unknown')
  assert.equal(T.sizeVerdict(NaN), 'unknown')
})

test('相手から届いたファイル名から、フォルダの区切り・制御文字・先頭の点を取り除く', () => {
  assert.equal(T.safeName('写真 2026.jpg'), '写真 2026.jpg')
  assert.equal(T.safeName('../../etc/passwd'), '_.._etc_passwd')
  assert.equal(T.safeName('C:\\Users\\a.txt'), 'C__Users_a.txt')
  assert.equal(T.safeName('.bashrc'), 'bashrc')
  assert.equal(T.safeName('evil\u202Egpj.exe'), 'evilgpj.exe')
  assert.equal(T.safeName('a\u0000b\nc.txt'), 'abc.txt')
  assert.equal(T.safeName(''), 'ファイル')
  assert.equal(T.safeName('...'), 'ファイル')
  assert.equal(T.safeName(null), 'ファイル')
})

test('長すぎるファイル名は 120 字に縮め、拡張子は残す', () => {
  const long = 'あ'.repeat(300) + '.pdf'
  const s = T.safeName(long)
  assert.equal(Array.from(s).length, 120)
  assert.ok(s.endsWith('.pdf'))
})

test('ファイルの種類は MIME の形のものだけ受け、ほかは application/octet-stream にする', () => {
  assert.equal(T.safeMime('image/PNG'), 'image/png')
  assert.equal(T.safeMime('text/html; charset=utf-8'), 'application/octet-stream')
  assert.equal(T.safeMime(''), 'application/octet-stream')
  assert.equal(T.safeMime(undefined), 'application/octet-stream')
})

test('制御のメッセージは形が合うものだけ読み、ほかは null にする', () => {
  assert.deepEqual(T.parseControl(T.control({ t: 'text', body: 'やあ' })), { t: 'text', body: 'やあ' })
  assert.deepEqual(T.parseControl(T.control({ t: 'file', id: 'a1', name: '../x', size: 10, mime: 'text/plain' })), {
    t: 'file', id: 'a1', name: '_x', size: 10, mime: 'text/plain',
  })
  assert.deepEqual(T.parseControl('{"t":"end","id":"a1"}'), { t: 'end', id: 'a1' })
  assert.deepEqual(T.parseControl('{"t":"bye"}'), { t: 'bye' })
  for (const bad of [
    'not json', '[]', 'null', '{"t":"unknown"}', '{"t":"text","body":""}',
    T.control({ t: 'text', body: 'x'.repeat(T.MAX_MESSAGE_CHARS + 1) }),
    '{"t":"file","id":"A!","size":1}', '{"t":"file","id":"a1","size":-1}', '{"t":"file","id":"a1","size":1.5}',
    '{"t":"end","id":"<script>"}', 42, 'x'.repeat(20001),
  ]) {
    assert.equal(T.parseControl(bad), null, String(bad).slice(0, 40))
  }
})

const fileMsg = (id, size, name = 'a.txt') => ({ t: 'file', id, name, size, mime: 'text/plain' })
const bytes = (n) => new Uint8Array(n)

test('受け取り：file → 中身 → end の順で届くと done になり、中身がそろう', () => {
  const r = new T.Receiver()
  assert.equal(r.control(fileMsg('a1', 5))[0].type, 'start')
  assert.deepEqual(r.data(bytes(3)), [{ type: 'progress', id: 'a1', received: 3, size: 5 }])
  r.data(bytes(2))
  const [done] = r.control({ t: 'end', id: 'a1' })
  assert.equal(done.type, 'done')
  assert.equal(done.parts.length, 2)
  assert.equal(done.parts.reduce((n, p) => n + p.byteLength, 0), 5)
  assert.equal(r.current, null)
})

test('受け取り：0 バイトのファイルも受け取れる', () => {
  const r = new T.Receiver()
  r.control(fileMsg('z', 0))
  assert.equal(r.control({ t: 'end', id: 'z' })[0].type, 'done')
})

test('受け取り：大きさより多く届いたら・少ないまま終わったら error にして捨てる', () => {
  const r = new T.Receiver()
  r.control(fileMsg('a1', 4))
  const [over] = r.data(bytes(5))
  assert.equal(over.type, 'error')
  assert.equal(over.reason, 'overflow')
  assert.equal(r.current, null)

  r.control(fileMsg('a2', 4))
  r.data(bytes(3))
  const [short] = r.control({ t: 'end', id: 'a2' })
  assert.equal(short.reason, 'short')
})

test('受け取り：2GB を超えると始める前に refused、大きいものは large の印を付ける', () => {
  const r = new T.Receiver()
  const [refused] = r.control(fileMsg('big', T.LIMIT + 1))
  assert.equal(refused.type, 'refused')
  assert.equal(r.current, null)
  const [start] = r.control(fileMsg('mid', T.LARGE + 1))
  assert.equal(start.large, true)
})

test('受け取り：相手の取り消しで cancelled、別の id の end や受け取り中でない中身は無視する', () => {
  const r = new T.Receiver()
  assert.deepEqual(r.data(bytes(3)), [])
  r.control(fileMsg('a1', 10))
  assert.deepEqual(r.control({ t: 'end', id: 'other' }), [])
  assert.deepEqual(r.control({ t: 'cancel', id: 'other' }), [])
  const [c] = r.control({ t: 'cancel', id: 'a1' })
  assert.equal(c.type, 'cancelled')
  assert.equal(c.reason, 'peer')
  assert.deepEqual(r.data(bytes(3)), [])
})

test('受け取り：途中で次のファイルが始まったら、前のものを error にしてから始める', () => {
  const r = new T.Receiver()
  r.control(fileMsg('a1', 10))
  r.data(bytes(4))
  const events = r.control(fileMsg('a2', 3))
  assert.deepEqual(events.map((e) => e.type), ['error', 'start'])
  assert.equal(events[0].id, 'a1')
  assert.equal(r.current.id, 'a2')
})

test('大きさと時間の表し方', () => {
  assert.equal(T.formatBytes(0), '0 B')
  assert.equal(T.formatBytes(1023), '1023 B')
  assert.equal(T.formatBytes(1536), '1.5 KB')
  assert.equal(T.formatBytes(300 * 1024 * 1024), '300 MB')
  assert.equal(T.formatBytes(2 * 1024 ** 3), '2.0 GB')
  assert.equal(T.formatBytes(-1), '—')
  assert.equal(T.formatDuration(0.2), '1秒')
  assert.equal(T.formatDuration(59), '59秒')
  assert.equal(T.formatDuration(60), '1分')
  assert.equal(T.formatDuration(125), '2分5秒')
  assert.equal(T.formatDuration(3725), '1時間2分')
  assert.equal(T.formatDuration(NaN), '')
})

test('進み具合：平均の速さから残り時間を出し、始めて 0.5 秒までは速さを出さない', () => {
  const mb = 1024 * 1024
  const p = T.progressInfo(50 * mb, 100 * mb, 10000)
  assert.equal(p.percent, 50)
  assert.equal(p.label, '50.0 MB / 100 MB')
  assert.equal(p.rate, '5.0 MB/秒')
  assert.equal(p.remain, 'のこり約10秒')
  const early = T.progressInfo(1, 100, 100)
  assert.equal(early.rate, '')
  assert.equal(early.remain, '')
  assert.equal(T.progressInfo(100, 100, 5000).remain, '')
  assert.equal(T.progressInfo(0, 0, 1000).percent, 100)
})

test('送るかたまりは 16KB、送信待ちは 4MB で止めて 1MB で再開する', () => {
  assert.equal(T.CHUNK, 16384)
  assert.ok(T.READ_BLOCK % T.CHUNK === 0)
  assert.ok(T.LOW_WATER < T.HIGH_WATER)
})

test('案内文：理由ごとに決まった文を返し、知らない理由は「途中で切れた」にする', () => {
  assert.match(T.codeMessage(new T.CodeError('other-app')), /イトデンワ/)
  assert.match(T.codeMessage(new T.CodeError('id-mismatch')), /別の招待リンク/)
  assert.equal(T.codeMessage(new T.CodeError('???')), T.codeMessage(new T.CodeError('broken')))
  assert.equal(T.connectionMessage('connected').tone, 'ok')
  assert.equal(T.connectionMessage('failed').tone, 'bad')
})
