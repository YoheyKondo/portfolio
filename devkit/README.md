# devkit（開発小道具の共通部分）

開発補助ツール群「開発小道具」（`regex-check/`・`cron-builder/`・`base64/` など）で共通に使う見た目と処理です。`index.html` を置かないので、トップの作品一覧には出ません。

| パス | 内容 |
| --- | --- |
| `devkit.css` | 共通の見た目（基板をモチーフにした配色・入力欄・ボタン・切り替え・表・「ほかの道具」） |
| `devkit.js` | 共通の処理（`window.Devkit`）：エスケープ、localStorage の安全な読み書き、コピー、保存、切り替えボタン |
| `tools.js` | ツールの一覧（フォルダ名・名前・ひとこと） |
| `sync-nav.mjs` | `tools.js` から各ツールの `index.html` の「ほかの道具」（`<!-- dk-tools:start -->` と `<!-- dk-tools:end -->` のあいだ）を書き直す |
| `tests/devkit.test.mjs` | 一覧とフォルダの食い違い、「ほかの道具」の古さ、外部への通信の API を使っていないことのテスト |

## ツールを足すとき

1. 既存のツール（例：`base64/`）と同じ構成でフォルダを作る。`index.html` は `../devkit/devkit.css` と `../devkit/devkit.js` を読み、「ほかの道具」の印を置く
2. `tools.js` に 1 行足し、`node devkit/sync-nav.mjs` を実行する（全ツールの一覧が書き直される）
3. ルートの `README.md` の作品一覧と、トップの `index.html` の `CATEGORY`（`work`）にも足す

## 決まりごと

- 入力した内容は保存しない。localStorage に保存するのは設定だけ（キーは `dk-<フォルダ名>-v1`）
- 外部へ送らない（`fetch` などを使わない。`tests/devkit.test.mjs` が見張る）
- 入力欄と結果を出す画面には広告を置かない
