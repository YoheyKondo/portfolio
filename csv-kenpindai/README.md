# CSV検品台

CSVファイルを表計算ソフトや取り込みシステムに渡す前に検品するツール。文字コード（UTF-8 の BOM あり・なし、Shift_JIS、UTF-16）と区切り文字を判定し、列数のずれ・閉じていない引用符・改行コードの混在・先頭の0が消える値・15桁を超える番号・日付や指数に化ける値・日付の書き方の混在・全角と半角の数字の混在・前後の空白・重複行などを一覧にします。直したファイルを .xlsx・BOM付きUTF-8・Shift_JIS（置き換え一覧つき）・UTF-8（BOMなし）で書き出せます。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 読み込んだファイルはブラウザの中だけで扱い、外部へ送信しません。localStorage に保存するのは書き出しの設定だけで、ファイルの中身は保存しません
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/csv-kenpindai/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・検品結果 `#check`・書き出し `#fix`・書き出し完了 `#done`） |
| `assets/csvcore.js` | 画面に依存しない処理：文字コード判定、区切り文字の判定、CSV の読み取り、検品、値の直し、CSV への書き出し、Shift_JIS の書き出し、.xlsx（OOXML＋無圧縮 ZIP）の組み立て |
| `assets/app.js` | 画面の切り替え・ファイルの読み込み（FileReader）・表示・ダウンロード・設定の localStorage |
| `assets/style.css` | 見た目 |
| `guide/excel-mojibake.html` | 解説：CSVをExcelで開くと文字化けする理由と直し方（UTF-8・BOM・Shift_JIS） |
| `guide/leading-zero.html` | 解説：CSVの先頭の0が消える・日付や指数に化けるのを防ぐ方法 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- 文字コード：BOM を最優先し、次に UTF-8 として正しく読めるか（`TextDecoder('utf-8', {fatal:true})`）を見て、読めなければ Shift_JIS とみなす。画面で選び直せる
- 読み取り：RFC 4180 を基本に、CRLF・LF・CR のどれでも行を区切る。引用符の中の改行・`""` を扱い、閉じていない引用符や値の途中の引用符は最後まで読んだうえで印を付ける
- Shift_JIS の書き出し：`TextDecoder('shift_jis')` で2バイト文字をすべて一度だけ読み、逆引き表を作る。同じ文字が2か所にあるときは WHATWG Encoding Standard と同じく、NEC 選定 IBM 拡張（ポインタ 8272〜8835）を除いて最初の位置を使う。外字（私用領域）は書き出さない。表せない文字は近い文字（例：𠮷→吉、〜→～）か 〓 に置き換え、置き換え一覧（UTF-8 BOM 付き CSV）を作る
- .xlsx：`[Content_Types].xml`・`_rels/.rels`・`xl/workbook.xml`・`xl/_rels/workbook.xml.rels`・`xl/styles.xml`・`xl/worksheets/sheet1.xml` を自前で組み立て、無圧縮（stored）の ZIP に CRC32 つきで入れる。値はインライン文字列（`t="inlineStr"`、書式は文字列 `@`）で書くので先頭の0が残る。0で始まらない15桁以内の数字だけの列は、設定により数値で書く。無圧縮のため、ファイルは CSV より大きくなる（10万行・6列で約47MB）
- 「表計算ソフトで変わる」判定：`=`・`+`・`@`・タブ・CR・LF（全角の `＝`・`＋`・`＠` も）で始まる値と、数値ではない `-`・`－` で始まる値（数式として読まれる形。負の数と `-` だけの値は除く）、`0` で始まる2桁以上の数字、有効桁数が15桁を超える数字、`123E5` のような指数の形、`1-2`・`3/4`・`1-2-3`・`MAR1` のような月日の形、`12:30` のような時刻の形。どう読まれるかは環境によるため目安。これらがある列は .xlsx で文字列のセルにする
- CSV の書き出し：区切り文字は読み込んだファイルと同じ（選んで変えられる。タブのときは拡張子 `.tsv`）。数式として読まれる値の先頭に `'` を付ける設定がある（既定でオン）
- 読み込めるファイルは20MBまで（処理はすべてメインスレッドで同期して行うため）。10MBを超えると、時間がかかる旨を表示する

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `csv-kenpindai/` にこのフォルダの中身を置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/csv-kenpindai/` で表示されることを確認する
4. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/csv-kenpindai/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：解説記事の導入後と末尾（`guide/*.html` の `article-top` / `article-bottom`）
  - 置かない：`index.html` の全画面（読み込んだCSVの中身をメモリに持ち、表示する画面のため。トップ画面もファイルを読み込む操作をする画面なので置かない）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、`yoheykondo.github.io/portfolio/csv-kenpindai/` のようなサブパスでは置けません。ユーザーサイト（`YoheyKondo.github.io` リポジトリ）のルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- Microsoft サポート「Keeping leading zeros and large numbers」：https://support.microsoft.com/en-us/excel/keeping-leading-zeros-and-large-numbers
- Microsoft サポート「Set automatic data conversions」：https://support.microsoft.com/en-us/excel/set-automatic-data-conversions
- Microsoft サポート「Opening CSV UTF-8 files correctly in Excel」：https://support.microsoft.com/en-us/excel/opening-csv-utf-8-files-correctly-in-excel
- Microsoft サポート「Import or export text (.txt or .csv) files」：https://support.microsoft.com/en-us/office/import-or-export-text-txt-or-csv-files-5250ac4c-663c-47ce-937b-339e391393ba
- Microsoft サポート「Text Import Wizard」：https://support.microsoft.com/en-us/excel/text-import-wizard
- Microsoft サポート「Data import and analysis options in Excel」：https://support.microsoft.com/en-us/excel/data-import-and-analysis-options-in-excel
- Microsoft サポート「Save a workbook to text format (.txt or .csv)」：https://support.microsoft.com/en-us/excel/save-a-workbook-to-text-format-txt-or-csv
- Microsoft サポート「Excel specifications and limits」：https://support.microsoft.com/en-us/excel/excel-specifications-and-limits
- RFC 4180「Common Format and MIME Type for Comma-Separated Values (CSV) Files」：https://rfc-editor.org/rfc/rfc4180
- WHATWG「Encoding Standard」：https://encoding.spec.whatwg.org/
- OWASP「CSV Injection」：https://community.owasp.org/attacks/CSV_Injection
