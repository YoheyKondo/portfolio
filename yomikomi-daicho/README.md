# ヨミコミ台帳

ページの HTML を貼ると、script・img・link・iframe などの読み込み先をホストごとの台帳にまとめ、CSP（コンテンツセキュリティポリシー）を Report-Only から始められる形で nginx・Apache・Cloudflare Pages・CloudFront・meta タグ向けに書き出すツール。手元のファイルから SRI（integrity 属性）の値を計算し、外部のホストごとのメモから外部送信の一覧（CSV）の下書きも作れます。CSP・SRI・サーバーごとの書き方・外部送信の一覧の解説ページつき。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 貼った HTML と選んだファイルはブラウザの中だけで読み、送信も保存もしない。設定と外部送信のメモだけをこの端末の localStorage に保存する
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/yomikomi-daicho/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（台帳 `#ledger`・CSP の書き出し `#csp`・SRI `#sri`・外部送信の下書き `#gaibu`・読みもの `#guides`） |
| `assets/yomikomi.js` | ロジック（HTML の字句解析、読み込み先の分類、台帳、CSP の組み立て、サーバーごとの書き出し、CSV、SRI・CSP の hash） |
| `assets/app.js` | 入力・表示・localStorage への保存・コピー・CSV のダウンロード |
| `assets/style.css` | 見た目 |
| `guide/report-only.html` | 解説：CSP を Report-Only から始める |
| `guide/server-settings.html` | 解説：nginx・Apache・Cloudflare Pages・CloudFront・meta タグの書き方 |
| `guide/sri.html` | 解説：SRI の値の作り方 |
| `guide/gaibu-soshin.html` | 解説：外部送信の一覧の作り方 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |
| `tests/` | ロジックの単体テスト |

## 組み立てのしかた（メモ）

- HTML はブラウザに解釈させず、`yomikomi.js` の小さな字句解析で開始タグと属性を読む（コメントの中は読まない。script・style の中身は文字列のまま取る）
- 拾う読み込み：`script[src]`（実行される type のみ）→ script-src、`link[rel=stylesheet]`・CSS の `@import` → style-src、`img[src|srcset]`・`picture source[srcset]`・`video[poster]`・アイコン・CSS の `url()` → img-src、`@font-face` の `url()` → font-src、`video`・`audio`・`source[src]`・`track` → media-src、`iframe` → frame-src、`object`・`embed` → object-src、`form[action]`・`formaction` → form-action、`base[href]` → base-uri、`link[rel=manifest]` → manifest-src、`link[rel=preload]` は `as` で振り分け
- 出どころは「スキーム://ホスト（:ポート）」の形にする。ページの URL と同じオリジンと相対パスは `'self'`。`data:`・`blob:` はスキームで書く
- 既定で `default-src 'self'`、`object-src 'none'`、`base-uri 'self'`、`form-action 'self'`、`frame-ancestors 'self'`（meta 向けでは省く）。connect-src は HTML から分からないので `'self'` だけ
- インラインの `<script>`・`<style>` は中身の sha256 を hash-source として足す。イベント属性は許さずに警告だけ出す。style 属性は選んだときだけ `style-src-attr 'unsafe-inline'`
- 報告先の URL（https のみ）を入れると、`report-uri` と `report-to csp-endpoint`、`Reporting-Endpoints` ヘッダーを書き出す
- 出典：W3C CSP Level 3・SRI、MDN（Content-Security-Policy、Report-Only、default-src、style-src-attr、SRI）、nginx・Apache・Cloudflare Pages・Amazon CloudFront の公式文書、総務省「外部送信規律」。各解説ページの末尾に一覧がある（2026-12-20 に開いて確かめた）
- 書き出す設定は下書きで、画面・解説で「そのまま本番に入れず、Report-Only で確かめる」と明記している

## 名前について

2026-12-20 に J-PlatPat の商標検索で、商標（検索用）「ヨミコミ台帳」「ヨミコミダイチョウ」「読込台帳」「読み込み台帳」「ヨミコミ」、称呼（類似検索）「ヨミコミダイチョー」を調べ、どれも 0 件だった（簡易な確認で、専門家による調査ではない）。

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：表紙の下（`top`）、読みものの下（`bottom`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：台帳・CSP・SRI・外部送信の各段（HTML を貼ったり設定を選んだりしている途中に広告を挟まない）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスでは置けません。ユーザーサイトのルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイト（セキュリティ診断サービス・CDN など）を置く場合は、リンクの近くに「広告」「PR」と表示する
