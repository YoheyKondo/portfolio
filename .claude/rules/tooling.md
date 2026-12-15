---
paths:
  - '.github/**'
  - '.claude/**'
  - 'CLAUDE.md'
  - 'AGENTS.md'
---

# ツールと Claude の設定の規約

## GitHub Actions

- `uses:` はコミット SHA で固定し、行末にバージョンをコメントで書く（例: `actions/checkout@<SHA> # v7.0.1`）。更新するときは `git ls-remote --tags <リポジトリ>` でタグが指すコミットを確かめる。Dependabot が週 1 回まとめて更新 PR を作る
- `permissions` は `contents: read` から始め、必要な権限だけを足す。シークレットを使うジョブを足すときはユーザーに確認する
- ジョブには `timeout-minutes` を付け、実行時間を短く保つ

## 検査スクリプト（`.github/scripts/`）

- Node.js の標準モジュールだけで書く（lint の開発用パッケージにも依存させない。CI の最初の手順なので `npm ci` が失敗しても動くように）
- 検査や判定を足したら、`scripts.test.mjs` にテストを足す
- 既存のファイルが通らない検査を足すときは、同じ PR で既存のファイルを直す

## Claude のルール・スキル（`CLAUDE.md`・`AGENTS.md`・`.claude/`）の編集

- 1 つの指示は 1 か所にだけ書き、ほかの場所からはリンクで参照する（同じ指示を写すと、片方だけ直されて食い違う）
- 指示には適用範囲（いつ・どのファイルに効くか）を書く
- 編集の前にファイル全体を読み、追記だけで済ませない。方針を変えたら古い記述は消す
- ユーザーの決定は「YYYY-MM-DD ユーザー決定」と日付をつけて書く
- スキルの `description` には、何をするかと使う場面を書く。`SKILL.md` の本文は 100 行程度に収め、長い資料は同じフォルダの別ファイルに分ける
- `.github/scripts/`・`.github/workflows/`・`.claude/hooks/`・`.claude/settings.json` の変更は人の確認が必要な変更（AGENTS.md）
