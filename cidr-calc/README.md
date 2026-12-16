# サブネット計算

CIDR（`10.0.0.0/16`）、アドレスとネットマスク（`192.168.1.10 255.255.255.0`）、アドレスだけ（/32 として扱う）のどれかを入れると、ネットワークアドレス・ブロードキャスト・使えるホストの範囲と数・ネットマスク・ワイルドカードマスク・2 進数の表示・アドレスの種類（プライベート・共有・ループバック・リンクローカル・マルチキャスト・説明書き用など）を出すツール。/31（RFC 3021）と /32 は別に扱います。AWS VPC のサブネットの予約アドレス、分割、範囲に入るかと重なりの確認、IPv6 の短縮形と範囲にも対応しています。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力したアドレスはブラウザの中だけで計算し、外部へ送信しません。localStorage に保存するのは設定（計算のしかた・分割の分け方）だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/cidr-calc/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：IPv4・IPv6 の読み取りと書き出し（RFC 5952）、範囲と数、特別な用途の範囲の判定、AWS VPC の予約、分割、包含と重なり |
| `assets/app.js` | 画面のつなぎ込み・コピー・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- アドレスは IPv4 も IPv6 も `BigInt` で持つ。`Number` のビット演算は 32 ビットの符号付きになり、/0 や 255.x.x.x で符号が反転するうえ、IPv6 の 128 ビットが入らないため
- `010.1.1.1` のように先頭に 0 を付けた数字はエラーにする（8 進数として読むソフトがあり、読み方が人によって変わるため。Python の `ipaddress` も受け付けない）
- 1 が左から続かないネットマスクのうち、0 と 1 を入れ替えると続くもの（`0.0.0.255`）はワイルドカードマスクとして読み替え、そのことを示す
- アドレスの種類は、IANA の特別用途のレジストリ（IPv4・IPv6）とマルチキャストの RFC 5771 から主なものを表にし、範囲全体が入るいちばん細かいものを示す。範囲のほうが広いときは、含んでいる特別な範囲を並べる
- AWS VPC のサブネット：IPv4 は /16〜/28、IPv6 は /44〜/64 の 4 刻み。どちらも先頭の 4 つと最後の 1 つが予約される（2026年12月に AWS のドキュメントで確認）
- 分割は 2 の累乗の数にしかできないので、「N 個」は切り上げる。一覧は 256 行まで、「N 個」は 65536 まで
- 別の実装との突き合わせ：Python 3.13 の `ipaddress` で、IPv4 448 件・IPv6 412 件のネットワーク・最後のアドレス・数・使えるホストの範囲・ネットマスク・短縮形・マルチキャスト・ループバック・リンクローカルの判定と、IPv6 の読み取りの可否 22 件を比べて一致した（IPv4 射影アドレスの省略なしの形だけ、Python は末尾を 1.2.3.4 の形で書き、このツールは 16 進数で書く）

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `cidr-calc/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/cidr-calc/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/cidr-calc/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- RFC 1918「Address Allocation for Private Internets」：https://www.rfc-editor.org/rfc/rfc1918
- RFC 3021「Using 31-Bit Prefixes on IPv4 Point-to-Point Links」：https://www.rfc-editor.org/rfc/rfc3021
- RFC 6598「IANA-Reserved IPv4 Prefix for Shared Address Space」：https://www.rfc-editor.org/rfc/rfc6598
- RFC 5771「IANA Guidelines for IPv4 Multicast Address Assignments」：https://www.rfc-editor.org/rfc/rfc5771
- RFC 4291「IP Version 6 Addressing Architecture」：https://www.rfc-editor.org/rfc/rfc4291
- RFC 5952「A Recommendation for IPv6 Address Text Representation」：https://www.rfc-editor.org/rfc/rfc5952
- IANA IPv4 Special-Purpose Address Registry：https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml
- IANA IPv6 Special-Purpose Address Registry：https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry.xhtml
- AWS「Subnet CIDR blocks」（Amazon VPC ユーザーガイド）：https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html
- Python ドキュメント「ipaddress」（突き合わせに使った実装）：https://docs.python.org/3/library/ipaddress.html
