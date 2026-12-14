# ハコビミチ

家具・家電が搬入経路を通るかを確かめるツール。外形寸法（幅×奥行×高さ）と、玄関から順にドア・廊下の曲がり角の寸法を入れると、区間ごとに「通る／ギリギリ／通らない」を判定し、対策と、いちばん厳しい曲がり角の平面図（SVG）を出します。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力内容はブラウザの localStorage にだけ保存し、外部へ送信しません
- 公開先：`https://yoheykondo.github.io/portfolio/hakobimichi/`

## 判定のしかた（2次元の簡略計算）

- 荷物は直方体として扱い、床と平行に動かす前提。「片側の余裕」（初期値 3cm）を、通路の幅からは両側、高さからは上側だけ引いて判定する
- ドア・開口：進む向きと直角な断面（2辺）が、通れる幅×高さに収まるか。向きは6通り（冷蔵庫など「立てたまま」は高さを上下に固定）を試す
- 曲がり角：上下にする寸法を選び（天井高に収まるもののみ）、残り2辺 w ≤ L を平面で回す。幅 A→B の直角の角で、斜めに回して通せる長さの上限は
  `min θ { A/sinθ + B/cosθ − w/(sinθ·cosθ) }`。数値計算（720分割＋黄金分割）で求める。短い荷物は回さずに角の中でずらすだけで曲がれる場合（w ≤ A かつ L ≤ B など）も判定する
- 候補の向きのうち、ふだんの向き（高さが上下）で余裕 5cm 以上あればそれを、なければ余裕の最も大きい向きを表示
- 脚を外せる場合は、高さを置き換えた判定も行う
- 持ち上げて傾ける運び方、階段・エレベーター、出っ張りは計算しない（画面に明記）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・経路の入力 `#route`・判定 `#result`） |
| `assets/judge.js` | 判定ロジック（曲がり角の計算・ドアの判定・保存データの検証）。DOM に依存せず Node でも動く |
| `assets/draw.js` | 曲がり角の平面図（SVG 文字列）を作る |
| `assets/app.js` | 画面の切り替え・入力・結果表示・localStorage への保存 |
| `assets/style.css` | 見た目（ライト／ダーク対応） |
| `guide/measure-route.html` | 解説：搬入経路の測り方と計算の考え方（早見表つき） |
| `guide/before-buying.html` | 解説：大型家具・家電を買う前に確かめること |
| `sitemap.xml` | 検索エンジン向け（robots.txt と .nojekyll は置かない） |

## 公開手順（GitHub Pages）

1. このフォルダを `YoheyKondo/portfolio` リポジトリの `hakobimichi/` に置いてコミット・プッシュする
2. リポジトリの Settings → Pages が `master` / `(root)` から配信されていることを確認する
3. 数分後に `https://yoheykondo.github.io/portfolio/hakobimichi/` で表示されることを確認する
4. Google Search Console で `https://yoheykondo.github.io/portfolio/hakobimichi/sitemap.xml` を送信する

## 広告を入れるとき（審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所。空のあいだは CSS（`:empty`）で表示されない
  - 置く：トップ（`top`）、判定結果の下（`result`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：経路の入力画面（寸法を測りながら入力するため、誤タップを防ぐ）
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典

- 埼玉県 消費生活相談の事例「広告とイメージが違うけれど…通信販売はクーリング・オフできません」：https://www.pref.saitama.lg.jp/b0304/shohisoudan/jirei/tsuhan/henpinkoukan.html （通信販売にクーリング・オフ制度がないこと、返品特約、特約がない場合の8日以内・送料消費者負担、消費者ホットライン188）
- 環境省「家電リサイクル法Q&A（5）」：https://www.env.go.jp/recycle/kaden/qa/q05.html （対象4品目、小売業者の引取義務、購入時点で引取りを求める必要があること、収集運搬料金・再商品化等料金）
- 曲がり角の計算式と早見表は、直角の通路で長方形を回す一般的な幾何の考え方から自前で計算（`assets/judge.js`）
