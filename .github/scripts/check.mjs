#!/usr/bin/env node
// リポジトリ全体の静的検査。CI と、変更を終える前の手元の確認で実行する。
// 依存パッケージを入れない方針 (package.json を持たない) なので Node.js 標準モジュールだけで書く。
//
// 使い方: node .github/scripts/check.mjs
// 検査内容:
//   - JavaScript の構文 (*.js / *.mjs と HTML 内の <script>)
//   - HTML の必須要素 (doctype / lang / charset / viewport / title / description)
//   - HTML 内の相対リンク・読み込み先が存在するか、/ 始まりの絶対パスを使っていないか
//   - sitemap.xml の URL が実在のファイルを指しているか
//   - Markdown (README.md など) の相対リンクが存在するか
//   - 作品フォルダに README.md と sitemap.xml があり、フォルダ内の HTML がすべて sitemap.xml に載っているか
//   - 日本語・英語以外の文字体系 (ハングル・キリル文字) の混入と、コンフリクトマーカーの残存

import { readFileSync, readdirSync, statSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname, relative, extname, posix } from 'node:path'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

export const SITE_PREFIX = 'https://yoheykondo.github.io/portfolio/'
const SKIP_DIRS = new Set(['.git', 'node_modules'])
const TEXT_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.md', '.json', '.yml', '.yaml', '.xml', '.txt'])

export function walk(root, dir = root, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(root, full, out)
    else out.push(relative(root, full).split('\\').join('/'))
  }
  return out
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length
}

// <script> の中身は HTML のリンク検査から外す (テンプレート文字列の href などを誤検出しないため)
export function stripScripts(html) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (m) => m.replace(/[^\n]/g, ' '))
}

export function inlineScripts(html) {
  const out = []
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
  let m
  while ((m = re.exec(html))) {
    const attrs = m[1]
    if (/\bsrc\s*=/i.test(attrs)) continue
    const type = (attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i) || [])[1]
    if (type && !/^(text\/javascript|module)$/i.test(type)) continue
    out.push({ code: m[2], module: /^module$/i.test(type || ''), line: lineOf(html, m.index) })
  }
  return out
}

export function checkHtmlHead(html) {
  const errors = []
  if (!/^\uFEFF?\s*<!DOCTYPE html>/i.test(html)) errors.push('先頭に <!DOCTYPE html> がない')
  if (!/<html\b[^>]*\blang\s*=\s*["']?[a-z]/i.test(html)) errors.push('<html> に lang 属性がない')
  if (!/<meta\b[^>]*\bcharset\s*=/i.test(html)) errors.push('<meta charset> がない')
  if (!/<meta\b[^>]*name\s*=\s*["']viewport["']/i.test(html)) errors.push('<meta name="viewport"> がない')
  const title = html.match(/<title>([\s\S]*?)<\/title>/i)
  if (!title || !title[1].trim()) errors.push('<title> が空かない')
  if (!/<meta\b[^>]*name\s*=\s*["']description["'][^>]*content\s*=\s*["'][^"']+/i.test(html)) {
    errors.push('<meta name="description" content="..."> がない (トップのアプリ一覧が読む)')
  }
  return errors
}

const EXTERNAL = /^(https?:|\/\/|mailto:|tel:|data:|javascript:|blob:|#)/i

export function localRefs(html) {
  const body = stripScripts(html)
  const refs = []
  const re = /\b(href|src)\s*=\s*(["'])(.*?)\2/gi
  let m
  while ((m = re.exec(body))) {
    const value = m[3].trim()
    if (!value || EXTERNAL.test(value) || value.includes('${')) continue
    refs.push({ value, line: lineOf(body, m.index) })
  }
  return refs
}

// CSS の url(...) と @import "..." のうち、相対パスのもの (同梱フォントなど)
export function cssRefs(css) {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
  const refs = []
  const re = /url\(\s*(["']?)([^"')]+)\1\s*\)|@import\s+(["'])([^"']+)\3/gi
  let m
  while ((m = re.exec(body))) {
    const value = (m[2] || m[4]).trim()
    if (!value || EXTERNAL.test(value)) continue
    refs.push({ value, line: lineOf(body, m.index) })
  }
  return refs
}

// HTML のインライン <style> の参照。行番号は HTML ファイルの中の行にそろえる
export function inlineStyleRefs(html) {
  const refs = []
  for (const m of html.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/gi)) {
    const offset = lineOf(html, m.index + m[1].length) - 1
    for (const ref of cssRefs(m[2])) refs.push({ value: ref.value, line: ref.line + offset })
  }
  return refs
}

// decodeURI は不正な % で例外を投げ、検査全体が止まるので null にする
function safeDecode(s) {
  try {
    return decodeURI(s)
  } catch {
    return null
  }
}

// 相対パスを、リポジトリ内のファイルパスに直す。ディレクトリを指すときは index.html を補う
export function resolveRef(fromFile, value, exists) {
  const clean = safeDecode(value.split(/[?#]/)[0])
  if (clean === null) return { ok: false, reason: '不正なパーセントエンコード (% の後に 16 進数 2 桁がない)' }
  if (!clean) return { ok: true }
  if (clean.startsWith('/')) return { ok: false, reason: '/ 始まりの絶対パスは GitHub Pages のサブパス (/portfolio/) で壊れる。相対パスにする' }
  let target = posix.normalize(posix.join(posix.dirname(fromFile), clean))
  if (target.startsWith('..')) return { ok: false, reason: 'リポジトリの外を指している' }
  if (clean.endsWith('/') || target === '.') target = posix.join(target, 'index.html')
  else if (!exists(target) && exists(posix.join(target, 'index.html'))) target = posix.join(target, 'index.html')
  return exists(target) ? { ok: true } : { ok: false, reason: `参照先 ${target} が存在しない` }
}

export function sitemapTargets(xml) {
  const out = []
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/g
  let m
  while ((m = re.exec(xml))) out.push({ url: m[1], line: lineOf(xml, m.index) })
  return out
}

export function sitemapFile(url) {
  if (!url.startsWith(SITE_PREFIX)) return null
  const raw = url.slice(SITE_PREFIX.length).split(/[?#]/)[0]
  // 解読できない URL はそのままのパスで探す (実在しないので「存在しない」と報告される)
  let path = safeDecode(raw) ?? raw
  if (path === '' || path.endsWith('/')) path += 'index.html'
  return path
}

// Markdown の相対リンク・画像。コードブロックとインラインコードの中は対象外 (構成図の <app>/ などを拾わないため)
export function markdownRefs(md) {
  const body = md
    .replace(/^(```|~~~)[\s\S]*?^\1/gm, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/`[^`\n]*`/g, (m) => m.replace(/./g, ' '))
  const refs = []
  const re = /!?\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
  let m
  while ((m = re.exec(body))) {
    const value = m[1].trim()
    if (!value || EXTERNAL.test(value)) continue
    refs.push({ value, line: lineOf(body, m.index) })
  }
  return refs
}

// Markdown のリンクは GitHub 上で読まれるので、フォルダへのリンクも有効 (index.html がなくてよい)。
// / 始まりは GitHub ではリポジトリのルートからのパスになる
export function resolveMarkdownRef(fromFile, value, exists, isDir) {
  const clean = safeDecode(value.split(/[?#]/)[0])
  if (clean === null) return { ok: false, reason: '不正なパーセントエンコード (% の後に 16 進数 2 桁がない)' }
  if (!clean) return { ok: true }
  const target = clean.startsWith('/') ? posix.normalize(clean.slice(1) || '.') : posix.normalize(posix.join(posix.dirname(fromFile), clean))
  if (target.startsWith('..')) return { ok: false, reason: 'リポジトリの外を指している' }
  const path = target.replace(/\/+$/, '') || '.'
  return exists(path) || isDir(path) ? { ok: true } : { ok: false, reason: `参照先 ${path} が存在しない` }
}

// トップの一覧に出る作品フォルダ。ルートの index.html と同じく、. と _ で始まるフォルダは除く
export function appDirs(files) {
  const dirs = new Set()
  for (const f of files) {
    const m = f.match(/^([^/]+)\/index\.html$/)
    if (m && !/^[._]/.test(m[1])) dirs.add(m[1])
  }
  return [...dirs].sort()
}

export const APP_REQUIRED_FILES = ['README.md', 'sitemap.xml']

// 作品フォルダの必須ファイルと、HTML ページが sitemap.xml に載っているかを調べる。
// sitemapXml は <app>/sitemap.xml の中身 (なければ null)
export function checkAppDir(dir, files, sitemapXml) {
  const errors = []
  const exists = (p) => files.includes(p)
  for (const name of APP_REQUIRED_FILES) {
    if (!exists(`${dir}/${name}`)) errors.push(`${name} がない (作品フォルダに置くファイルは .claude/skills/new-app/SKILL.md)`)
  }
  if (sitemapXml === null) return errors
  const listed = new Set(sitemapTargets(sitemapXml).map((t) => sitemapFile(t.url)).filter(Boolean))
  for (const f of files) {
    if (f.startsWith(`${dir}/`) && f.endsWith('.html') && !listed.has(f)) {
      errors.push(`${f} が ${dir}/sitemap.xml に載っていない`)
    }
  }
  return errors
}

const FOREIGN_SCRIPT = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3\u0400-\u04FF]/
const CONFLICT = /^(<{7}|>{7})( |$)/

export function checkText(text) {
  const errors = []
  text.split('\n').forEach((line, i) => {
    if (FOREIGN_SCRIPT.test(line)) errors.push({ line: i + 1, message: '日本語・英語以外の文字 (ハングル・キリル文字) が混ざっている' })
    if (CONFLICT.test(line)) errors.push({ line: i + 1, message: 'コンフリクトマーカーが残っている' })
  })
  return errors
}

function nodeCheck(file) {
  const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  return r.status === 0 ? null : (r.stderr || '').trim().split('\n').slice(0, 5).join('\n')
}

function checkInlineScript(script) {
  if (!script.module) {
    try {
      new vm.Script(script.code)
      return null
    } catch (e) {
      return e.message
    }
  }
  const dir = mkdtempSync(join(tmpdir(), 'check-'))
  try {
    const file = join(dir, 'inline.mjs')
    writeFileSync(file, script.code)
    return nodeCheck(file)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export function run(root) {
  const files = walk(root)
  const fileSet = new Set(files)
  const exists = (p) => fileSet.has(p)
  const dirSet = new Set(['.'])
  for (const f of files) for (let d = posix.dirname(f); d !== '.'; d = posix.dirname(d)) dirSet.add(d)
  const isDir = (p) => dirSet.has(p)
  const errors = []
  const add = (file, line, message) => errors.push(`${file}${line ? ':' + line : ''} ${message}`)

  for (const file of files) {
    const ext = extname(file).toLowerCase()
    if (!TEXT_EXTS.has(ext)) continue
    const text = readFileSync(join(root, file), 'utf8')
    for (const e of checkText(text)) add(file, e.line, e.message)

    if (ext === '.js' || ext === '.mjs') {
      const err = nodeCheck(join(root, file))
      if (err) add(file, 0, `構文エラー:\n${err}`)
    }

    if (ext === '.html') {
      for (const message of checkHtmlHead(text)) add(file, 0, message)
      for (const s of inlineScripts(text)) {
        const err = checkInlineScript(s)
        if (err) add(file, s.line, `<script> の構文エラー: ${err}`)
      }
      for (const ref of [...localRefs(text), ...inlineStyleRefs(text)]) {
        const r = resolveRef(file, ref.value, exists)
        if (!r.ok) add(file, ref.line, `${ref.value}: ${r.reason}`)
      }
    }

    if (ext === '.css') {
      for (const ref of cssRefs(text)) {
        const r = resolveRef(file, ref.value, exists)
        if (!r.ok) add(file, ref.line, `${ref.value}: ${r.reason}`)
      }
    }

    if (ext === '.md') {
      for (const ref of markdownRefs(text)) {
        const r = resolveMarkdownRef(file, ref.value, exists, isDir)
        if (!r.ok) add(file, ref.line, `${ref.value}: ${r.reason}`)
      }
    }

    if (posix.basename(file) === 'sitemap.xml') {
      for (const t of sitemapTargets(text)) {
        const target = sitemapFile(t.url)
        if (!target) add(file, t.line, `${t.url}: ${SITE_PREFIX} 配下の URL ではない`)
        else if (!exists(target)) add(file, t.line, `${t.url}: 対応するファイル ${target} が存在しない`)
      }
    }
  }

  for (const dir of appDirs(files)) {
    const sitemap = exists(`${dir}/sitemap.xml`) ? readFileSync(join(root, dir, 'sitemap.xml'), 'utf8') : null
    for (const message of checkAppDir(dir, files, sitemap)) add(`${dir}/`, 0, message)
  }
  return { files: files.length, errors }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
  if (!existsSync(join(root, '.git')) && !existsSync(join(root, 'index.html'))) {
    console.error('リポジトリのルートが見つからない')
    process.exit(2)
  }
  const { files, errors } = run(root)
  for (const e of errors) console.log(e)
  console.log(errors.length ? `\n${errors.length} 件の問題 (${files} ファイルを検査)` : `問題なし (${files} ファイルを検査)`)
  process.exit(errors.length ? 1 : 0)
}
