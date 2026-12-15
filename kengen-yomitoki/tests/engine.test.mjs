// 権限ヨミトキのルールエンジン (assets/engine.js) のテスト。node --test kengen-yomitoki/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const E = require('../assets/engine.js')

// Statement の配列からポリシーの JSON 文字列を作る
const policy = (...statements) => JSON.stringify({ Version: '2012-10-17', Statement: statements })
// 注意書きを [重さ, ルール名] の組だけにする
const rules = (r) => r.findings.map((f) => [f.lv, f.rule])

test('JSON の重複キーを行番号つきで知らせ、後ろの値を使う', () => {
  const r = E.parseJSON('{"a":1,\n"a":2}')
  assert.equal(r.ok, true)
  assert.equal(r.value.a, 2)
  assert.deepEqual(r.dupes, [{ path: 'a', key: 'a', line: 2 }])
  assert.equal(r.dupeCount, 1)
  // __proto__ もただのキーとして読み、プロトタイプを書き換えない
  const p = E.parseJSON('{"__proto__":{"x":1}}')
  assert.equal(Object.getPrototypeOf(p.value), null)
  assert.deepEqual(Object.keys(p.value), ['__proto__'])
  assert.equal({}.x, undefined)
})

test('JSON の書き間違いを、日本語の説明と行・文字位置つきで返す', () => {
  assert.deepEqual(E.parseJSON('{"a":1,}').error, { msg: '最後の要素のあとに余分なカンマがあります', line: 1, col: 8 })
  assert.deepEqual(E.parseJSON("{'a':1}").error, { msg: 'キーは " （ダブルクォート）で囲みます', line: 1, col: 2 })
  assert.deepEqual(E.parseJSON('{"a":1}\n// c').error, { msg: 'JSON のあとに余分な文字があります', line: 2, col: 1 })
  assert.deepEqual(E.parseJSON('{"a":\n"x').error, { msg: '文字列が閉じていません（" が足りません）', line: 2, col: 1 })
  assert.equal(E.parseJSON('{"a":[1 2]}').error.msg, '要素のあいだにカンマ（,）がありません')
})

test('ワイルドカードは * が何文字でも、? が1文字に当たり、操作名は大文字小文字を区別せず、ARN は区別する', () => {
  assert.equal(E.glob('a*b*c', 'axxbyyc'), true)
  assert.equal(E.glob('a*b*c', 'acb'), false)
  assert.equal(E.glob('a?c', 'abc'), true)
  assert.equal(E.glob('a?c', 'ac'), false)
  assert.equal(E.actionMatch('S3:get*', 's3:GetObject'), true)
  assert.equal(E.actionMatch('s3:Get*', 's3:PutObject'), false)
  // リソースの * は / もまたぐ
  assert.equal(E.resourceMatch('arn:aws:s3:::bucket/*', 'arn:aws:s3:::bucket/a/b'), true)
  assert.equal(E.resourceMatch('arn:aws:s3:::Bucket/*', 'arn:aws:s3:::bucket/x'), false)
  // 条件の ArnLike は区切りごとに照合する
  assert.equal(E.arnCondMatch('arn:aws:iam::*:role/app-*', 'arn:aws:iam::123456789012:role/app-web'), true)
  // * が多くても、後戻りで固まらずに答えを返す
  assert.equal(E.glob('*'.repeat(30) + 'x', 'a'.repeat(5000)), false)
})

test('操作を日本語に読み下し、名前の頭から読む・削除・実行などの種類を見分ける', () => {
  assert.equal(E.describeAction('s3:GetObject', true), 'ファイル保管（S3） を読む・一覧する（GetObject）')
  assert.equal(E.describeAction('s3:Get*', true), 'ファイル保管（S3） の「Get」で始まる操作すべて（読む・一覧する）')
  assert.equal(E.describeAction('ec2:*', true), '仮想サーバー（EC2） のすべての操作')
  assert.equal(E.describeAction('*'), 'すべてのサービスのすべての操作')
  assert.deepEqual(['GetObject', 'DeleteBucket', 'PassRole', 'RunInstances', 'PutObject', '*'].map(E.verbOf),
    ['read', 'delete', 'pass', 'exec', 'write', 'all'])
  assert.deepEqual(E.parseOp('ForAnyValue:StringLikeIfExists'), {
    op: 'ForAnyValue:StringLikeIfExists', set: 'ForAnyValue', base: 'StringLike', ifExists: true, def: { t: 'like', neg: false }
  })
  assert.equal(E.parseOp('StringEqualz').def, null)
})

test('権限が広がりすぎる書き方 (管理者相当・Allow と NotAction・PassRole の対象が *・Principal が *) を高い注意として示す', () => {
  const admin = E.analyze(policy({ Effect: 'Allow', Action: '*', Resource: '*' }))
  assert.deepEqual(rules(admin), [['h', 'admin']])
  assert.deepEqual(admin.counts, { h: 1, m: 0, l: 0 })
  assert.deepEqual(rules(E.analyze(policy({ Effect: 'Allow', NotAction: 'iam:*', Resource: '*' }))), [['h', 'allow-notaction']])
  assert.deepEqual(rules(E.analyze(policy({ Effect: 'Allow', Action: 'iam:PassRole', Resource: '*' }))), [['h', 'passrole']])
  const pub = E.analyze(policy({ Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: 'arn:aws:s3:::b/*' }))
  assert.equal(pub.kind, 'resource')
  assert.deepEqual(rules(pub), [['h', 'public']])
})

test('PassRole は iam:PassedToService で渡し先を絞ると、注意を高いから中くらいに下げる', () => {
  const r = E.analyze(policy({
    Effect: 'Allow', Action: 'iam:PassRole', Resource: '*',
    Condition: { StringEquals: { 'iam:PassedToService': 'ec2.amazonaws.com' } }
  }))
  assert.deepEqual(rules(r), [['m', 'passrole']])
})

test('対象を絞った読み取りだけのポリシーには注意書きを出さず、文ごとに操作・対象・条件を読み下す', () => {
  const r = E.analyze(policy({
    Sid: 'R', Effect: 'Allow', Action: ['s3:GetObject', 's3:ListBucket'], Resource: ['arn:aws:s3:::b', 'arn:aws:s3:::b/*']
  }))
  assert.equal(r.ok, true)
  assert.equal(r.kind, 'identity')
  assert.deepEqual(r.findings, [])
  assert.deepEqual(r.views[0], {
    sid: 'R',
    effect: 'Allow',
    lines: ['ファイル保管（S3） を読む・一覧する（GetObject）', 'ファイル保管（S3） を読む・一覧する（ListBucket）'],
    res: ['「b」 — s3・リージョン指定なし・アカウント指定なし', '「b/*」 — s3・リージョン指定なし・アカウント指定なし（* や ? を含むため複数に当たります）'],
    principal: '',
    cond: ['なし']
  })
  // Principal と sts:AssumeRole だけの文は信頼ポリシーとして読む
  const trust = E.analyze(policy({ Effect: 'Allow', Principal: { Service: 'ec2.amazonaws.com' }, Action: 'sts:AssumeRole' }))
  assert.equal(trust.kind, 'trust')
})

test('ポリシーとして読めない入力 (空・配列・Statement の綴り違い・空の Statement・長すぎる入力) を説明つきで断る', () => {
  assert.equal(E.analyze('').error.msg, 'ポリシーの JSON を貼り付けてください')
  assert.equal(E.analyze('  \n ').ok, false)
  assert.equal(E.analyze('[]').error.msg, 'いちばん外側は { } のオブジェクトにします（[ ] の配列は読めません）')
  assert.equal(E.analyze('{"statement":[]}').error.msg, '「statement」は「Statement」と書きます（大文字小文字）')
  assert.equal(E.analyze('{"Statement":[]}').error.msg, 'Statement が空です')
  assert.equal(E.analyze('x'.repeat(E.MAX_CHARS + 1)).error.msg, '長すぎます（200,000文字まで）。1つのポリシーずつ貼ってください')
  // 要素名の大文字小文字の違いや Effect の書き間違いは、読めた部分を残して参考として知らせる
  const typo = E.analyze(policy({ Effect: 'allow', action: 's3:GetObject', Resource: '*' }))
  assert.equal(typo.ok, true)
  assert.deepEqual(typo.findings.map((f) => f.detail), [
    '「action」は「Action」の書き間違いかもしれません（大文字小文字）。このツールは読み飛ばしました',
    'Effect は「Allow」か「Deny」と書きます（「allow」は読めません）',
    'Action も NotAction もありません'
  ])
})

// 判定のテストで使うポリシー
const SAMPLE = E.analyze(policy(
  { Sid: 'Read', Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::b/*' },
  { Sid: 'DenySecret', Effect: 'Deny', Action: 's3:*', Resource: 'arn:aws:s3:::b/secret/*' },
  { Sid: 'Region', Effect: 'Allow', Action: 'ec2:StartInstances', Resource: '*', Condition: { StringEquals: { 'aws:RequestedRegion': 'ap-northeast-1' } } },
  { Sid: 'Ip', Effect: 'Allow', Action: 's3:PutObject', Resource: '*', Condition: { IpAddress: { 'aws:SourceIp': '203.0.113.0/24' } } },
  { Sid: 'Time', Effect: 'Allow', Action: 's3:DeleteObject', Resource: '*', Condition: { DateLessThan: { 'aws:CurrentTime': '2026-01-01T00:00:00Z' } } }
))
const decide = (action, resource, ctx = '', absentMode = false) =>
  E.evaluate(SAMPLE, { action, resource, context: E.parseContext(ctx).map, absentMode }).decision

test('操作の判定で、明示的な拒否は許可より優先し、どの文にも当たらなければ暗黙の拒否になる', () => {
  assert.equal(decide('s3:GetObject', 'arn:aws:s3:::b/x.txt'), 'allow')
  assert.equal(decide('S3:getobject', 'arn:aws:s3:::b/x.txt'), 'allow')
  assert.equal(decide('s3:GetObject', 'arn:aws:s3:::b/secret/k'), 'deny')
  assert.equal(decide('s3:GetObject', 'arn:aws:s3:::other/x'), 'implicit')
  const r = E.evaluate(SAMPLE, { action: 's3:GetObject', resource: 'arn:aws:s3:::b/secret/k' })
  assert.deepEqual(r.trace.slice(0, 2).map((t) => [t.sid, t.applies]), [['Read', 'yes'], ['DenySecret', 'yes']])
})

test('条件 (文字列・IP の範囲・日時) を判定し、値が無いときは「わからない」、無いものとして判定する設定では満たさないとする', () => {
  assert.equal(decide('ec2:StartInstances', '*', 'aws:RequestedRegion = ap-northeast-1'), 'allow')
  assert.equal(decide('ec2:StartInstances', '*', 'aws:RequestedRegion = us-east-1'), 'implicit')
  assert.equal(decide('ec2:StartInstances', '*'), 'unknown')
  assert.equal(decide('ec2:StartInstances', '*', '', true), 'implicit')
  assert.equal(decide('s3:PutObject', 'arn:aws:s3:::b/a', 'aws:SourceIp = 203.0.113.5'), 'allow')
  assert.equal(decide('s3:PutObject', 'arn:aws:s3:::b/a', 'aws:SourceIp = 198.51.100.1'), 'implicit')
  assert.equal(decide('s3:PutObject', 'arn:aws:s3:::b/a', 'aws:SourceIp = 2001:db8::1'), 'unknown') // IPv6 は判定しない
  // 時差のない日時は UTC として読む。数字だけなら UNIX 時間 (秒)
  assert.equal(decide('s3:DeleteObject', 'arn:aws:s3:::b/a', 'aws:CurrentTime = 2025-12-31T23:59:59Z'), 'allow')
  assert.equal(decide('s3:DeleteObject', 'arn:aws:s3:::b/a', 'aws:CurrentTime = 2026-01-01 00:00:00'), 'implicit')
  assert.equal(decide('s3:DeleteObject', 'arn:aws:s3:::b/a', 'aws:CurrentTime = 1767225599'), 'allow')
})

test('キーが無いとき、ForAllValues と否定の条件は満たしたことになり、ForAnyValue は満たさない', () => {
  const cond = (op, key, values, ctx) => E.evalCond({ op, p: E.parseOp(op), key, values }, ctx, true).r
  assert.equal(cond('ForAllValues:StringEquals', 'aws:TagKeys', ['a', 'b'], new Map()), true)
  assert.equal(cond('ForAnyValue:StringEquals', 'aws:TagKeys', ['a', 'b'], new Map()), false)
  assert.equal(cond('StringNotEquals', 'k', ['a'], new Map()), true)
  assert.equal(cond('StringEqualsIfExists', 'k', ['a'], new Map()), true)
  // 値があるときは、リクエストの値がすべてポリシーの値に含まれるかを見る
  assert.equal(cond('ForAllValues:StringEquals', 'aws:TagKeys', ['a', 'b'], new Map([['aws:tagkeys', ['a', 'c']]])), false)
  assert.equal(cond('ForAllValues:StringEquals', 'aws:TagKeys', ['a', 'b'], new Map([['aws:tagkeys', ['b']]])), true)
})

test('条件の入力欄は「キー = 値」を1行ずつ読み、キーの大文字小文字を区別せず同じキーの値をまとめる', () => {
  const r = E.parseContext('# メモ\naws:SourceIp = 1.2.3.4\nAWS:SOURCEIP=5.6.7.8\nbad\n= x\n')
  assert.deepEqual([...r.map], [['aws:sourceip', ['1.2.3.4', '5.6.7.8']]])
  assert.deepEqual(r.errors, ['4行目：「キー = 値」の形で書いてください', '5行目：「キー = 値」の形で書いてください'])
})

test('2つの版を Sid ごとに見比べ、増えた・消えた項目と、新しく出た注意書きを示す', () => {
  const oldP = policy({ Sid: 'A', Effect: 'Allow', Action: 's3:GetObject', Resource: 'arn:aws:s3:::b/*' })
  const newP = policy({ Sid: 'A', Effect: 'Allow', Action: ['s3:GetObject', 's3:*'], Resource: '*' })
  const d = E.diff(oldP, newP)
  assert.equal(d.ok, true)
  assert.deepEqual(d.groups, [{
    sid: 'A',
    status: 'changed',
    rows: [
      { t: 'same', x: '効果 Allow' },
      { t: 'same', x: '操作 s3:GetObject' },
      { t: 'add', x: '操作 s3:*' },
      { t: 'add', x: '対象 *' },
      { t: 'del', x: '対象 arn:aws:s3:::b/*' }
    ]
  }])
  assert.deepEqual(d.added.map((f) => [f.lv, f.rule]), [['m', 'svc-all']])
  assert.deepEqual(d.removed, [])
  // どちらかが読めなければ、比べずに両方の結果を返す
  assert.equal(E.diff('{', newP).ok, false)
})

test('途中で切れた JSON は、どこで切れても「途中で終わっています」と案内する', () => {
  for (const text of ['{', '{ ', '{"a":1,', '{"a"', '{"a":', '[', '[1,']) {
    assert.match(E.parseJSON(text).error.msg, /^途中で終わっています/, text)
  }
})

test('相手を名指しした信頼ポリシーの sts:AssumeRole には、条件がなくても警告を出さない', () => {
  const rules = (st) => E.analyze(JSON.stringify({ Version: '2012-10-17', Statement: st })).findings.map((f) => f.rule)
  // アプリの見本と同じ形 (サービスが引き受ける)
  assert.deepEqual(rules({ Effect: 'Allow', Principal: { Service: 'ecs-tasks.amazonaws.com' }, Action: 'sts:AssumeRole' }), [])
  assert.deepEqual(rules({ Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::111122223333:root' }, Action: ['sts:AssumeRole', 'sts:TagSession'] }), [])
  // Principal のない文 (自分が引き受けられるロールを広げる) と、誰でも (*) が相手の文は、これまでどおり知らせる
  assert.ok(rules({ Effect: 'Allow', Action: 'sts:AssumeRole', Resource: '*' }).includes('sensitive'))
  assert.ok(rules({ Effect: 'Allow', Principal: '*', Action: 'sts:AssumeRole' }).includes('sensitive'))
  // 外部の ID プロバイダーを条件なしで信頼する文も、これまでどおり知らせる
  assert.ok(rules({ Effect: 'Allow', Principal: { Federated: 'arn:aws:iam::111122223333:oidc-provider/example' }, Action: 'sts:AssumeRoleWithWebIdentity' }).includes('write-nocond'))
  // 同じ文の別の重要な操作は数える
  assert.ok(rules({ Effect: 'Allow', Principal: { AWS: 'arn:aws:iam::111122223333:root' }, Action: ['sts:AssumeRole', 'kms:Decrypt'], Resource: '*' }).includes('sensitive'))
})
