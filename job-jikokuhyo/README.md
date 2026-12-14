# ジョブ時刻表

定期実行のスケジュールを日本時間で組み立て、crontab・GitHub Actions・EventBridge Scheduler・Kubernetes CronJob・Cloudflare Cron Triggers の書式で書き出すツール。次に動く10回を日本時間と UTC で並べ、手元の cron 式を日本語で読み解く機能もあります。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力内容はブラウザの localStorage にだけ保存し、外部へ送信しません
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/job-jikokuhyo/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・つくる `#make`・書き出し結果 `#result`・式を読む `#read`） |
| `assets/cron.js` | cron 式の読み取り（標準5欄・Cloudflare・EventBridge）、次回実行の計算、日本時間⇔UTC の変換、各書式への書き出し、日本語の説明 |
| `assets/app.js` | 画面の切り替え・入力・表示・コピー・localStorage |
| `assets/style.css` | 見た目 |
| `guide/cron-basics.html` | 解説：cron 式の書き方の基本とサービスごとの違い |
| `guide/timezone-pitfalls.html` | 解説：日本時間と UTC のずれ（曜日・日付）と直し方 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |

## 計算のしかた（メモ）

- 日本時間は UTC+9 で固定して計算する
- 日本時間 → UTC は、時を9時間戻し、0〜8時台の分は曜日・日付も1つ前にずらす。日本時間の時間帯が9時をまたぐ場合（例：平日の終日15分ごと）は UTC の式を2行に分ける
- 日付をずらすときは、平年とうるう年の両方で全日付を対応づけ、どちらの年でも同じになる分だけを式にする。毎月1日の朝（UTC では前月末日）や29日の朝（うるう年の2月29日）のように1行で表せない分は、画面で注意を出す。Cloudflare では末日の `L` を使って正確に書く
- 曜日は Cloudflare・EventBridge 向けには英3文字（MON-FRI など）で書き出す（どちらも数字は 1=日曜のため）

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `job-jikokuhyo/` にこのフォルダの中身を置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/job-jikokuhyo/` で表示されることを確認する
4. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/job-jikokuhyo/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの例の下（`top`）、書き出し結果の下（`result`。コピー欄から離した位置）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：つくる画面（入力中）、式を読む画面（貼り付けた式を扱うため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、`yoheykondo.github.io/portfolio/job-jikokuhyo/` のようなサブパスでは置けません。ユーザーサイト（`YoheyKondo.github.io` リポジトリ）のルートに置くか、独自ドメインに移すときに対応してください
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- 情報通信研究機構（NICT）「日本標準時」：https://www.nict.go.jp/sts/jst.html
- NICT 日本標準時グループ「その他のQ&A」：https://jjy.nict.go.jp/QandA/FAQ/other_qa.html
- POSIX crontab：https://pubs.opengroup.org/onlinepubs/9799919799/utilities/crontab.html
- Linux man-pages crontab(5)：https://man7.org/linux/man-pages/man5/crontab.5.html
- GitHub Docs「Workflow syntax for GitHub Actions」：https://docs.github.com/actions/using-workflows/workflow-syntax-for-github-actions
- GitHub Docs「Events that trigger workflows」：https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
- AWS「Schedule types in EventBridge Scheduler」：https://docs.aws.amazon.com/scheduler/latest/UserGuide/schedule-types.html
- AWS「CreateSchedule」：https://docs.aws.amazon.com/scheduler/latest/APIReference/API_CreateSchedule.html
- Kubernetes「CronJob」：https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/
- Cloudflare「Cron Triggers」：https://developers.cloudflare.com/workers/configuration/cron-triggers/
