# JWTデコード

JWT（JSON Web Token）を貼ると、ヘッダーとペイロードを base64url から読んで整形し、alg・typ・kid を表にし、exp・iat・nbf・auth_time を日本時間・UTC・残り時間（期限切れ・あと何分など）で示すツール。「Bearer」や「Authorization:」の頭、途中の改行や空白は取り除いて読みます。署名を確かめていないこと、`alg: none`、exp がないこと、ヘッダーの jku などの鍵の場所には警告を出します。署名は HS256 / 384 / 512（共有のシークレット）、RS・PS・ES の 256 / 384 / 512 と EdDSA（Ed25519）（公開鍵）を、ブラウザの Web Crypto だけで検証します。5 つの部分からなる JWE は暗号化されていると伝え、ヘッダーだけを示します。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- トークン・シークレット・公開鍵はブラウザの中だけで扱い、外部へ送信せず、保存もしません。localStorage に保存するのはシークレットの書き方の設定だけです（キー `dk-jwt-decode-v1`）
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/jwt-decode/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（読み取りと署名の検証） |
| `assets/core.js` | 画面に依存しない処理：入力の掃除、base64url、分解と警告、日時の表し方、鍵の読み取り（PEM・PKCS#1・証明書・JWK・JWK の一覧）、署名の検証 |
| `assets/app.js` | 画面のつなぎ込み・コピー・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`。Node の `crypto` で鍵とトークンを作って検証する） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- 日本時間は UTC に 9 時間足して自前で書く（`Intl` の表記の違いに左右されないため。1948〜1951 年の夏時間は考えない）。状態（期限切れなど）は端末の時計で判断する
- 検証は `crypto.subtle.importKey` と `verify` で行う。PS は塩の長さをハッシュの長さ（32 / 48 / 64 バイト）にする。ES の署名は JWS も Web Crypto も r と s を並べた形なので、長さだけ確かめてそのまま渡す（DER 形式の署名は長さで見分けて理由を出す）
- Web Crypto は SPKI と JWK しか読まないため、PKCS#1 の RSA 公開鍵（`BEGIN RSA PUBLIC KEY`）は SPKI に包み、証明書（`BEGIN CERTIFICATE`）は DER をたどって SubjectPublicKeyInfo を取り出す。証明書の期限や発行元は確かめない
- JWK は kty と公開の値（n・e、crv・x・y）だけを取り出して読む。alg や key_ops の食い違い、秘密鍵の値で Web Crypto が失敗しないようにするため。秘密鍵の PEM は読まずに断る
- 検証の結果は、Node の `crypto` で作った全アルゴリズムのトークン（書き換えたもの・鍵違いを含む）と、OpenSSL で作った証明書で突き合わせている
- 入力は 20 万文字まで

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `jwt-decode/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/jwt-decode/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/jwt-decode/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- RFC 7519「JSON Web Token (JWT)」（NumericDate、exp・nbf・iat）：https://www.rfc-editor.org/rfc/rfc7519
- RFC 7518「JSON Web Algorithms (JWA)」（HMAC の鍵の長さ、ECDSA の署名の形、PSS の塩の長さ）：https://www.rfc-editor.org/rfc/rfc7518
- RFC 7516「JSON Web Encryption (JWE)」（5 つの部分）：https://www.rfc-editor.org/rfc/rfc7516
- RFC 8037「CFRG Elliptic Curve Diffie-Hellman (ECDH) and Signatures in JSON Object Signing and Encryption (JOSE)」（EdDSA と OKP の JWK）：https://www.rfc-editor.org/rfc/rfc8037
- RFC 8725「JSON Web Token Best Current Practices」（alg の決め打ち、none、HMAC の鍵）：https://www.rfc-editor.org/rfc/rfc8725
- MDN「SubtleCrypto: verify() method」：https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/verify
