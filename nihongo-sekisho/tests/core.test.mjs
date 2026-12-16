// ニホンゴ関所の処理 (assets/core.js) のテスト。node --test nihongo-sekisho/tests/ で実行する
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const N = require('../assets/core.js')
const here = (p) => fileURLToPath(new URL(p, import.meta.url))

test('テスト文字列は行ごとに読み、+ と - で通したい・弾きたいを決める', () => {
  const cases = N.parseCases('+ コーヒー\n- ｶﾀｶﾅ\n\nヴ\n')
  assert.deepEqual(cases, [
    { text: 'コーヒー', expect: true },
    { text: 'ｶﾀｶﾅ', expect: false },
    { text: 'ヴ', expect: null },
  ])
  assert.equal(N.parseCases(Array(500).fill('a').join('\n')).length, N.MAX_LINES)
  assert.equal(N.casesToText([['ア', true], ['ｱ', false]]), '+ ア\n- ｱ')
})

test('見本の式は、見本の例をすべて想定どおりに判定する', () => {
  for (const p of N.PRESETS) {
    const res = N.run(p.re, p.cases.map(([text, expect]) => ({ text, expect })), { u: true, nfkc: false })
    assert.ok(!res.error, p.id)
    assert.equal(res.summary.mismatched, 0, p.id)
    assert.equal(res.summary.expected, p.cases.length, p.id)
  }
})

test('[ァ-ン] では「ー」と「ヴ」が止まり、理由に文字コードが出る', () => {
  const res = N.run('^[ァ-ン]+$', N.parseCases('+ コーヒー\n+ ヴァイオリン\n- ｶﾀｶﾅ'), { u: true, nfkc: false })
  assert.deepEqual(res.rows.map((r) => r.verdict), ['ng', 'ng', 'ok'])
  assert.ok(res.rows[0].chars.some((c) => c.code === 'U+30FC'))
  assert.ok(res.rows[1].chars.some((c) => c.code === 'U+30F4'))
})

test('NFKC をオンにすると、半角カナも全角カタカナの式を通る', () => {
  const off = N.run('^[ァ-ヶー]+$', N.parseCases('ｶﾞｷﾞ'), { u: true, nfkc: false })
  const on = N.run('^[ァ-ヶー]+$', N.parseCases('ｶﾞｷﾞ'), { u: true, nfkc: true })
  assert.equal(off.rows[0].pass, false)
  assert.equal(on.rows[0].pass, true)
})

test('u フラグなしでは「𠮷」が1字に数えられない', () => {
  assert.equal(N.run('^.$', N.parseCases('𠮷'), { u: false, nfkc: false }).rows[0].pass, false)
  assert.equal(N.run('^.$', N.parseCases('𠮷'), { u: true, nfkc: false }).rows[0].pass, true)
})

test('誤った式はエラーにして、例外を投げない', () => {
  const res = N.run('[', N.parseCases('a'), { u: true, nfkc: false })
  assert.ok(res.error)
  assert.deepEqual(res.rows, [])
})

test('見えない文字と空白は、見える印に置き換えて示す', () => {
  assert.equal(N.visible('山田　花子'), '山田□花子')
  assert.equal(N.visible('a b'), 'a␣b')
  assert.equal(N.visible('山田​花子'), '山田⟨U+200B⟩花子')
  const notes = N.inspect('山田 花子')
  assert.ok(notes.some((n) => n.code === 'U+00A0'))
})

test('PHP への書き出しは \\d を [0-9] に直し、$ があれば D 修飾子を付ける', () => {
  const r = N.toPHPPattern('^\\d{3}-?\\d{4}$')
  assert.equal(r.pattern, '^[0-9]{3}-?[0-9]{4}$')
  assert.equal(r.modifiers, 'uD')
  assert.equal(N.toPHPPattern('^\\w+').modifiers, 'u')
  assert.equal(N.toPHPPattern('^\\w+').pattern, '^[A-Za-z0-9_]+')
  assert.equal(N.toPHPPattern('[\\uFF61-\\uFF9F]').pattern, '[\\x{FF61}-\\x{FF9F}]')
  assert.equal(N.toPHPPattern('\\p{Script=Han}').pattern, '\\p{sc:Han}')
  assert.equal(N.toPHPPattern('a/b').pattern, 'a\\/b')
  assert.match(N.toPHP('^a$', {}).code, /preg_match\('\/\^a\$\/uD', \$value\) === 1/)
})

test('pattern 属性への書き出しは ^ と $ を外し、v フラグで要る \\ を足す', () => {
  assert.equal(N.toHTMLPattern('^[ァ-ヶー]+$').pattern, '[ァ-ヶー]+')
  assert.equal(N.toHTMLPattern('^[a-z-]+$').pattern, '[a-z\\-]+')
  assert.equal(N.toHTMLPattern('^[(]$').pattern, '[\\(]')
  assert.match(N.toHTML('^a"b$', '説明').code, /pattern="a&quot;b"/)
  if (N.supportsV()) {
    for (const p of N.PRESETS) {
      const chk = N.checkHTML(p.re, N.parseCases(N.casesToText(p.cases) + '\n' + N.TRAPS.join('\n')))
      assert.ok(!chk.error, p.id)
      assert.deepEqual(chk.diffs, [], p.id)
    }
  }
})

test('保存した状態が壊れていても、既定の状態に戻して読む', () => {
  for (const raw of [null, undefined, 5, 'x', [], { re: 5, cases: {}, u: 'x', nfkc: 1, preset: 'zz' }]) {
    const s = N.normalizeState(raw)
    assert.equal(typeof s.re, 'string')
    assert.equal(typeof s.cases, 'string')
    assert.equal(typeof s.u, 'boolean')
    assert.equal(typeof s.nfkc, 'boolean')
  }
  assert.equal(N.normalizeState({ re: 'a'.repeat(5000) }).re.length, N.MAX_RE)
})

test('見本のページは、見本の式と判定の数が core.js と合っている', () => {
  const index = readFileSync(here('../mihon/index.html'), 'utf8')
  for (const p of N.PRESETS) {
    assert.ok(index.includes(`href="${p.id}.html"`), p.id)
    const html = readFileSync(here(`../mihon/${p.id}.html`), 'utf8')
    const esc = p.re.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    assert.ok(html.includes(`<code class="re" data-re>${esc}</code>`), p.id)
    const passes = (html.match(/class="stamp pass"/g) || []).length
    const stops = (html.match(/class="stamp stop"/g) || []).length
    assert.equal(passes, p.cases.filter((c) => c[1]).length, p.id)
    assert.equal(stops, p.cases.filter((c) => !c[1]).length, p.id)
  }
})
