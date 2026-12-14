# 差分ドリル

AI が書き換えたコードの差分を読み、業務のルールに合わない行を見つける練習をするツール。消費税の端数処理・軽減税率、和暦、締め日と月末、祝日と営業日、先頭0のコード、全角半角と文字数、日本時間と UTC、お金の小数計算など、日本の業務システムでつまずきやすいテーマの問題を、日本時間の日付で1日1問出します。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 回答と成績はブラウザの localStorage にだけ保存し、外部へ送信しません
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/sabun-drill/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（今日 `#top`・問題 `#q/<id>`・答え合わせ `#result/<id>`・過去の問題 `#archive`・成績 `#stats`） |
| `assets/problems.js` | 問題20問（差分・背景のルール・答えの行と理由の分類・解説・直した書き方の例）。すべてオリジナル |
| `assets/drill.js` | 日本時間の日付と出題順、採点、保存値の検査、連続日数と成績の集計（画面に触れない部分） |
| `assets/app.js` | 画面の切り替え・差分の表示・指摘の選択・答え合わせ・localStorage |
| `assets/style.css` | 見た目 |
| `guide/review-business-logic.html` | 解説：AI が書いたコードを業務ロジックの目でレビューする（差分で見る8つの場所） |
| `guide/tax-rounding.html` | 解説：消費税の端数処理でつまずくところ（税率ごとに1回・税込からの逆算・小数の誤差） |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |

## しくみ（メモ）

- 今日の問題：日本時間（UTC+9 固定）の日付で、2026-12-14 を1問目として1日1問ずつ進め、20日で一巡する。「過去の問題」は今日から20日分（＝全問）を新しい順に並べる
- 採点：答えの行（消された行を指摘しても正解にする行を含む）を選べたかで数え、理由の分類が合っていたかも表示する。答えでない行は誤指摘。問題なしの回（2問）は「承認する」が正解
- 成績：1問ごとに最初の回答で数える（解き直しは答え合わせの表示だけ変わる）。連続日数は、その日の問題をその日に解いた日が続く数
- 問題を足すとき：`assets/problems.js` の配列に足す。答えの行番号は差分の行番号（1始まり）。足した問題も、書き換え後のコードと直した例を Node で動かしてバグが再現することを確かめる

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `sabun-drill/` にこのフォルダの中身を置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/sabun-drill/` で表示されることを確認する
4. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/sabun-drill/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの読みものの下（`top`）、答え合わせの下（`result`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：問題を解く画面（行を選んでいる最中）、過去の問題・成績の画面（自分の記録を扱うため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、`yoheykondo.github.io/portfolio/sabun-drill/` のようなサブパスでは置けません。ユーザーサイト（`YoheyKondo.github.io` リポジトリ）のルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- 国税庁 タックスアンサー No.6371「端数計算」：https://www.nta.go.jp/taxes/shiraberu/taxanswer/shohi/6371.htm
- 国税庁「適格請求書に記載する消費税額等の端数処理」：https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/pdf/qa/57.pdf
- 国税庁 タックスアンサー No.6102「消費税の軽減税率制度」：https://www.nta.go.jp/taxes/shiraberu/taxanswer/shohi/6102.htm
- 国税庁「軽減税率制度の概要」：https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/01.htm
- 国税庁 リーフレット（飲食料品に係る消費税率の引下げ）：https://www.nta.go.jp/taxes/shiraberu/zeimokubetsu/shohi/keigenzeiritsu/pdf/0026008-127_leaflet.pdf
- 内閣府「元号について」：https://www.cao.go.jp/others/soumu/gengou/index.html
- 内閣府「国民の祝日について」：https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html
- 情報通信研究機構（NICT）「日本標準時」：https://www.nict.go.jp/sts/jst.html
- MDN「Date.prototype.toISOString()」：https://developer.mozilla.org/ja/docs/Web/JavaScript/Reference/Global_Objects/Date/toISOString
- MDN「String.prototype.normalize()」：https://developer.mozilla.org/ja/docs/Web/JavaScript/Reference/Global_Objects/String/normalize
- MDN「String: length」：https://developer.mozilla.org/ja/docs/Web/JavaScript/Reference/Global_Objects/String/length
- MDN「String.prototype.padStart()」：https://developer.mozilla.org/ja/docs/Web/JavaScript/Reference/Global_Objects/String/padStart
- MDN「Array.prototype.sort()」：https://developer.mozilla.org/ja/docs/Web/JavaScript/Reference/Global_Objects/Array/sort
