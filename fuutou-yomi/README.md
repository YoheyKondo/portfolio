# フウトウヨミ

受信事業者から届く DMARC の集計レポート（rua の XML・.gz・.zip）を選ぶと、ブラウザの中だけで開いて、送信元（IP アドレス）ごとの合格・不合格、none・quarantine・reject の段階の目安、送信元ごとの日別・受信事業者別の内訳を示すツール。SPF・DMARC レコードの文字列の点検と、日本語の解説ページ 10 本つき。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 読み込んだレポートはブラウザの中だけで処理し、外部へ送信せず、保存もしない（localStorage も使わない）
- 失敗レポート（ruf）は個人情報を含みうるので読み込まない。メールの形のファイルと .eml は中身を使わずに飛ばす
- 判定は推定で、最終確認は各サービスの管理画面で行うことを画面に明記している
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/fuutou-yomi/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・読み込み `#yomu`・集計結果 `#kekka`・レコードの点検 `#tenken`） |
| `assets/xml.js` | XML の読み取り（要素・属性・文字列・CDATA。実体の定義は展開しない） |
| `assets/unpack.js` | .gz（DecompressionStream）と .zip（中央ディレクトリを自前で読む）の展開、大きさの上限、メールの形のファイルの除外 |
| `assets/report.js` | 集計レポートの読み取り（RFC 9990 と RFC 7489 の形式）、送信元ごとの集計、失敗の原因の推定、段階の目安、文章化 |
| `assets/load.js` | ファイルの一覧を開いてレポートにする流れ（Web Worker と画面の両方で動く） |
| `assets/worker.js` | 読み込みを画面と別の糸で動かす Web Worker |
| `assets/record.js` | DMARC・SPF レコードの文字列の点検 |
| `assets/app.js` | 画面の切り替え・読み込み・表示・例のレポート・コピー |
| `assets/style.css` | 見た目 |
| `guide/kihon.html` | 解説：DMARC のしくみ（SPF・DKIM・アライメント） |
| `guide/yomikata.html` | 解説：集計レポートの読み方 |
| `guide/dankai.html` | 解説：none から quarantine・reject への進め方と t=y |
| `guide/gen-in.html` | 解説：失敗の原因と直し方（送信サービス・転送・メーリングリスト・なりすまし） |
| `guide/kaitei.html` | 解説：2026年の改訂（RFC 9989・9990・9991）で変わったこと |
| `guide/spf.html` | 解説：SPF の参照回数の上限と減らし方 |
| `guide/alignment.html` | 解説：アライメント（relaxed・strict、組織ドメイン） |
| `guide/sp-np.html` | 解説：サブドメインと sp・np |
| `guide/rua.html` | 解説：rua の設定と外部の送り先の許可 |
| `guide/ruf.html` | 解説：失敗レポートを読み込まない理由 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |
| `tests/` | `xml.js`・`unpack.js`・`load.js`・`report.js`・`record.js` の単体テスト |

## 判定のしかた（メモ）

- 合否は、受信事業者がレポートに書いた `policy_evaluated`（DKIM か SPF のどちらかが pass なら DMARC 合格）をそのまま使う。アライメントは計算し直さない
- 送信元は IP アドレスごとにまとめ、合格率 95% 以上を「合格」、1 通でも合格があれば「一部失敗」。合格が 0 通のうち、DKIM か SPF がどこかのドメインで通っていれば「From と不一致」（設定のまだな送信サービスに多い）、まったく通っていなければ「認証なし」とする
- 段階の目安は、「認証なし」を除いた送信元（自分のものらしい送信元）で合格率を出し、98% 以上で次の段階へ進める目安、95% 以上で「もう少し」、それ未満は「待つ」。「From と不一致」は進めると届かなくなるおそれがあるので失敗として入れる。「認証なし」（なりすましか未設定の自分の送信元）は別に数を出す。通数 100 通未満か 7 日未満なら「目安としては弱い」と添える。数字はこのツールの目安で、仕様の決まりではない
- 失敗の原因の推定は `auth_results`（生の結果）と `policy_evaluated` の食い違いから出す（DKIM・SPF は通るが From と合わない、転送の形、自分のドメインの DKIM の失敗、認証なし）。組織ドメインは co.jp などよくある 2 段のものだけを考えた見積もり
- 日別は、レポートの期間の始まりの UTC の日付で分ける
- 同じ受信事業者の同じ `report_id` は 1 回だけ数える
- 大きさの上限：選んだファイル 1 つ 20MB、展開後のレポート 1 通 60MB、1 回の読み込みの合計 300MB、zip の中のファイル 2,000 個、ファイル 1,000 個
- XML は自前で読む。Web Worker の中と Node.js のテストでは DOMParser が使えないため
- レコードの点検は DNS を引かない。SPF の参照回数は貼ったレコードの一番上の段だけを数える

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `fuutou-yomi/` にこのフォルダの中身を置く
2. 数分後に `https://yoheykondo.github.io/portfolio/fuutou-yomi/` で表示されることを確認する
3. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/fuutou-yomi/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの下部（`top`）、集計結果の最下部（`result-bottom`）、送信元の内訳の横（`detail-side`、狭い画面では内訳の下）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：ファイルを選ぶ画面と、集計の数・段階の目安の間（レポートを扱う流れを分けないため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスのこのフォルダには置けません
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- RFC 9989「Domain-based Message Authentication, Reporting, and Conformance (DMARC)」（2026年5月）：https://www.rfc-editor.org/rfc/rfc9989.html
- RFC 9990「DMARC Aggregate Reporting」（2026年5月）：https://www.rfc-editor.org/rfc/rfc9990.html
- RFC 9991「DMARC Failure Reporting」（2026年5月）：https://www.rfc-editor.org/rfc/rfc9991.html
- RFC 7208「Sender Policy Framework (SPF)」：https://www.rfc-editor.org/rfc/rfc7208.html
- dmarc.org「IETF Publishes Updated DMARC Specification」：https://dmarc.org/2026/05/ietf-publishes-updated-dmarc-specification/
