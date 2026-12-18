# ギャクサン工程表

工程の名前と営業日数を並べ、最後の締め切り日を入れると、土日・祝日・年末年始・自社の休みを飛ばして各工程の開始日と終了日を逆算し、横棒の工程表にするツール。CSV と予定ファイル（ics）に書き出せ、メールやチャットに貼る文字でもコピーできます。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力内容はブラウザの中だけで計算し、保存も外部への送信もしません（ページを閉じると消えます）
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/gyakusan-koteihyo/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（入力 `#make`・結果の表・工程表） |
| `assets/holidays.js` | 国民の祝日と休日（2025〜2027年）。年を足すときは `HOLIDAY_YEARS` も直す |
| `assets/gyakusan.js` | 日付の読み取り、休みの判定、締め切りからの逆算、間に合うかの判定、CSV・ics・貼り付け用の文字の書き出し |
| `assets/app.js` | 入力・表示・工程表（SVG）の描画・書き出しとコピー |
| `assets/style.css` | 見た目 |
| `guide/eigyobi-kazoekata.html` | 解説：締め切りから営業日で逆算するときの数え方 |
| `guide/kyujitsu-kimari.html` | 解説：祝日・振替休日・国民の休日のきまりと2027年の一覧 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・祝日データの出典・免責 |
| `sitemap.xml` | 検索エンジン向け |
| `tests/gyakusan.test.mjs` | 逆算・休みの判定・書き出しの単体テスト |

## 計算のしかた（メモ）

- 日付は `YYYY-MM-DD` の文字列で持ち、UTC の日数で足し引きする（端末のタイムゾーンで1日ずれないように）
- 最後の工程は締め切り日に終える。締め切り日が休みなら、その前の営業日に終える。「前の営業日までに終える」を選ぶと、締め切り日の前日から数える
- 各工程は開始日と終了日の両方を作業日として数え、前の工程は次の工程の開始日の1つ前の営業日に終える
- 休みの判定の順番：祝日 → 年末年始（12/29〜1/3）→ 自社の休み → 休む曜日
- 祝日データの範囲（2025〜2027年）の外にかかると、その年の祝日を営業日として数え、画面で注意を出す
- CSV は Excel で開けるよう UTF-8 の BOM を付け、`=` `+` `-` `@` で始まる工程名の前に `'` を付ける（数式として読まれないように）
- ics は工程ごとの終日の予定（`DTEND` は終了日の翌日）と、締め切りの予定。1行は75オクテットで折り返す

## 祝日データを更新するとき

毎年2月に翌年の春分の日・秋分の日が公表され、内閣府「「国民の祝日」について」に翌年の一覧が載ります。その一覧から `assets/holidays.js` に1年分を足し、`HOLIDAY_YEARS.to`、`tests/gyakusan.test.mjs` の範囲のテスト、`about.html`・`index.html` の「2025〜2027年」の表記を直します。

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `gyakusan-koteihyo/` にこのフォルダの中身を置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/gyakusan-koteihyo/` で表示されることを確認する
4. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/gyakusan-koteihyo/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：工程表の下（`result`）、トップの読みものの下（`bottom`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：入力欄のあいだ（入力中の誤タップを避けるため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスでは置けません。ユーザーサイトのルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- 内閣府「「国民の祝日」について」：https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html
- 国立天文台 暦計算室「暦要項」：https://eco.mtk.nao.ac.jp/koyomi/yoko/
- RFC 5545「Internet Calendaring and Scheduling Core Object Specification (iCalendar)」：https://www.rfc-editor.org/rfc/rfc5545
