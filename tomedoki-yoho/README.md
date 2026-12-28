# トメドキ予報

PostgreSQL と MySQL（InnoDB）のマイグレーション SQL を貼ると、ブラウザの中だけで、文ごとに「止めない」「書き込み停止」「全て停止」を判定するツール。版ごとのロックの強さ、表の書き直し・全件の読み取りの有無、行数からの所要時間の目安、長いトランザクションの後ろでロックを待つときの行列の時間軸、安全な書き換え案を出し、結果を Markdown でコピーできる。日本語の解説ページつき。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし。SQL の分解も自前）
- 貼った SQL はブラウザの中だけで処理し、外部へ送信しない。「この端末に残す」をオンにしたときだけ localStorage に保存する
- 判定ルールは PostgreSQL・MySQL の公式文書をもとに自前で書いた（ほかの点検ツールのルール文や画面は使っていない）
- 結果は目安で保証しないこと、根拠の公式文書へのリンクを画面に出している。入力画面と詳細画面には広告の場所を置かない
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/tomedoki-yoho/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・入力 `#check`・予報の一覧 `#result`・文ごとの詳細 `#detail`） |
| `assets/sql.js` | SQL の分解（文に分ける・語に分ける。ドル記号の引用、バッククォート、`#` のコメント、DELIMITER を扱う） |
| `assets/rules-core.js` | 判定に共通の定数と道具（段階・時間の性質・ロックの強さ・処理の速さの仮定・語の扱い・列の型） |
| `assets/rules-pg-alter.js` | PostgreSQL の ALTER TABLE の判定（列の追加・型の変更・NOT NULL・制約・パーティション）と書き換え案 |
| `assets/rules-pg.js` | PostgreSQL のそれ以外の文の判定（索引・表・VACUUM・DML・lock_timeout） |
| `assets/rules-my.js` | MySQL の判定（INSTANT・INPLACE・COPY と同時の書き込みの可否、ALGORITHM・LOCK の指定）と書き換え案 |
| `assets/rules.js` | 判定のまとめ（文ごとの解析・所要時間の目安・トランザクションのつながり・時間軸のモデル・Markdown）。画面とテストはこれを使う |
| `assets/app.js` | 画面の切り替え・入力・表の行数の欄・一覧と詳細の表示・時間軸の SVG・コピー |
| `assets/style.css` | 見た目 |
| `guide/lock-tsuyosa.html` | 解説：PostgreSQL のロックの強さと、命令ごとのロック、版による違い |
| `guide/lock-machi.html` | 解説：ロック待ちの行列と lock_timeout・lock_wait_timeout |
| `guide/mysql-online-ddl.html` | 解説：MySQL の ALGORITHM=INSTANT・INPLACE・COPY と LOCK |
| `guide/kakikae.html` | 解説：CONCURRENTLY・NOT VALID・段階的な型変更などの書き換え |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |
| `tests/sql.test.mjs` | `sql.js` の単体テスト |
| `tests/rules.test.mjs` | 判定（`rules.js` とそこから使う `rules-*.js`）の単体テスト |

## 判定のしかた（メモ）

- 段階は、普段の SELECT（PostgreSQL では ACCESS SHARE）と INSERT・UPDATE・DELETE（ROW EXCLUSIVE）のどちらとぶつかるかで決める。ACCESS EXCLUSIVE は全て停止、SHARE・SHARE ROW EXCLUSIVE・EXCLUSIVE は書き込み停止、SHARE UPDATE EXCLUSIVE 以下は止めない
- MySQL は、文全体のやり方（INSTANT・INPLACE・COPY）と同時の書き込みの可否で決める。COPY か書き込みを許さない操作は書き込み停止、`LOCK=EXCLUSIVE` は全て停止。INSTANT でできない操作が 1 つでもあれば文全体が INSTANT でなくなる
- 時間の性質は「一瞬・全件を読む・参照先と照らし合わせる・索引を作る・行を書き換える・表を丸ごと書き直す」。ALTER TABLE に複数の変更があれば、いちばん強いロックといちばん長い性質を文の判定にする
- 型の変更が軽いか（PostgreSQL の binary coercible、MySQL の VARCHAR の長さバイト・ENUM の末尾への追加）は、同じ貼り付けの中に CREATE TABLE があるときだけ見分ける。ないときは重いほうで判定し「元の定義によっては一瞬」と添える
- MySQL の VARCHAR の長さバイトは、文字コードの指定がなければ utf8mb4（1 字 4 バイト）と仮定する
- 既定値が呼ぶたびに変わる関数かは、関数名の一覧（`gen_random_uuid`・`clock_timestamp`・`random`・`nextval` など）で見る。知らない関数は「性質による」と添える
- PostgreSQL の BEGIN … COMMIT の中では、ロックが COMMIT まで続くとして、後に続く文の時間も足す。CONCURRENTLY の文がトランザクションの中にあれば注意を出す。MySQL の DDL は暗黙に COMMIT する
- 所要時間の目安は「行数 ÷ 1 秒あたりの行数の幅」（`rules-core.js` の `RATES`、このツールの仮定）。CREATE INDEX CONCURRENTLY は 2〜3 倍
- 時間軸は、この表に書き込んだまま動き続ける長いトランザクション（入力した秒数）の 2 秒後にこの文が来たとして描く。PostgreSQL では書き込みとぶつかるロックの文だけが待ち、MySQL ではすべての DDL が排他のメタデータロックを待つ（待っている間は後から来た読み書きも止まる）
- 入力の上限：30 万字、400 文

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `tomedoki-yoho/` にこのフォルダの中身を置く
2. 数分後に `https://yoheykondo.github.io/portfolio/tomedoki-yoho/` で表示されることを確認する
3. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/tomedoki-yoho/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの下部（`top`）、予報の一覧の最下部（`result-bottom`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：SQL を貼る画面と、文ごとの詳細画面（貼った内容を扱う流れと、判断に使う画面を分けるため）
- 広告タグを入れたら、サイトについてのページの「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を載せる（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスのこのフォルダには置けません

## 出典（2026年12月に確認）

- PostgreSQL Documentation「ALTER TABLE」：<https://www.postgresql.org/docs/current/sql-altertable.html>
- PostgreSQL Documentation「Explicit Locking」：<https://www.postgresql.org/docs/current/explicit-locking.html>
- PostgreSQL 18 Release Notes（仮想の生成列が既定、NOT NULL の NOT VALID）：<https://www.postgresql.org/docs/release/18.0/>
- MySQL 8.4 Reference Manual「Online DDL Operations」：<https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html>
- MySQL 8.0 Reference Manual「Online DDL Operations」（8.0.12・8.0.28・8.0.29 の違い）：<https://dev.mysql.com/doc/refman/8.0/en/innodb-online-ddl-operations.html>
- MySQL 8.4 Reference Manual「Online DDL Performance and Concurrency」（メタデータロックの待ち、LOCK の意味）：<https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-performance.html>
