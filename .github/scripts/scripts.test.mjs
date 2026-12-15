// 検査スクリプトとフックのテスト。node --test .github/scripts/*.test.mjs で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkHtmlHead, localRefs, cssRefs, inlineStyleRefs, resolveRef, sitemapFile, checkText, inlineScripts, markdownRefs, resolveMarkdownRef, appDirs, checkAppDir } from './check.mjs'
import { classify, parseGitDiff, ciState } from './merge-policy.mjs'
import { checkPush, parseMerge, segments } from '../../.claude/hooks/guard-git.mjs'

const HEAD_OK = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>T</title>
<meta name="description" content="説明"></head><body></body></html>`

test('check: 必要な要素がそろった HTML は問題なし', () => {
  assert.deepEqual(checkHtmlHead(HEAD_OK), [])
})

test('check: description や lang が欠けた HTML を検出する', () => {
  const errors = checkHtmlHead('<!DOCTYPE html><html><head><title>T</title></head></html>')
  assert.ok(errors.some((e) => e.includes('lang')))
  assert.ok(errors.some((e) => e.includes('description')))
  assert.ok(errors.some((e) => e.includes('viewport')))
})

test('check: 外部 URL・アンカー・script 内のテンプレートはリンク検査の対象外', () => {
  const html = '<a href="https://example.com">x</a><a href="#a">y</a><img src="a.png"><script>x=`<a href="${u}">`</script>'
  assert.deepEqual(localRefs(html).map((r) => r.value), ['a.png'])
})

test('check: 相対パスの参照先を解決し、/ 始まりの絶対パスは拒否する', () => {
  const files = new Set(['app/index.html', 'app/guide/a.html', 'app/assets/style.css'])
  const exists = (p) => files.has(p)
  assert.equal(resolveRef('app/guide/a.html', '../', exists).ok, true)
  assert.equal(resolveRef('app/index.html', 'assets/style.css?v=2', exists).ok, true)
  assert.equal(resolveRef('app/index.html', 'guide', exists).ok, false)
  assert.equal(resolveRef('app/index.html', 'missing.html', exists).ok, false)
  assert.match(resolveRef('app/index.html', '/app/', exists).reason, /絶対パス/)
  // 不正な % でも例外にせず、そのリンクの問題として報告する
  assert.match(resolveRef('app/index.html', '100%.html', exists).reason, /パーセントエンコード/)
  assert.equal(sitemapFile('https://yoheykondo.github.io/portfolio/a%zz.html'), 'a%zz.html')
})

test('check: CSS の url() と @import の相対パスを拾い、外部・data:・コメントは除く', () => {
  const css = `@import url("../../fonts/a/font.css");
@import "b.css";
/* url(old.woff2) */
.x { background: url(data:image/png;base64,AA) , url('img/bg.svg'); }
.y { background: url(https://example.com/a.png); }`
  assert.deepEqual(cssRefs(css).map((r) => r.value), ['../../fonts/a/font.css', 'b.css', 'img/bg.svg'])
})

test('check: インライン <style> の参照は HTML ファイルの中の行番号で報告する', () => {
  const html = '<!DOCTYPE html>\n<html>\n<head>\n<style>\n  @import url("fonts/x/font.css");\n</style>\n<style>.a { background: url(a.png) }</style>\n</head>'
  assert.deepEqual(inlineStyleRefs(html), [
    { value: 'fonts/x/font.css', line: 5 },
    { value: 'a.png', line: 7 },
  ])
})

test('check: sitemap の URL をファイルパスに直す', () => {
  assert.equal(sitemapFile('https://yoheykondo.github.io/portfolio/app/'), 'app/index.html')
  assert.equal(sitemapFile('https://yoheykondo.github.io/portfolio/app/about.html'), 'app/about.html')
  assert.equal(sitemapFile('https://example.com/'), null)
})

test('check: ハングルとコンフリクトマーカーを検出し、日本語は通す', () => {
  assert.deepEqual(checkText('日本語と English'), [])
  assert.equal(checkText('\uB370\uC774\uD130').length, 1)
  assert.equal(checkText('<<<<<<< HEAD\n=======\n>>>>>>> b').length, 2)
})

test('check: src 付きと JSON の script は構文検査の対象外', () => {
  const s = inlineScripts('<script src="a.js"></script><script type="application/ld+json">{}</script><script>a()</script>')
  assert.deepEqual(s.map((x) => x.code), ['a()'])
})

test('check: Markdown の相対リンクを拾い、外部 URL・アンカー・コードの中は除く', () => {
  const md = [
    '[アプリ](koori-dandori/) [規約](AGENTS.md#構成) ![図](img/a.png "図")',
    '[外部](https://example.com) [見出し](#目次) `[x](inline.md)`',
    '```',
    '[y](in-fence.md)',
    '```',
  ].join('\n')
  assert.deepEqual(markdownRefs(md), [
    { value: 'koori-dandori/', line: 1 },
    { value: 'AGENTS.md#構成', line: 1 },
    { value: 'img/a.png', line: 1 },
  ])
})

test('check: Markdown のリンクはファイルとフォルダのどちらを指してもよく、無いものは報告する', () => {
  const files = new Set(['README.md', 'fonts/a/OFL.txt', '.claude/rules/tooling.md'])
  const dirs = new Set(['.', 'fonts', 'fonts/a', '.claude', '.claude/rules'])
  const r = (from, v) => resolveMarkdownRef(from, v, (p) => files.has(p), (p) => dirs.has(p))
  assert.equal(r('README.md', 'fonts/').ok, true)
  assert.equal(r('README.md', '.claude/rules/tooling.md').ok, true)
  assert.equal(r('.claude/rules/tooling.md', '../../README.md').ok, true)
  assert.equal(r('.claude/rules/tooling.md', '/README.md').ok, true)
  assert.match(r('README.md', 'missing-app/').reason, /missing-app が存在しない/)
  assert.match(r('README.md', '../outside.md').reason, /リポジトリの外/)
})

test('check: 作品フォルダはルート直下で index.html を持つもの。. と _ で始まるものは除く', () => {
  const files = ['index.html', 'a/index.html', 'a/guide/index.html', '_draft/index.html', '.claude/x/index.html', 'fonts/x/font.css']
  assert.deepEqual(appDirs(files), ['a'])
})

test('check: 作品フォルダの README.md・sitemap.xml の欠けと、sitemap に載っていない HTML を報告する', () => {
  const sitemap = '<urlset><url><loc>https://yoheykondo.github.io/portfolio/a/</loc></url></urlset>'
  const ok = ['a/index.html', 'a/README.md', 'a/sitemap.xml']
  assert.deepEqual(checkAppDir('a', ok, sitemap), [])
  const errors = checkAppDir('a', ['a/index.html', 'a/about.html', 'a/sitemap.xml'], sitemap)
  assert.equal(errors.length, 2)
  assert.ok(errors.some((e) => e.startsWith('README.md がない')))
  assert.ok(errors.some((e) => e.includes('a/about.html が a/sitemap.xml に載っていない')))
  assert.ok(checkAppDir('a', ['a/index.html'], null).some((e) => e.startsWith('sitemap.xml がない')))
})

test('policy: アプリ内の通常の変更は自動マージしてよい', () => {
  const r = classify([{ filename: 'koori-dandori/assets/app.js', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+const b = 1' }])
  assert.equal(r.needsHuman, false)
})

test('policy: プロフィール・プライバシー・仕組みの変更は人の確認が必要', () => {
  const gated = [
    'README.md',
    'index.html',
    'koori-dandori/about.html',
    '.claude/settings.json',
    '.claude/hooks/guard-git.mjs',
    '.github/scripts/merge-policy.mjs',
    '.github/scripts/check.mjs',
    '.github/workflows/ci.yml',
  ]
  for (const filename of gated) {
    assert.equal(classify([{ filename, status: 'modified', patch: '@@\n+x' }]).needsHuman, true, filename)
  }
  assert.equal(classify([{ filename: 'koori-dandori/README.md', status: 'modified', patch: '@@\n+x' }]).needsHuman, false)
})

test('policy: 広告タグと外部読み込みの追加は人の確認が必要', () => {
  const lines = [
    '+<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"></script>',
    '+<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP">',
    '+  background: url("https://example.com/a.png");',
    "+  fetch('https://example.com/collect', { method: 'POST' })",
    '+<script\n+  src="https://cdn.example.com/x.js"></script>',
    "+import confetti from 'https://cdn.example.com/confetti.mjs'",
    '+<form action="https://forms.example.com/submit" method="post">',
    "+new Image().src = 'https://example.com/pixel.gif'",
  ]
  for (const line of lines) {
    assert.equal(classify([{ filename: 'app/index.html', status: 'modified', patch: `@@\n${line}` }]).needsHuman, true, line)
  }
  // 削除行と、外部へのただのリンクは対象外
  const r = classify([{ filename: 'app/index.html', status: 'modified', patch: '@@\n-<script src="https://x.example/a.js"></script>\n+<a href="https://www.maff.go.jp/">出典</a>' }])
  assert.equal(r.needsHuman, false)
})

test('policy: 配信されない . 始まりのフォルダは追加行を検査しない', () => {
  const patch = '@@\n+const re = /adsbygoogle|googlesyndication/'
  assert.equal(classify([{ filename: '.claude/skills/ship/SKILL.md', status: 'modified', patch }]).needsHuman, false)
  assert.equal(classify([{ filename: 'app/assets/app.js', status: 'modified', patch }]).needsHuman, true)
})

test('policy: 差分を取れない大きなテキストファイルは判定できないものとして扱う', () => {
  assert.equal(classify([{ filename: 'app/data.js', status: 'modified' }]).needsHuman, true)
  assert.equal(classify([{ filename: 'app/icon.png', status: 'added' }]).needsHuman, false)
})

test('policy: git diff を API と同じ形に分ける', () => {
  const diff = [
    'diff --git a/a.js b/a.js',
    'new file mode 100644',
    'index 0000000..1111111',
    '--- /dev/null',
    '+++ b/a.js',
    '@@ -0,0 +1 @@',
    '+x',
    'diff --git a/i.png b/i.png',
    'Binary files a/i.png and b/i.png differ',
  ].join('\n')
  const files = parseGitDiff(diff)
  assert.equal(files.length, 2)
  assert.equal(files[0].status, 'added')
  assert.match(files[0].patch, /^@@ -0,0 \+1 @@\n\+x\n/)
  assert.equal(files[1].patch, undefined)
  // 引用符で囲まれたパスの見出しも読む
  const quoted = parseGitDiff('diff --git "a/\\343\\201\\202/index.html" "b/\\343\\201\\202/index.html"\n@@ -1 +1 @@\n+x')
  assert.equal(quoted.length, 1)
  assert.equal(quoted[0].filename, '\\343\\201\\202/index.html')
})

test('policy: CI の状態をまとめる', () => {
  assert.equal(ciState([]), 'none')
  assert.equal(ciState([{ status: 'in_progress' }]), 'pending')
  assert.equal(ciState([{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'skipped' }]), 'success')
  assert.equal(ciState([{ status: 'completed', conclusion: 'failure' }]), 'failure')
})

test('hook: master への push と force push を止め、作業ブランチへの push は通す', () => {
  assert.equal(checkPush('git push -u origin claude/rules', 'claude/rules'), null)
  assert.equal(checkPush('git push --force-with-lease origin claude/rules', 'claude/rules'), null)
  assert.ok(checkPush('git push origin master', 'claude/rules'))
  assert.ok(checkPush('git push origin HEAD:master', 'claude/rules'))
  assert.ok(checkPush('git push origin HEAD', 'master'))
  assert.ok(checkPush('git push', 'master'))
  assert.ok(checkPush('git push -f origin claude/rules', 'claude/rules'))
  assert.ok(checkPush('git push --force origin claude/rules', 'claude/rules'))
  assert.ok(checkPush('git push origin +claude/rules', 'claude/rules'))
  assert.equal(checkPush('echo push', 'master'), null)
})

test('hook: マージ API の呼び出しを読み取る', () => {
  const sha = 'a'.repeat(40)
  const cmd = `gh api -X PUT repos/YoheyKondo/portfolio/pulls/12/merge -f merge_method=squash -f sha=${sha}`
  assert.deepEqual(parseMerge(cmd), { kind: 'merge', slug: 'YoheyKondo/portfolio', number: 12, method: 'squash', sha, approved: false })
  assert.equal(parseMerge('PORTFOLIO_HUMAN_APPROVED=12 ' + cmd).approved, true)
  assert.equal(parseMerge('PORTFOLIO_HUMAN_APPROVED=13 ' + cmd).approved, false)
  // PUT の書き方の違いも拾う
  assert.equal(parseMerge('gh api --method=PUT repos/o/r/pulls/12/merge').kind, 'merge')
  assert.equal(parseMerge('gh api -XPUT repos/o/r/pulls/12/merge').kind, 'merge')
  assert.equal(parseMerge('gh api -X PUT repos/o/r/pulls/12/merge').sha, null)
  // 自動マージの有効化と gh pr merge も拾う。読み取りと自動マージの解除は対象外
  assert.equal(parseMerge('gh api -X PUT repos/o/r/pulls/12/ccr/auto_merge -f merge_method=squash').kind, 'auto-merge')
  assert.equal(parseMerge('gh pr merge 12 --squash').kind, 'pr-merge')
  assert.equal(parseMerge('gh api repos/YoheyKondo/portfolio/pulls/12/merge'), null)
  assert.equal(parseMerge('gh api -X DELETE repos/YoheyKondo/portfolio/pulls/12/ccr/auto_merge'), null)
})

test('hook: 引用符の中の ; や | ではコマンドを分けない', () => {
  const cmd = "gh api repos/o/r/pulls/12/merge -f commit_title='fix; cleanup | x' -f merge_method=merge -X PUT"
  assert.equal(segments(cmd).length, 1)
  assert.equal(parseMerge(segments(cmd)[0]).method, 'merge')
})

test('hook: 先頭が git / gh でない行 (文字列や heredoc の本文) は止めない', () => {
  assert.equal(parseMerge("const s = 'gh api -X PUT repos/o/r/pulls/1/merge'"), null)
  assert.equal(checkPush('echo git push origin master', 'claude/x'), null)
  assert.equal(checkPush('git commit -m "push origin master"', 'claude/x'), null)
  assert.ok(checkPush('git -C /tmp/repo push origin master', 'claude/x'))
  assert.deepEqual(segments('git add . && git commit -m x; (cd /a; git push)'), ['git add .', 'git commit -m x', 'cd /a', 'git push'])
})
