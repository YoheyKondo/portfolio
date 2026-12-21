// ミツトモシの 2 人で遊ぶときの部分 (assets/net.js) のテスト。npm test (node --test) で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const NL = require('../assets/net.js')
const SIM = require('../assets/sim.js')

// DataChannel だけを使う offer に近い形（IP アドレスは文書用の範囲）
const SDP = [
  'v=0', 'o=- 4611731400430051336 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'a=msid-semantic: WMS',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
  'a=candidate:1 1 udp 2122260223 192.0.2.10 54400 typ host generation 0',
  'a=candidate:2 1 udp 1686052607 203.0.113.5 54400 typ srflx raddr 192.0.2.10 rport 54400 generation 0',
  'a=candidate:3 1 tcp 1518280447 192.0.2.10 9 typ host tcptype active generation 0',
  'a=ice-ufrag:abcd', 'a=ice-pwd:abcdefghijklmnopqrstuvwx',
  'a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF',
  'a=setup:actpass', 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', '',
].join('\r\n')

test('招待コードと返事コードは、合い札と SDP を保ったまま読み戻せ、TCP の経路候補は落ちる', async () => {
  const id = NL.makeId(new Uint8Array([1, 2, 3, 40, 50, 60]))
  assert.match(id, /^[a-z0-9]{6}$/)
  const code = await NL.encodeCode('invite', id, SDP)
  assert.match(code, /^IT2\./)
  const page = 'https://example.com/portfolio/mitsu-tomoshi/?x=1#old'
  const url = NL.inviteUrl(page, code)
  const r = await NL.decodeCode(url, 'invite')
  assert.equal(r.kind, 'invite')
  assert.equal(r.id, id)
  assert.ok(r.sdp.includes('typ srflx'))
  assert.ok(!/ tcp /.test(r.sdp))
  const reply = await NL.encodeCode('reply', id, SDP)
  // LINE などで途中に改行が入っても読める
  const broken = reply.slice(0, 20) + '\n ' + reply.slice(20)
  assert.equal((await NL.decodeCode(broken, 'reply')).id, id)
})

test('貼り間違い・壊れたコード・ほかのアプリのコードは、理由ごとに断る', async () => {
  const code = await NL.encodeCode('invite', 'abc123', SDP)
  const reason = async (input, expected) => {
    try { await NL.decodeCode(input, expected); return 'ok' } catch (e) { return e.reason }
  }
  assert.equal(await reason('', 'reply'), 'empty')
  assert.equal(await reason(code, 'reply'), 'kind-mismatch')
  assert.equal(await reason(code.slice(0, code.length - 12), 'invite'), 'broken')
  assert.equal(await reason('IS1.' + code.split('.')[1], 'invite'), 'other-app')
  assert.equal(await reason('I1.' + code.split('.')[1], 'invite'), 'other-app')
  assert.equal(await reason('IT9.' + code.split('.')[1], 'invite'), 'version')
  assert.equal(await reason('こんにちは', 'invite'), 'broken')
  assert.match(NL.codeMessage({ reason: 'kind-mismatch' }), /返事コード/)
})

test('外から見た住所の候補がなければ、同じ Wi-Fi の中だけと判断する', () => {
  assert.equal(NL.reachability(SDP), 'internet')
  assert.equal(NL.reachability(SDP.replace(/a=candidate:2.*\r\n/, '')), 'local-only')
  assert.equal(NL.reachability('v=0'), 'none')
})

test('ゲストの入力は範囲に収め、形の違う物は捨てる', () => {
  assert.deepEqual(NL.cleanMessage({ t: 'in', mx: 3, my: -0.5, atk: true, menu: 'yes' }), { t: 'in', mx: 1, my: -0.5, atk: true, dash: false, menu: false })
  assert.equal(NL.cleanMessage({ t: 'in', mx: 'x', my: 0 }), null)
  assert.equal(NL.cleanMessage({ t: 'in', mx: NaN, my: 0 }), null)
  assert.equal(NL.cleanMessage('{broken'), null)
  assert.equal(NL.cleanMessage({ t: 'hack' }), null)
  assert.equal(NL.cleanMessage('x'.repeat(70000)), null)
  // 2 人のときは交代がないので、アイテムだけを受け付ける
  assert.deepEqual(NL.cleanMessage({ t: 'act', k: 'item', item: 'herb' }), { t: 'act', k: 'item', item: 'herb' })
  assert.equal(NL.cleanMessage({ t: 'act', k: 'swap', hero: 'ken' }), null)
  assert.equal(NL.cleanMessage({ t: 'act', k: 'item', item: 'gold' }), null)
})

test('主人公選びのメッセージは、決まった主人公で、2 人が別々のときだけ受け付ける', () => {
  assert.deepEqual(NL.cleanMessage({ t: 'pick', hero: 'jutsu' }), { t: 'pick', hero: 'jutsu' })
  assert.deepEqual(NL.cleanMessage({ t: 'pick', hero: '' }), { t: 'pick', hero: '' })
  assert.equal(NL.cleanMessage({ t: 'pick', hero: 'boss' }), null)
  assert.deepEqual(NL.cleanMessage({ t: 'lobby', host: 'ken', guest: '' }), { t: 'lobby', host: 'ken', guest: '' })
  assert.deepEqual(NL.cleanMessage({ t: 'start', heroes: ['ken', 'yari'] }), { t: 'start', heroes: ['ken', 'yari'] })
  assert.equal(NL.cleanMessage({ t: 'start', heroes: ['ken', 'ken'] }), null)
  assert.equal(NL.cleanMessage({ t: 'start', heroes: ['ken'] }), null)
})

function coopSnapshot() {
  const s = SIM.newState({ seed: 3, heroes: ['ken', 'jutsu'] })
  for (let i = 0; i < 90; i++) SIM.step(s, [{ mx: 1, atk: i % 10 < 3 }, { my: -1, atk: i % 20 < 2 }])
  return { s, snap: JSON.parse(JSON.stringify(SIM.snapshot(s))) }
}

test('ホストから届いた様子は、描くのに要る値をそのまま受け取れる', () => {
  const { snap } = coopSnapshot()
  const m = NL.cleanMessage(JSON.stringify({ t: 'st', s: snap }))
  assert.ok(m, '正しい様子を捨てた')
  const got = m.s
  assert.equal(got.room, snap.room)
  assert.deepEqual(got.heroes, snap.heroes)
  assert.equal(got.players.length, 2)
  assert.deepEqual(got.players.map((p) => [p.hero, p.x, p.y]), snap.players.map((p) => [p.hero, p.x, p.y]))
  assert.equal(got.enemies.length, snap.enemies.length)
  assert.deepEqual(got.inv, snap.inv)
  assert.deepEqual(got.lit, snap.lit)
  // ゲストが開くリング型メニューも、届いた様子から作れる
  const entries = SIM.menuEntries(got, 1)
  assert.ok(entries.length >= 3)
  assert.ok(!entries.some((e) => e.k === 'swap'))
})

test('壊れた様子・ありえない値の様子は捨てる', () => {
  const { snap } = coopSnapshot()
  const bad = (patch) => NL.cleanSnapshot(Object.assign(JSON.parse(JSON.stringify(snap)), patch))
  assert.equal(bad({ room: 'nowhere' }), null)
  assert.equal(bad({ players: [snap.players[0]] }), null, '1 人だけの様子')
  assert.equal(bad({ players: [{ ...snap.players[0], hero: 'boss' }, snap.players[1]] }), null)
  assert.equal(bad({ enemies: new Array(41).fill(snap.enemies[0] || { id: 1, type: 'koke', x: 1, y: 1, hp: 1, maxHp: 1, dir: 'd', st: 'idle' }) }), null)
  assert.equal(bad({ heroes: { ...snap.heroes, ken: { lv: 99, xp: 0, hp: 1, mp: 0 } } }), null)
  assert.equal(bad({ heroes: { ...snap.heroes, ken: { lv: 1, xp: 0, hp: 999, mp: 0 } } }), null, '最大より多い体力')
  assert.equal(bad({ inv: { herb: 50, ether: 0 } }), null)
  assert.equal(bad({ fx: [{ id: 1, k: 'snd', x: 0, y: 0, v: 'alert(1)', t: 0 }] }), null)
  assert.equal(bad({ mode: 'win' }), null)
  // 長すぎる文は切る
  assert.equal(bad({ msg: 'あ'.repeat(200) }).msg.length, 60)
})

test('ゲストの入力を送り合う形で渡すと、ホストの進みで 2 人目が動く', () => {
  const s = SIM.newState({ seed: 8, heroes: ['ken', 'yari'] })
  s.enemies = []
  const before = s.players[1].x
  for (let i = 0; i < 30; i++) {
    const wire = JSON.stringify({ t: 'in', mx: 1, my: 0, atk: false, menu: false })
    const m = NL.cleanMessage(wire)
    SIM.step(s, [{}, m])
  }
  assert.ok(s.players[1].x > before + 20, `${s.players[1].x} - ${before}`)
  // ゲストがメニューを開いている間は、ホストの進みも止まる
  const tick = s.tick
  SIM.step(s, [{}, NL.cleanMessage({ t: 'in', mx: 0, my: 0, atk: false, menu: true })])
  assert.equal(s.tick, tick)
})

test('前の版（T1）の招待コードは、版が違うと断る', async () => {
  const code = await NL.encodeCode('invite', 'abc123', SDP)
  const old = code.replace(/^IT2\./, 'IT1.')
  await assert.rejects(NL.decodeCode(old, 'invite'), (e) => e instanceof NL.CodeError && e.reason === 'version')
})

test('ゲストの入力はダッシュボタンを通し、true 以外は押していない扱いにする', () => {
  assert.equal(NL.cleanMessage(JSON.stringify({ t: 'in', mx: 0, my: 0, atk: false, dash: true, menu: false })).dash, true)
  assert.equal(NL.cleanMessage(JSON.stringify({ t: 'in', mx: 0, my: 0, atk: false, dash: 'yes', menu: false })).dash, false)
})

test('ブーメラン使いと格闘家の様子（投げたブーメラン・連続突き・ダッシュ）も、形の確かめを通る', () => {
  const s = SIM.newState({ seed: 5, heroes: ['bume', 'kaku'] })
  for (let i = 0; i < 8; i++) SIM.step(s, [{ atk: i === 0, mx: 1 }, { dash: i === 0, my: 1 }])
  const m = NL.cleanMessage(JSON.stringify({ t: 'st', s: SIM.snapshot(s) }))
  assert.ok(m, '様子が断られた')
  assert.ok(m.s.shots.some((sh) => sh.k === 'boom'))
  assert.equal(m.s.players[0].atkKind, 'bume')
  assert.equal(m.s.players[0].boomOut, true)
  assert.ok(m.s.players[1].dash > 0)
  assert.equal(m.s.players[1].dleft, 1)
  assert.ok(m.s.players[0].walk === 0 || m.s.players[0].walk > 0)
})
