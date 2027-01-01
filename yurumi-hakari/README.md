# ユルミ測り

依存パッケージのバージョン指定（`^1.2.3`・`~1.2`・`>=1.0` など）が許す版の範囲を、npm・Composer・pip・Cargo の 4 方式で同じ数直線に並べ、意味が食い違う所を示すツール。依存ファイル（package.json・composer.json・requirements.txt・pyproject.toml・Cargo.toml）を貼ると、指定を「固定・狭い・広い・危険」に分け、書き換え案を出します。公開されている版の一覧との照合と、待機期間（pnpm・npm・Renovate）の設定例、解説ページ 5 本つき。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力は送信も保存もしない（localStorage も使わない）。測った指定だけをページの URL（`?r=`）に残す
- 範囲の読み取り・判定はすべて自前（`assets/yurumi.js`）
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/yurumi-hakari/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体。1 つの指定を 4 方式で測る、版の一覧との照合、依存ファイルの判定、待機期間の設定例、解説の一覧 |
| `assets/yurumi.js` | 4 方式の範囲の読み取り、区間への変換、幅の判定、各方式の書き方への書き直し、版の照合、依存ファイルの読み取り、待機期間の設定例 |
| `assets/app.js` | 入力・表示・コピー |
| `assets/style.css` | 見た目 |
| `guide/caret-tilde.html` | 解説：^ と ~ の違い（4 方式の早見表と、同じ幅にそろえる書き方） |
| `guide/zero-major.html` | 解説：0.x の版の注意 |
| `guide/shoryaku.html` | 解説：省いた桁と比較の記号（1.2・>1.2・<=1.3・*、条件のつなぎ方、プレリリース） |
| `guide/lockfile.html` | 解説：ロックファイルの役割 |
| `guide/taiki-kikan.html` | 解説：待機期間（pnpm・npm・Renovate） |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |
| `tests/` | 単体テスト（`assets/yurumi.js`） |

## 判定のしかた（メモ）

- 各方式の指定を、リリース版（M.m.p の 3 つ組）の上の半開区間 [下限, 上限) の集まりに直す。3 つ組は整数なので「1.2.3 より大きい」は「1.2.4 以上」と同じに扱える
- 読み方の出典（2027-01-01 に確認）
  - npm：node-semver の README（Ranges・Advanced Range Syntax・Prerelease Tags）
  - Composer：公式ドキュメント「Versions and constraints」と composer/semver の `VersionParser`（`~` の上限の桁の決め方、書かなかった安定度を `-dev` で比べる規則）
  - pip：PyPA の Version specifiers（PEP 440）
  - Cargo：The Cargo Book「Specifying Dependencies」と、Cargo が使う semver クレートの `Op` の説明（`>1.2` は `>=1.3.0`、`=1.2` は 1.2.x）
- 幅の 4 段階（区間の最も低い版を L とする）
  - 固定：1 つの版だけ（`^0.0.3` のように、区間にリリース版が 1 つしかないものを含む）
  - 狭い：上限が L の次のマイナー版以下
  - 広い：上限が L の次の「壊れる変更を含みうる版」以下（1.x なら次のメジャー、0.y なら 0.(y+1)、0.0.z なら 0.0.(z+1)）
  - 危険：上限がない、または上の「壊れる変更を含みうる版」をまたぐ
- プレリリースは数直線に載せず、版の一覧との照合でだけ方式ごとの既定（npm・Cargo は同じ 3 桁のプレリリースを書いたときだけ、Composer は安定度の指定、pip は指定にプレリリースを書いたときか当てはまるリリース版がないとき）で扱う
- 扱わないもの：4 桁以上の版、pip のエポック（`1!2.0`）、Poetry の `[tool.poetry.dependencies]`、Composer の minimum-stability の設定、ほかの依存との兼ね合い
- 判定は目安で、安全を保証しない（画面と解説に明記している）

## 待機期間の設定例の出典（2027-01-01 に確認）

- pnpm：Settings の Dependency Resolution（`minimumReleaseAge` は分、`minimumReleaseAgeExclude`）、10.16 のリリースノート（追加）、11.0 のリリースノート（既定 1440 分）
- npm：npm の設定の説明（`min-release-age` は日）と CHANGELOG（11.10.0 で追加）
- Renovate：Minimum Release Age の説明（`"3 days"` の形、`internalChecksFilter` の `strict`、セキュリティの更新は待たない）

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：解説の一覧（`guides`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：指定やファイルを入れる画面と、判定の結果の中と直後（貼り付けやコピーの押し間違いを招くため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスでは置けません
- アフィリエイト（依存管理・サプライチェーン対策の書籍やサービスなど）を置く場合は、リンクの近くに「広告」「PR」と表示する

## 名前について

「ユルミ測り」は J-PlatPat（2027-01-01 確認）で、商標（検索用）「ユルミ測り・ユルミハカリ・ゆるみ測り・ユルミ計・緩み測り」と称呼の類似検索「ユルミハカリ」のどちらも登録・出願が見つからなかった。称呼「ユルミ」を含む登録・出願は 6 件あったが、区分は化粧品・医療機器・衣類・広告・通信・教育・美容など（3・10・25・35・38・41・44 類）で、ソフトウェアの区分（9・42 類）には見当たらなかった。
