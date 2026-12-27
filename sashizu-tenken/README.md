# サシズ点検

コーディング AI に読ませる指示書（AGENTS.md・CLAUDE.md など）を貼ると、ブラウザの中だけで、毎回読まれる分量の目安、する指示としない指示の食い違いの候補、同じ・ほぼ同じ指示の重複、API キーらしき文字列、古いコマンドや混ざったパッケージマネージャー、あいまいな言い回しを一覧にし、整理案を差分で出すツール。ルートとサブフォルダの指示書を一緒に貼ると、フォルダごとに上からたどって読まれる合計も示す。日本語の解説ページつき。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 貼った内容はブラウザの中だけで処理し、外部へ送信しない。「この端末に残す」をオンにしたときだけ localStorage に保存する
- 見つけた秘密らしき値は、画面・整理案・コピーする文章では伏せる
- 結果は目安で、食い違い・重複は語の重なりから見つけた候補であることを画面に明記している
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/sashizu-tenken/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・入力 `#check`・点検結果 `#result`） |
| `assets/check.js` | 点検のロジック（行の読み取り、トークン数の目安、フォルダごとの合計、する・しないの見分け、食い違い・重複・秘密らしき文字列・コマンドの検出、整理案と差分） |
| `assets/app.js` | 画面の切り替え・ファイルのタブ・読み込み・表示・例の指示書・コピー |
| `assets/style.css` | 見た目 |
| `guide/bunryou.html` | 解説：分量の目安（200 行・32 KiB・トークン数）と減らし方 |
| `guide/kuichigai.html` | 解説：食い違いと重複の見つけ方・直し方 |
| `guide/himitsu.html` | 解説：指示書に秘密の値を書かない |
| `guide/oyako.html` | 解説：親子フォルダの指示書がどこで読まれるか、CLAUDE.md と AGENTS.md を両方置くとき |
| `guide/kakikata.html` | 解説：守られやすい書き方、古いコマンドと混ざったコマンド |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |
| `tests/check.test.mjs` | `check.js` の単体テスト |

## 点検のしかた（メモ）

- 指示として読むのは、コードブロック・見出し・表の区切り・空行を除いた行。箇条書きの印は外して比べる
- トークン数は、日本語（漢字・かな・全角記号）を 1 字 1 トークン、それ以外を空白を除いた 4 字で 1 トークンとした目安。目盛りの線（約 2,500・約 6,000）はこのツールの目安
- 1 ファイル 200 行を超えると中くらい（Claude Code の資料の目標）。ルートから作業フォルダまでの合計が 32 KiB を超えると高い（Codex の `project_doc_max_bytes` の既定値）
- フォルダごとの合計は、パスの上下関係（`web/AGENTS.md` は `AGENTS.md` の下）で決める。兄弟のフォルダは一緒に読まれないものとして、重複・食い違いも探さない
- 食い違いの候補：する指示（必ず・使う・always・must など）としない指示（しない・禁止・避ける・never など）の組で、コードの名前・英単語・カタカナ語・漢字の語が重なるもの。コードの名前が重なるか、重なりの点数が 4 以上なら中くらい
- 重複：記号と空白を除いて完全に同じなら中くらいで、整理案では後に読まれるほうを消す。話題の語がすべて同じで 2 字ずつの組が 7 割以上重なるものは参考で、消さない
- 秘密らしき文字列：各社のキーの形・秘密鍵・JWT・URL のパスワードは高い。`API_KEY=` のような代入の形は中くらいで、`<...>`・`${...}`・`xxxx`・`process.env.` などの見本や参照は数えない
- コマンド：一緒に読まれる指示書に npm・yarn・pnpm・bun（または pip・uv・poetry）のうち 2 つ以上のコマンドがあれば中くらい。docker-compose・create-react-app・TSLint・node-sass・Bower・`setup.py install` は参考
- 入力の上限：ファイル 12 個、1 ファイル 20 万字、合計 60 万字。重複の指摘は 60 件、食い違いの候補は 30 件、あいまいな言い回しは 1 ファイル 8 件で止める

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `sashizu-tenken/` にこのフォルダの中身を置く
2. 数分後に `https://yoheykondo.github.io/portfolio/sashizu-tenken/` で表示されることを確認する
3. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/sashizu-tenken/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの下部（`top`）、点検結果の最下部（`result-bottom`）、指摘の詳しい説明の下（`detail-side`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：指示書を貼る画面と、指摘の一覧の間（貼った内容を扱う流れを分けないため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を載せる（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスのこのフォルダには置けません
- 書籍などのアフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- Claude Code Docs「How Claude remembers your project」：<https://code.claude.com/docs/en/memory>
- OpenAI「Custom instructions with AGENTS.md」（Codex）：<https://developers.openai.com/codex/guides/agents-md>
