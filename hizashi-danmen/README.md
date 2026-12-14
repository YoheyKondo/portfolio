# ヒザシ断面

地域・窓の向き・階数・前の建物（高さ・距離）・バルコニーの奥行きから、冬至・春分・夏至などに直射日光が部屋の床のどこまで届くかを断面図（SVG）で描き、窓に直射が当たる時間帯を日本時間で見積もるツール。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力内容はブラウザの localStorage にだけ保存し、外部へ送信しません
- 公開先：`https://yoheykondo.github.io/portfolio/hizashi-danmen/`
- 計算は簡易な目安です。日影規制（建築基準法第56条の2）の判定ではありません

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ・断面で調べる・結果まとめ。`#top` / `#tool` / `#summary` で切り替え） |
| `assets/sun.js` | 太陽位置（赤緯・均時差・時角 → 高度・方位）、南中・日の出入り、断面の計算。Node からも `require` できる |
| `assets/cities.js` | 都市の緯度・経度（24都市） |
| `assets/app.js` | 画面・断面図の描画・保存 |
| `assets/style.css` | 見た目 |
| `guide/sun-angle-seasons.html` | 解説：季節と太陽の高さ、地域別の南中高度と奥行き |
| `guide/viewing-checklist.html` | 解説：内見で日当たりを確かめるときのチェックポイント |
| `about.html` | サイトについて・計算方法・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |

## 計算のしくみ

- 太陽位置：Jean Meeus『Astronomical Algorithms』にもとづく低精度式（NOAA の太陽計算機と同じ系統）。JST の時刻 → ユリウス日 → 赤緯・均時差 → 真太陽時（均時差＋経度補正 4分/度）→ 時角 → 高度・方位
- 断面：太陽の方位と窓の正面の角度差 `rel` から、見かけの高度 `tan(prof) = tan(高度) / cos(rel)` を求め、前の建物・腰壁（高さ1.1m）・上階バルコニー（床厚0.2m）で窓を通れる高さの範囲を決め、床に落ちる日だまりの範囲を出す
- 直射時間：1分刻みで1日を調べ、窓に直射が当たる時間を合計（窓の面と5°以内の光は数えない）
- 確認：国立天文台「各地のこよみ」の24地点（2026年12月22日）と東京・札幌・那覇（2027年6月21日）、東京（2027年3月21日）の日の出・南中・日の入り・南中高度と比較し、時刻は1分以内、高度は0.1°以内で一致

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの直下に `hizashi-danmen/` フォルダごと置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/hizashi-danmen/` で表示されることを確認する
4. Google Search Console にサイトを登録し、`sitemap.xml` を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップ（`top`）、結果まとめの下（`summary`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：断面で調べる画面（入力と計算の画面のため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、`yoheykondo.github.io/portfolio/` のようなサブパスには置けません。ユーザーサイト（`YoheyKondo.github.io` リポジトリ）のルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典

- 国立天文台 暦計算室「各地のこよみ」（各地点の緯度・経度、日の出入り・南中時刻・南中高度）：https://eco.mtk.nao.ac.jp/koyomi/dni/
- 国立天文台 暦計算室「令和9年（2027）暦要項」二十四節気：https://eco.mtk.nao.ac.jp/koyomi/yoko/2027/rekiyou272.html
- 国立天文台 暦計算室「暦Wiki／季節はなぜ変化するのか？」：https://eco.mtk.nao.ac.jp/koyomi/wiki/B5A8C0E12FB5A8C0E1A4CFA4CAA4BCCAD1B2BDA4B9A4EBA4CEA4ABA1A9.html
- 国立天文台 暦計算室「暦Wiki／太陽時」：https://eco.mtk.nao.ac.jp/koyomi/wiki/C2C0CDDBBBFE.html
- NOAA Global Monitoring Laboratory「Solar Calculation Details」（計算式の出どころ・精度）：https://gml.noaa.gov/grad/solcalc/calcdetails.html
- 国土地理院「方位磁石の指す北は動き続けています」：https://www.gsi.go.jp/buturisokuchi/press_magnetic_charts2020.html
- 横浜市「日影による建築物の高さの制限」の解説：https://www.city.yokohama.lg.jp/business/bunyabetsu/kenchiku/tetsuduki/jorei/nitiei.html
