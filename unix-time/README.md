# UNIX時間変換

UNIX時間（1970-01-01 00:00:00 UTC からの秒数）と日時を相互に変換するツール。いまの UNIX 時間（秒・ミリ秒）を 1 秒ごとに表示し、入力した値を日本時間・UTC・選んだ時間帯・ISO 8601・RFC 2822・HTTP-date・曜日・いまからの相対表記にします。秒・ミリ秒・マイクロ秒・ナノ秒は桁数で見分け（手で選び直すこともできます）、日時や ISO 8601 の文字列から秒とミリ秒を求め、複数行をまとめてタブ区切りの表にできます。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した値はブラウザの中だけで変換し、外部へ送信しません。localStorage に保存するのは設定（単位の選び方・時間帯）だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/unix-time/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：単位の見分け、UNIX 時間から日時の各形式、日時と ISO 8601 の読み取り、夏時間の切り替えの扱い、まとめて変換 |
| `assets/app.js` | 画面のつなぎ込み・いまの時刻の更新・コピー・保存・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- 値は BigInt のナノ秒で持つ。Number ではナノ秒（19 桁）が 2^53 を超えて丸められ、負の値を割ったときの切り捨ての向きも誤りやすいため。秒やミリ秒へは負の無限大の向きに切り捨てる（`-1.5` 秒は 1969-12-31T23:59:58.5Z で、秒は `-2`）
- 単位の自動判定は整数部の大きさで決める：10^11 未満は秒、10^14 未満はミリ秒、10^17 未満はマイクロ秒、それ以上はナノ秒
- 時間帯のずれは `Intl.DateTimeFormat` の `formatToParts` から求める。日本時間も +09:00 に固定せず時間帯のデータに従うため、1948〜1951年の夏時間や 1888 年より前の地方時（+09:18:59）も反映する
- 時差のない日時は、前後の日のずれを候補にして壁時計の時刻に合う瞬間だけを残す。候補が 0 個なら夏時間でとばされた時刻、2 個なら 2 回ある時刻（早いほうを返す）
- 2038年問題の境目：符号付き 32 ビットの秒の上限は `2147483647`（2038-01-19T03:14:07Z）、下限は `-2147483648`（1901-12-13T20:45:52Z）
- 扱う範囲は JavaScript の `Date` と同じ ±8,640,000,000,000,000 ミリ秒。0〜9999 年以外の年は ISO 8601 の拡張形式（`+010000` のような符号付き 6 桁）で書き、RFC 2822 と HTTP-date は書かない
- まとめて変換は 10,000 行まで

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `unix-time/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/unix-time/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/unix-time/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- RFC 3339「Date and Time on the Internet: Timestamps」：https://www.rfc-editor.org/rfc/rfc3339
- RFC 5322「Internet Message Format」3.3 節（メールの日付の形）：https://www.rfc-editor.org/rfc/rfc5322
- RFC 9110「HTTP Semantics」5.6.7 節（HTTP-date）：https://www.rfc-editor.org/rfc/rfc9110
- MDN「Date」（扱える範囲と `toISOString()` の拡張形式の年）：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Date
- MDN「Intl.DateTimeFormat() constructor」（`timeZone` の指定）：https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/DateTimeFormat
- man page「date(1)」（`date -d @秒` での変換と `-R`・`--iso-8601`）：https://man7.org/linux/man-pages/man1/date.1.html
