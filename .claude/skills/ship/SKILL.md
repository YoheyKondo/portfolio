---
name: ship
description: portfolio リポジトリの変更をコミットし、PR 作成 → セルフレビュー → CI の確認 → squash マージまで進める手順。変更を終えて PR を出すとき、「PR を作って」「マージまで進めて」と言われたときに使う。
---

# 変更を PR にしてマージするまで

規約の正本は AGENTS.md の「Git / PR / マージ」と「人の確認が必要な変更」。ここには手順だけを書く。
`<N>` は PR 番号、`<branch>` は作業ブランチ（`claude/<作業内容>`）。

## 1. コミット前の確認

```bash
node .github/scripts/check.mjs
node --test .github/scripts/*.test.mjs
git status && git diff
```

- 画面に関わる変更は、`python3 -m http.server 8000` で配信し、Playwright で幅 375px と 1280px のスクリーンショットを撮って崩れを確かめる（コンソールのエラーも見る）
- 目的と関係ない変更が混ざっていたら、別のコミットか別の PR に分ける

## 2. コミットと push

- メッセージは `type(scope): 日本語の要約`。本文に Why を書く
- `git push -u origin <branch>`（失敗したら間隔を空けて 4 回まで再試行）

## 3. PR の作成

本文は `.github/pull_request_template.md` の節に沿って一時ファイルに書き、API で作る。

```bash
gh api repos/YoheyKondo/portfolio/pulls -f title='<コミットと同じ形式>' -f head='<branch>' -f base=master -F body=@<本文のファイル>
```

## 4. セルフレビュー

1. `git diff origin/master...HEAD` で差分を**全部**読む（要約や一部だけで済ませない）
2. 下の観点で確かめ、直すものがあれば直して commit・push し、1 からやり直す
   - 目的どおりに動くか。壊れる入力（空、保存値の破損、極端な値）で画面が止まらないか
   - `.claude/rules/frontend.md` の規約（相対パス、エスケープ、localStorage の扱い、アクセシビリティ）
   - 外部送信・広告・プライバシー・プロフィールに触れていないか（触れていれば 6 で止まる）
   - ドキュメント（アプリの README.md、sitemap.xml、AGENTS.md）が変更に追いついているか
   - 規模が大きい変更は `/code-review` スキルも使う
3. 結果を PR にコメントする（確認したこと・直したこと・確認できなかったこと。末尾に Claude Code が書いたことが分かる署名を付ける）

```bash
gh api repos/YoheyKondo/portfolio/issues/<N>/comments -F body=@<コメントのファイル>
```

## 5. CI とマージの判定

購読や定期チェックインは使わず、このターンの中で CI の完了を待つ。

```bash
node .github/scripts/merge-policy.mjs <N> --wait
```

- 終了コード 0: マージしてよい。7 へ
- CI が失敗: ログを見て原因を直し、4 からやり直す（テストを飛ばして通さない）
- コンフリクト: `git fetch origin master && git merge origin/master` で解消し、検査を通して push し、4 からやり直す
- 人の確認が必要: 6 へ

## 6. 人の確認が必要なとき

PR を開いたまま止まり、ユーザーに PR の URL・該当した区分・確認してほしい点を伝える。
ユーザーがチャットでその PR のマージを明示的に承認したら、7 のコマンドの先頭に `PORTFOLIO_HUMAN_APPROVED=<N> ` を付けてマージする。

## 7. マージ

```bash
gh api -X PUT repos/YoheyKondo/portfolio/pulls/<N>/merge -f merge_method=squash -f sha=<5 で表示された head の SHA> -f commit_title='<PR のタイトル> (#<N>)'
```

- `sha` は 5 で確かめたコミット（40 桁）。確認の後に push したなら 5 からやり直す
- `gh pr merge` と自動マージ（auto_merge）は使わない（フックが止める）
- 作業ブランチはマージ時に GitHub が自動で消す（リポジトリ設定 `delete_branch_on_merge`）
- `git fetch origin master` でマージされたことを確かめ、PR の URL とマージ結果をユーザーに伝える
- フックに止められたら、理由を読んで条件を満たしてから再実行する。フックを外したり迂回したりしない
