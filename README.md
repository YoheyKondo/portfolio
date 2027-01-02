# Yohei Kondo

Webアプリケーションとクラウドインフラの両方を担当するフルスタックエンジニアです。
PHP / Node.js によるリアルタイムシステムの開発から、AWS 上での構築・運用・障害対応まで、一貫して手がけています。

公開ページ：https://yoheykondo.github.io/portfolio/ （プロフィールと、個人で作っている小さな Web アプリの一覧）

## 目次

- [得意分野](#得意分野)
- [技術スタック](#技術スタック)
- [取り組んできたこと](#取り組んできたこと)
- [技術記事](#技術記事)
- [作品一覧](#作品一覧)
- [About (English)](#about-english)
- [リポジトリの構成](#リポジトリの構成)

## 得意分野

- **リアルタイムWeb**：WebSocket（PHP / Node.js）を使った入札・通知システム。再接続、ハートビート、iOS Safari のバックグラウンド時の切断対策
- **WebRTC 配信基盤**：mediasoup による SFU サーバーの構築・運用（EC2、PM2、Socket.IO）
- **AWS インフラ**：EC2 / ECS / ALB / CloudFront / Lambda@Edge の設計・運用と障害調査
- **信頼性とセキュリティ**：競合状態（レースコンディション）の調査と修正、コードレビュー、脆弱性対応
- **開発の自動化**：GitHub Actions と生成AIを組み合わせたコードレビューや業務の自動化

## 技術スタック

実務の運用に加えて、いま開発している業務管理 SaaS（Web とスマホアプリ）と、Cloudflare 上で動かしているチーム向けのタスク管理ツールで使っている技術も載せています。

| 分野 | 技術 |
|---|---|
| 言語 | PHP, JavaScript (Node.js), TypeScript, SQL |
| フレームワーク | NestJS, Hono, React, React Native (Expo), Prisma |
| フロントエンド | TanStack Router / Query, Tailwind CSS, Vite, PWA (Service Worker) |
| リアルタイム | WebSocket (Ratchet), Socket.IO, WebRTC (mediasoup) |
| インフラ (AWS) | EC2, ECS, ECR, ALB, CloudFront, WAF, Lambda, Lambda@Edge, RDS, Aurora, S3, SQS, SES, KMS, Secrets Manager |
| インフラ (Cloudflare) | Workers, D1, R2 |
| サーバー | Apache, Amazon Linux, Ubuntu, Docker |
| データベース | MySQL, PostgreSQL (PostGIS), SQLite (D1) |
| 認証 | パスキー (WebAuthn), TOTP の2段階認証, JWT |
| テスト・品質 | Vitest, Rstest, Jest, Playwright, ESLint, Prettier |
| セキュリティ検査 | Semgrep, gitleaks, cdk-nag |
| ツール | Git, GitHub Actions, pnpm (モノレポ), AWS CDK, AWS SAM, Wrangler, PM2, New Relic, Sentry |

## 取り組んできたこと

- リアルタイム入札システムで、同時入札時に起きる競合状態を特定し、DB側で一度に判定・登録する形に改修
- WebSocket サーバーのセキュリティ・品質レビューを行い、認証情報の扱いや SQL インジェクションなどの課題を洗い出して改善
- 高負荷時の ECS タスクの CPU 不足とヘルスチェック失敗を調査し、処理の分割による改善策を提示
- Lambda@Edge の画像リサイズ処理を AWS SDK v3 と新しい Node.js ランタイムへ移行
- WebRTC SFU サーバーの依存ライブラリ更新と脆弱性（CVE）対応

## 技術記事

実務で扱ってきた設計や不具合の調べ方を、特定のサービスに依存しない形でまとめています。

| 記事 | 内容 |
|---|---|
| [締め切り直前の同時入札で「最高額が 2 件」になる問題と、その防ぎ方](articles/realtime-bid-race-condition.md) | 同時入札の競合状態の原因と、判定と更新を 1 文の UPDATE にまとめる実装、WebSocket での配り方と検証方法（MySQL / PHP / WebSocket） |

## 作品一覧

個人で作っている小さな Web アプリです。どれもブラウザだけで動き、登録不要で、入力した内容をサーバーへ送りません。
公開ページのトップにも、同じ 3 つの分類で作品が並びます。

### 仕事・開発

| 作品 | 内容 | ソース |
|---|---|---|
| [CSV検品台](https://yoheykondo.github.io/portfolio/csv-kenpindai/) | CSV を Excel で開く前に、先頭の 0 の消失・日付化・文字化け・列ずれを見つけて直す | [csv-kenpindai/](csv-kenpindai/) |
| [ジョブ時刻表](https://yoheykondo.github.io/portfolio/job-jikokuhyo/) | 日本時間で定期実行の予定を決め、cron・GitHub Actions・EventBridge などの書式に書き出す | [job-jikokuhyo/](job-jikokuhyo/) |
| [ギャクサン工程表](https://yoheykondo.github.io/portfolio/gyakusan-koteihyo/) | 工程ごとの営業日数と締め切り日から、土日・祝日・自社の休みを飛ばして着手日を逆算し、工程表と予定ファイルにする | [gyakusan-koteihyo/](gyakusan-koteihyo/) |
| [権限ヨミトキ](https://yoheykondo.github.io/portfolio/kengen-yomitoki/) | AWS の IAM ポリシー（JSON）を日本語で読み下し、危ない書き方を示す | [kengen-yomitoki/](kengen-yomitoki/) |
| [差分ドリル](https://yoheykondo.github.io/portfolio/sabun-drill/) | AI が書いたコードの差分を 1 日 1 問レビューして、業務システムのバグを見つける練習 | [sabun-drill/](sabun-drill/) |
| [マノメモリ](https://yoheykondo.github.io/portfolio/mano-memori/) | スピーチ原稿の時間を見積もり、段落ごとの話す速さと間を測る | [mano-memori/](mano-memori/) |
| [シェアガオ](https://yoheykondo.github.io/portfolio/share-gao/) | ブログやサービスのシェア画像を作り、横長・正方形・小さいサムネイルで文字が切れないかを確かめる | [share-gao/](share-gao/) |
| [マスメ寸法](https://yoheykondo.github.io/portfolio/masume-sunpo/) | 名刺・メニュー・ポスター・看板に載せる二次元コードの大きさと余白を、読み取る距離と印刷方法から逆算し、実寸で書き出す | [masume-sunpo/](masume-sunpo/) |
| [ヨミコミ台帳](https://yoheykondo.github.io/portfolio/yomikomi-daicho/) | ページの HTML から読み込み先のホストを台帳にし、CSP を Report-Only から始められる形で nginx・Apache・Cloudflare Pages・CloudFront・meta タグ向けに書き出す。SRI の値と外部送信の一覧の下書きも作る | [yomikomi-daicho/](yomikomi-daicho/) |
| [モジケズリ](https://yoheykondo.github.io/portfolio/moji-kezuri/) | 日本語の Web フォントを、ページで使う字だけに削って軽くし、`unicode-range` つきの `@font-face` の CSS を書き出す | [moji-kezuri/](moji-kezuri/) |
| [オトナラシ](https://yoheykondo.github.io/portfolio/oto-narashi/) | ポッドキャストや動画のシリーズの音量（LUFS）とトゥルーピークを、ファイルをまとめて選ぶだけで ITU-R BS.1770 の方法で測り、ばらつきと目標にそろえる補正量を一覧にする | [oto-narashi/](oto-narashi/) |
| [ケイカクヨミ](https://yoheykondo.github.io/portfolio/keikaku-yomi/) | MySQL の EXPLAIN の出力を貼ると実行計画を木の形に並べ、全件走査やファイルソートなどの遅い箇所と、複合索引の候補を日本語で示す | [keikaku-yomi/](keikaku-yomi/) |
| [ヒモチ計](https://yoheykondo.github.io/portfolio/himochi-kei/) | Cache-Control・ETag・Age などのレスポンスヘッダーを貼ると、ブラウザと CDN それぞれで新鮮な時間・古いまま返す時間・再検証を時間軸で示し、事故になりやすい組み合わせを警告して、nginx・Apache・_headers の設定例を書き出す | [himochi-kei/](himochi-kei/) |
| [ナガレミハリ](https://yoheykondo.github.io/portfolio/nagare-mihari/) | GitHub Actions 向けのワークフロー（YAML）を貼ると、スクリプト注入・危ないトリガー・SHA で固定していないアクション・権限の付けすぎなどを危険度別に示し、直した例を差分で出す | [nagare-mihari/](nagare-mihari/) |
| [フウトウヨミ](https://yoheykondo.github.io/portfolio/fuutou-yomi/) | 受信事業者から届く DMARC の集計レポート（XML・.gz・.zip）を選ぶと、送信元ごとの合格・不合格と none・quarantine・reject の段階の目安、日別・受信事業者別の内訳を示し、SPF・DMARC レコードの書き方も点検する | [fuutou-yomi/](fuutou-yomi/) |
| [サシズ点検](https://yoheykondo.github.io/portfolio/sashizu-tenken/) | AI 向けの指示書（AGENTS.md・CLAUDE.md など）を貼ると、毎回読まれる分量の目安、する指示としない指示の食い違いの候補、重複、API キーらしき文字列、古い・混ざったコマンドを示し、整理案を差分で出す | [sashizu-tenken/](sashizu-tenken/) |
| [トメドキ予報](https://yoheykondo.github.io/portfolio/tomedoki-yoho/) | PostgreSQL・MySQL のマイグレーション SQL を貼ると、文ごとに「止めない・書き込み停止・全て停止」を判定し、表の書き直しの有無、行数からの所要時間の目安、ロック待ちの行列の時間軸、止めずに済む書き換え案を出す | [tomedoki-yoho/](tomedoki-yoho/) |
| [ハコイリ算](https://yoheykondo.github.io/portfolio/hakoiri-zan/) | 手元で動かす言語モデルの大きさ・量子化・文脈の長さとメモリ容量から、重み・KV キャッシュ・余裕分の内訳と上限を帯グラフで示し、生成速度の目安と、手持ちの機械から載る大きさを逆算する | [hakoiri-zan/](hakoiri-zan/) |
| [トリキメ照合](https://yoheykondo.github.io/portfolio/torikime-shogo/) | 旧版と新版の OpenAPI 定義（3.0・3.1）を比べて、変更をリクエスト・レスポンスの向きに合わせて「壊れる・要注意・安全」に分け、呼ぶ側・提供する側の直し方と、PR の説明・リリースノート用の Markdown を出す | [torikime-shogo/](torikime-shogo/) |
| [ウタツヅリ](https://yoheykondo.github.io/portfolio/tatekumi-cho/) | 川柳・俳句などの短い句をいくつも入れて、A4 の縦・横の紙面に縦書き（横書きも可）で並べ、位置と書体を紙面で見ながら整えて 1 つの PDF にまとめる。作業内容は JSON で保存・復元できる | [tatekumi-cho/](tatekumi-cho/) |
| [ユルミ測り](https://yoheykondo.github.io/portfolio/yurumi-hakari/) | 依存パッケージのバージョン指定（^・~・>= など）が許す版の範囲を npm・Composer・pip・Cargo の 4 方式で同じ数直線に並べて食い違いを示し、依存ファイルの指定を固定・狭い・広い・危険に分けて書き換え案と待機期間の設定例を出す | [yurumi-hakari/](yurumi-hakari/) |
| [センオコシ台](https://yoheykondo.github.io/portfolio/sen-okoshi-dai/) | スキャンした手描きの図案をブラウザの中で SVG に線起こしし、仕上がりの幅（mm）で細すぎる線・外れる小片・閉じていない線を色で示す。カット・刻印・スタンプに合わせて色数とゴミ取りを切り替える | [sen-okoshi-dai/](sen-okoshi-dai/) |
| [テワタシ](https://yoheykondo.github.io/portfolio/tewatashi/) | 招待リンクと返事コードを交換するだけで、サーバーを通さずにファイルと文字を相手のブラウザへ直接送る（WebRTC） | [tewatashi/](tewatashi/) |
| [ニホンゴ関所](https://yoheykondo.github.io/portfolio/nihongo-sekisho/) | 日本語フォームの正規表現を「ー」「ヴ」「𠮷」などの落とし穴の文字で確かめ、JavaScript・PHP・HTML 向けに書き出す | [nihongo-sekisho/](nihongo-sekisho/) |
| [イトデンワ](https://yoheykondo.github.io/portfolio/ito-denwa/) | 招待リンクと返事コードを交換するだけで、サーバーを通さずに 1 対 1 の音声・ビデオ通話をつなぐ（WebRTC） | [ito-denwa/](ito-denwa/) |
| [ウツシエ](https://yoheykondo.github.io/portfolio/utsushie/) | パソコンの画面・ウィンドウ・タブを、招待リンクと返事コードを交換するだけで、サーバーを通さずに相手のブラウザへ映す（WebRTC） | [utsushie/](utsushie/) |
| [正規表現チェッカー](https://yoheykondo.github.io/portfolio/regex-check/) | 正規表現を試し、JavaScript と PHP（preg_*）の違いを切り替えて確かめる | [regex-check/](regex-check/) |
| [CRON式メーカー](https://yoheykondo.github.io/portfolio/cron-builder/) | crontab（@reboot など）・EventBridge・GitHub Actions の CRON 式を切り替えて作り、次の実行時刻を見る | [cron-builder/](cron-builder/) |
| [JSON整形](https://yoheykondo.github.io/portfolio/json-format/) | JSON を整形・圧縮し、誤りの行と理由を示す | [json-format/](json-format/) |
| [Base64変換](https://yoheykondo.github.io/portfolio/base64/) | 日本語やファイルを Base64 にエンコード・デコードする | [base64/](base64/) |
| [URLエンコード](https://yoheykondo.github.io/portfolio/url-encode/) | URL エンコードの方式の違いを比べ、URL とクエリを分解する | [url-encode/](url-encode/) |
| [UNIX時間変換](https://yoheykondo.github.io/portfolio/unix-time/) | UNIX 時間と日本時間・UTC を相互に変換する | [unix-time/](unix-time/) |
| [UUID生成](https://yoheykondo.github.io/portfolio/uuid-gen/) | UUID v4・v7 と ULID をまとめて作り、中身を読む | [uuid-gen/](uuid-gen/) |
| [JWTデコード](https://yoheykondo.github.io/portfolio/jwt-decode/) | JWT の中身と有効期限を読み、署名をブラウザで検証する | [jwt-decode/](jwt-decode/) |
| [テキスト差分](https://yoheykondo.github.io/portfolio/text-diff/) | 2つの文章の違いを行と文字で比べ、unified diff を出す | [text-diff/](text-diff/) |
| [ハッシュ計算](https://yoheykondo.github.io/portfolio/hash-gen/) | 文字やファイルの SHA-256・MD5・CRC32・HMAC を計算する | [hash-gen/](hash-gen/) |
| [サブネット計算](https://yoheykondo.github.io/portfolio/cidr-calc/) | CIDR からアドレスの範囲と数を出す（AWS VPC の予約にも対応） | [cidr-calc/](cidr-calc/) |
| [パーミッション計算](https://yoheykondo.github.io/portfolio/chmod-calc/) | chmod の数字と rwx を相互に変換し、umask の結果を見る | [chmod-calc/](chmod-calc/) |
| [文字数カウント](https://yoheykondo.github.io/portfolio/char-count/) | 文字数・バイト数・行数を数え、紛らわしい文字の場所を示す | [char-count/](char-count/) |
| [パスワード生成](https://yoheykondo.github.io/portfolio/password-gen/) | 端末の中で偏りのない強いパスワードを作る | [password-gen/](password-gen/) |

### 暮らし

| 作品 | 内容 | ソース |
|---|---|---|
| [ハコビミチ](https://yoheykondo.github.io/portfolio/hakobimichi/) | 家具・家電が玄関から部屋までの搬入経路を通るか、曲がり角まで判定する | [hakobimichi/](hakobimichi/) |
| [ヒザシ断面](https://yoheykondo.github.io/portfolio/hizashi-danmen/) | 冬至・夏至に部屋のどこまで日が入るかを断面図で見る | [hizashi-danmen/](hizashi-danmen/) |
| [シズクヨミ](https://yoheykondo.github.io/portfolio/shizuku-yomi/) | 今夜窓が結露するかの目安と、結露しにくい湿度の上限を出す | [shizuku-yomi/](shizuku-yomi/) |
| [イタジカン](https://yoheykondo.github.io/portfolio/itajikan/) | 途中参加・早退を含めて、居た時間で飲み会の会費を割り振る | [itajikan/](itajikan/) |
| [コオリダンドリ](https://yoheykondo.github.io/portfolio/koori-dandori/) | 冷凍作り置きの段取り表・買い物リスト・ラベルを作る | [koori-dandori/](koori-dandori/) |
| [ススハライ帖](https://yoheykondo.github.io/portfolio/susuharai-cho/) | 大晦日までの大掃除を日割りの段取り表にする | [susuharai-cho/](susuharai-cho/) |
| [ネツタンカ](https://yoheykondo.github.io/portfolio/netsu-tanka/) | 部屋の広さ・外の寒さ・燃料の単価から、エアコン・灯油・ガス・電気ヒーター・こたつの暖房費を1時間と1か月でくらべる | [netsu-tanka/](netsu-tanka/) |
| [イチケシ](https://yoheykondo.github.io/portfolio/ichi-keshi/) | 写真に入った撮影場所の緯度・経度や撮影日時・機種などの撮影情報（Exif）を一覧にし、位置情報だけ、またはまるごと消した写真を、圧縮し直さずに作る | [ichi-keshi/](ichi-keshi/) |

### 趣味・ゲーム

| 作品 | 内容 | ソース |
|---|---|---|
| [ハシリモタリ](https://yoheykondo.github.io/portfolio/hashiri-motari/) | 電子ドラムの走り・もたりを楽器ごとにミリ秒で測る | [hashiri-motari/](hashiri-motari/) |
| [影走り](https://yoheykondo.github.io/portfolio/kagebashiri/) | 忍者が夜の城下町を駆ける横スクロールアクション | [kagebashiri/](kagebashiri/) |
| [星屑飛行](https://yoheykondo.github.io/portfolio/hoshikuzu-hiko/) | ドット絵の宇宙を飛ぶ横スクロールシューティング | [hoshikuzu-hiko/](hoshikuzu-hiko/) |
| [ふたり将棋](https://yoheykondo.github.io/portfolio/futari-shogi/) | 招待リンクと返事コードを交換するだけで、サーバーを通さずに友だちと 2 人で将棋を指す（WebRTC） | [futari-shogi/](futari-shogi/) |
| [おりかた](https://yoheykondo.github.io/portfolio/orikata/) | 鶴やかぶとなど伝承の折り紙の折り方を、一手ずつ動く折り図で見せる | [orikata/](orikata/) |
| [ミツトモシ](https://yoheykondo.github.io/portfolio/mitsu-tomoshi/) | 旅人を選んで灯りの消えた森を進む見下ろし型アクションRPG。ダッシュと溜め攻撃、招待リンクでサーバーを通さず 2 人協力（WebRTC） | [mitsu-tomoshi/](mitsu-tomoshi/) |
| [ヨルカケ](https://yoheykondo.github.io/portfolio/yoru-kake/) | スマホを縦に持って遊ぶ横スクロールアクション。作者が描いたキャラ設定シートのドット絵の 2 人を交代しながら、連続攻撃と技で進む | [yoru-kake/](yoru-kake/) |
| [ネオンワタリ](https://yoheykondo.github.io/portfolio/neon-watari/) | ドット絵を使わない横スクロールアクション。作者が描いたキャラ設定シートの動きの絵の 4 人から 1 人を選び、連続攻撃と技で夜の街を駆け抜ける | [neon-watari/](neon-watari/) |
| [キキワケ号](https://yoheykondo.github.io/portfolio/kikiwake-go/) | 救急車・消防車・電車・船などの乗り物を、サイレンやクラクションの合成音と絵、使われ方で紹介する図鑑と、音・絵・ヒントから当てる 4 択クイズ | [kikiwake-go/](kikiwake-go/) |
| [ユビマイ](https://yoheykondo.github.io/portfolio/yubi-mai/) | スマホ縦画面の片手アクション。スワイプでダッシュ・ジャンプ・見切り、タップで連続攻撃。作者が描いたキャラ設定シートの高品質モーションを大きく見せる | [yubi-mai/](yubi-mai/) |
| [カガリタビ](https://yoheykondo.github.io/portfolio/kagari-tabi/) | 霧に消えた篝火をともして旅する横スクロールのアクションRPG。作者が作ったキャラ素材の動きで拳と蹴りを繰り出し、レベルを上げて技を覚える | [kagari-tabi/](kagari-tabi/) |
| [カガリウチ](https://yoheykondo.github.io/portfolio/kagari-uchi/) | 石垣の陰から身を出し、霧の魔物の言葉を打って撃つタイピングのシューティング。カガリタビのモミジとリンが、速射と狙撃の打ち方の違いで戦う | [kagari-uchi/](kagari-uchi/) |

## About (English)

Full-stack engineer working across web applications and AWS infrastructure.
I build real-time systems with PHP and Node.js (WebSocket, WebRTC / mediasoup) and run them in production on EC2 and ECS, from design through incident response.

Site: https://yoheykondo.github.io/portfolio/

## リポジトリの構成

GitHub Pages で `master` のルートをそのまま公開しています。ビルドの工程はなく、HTML / CSS / JavaScript だけで作っています（`package.json` のパッケージは lint とテストのためだけに使い、公開するページは読み込みません）。
作品のフォルダ名がそのまま URL になるため、作品はルート直下に 1 フォルダずつ置きます。

```text
.
├── index.html          公開ページのトップ（プロフィールと分類別の作品一覧。一覧は作品フォルダから自動で作る）
├── <作品>/             作品ごとのフォルダ。URL は https://yoheykondo.github.io/portfolio/<作品>/
│   ├── index.html      本体
│   ├── about.html      サイトについて・プライバシーポリシー
│   ├── guide/          解説ページ（ある作品のみ）
│   ├── assets/         JavaScript・CSS
│   ├── tests/          ロジックの単体テスト（ある作品のみ）
│   ├── sitemap.xml
│   └── README.md       作品の資料
├── articles/           技術記事（Markdown）
├── fonts/              同梱フォント（SIL Open Font License）
├── .github/            CI（GitHub Actions）と検査スクリプト
└── .claude/            作業のルールと手順
```

### 作品を足すとき

- フォルダ名は小文字の英数字とハイフンにする（例: `koori-dandori`）。下書きのあいだは `_` で始まる名前にすると、トップの一覧に出ない
- 置くファイルと手順は [.claude/skills/new-app/SKILL.md](.claude/skills/new-app/SKILL.md)、全体の規約は [AGENTS.md](AGENTS.md) にまとめている
- 公開したら、この README の[作品一覧](#作品一覧)の合う分類の表に 1 行足し、公開ページのトップ（`index.html`）の `CATEGORY` にもフォルダ名と分類を 1 行足す（足すまではトップの「そのほか」に並ぶ）
- 表の「内容」には、作品数・問題数のように作品を育てると変わる数を書かない（数は各作品のページと README に任せ、この表を直さずに済むようにする）

### 記事を足すとき

- `articles/` に Markdown で 1 本 1 ファイルで置く（`index.html` を置かないので、トップの作品一覧には出ない）
- 公開したら、この README の[技術記事](#技術記事)と公開ページのトップの記事一覧に 1 行ずつ足す

### 自動チェック（CI）

プルリクエストと `master` への push のたびに、[GitHub Actions](.github/workflows/ci.yml) で次を確かめます。手元では `node .github/scripts/check.mjs`・`npm run lint`・`npm test` で同じ確認ができます（先に `npm ci`）。

- JavaScript の構文と、HTML に必要な要素（言語・文字コード・viewport・タイトル・説明文）
- HTML・CSS・Markdown の相対リンクの切れと、GitHub Pages で壊れる `/` 始まりのパス
- 作品フォルダに README.md と sitemap.xml があり、フォルダ内のページがすべて sitemap.xml に載っていること
- 文字化け（日本語・英語以外の文字の混入）とコンフリクトの残り
- lint: JavaScript（ESLint）・CSS（Stylelint）・HTML（html-validate）・Markdown（markdownlint）
- 各作品の計算・判定ロジックの単体テストと、検査スクリプトのテスト
