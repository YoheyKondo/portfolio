# モジケズリ

日本語の Web フォントを、ページで使う字だけに削って軽くするツール。TTF・OTF・WOFF のフォントを選び、ページの文章や「JIS 第1水準」などのひな形から残す字を選ぶと、その字だけが入ったフォント（WOFF か元の形）と、`unicode-range` つきの `@font-face` の CSS を書き出します。サブセット化の考え方・`unicode-range` の書き方・削ってよいフォントの見分け方の解説ページつき。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 選んだフォントと貼った文章はブラウザの中だけで読み、送信も保存もしない。字のひな形と書き出しの設定だけをこの端末の localStorage に保存する
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/moji-kezuri/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（フォント `#font`・残す字 `#chars`・書き出し `#out`・読みもの `#guides`） |
| `assets/kezuri.js` | ロジック（sfnt・WOFF の読み書き、cmap、glyf・loca、CFF の組み直し、名前の付け替え、unicode-range と CSS） |
| `assets/jis.js` | JIS X 0208 の非漢字・第1水準・第2水準の字の一覧 |
| `assets/app.js` | 入力・表示・WOFF の圧縮と展開・保存・見え方の確認・localStorage への保存 |
| `assets/style.css` | 見た目 |
| `guide/subset.html` | 解説：日本語 Web フォントを軽くする（サブセット化） |
| `guide/unicode-range.html` | 解説：`@font-face` と `unicode-range` の書き方 |
| `guide/license.html` | 解説：削ってよいフォントの見分け方（fsType・OFL の予約フォント名） |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |
| `tests/` | ロジックの単体テスト（`fixtures.mjs` はテスト用の小さなフォントをその場で組み立てる） |

## 組み立てのしかた（メモ）

- グリフの番号は変えず、残さないグリフの中身だけを空にする（TrueType は loca の長さを 0 に、CFF は charstring を `endchar` だけに）。番号を詰めると hmtx・GSUB・GPOS などの番号をすべて書き直す必要があるため
- TrueType の複合グリフは部品のグリフも残す。CFF の `seac`（アクセントつきの字を2つのグリフで描く古い書き方）はたどらない
- CFF は Top DICT・Private DICT の位置を指す値をいつも 5 バイトで書き直し、charset・Encoding・FDSelect・FDArray・Private・ローカルの Subrs は元のバイトのまま並べ直す
- cmap は残した字だけで作り直す（BMP は (3,1) format 4、BMP の外の字があるか format 4 が 64KB を超えるときは (3,10) format 12）。異体字セレクタ（format 14）は外れる
- 既定で DSIG・GSUB・GPOS・GDEF・BASE・JSTF・morx・mort・kerx・feat・hdmx・LTSH・VDMX を外す（GSUB などは「残す」を選べる）。post は名前なしの 3.0 にする
- fsType の 0x0100（サブセット化してはいけない）は削らない。可変フォント（fvar）・CFF2・WOFF2・.ttc は読まない
- 書き出しは WOFF 1.0（表ごとに CompressionStream の `deflate` で縮める）か元の形。WOFF2 は Brotli の圧縮が要り、ブラウザの標準の機能だけでは作れないため対応しない
- 書き出したフォントは、その場で FontFace で読み込み、ブラウザが読めるかを確かめる
- `jis.js` は WHATWG Encoding の shift_jis で区点（1〜8 区・16〜47 区・48〜84 区）を Unicode に直して作った（`tests/kezuri.test.mjs` が同じ手順で作り直して比べる）
- 手元での確認（2026-12-21）：TrueType・CFF・CID の CFF の実際のフォントで削り、OpenType Sanitizer（ブラウザがフォントを読むときの検査）と fontTools で読めることを確かめた
- 出典：Microsoft「OpenType specification」（OS/2・cmap・glyf・loca・name・post）、Adobe Technical Note #5176（CFF）・#5177（Type 2 Charstring）、W3C「WOFF File Format 1.0」、MDN（unicode-range・font-display）、SIL「Webfonts and Reserved Font Names」

## 名前について

2026-12-21 に J-PlatPat の商標検索で、商標（検索用）「モジケズリ」「文字削り」「文字ケズリ」「もじけずり」を調べて 0 件、称呼（類似検索）「モジケズリ」で 1 件（第 29 類の食品「かつぶしめし削り」）だった（簡易な確認で、専門家による調査ではない）。

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：表紙の下（`top`）、読みものの下（`bottom`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：フォント・残す字・書き出しの各段（ファイルを選んだり字を選んだりしている途中に広告を挟まない）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスでは置けません。ユーザーサイトのルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイト（フォントの販売・Web フォント配信サービスなど）を置く場合は、リンクの近くに「広告」「PR」と表示する
