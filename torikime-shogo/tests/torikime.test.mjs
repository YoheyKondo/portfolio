// トリキメ照合の判定 (assets/torikime.js) のテスト。node --test torikime-shogo/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const T = require('../assets/torikime.js')

/* 1 つの操作だけを持つ定義を JSON で作る */
function doc({ version = '3.0.3', params, body, response, schemas, security, globalSecurity, responses, extraPaths } = {}) {
  const op = { responses: responses || { 200: { description: 'ok', content: { 'application/json': { schema: response || { type: 'object' } } } } } }
  if (params) op.parameters = params
  if (body) op.requestBody = body
  if (security !== undefined) op.security = security
  const d = { openapi: version, info: { title: 't', version: '1' }, paths: { '/items/{id}': { post: op }, ...(extraPaths || {}) } }
  if (schemas) d.components = { schemas }
  if (globalSecurity) d.security = globalSecurity
  return JSON.stringify(d)
}
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
function diff(a, b) {
  const r = T.compare(a, b)
  assert.equal(r.ok, true, JSON.stringify(r.old && r.old.error) + JSON.stringify(r.new && r.new.error))
  return r
}
const kinds = (r, level) => r.changes.filter((c) => !level || c.level === level).map((c) => c.kind)
const find = (r, kind) => r.changes.find((c) => c.kind === kind)

test('同じ定義どうしは変更 0 件で、YAML と JSON を見分けて読む', () => {
  const r = diff(T.SAMPLE_OLD, T.SAMPLE_OLD)
  assert.equal(r.changes.length, 0)
  assert.equal(r.old.format, 'YAML')
  assert.equal(diff(doc(), doc()).new.format, 'JSON')
})

test('読めない入力・Swagger 2.0・版のない定義は、理由をつけて断る', () => {
  assert.match(T.load('').error, /中身がありません/)
  assert.match(T.load('{"swagger": "2.0"}').error, /Swagger 2.0/)
  assert.match(T.load('info:\n  title: x\n').error, /openapi/)
  assert.match(T.load('{"openapi": "3.0.0",').error, /JSON として読めません/)
  assert.match(T.load('openapi: 2.0\n').error, /対応していません/)
  // 引用符なしの「openapi: 3.0」は数値として読まれるが、3.0 として扱う
  assert.equal(T.load('openapi: 3.0\npaths: {}\n').version, '3.0')
})

test('応答の項目の削除は壊れる、リクエストの項目の削除は要注意（additionalProperties: false なら壊れる）', () => {
  const res = diff(doc({ response: { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } } } }),
    doc({ response: { type: 'object', properties: { a: { type: 'string' } } } }))
  assert.equal(find(res, 'prop-removed-response').level, 'breaking')
  const body = (props, extra) => ({ content: { 'application/json': { schema: { type: 'object', properties: props, ...extra } } } })
  const req = diff(doc({ body: body({ a: { type: 'string' }, b: { type: 'string' } }) }), doc({ body: body({ a: { type: 'string' } }) }))
  assert.equal(find(req, 'prop-removed-request').level, 'caution')
  const closed = diff(doc({ body: body({ a: { type: 'string' }, b: { type: 'string' } }) }), doc({ body: body({ a: { type: 'string' } }, { additionalProperties: false }) }))
  assert.equal(closed.changes.find((c) => c.kind === 'prop-removed-request').level, 'breaking')
})

test('必須化: リクエストで任意→必須・必須の項目の追加は壊れる。応答で必須→任意は壊れる', () => {
  const body = (req, props) => ({ required: true, content: { 'application/json': { schema: { type: 'object', required: req, properties: props } } } })
  const p = { a: { type: 'string' }, b: { type: 'string' } }
  assert.equal(find(diff(doc({ body: body(['a'], p) }), doc({ body: body(['a', 'b'], p) })), 'prop-required').level, 'breaking')
  assert.equal(find(diff(doc({ body: body([], { a: p.a }) }), doc({ body: body(['b'], p) })), 'prop-added-required').level, 'breaking')
  assert.equal(find(diff(doc({ body: body([], { a: p.a }) }), doc({ body: body([], p) })), 'prop-added').level, 'safe')
  const res = (req) => ({ type: 'object', required: req, properties: p })
  assert.equal(find(diff(doc({ response: res(['a', 'b']) }), doc({ response: res(['a']) })), 'prop-optional-response').level, 'breaking')
  assert.equal(find(diff(doc({ response: res(['a']) }), doc({ response: res(['a', 'b']) })), 'prop-required-response').level, 'safe')
})

test('型: 変わると壊れる。リクエストで integer→number に広げるのは安全、応答では壊れる', () => {
  const res = (t) => ({ type: 'object', properties: { n: { type: t } } })
  assert.equal(find(diff(doc({ response: res('integer') }), doc({ response: res('string') })), 'type-changed').level, 'breaking')
  assert.equal(find(diff(doc({ response: res('integer') }), doc({ response: res('number') })), 'type-changed').level, 'breaking')
  assert.equal(find(diff(doc({ response: res('number') }), doc({ response: res('integer') })), 'type-narrowed').level, 'safe')
  const q = (t) => [idParam, { name: 'n', in: 'query', schema: { type: t } }]
  assert.equal(find(diff(doc({ params: q('integer') }), doc({ params: q('number') })), 'type-widened').level, 'safe')
})

test('null: 3.0 の nullable と 3.1 の type: [x, null] を同じに扱い、応答で null が増えると壊れる', () => {
  const r = diff(doc({ response: { type: 'object', properties: { n: { type: 'integer' } } } }),
    doc({ version: '3.1.0', response: { type: 'object', properties: { n: { type: ['integer', 'null'] } } } }))
  assert.deepEqual(kinds(r), ['nullable-added-response'])
  assert.equal(r.changes[0].level, 'breaking')
  const same = diff(doc({ response: { type: 'object', properties: { n: { type: 'integer', nullable: true } } } }),
    doc({ version: '3.1.0', response: { type: 'object', properties: { n: { type: ['integer', 'null'] } } } }))
  assert.equal(same.changes.length, 0)
  const q = (s) => [idParam, { name: 'n', in: 'query', schema: s }]
  assert.equal(find(diff(doc({ params: q({ type: 'integer', nullable: true }) }), doc({ params: q({ type: 'integer' }) })), 'nullable-removed-request').level, 'breaking')
})

test('選択肢: リクエストでの削除は壊れる・追加は安全。応答では追加が要注意・削除は安全', () => {
  const q = (e) => [idParam, { name: 's', in: 'query', schema: { type: 'string', enum: e } }]
  const r1 = diff(doc({ params: q(['a', 'b']) }), doc({ params: q(['a', 'c']) }))
  assert.equal(find(r1, 'enum-removed-request').level, 'breaking')
  assert.equal(find(r1, 'enum-added-request').level, 'safe')
  const res = (e) => ({ type: 'object', properties: { s: { type: 'string', enum: e } } })
  const r2 = diff(doc({ response: res(['a', 'b']) }), doc({ response: res(['a', 'c']) }))
  assert.equal(find(r2, 'enum-added-response').level, 'caution')
  assert.equal(find(r2, 'enum-removed-response').level, 'safe')
  assert.match(find(r2, 'enum-added-response').msg, /c/)
})

test('既定値の変更は要注意、制限を厳しくするのはリクエストで壊れる・応答で緩めるのは要注意', () => {
  const q = (s) => [idParam, { name: 'n', in: 'query', schema: { type: 'integer', ...s } }]
  assert.equal(find(diff(doc({ params: q({ default: 20 }) }), doc({ params: q({ default: 10 }) })), 'default-changed').level, 'caution')
  assert.equal(find(diff(doc({ params: q({ maximum: 100 }) }), doc({ params: q({ maximum: 50 }) })), 'constraint-stricter').level, 'breaking')
  assert.equal(find(diff(doc({ params: q({ maximum: 50 }) }), doc({ params: q({ maximum: 100 }) })), 'constraint-looser').level, 'safe')
  // 3.0 の exclusiveMaximum: true と 3.1 の exclusiveMaximum: 数値は同じ意味
  assert.equal(diff(doc({ params: q({ maximum: 10, exclusiveMaximum: true }) }), doc({ version: '3.1.0', params: q({ exclusiveMaximum: 10 }) })).changes.length, 0)
  assert.equal(find(diff(doc({ params: q({ maximum: 10 }) }), doc({ params: q({ maximum: 10, exclusiveMaximum: true }) })), 'constraint-stricter').level, 'breaking')
  const res = (s) => ({ type: 'object', properties: { t: { type: 'string', ...s } } })
  assert.equal(find(diff(doc({ response: res({ maxLength: 10 }) }), doc({ response: res({ maxLength: 20 }) })), 'constraint-looser-response').level, 'caution')
  assert.equal(find(diff(doc({ response: res({}) }), doc({ response: res({ pattern: '^a' }) })), 'constraint-narrowed-response').level, 'safe')
})

test('パラメータ: 必須の追加・任意→必須は壊れる、削除は要注意、パスの変数名だけの変更は同じパスとして比べる', () => {
  const r = diff(doc({ params: [idParam, { name: 'a', in: 'query', schema: { type: 'string' } }] }),
    doc({ params: [idParam, { name: 'b', in: 'query', required: true, schema: { type: 'string' } }] }))
  assert.equal(find(r, 'param-removed').level, 'caution')
  assert.equal(find(r, 'param-added-required').level, 'breaking')
  const opt = diff(doc({ params: [idParam, { name: 'a', in: 'query', schema: { type: 'string' } }] }),
    doc({ params: [idParam, { name: 'a', in: 'query', required: true, schema: { type: 'string' } }] }))
  assert.equal(find(opt, 'param-required').level, 'breaking')
  const a = JSON.parse(doc({ params: [idParam] }))
  const b = JSON.parse(doc({ params: [{ ...idParam, name: 'itemId' }] }))
  b.paths = { '/items/{itemId}': b.paths['/items/{id}'] }
  const rn = diff(JSON.stringify(a), JSON.stringify(b))
  assert.deepEqual(kinds(rn), ['path-param-renamed'])
})

test('操作の削除と成功の応答コードの削除は壊れる、操作の追加は安全', () => {
  const r = diff(doc({ extraPaths: { '/old': { get: { responses: { 200: { description: 'ok' } } } } } }),
    doc({ responses: { 201: { description: 'ok', content: { 'application/json': { schema: { type: 'object' } } } } }, extraPaths: { '/new': { get: { responses: { 200: { description: 'ok' } } } } } }))
  assert.equal(find(r, 'op-removed').level, 'breaking')
  assert.equal(find(r, 'op-added').level, 'safe')
  assert.equal(find(r, 'status-removed-success').level, 'breaking')
  assert.equal(find(r, 'status-added-success').level, 'caution')
})

test('認証: なし→必要は壊れる、方式の追加だけなら安全、全体の security も操作に効く', () => {
  assert.equal(find(diff(doc(), doc({ globalSecurity: [{ key: [] }] })), 'security-required').level, 'breaking')
  assert.equal(find(diff(doc({ security: [{ key: [] }] }), doc({ security: [{ key: [] }, { oauth: ['read'] }] })), 'security-added-option').level, 'safe')
  assert.equal(find(diff(doc({ security: [{ oauth: ['read'] }] }), doc({ security: [{ oauth: ['read', 'write'] }] })), 'security-changed').level, 'breaking')
  assert.equal(find(diff(doc({ security: [{ key: [] }] }), doc({ security: [{}, { key: [] }] })), 'security-relaxed').level, 'caution')
})

test('$ref の先の部品の変更は 1 件にまとめ、使っている操作を「使われている所」に並べる', () => {
  const schemas = (p) => ({ Item: { type: 'object', properties: p } })
  const ref = { $ref: '#/components/schemas/Item' }
  const extra = (s) => ({ '/list': { get: { responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: ref } } } } } } } })
  const r = diff(doc({ response: ref, schemas: schemas({ a: { type: 'string' }, b: { type: 'string' } }), extraPaths: extra() }),
    doc({ response: ref, schemas: schemas({ a: { type: 'string' } }), extraPaths: extra() }))
  assert.equal(r.changes.length, 1)
  const ch = r.changes[0]
  assert.equal(ch.loc, 'Item › b')
  assert.equal(ch.where.length, 2)
  assert.match(T.whereText(ch, 1), /ほか1か所/)
})

test('自分自身を参照する部品（木構造）でも止まらずに比べる', () => {
  const node = (extra) => ({ Node: { type: 'object', properties: { name: { type: 'string', ...extra }, children: { type: 'array', items: { $ref: '#/components/schemas/Node' } } } } })
  const r = diff(doc({ response: { $ref: '#/components/schemas/Node' }, schemas: node({}) }),
    doc({ response: { $ref: '#/components/schemas/Node' }, schemas: node({ maxLength: 5 }) }))
  assert.equal(r.changes.length, 1)
  assert.equal(r.changes[0].kind, 'constraint-narrowed-response')
  assert.equal(r.changes[0].level, 'safe') // 応答の制限を厳しくするのは安全
})

test('allOf は重ねて 1 つのスキーマとして比べる', () => {
  const s = (req) => ({ allOf: [{ $ref: '#/components/schemas/Base' }, { type: 'object', required: req, properties: { extra: { type: 'string' } } }] })
  const schemas = { Base: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } } }
  const body = (req) => ({ content: { 'application/json': { schema: s(req) } } })
  const r = diff(doc({ body: body([]), schemas }), doc({ body: body(['extra']), schemas }))
  assert.deepEqual(kinds(r), ['prop-required'])
})

test('oneOf の候補: リクエストでの削除は壊れる、応答での追加は要注意', () => {
  const schemas = { A: { type: 'object' }, B: { type: 'object' }, C: { type: 'object' } }
  const one = (...n) => ({ oneOf: n.map((x) => ({ $ref: '#/components/schemas/' + x })) })
  const r = diff(doc({ body: { content: { 'application/json': { schema: one('A', 'B') } } }, response: one('A'), schemas }),
    doc({ body: { content: { 'application/json': { schema: one('A') } } }, response: one('A', 'C'), schemas }))
  assert.equal(find(r, 'variant-removed-request').level, 'breaking')
  assert.equal(find(r, 'variant-added-response').level, 'caution')
})

test('参照先が見つからない・別ファイルへの参照は、止まらずに注意書きを残す', () => {
  const r = diff(doc({ response: { $ref: '#/components/schemas/Missing' } }), doc({ response: { $ref: 'other.yaml#/Item' } }))
  assert.ok(r.notes.some((n) => /見つかりません/.test(n)))
  assert.ok(r.notes.some((n) => /別のファイル/.test(n)))
})

test('例の定義で、壊れる・要注意・安全がそれぞれ見つかる', () => {
  const r = diff(T.SAMPLE_OLD, T.SAMPLE_NEW)
  assert.ok(r.counts.breaking >= 8)
  assert.ok(r.counts.caution >= 3)
  assert.ok(r.counts.safe >= 2)
  assert.equal(r.old.version, '3.0.3')
  assert.equal(r.new.version, '3.1.0')
})

test('Markdown: PR 用は件数の表と直し方、リリースノート用は使う人の対応を書き、記号はエスケープする', () => {
  const r = diff(T.SAMPLE_OLD, T.SAMPLE_NEW)
  const pr = T.markdownPR(r)
  assert.match(pr, /\| 壊れる \| 要注意 \| 安全 \|/)
  assert.match(pr, /### 壊れる変更/)
  assert.match(pr, /呼ぶ側: /)
  assert.match(pr, /判定は参考/)
  const rel = T.markdownRelease(r)
  assert.match(rel, /### 互換性のない変更/)
  assert.match(rel, /対応: /)
  assert.doesNotMatch(rel, /提供する側/)
  const md = T.markdownPR(diff(doc({ response: { type: 'object', properties: { 'a_b*c': { type: 'string' } } } }), doc({ response: { type: 'object' } })))
  assert.match(md, /a\\_b\\\*c/)
})

test('すべての種類に、呼ぶ側と提供する側の直し方がある', () => {
  const r = diff(T.SAMPLE_OLD, T.SAMPLE_NEW)
  for (const c of r.changes) {
    const a = T.advice(c.kind)
    assert.ok(a.client && a.server, c.kind)
  }
})

test('type を書かずに properties だけを書いた定義に type: object を足しても、変更として数えない', () => {
  const r = diff(doc({ response: { properties: { a: { type: 'string' } } } }), doc({ response: { type: 'object', properties: { a: { type: 'string' } } } }))
  assert.equal(r.changes.length, 0)
})

test('{ } で始まる YAML の書き方も、JSON として読めなければ YAML として読む', () => {
  const L = T.load('{openapi: 3.0.3, paths: {}}')
  assert.equal(L.ok, true)
  assert.equal(L.format, 'YAML')
})

test('readOnly の項目はリクエストでは比べず、writeOnly の項目はレスポンスでは比べない', () => {
  const s = (props) => ({ Item: { type: 'object', properties: props } })
  const ref = { $ref: '#/components/schemas/Item' }
  const body = { content: { 'application/json': { schema: ref } } }
  const r = diff(doc({ body, response: ref, schemas: s({ id: { type: 'string', readOnly: true }, pw: { type: 'string', writeOnly: true } }) }),
    doc({ body, response: ref, schemas: s({}) }))
  assert.deepEqual(r.changes.map((c) => [c.kind, c.dir]).sort(), [['prop-removed-request', 'request'], ['prop-removed-response', 'response']])
  assert.match(r.changes.find((c) => c.dir === 'response').msg, /id/)
  assert.match(r.changes.find((c) => c.dir === 'request').msg, /pw/)
})
