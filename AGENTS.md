# AGENTS.md

`YoheyKondo/portfolio`（ポートフォリオと、収益化を狙う小さな静的 Web アプリの置き場）で作業する AI エージェント向けの指示書。

**このリポジトリでは、Claude が PR の作成 → セルフレビュー → マージまで自分の判断で進めてよい**（2026-12-12 ユーザー決定）。
ただし下の「人の確認が必要な変更」を含む PR はマージせず、ユーザーに確認を依頼して止まる。

## 構成

- GitHub Pages（`master` の root）で公開している: `https://yoheykondo.github.io/portfolio/`。master に入った変更はそのまま公開される
- サーバーなし・ビルドなし。HTML / CSS / JavaScript だけで作り、公開するページは外部のパッケージを読み込まない
- `package.json` の devDependencies は lint・単体テスト・E2E テストのためだけに使う（2026-12-15 ユーザー決定、E2E は 2027-01-02 ユーザー決定）。`node_modules/` はコミットしない
- ルートの `index.html`: プロフィールとアプリ一覧。一覧は GitHub API でルート直下のフォルダを列挙し、各フォルダの `index.html` の `<title>` と `<meta name="description">` を表示する（`.` や `_` で始まるフォルダは出さない）。分類（仕事・開発／暮らし／趣味・ゲーム）はファイル内の `CATEGORY` で決め、載っていないフォルダは「そのほか」に出す
- アプリはルート直下にフォルダを分けて置く（例: `koori-dandori/`）。各フォルダの `README.md` が人間向けの資料
- ルートの `README.md`: GitHub で読むプロフィール。作品一覧（手で書く表）とリポジトリの構成も載せている。作品を公開したときの更新は `/new-app` スキル
- `fonts/`: 同梱フォント（OFL）。どのアプリからも相対パスで読む（index.html がないのでトップの一覧には出ない）
- `ugoki/`: 部位に分けたキャラの絵を動かす共通ライブラリ（髪や裾の揺れ・呼吸・まばたき）。作品ではないのでトップの `index.html` の `NOT_APPS` に入れて一覧から外す（GitHub Pages が README.md を index.html にして公開するため）。試験台は `ugoki/demo.html`、絵を描く人向けの素材の決まりは `ugoki/sozai/README.md`
- `docs/`: 作品をまたぐ設計書（例: [ゲームの絵を合言葉の人にだけ渡す仕組み](docs/game-art-gate.md)）。`index.html` と `README.md` を置かないので、トップの一覧には出ない
- `<app>/tests/`: アプリのロジック（`assets/` の計算・判定の部分）の単体テスト。`node:test` で書き、`*.test.mjs` という名前にする
- `<app>/e2e/`: 画面を通しで試す E2E テスト（Playwright、`*.spec.mjs`）。手元の Mac で動かし、CI には入れない（2027-01-02 ユーザー決定「CIは不要」）。今は `tatekumi-cho/e2e/` だけ
- `.github/scripts/`: 検査スクリプト（Node.js 標準モジュールのみ）。`.claude/`: Claude Code のルール・スキル・フック

## 作業内容ごとに読むもの

Claude Code はルールを対象ファイルに触れたときに、スキルを必要なときに自動で読み込む。
**ほかのエージェントは、該当する作業の前にリンク先を読むこと。**

| 作業                                                | 読むもの                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------- |
| HTML / CSS / JavaScript の変更                      | [.claude/rules/frontend.md](.claude/rules/frontend.md)               |
| `.github/`・`.claude/`・`CLAUDE.md`・`AGENTS.md` の変更 | [.claude/rules/tooling.md](.claude/rules/tooling.md)                 |
| アプリ（フォルダ）の追加                            | [.claude/skills/new-app/SKILL.md](.claude/skills/new-app/SKILL.md)   |
| 画面のデザイン（作る・作り直す）                    | [.claude/skills/design/SKILL.md](.claude/skills/design/SKILL.md)     |
| 画面の確認（スクリーンショット）                    | [.claude/skills/design-review/SKILL.md](.claude/skills/design-review/SKILL.md) |
| コミット・PR 作成・セルフレビュー・マージ           | [.claude/skills/ship/SKILL.md](.claude/skills/ship/SKILL.md)         |
| アプリへの広告・アフィリエイトの追加                | そのアプリの `README.md`（例: `koori-dandori/README.md`「広告を入れるとき」） |

## コマンド

| コマンド                                        | 内容                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `node .github/scripts/check.mjs`                | 静的検査（JS の構文、HTML の必須要素、HTML・CSS・Markdown の相対リンク切れ、sitemap の URL、作品フォルダの README.md・sitemap.xml とページの載せ漏れ、文字化け、コンフリクトマーカー） |
| `npm ci`                                        | lint とテストに使う開発用パッケージを入れる（最初に 1 回）                                             |
| `npm run lint`                                  | ESLint（JS）・Stylelint（CSS）・html-validate（HTML）・markdownlint（Markdown）                       |
| `npm test`                                      | 各アプリの単体テスト（`<app>/tests/*.test.mjs`）と、検査スクリプト・フックのテスト（`.github/scripts/*.test.mjs`） |
| `npm run e2e`                                   | ウタツヅリの E2E テスト（iPhone・iPad・Mac の Safari の画面）。先に `npx playwright install webkit` が要る。クラウドの作業場所ではブラウザを取り込めないので手元で動かす |
| `node .github/scripts/merge-policy.mjs <PR番号>` | 人の確認が必要な変更かの判定と CI の状態（`--wait` で CI の完了を待つ、`--local` でコミット済みの手元の差分を判定） |
| `python3 -m http.server 8000`                   | 手元での表示確認（`http://localhost:8000/`）                                                           |

**変更を終える前に `check.mjs`・`npm run lint`・`npm test` を通す。** CI（`.github/workflows/ci.yml`）も同じ 3 つを実行する。

## 全体の規約

- UI の文言・ドキュメント・コミットメッセージ・PR は**日本語**。コードコメントは日本語か英語で、ファイルの中でそろえる。日本語と英語以外の文字（ハングル・キリル文字など）を混ぜない
- 公開するページに、ビルドツール・外部ライブラリ・CDN を足さない。開発用パッケージを足すときは、広く使われているものに限る
- アプリのロジックを足したり変えたりしたら、`<app>/tests/` の単体テストも足す。ロジックのファイルは、末尾で `module.exports` に書き出してテストから `require` できる形にする
- 公開リポジトリなので、API キーなどの秘密情報や、ほかのリポジトリ・業務の固有情報を持ち込まない
- 仕様や見た目に複数の案がありうるとき、既存の決定を覆すとき、費用や外部サービスが絡むときは、着手前に AskUserQuestion で確認する。答えは「YYYY-MM-DD ユーザー決定」としてコミットメッセージや該当するルールに残す

## 書く場所ごとに書く内容

- **コードには How**: どう実現するかは、命名と構造でコード自体に表す
- **テストコードには What**: テスト名とアサーションには、何を保証するか（振る舞い・仕様）を書く
- **コミットログには Why**: なぜこの変更が必要か（背景・目的・判断の理由）を書く。何を変えたかは差分が示す
- **コードコメントには Why not**: なぜほかの方法を採らなかったか（却下した案・制約・落とし穴）を書く

## Git / PR / マージ

- 作業ブランチは `claude/<作業内容>`。`master` へ直接 commit・push しない
- コミットメッセージは `type(scope): 日本語の要約`（type は feat / fix / docs / style / refactor / test / ci / chore、scope はアプリのフォルダ名など）。本文には Why を書く。1 コミットに 1 つの論点
- PR の本文は `.github/pull_request_template.md` の節に沿って書く
- マージは **squash だけ**で、`gh api` の PUT に確認した head の SHA を付けて行う（`gh pr merge` と自動マージ（auto_merge）は使わない）。マージしてよい条件: 検査とテストが通る / CI が成功 / セルフレビューの結果を PR にコメントした / コンフリクトがない / 人の確認が必要な変更を含まない
- PR の購読（`subscribe_pr_activity`）や定期チェックインは設定しない。CI の結果は、マージの直前にそのターンの中で完了を待って確かめる
- 手順の詳細は `/ship` スキル

## 人の確認が必要な変更

次を含む PR は、セルフレビューまで済ませて PR を開いたままにし、ユーザーに確認を依頼して止まる（2026-12-12 ユーザー決定）。

1. **広告・外部送信・プライバシー**: 広告・アフィリエイト・アクセス解析のタグ、外部ドメインからの読み込み（フォント・画像・スクリプト・iframe など）や外部への送信、`about.html` などのプライバシーポリシー・外部送信の表記、`ads.txt`
2. **プロフィール**: ルートの `README.md` と `index.html`
3. **自動マージの仕組みそのもの**: `.github/scripts/`（判定・検査）・`.github/workflows/`（CI）・`.claude/hooks/`・`.claude/settings.json`（Claude が判定や検査を緩めてからマージできないようにするため）

判定の正本は `.github/scripts/merge-policy.mjs`。マージ API を呼んだときにもフックが同じ判定をする。
ユーザーがチャットでその PR のマージを明示的に承認したときだけ、マージのコマンドの先頭に `PORTFOLIO_HUMAN_APPROVED=<PR番号>` を付けて実行する。
