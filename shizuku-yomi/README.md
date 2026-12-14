# シズクヨミ

冬の夜、窓が結露しそうかを確かめるツール。室温・湿度・今夜の最低気温・窓ガラスの種類を入れると、窓ガラス室内側の表面温度と露点を推定し、結露しやすさの目安と「何%までなら結露しにくいか」を出します。部屋ごとに数値を保存できます。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力内容はブラウザの localStorage（キー `shizuku-yomi-v1`）にだけ保存し、外部へ送信しません。気象データも取得しません
- 公開URL：`https://yoheykondo.github.io/portfolio/shizuku-yomi/`

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（今夜＝保存した部屋の一覧・判定する＝入力と部屋の管理・結果） |
| `assets/calc.js` | 計算ロジック（露点・表面温度・湿度の上限・判定・入力値の読み取り）。Node からも `require` できる |
| `assets/app.js` | 画面の切り替え、保存、窓の図とグラフの描画 |
| `assets/style.css` | 見た目（夜の窓をモチーフにした暗い配色のみ） |
| `guide/why-windows-fog.html` | 解説：窓はなぜ結露する？露点と窓ガラスの表面温度 |
| `guide/reduce-condensation.html` | 解説：冬の窓の結露を減らす、今夜からできること |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |

## 計算の前提

- 露点：Magnus 型の近似式 `es(t) = 6.112·exp(17.62·t/(243.12+t))` [hPa]（WMO CIMO Guide の水面上の式）
- 窓ガラスの表面温度：定常一次元 `Ts = Ti − U × Rsi × (Ti − To)`、室内側表面熱伝達抵抗 `Rsi = 0.13 m²K/W`（JIS A 2102-1 などの室内側の値。外壁の計算で使う 0.11 より冷えやすい側）
- U値（ガラス中央部の目安）：単板 約6 / 複層 約2.6〜3.1 / Low-E複層 約1.5〜2.0 / トリプル・真空 約0.7〜1.2。計算には範囲の上側（6.0 / 3.1 / 2.0 / 1.2）を使う
- 判定：表面温度 − 露点 ≦ 0 →「結露しやすい」、0〜2℃ →「結露に注意」、2℃以上 →「結露しにくい」
- 「余裕を見た湿度の上限」は露点が表面温度より2℃低くなる湿度。窓枠（特に金属製）は計算に含めていない

## 公開手順（GitHub Pages）

1. このフォルダを `YoheyKondo/portfolio` リポジトリの `shizuku-yomi/` に置いてコミット・プッシュする
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/shizuku-yomi/` で表示されることを確認する
4. Google Search Console に登録し、`sitemap.xml` を送信する

## 広告を入れるとき（審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの手順の下（`top`）、結果画面のいちばん下（`result`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：入力画面（`#check`。数値の入力ミスや誤タップを防ぐため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- `ads.txt` はドメインのルートに置く必要があるため、`/portfolio/shizuku-yomi/` のようなサブパスには置けません。ユーザーサイトのリポジトリのルートか、独自ドメインに移すときに対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典

- J-Net21（中小企業基盤整備機構）窓の二重窓化に関するQ&A（ガラスの熱貫流率の代表値）：https://j-net21.smrj.go.jp/development/energyeff/Q1225.html
- 建築研究所『建築研究資料 No.161 開口部の日射熱取得性能および断熱性能の評価方法』：https://www.kenken.go.jp/japanese/contents/publications/data/161/all.pdf
- 同 第4章「熱貫流率」（JIS R 3107 の代表値と幅、JIS A 2102-1 の室内側表面熱伝達抵抗 0.13）：https://www.kenken.go.jp/japanese/contents/publications/data/161/5.pdf
- 建築研究所 外皮性能の計算プログラム 技術情報 第三節（表面熱伝達抵抗、建具ごとの開口部の熱貫流率）：https://www.kenken.go.jp/becc/documents/house/3-3_180402_v11_PVer0201.pdf
- 米国エネルギー省 Building America Solution Center「High-Performance (ENERGY STAR) Windows」：https://basc.pnnl.gov/resource-guides/high-performance-energy-star-windows
- NSF NCAR EOL「Water Vapor Pressure Formulations」（WMO CIMO Guide の式）：https://www.eol.ucar.edu/data-software/conventions-and-standards/water-vapor-pressure-formulations
- 東京都保健医療局「健康・快適居住環境の指針」17分野と37指針：https://www.hokeniryo.metro.tokyo.lg.jp/kankyo/kankyo_eisei/jukankyo/indoor/kenko/kenkai_bunyatosisin.html
- 東京都保健医療局サイト掲載の資料「結露対策」：https://www.hokeniryo1.metro.tokyo.lg.jp/allergy/pdf/indoor02.pdf
- 大澤元毅（国立保健医療科学院）「建築の結露と健康性」：https://www.niph.go.jp/soshiki/09seikatsu/arch/008.pdf
