# ヒモチ計

HTTP のキャッシュ用のヘッダーを読むツール。`Cache-Control`・`Expires`・`ETag`・`Last-Modified`・`Age`・`Vary`・`Set-Cookie` などを貼ると、ブラウザと CDN それぞれで「新鮮」「古いまま返す」「再検証」の時間を時間軸の帯で示し、Age を引いた残り時間も出す。事故になりやすい組み合わせ（public と Set-Cookie、Vary: Cookie、no-cache と no-store の取り違えなど）を警告し、ファイルの種類ごとの方針から nginx・Apache（.htaccess）・_headers 形式の設定例を書き出す。解説記事つき。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 貼ったヘッダーはブラウザの中だけで読み、送信しない。種類・キャッシュ層・表示範囲・書き出しの選択と「貼った内容をこの端末に残す」だけを localStorage に保存する（残すをオンにしたときだけ、貼った内容も保存する）
- PC 向け。スマホの幅でも崩れないようにしている
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/himochi-kei/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・貼り付け `#shindan`・時間軸 `#kekka`・書き出し `#kakidashi`） |
| `assets/cache.js` | ロジック（ヘッダーの読み取り、Cache-Control の字句解析、日付、層ごとの新鮮な時間と古いまま返す時間の計算、警告、時間軸の区間、設定の書き出し） |
| `assets/samples.js` | 例のヘッダー（架空のサイト） |
| `assets/app.js` | 画面の切り替え・表示・コピー・localStorage への保存 |
| `assets/style.css` | 見た目 |
| `guide/cache-control.html` | 解説：Cache-Control の読み方 |
| `guide/no-cache-no-store.html` | 解説：no-cache と no-store の違い |
| `guide/stale-while-revalidate.html` | 解説：stale-while-revalidate はいつ効くのか（CDN 各社の公式の説明へのリンクつき） |
| `guide/etag-304.html` | 解説：ETag と Last-Modified、304 が返る条件 |
| `guide/age.html` | 解説：Age ヘッダーと残り時間の計算 |
| `guide/vary.html` | 解説：Vary: Cookie でキャッシュが効かない理由 |
| `guide/set-cookie.html` | 解説：Set-Cookie と共有キャッシュの事故 |
| `guide/furui-hyouji.html` | 解説：更新したのに古い表示が出るときの調べ方 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・商標・免責 |
| `sitemap.xml` | 検索エンジン向け |
| `tests/` | ロジックの単体テスト |

## 計算の決まり（メモ）

- 貼った文字から「名前: 値」の行を読む。`curl -v` の `>`・`*` の行は読み飛ばし、`<` は外す。`HTTP/…` の行が複数あるときは最後の応答を使う。名前を付けずに Cache-Control の値だけを貼ったときは、Cache-Control として読む
- 時間軸の 0 はオリジンが応答を作った時点。Age はブラウザと CDN の両方の持ち時間から引く（RFC 9111 4.2.3）
- 新鮮な時間は、CDN では `s-maxage` → `max-age` → `Expires − Date` → 見込み、ブラウザでは `max-age` → `Expires − Date` → 見込みの順。見込みは `Last-Modified` から `Date` までの 1 割で、見込みでキャッシュしてよいステータス（200・301・404 など）か `public` のときだけ。読めない Expires・秒数はすでに期限切れ（0 秒）、重複した指定は最初の値
- `no-cache`（項目名なし）は新鮮な時間 0。`no-store` はどこにも保存しない。`private`（項目名なし）は CDN に保存しない
- 古いまま返す時間（`stale-while-revalidate`）は、`no-cache`・`must-revalidate`（CDN では `proxy-revalidate` も）があると 0。「汎用の解釈」はこれだけを当てはめ、「s-maxage があると古い配信を止める実装」は `s-maxage` があっても 0 にする（RFC 9111 5.2.2.10 は s-maxage に proxy-revalidate の意味を含めている）。2 つの結果が違うときだけ 3 本目の帯を出す
- `CDN-Cache-Control`（RFC 9213）があれば、CDN の帯の計算に使う。`Surrogate-Control` は計算に入れない
- CDN の管理画面の設定（最小・最大の時間など）は分からないので入れていない。画面と解説に「汎用の解釈」と書き、各社の公式の説明へリンクしている
- 解説・警告の文は、RFC 9111・RFC 5861・RFC 8246・RFC 9110 をもとに自分の言葉で書いている

## 名前について

2026-12-23 に J-PlatPat の商標検索で、商標（検索用）「ヒモチ計」「ヒモチケイ」「日持ち計」「日持計」「ひもちけい」を調べて 0 件、称呼（類似検索）「ヒモチケイ」は 1 件（医薬品の区分の別の名前）だった（簡易な確認で、専門家による調査ではない）。CDN 各社の名前は解説記事のリンクの説明にだけ使い、関係がないことを書いている。

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの読みものの上（`top`）、時間軸のページの末尾（`result-bottom`）、書き出しのページの末尾（`export-bottom`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：貼り付けの画面、時間軸の帯と警告のあいだ（貼ったデータを扱っている途中に広告を挟まない）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスでは置けません。ユーザーサイトのルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイト（関連書籍など）を置く場合は、リンクの近くに「広告」「PR」と表示する
