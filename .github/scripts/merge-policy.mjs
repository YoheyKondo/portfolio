#!/usr/bin/env node
// PR を Claude が自分の判断でマージしてよいかを決める (この判定の正本)。
// 区分は 2026-12-12 ユーザー決定 (AGENTS.md「人の確認が必要な変更」)。
// 「自動マージの仕組みそのもの」は、Claude が判定を緩めてからマージできないように追加した区分。
//
// 使い方:
//   node .github/scripts/merge-policy.mjs <PR番号>          PR の判定と CI の状態
//   node .github/scripts/merge-policy.mjs <PR番号> --wait   CI が終わるまで待ってから判定 (最大 20 分)
//   node .github/scripts/merge-policy.mjs --local [base]    手元の差分の判定 (base の既定は origin/master)
// 終了コード: 0 = 自動マージしてよい / 1 = 人の確認が必要、または CI が通っていない / 2 = 判定できない

import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

// パスで決まるもの。名前の変更は変更前と変更後の両方で見る
const PATH_RULES = [
  { re: /^README\.md$/, reason: 'プロフィール (ルートの README.md)' },
  { re: /^index\.html$/, reason: 'プロフィール (ルートの index.html)' },
  { re: /(^|\/)about\.html$/, reason: 'プライバシーポリシー・外部送信の表記 (about.html)' },
  { re: /(^|\/)privacy[^/]*\.html$/, reason: 'プライバシーポリシー' },
  { re: /(^|\/)(app-)?ads\.txt$/, reason: '広告 (ads.txt)' },
  { re: /^\.github\/(scripts|workflows)\//, reason: '自動マージの判定・検査・CI' },
  { re: /^\.claude\/hooks\//, reason: '自動マージを止めるフック' },
  { re: /^\.claude\/settings(\.local)?\.json$/, reason: 'Claude Code の権限・フック設定' },
]

// 追加された行 (+ で始まる行) で決まるもの。複数行にまたがるタグも拾えるよう、ファイルごとに追加行をつないだ文字列に掛ける
const ADDED_RULES = [
  {
    re: /adsbygoogle|googlesyndication|doubleclick\.net|googletagmanager|google-analytics|\bgtag\(|data-ad-client|amazon-adsystem|a8\.net|valuecommerce|moshimo|afl\.rakuten|clarity\.ms|connect\.facebook\.net|platform\.twitter\.com/i,
    reason: '広告・アフィリエイト・計測のタグ',
  },
  {
    re: /<(script|iframe|img|link|source|video|audio|embed|object|track)\b[^>]*\b(src|href|data|srcset)\s*=\s*["']?(https?:)?\/\//i,
    reason: '外部ドメインからの読み込み (外部送信にあたる)',
  },
  { re: /url\(\s*["']?(https?:)?\/\/|@import\s+["']?(url\()?["']?(https?:)?\/\//i, reason: 'CSS からの外部読み込み (外部送信にあたる)' },
  {
    re: /\b(fetch|sendBeacon|EventSource|WebSocket|XMLHttpRequest)\b[^\n]*["'`](https?|wss?):\/\//,
    reason: '外部への通信 (外部送信にあたる)',
  },
  { re: /\bimport\b[^;\n]*["'`](https?:)?\/\//, reason: '外部のモジュールの読み込み (外部送信にあたる)' },
  { re: /<form\b[^>]*\baction\s*=\s*["']?(https?:)?\/\//i, reason: '外部へのフォーム送信 (外部送信にあたる)' },
  { re: /\.src\s*=\s*["'`](https?:)?\/\//, reason: 'スクリプトからの外部読み込み (外部送信にあたる)' },
]

const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|svgz|woff2?|ttf|otf|pdf|zip)$/i
// 追加行の検査は公開されるファイルだけに掛ける。. で始まるフォルダ (.github / .claude) は Pages で配信されないうえ、
// 検査スクリプトやテストが検出パターンそのものを含むため
const PUBLISHED = (name) => !name.split('/').some((part) => part.startsWith('.'))

// files: [{ filename, previous_filename?, status, patch? }] (GitHub API の pulls/{n}/files と同じ形)
export function classify(files) {
  const reasons = []
  const add = (file, reason) => {
    const text = `${file}: ${reason}`
    if (!reasons.includes(text)) reasons.push(text)
  }
  for (const f of files) {
    for (const name of [f.filename, f.previous_filename].filter(Boolean)) {
      for (const rule of PATH_RULES) if (rule.re.test(name)) add(name, rule.reason)
    }
    if (!PUBLISHED(f.filename)) continue
    if (typeof f.patch !== 'string') {
      // 大きな差分は API が patch を省く。追加行を確かめられないので、判定できないものとして扱う
      if (!BINARY.test(f.filename) && f.status !== 'removed') add(f.filename, '差分を取得できず中身を判定できない')
      continue
    }
    const added = f.patch
      .split('\n')
      .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
      .map((line) => line.slice(1))
      .join('\n')
    for (const rule of ADDED_RULES) if (rule.re.test(added)) add(f.filename, rule.reason)
  }
  return { needsHuman: reasons.length > 0, reasons }
}

// git diff の出力をファイルごとの patch に分ける (API と同じ形にそろえる)
export function parseGitDiff(diff) {
  const files = []
  let cur = null
  let inHunk = false
  for (const line of diff.split('\n')) {
    // 呼び出し側は core.quotepath=off で実行するが、特殊な文字を含むパスは引用符で囲まれることがある
    const head = line.match(/^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/)
    if (head) {
      cur = { filename: head[2], status: 'modified', patch: '' }
      if (head[1] !== head[2]) cur.previous_filename = head[1]
      files.push(cur)
      inHunk = false
      continue
    }
    if (!cur) continue
    if (!inHunk) {
      if (line.startsWith('new file mode')) cur.status = 'added'
      else if (line.startsWith('deleted file mode')) cur.status = 'removed'
      else if (line.startsWith('Binary files')) delete cur.patch
      else if (line.startsWith('@@')) inHunk = true
    }
    if (inHunk) cur.patch += line + '\n'
  }
  return files
}

export function repoSlug() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim()
    const m = url.match(/github\.com[/:]([^/]+\/[^/]+?)(\.git)?$/)
    if (m) return m[1]
  } catch {}
  return 'YoheyKondo/portfolio'
}

function gh(path) {
  return JSON.parse(execFileSync('gh', ['api', '-H', 'Accept: application/vnd.github+json', path], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
}

export function fetchPrFiles(slug, number) {
  const files = []
  for (let page = 1; page <= 30; page++) {
    const batch = gh(`repos/${slug}/pulls/${number}/files?per_page=100&page=${page}`)
    files.push(...batch)
    if (batch.length < 100) return files
  }
  throw new Error('変更ファイルが多すぎて判定できない (3000 件超)')
}

// 'success' | 'pending' | 'failure' | 'none'
export function ciState(checkRuns) {
  if (!checkRuns.length) return 'none'
  if (checkRuns.some((r) => r.status !== 'completed')) return 'pending'
  return checkRuns.every((r) => ['success', 'neutral', 'skipped'].includes(r.conclusion)) ? 'success' : 'failure'
}

export function fetchCi(slug, number) {
  const pr = gh(`repos/${slug}/pulls/${number}`)
  const runs = gh(`repos/${slug}/commits/${pr.head.sha}/check-runs?per_page=100`).check_runs || []
  return { pr, runs, state: ciState(runs) }
}

function printCi({ pr, runs, state }) {
  console.log(`head: ${pr.head.sha} (マージでは -f sha= にこの値を渡す)`)
  console.log(`CI: ${state}`)
  for (const r of runs) console.log(`  - ${r.name}: ${r.status}${r.conclusion ? ' / ' + r.conclusion : ''}`)
  if (pr.state !== 'open') console.log(`PR の状態: ${pr.state}`)
  if (pr.mergeable === false) console.log('コンフリクトがある (mergeable: false)')
}

async function main(argv) {
  if (argv[0] === '--local') {
    const base = argv[1] || 'origin/master'
    const diff = execFileSync('git', ['-c', 'core.quotepath=off', 'diff', '--no-color', '-M', `${base}...HEAD`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    return report(classify(parseGitDiff(diff)))
  }
  const number = Number(argv[0])
  if (!Number.isInteger(number) || number <= 0) {
    console.error('使い方: merge-policy.mjs <PR番号> [--wait] | --local [base]')
    return 2
  }
  const slug = repoSlug()
  let ci = fetchCi(slug, number)
  if (argv.includes('--wait')) {
    const deadline = Date.now() + 20 * 60 * 1000
    while ((ci.state === 'pending' || ci.state === 'none') && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20000))
      ci = fetchCi(slug, number)
    }
  }
  const policy = report(classify(fetchPrFiles(slug, number)))
  printCi(ci)
  return policy === 0 && ci.state === 'success' && ci.pr.mergeable !== false ? 0 : 1
}

function report({ needsHuman, reasons }) {
  if (!needsHuman) {
    console.log('判定: 自動マージしてよい変更')
    return 0
  }
  console.log('判定: 人の確認が必要な変更 (自動マージしない)')
  for (const r of reasons) console.log(`  - ${r}`)
  return 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`判定できなかった: ${e.message}`)
      process.exit(2)
    },
  )
}
