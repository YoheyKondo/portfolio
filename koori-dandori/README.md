# コオリダンドリ

冷凍の作り置きをまとめて作るための段取り表メーカー。料理とコンロの口数を選ぶと、並行作業の順番・買い物リスト・冷凍日入りのラベルを作ります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ）
- 入力内容はブラウザの localStorage にだけ保存し、外部へ送信しません
- 想定の公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/koori-dandori/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ・料理選択・段取り表・買い物リストとラベル） |
| `assets/recipes.js` | 料理データ（2人分基準）とおすすめセット |
| `assets/app.js` | 段取りの組み立て（貪欲法）・タイマー・リスト生成 |
| `assets/style.css` | 見た目 |
| `guide/*.html` | 検索流入用の解説ページ |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け（Search Console から送信する） |

## 公開手順（GitHub Pages）

このフォルダはリポジトリ `YoheyKondo/portfolio` の中にあり、収益化向けのアプリはアプリごとにフォルダを分けて置きます。

1. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（初回だけ。以後はほかのアプリのフォルダも同じ設定で公開される）
2. 数分後に `https://yoheykondo.github.io/portfolio/koori-dandori/` で表示されることを確認する
3. Google Search Console にサイトを登録し、`sitemap.xml` を送信する

補足：`robots.txt` はドメインのルートでしか効かないため、このフォルダには置いていません。必要になったら、ユーザーサイト（`YoheyKondo.github.io` リポジトリ）のルートに置いてください。

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップ（`top`）、結果画面の下（`done`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：料理選択画面、段取り表（調理中の誤タップを防ぐため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、`yoheykondo.github.io/portfolio/koori-dandori/` のようなサブパスでは置けません。ユーザーサイト（`YoheyKondo.github.io` リポジトリ）のルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典

- 農林水産省「消費者の部屋」家庭で冷凍する場合のポイント：https://www.maff.go.jp/j/heya/sodan/1810/01.html
