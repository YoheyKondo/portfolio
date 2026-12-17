# URLエンコード

文字列を URL エンコード・デコードするツール。エンコードの方式は encodeURIComponent・encodeURI・RFC 3986（PHP の `rawurlencode()` と同じ）・フォーム形式（`application/x-www-form-urlencoded`、空白を `+`）から選べ、いまの入力のうち方式によって書き方が変わる文字を表で示します（比べる列には PHP の `urlencode()` も入れています）。デコードは UTF-8 だけを扱い、`+` を空白として読むかを選べ、壊れた `%` や UTF-8 として正しくないバイト列は例外にせず位置を示します。URL の分解（スキーム・ユーザー情報・ホストと Unicode の形・ポート・パスの区切り・クエリの各パラメーター・フラグメント）と、「キー=値」の行からのクエリ文字列の組み立てもできます。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した文字列と URL はブラウザの中だけで処理し、外部へ送信しません。localStorage に保存するのは設定（向き・方式・+ の読み方・空白の書き方・先頭の ?）だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/url-encode/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：方式ごとのエンコード、方式による違い、デコードと誤りの位置、Punycode の復号、URL とクエリの分解、クエリ文字列の組み立て |
| `assets/app.js` | 画面のつなぎ込み・コピー・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- エンコードは、方式ごとに「そのまま残す ASCII の文字」の表を持ち、それ以外を UTF-8 のバイトごとに `%XX`（大文字）にする。組み込みの `encodeURIComponent()` などは片割れのサロゲートで `URIError` を投げて位置がわからないため使わない。結果が組み込み関数・`URLSearchParams`・PHP と同じになることはテストと突き合わせで確かめている
  - encodeURIComponent：英数字と `- _ . ! ~ * ' ( )`
  - encodeURI：上に加えて `; / ? : @ & = + $ , #`
  - RFC 3986（rawurlencode）：英数字と `- _ . ~`
  - フォーム形式（URLSearchParams）：英数字と `* - . _`、空白は `+`
  - PHP の urlencode（比べる列だけ）：英数字と `- _ .`、空白は `+`
- デコードは、続いた `%XX` のバイト列を UTF-8 として読み、正しくない並び（途中で切れた並び・冗長な書き方・サロゲートの範囲・U+10FFFF を超える値）を U+FFFD に置き換える。置き換え方は `TextDecoder` と同じで、結果が一致することをテストで確かめている。`%` のあとに 16 進数 2 桁がないものは PHP の `urldecode()` と同じくそのまま残す
- URL の分解は `new URL()` で読んでから各部分を取り出す。URL API はホストを Punycode（xn--）でしか返さないため、RFC 3492 の復号を自前で行って Unicode の形を示す。クエリは `&` と最初の `=` で分け、同じキーも出てきた順に残す
- 文字列は 100 万文字、URL は 10 万文字、クエリを作る行は 1,000 行まで

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `url-encode/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/url-encode/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/url-encode/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- RFC 3986「Uniform Resource Identifier (URI): Generic Syntax」：https://www.rfc-editor.org/rfc/rfc3986
- RFC 3492「Punycode」：https://www.rfc-editor.org/rfc/rfc3492
- URL Standard（WHATWG、`application/x-www-form-urlencoded`）：https://url.spec.whatwg.org/
- MDN「encodeURIComponent()」：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/encodeURIComponent
- MDN「encodeURI()」：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/encodeURI
- MDN「URL」：https://developer.mozilla.org/en-US/docs/Web/API/URL
- MDN「URLSearchParams」：https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams
- PHP マニュアル「rawurlencode」：https://www.php.net/manual/en/function.rawurlencode.php
- PHP マニュアル「urlencode」：https://www.php.net/manual/en/function.urlencode.php
- PHP マニュアル「urldecode」：https://www.php.net/manual/en/function.urldecode.php
