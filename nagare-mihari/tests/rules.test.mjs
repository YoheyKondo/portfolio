// ナガレミハリの点検ルール (assets/rules.js) のテスト。node --test nagare-mihari/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const R = require('../assets/rules.js')

// 行の配列から YAML の文字列を作る
const yml = (...lines) => lines.join('\n') + '\n'
// 指摘を [危険度, ルール名] の組だけにする
const rules = (r) => r.findings.map((f) => [f.lv, f.rule])
const only = (r, rule) => r.findings.filter((f) => f.rule === rule)
// 整った土台（permissions・concurrency・timeout あり）に手順を足す
const base = (...steps) => yml(
  'on:', '  pull_request:', 'permissions:', '  contents: read', 'concurrency:', '  group: x',
  'jobs:', '  a:', '    runs-on: ubuntu-latest', '    timeout-minutes: 5', '    steps:', ...steps)

test('整ったワークフローには指摘を出さない', () => {
  const r = R.analyze(base(
    '      - uses: actions/checkout@0123456789abcdef0123456789abcdef01234567 # v7',
    '        with:', '          persist-credentials: false',
    '      - run: echo "${{ github.sha }} ${{ github.event.pull_request.number }}"'))
  assert.equal(r.ok, true)
  assert.deepEqual(rules(r), [])
  assert.equal(r.fixedDiff, '')
})

test('外の人が書ける値を run に埋め込むと高い指摘にし、環境変数に移した例を出す', () => {
  const r = R.analyze(base(
    '      - name: t',
    '        run: |',
    '          echo "title: ${{ github.event.pull_request.title }}"',
    "          echo '${{ github.head_ref }}'",
    '          echo ${{ github.event.comment.body }}'))
  const f = only(r, 'injection')
  assert.equal(f.length, 1)
  assert.equal(f[0].lv, 'h')
  assert.equal(f[0].line, 14)
  const fixed = r.fixedText.split('\n')
  assert.ok(fixed.includes('          echo "title: ${PULL_REQUEST_TITLE}"'))
  assert.ok(fixed.includes('          echo "${HEAD_REF}"'))
  assert.ok(fixed.includes('          echo "${COMMENT_BODY}"'))
  assert.ok(fixed.includes('        env:'))
  assert.ok(fixed.includes('          PULL_REQUEST_TITLE: ${{ github.event.pull_request.title }}'))
  assert.ok(f[0].diff.startsWith('--- 元のワークフロー\n+++ 直した例\n@@ '))
})

test('信用できない値は、資料の一覧の終わり方・入れ物ごとの埋め込みで見分け、番号や SHA は見逃す', () => {
  assert.deepEqual(R.untrustedRefs('github.event.issue.title'), ['github.event.issue.title'])
  assert.deepEqual(R.untrustedRefs("github.event.commits[0].message || 'x'"), ['github.event.commits[0].message'])
  assert.deepEqual(R.untrustedRefs('toJSON(github.event.pull_request)'), ['github.event.pull_request'])
  assert.deepEqual(R.untrustedRefs('github.event.workflow_run.head_branch'), ['github.event.workflow_run.head_branch'])
  assert.deepEqual(R.untrustedRefs('github.event.pull_request.number'), [])
  assert.deepEqual(R.untrustedRefs('github.sha'), [])
  assert.equal(R.envNameFor('github.event.commits[0].message'), 'COMMITS_0_MESSAGE')
})

test('github-script では process.env から読み、Windows のランナーでは $env: で読む例にする', () => {
  const r = R.analyze(yml('on: issue_comment', 'permissions: {}', 'jobs:', '  a:', '    runs-on: windows-latest', '    timeout-minutes: 5', '    steps:',
    '      - uses: actions/github-script@0123456789abcdef0123456789abcdef01234567',
    '        with:', '          script: |', '            const b = "${{ github.event.comment.body }}";',
    '      - run: Write-Host "${{ github.event.issue.title }}"'))
  const fixed = r.fixedText.split('\n')
  assert.ok(fixed.includes('            const b = process.env.COMMENT_BODY;'))
  assert.ok(fixed.includes('      - run: Write-Host "$env:ISSUE_TITLE"'))
  assert.equal(only(r, 'injection').length, 2)
})

test('env: が { } の書き方や、ほかのシェルのときは、直した例を作らずに知らせる', () => {
  const r = R.analyze(base('      - run: echo ${{ github.head_ref }}', '        env: {A: b}'))
  const f = only(r, 'injection')[0]
  assert.equal(f.fix.edits.length, 0)
  assert.match(f.fix.note, /\{ \}/)
  const p = R.analyze(base('      - run: print("${{ github.head_ref }}")', '        shell: python'))
  assert.match(only(p, 'injection')[0].fix.note, /python/)
})

test('{ } の書き方のジョブ・手順には、字下げを壊す行の追加をしない', () => {
  const r = R.analyze(yml('on: push', 'permissions: {}', 'concurrency: x', 'jobs: {a: {runs-on: x, steps: [{run: "echo ${{ github.head_ref }}"}, {uses: actions/checkout@v3}]}}'))
  assert.equal(r.ok, true)
  assert.match(only(r, 'injection')[0].fix.note, /手順が \{ \}/)
  assert.equal(only(r, 'timeout')[0].fix.edits.length, 0)
  // 書き換えたあとも YAML として読める
  assert.equal(require('../assets/yaml.js').parse(r.fixedText).ok, true)
})

test('pull_request_target でプルリクエストのコードを取り出すと高い指摘、使うだけなら中くらい', () => {
  const head = ['on:', '  pull_request_target:', 'permissions:', '  contents: read', 'jobs:', '  a:', '    runs-on: ubuntu-latest', '    timeout-minutes: 5', '    steps:']
  const bad = R.analyze(yml(...head, '      - uses: actions/checkout@0123456789abcdef0123456789abcdef01234567', '        with:', '          ref: ${{ github.event.pull_request.head.sha }}', '          persist-credentials: false'))
  const t = only(bad, 'trigger')[0]
  assert.equal(t.lv, 'h')
  assert.equal(t.line, 12)
  assert.ok(bad.fixedText.includes('  pull_request:\n'))
  const gh = R.analyze(yml(...head, '      - run: gh pr checkout ${{ github.event.pull_request.number }}'))
  assert.equal(only(gh, 'trigger')[0].lv, 'h')
  const ok = R.analyze(yml(...head, '      - run: echo hi'))
  assert.equal(only(ok, 'trigger')[0].lv, 'm')
})

test('workflow_run は取り出し・成果物の取り込み・それ以外で危険度を変える', () => {
  const head = ['on:', '  workflow_run:', '    workflows: [CI]', 'permissions:', '  contents: read', 'jobs:', '  a:', '    runs-on: ubuntu-latest', '    timeout-minutes: 5', '    steps:']
  assert.equal(only(R.analyze(yml(...head, '      - uses: actions/checkout@0123456789abcdef0123456789abcdef01234567', '        with:', '          ref: ${{ github.event.workflow_run.head_sha }}', '          persist-credentials: false')), 'trigger')[0].lv, 'h')
  assert.equal(only(R.analyze(yml(...head, '      - run: gh run download ${{ github.event.workflow_run.id }}')), 'trigger')[0].lv, 'm')
  assert.equal(only(R.analyze(yml(...head, '      - run: echo done')), 'trigger')[0].lv, 'l')
})

test('issue_comment はコメントした人を確かめていれば参考、なければ中くらい', () => {
  const mk = (cond) => yml('on: issue_comment', 'permissions:', '  contents: read', 'jobs:', '  a:', ...(cond ? ['    if: ' + cond] : []), '    runs-on: ubuntu-latest', '    timeout-minutes: 5', '    steps:', '      - run: echo hi')
  const no = only(R.analyze(mk('')), 'trigger')[0]
  assert.equal(no.lv, 'm')
  assert.match(no.fix.snippet, /author_association/)
  assert.equal(only(R.analyze(mk("github.event.comment.author_association == 'OWNER'")), 'trigger')[0].lv, 'l')
})

test('SHA で固定していない uses は、作者とタグ・ブランチで危険度を変え、SHA を書き入れる場所を示す', () => {
  const r = R.analyze(base(
    '      - uses: example/act@main',
    '      - uses: example/act@v2',
    '      - uses: actions/setup-node@v4',
    '      - uses: ./local-action',
    '      - uses: docker://alpine:3'))
  assert.deepEqual(only(r, 'pin').map((f) => f.lv), ['h', 'm', 'l'])
  assert.ok(r.fixedText.includes('      - uses: example/act@<コミットのSHA（40桁）>  # main'))
  // 再利用するワークフロー（ジョブの uses）も見る
  const j = R.analyze(yml('on: push', 'permissions: {}', 'concurrency: x', 'jobs:', '  a:', '    uses: org/repo/.github/workflows/b.yml@v1'))
  assert.equal(only(j, 'pin')[0].lv, 'm')
})

test('actions/checkout の古い版は最新の大きい版に、persist-credentials は false にした例を出す', () => {
  const r = R.analyze(base('      - uses: actions/checkout@v3'))
  const c = only(r, 'checkout')[0]
  assert.equal(c.lv, 'l')
  assert.ok(r.fixedText.includes('      - uses: actions/checkout@<コミットのSHA（40桁）>  # v' + R.CHECKOUT_LATEST))
  assert.ok(r.fixedText.includes('        with:\n          persist-credentials: false'))
  const latest = R.analyze(base('      - uses: actions/checkout@v' + R.CHECKOUT_LATEST, '        with:', '          persist-credentials: false'))
  assert.equal(only(latest, 'checkout').length, 0)
})

test('permissions は write-all を高い、書いていないのを中くらいにし、読み取りだけの例を出す', () => {
  const all = R.analyze(yml('on: push', 'permissions: write-all', 'concurrency: x', 'jobs:', '  a:', '    runs-on: ubuntu-latest', '    timeout-minutes: 5', '    steps:', '      - run: echo'))
  assert.deepEqual(rules(all), [['h', 'perm']])
  assert.ok(all.fixedText.startsWith('on: push\npermissions:\n  contents: read\n'))
  const none = R.analyze(yml('on: push', 'concurrency: x', 'jobs:', '  a:', '    runs-on: ubuntu-latest', '    timeout-minutes: 5', '    steps:', '      - run: echo'))
  assert.deepEqual(rules(none), [['m', 'perm']])
  assert.ok(none.fixedText.includes('permissions:\n  contents: read\n\njobs:'))
  // ジョブごとに書いてあれば指摘しない
  const job = R.analyze(yml('on: push', 'concurrency: x', 'jobs:', '  a:', '    permissions:', '      contents: read', '    runs-on: ubuntu-latest', '    timeout-minutes: 5', '    steps:', '      - run: echo'))
  assert.deepEqual(rules(job), [])
})

test('timeout-minutes と concurrency の抜けを参考として示し、足した例を出す', () => {
  const r = R.analyze(yml('on: [push, pull_request]', 'permissions: {}', 'jobs:', '  a:', '    runs-on:', '      - ubuntu-latest', '    steps:', '      - run: echo'))
  assert.deepEqual(rules(r), [['l', 'concurrency'], ['l', 'timeout']])
  assert.ok(r.fixedText.includes('    runs-on:\n      - ubuntu-latest\n    timeout-minutes: 15\n'))
  assert.ok(r.fixedText.includes("  cancel-in-progress: ${{ github.event_name == 'pull_request' }}"))
  // schedule だけなら concurrency は指摘しない
  assert.equal(only(R.analyze(yml('on:', '  schedule:', "    - cron: '0 0 * * *'", 'permissions: {}', 'jobs:', '  a:', '    runs-on: x', '    timeout-minutes: 1', '    steps:', '      - run: echo')), 'concurrency').length, 0)
})

test('ワークフローでない YAML や書き間違いは、理由と行番号を返す', () => {
  assert.match(R.analyze('name: x\nruns:\n  using: composite\n').error.msg, /action\.yml/)
  assert.match(R.analyze('a: 1\n').error.msg, /jobs:/)
  assert.equal(R.analyze('jobs:\n  a:\n    b: 1\n   c: 2\n').error.line, 4)
})

test('行の差分は、変わった行と前後 2 行だけを出す', () => {
  const a = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
  const b = ['1', '2', '3', 'X', '5', '6', '7', '8', '9', '10']
  assert.equal(R.unifiedDiff(a, b), [
    '--- 元のワークフロー', '+++ 直した例',
    '@@ -2,5 +2,5 @@', ' 2', ' 3', '-4', '+X', ' 5', ' 6',
    '@@ -8,2 +8,3 @@', ' 8', ' 9', '+10'].join('\n'))
  // 間の同じ行が 4 行以下なら、1 つの塊にまとめる
  assert.equal(R.unifiedDiff(a.slice(0, 8), b.slice(0, 8).concat('9')).split('\n').filter((l) => l.startsWith('@@')).length, 1)
  assert.equal(R.unifiedDiff(a, a), '')
  // 行を足すだけの編集
  assert.deepEqual(R.applyEdits(['a', 'b'], [{ op: 'ins', after: 0, texts: ['z'] }, { op: 'ins', after: 2, texts: ['c'] }]), ['z', 'a', 'b', 'c'])
})

test('結果の文章に、目安であることと指摘の一覧を入れる', () => {
  const t = R.toText(R.analyze(yml('on: push', 'jobs:', '  a:', '    runs-on: x', '    steps:', '      - run: echo')))
  assert.match(t, /目安/)
  assert.match(t, /安全の保証ではありません/)
  assert.match(t, /\[中くらい\] 2行目/)
})
