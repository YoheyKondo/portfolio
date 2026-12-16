# 正規表現チェッカー

正規表現を書くと、テストする文字列のどこに一致したかを色で示し、一致ごとの位置・番号付きと名前付きのグループ・置換の結果を一覧にするツール。JavaScript と PHP（`preg_match_all`・`preg_replace`、PCRE2）を切り替えられ、`.` や `$` や `\d` のように同じ書き方でも意味がずれるところを説明し、もう一方の書き方（JavaScript の正規表現リテラル ⇔ PHP の単一引用符の文字列）と、そのまま使えるコードの例を示します。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した正規表現と文字列はブラウザの中だけで処理し、外部へ送信しません。localStorage（`dk-regex-check-v1`）に保存するのは `{ flavor: 'js' | 'php', flags: 'gu' など }` の設定だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/regex-check/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（早見表つき） |
| `assets/core.js` | 画面に依存しない処理：PHP の区切り文字と修飾子の読み取り、PCRE の式と JavaScript の式の読み取り、両者への書き出し、preg_match_all・preg_replace のまね、置換文字列の変換、違いの説明 |
| `assets/worker.js` | 一致を探す処理を Web Worker で動かす（1.5 秒で打ち切れるように） |
| `assets/app.js` | 画面のつなぎ込み・ハイライト・一覧・コピー・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`）。期待する値は PHP 8.3.6（PCRE2 10.42）で実際に動かした結果 |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- PHP の式は、見た目の置き換えではなく、いったん部品の木（文字・文字クラス・グループ・くり返し・位置の条件など）に分けてから、同じ意味になる JavaScript の式（`u` と `d` フラグつき）に組み立て直して動かす
  - `.` → `[^\n]`、`$`（D なし）→ `(?=\n?$)`、m の `^` → `(?:^|(?<=\n)(?!$))`、u つきの `\d` `\w` `\s` `\b` → Unicode の文字の集まり、`\h` `\v` `\R` `\A` `\z` `\Z`、POSIX クラス、`\Q…\E`、x・U・n・A 修飾子、途中の `(?i)` などもそれぞれ書き直す
  - `(?>…)` と `*+` などは `(?=(…))\1` で後戻りしない形にし、グループの番号は内部で付け替える
  - 大文字小文字の切り替え（`(?i)` の一部だけなど）は、文字や文字クラスを大文字・小文字の両方に広げて表す（`(?i:…)` が使えないブラウザでも動くように）
  - `u` 修飾子がないときは、文字列を UTF-8 のバイト列にして 1 バイトを 1 文字として動かし、位置をバイトから文字に戻す
- preg_match_all と preg_replace は、空の一致の後に同じ位置で「空でない一致」を探し直す。これは「残りの文字列を先読みで取り、終わりが同じ位置なら失敗させる」別の式を `y` フラグで当ててまねる
- 再現できない書き方（再帰・条件分岐・`\K`・`(*SKIP)` などの制御・`(?|…)`・`\X` など）は動かさずに知らせる。くり返しの中のグループの値、空にも一致するくり返し、未一致のグループへの後方参照のように、PHP と結果が変わりうるときは注意を出す
- 動きは PHP 8.3（PCRE2 10.42）に合わせた。PCRE2 10.43 以降（PHP 8.4 など）では、u つきの `\w` が結合文字（Mn）と連結用の記号（Pc）も含むようになっているため、結果が少し変わることがある
- 一致は 1,000 件、テストする文字列は 100,000 文字、式は 4,000 文字まで。Worker が使えない環境（ファイルを直接開いたときなど）では画面の中で動かし、文字列は最初の 20,000 文字だけを使う

### PHP との照らし合わせ（2026年12月）

PHP 8.3.6 の CLI で、次の結果を `preg_match_all`（`PREG_OFFSET_CAPTURE`・`PREG_UNMATCHED_AS_NULL`）と `preg_replace` で求め、バイトの位置で比べた。

- 手で選んだ 132 件：116 件が位置・グループ・置換まで一致、6 件は結果が変わるが注意を出す（くり返しの中のグループ、空にも一致するくり返し）、5 件は PHP と同じくエラー、5 件は再現できない書き方として知らせる。このうちの値を `tests/core.test.mjs` に書き写してある
- 機械的に作った式と文字列の組み合わせ 7,500 件：注意を出さずに結果が食い違ったものは 0 件
- JavaScript から PHP への書き直し：手で選んだ 32 件のうち 29 件が PHP でも同じ位置に一致（残り 3 件は、i フラグと `\p{Lu}`、u なしの i とケルビン記号、前方参照で、違いの一覧に挙げる）。機械的に作った 3,000 件では、違いの一覧に挙げずに食い違ったものは 0 件
- 置換文字列の書き直し 15 件と、単一引用符の文字列への入れ方 6 件は、PHP で同じ結果になることを確かめた

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `regex-check/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/regex-check/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/regex-check/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- PHP マニュアル「パターン修飾子」：https://www.php.net/manual/en/reference.pcre.pattern.modifiers.php
- PHP マニュアル「preg_replace」：https://www.php.net/manual/en/function.preg-replace.php
- PHP マニュアル「preg_match_all」：https://www.php.net/manual/en/function.preg-match-all.php
- PCRE2「pcre2pattern」：https://www.pcre.org/current/doc/html/pcre2pattern.html
- MDN「RegExp」：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/RegExp
- MDN「String.prototype.replace()」：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/String/replace
