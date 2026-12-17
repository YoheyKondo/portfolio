#!/usr/bin/env node
// devkit/tools.js の一覧から、各ツールの index.html の「ほかの道具」（dk-tools の印のあいだ）を書き直す。
// 使い方: node devkit/sync-nav.mjs   （--check で、書き直しが必要なファイルを表示して終了コード 1）
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const TOOLS = require('./tools.js')
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const START = '<!-- dk-tools:start -->'
const END = '<!-- dk-tools:end -->'

export function navHtml(current) {
  const items = TOOLS.map((t) => {
    const cur = t.slug === current ? ' aria-current="page"' : ''
    return `    <li><a href="../${t.slug}/"${cur}>${t.name}<span>${t.note}</span></a></li>`
  })
  return `${START}\n  <ul>\n${items.join('\n')}\n  </ul>\n  ${END}`
}

export function rewrite(html, current) {
  const i = html.indexOf(START)
  const j = html.indexOf(END)
  if (i < 0 || j < i) return null
  return html.slice(0, i) + navHtml(current) + html.slice(j + END.length)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const checkOnly = process.argv.includes('--check')
  let stale = 0
  for (const t of TOOLS) {
    const file = join(ROOT, t.slug, 'index.html')
    if (!existsSync(file)) continue
    const html = readFileSync(file, 'utf8')
    const next = rewrite(html, t.slug)
    if (next === null) { console.log(`${t.slug}/index.html: dk-tools の印がない`); stale++; continue }
    if (next !== html) {
      stale++
      if (checkOnly) console.log(`${t.slug}/index.html: 一覧が古い`)
      else writeFileSync(file, next)
    }
  }
  if (checkOnly && stale) process.exit(1)
}
