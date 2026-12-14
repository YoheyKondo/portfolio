---
paths:
  - '**/*.html'
  - '**/*.css'
  - '**/*.js'
---

# HTML / CSS / JavaScript の規約

- ビルドなしの素の DOM API で書く。ライブラリ・フレームワーク・CDN を使わない
- パスは相対パスで書く。公開先が `/portfolio/` のサブパスなので、`/` で始まる絶対パスは壊れる（`check.mjs` が検出する）
- 外部ドメインからの読み込み（フォント・画像・スクリプト・iframe）や外部への送信を足すときは、人の確認が必要な変更として扱う（AGENTS.md）。フォントは `fonts/` に同梱したもの（OFL）を相対パスで読み、外部から読み込まない（2026-12-14 ユーザー決定。使い方は `/design`）
- 画面を作る・作り直すときは `/design` の指針（方向性の宣言・タイポグラフィ・色・モーション・背景）に沿う
- 利用者の入力は端末の `localStorage` にだけ保存する。読み出しは `try` / `catch` で囲み、保存値の形が想定と違えば捨てて既定値に戻す（壊れた保存値で画面が出なくならないように）
- 文字列を DOM に入れるときは `textContent` か `createElement` を使う。テンプレート文字列を `innerHTML` に入れるときは、差し込む値をすべてエスケープ関数（例: `koori-dandori/assets/app.js` の `esc()`）に通す
- ページには `<!DOCTYPE html>`、`<html lang="ja">`、`<meta charset="utf-8">`、viewport、`<title>`、`<meta name="description">` を置く（トップのアプリ一覧が title と description を読む。`check.mjs` が検査する）
- 色はファイルの `:root` の CSS 変数で指定し、値の直書きを増やさない
- アクセシビリティ: 画像に `alt`、フォーム部品に `<label>`、押せるものは `<button>` か `<a>` にしてキーボードで操作できるようにする。本文の文字と背景のコントラストは 4.5:1 以上（WCAG AA）
- スマートフォン幅（375px）とデスクトップ幅の両方で崩れないようにする。画面に関わる変更はスクリーンショットで確かめる（手順は `/design-review`）
- アプリにページを足したら、そのアプリの `sitemap.xml` と `README.md` のファイル表も更新する
