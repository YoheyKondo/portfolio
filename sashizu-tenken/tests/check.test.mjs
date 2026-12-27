// サシズ点検の点検ロジック (assets/check.js) のテスト。node --test sashizu-tenken/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const C = require('../assets/check.js')

const md = (...lines) => lines.join('\n') + '\n'
const rules = (r) => r.findings.map((f) => f.rule)
const only = (r, rule) => r.findings.filter((f) => f.rule === rule)
// 本物のキーの形の文字列は、ソースに直接書かずに組み立てる（リポジトリの秘密検出に引っかからないように）
const AWS_KEY = 'AKIA' + 'Z7Q3' + 'MX2P' + 'L8RT' + 'K4WN'
const GH_TOKEN = 'ghp' + '_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'

test('短く整った指示書には指摘を出さない', () => {
  const r = C.analyze([{ path: 'AGENTS.md', text: md('# AGENTS.md', '', '- テストは `npm test` で通す', '- 文言は日本語で書く') }])
  assert.equal(r.ok, true)
  assert.deepEqual(rules(r), [])
  assert.equal(r.fixedDiff, '')
})

test('空の入力や上限を超える入力は、理由を添えて読まない', () => {
  assert.equal(C.analyze([{ path: 'AGENTS.md', text: '  \n' }]).ok, false)
  const many = Array.from({ length: C.MAX_FILES + 1 }, (_, k) => ({ path: k + '/AGENTS.md', text: 'x' }))
  assert.match(C.analyze(many).error, /ファイルは/)
  assert.match(C.analyze([{ path: 'a.md', text: 'あ'.repeat(C.MAX_FILE_CHARS + 1) }]).error, /長すぎる/)
})

test('トークン数の目安は、日本語を 1 字 1 トークン、それ以外を空白を除いた 4 字で 1 トークンと数える', () => {
  assert.equal(C.estimateTokens('日本語'), 3)
  assert.equal(C.estimateTokens('abcd efgh'), 2)
  assert.equal(C.estimateTokens('テスト abcd'), 4)
  assert.equal(C.utf8Bytes('aあ𠮷'), 1 + 3 + 4)
})

test('パスは区切りを / にそろえ、先頭の ./ や / を外す', () => {
  assert.equal(C.normPath('.\\web\\AGENTS.md'), 'web/AGENTS.md')
  assert.equal(C.normPath('/a//b/../c/CLAUDE.md'), 'a/c/CLAUDE.md')
  assert.equal(C.dirOf('AGENTS.md'), '')
  assert.equal(C.isAncestorDir('', 'web'), true)
  assert.equal(C.isAncestorDir('web', 'web/app'), true)
  assert.equal(C.isAncestorDir('web', 'webapp'), false)
})

test('200 行を超える指示書には、分けることをすすめる指摘を出す', () => {
  const long = Array.from({ length: 210 }, (_, k) => '- 項目' + k + 'について書く').join('\n')
  const r = C.analyze([{ path: 'CLAUDE.md', text: long }])
  assert.equal(only(r, 'long').length, 1)
  assert.equal(only(r, 'long')[0].lv, 'm')
})

test('ルートから作業フォルダまでの合計が 32 KiB を超えると、高い指摘にする', () => {
  const big = 'あ'.repeat(6000) // 18,000 バイト
  const r = C.analyze([{ path: 'AGENTS.md', text: big }, { path: 'web/AGENTS.md', text: big }])
  const b = only(r, 'budget')
  assert.equal(b.length, 1)
  assert.equal(b[0].lv, 'h')
  assert.equal(b[0].file, 'web/AGENTS.md')
  // 兄弟のフォルダは一緒に読まれないので、それぞれの合計で数える
  const r2 = C.analyze([{ path: 'a/AGENTS.md', text: big }, { path: 'b/AGENTS.md', text: big }])
  assert.equal(only(r2, 'budget').length, 0)
})

test('フォルダごとに、上からたどって読まれる指示書の合計を出す', () => {
  const r = C.analyze([{ path: 'AGENTS.md', text: 'あいう' }, { path: 'web/AGENTS.md', text: 'えお' }, { path: 'api/AGENTS.md', text: 'か' }])
  const web = r.scopes.find((s) => s.dir === 'web')
  assert.deepEqual(web.files, ['AGENTS.md', 'web/AGENTS.md'])
  assert.equal(web.tokens, 5)
  assert.equal(r.alwaysTokens, 3)
})

test('同じフォルダの CLAUDE.md と AGENTS.md は、@AGENTS.md の取り込みがなければ参考の指摘にする', () => {
  const r = C.analyze([{ path: 'AGENTS.md', text: '- 日本語で書く' }, { path: 'CLAUDE.md', text: '- 短く答える' }])
  assert.equal(only(r, 'pair').length, 1)
  const r2 = C.analyze([{ path: 'AGENTS.md', text: '- 日本語で書く' }, { path: 'CLAUDE.md', text: '@AGENTS.md\n- 短く答える' }])
  assert.equal(only(r2, 'pair').length, 0)
})

test('本物の形のキーは高い指摘にし、整理案では伏せる。指摘の題には値をそのまま出さない', () => {
  const r = C.analyze([{ path: 'AGENTS.md', text: md('- 取得には ' + AWS_KEY + ' を使う', '```', 'GITHUB_TOKEN=' + GH_TOKEN, '```') }])
  const s = only(r, 'secret')
  assert.equal(s.length, 2)
  assert.ok(s.every((f) => f.lv === 'h'))
  assert.ok(s.every((f) => !f.title.includes(AWS_KEY) && !f.title.includes(GH_TOKEN)))
  assert.ok(!r.fixed[0].text.includes(AWS_KEY))
  assert.ok(!r.fixed[0].text.includes(GH_TOKEN))
  assert.match(r.fixed[0].text, /<秘密の値を消しました>/)
  assert.ok(!C.toText(r).includes(AWS_KEY))
  assert.ok(!r.fixedDiff.includes(AWS_KEY) && !r.fixedDiff.includes(GH_TOKEN))
  assert.match(r.fixedDiff, /^-.*AKIA…/m)
})

test('代入の形の値は中くらいにし、見本や環境変数の参照は秘密として扱わない', () => {
  const real = C.analyze([{ path: 'AGENTS.md', text: '- password: hunter2-very-long-9x' }])
  assert.equal(only(real, 'secret')[0].lv, 'm')
  for (const v of ['API_KEY=<your-key>', 'token: ${GITHUB_TOKEN}', 'password=xxxxxxxx', 'api_key = process.env.API_KEY', 'secret: your_secret_here', 'TOKEN=$DEPLOY_TOKEN']) {
    assert.deepEqual(only(C.analyze([{ path: 'a.md', text: v }]), 'secret'), [], v)
  }
})

test('URL に書いたパスワードを見つける', () => {
  const r = C.analyze([{ path: 'a.md', text: '- DB は postgres://app:s3cretPass9@localhost/db につなぐ' }])
  assert.equal(only(r, 'secret').length, 1)
  assert.ok(!r.fixed[0].text.includes('s3cretPass9'))
})

test('完全に同じ指示は中くらいにし、整理案で後のほうを消す。ほぼ同じ指示は参考で消さない', () => {
  const r = C.analyze([{ path: 'AGENTS.md', text: md('- 変更したら単体テストを足すこと', '- 文言は日本語で書く', '- 変更したら単体テストを足すこと') }])
  const d = only(r, 'dup')
  assert.equal(d.length, 1)
  assert.equal(d[0].lv, 'm')
  assert.equal(d[0].line, 3)
  assert.equal(d[0].line2, 1)
  assert.doesNotMatch(r.fixed[0].text, /足すこと\n- 文言は日本語で書く\n- 変更/)
  const near = C.analyze([{ path: 'AGENTS.md', text: md('- 変更したら必ず単体テストを足すこと', '- 変更したら必ず単体テストを足してください') }])
  assert.equal(only(near, 'dup')[0].lv, 'l')
  assert.equal(near.fixedDiff, '')
  // 言い回しが近くても、話題の語が違えば重複にしない
  const diff = C.analyze([{ path: 'AGENTS.md', text: md('- コミットメッセージは日本語で書く', '- コミットメッセージは英語で書く') }])
  assert.equal(only(diff, 'dup').length, 0)
})

test('親のフォルダと同じ指示を子のフォルダに書くと、子のほうを重複とする。兄弟のフォルダどうしは重複にしない', () => {
  const r = C.analyze([{ path: 'web/AGENTS.md', text: '- 変更したら単体テストを足すこと' }, { path: 'AGENTS.md', text: '- 変更したら単体テストを足すこと' }])
  assert.equal(only(r, 'dup')[0].file, 'web/AGENTS.md')
  const sib = C.analyze([{ path: 'a/AGENTS.md', text: '- 変更したら単体テストを足すこと' }, { path: 'b/AGENTS.md', text: '- 変更したら単体テストを足すこと' }])
  assert.equal(only(sib, 'dup').length, 0)
})

test('コードブロックの中や見出しは、指示として重複・食い違いを探さない', () => {
  const r = C.analyze([{ path: 'a.md', text: md('## テストを足す', '```', 'npm test を必ず実行する', 'npm test を必ず実行する', '```') }])
  assert.equal(only(r, 'dup').length, 0)
})

test('する・しないの見分けは、「少ない」「危ない」などを否定の指示と取らない', () => {
  assert.equal(C.polarity('必ず npm test を実行する'), 1)
  assert.equal(C.polarity('外部ライブラリを使わない'), -1)
  assert.equal(C.polarity('Never commit secrets'), -1)
  assert.equal(C.polarity('Always run the linter'), 1)
  assert.equal(C.polarity('依存の少ないライブラリを使う'), 1)
  assert.equal(C.polarity('このフォルダは公開用です'), 0)
})

test('同じ話題に「する」と「しない」があれば食い違いの候補にし、コードの名前が重なれば中くらいにする', () => {
  const r = C.analyze([{ path: 'AGENTS.md', text: md('- 変更後は必ず `npm test` を実行する') }, { path: 'web/AGENTS.md', text: md('- `npm test` は実行しない（CI に任せる）') }])
  const c = only(r, 'conflict')
  assert.equal(c.length, 1)
  assert.equal(c[0].lv, 'm')
  assert.match(c[0].detail, /後から読まれる/)
  const none = C.analyze([{ path: 'a.md', text: md('- コメントは日本語で書く', '- 秘密情報をコミットしない') }])
  assert.equal(only(none, 'conflict').length, 0)
})

test('一緒に読まれる指示書に npm と pnpm のコマンドが混ざると、中くらいの指摘を 1 つ出す', () => {
  const r = C.analyze([{ path: 'AGENTS.md', text: md('- `npm install` で入れる', '- `npm test` で試す') }, { path: 'web/AGENTS.md', text: '- `pnpm install` で入れる' }])
  const m = only(r, 'mixed-command')
  assert.equal(m.length, 1)
  assert.equal(m[0].file, 'web/AGENTS.md')
  assert.match(m[0].title, /npm 2か所・pnpm 1か所/)
})

test('古いコマンドと、自分のホームフォルダのパスを参考の指摘にする', () => {
  const r = C.analyze([{ path: 'a.md', text: md('```', 'docker-compose up -d', 'python setup.py install', '```', '- メモは /Users/taro/notes.md') }])
  assert.equal(only(r, 'old-command').length, 2)
  assert.equal(only(r, 'home-path').length, 1)
  assert.equal(only(C.analyze([{ path: 'a.md', text: 'docker compose up -d' }]), 'old-command').length, 0)
})

test('あいまいな言い回しと、強調の多用を参考の指摘にする', () => {
  assert.equal(only(C.analyze([{ path: 'a.md', text: '- テストは適切に書く' }]), 'vague').length, 1)
  const shout = Array.from({ length: 9 }, (_, k) => '- 必ず項目' + k + 'を守る').join('\n')
  assert.equal(only(C.analyze([{ path: 'a.md', text: shout }]), 'shout').length, 1)
})

test('指摘は危険度の高い順に並び、整理案の差分にはファイルの名前が入る', () => {
  const r = C.analyze([{ path: 'AGENTS.md', text: md('- テストは適切に書く', '- 鍵は ' + AWS_KEY, '- テストは適切に書く') }])
  const order = r.findings.map((f) => f.lv)
  assert.deepEqual(order, [...order].sort((a, b) => 'hml'.indexOf(a) - 'hml'.indexOf(b)))
  assert.match(r.fixedDiff, /^--- AGENTS\.md（元）\n\+\+\+ AGENTS\.md（整理案）/)
})

test('差分は変わった行だけを - と + で示す', () => {
  const d = C.unifiedDiff(['a', 'b', 'c'], ['a', 'c'], 'x.md')
  assert.match(d, /\n-b\n/)
  assert.equal(C.unifiedDiff(['a'], ['a'], 'x.md'), '')
})
