# パーミッション計算

chmod のパーミッションを、チェックボックス（所有者・グループ・その他 × 読み・書き・実行と setuid・setgid・sticky）、8 進数（`644`・`0755`・`4755`）、記号（`rwxr-xr-x`、s・S・t・T を含む）、コマンド（`chmod 755 file` と `chmod u=rwx,g=rx,o=rx file`）のあいだで相互に変換するツール。どの形でも入力でき、`ls -l` の `-rwxr-xr-x` や `drwxr-sr-x`、`a+x` のような足し引きの形も読みます。ファイルとディレクトリでの意味の説明、よく使うモード、umask から新しいファイルとディレクトリのモードを出す計算もあります。

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力したモードはブラウザの中だけで計算し、外部へ送信しません。localStorage に保存するのは設定（対象・umask）だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/chmod-calc/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：8 進数・記号・`ls -l` の形・chmod の記号の形の読み取りと書き出し、umask、意味の説明、よく使うモード |
| `assets/app.js` | 画面のつなぎ込み・コピー・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- モードは 0〜0o7777 の整数で持ち、どの形もいったんこの整数にしてから書き出す
- 8 進数の 1〜3 桁は、chmod と同じく足りない上の桁を 0 とする（`7` は `0007`）
- 記号の形の当てはめ方は GNU chmod に合わせる：u・g・o・a を省くと umask で立っているビットを変えない、`=` は書いていない特別なビットも消すがディレクトリの setuid・setgid は残す、`s` は u と g にだけ・`t` は o（か a・省略）にだけ効く、`X` はディレクトリかすでにだれかに実行権があるときだけ x になる、`g=u` のように別の対象の権限を写せる
- 足し引きの形（`a+x` など）は、入力欄が最後に数字で書かれたときのモードに当てはめる（1 文字打つたびに重ねて当てはめないため）
- 別の実装との突き合わせ（/tmp の作業用フォルダで、GNU coreutils の `chmod`・`stat -c '%a %A'`・bash の `umask` を使った）：
  - 0000〜7777 の 4096 通りすべてを、ファイルとディレクトリで `chmod` して `stat` の 8 進数・記号と一致（記号から読み直した値も一致）
  - ここで作った `chmod u=…,g=…,o=…` を本物の `chmod` に通して同じモードになること（586 通り）
  - ランダムな記号の形 5000 件（元のモード・umask・ファイルかディレクトリかもランダム）で、本物の `chmod` の結果と一致
  - umask 10 通り（`000`〜`777`、`0022`、`1022`）で、`touch` と `mkdir` で作ったモードと `umask -S` の表示が一致

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `chmod-calc/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/chmod-calc/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/chmod-calc/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- chmod(1)（Linux man pages）：https://man7.org/linux/man-pages/man1/chmod.1.html
- umask(2)（Linux man pages）：https://man7.org/linux/man-pages/man2/umask.2.html
- GNU Coreutils マニュアル「Structure of File Mode Bits」：https://www.gnu.org/software/coreutils/manual/html_node/Mode-Structure.html
- GNU Coreutils マニュアル「What information is listed」（`ls -l` の s・S・t・T）：https://www.gnu.org/software/coreutils/manual/html_node/What-information-is-listed.html
