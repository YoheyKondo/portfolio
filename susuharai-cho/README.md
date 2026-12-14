# ススハライ帖

大晦日までの大掃除を日割りにする段取り表メーカー。掃除したい場所と、平日・休日に使える時間を選ぶと、「上から下、奥から手前」の順に日ごとの予定を組み、塩素系と酸性タイプの洗剤を同じ日に入れないよう分けます。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力内容と済んだ場所のチェックはブラウザの localStorage（キー `susuharai-cho-v1`）にだけ保存し、外部へ送信しません
- 公開先：`https://yoheykondo.github.io/portfolio/susuharai-cho/`

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・場所と時間 `#plan`・段取り表 `#result`） |
| `assets/areas.js` | 掃除する場所のデータ（所要時間の目安・既定の洗剤の系統・順番） |
| `assets/plan.js` | 期間の決め方と日割りの組み立て（画面に依存しない。Node からも読み込める） |
| `assets/app.js` | 画面の描画・保存・チェックリスト |
| `assets/style.css` | 見た目 |
| `guide/cleaner-safety.html` | 解説：「まぜるな危険」塩素系と酸性タイプを同じ日に使わない理由 |
| `guide/cleaning-order.html` | 解説：大掃除の順番と日割りのコツ |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |

## 段取りの決め方（`assets/plan.js`）

- 対象の年末：今日の年の12月31日（「大晦日は空けておく」なら30日）が最終日。今日がそれより後なら翌年の年末。
- 既定の開始日：今日と対象年の12月1日の遅いほう。画面で今日〜最終日の範囲に変えられる。
- 持ち時間：土日（と、指定があれば12月29日以降）は休日の時間、それ以外は平日の時間。
- 並べ方：場所の順番（高い所 → 中ほど → 水まわり → 床・手前）を崩さず、前の場所より前の日には入れない。そのうえで、持ち時間に収まり、洗剤の系統がぶつからない最初の日に入れる。入らない場所は「入りきらない」として知らせる。
- 同じ日に入れない組み合わせ：塩素系と酸性タイプ。系統が「わからない」ものは、塩素系・酸性タイプ・ほかの「わからない」とも同じ日にしない。
- 作った段取り表は保存され、済んだ場所のチェックとあわせて次回も表示する。前の日に済んでいない場所が残ると「今日から組み直す」を出す。

## 公開手順（GitHub Pages）

1. このフォルダを `YoheyKondo/portfolio` リポジトリの `susuharai-cho/` に置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/susuharai-cho/` で表示されることを確認する
4. Google Search Console に `sitemap.xml` を送信する

## 広告を入れるとき（審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの「読みもの」の上（`top`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：場所と時間の入力画面、段取り表（チェックリストとして使う画面のため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- `ads.txt` はドメインのルートに置く必要があるため、`/portfolio/susuharai-cho/` のようなサブパスには置けません。ユーザーサイトのルートか独自ドメインで対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する。洗剤の製品を紹介する場合も、安全上の注意（混ぜない・換気・表示に従う）を近くに書く

## 出典（解説ページで使ったもの）

- 消費者庁「雑貨工業品品質表示規程（二十七 合成洗剤、洗濯用又は台所用の石けん及び住宅用又は家具用の洗浄剤）」：https://www.caa.go.jp/policies/policy/representation/household_goods/law/law_07/item_027.html
- 消費者庁「住宅用又は家具用の洗浄剤」：https://www.caa.go.jp/policies/policy/representation/household_goods/guide/zakka/zakka_06.html
- 国民生活センター「住宅用塩素系洗浄剤の使い方－まぜるな危険！浴室などで事故が発生しています－」（2026年3月18日）：https://www.kokusen.go.jp/news/data/n-20260318_1.html
- 東京都保健医療局「住まいの洗浄剤正しく使って安全な暮らし」：https://www.hokeniryo.metro.tokyo.lg.jp/anzen/iyaku/anzen/senjouzai.html
- 東京消防庁「身近にある洗剤の事故に注意！」：https://www.tfd.metro.tokyo.lg.jp/lfe/nichijo/detergent.html
- 東京消防庁「掃除中の事故に注意！」：https://www.tfd.metro.tokyo.lg.jp/lfe/nichijo/cleaning.html
- 日本中毒情報センター「塩素系洗浄剤を正しく使用し、安全な大掃除を！」（2023年12月）：https://www.j-poison-ic.jp/wordpress/wp-content/uploads/oosouji20231226.pdf 、中毒110番の番号：https://www.j-poison-ic.jp/

場所ごとの所要時間と「上から下、奥から手前」の並べ方は、このサイトが作った一般的な目安です（公的な出典はありません）。
