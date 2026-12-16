# ハッシュ計算

文字列（UTF-8）やファイルの MD5・SHA-1・SHA-256・SHA-384・SHA-512・CRC32 をまとめて計算するツール。16 進数の小文字・大文字と Base64 で表示し、鍵を使う HMAC（HMAC-MD5 と HMAC-SHA の各種）も計算できます。配布元が示すチェックサムを貼ると、どの結果と一致するかを示します（大文字・小文字と空白は無視し、`sha256sum` の「値  ファイル名」の形も読めます）。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した文字列・ファイル・鍵はブラウザの中だけで計算し、外部へ送信しません。localStorage に保存するのは設定（表示の形・HMAC にするか・鍵の書き方）だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/hash-gen/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：MD5・HMAC-MD5・CRC32（自前）、SHA と HMAC-SHA（`crypto.subtle`）、16 進数と Base64 の書き出し、照合 |
| `assets/app.js` | 画面のつなぎ込み・ファイルの読み込み・少しずつの計算・コピー・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- Web Crypto API の `digest()` は MD5 を扱わないため、MD5 は RFC 1321 のとおり自前で計算する。CRC32 も自前（RFC 1952 の 8 節と同じ、多項式 `0xEDB88320`、初期値と最後の反転あり）
- MD5・HMAC-MD5・CRC32 は `update()` で少しずつ渡せる形にし、大きなファイルは 4MB ずつ計算してあいだに画面を描かせる
- SHA と HMAC-SHA は `crypto.subtle` の `digest()` と `sign()`。空の鍵は `importKey()` が DataError になる実装がある（Node.js で確かめた）ため、RFC 2104 の式どおりに `digest()` を 2 回使って組み立てる
- `crypto.subtle` は安全なコンテキスト（https など）でしか使えない。ないときは SHA の欄を「使えません」とし、MD5 と CRC32 だけを示す
- ファイルは `FileReader` の `readAsArrayBuffer()` で丸ごと読む。200MB まで、文字列は 500 万文字まで
- 照合は、16 進数なら大文字・小文字と空白・コロンを無視し、Base64 なら空白だけを除いて比べる

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `hash-gen/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/hash-gen/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/hash-gen/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- RFC 1321「The MD5 Message-Digest Algorithm」：https://www.rfc-editor.org/rfc/rfc1321
- RFC 6151「Updated Security Considerations for the MD5 Message-Digest and the HMAC-MD5 Algorithms」：https://www.rfc-editor.org/rfc/rfc6151
- RFC 2104「HMAC: Keyed-Hashing for Message Authentication」：https://www.rfc-editor.org/rfc/rfc2104
- RFC 6234「US Secure Hash Algorithms (SHA and SHA-based HMAC and HKDF)」：https://www.rfc-editor.org/rfc/rfc6234
- RFC 1952「GZIP file format specification」8 節（CRC32 の計算例）：https://www.rfc-editor.org/rfc/rfc1952
- MDN「SubtleCrypto: digest() method」：https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/digest
- MDN「Window: isSecureContext property」：https://developer.mozilla.org/en-US/docs/Web/API/Window/isSecureContext
- MDN「FileReader: readAsArrayBuffer() method」：https://developer.mozilla.org/en-US/docs/Web/API/FileReader/readAsArrayBuffer
- OWASP「Password Storage Cheat Sheet」：https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
