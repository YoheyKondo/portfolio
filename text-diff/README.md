# テキスト差分

変更前と変更後の 2 つの文章を比べ、足した行・消した行・変わった行を色分けし、変わった行の中では違う文字に印を付けるツール。左右に並べる表示（狭い画面では上下に積む）と 1 列の表示を切り替えられます。空白の量の違い（`diff -b`）・大文字と小文字の違い（`diff -i`）・空行だけの違い（`diff -B`）を無視でき、`diff -u` と同じ形（前後 3 行の文脈）の unified diff をコピー・保存できます。追加・削除・変更の行数を数え、左右の入れ替えボタンもあります。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した文章はブラウザの中だけで比べ、外部へ送信しません。localStorage に保存するのは設定だけです（キー `dk-text-diff-v1`）
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/text-diff/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：行の差分（Myers の O(ND) 法）、境界のずらし、空白などを無視する比べ方、似た行の組み合わせ、文字の差分、unified diff |
| `assets/app.js` | 画面のつなぎ込み・左右と 1 列の表示・変わっていない行の折りたたみ・コピー・保存・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- 行は比べ方（`-b`・`-i` の扱い）に合わせた文字列を数に置き換えてから比べる。最後に改行がない行は、改行のある同じ行と別のものにする（`-b` のときは同じものにする。GNU diff と同じ）
- 差分は Myers の O(ND) 法を、両端から探して出会った点で二分する形で使い、記憶を O(N+M) に抑える。片方にしか出てこない行は先に除く（全く違う文章でもすぐ終わる）
- 一致の取り方が何通りもあるとき（同じ行を足したときなど）に備えて、GNU diff の shift_boundaries と同じ手順で変化の塊の位置をずらす。unified diff の塊のまとめ方（あいだの同じ行が 2×文脈 行以下ならまとめる。空行だけの変化は文脈の行数まで）も GNU diff の find_hunk に合わせ、文脈の行は変更前から出す
- 変わった区切りの中では、2 文字ずつの組の重なり（Dice 係数）が 0.4 以上の行どうしを、順番を崩さずに似ている度合いの合計が最大になるように組にし、組にした行だけを文字の単位で比べる（区切りが 2,500 組を超えるときは上から順に組にする）
- 手元の確認で、乱数で作った 400 組と境界の例（空の文章・最後に改行がない・同じ文章・CRLF）を `diff -u`・`-b`・`-i`・`-B` と突き合わせ、約 99% が文字まで同じ、残りも `+` と `-` の行数は同じ（どの行を違いとみなすかだけが違う）だった。設定なしで出した diff は、すべて `patch` で当てると変更後の文章になった
- 扱うのはそれぞれ 10,000 行・100 万文字まで。似た行ばかりが並ぶ 10,000 行どうしの比較は、手元の Node.js で 1 秒ほどかかった

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `text-diff/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/text-diff/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/text-diff/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- GNU Diffutils マニュアル（unified 形式、`-b`、`-B`、`\ No newline at end of file`）：https://www.gnu.org/software/diffutils/manual/diffutils.html
