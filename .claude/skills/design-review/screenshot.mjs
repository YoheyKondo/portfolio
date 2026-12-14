#!/usr/bin/env node
// リポジトリを手元で配信し、指定したページを幅 375px と 1280px でスクリーンショットに撮る。
// コンソールのエラーと、読み込みに失敗したリソースも一緒に表示する。
//
// 使い方: node .claude/skills/design-review/screenshot.mjs <出力フォルダ> <パス>...
//   例:   node .claude/skills/design-review/screenshot.mjs /tmp/shots / koori-dandori/ koori-dandori/about.html
// 必要なもの: Playwright と Chromium (クラウドのセッションには入っている。手元では npx playwright install chromium)
// 環境変数: SHOT_WIDTHS=375,1280 (幅の一覧) / SHOT_REDUCED_MOTION=1 (prefers-reduced-motion: reduce で撮る)

import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, extname, normalize, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
}

// 公開先と同じく /portfolio/ の下に置く (相対パスの誤りを本番と同じ条件で見つけるため)
function serve() {
  const server = createServer(async (req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (!path.startsWith('/portfolio/')) return res.writeHead(404).end()
    path = normalize(path.slice('/portfolio/'.length))
    if (path.startsWith('..')) return res.writeHead(403).end()
    if (path === '.' || path.endsWith('/')) path = join(path, 'index.html')
    try {
      const body = await readFile(join(ROOT, path))
      res.writeHead(200, { 'Content-Type': TYPES[extname(path)] || 'application/octet-stream' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

async function main() {
  const [outDir, ...paths] = process.argv.slice(2)
  if (!outDir || !paths.length) {
    console.error('使い方: screenshot.mjs <出力フォルダ> <パス>...')
    process.exit(2)
  }
  const { chromium } = createRequire(import.meta.url)('playwright')
  const widths = (process.env.SHOT_WIDTHS || '375,1280').split(',').map(Number)
  await mkdir(outDir, { recursive: true })
  const server = await serve()
  const base = `http://127.0.0.1:${server.address().port}/portfolio/`
  const browser = await chromium.launch()
  let problems = 0
  try {
    for (const width of widths) {
      const context = await browser.newContext({
        viewport: { width, height: width < 600 ? 812 : 900 },
        reducedMotion: process.env.SHOT_REDUCED_MOTION ? 'reduce' : 'no-preference',
      })
      // 外部への通信は止めて記録する (このリポジトリは外部から読み込まない方針のため)。
      // トップのアプリ一覧が使う GitHub API だけは、既存の仕様なので通す
      await context.route(/^https?:\/\/(?!127\.0\.0\.1|api\.github\.com)/, (route) => {
        console.log(`  外部への通信を止めた: ${route.request().url()}`)
        route.abort()
      })
      for (const p of paths) {
        const page = await context.newPage()
        const name = `${(p.replace(/\/$/, '/index').replace(/^\//, '') || 'index').replace(/[/.]/g, '_')}-${width}.png`
        page.on('console', (m) => m.type() === 'error' && (problems++, console.log(`  [console] ${p} @${width}: ${m.text()}`)))
        page.on('pageerror', (e) => (problems++, console.log(`  [pageerror] ${p} @${width}: ${e.message}`)))
        page.on('requestfailed', (r) => r.url().startsWith(base) && (problems++, console.log(`  [requestfailed] ${r.url()}`)))
        page.on('response', (r) => r.status() >= 400 && r.url().startsWith(base) && (problems++, console.log(`  [${r.status()}] ${r.url()}`)))
        await page.goto(base + p.replace(/^\//, ''), { waitUntil: 'networkidle' })
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(800) // 登場のアニメーションが終わるのを待つ
        await page.screenshot({ path: join(outDir, name), fullPage: true })
        console.log(`${join(outDir, name)}`)
        await page.close()
      }
      await context.close()
    }
  } finally {
    await browser.close()
    server.close()
  }
  console.log(problems ? `\n問題 ${problems} 件` : '\nコンソールのエラー・読み込みの失敗なし')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
