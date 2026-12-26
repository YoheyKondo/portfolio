# ナガレミハリ

GitHub Actions 向けのワークフロー（YAML）を貼るかファイルを選ぶと、ブラウザの中だけで点検し、危ない書き方を危険度（高い・中くらい・参考）別に示して、直した例を差分で出すツール。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力内容はブラウザの中だけで処理し、外部へ送信しません。保存は、利用者が「貼った内容をこの端末に残す」をオンにしたときだけ localStorage に
- 結果は目安で、見落としや当てはまらない指摘がありうること、安全の保証ではないことを画面に明記している
- アプリ名・ロゴに GitHub の名前やマークは使わない（説明で「GitHub Actions 向け」と書くだけ）
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/nagare-mihari/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・点検する `#check`・点検結果 `#result`） |
| `assets/yaml.js` | YAML の読み取り（ワークフローで使う範囲。行番号つきの木にする） |
| `assets/rules.js` | 点検ルール、直した例の編集、行ごとの差分（Myers の方法）、結果の文章化 |
| `assets/app.js` | 画面の切り替え・入力・ファイルの読み込み・表示・コピー・localStorage |
| `assets/style.css` | 見た目 |
| `guide/script-injection.html` | 解説：スクリプト注入と環境変数を使った直し方 |
| `guide/kiken-trigger.html` | 解説：pull_request_target・workflow_run・issue_comment |
| `guide/sha-kotei.html` | 解説：アクションを SHA で固定する理由、actions/checkout の版と persist-credentials |
| `guide/permissions.html` | 解説：permissions（GITHUB_TOKEN）を必要な分だけにする |
| `guide/timeout-concurrency.html` | 解説：timeout-minutes と concurrency |
| `about.html` | サイトについて・GitHub と無関係である旨・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |
| `tests/` | `yaml.js` と `rules.js` の単体テスト |

## 点検のしかた（メモ）

| ルール | 危険度 | 見るもの |
| --- | --- | --- |
| スクリプト注入 | 高い | `run:` と actions/github-script の `script:` の中の `${{ }}` に、外の人が書ける値（GitHub の資料の一覧の終わり方 ＋ workflow_run の `head_branch`）がある |
| pull_request_target | 高い / 中くらい | プルリクエストのコードを取り出す（checkout の `ref:`・`repository:`、`gh pr checkout` など）なら高い、使っているだけなら中くらい |
| workflow_run | 高い / 中くらい / 参考 | 元のコミットの取り出し、成果物の取り込み、それ以外 |
| issue_comment | 高い / 中くらい / 参考 | プルリクエストのコードの取り出し、コメントした人の確認（`author_association` など）のあり・なし |
| SHA で固定していない | 高い / 中くらい / 参考 | `actions/`・`github/` のタグ・ブランチは参考、それ以外のタグは中くらい、ブランチは高い |
| permissions | 高い / 中くらい / 参考 | `write-all` は高い、先頭になく書いていないジョブがあれば中くらい、2ジョブ以上で先頭に書き込みがあれば参考 |
| actions/checkout | 参考 | 大きい版が最新（`CHECKOUT_LATEST`）より古い、`persist-credentials: false` がない |
| timeout-minutes | 参考 | `runs-on` があるジョブに `timeout-minutes` がない |
| concurrency | 参考 | push・pull_request・pull_request_target で動くのに、どこにも `concurrency` がない |

- YAML は、ブロックのマップ・リスト、引用符、`|` と `>`、`[ ]` と `{ }`、アンカーと別名を読む。「? 」で始まるキーは読まない。同じキーが2回あれば中くらいの指摘にする
- 直した例は、元の行を部分的に書き換える・行を足す編集として作り、指摘ごとの差分と、まとめて当てた差分を出す
- SHA は手元で調べられないので、直した例では `<コミットのSHA（40桁）>` と書き入れる場所を示す
- run のシェルが bash・sh なら `"${名前}"`、PowerShell（Windows のランナーの既定を含む）なら `$env:名前` で読み出す例にする。そのほかのシェルと、`env:` が `{ }` の書き方の手順は、直した例を作らない
- 最新の actions/checkout の大きい版は `assets/rules.js` の `CHECKOUT_LATEST`（2026年12月に v7 と確認）。新しい版が出たら更新する

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `nagare-mihari/` にこのフォルダの中身を置く
2. 数分後に `https://yoheykondo.github.io/portfolio/nagare-mihari/` で表示されることを確認する
3. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/nagare-mihari/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの下部（`top`）、点検結果の最下部（`result-bottom`）、指摘の詳しい説明の横（`detail-side`、狭い画面では説明の下）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：貼り付けの画面と、点検結果の数・指摘の一覧の間（貼った YAML を扱う流れを分けないため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスのこのフォルダには置けません
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- GitHub Docs「Script injections」：https://docs.github.com/en/actions/concepts/security/script-injections
- GitHub Docs「Secure use reference」：https://docs.github.com/en/actions/reference/security/secure-use
- GitHub Docs「Securely using pull_request_target」：https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target
- GitHub Docs「Workflow syntax for GitHub Actions」：https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax
- GitHub Docs「Actions limits」：https://docs.github.com/en/actions/reference/limits
- GitHub Docs「Controlling permissions for GITHUB_TOKEN」：https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/controlling-permissions-for-github_token
- GitHub Changelog「pull_request_target blocked by default December 2」：https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/
- GitHub Changelog「Node 20 is no longer available in GitHub Actions」：https://github.blog/changelog/2026-09-23-node-20-is-no-longer-available-in-github-actions/
- actions/checkout（README・リリース一覧）：https://github.com/actions/checkout
