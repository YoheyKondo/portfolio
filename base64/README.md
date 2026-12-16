# Base64変換

文字列やファイルを Base64 にエンコード・デコードするツール。日本語は UTF-8 として扱い、URL-safe（`-` `_`）・末尾の `=` なし・76 文字での折り返しで書き出せます。デコードでは改行や空白、`data:…;base64,` の頭、URL-safe の文字、省かれた `=` を自動でそろえて読み、UTF-8 として読めない結果は 16 進数で示してファイルとして保存できます。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した文字列とファイルはブラウザの中だけで変換し、外部へ送信しません。localStorage に保存するのは設定だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/base64/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：UTF-8 との変換、Base64 のエンコード・デコード、入力の正規化、ファイル形式の見分け |
| `assets/app.js` | 画面のつなぎ込み・コピー・保存・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- `btoa()` / `atob()` は Latin-1 の範囲しか扱えないため使わず、`TextEncoder` で作ったバイト列から自前で変換する
- UTF-8 として正しくないバイト列は `TextDecoder('utf-8', { fatal: true })` で見分け、文字化けした文字列を結果に出さない
- 扱う大きさは 20MB まで（ブラウザが固まらない目安）

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `base64/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/base64/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/base64/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- RFC 4648「The Base16, Base32, and Base64 Data Encodings」：https://www.rfc-editor.org/rfc/rfc4648
- RFC 2045「MIME Part One」（76 文字の行の長さ）：https://www.rfc-editor.org/rfc/rfc2045
- MDN「btoa()」：https://developer.mozilla.org/en-US/docs/Web/API/Window/btoa
