// ヨミコミ台帳のロジック (assets/yomikomi.js) のテスト
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const Y = require('../assets/yomikomi.js')

// 例示用に予約されたドメインだけを使う
const CDN = 'https:' + '//cdn.example.com'
const FONTS = 'https:' + '//fonts.example.net'
const PAGE = 'https:' + '//www.example.com/'

const kinds = (ex) => ex.items.map((i) => [i.kind, i.cls.type, i.cls.origin || i.cls.source || ''])
const dirsOf = (ex, opts) => Object.fromEntries(Y.buildPolicy(ex, opts))

test('属性は引用符あり・なし・単引用符のどれでも読み、文字参照を戻し、同じ名前は最初のものを使う', () => {
  const t = Y.tokenize('<img SRC=a.png alt=\'x > y\' data-x="&amp;&lt;&#x41;&#66;" src="b.png">')
  assert.equal(t.length, 1)
  assert.equal(t[0].tag, 'img')
  assert.equal(t[0].attrs.src, 'a.png')
  assert.equal(t[0].attrs.alt, 'x > y')
  assert.equal(t[0].attrs['data-x'], '&<AB')
})

test('コメントの中のタグは読まず、script・style の中身はタグとして読まずに文字列で取る', () => {
  const html = '<!-- <img src="x.png"> --><script>if (a < b) { document.write("<img src=y.png>") }</script><style>p>a{color:red}</style>'
  const t = Y.tokenize(html)
  assert.deepEqual(t.map((x) => x.tag), ['script', 'style'])
  assert.equal(t[0].text, 'if (a < b) { document.write("<img src=y.png>") }')
  assert.equal(t[1].text, 'p>a{color:red}')
})

test('srcset から URL だけを取り出し、カンマを含む data: URL も1つとして扱う', () => {
  assert.deepEqual(Y.srcsetUrls('a.png 1x, b.png 2x,c.png'), ['a.png', 'b.png', 'c.png'])
  assert.deepEqual(Y.srcsetUrls('data:image/png;base64,AAAA 1x, z.png 2x'), ['data:image/png;base64,AAAA', 'z.png'])
  assert.deepEqual(Y.srcsetUrls('  '), [])
})

test('CSS の @import はスタイル、@font-face の中の url() はフォント、そのほかの url() は画像として拾う', () => {
  const css = '@import "a.css"; /* url(no.png) */ @font-face{src:url(f.woff2) format("woff2")} body{background:url(\'bg.png\')} .x{filter:url(#f)}'
  assert.deepEqual(Y.cssRefs(css), [
    { kind: 'style-src', url: 'a.css' },
    { kind: 'font-src', url: 'f.woff2' },
    { kind: 'img-src', url: 'bg.png' },
  ])
})

test('ページの URL と同じオリジンと相対パスは self、ほかのホストは外部、data: はスキームとして分ける', () => {
  const html = [
    '<link rel="stylesheet" href="' + CDN + '/a.css">',
    '<script src="/js/app.js"></script>',
    '<img src="' + PAGE + 'logo.png">',
    '<img src="data:image/png;base64,AAAA">',
    '<script src="' + '//cdn.example.com/lib.js"></script>',
  ].join('')
  const ex = Y.extract(html, { pageUrl: PAGE })
  assert.deepEqual(kinds(ex), [
    ['style-src', 'external', CDN],
    ['script-src', 'self', ''],
    ['img-src', 'self', ''],
    ['img-src', 'scheme', 'data:'],
    ['script-src', 'external', CDN],
  ])
})

test('ページの URL がなければ、絶対 URL は外部、相対パスだけを self とみなす', () => {
  const ex = Y.extract('<img src="' + PAGE + 'a.png"><img src="b.png">', {})
  assert.deepEqual(kinds(ex), [['img-src', 'external', 'https:' + '//www.example.com'], ['img-src', 'self', '']])
})

test('<base href> が別のホストを指すと、相対パスの読み込みもそのホストからになる', () => {
  const ex = Y.extract('<base href="' + CDN + '/v1/"><script src="app.js"></script>', { pageUrl: PAGE })
  assert.deepEqual(kinds(ex), [['base-uri', 'external', CDN], ['script-src', 'external', CDN]])
})

test('要素ごとに CSP の指令へ振り分け、JSON-LD などデータの script と preconnect は読み込みに数えない', () => {
  const html = [
    '<link rel="icon" href="i.ico"><link rel="manifest" href="m.json"><link rel="preload" as="font" href="f.woff2">',
    '<link rel="modulepreload" href="m.js"><link rel="preconnect" href="' + FONTS + '">',
    '<video poster="p.jpg"><source src="v.mp4"><track src="t.vtt"></video><picture><source srcset="s.webp"></picture>',
    '<iframe src="e.html"></iframe><object data="o.swf"></object><embed src="e.swf">',
    '<form action="/send"><button formaction="/alt">送る</button><input type="image" src="btn.png"></form>',
    '<script type="application/ld+json">{"a":1}</script><script type="module" src="mod.js"></script>',
  ].join('')
  const ex = Y.extract(html, { pageUrl: PAGE })
  assert.deepEqual(ex.items.map((i) => i.kind), [
    'img-src', 'manifest-src', 'font-src', 'script-src',
    'img-src', 'media-src', 'media-src', 'img-src',
    'frame-src', 'object-src', 'object-src',
    'form-action', 'form-action', 'img-src', 'script-src',
  ])
  assert.deepEqual(ex.notes.preconnect, [FONTS])
  // about:blank の iframe は読み込みに数えない
  assert.equal(Y.extract('<iframe src="about:blank"></iframe>', {}).items.length, 0)
  assert.equal(ex.inline.scripts.length, 0)
})

test('インラインの script・style、イベント属性、style 属性、javascript: のリンクを数える', () => {
  const html = '<script>run()</script><style>p{}</style><button onclick="go()" style="color:red">a</button><a href="javascript:void 0">b</a><div onmouseover=" "></div>'
  const i = Y.extract(html, {}).inline
  assert.deepEqual(i.scripts, ['run()'])
  assert.deepEqual(i.styles, ['p{}'])
  assert.equal(i.handlers.length, 1)
  assert.equal(i.styleAttrs.length, 1)
  assert.equal(i.jsUrls, 1)
})

test('台帳は同じオリジンを1行にまとめ、外部 → スキーム → self の順、件数の多い順に並べる', () => {
  const html = [
    '<img src="a.png"><img src="b.png">',
    '<script src="' + CDN + '/a.js"></script><link rel="stylesheet" href="' + CDN + '/a.css">',
    '<img src="data:image/gif;base64,R0">',
    '<link rel="stylesheet" href="' + FONTS + '/f.css">',
  ].join('')
  const rows = Y.ledger(Y.extract(html, { pageUrl: PAGE }))
  assert.deepEqual(rows.map((r) => [r.key, r.count, r.kinds]), [
    [CDN, 2, ['script-src', 'style-src']],
    [FONTS, 1, ['style-src']],
    ['data:', 1, ['img-src']],
    ["'self'", 2, ['img-src']],
  ])
})

test('http で読み込むホストは台帳で insecure になる', () => {
  const rows = Y.ledger(Y.extract('<img src="http:' + '//img.example.org/a.png">', { pageUrl: PAGE }))
  assert.equal(rows[0].insecure, true)
})

test('CSP は default-src \'self\' を基本に、見つけたオリジンを指令ごとに足し、object-src は none にする', () => {
  const html = '<script src="' + CDN + '/a.js"></script><img src="' + CDN + '/a.png"><img src="data:image/png;base64,A"><iframe src="' + FONTS + '/x"></iframe>'
  const d = dirsOf(Y.extract(html, { pageUrl: PAGE }))
  assert.deepEqual(d['default-src'], ["'self'"])
  assert.deepEqual(d['script-src'], ["'self'", CDN])
  assert.deepEqual(d['img-src'], ["'self'", CDN, 'data:'])
  assert.deepEqual(d['frame-src'], ["'self'", FONTS])
  assert.deepEqual(d['connect-src'], ["'self'"])
  assert.deepEqual(d['object-src'], ["'none'"])
  assert.deepEqual(d['base-uri'], ["'self'"])
  assert.deepEqual(d['form-action'], ["'self'"])
  assert.deepEqual(d['frame-ancestors'], ["'self'"])
  assert.equal(d['media-src'], undefined)
})

test('指令は決まった順に並び、1行の文字列にすると「指令 値; 指令 値」になる', () => {
  const dirs = Y.buildPolicy(Y.extract('', {}))
  assert.deepEqual(dirs.map((p) => p[0]), ['default-src', 'script-src', 'style-src', 'img-src', 'font-src', 'connect-src', 'object-src', 'base-uri', 'form-action', 'frame-ancestors'])
  assert.match(Y.policyString(dirs), /^default-src 'self'; script-src 'self'; style-src 'self'; /)
})

test('インラインの hash を足し、style 属性を許すと style-src-attr を足す。meta 向けでは frame-ancestors と報告を省く', () => {
  const ex = Y.extract('<p style="color:red">a</p>', {})
  const d = dirsOf(ex, { hashes: { script: ['sha256-AAA='], style: ['sha256-BBB='] }, allowStyleAttr: true, reportUrl: 'https:' + '//r.example.com/csp' })
  assert.deepEqual(d['script-src'], ["'self'", "'sha256-AAA='"])
  assert.deepEqual(d['style-src'], ["'self'", "'sha256-BBB='"])
  assert.deepEqual(d['style-src-attr'], ["'unsafe-inline'"])
  assert.deepEqual(d['report-uri'], ['https:' + '//r.example.com/csp'])
  assert.deepEqual(d['report-to'], ['csp-endpoint'])
  const m = dirsOf(ex, { forMeta: true, reportUrl: 'https:' + '//r.example.com/csp' })
  assert.equal(m['frame-ancestors'], undefined)
  assert.equal(m['report-uri'], undefined)
  // style 属性がなければ、許す設定にしても足さない
  assert.equal(dirsOf(Y.extract('', {}), { allowStyleAttr: true })['style-src-attr'], undefined)
})

test('報告先は https の URL だけを受け付け、設定ファイルを壊す文字があれば null にする', () => {
  assert.equal(Y.cleanReportUrl(''), '')
  assert.equal(Y.cleanReportUrl('https:' + '//r.example.com/csp'), 'https:' + '//r.example.com/csp')
  assert.equal(Y.cleanReportUrl('http:' + '//r.example.com/csp'), null)
  assert.equal(Y.cleanReportUrl('https:' + '//r.example.com/a"b'), null)
  assert.equal(Y.cleanReportUrl('https:' + '//r.example.com/a;b'), null)
  assert.equal(Y.cleanReportUrl('not a url'), null)
})

test('サーバーごとの書き出しは、Report-Only と強制でヘッダー名を変え、報告先があれば Reporting-Endpoints も出す', () => {
  const p = "default-src 'self'"
  const r = 'https:' + '//r.example.com/csp'
  assert.equal(Y.toNginx(p, 'report', ''), 'add_header Content-Security-Policy-Report-Only "default-src \'self\'" always;')
  assert.equal(Y.toNginx(p, 'enforce', r).split('\n')[0], "add_header Reporting-Endpoints 'csp-endpoint=\"" + r + "\"' always;")
  assert.equal(Y.toApache(p, 'enforce', ''), 'Header always set Content-Security-Policy "default-src \'self\'"')
  assert.equal(Y.toCloudflare(p, 'report', ''), "/*\n  Content-Security-Policy-Report-Only: default-src 'self'")
  assert.equal(Y.toMeta(p), '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">')
})

test('CloudFront 向けは、Report-Only をカスタムヘッダー、強制をセキュリティヘッダーの CSP にし、Quantity を件数に合わせる', () => {
  const p = "default-src 'self'"
  const rep = JSON.parse(Y.toCloudFront(p, 'report', 'https:' + '//r.example.com/csp'))
  assert.equal(rep.CustomHeadersConfig.Quantity, 2)
  assert.deepEqual(rep.CustomHeadersConfig.Items.map((i) => i.Header), ['Reporting-Endpoints', 'Content-Security-Policy-Report-Only'])
  assert.equal(rep.SecurityHeadersConfig, undefined)
  const enf = JSON.parse(Y.toCloudFront(p, 'enforce', ''))
  assert.deepEqual(enf.SecurityHeadersConfig.ContentSecurityPolicy, { ContentSecurityPolicy: p, Override: true })
  assert.equal(enf.CustomHeadersConfig, undefined)
  assert.ok(enf.Name)
})

test('CSV は外部のホストだけを行にし、カンマ・引用符を囲み、式になる値の先頭に \' を付ける', () => {
  const rows = Y.ledger(Y.extract('<script src="' + CDN + '/a.js"></script><img src="a.png">', { pageUrl: PAGE }))
  const csv = Y.toCsv(rows, { [CDN]: { company: '=例の会社', info: 'IPアドレス, ブラウザの種類', purpose: '"配信"' } })
  const lines = csv.trimEnd().split('\r\n')
  assert.equal(lines.length, 2)
  assert.equal(lines[0], Y.CSV_HEAD.join(','))
  assert.equal(lines[1], CDN + ",スクリプト,1,'=例の会社,\"IPアドレス, ブラウザの種類\",\"\"\"配信\"\"\",,")
  assert.ok(csv.endsWith('\r\n'))
})

test('保存してある外部送信のメモは、オリジンの形のキーと文字列の項目だけを残す', () => {
  assert.deepEqual(Y.sanitizeNotes(null), {})
  assert.deepEqual(Y.sanitizeNotes([1]), {})
  const v = Y.sanitizeNotes({ [CDN]: { company: 'A', info: 3, memo: 'm' }, 'bad key': { company: 'B' }, [FONTS]: 'x' })
  assert.deepEqual(v, { [CDN]: { company: 'A', memo: 'm' } })
})

test('SRI の値は、ファイルの中身のハッシュを base64 にして「sha384-」を付けたもの（openssl と同じ）', async () => {
  const bytes = new TextEncoder().encode('alert(1)')
  const want = 'sha384-' + createHash('sha384').update(bytes).digest('base64')
  assert.equal(await Y.sri(bytes), want)
  assert.equal(await Y.sri(bytes, 'sha256'), 'sha256-' + createHash('sha256').update(bytes).digest('base64'))
  assert.equal(await Y.sri(bytes, 'sha512'), 'sha512-' + createHash('sha512').update(bytes).digest('base64'))
})

test('CSP のインラインの hash は、中身を UTF-8 にした sha256（日本語を含んでも同じ）', async () => {
  const text = '\n  console.log("読み込み");\n'
  assert.equal(await Y.cspHash(text), 'sha256-' + createHash('sha256').update(text, 'utf8').digest('base64'))
})

test('base64 は大きなデータでも途中で切れずに変換できる', () => {
  const big = new Uint8Array(200000).map((_, i) => i % 256)
  assert.equal(Y.toBase64(big), Buffer.from(big).toString('base64'))
})

test('SRI のタグの例は、別オリジンなら crossorigin を付け、CSS は link にする', () => {
  assert.equal(Y.sriTag('script', 'lib.js', 'sha384-X'), '<script src="lib.js" integrity="sha384-X"></script>')
  assert.equal(Y.sriTag('style', CDN + '/a.css', 'sha384-Y'), '<link rel="stylesheet" href="' + CDN + '/a.css" integrity="sha384-Y" crossorigin="anonymous">')
  assert.equal(Y.sriTag('script', 'a"b.js', 'sha384-Z'), '<script src="a&quot;b.js" integrity="sha384-Z"></script>')
})

test('壊れた入力や空の入力でも例外を出さない', () => {
  for (const v of [null, undefined, '', '<', '<<<>>>', '<script', '<img src="', '<a href="http:' + '//[::1">', '<!--', '<style>@import', '<base href="javascript:x">']) {
    const ex = Y.extract(v, { pageUrl: 'not a url' })
    Y.ledger(ex)
    Y.policyString(Y.buildPolicy(ex))
  }
})
