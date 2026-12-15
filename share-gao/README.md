# シェアガオ

ブログ記事やサービス紹介ページのシェア画像（OGP画像、1200×630）を、ブラウザの中だけで作るツール。タイトル・ラベル・サイト名・配色・書体・背景画像を選ぶと、その場で画像を描き、SNS や検索結果で使われやすい3つの形（横長 1.91:1 と 2:1・正方形・120px の小さいサムネイル）で文字が切れないか、縮めても読めるかを判定します。日本語の行頭禁則（句読点や閉じ括弧を行頭に置かない）で折り返し、PNG と `<meta>` タグを書き出せます。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した文字や選んだ画像はブラウザの中だけで扱い、外部へ送信しません。localStorage に保存するのは入力した文字と設定だけで、背景画像は保存しません
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/share-gao/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・作る `#make`・確かめる `#check`・サイズ早見表 `#sizes`） |
| `assets/core.js` | 画面に依存しない処理：禁則つきの折り返し、文字の大きさの調整、配置の計算、3つの形での切れ判定、コントラスト比、`<meta>` タグの組み立て、入力の正規化 |
| `assets/app.js` | 画面の切り替え・Canvas への描画・判定の表示・書体の読み込み・PNG の書き出し・localStorage |
| `assets/style.css` | 見た目 |
| `guide/ogp-image-size.html` | 解説：シェア画像（OGP画像）のサイズと、切れない作り方 |
| `guide/title-linebreak.html` | 解説：シェア画像のタイトルの改行（禁則）と、縮めても読める文字の大きさ |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- 画像は 1200×630 の Canvas に描く。書体はリポジトリの `fonts/`（SIL Open Font License）から必要なときだけ読み込む
- 折り返し：半角英数字の続きは1語として扱い、途中で折らない（1語で1行に入りきらないときだけ文字単位で折る）。閉じ括弧・句読点・小書きの仮名・長音記号・中点・「！」「？」・繰り返し記号は行頭に置かず、前の行の最後の字ごと次の行へ送る（追い出し）。開き括弧は行末に置かない。入力の改行はそのまま使う
- 文字の大きさ：指定した最大の大きさから2pxずつ小さくし、3行に収まる大きさを探す。最小の40pxでも収まらないときは3行目の末尾を「…」で切る
- 切れ判定：横長は全体と中央の 1200×600（2:1）、正方形は中央の 630×630 を残る範囲として、各要素が「残る・端に近い（12px 未満）・一部切れる・見えない」のどれかを判定する
- 小さいサムネイル：正方形を 120px に縮めたときのタイトルの文字の大きさ（元の px × 120 ÷ 630）を計算し、約11px 以上を「読める目安」とする
- コントラスト：WCAG 2 の相対輝度の式でコントラスト比を出し、4.5:1 未満のときに知らせる（背景画像を使うときは目安）

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `share-gao/` にこのフォルダの中身を置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/share-gao/` で表示されることを確認する
4. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/share-gao/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの末尾（`top-bottom`）、サイズ早見表の末尾（`sizes-bottom`）、解説記事の導入後と末尾（`guide/*.html` の `article-top` / `article-bottom`）
  - 置かない：作る画面と確かめる画面（入力した文字や選んだ画像を表示し、書き出す画面のため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、`yoheykondo.github.io/portfolio/share-gao/` のようなサブパスでは置けません。ユーザーサイト（`YoheyKondo.github.io` リポジトリ）のルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- Meta for Developers「Images in Link Shares」：https://developers.facebook.com/docs/sharing/webmasters/images
- X Developer「Summary Card with Large Image」：https://dev.twitter.com/cards/types/summary-large-image
- The Open Graph protocol：https://ogp.me/
- W3C「Requirements for Japanese Text Layout 日本語組版処理の要件」：https://www.w3.org/TR/jlreq/
