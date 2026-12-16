# CRON式メーカー

cron の式を組み立てて、意味と次に動く日時を確かめるツール。書式は crontab（Linux の cron）・EventBridge（`cron()` と `rate()`）・GitHub Actions の3つで、切り替えると同じ予定をその書式の式に直し、直せないときは理由を示します。よく使う形（毎分・n分ごと・毎時・毎日・平日・毎週・毎月・毎月末・毎年）と欄ごとの指定（毎回・値・範囲・間隔、EventBridge では L・W・#）から式を作り、直接入れた式も読んで日本語で説明します。

- crontab：`@reboot` などの短縮形、出力の向け先（捨てる・ログに追記・MAILTO）、`flock -n` による重なり防止、`/etc/crontab` のユーザー名の欄、`CRON_TZ`、コマンドの中の `%` を `\%` にする処理
- EventBridge：`?`・`L`・`W`・`#` と年の欄、`rate()` の単数形・複数形、Scheduler の時間帯（`--schedule-expression-timezone`）とルール用の UTC の式
- GitHub Actions：`on.schedule` の YAML（`timezone` を書く形と UTC に直した形）
- 次に動く10回を日本時間と UTC で並べる。日本時間で考えた式を UTC に直すときは、日付をまたぐ分も直し、同じ意味にできないときはそう伝える

開発補助ツールの「開発小道具」のひとつです。共通の見た目と処理は [`../devkit/`](../devkit/) にあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力した式・コマンドはブラウザの中だけで扱い、外部へ送信しません。localStorage（`dk-cron-builder-v1`）に保存するのは設定だけです
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/cron-builder/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体 |
| `assets/core.js` | 画面に依存しない処理：式の読み取りとエラー、日本語の説明、次に動く日時、書式の切り替え、時差の変換、組み立て、crontab の1行と書き出しの形 |
| `assets/app.js` | 画面のつなぎ込み・欄ごとの指定の部品・コピー・localStorage |
| `assets/style.css` | このツールだけの見た目 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- 曜日は内部ではすべて 0=日曜〜6=土曜にそろえ、書き出すときに書式の番号に戻す（EventBridge は 1=日曜〜7=土曜で、英3文字で書き出す）
- 日と曜日の両方を絞った crontab の式は「どちらか」に当たる日で計算する。欄の先頭が `*`（`*/2` など）なら「両方」に当たる日で計算する（cronie と Debian の cron の man ページの規則）
- 日本時間 → UTC の変換は、0〜8時の分を前の日にずらした候補の式を作り、9年分の日付で元の式と1日ずつ突き合わせる。合わない日があれば「正確に直せない」として例の日付を示す
- 次に動く日時は1日ずつ進めて探し、40年先までで見つからなければ「見つからない」と出す。式は 300 文字、コマンドは 2000 文字まで
- 同じ処理は `job-jikokuhyo/assets/cron.js` にもあるが、このツールは実行時にそのファイルを読まず、組み立てに向けて書き直している

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `cron-builder/` にこのフォルダの中身を置く（`../devkit/` も必要）
2. `master` に入ると、数分後に `https://yoheykondo.github.io/portfolio/cron-builder/` で表示される
3. Google Search Console に `sitemap.xml`（`https://yoheykondo.github.io/portfolio/cron-builder/sitemap.xml`）を送信する

## 広告を入れるとき

- 入力欄と結果を表示する画面（`index.html`）には広告を置かない。置くなら、解説ページを足してその中に `<div class="ad-slot" data-ad="...">` を置く
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- cronie の crontab(5)（`%` の扱い、日と曜日の規則、@ の短縮形、`CRON_TZ`、`MAILTO`、システムの crontab のユーザー名の欄、名前・範囲・間隔）：https://man7.org/linux/man-pages/man5/crontab.5.html
- Debian の cron の crontab(5)（`@midnight`、ユーザーごとのタイムゾーンに対応しないこと、欄の先頭の `*` の扱い）：https://manpages.debian.org/trixie/cron/crontab.5.en.html
- util-linux の flock(1)（`-n`、`-c`、ロックファイルの作成）：https://man7.org/linux/man-pages/man1/flock.1.html
- AWS「Setting a schedule pattern for scheduled rules (legacy) in Amazon EventBridge」（cron と rate の書き方、単数形・複数形）：https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-scheduled-rule-pattern
- AWS「Amazon EventBridge でスケジュールされたルール (レガシー) を作成する」（UTC+0 で動くこと）：https://docs.aws.amazon.com/ja_jp/eventbridge/latest/userguide/eb-create-rule-schedule.html
- AWS「Schedule types in EventBridge Scheduler」（cron・rate、時間帯、CLI の例）：https://docs.aws.amazon.com/scheduler/latest/UserGuide/schedule-types.html
- AWS「CreateSchedule」（`ScheduleExpressionTimezone` など）：https://docs.aws.amazon.com/scheduler/latest/APIReference/API_CreateSchedule.html
- GitHub Docs「Events that trigger workflows」の schedule（欄と記号、最短5分、`timezone`、短縮形が使えないこと、既定のブランチ）：https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
- 情報通信研究機構（NICT）「日本標準時」（UTC との時差 9 時間）：https://www.nict.go.jp/sts/jst.html
