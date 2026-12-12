#!/usr/bin/env node
// Bash の PreToolUse フック。次のコマンドを実行前に止める (deny)。
//   1. master / main への直接 push と、ブランチ名を書かない push を master 上で実行すること
//   2. force push (--force / -f / +refspec)。--force-with-lease は止めない
//   3. マージのうち、gh pr merge・自動マージ (auto_merge)・squash 以外の方式・確認した head の SHA を指定しないもの・
//      CI が通っていないもの・人の確認が必要な変更 (.github/scripts/merge-policy.mjs が正本) を含むもの
// ユーザーがチャットでその PR のマージを明示的に承認したときだけ、
// コマンドの先頭に PORTFOLIO_HUMAN_APPROVED=<PR番号> を付けると 3 の「人の確認」だけを通す (それ以外の条件は常に確かめる)。
//
// 入力が読めないといった想定外のときは止めずに通す (フックの不具合で作業全体を止めないため)。
// マージの判定に失敗したときは止める (判定できないままマージしない)。
// node が無い環境や、フックが時間切れになった場合は Claude Code の仕様で止まらない点に注意する。

import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// 判定とフック自体。未コミットの変更があるあいだはマージさせない (手元で判定を緩めてからマージさせないため)
const GATE_PATHS = ['.github/scripts', '.github/workflows', '.claude/hooks', '.claude/settings.json', '.claude/settings.local.json']

// && || ; | & や改行で区切られたコマンドを 1 つずつに分ける。引用符の中の区切り文字では分けない
export function segments(command) {
  const out = []
  let cur = ''
  let quote = null
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = null
      cur += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
    } else if (ch === ';' || ch === '|' || ch === '&' || ch === '\n') {
      out.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur)
  return out.map((s) => s.trim().replace(/^[({]\s*/, '').replace(/\s*[)}]$/, '')).filter(Boolean)
}

// 先頭の環境変数の代入 (VAR=値) を env に分け、残りを単語の並びで返す。
// 先頭の単語で git / gh の呼び出しかを決める (heredoc の本文や文字列の中に同じ文字列があっても止めないため)
export function words(segment) {
  const all = segment.match(/"[^"]*"|'[^']*'|\S+/g)?.map((t) => t.replace(/^["']|["']$/g, '')) || []
  const env = {}
  let i = 0
  for (; i < all.length; i++) {
    const m = all[i].match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (!m) break
    env[m[1]] = m[2]
  }
  return { env, words: all.slice(i) }
}

const PROTECTED = /^(refs\/heads\/)?(master|main)$/

// push の問題を返す。問題がなければ null。currentBranch は refspec を書かない push の判定に使う
export function checkPush(segment, currentBranch) {
  const t = words(segment).words
  if (t[0] !== 'git') return null
  const i = t.indexOf('push')
  if (i < 0) return null
  const args = t.slice(i + 1)
  if (args.some((a) => a === '--force' || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(a) || (/^\+/.test(a) && a.length > 1))) {
    return 'force push は禁止 (必要なら --force-with-lease を使い、理由を説明する)'
  }
  const positional = args.filter((a) => !a.startsWith('-'))
  const refspecs = positional.slice(1)
  for (const r of refspecs) {
    const dst = r.includes(':') ? r.split(':').pop() : r
    if (PROTECTED.test(dst) || (r === 'HEAD' && PROTECTED.test(currentBranch || ''))) {
      return 'master / main へ直接 push しない。作業ブランチ (claude/<作業内容>) に push して PR を作る'
    }
  }
  if (refspecs.length === 0 && !args.includes('--tags') && PROTECTED.test(currentBranch || '')) {
    return 'master / main をチェックアウトしたまま push しない。作業ブランチを切ってから push する'
  }
  return null
}

// マージの呼び出しなら { kind, slug, number, method, sha, approved } を返す。それ以外は null
export function parseMerge(segment) {
  const { env, words: t } = words(segment)
  if (t[0] === 'gh' && t[1] === 'pr' && t[2] === 'merge') return { kind: 'pr-merge' }
  if (t[0] !== 'gh' || !t.includes('api')) return null
  const m = segment.match(/repos\/([^/\s"']+)\/([^/\s"']+)\/pulls\/(\d+)\/(merge|ccr\/auto_merge)\b/)
  if (!m) return null
  // 読み取り (GET) と自動マージの解除 (DELETE) はマージではない
  if (!/(-X|--method)(\s+|=)?["']?PUT\b/i.test(segment)) return null
  const number = Number(m[3])
  return {
    kind: m[4] === 'merge' ? 'merge' : 'auto-merge',
    slug: `${m[1]}/${m[2]}`,
    number,
    method: (segment.match(/merge_method=["']?(\w+)/) || [])[1] || null,
    sha: (segment.match(/\bsha=["']?([0-9a-f]{40})\b/) || [])[1] || null,
    approved: Number(env.PORTFOLIO_HUMAN_APPROVED) === number,
  }
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function currentBranch(cwd) {
  try {
    return git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])
  } catch {
    return ''
  }
}

async function checkMerge(merge, cwd) {
  if (merge.kind === 'pr-merge') return 'gh pr merge は使わない。/ship の手順 (gh api の PUT) でマージする'
  if (merge.kind === 'auto-merge') return '自動マージ (auto_merge) は使わない。有効にした後の push を確かめられないため'
  if (merge.method !== 'squash') return 'マージは squash だけ (-f merge_method=squash を付ける)'
  if (!merge.sha) return '確認した head のコミットを -f sha=<40 桁の SHA> で指定する (確認後に push されたコミットをマージしないため)'
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
  try {
    const dirty = git(root, ['status', '--porcelain', '--', ...GATE_PATHS])
    if (dirty) return `判定やフックに未コミットの変更があるあいだはマージしない:\n${dirty}`
  } catch (e) {
    return `作業ツリーの状態を確かめられない: ${e.message}`
  }
  let policy
  try {
    policy = await import(pathToFileURL(join(root, '.github', 'scripts', 'merge-policy.mjs')).href)
  } catch (e) {
    return `マージの判定スクリプトを読み込めない: ${e.message}`
  }
  try {
    const ci = policy.fetchCi(merge.slug, merge.number)
    if (ci.pr.head.sha !== merge.sha) return `指定した sha が PR の最新のコミット (${ci.pr.head.sha}) と違う。最新を確かめ直す`
    if (ci.state !== 'success') return `CI が通っていない (状態: ${ci.state})。完了と成功を確かめてからマージする`
    if (ci.pr.mergeable === false) return 'コンフリクトがある。master を取り込んで解消してからマージする'
    if (merge.approved) return null
    const verdict = policy.classify(policy.fetchPrFiles(merge.slug, merge.number))
    if (verdict.needsHuman) {
      return [
        '人の確認が必要な変更を含むため自動マージしない (AGENTS.md「人の確認が必要な変更」)。',
        ...verdict.reasons.map((r) => `- ${r}`),
        'PR を開いたまま、ユーザーに確認を依頼して止まる。',
      ].join('\n')
    }
    return null
  } catch (e) {
    return `マージしてよいか判定できなかった: ${e.message}`
  }
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }),
  )
}

async function main() {
  let input
  try {
    input = JSON.parse(
      await new Promise((res) => {
        let s = ''
        process.stdin.on('data', (c) => (s += c))
        process.stdin.on('end', () => res(s))
      }),
    )
  } catch {
    return
  }
  const command = input?.tool_input?.command
  // \b を付けない: auto_merge や merge_method の _ は単語の文字なので、\bmerge\b では引っかからない
  if (typeof command !== 'string' || !/push|merge/.test(command)) return
  const cwd = input.cwd || process.cwd()
  for (const seg of segments(command)) {
    const pushProblem = /\bpush\b/.test(seg) ? checkPush(seg, currentBranch(cwd)) : null
    if (pushProblem) return deny(pushProblem)
    const merge = parseMerge(seg)
    if (merge) {
      const problem = await checkMerge(merge, cwd)
      if (problem) return deny(problem)
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {})
}
