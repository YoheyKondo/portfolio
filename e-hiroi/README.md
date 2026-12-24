# エヒロイ

アメブロの記事の URL を貼ると、本文に載った画像を元の大きさでベタ焼き（コンタクトシート）のように並べ、1 枚ずつか ZIP にまとめて保存できる自分用の道具。Instagram は利用規約で自動での収集を禁じているため画像は取り出さず、公式の埋め込みで見るだけにしている（2026-12-24 ユーザー決定「おすすめで」: 自分用でパスワード付き、まずアメブロから、Instagram は公式の埋め込みの範囲）。

- 開くとヨルカケと同じパスワードの入力画面が出る（`assets/gate.js`。番号はリポジトリに書かず、ハッシュだけを置く）
- GitHub Pages のページからはアメブロのページを直接読めない（CORS）ため、自分の Cloudflare Workers に置く中継（`worker/`）を通して読む。中継がないと記事を読めない
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/e-hiroi/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | 道具の本体 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・著作権・免責 |
| `assets/gate.js` | パスワードの入力画面（ヨルカケと同じ作り） |
| `assets/core.js` | 画面に依存しない処理：URL の見分け、中継の設定の読み直し、保存するファイル名、無圧縮の ZIP |
| `assets/app.js` | 画面のつなぎ込み・中継への問い合わせ・画像の読み込み・保存 |
| `assets/style.css` | 見た目（暗室のベタ焼き） |
| `worker/index.mjs` | 中継（Cloudflare Workers）のコード |
| `worker/wrangler.toml` | 中継の設定（名前・許すページの Origin） |
| `tests/core.test.mjs` | `core.js` のテスト |
| `tests/gate.test.mjs` | `gate.js` のテスト |
| `tests/worker.test.mjs` | 中継のテスト（偽の fetch で、読み先と断る場合を確かめる） |
| `sitemap.xml` | 検索エンジン向け |

## 中継がすること・しないこと

- 受け付けるのは `GET /entry?url=<記事の URL>` と `GET /image?u=<画像の URL>` の 2 つだけ
- 記事は `ameblo.jp`（と `s.ameblo.jp`）の `/<ブログID>/entry-<数字>.html` だけを受け付け、`https://ameblo.jp/<ブログID>/entry-<数字>.html` に組み直してから読む（クエリや別のパスは通さない）
- 画像は `stat.ameba.jp/user_images/…` の JPEG・PNG・GIF・WebP だけ。小さい版（`t<8桁>_<番号>`）は元の大きさ（`o<番号>`）に直し、`?caw=` などのクエリは捨てる。返すのは `image/jpeg`・`image/png`・`image/gif`・`image/webp` のときだけ（25MB まで）
- 拾う画像は、記事の本文の要素（`data-uranus-component="entryBody"` か `id="entryBody"`）の中にあり、記事のブログ ID のフォルダにあるものだけ。絵文字（`stat100.ameba.jp`）や関連記事のサムネイルは拾わない
- 1 回に読むのは貼った記事の 1 ページだけ。ブログ全体をたどる・一括で取るといった動きはしない。リダイレクトはたどらずエラーにする
- 使えるのは `ALLOWED_ORIGINS` に書いたページからで、合言葉（`ACCESS_KEY`）が一致したときだけ。Origin のない呼び出し（curl など）は断る

## 中継（Cloudflare Workers）を用意する

本人の Cloudflare アカウントで行う手順。無料枠（Workers Free）の範囲で動く。この PR では Cloudflare には何も設定していない。

1. 手元にリポジトリを取得し、`e-hiroi/worker/` に移る
2. `npx wrangler login` で Cloudflare にログインする
3. 合言葉を決めて登録する（16 文字以上。パスワード生成の道具などで作る）。合言葉はリポジトリに書かない

   ```bash
   npx wrangler secret put ACCESS_KEY
   ```

4. デプロイする

   ```bash
   npx wrangler deploy
   ```

   表示された `https://e-hiroi-relay.<アカウントのサブドメイン>.workers.dev` が中継の URL
5. エヒロイのページを開き、「中継の設定」に中継の URL と合言葉を入れて「保存する」を押す
6. 手元（`python3 -m http.server 8000`）で試すときは、`wrangler.toml` の `ALLOWED_ORIGINS` に `http://localhost:8000` を足すか、`npx wrangler dev` で中継も手元で動かす（中継の URL は `http://localhost:8787`）

合言葉を変えたいときは 3 をやり直し、ページの「中継の設定」も入れ直す。やめるときは Cloudflare のダッシュボードで Worker を削除する。

## 確かめたこと・確かめていないこと（2026-12-24）

- アメブロ（Ameba）の利用規約に、自動での取得や画像の保存を禁じる条文はない。投稿の著作権は投稿者にある（第 12 条）。運営の妨げ（第 13 条）にならないよう、1 回 1 ページ・1 度に 3 枚までの読み込みにしている
- `ameblo.jp/robots.txt` は、すべてのクローラーに対してはトラッキング用のクエリ付きの URL だけを禁じていて、記事のページは禁じていない
- 中継は、作業した環境からアメブロに届かなかったため、実際の記事では動かしていない。本文の要素の目印と画像の URL の形は、公開されている記事の HTML を元にしている。アメブロのページの作りが変わったら `worker/index.mjs` の `sliceEntryBody`・`IMAGE_PATH` を直す

## 出典（2026年12月に確認）

- Ameba利用規約：https://helps.ameba.jp/rules/post_104.html
- アメブロの robots.txt：https://ameblo.jp/robots.txt
- Instagram 利用規約：https://help.instagram.com/581066165581870
- Cloudflare Workers「Limits」：https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers「Secrets」：https://developers.cloudflare.com/workers/configuration/secrets/
