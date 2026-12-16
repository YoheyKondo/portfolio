# JSON整形

JSON を整形（字下げ 2 / 4 / タブ）・圧縮・検証するツール。正しくない JSON は、何行目の何文字目がなぜいけないのかを日本語で示し、末尾のカンマ・シングルクォート・コメント・" のないキー・`NaN` / `Infinity`・文字列の中の改行やタブ・全角スペースなどのよくある書き間違いを見分けます。キーの並べ替え（入れ子も）と、ASCII 以外の `\uXXXX` へのエスケープもできます。JavaScript で正確に表せない数値には注意を出し、書き出すときは元の桁のまま残します。結果はツリーでも見られ、文字列を JSON の文字列にエスケープする・元に戻す小さな道具も付いています。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した JSON と文字列はブラウザの中だけで処理し、外部へ送信しません。localStorage に保存するのは設定だけです（キー `dk-json-format-v1`）
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/json-format/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（整形と、文字列のエスケープ） |
| `assets/core.js` | 画面に依存しない処理：JSON の読み取り（誤りの位置と理由・注意）、読み取った木からの書き出し、文字列のエスケープ、数値の正確さの判定 |
| `assets/app.js` | 画面のつなぎ込み・ツリー表示・コピー・保存・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- `JSON.parse()` は誤りの理由を細かく返さず、数値も double に丸めるため使わない。RFC 8259 の文法どおりに読む再帰下降の読み取りを自前で持ち、読み取った木（数値は元の表記の文字列のまま）から書き出す
- 誤りを見つけた位置で読むのをやめ、位置（行と、行の頭からコードポイントで数えた文字目）・理由・直し方を返す。改行は LF・CRLF・CR のどれでも 1 行と数える
- 先頭の BOM は取り除いて読み、注意を出す（RFC 8259 は送り手が BOM を付けることを禁じ、受け手が無視することは認めている）
- 数値は、元の表記と「Number に読んでから書き戻した最短の表記」を、有効数字と指数にそろえて比べる。違えば丸められる、Infinity になる、0 になる、のどれかとして注意を出す。同じでも ±(2^53 − 1) を超える整数には注意を出す
- 文字列の書き出しは `JSON.stringify` と同じ規則（`"` `\` と制御文字をエスケープし、対のないサロゲートは `\uXXXX`）。整形の結果は、テストで `JSON.stringify` と、手元の確認で Python の `json.dumps`・`jq -S` と突き合わせている
- 扱う大きさは 200 万文字まで、入れ子は 500 段まで（再帰で読むため）。ツリー表示は先頭の 3,000 個の値まで

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `json-format/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/json-format/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/json-format/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- RFC 8259「The JavaScript Object Notation (JSON) Data Interchange Format」（空白・BOM・キーの重複・数値の範囲・エスケープ）：https://www.rfc-editor.org/rfc/rfc8259
- MDN「Number.MAX_SAFE_INTEGER」：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/MAX_SAFE_INTEGER
