# UUID生成

UUID v4・v7（RFC 9562）と ULID を 1〜1000 個まとめて作るツール。小文字・大文字、ハイフンなし、波かっこ付きの書き方と、1 行に 1 つ・JSON 配列・SQL の IN 句の並べ方で書き出せます。貼った UUID が正しい形か、バージョンとバリアント、v1・v6・v7 に埋め込まれた時刻（日本時間と UTC）も読み取り、Nil UUID と Max UUID、ULID も見分けます。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 作った ID と貼った値はブラウザの外へ送信しません。localStorage に保存するのは設定（種類・個数・書き方・並べ方）だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/uuid-gen/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：v4・v7・ULID の組み立て、書き出しの形、UUID と ULID の読み取り |
| `assets/app.js` | 画面のつなぎ込み・乱数の用意・コピー・保存・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- 乱数は `crypto.getRandomValues()`。v4 はブラウザに `crypto.randomUUID()` があればそれを使う（どちらも暗号論的に安全な乱数で、`Math.random()` は使わない）
- `core.js` は乱数と時計を引数で受け取る（`randomBytes(n)` と `now()`）。テストでは決まったバイト列と時刻を渡し、ビットの配置を 1 ビットずつ確かめる
- v7 は RFC 9562 の 6.2 節 Method 1（`rand_a` の 12 ビットを専用のカウンターにする）。ミリ秒が変わるとカウンターを上のビットが 0 の 11 ビットの乱数で初期化し、同じミリ秒の中では 1 ずつ増やす。あふれたら時刻を 1 ミリ秒先へ進め、時計が戻っても最後に使った時刻より前には戻さない。`rand_b` の 62 ビットは毎回新しい乱数
- ULID は 48 ビットのミリ秒と 80 ビットの乱数を Crockford の Base32 で 26 文字にする。同じミリ秒の中では乱数の部分を 1 増やし、あふれたら仕様に従ってエラーにする
- v1・v6 の時刻は 1582-10-15 からの 100 ナノ秒単位なので、UNIX 時間との差 `122192928000000000` を引いてから日時にし、ミリ秒より下の 4 桁も示す
- 128 ビットの値は BigInt で扱う（Number では 53 ビットを超える桁が丸められるため）

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `uuid-gen/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/uuid-gen/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/uuid-gen/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- RFC 9562「Universally Unique IDentifiers (UUIDs)」：https://www.rfc-editor.org/rfc/rfc9562
- ULID の仕様：https://github.com/ulid/spec
- Crockford's Base32：https://www.crockford.com/base32.html
- MDN「Crypto: randomUUID() method」：https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID
