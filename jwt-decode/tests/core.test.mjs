// JWTデコードの処理 (assets/core.js) のテスト。node --test jwt-decode/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import crypto from 'node:crypto'

const require = createRequire(import.meta.url)
const J = require('../assets/core.js')

const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url')
const NOW = 1800000000 // 2027-01-15T08:00:00Z

function sign(alg, header, payload, key) {
  const input = `${b64u({ alg, typ: 'JWT', ...header })}.${b64u(payload)}`
  const hash = 'sha' + alg.slice(2)
  let sig
  if (alg.startsWith('HS')) sig = crypto.createHmac(hash, key).update(input).digest()
  else if (alg.startsWith('RS')) sig = crypto.sign(hash, Buffer.from(input), key)
  else if (alg.startsWith('PS')) sig = crypto.sign(hash, Buffer.from(input), { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: Number(alg.slice(2)) / 8 })
  else if (alg.startsWith('ES')) sig = crypto.sign(hash, Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' })
  else sig = crypto.sign(null, Buffer.from(input), key)
  return `${input}.${Buffer.from(sig).toString('base64url')}`
}
function tamper(token) {
  const [h, p, s] = token.split('.')
  const body = JSON.parse(Buffer.from(p, 'base64url'))
  body.admin = true
  return `${h}.${b64u(body)}.${s}`
}

const payload = { sub: 'u1', name: '山田', iat: NOW - 600, exp: NOW + 3600 }
const SECRET = 'shared-secret-for-tests-0123456789abcdef'

test('ヘッダーとペイロードを base64url から読み、日本語も UTF-8 として戻す', () => {
  const r = J.decode(sign('HS256', { kid: 'a' }, payload, SECRET), NOW)
  assert.equal(r.kind, 'jws')
  assert.deepEqual(r.header, { alg: 'HS256', typ: 'JWT', kid: 'a' })
  assert.deepEqual(r.payload, payload)
  assert.equal(r.signature.length, 32)
})

test('Bearer・Authorization の頭、前後の引用符、途中の改行を取り除いて読む', () => {
  const t = sign('HS256', {}, payload, SECRET)
  for (const input of [`Bearer ${t}`, `Authorization: Bearer ${t}`, `"${t}"`, t.slice(0, 20) + '\n  ' + t.slice(20), `  bearer   ${t}  `]) {
    const r = J.decode(input, NOW)
    assert.equal(r.kind, 'jws', input)
    assert.equal(r.token, t)
  }
  assert.deepEqual(J.clean(`Bearer ${t}`).notes, ['「Bearer」を取り除きました'])
})

test('日時のクレームを日本時間・UTC・残り時間で示し、状態を判断する', () => {
  const r = J.decode(sign('HS256', {}, { exp: NOW - 90, nbf: NOW + 7200, iat: NOW + 30, auth_time: NOW - 86400 * 3 }, SECRET), NOW)
  const by = Object.fromEntries(r.times.map((t) => [t.claim, t]))
  assert.equal(by.exp.utc, '2027-01-15T07:58:30Z')
  assert.equal(by.exp.jst, '2027-01-15 16:58:30')
  assert.equal(by.exp.level, 'ng')
  assert.match(by.exp.status, /期限切れ（1 分前）/)
  assert.equal(by.nbf.level, 'warn')
  assert.match(by.nbf.status, /まだ使えない（あと 2 時間で有効）/)
  assert.equal(by.iat.level, 'warn')
  assert.equal(by.auth_time.rel, '3 日前')
  assert.match(r.warnings.map((w) => w.text).join('\n'), /nbf が exp と同じか後/)
})

test('残り時間の言い方：秒・分・時間・日・年', () => {
  assert.equal(J.relative(0), 'ちょうど今')
  assert.equal(J.relative(45), 'あと 45 秒')
  assert.equal(J.relative(-125), '2 分前')
  assert.equal(J.relative(3600 * 5 + 60 * 7), 'あと 5 時間 7 分')
  assert.equal(J.relative(-86400 * 40), '40 日前')
  assert.equal(J.relative(86400 * 365 * 3), 'あと 2 年')
  assert.equal(J.describeTime(0, 0).jst, '1970-01-01 09:00:00')
  assert.equal(J.describeTime(1e20, 0), null, '日時として扱えない値は null')
})

test('署名を確かめていないこと・alg none・exp がないことを警告する', () => {
  const r = J.decode(sign('HS256', {}, { sub: 'x' }, SECRET), NOW)
  const texts = r.warnings.map((w) => w.text).join('\n')
  assert.match(texts, /署名はまだ確かめていません/)
  assert.match(texts, /exp（有効期限）がありません/)
  const none = J.decode(`${b64u({ alg: 'none' })}.${b64u({ sub: 'x', exp: NOW + 10 })}.`, NOW)
  assert.equal(none.kind, 'jws')
  assert.ok(none.warnings.some((w) => w.level === 'ng' && /none/.test(w.text)))
  assert.ok(!none.warnings.some((w) => /まだ確かめていません/.test(w.text)))
})

test('ヘッダーの jku などの鍵の場所・ミリ秒の exp・数値でない exp に注意を出す', () => {
  const r = J.decode(sign('RS256', { jku: 'https://example.com/jwks' }, { exp: (NOW + 60) * 1000 }, crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey), NOW)
  const texts = r.warnings.map((w) => w.text).join('\n')
  assert.match(texts, /jku/)
  assert.match(texts, /ミリ秒/)
  const s = J.decode(`${b64u({ alg: 'HS256' })}.${b64u({ exp: '2027-01-01' })}.AAAA`, NOW)
  assert.match(s.warnings.map((w) => w.text).join('\n'), /exp が数値ではありません/)
})

test('JWE（5 つの部分）は暗号化されていると伝え、ヘッダーだけを読む', () => {
  const r = J.decode(`${b64u({ alg: 'RSA-OAEP', enc: 'A256GCM' })}.AAAA.BBBB.CCCC.DDDD`, NOW)
  assert.equal(r.kind, 'jwe')
  assert.equal(r.header.enc, 'A256GCM')
  assert.match(r.warnings[0].text, /JWE/)
})

test('壊れた入力はエラーにして、例外を投げない', () => {
  assert.match(J.decode('', NOW).error, /入力/)
  assert.match(J.decode('abc.def', NOW).error, /2 つです/)
  assert.match(J.decode('!!!.e30.', NOW).error, /ヘッダー（1 つ目）が base64url/)
  assert.match(J.decode(`${b64u('[1]')}.e30.`, NOW).error, /オブジェクトではありません/)
  assert.match(J.decode(`${b64u({ alg: 'HS256' })}.e30.@@`, NOW).error, /署名（3 つ目）/)
  assert.match(J.decode('x'.repeat(J.MAX_CHARS + 1), NOW).error, /長すぎ/)
  const bin = J.decode(`${b64u({ alg: 'HS256' })}.${Buffer.from([0xff, 0xfe]).toString('base64url')}.AAAA`, NOW)
  assert.equal(bin.kind, 'jws')
  assert.equal(bin.payloadText, null)
})

test('HS256 / 384 / 512 はシークレット（文字列・base64・JWK の oct）で検証でき、書き換えたものは失敗する', async () => {
  for (const alg of ['HS256', 'HS384', 'HS512']) {
    const t = sign(alg, {}, payload, SECRET)
    assert.equal((await J.verify(J.decode(t), SECRET)).ok, true, alg)
    assert.equal((await J.verify(J.decode(t), Buffer.from(SECRET).toString('base64'), { secretEnc: 'b64' })).ok, true)
    assert.equal((await J.verify(J.decode(t), JSON.stringify({ kty: 'oct', k: b64u(SECRET) }))).ok, true)
    assert.equal((await J.verify(J.decode(tamper(t)), SECRET)).ok, false)
    assert.equal((await J.verify(J.decode(t), SECRET + 'x')).ok, false)
  }
  const short = await J.verify(J.decode(sign('HS256', {}, payload, 'short')), 'short')
  assert.equal(short.ok, true)
  assert.match(short.notes.join(), /短く/)
})

test('RS・PS は PEM・PKCS#1・JWK・JWK の一覧（kid で選ぶ）で検証でき、書き換えたものは失敗する', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey
  const pem = publicKey.export({ type: 'spki', format: 'pem' })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1' }
  const jwks = JSON.stringify({ keys: [{ ...other.export({ format: 'jwk' }), kid: 'k0' }, jwk] })
  for (const alg of ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512']) {
    const t = sign(alg, { kid: 'k1' }, payload, privateKey)
    for (const key of [pem, publicKey.export({ type: 'pkcs1', format: 'pem' }), JSON.stringify(jwk), jwks]) {
      assert.equal((await J.verify(J.decode(t), key)).ok, true, alg)
    }
    assert.equal((await J.verify(J.decode(tamper(t)), pem)).ok, false, alg)
    assert.equal((await J.verify(J.decode(t), other.export({ type: 'spki', format: 'pem' }))).ok, false, alg)
  }
})

test('ES256 / 384 / 512 と EdDSA は r||s の署名を公開鍵で検証でき、書き換えたものは失敗する', async () => {
  for (const [alg, crv] of [['ES256', 'P-256'], ['ES384', 'P-384'], ['ES512', 'P-521']]) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: crv })
    const t = sign(alg, {}, payload, privateKey)
    assert.equal((await J.verify(J.decode(t), publicKey.export({ type: 'spki', format: 'pem' }))).ok, true, alg)
    assert.equal((await J.verify(J.decode(t), JSON.stringify(publicKey.export({ format: 'jwk' })))).ok, true, alg)
    assert.equal((await J.verify(J.decode(tamper(t)), publicKey.export({ type: 'spki', format: 'pem' }))).ok, false, alg)
  }
  const ed = crypto.generateKeyPairSync('ed25519')
  const t = sign('EdDSA', {}, payload, ed.privateKey)
  assert.equal((await J.verify(J.decode(t), ed.publicKey.export({ type: 'spki', format: 'pem' }))).ok, true)
  assert.equal((await J.verify(J.decode(tamper(t)), ed.publicKey.export({ type: 'spki', format: 'pem' }))).ok, false)
})

test('鍵の取り違えは、理由を付けて失敗にする', async () => {
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const rs = J.decode(sign('RS256', {}, payload, rsa.privateKey))
  assert.match((await J.verify(rs, rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }))).message, /秘密鍵/)
  assert.match((await J.verify(rs, JSON.stringify(ec.publicKey.export({ format: 'jwk' })))).message, /kty が RSA/)
  assert.equal((await J.verify(rs, ec.publicKey.export({ type: 'spki', format: 'pem' }))).ok, false)
  assert.match((await J.verify(rs, 'just text')).message, /PEM/)
  const hs = J.decode(sign('HS256', {}, payload, SECRET))
  assert.match((await J.verify(hs, rsa.publicKey.export({ type: 'spki', format: 'pem' }))).message, /シークレット/)
  assert.match((await J.verify(hs, '')).message, /シークレットを入力/)
  const input = sign('ES256', {}, payload, ec.privateKey).split('.').slice(0, 2).join('.')
  const der = crypto.sign('sha256', Buffer.from(input), ec.privateKey)
  const r = await J.verify(J.decode(`${input}.${der.toString('base64url')}`), ec.publicKey.export({ type: 'spki', format: 'pem' }))
  assert.match(r.message, /DER 形式/)
  assert.match((await J.verify(J.decode(`${b64u({ alg: 'none' })}.e30.`), 'x')).message, /none/)
  assert.match((await J.verify(J.decode(`${b64u({ alg: 'XY1' })}.e30.AA`), 'x')).message, /対応していません/)
})

test('JWK に秘密鍵の値が入っていても、公開の部分だけを使う', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  const t = sign('RS256', {}, payload, privateKey)
  const r = await J.verify(J.decode(t), JSON.stringify(privateKey.export({ format: 'jwk' })))
  assert.equal(r.ok, true)
  assert.match(r.notes.join(), /公開鍵の部分だけ/)
})
