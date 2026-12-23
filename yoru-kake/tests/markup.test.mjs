import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const css = readFileSync(new URL('../assets/style.css', import.meta.url), 'utf8')

// hidden 属性は display を指定したクラスに負けるので、そのクラスには [hidden] のときの display:none が要る
// （版 14 で、隠したはずの物語の吹き出しがタイトルの「はじめから」に重なって見えた）
test('hidden で隠して出す要素は、クラスに display があっても hidden のときに消える', () => {
  const classes = new Set()
  for (const m of html.matchAll(/<[a-z]+\b[^>]*\bclass="([^"]+)"[^>]*\shidden(?=[\s>])[^>]*>/g)) {
    for (const c of m[1].split(/\s+/)) classes.add(c)
  }
  assert.ok(classes.has('story'))
  for (const c of classes) {
    const setsDisplay = new RegExp('(^|[},\\s])\\.' + c + '\\{[^}]*\\bdisplay:(?!none)', 'm').test(css)
    if (!setsDisplay) continue
    assert.match(css, new RegExp('\\.' + c + '\\[hidden\\][^{]*\\{display:none\\}'), '.' + c + '[hidden]{display:none} がない')
  }
})
