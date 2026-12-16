# ニホンゴ関所

日本語の入力欄で使う正規表現（全角カタカナ・ふりがな・氏名・郵便番号の書式など）を、長音符「ー」・「ヴ」・半角カナ・濁点が別の文字になった「カ゛」・4バイトの漢字「𠮷」・見えない空白・ハイフンの仲間など 41 の落とし穴の文字列に当てて、通る・止まるを判定するツール。引っかかった文字には文字コードと理由を添え、「通したい」「弾きたい」と決めた行と結果が違えば朱で示します。式は JavaScript・PHP・HTML の pattern 属性の書き方に直して書き出せます。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した式とテスト文字列はブラウザの中だけで判定し、外部へ送信しません。localStorage に保存するのは、入力した式・テスト文字列・2つの設定だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/nihongo-sekisho/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・テスト台 `#test`・書き出し `#export`。`#test/<見本のid>` で見本を読み込む） |
| `assets/core.js` | 画面に依存しない処理：見本の式と落とし穴の文字列、判定、文字ごとの理由、PHP と pattern 属性への書き直し、入力の正規化 |
| `assets/app.js` | 画面の切り替え・テスト台の入力と判定表・書き出しの表示・コピー・localStorage |
| `assets/style.css` | 見た目 |
| `mihon/index.html` | 見本集の一覧 |
| `mihon/*.html` | 見本の式ごとのページ（判定の例・気をつけるところ・3言語での書き方） |
| `guide/katakana-range.html` | 解説：[ァ-ン] で「ー」や「ヴ」が漏れるのはなぜか |
| `guide/js-php-html.html` | 解説：同じ正規表現でも JavaScript・PHP・HTML で結果が変わるところ |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` と見本のページのテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

見本のページ（`mihon/*.html`）は `core.js` の見本の式から作った静的なページです。見本の式を変えたら、ページの式・判定・書き出しも合わせて直してください（`tests/core.test.mjs` が式と判定の数の食い違いを見つけます）。

## 処理のしかた（メモ）

- 判定：JavaScript の `RegExp` で、既定は u フラグつき。「判定の前に NFKC で正規化する」をオンにすると `String.prototype.normalize('NFKC')` のあとの文字列で判定する
- 文字ごとの理由：長音符・カタカナとひらがなの範囲の外の文字（ヴ・ヵ・ヶ・ゔ・ゖ など）・半角カナ・結合用と単独の濁点・U+FFFF より後ろの文字・異体字セレクタ・空白の仲間・ゼロ幅の文字・ハイフンに見える文字・全角英数字などを、文字コードで見分けて示す
- PHP への書き直し：u 修飾子つきの PHP と JavaScript で結果が同じになるように直す。`\d` → `[0-9]`、`\w` → `[A-Za-z0-9_]`、`\s` → JavaScript と同じ空白の一覧、`\uXXXX` → `\x{XXXX}`、`\p{Script=…}` → `\p{sc:…}`、`.` → `[^\n\r\x{2028}\x{2029}]`、`/` → `\/`。`$` があれば D 修飾子を付ける。文字クラスの中の `\D` など直せないものは、注意として表示する
- pattern 属性への書き直し：先頭の `^` と末尾の `$` を外し、文字クラスの中の `( ) [ { } / - |` に `\` を付ける。テスト文字列を `^(?:…)$` と v フラグで判定し、テスト台と結果が違う行を示す
- 書き出しの PHP は、PHP 8.3.6（PCRE2 10.42）で見本の式と落とし穴の文字列を当て、JavaScript と同じ結果になることを確かめた（文字クラスの中の `\D` のように注意を出す書き方を除く）

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `nihongo-sekisho/` にこのフォルダの中身を置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/nihongo-sekisho/` で表示されることを確認する
4. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/nihongo-sekisho/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの末尾（`top-bottom`）、見本集と見本のページの末尾（`mihon-bottom`）、解説記事の導入後と末尾（`guide/*.html` の `article-top` / `article-bottom`）
  - 置かない：テスト台と書き出し（入力した式と文字列を表示する画面のため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、`yoheykondo.github.io/portfolio/nihongo-sekisho/` のようなサブパスでは置けません。ユーザーサイト（`YoheyKondo.github.io` リポジトリ）のルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- Unicode Consortium「Katakana」コード表：https://www.unicode.org/charts/PDF/U30A0.pdf
- Unicode Consortium「Hiragana」コード表：https://www.unicode.org/charts/PDF/U3040.pdf
- Unicode Standard Annex #15「Unicode Normalization Forms」：https://www.unicode.org/reports/tr15/
- MDN「pattern HTML attribute」：https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/pattern
- MDN「Character classes」：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions/Character_classes
- MDN「RegExp.prototype.unicode」：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp/unicode
- PHP マニュアル「Unicode character properties」：https://www.php.net/manual/en/regexp.reference.unicode.php
- PHP マニュアル「Possible modifiers in regex patterns」：https://www.php.net/manual/en/reference.pcre.pattern.modifiers.php
