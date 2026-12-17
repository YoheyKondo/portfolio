# 文字数カウント

入力した文章を、見た目の 1 文字（書記素クラスタ）・コードポイント・UTF-16 の単位（JavaScript の `length`）・UTF-8 と UTF-16 のバイト数・行・空でない行・空白と改行を除いた数・半角と全角・単語・段落で同時に数えるツール。UTF-8 で 4 バイトの文字（絵文字・𠮷 など）、ゼロ幅文字などの見えない文字、ノーブレークスペース、全角スペース、特殊な幅の空白、制御文字、壊れた文字、CRLF と LF の混在を、行と列の位置つきで示し、入力欄の中で選べます。上限（文字・コードポイント・UTF-16・バイト）を入れると、残りと超えた位置がわかります。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した文章はブラウザの中だけで数え、外部へ送信しません。localStorage に保存するのは設定（上限の数と数え方）だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/char-count/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：数える器（分けて渡せる）、書記素クラスタの区切り（`Intl.Segmenter` とその代わり）、気をつけたい文字の判定、上限の位置、分ける位置 |
| `assets/app.js` | 画面のつなぎ込み・分けて数える段取り・選択・コピー・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- 見た目の 1 文字は `Intl.Segmenter`（`granularity: 'grapheme'`）で区切る。ないブラウザでは、結合文字・異体字セレクタ・肌の色・ZWJ でつないだ絵文字・国旗・CR LF・半角の濁点と半濁点をまとめる正規表現で代わりに区切り、「おおよその数」と示す（ハングルの字母の組み立てやインドの文字の結合などは正しく区切れない）
- コードポイントと UTF-8 のバイト数は、区切りを使わずに UTF-16 の単位から直接数える。対になっていないサロゲートは、`TextEncoder` と同じく U+FFFD（3 バイト）として数える
- 長い文章は 10 万単位ごとに分けて数え、あいだで `setTimeout` で画面に処理を返す。分ける位置は、書記素クラスタの途中にならない所（LF の直後、なければ ASCII の文字どうし・漢字やかなどうしのあいだ）を選ぶ。手元の Node.js では、200 万単位の日本語をまとめて数えると約 0.5 秒かかった
- 200 万単位（UTF-16）を超える文章は詳しく数えない。気をつけたい文字の位置は、種類ごとに 200 個まで並べる
- 半角は ASCII の印字できる文字（空白を含む）と半角カナ、それ以外を全角とする（書記素クラスタの先頭の文字で判定）
- 入力欄（`textarea`）に貼り付けた文章は、ブラウザが改行を LF にそろえる（jsdom で、CRLF を入れた値が LF になって返ることを確かめた）。貼り付けた文章に CR があったのに入力欄から消えたときは、その旨を知らせる。CRLF のまま数えたいときは「ファイルを読む」を使う
- 「ファイルを読む」は 8 MB までのファイルを UTF-8 として読み、入力欄に表示しつつ、読んだままの文字列（CRLF を含む）を数える。入力欄を書き換えると、その内容を数え直す。「選ぶ」で入力欄の中を選ぶときは、CRLF の分の位置のずれを直す。ファイルはどこにも送らない
- 絵文字の中の ZWJ（家族の絵文字など）は正しい使い方なので、見えない文字として数えない
- 別の実装との突き合わせ：肌の色・ZWJ の並び・国旗・結合文字・日本語・𠮷・CRLF などを含む 20 件で、コードポイントの数を Python の `len()`、UTF-8 と UTF-16 のバイト数を Python の `encode()` と Node.js の `TextEncoder` と比べて一致。見た目の 1 文字は Node.js の `Intl.Segmenter` の結果と、代わりの区切りの結果も比べた

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `char-count/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/char-count/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/char-count/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- MDN「Intl.Segmenter」：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Segmenter
- MySQL 8.4 Reference Manual「The utf8mb4 Character Set (4-Byte UTF-8 Unicode Encoding)」：https://dev.mysql.com/doc/refman/8.4/en/charset-unicode-utf8mb4.html
- MySQL 8.4 Reference Manual「The utf8 Character Set (Deprecated alias for utf8mb3)」：https://dev.mysql.com/doc/refman/8.4/en/charset-unicode-utf8.html
