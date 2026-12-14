# 権限ヨミトキ

AWS の IAM ポリシー（JSON）を貼り付けると、何を許可・拒否しているかを日本語の文章に読み下し、Action「*」、iam:PassRole の対象が「*」、Allow と NotAction・NotResource、Principal「*」など権限が広がりすぎる書き方を注意書き（高い・中くらい・参考）で示すツール。2つの版の見比べと、操作ごとの簡易判定（許可・明示的な拒否・暗黙の拒否）もできます。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力内容はブラウザの中だけで処理し、外部へ送信しません。保存は設定だけ（貼った内容は利用者がオンにしたときだけ）localStorage に
- 説明は読み解きの手助けで、セキュリティ監査の代わりではありません（画面と about.html に明記）
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/kengen-yomitoki/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・読み解く `#check`・読み下し結果 `#result`・操作で試す `#try`・見比べる `#diff`） |
| `assets/engine.js` | ルールエンジン：JSON の読み取り（行・文字位置つきのエラー、重複キー検出）、読み下し、注意書きのルール、1枚のポリシーでの判定、2つの版の差分、文章化 |
| `assets/app.js` | 画面の切り替え・入力・表示・コピー・localStorage |
| `assets/style.css` | 見た目 |
| `guide/read-iam-policy.html` | 解説：IAM ポリシーの読み方（要素、ワイルドカード、条件の組み合わせ、明示的な拒否と暗黙の拒否） |
| `guide/risky-patterns.html` | 解説：IAM ポリシーの危ない書き方と直し方 |
| `about.html` | サイトについて・AWS と無関係である旨・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |

## 判定のしかた（メモ）

- 操作名は大文字小文字を区別せず、`*`（何文字でも）と `?`（1文字）で照合する
- リソースの ARN は大文字小文字を区別し、ARN 全体を1つのパターンとして照合する（どこにある `*` も `:` や `/` をまたぐ）
- ワイルドカードの照合は正規表現を使わず、`*` で区切った断片を前から順に探す（後戻りしないので、`*` が多くても固まらない）
- Resource も NotResource もない文は、Principal がなければ書き方の確認を出し、リソースが当たるかを「わからない」とする（信頼ポリシーのように Principal のある文は当たるとみなす）
- 日時の条件で時差の書かれていない日時は UTC として読む
- 重複キーは最初の 50 件だけ行番号つきで知らせ、残りは件数だけまとめる
- 当たる Deny があれば明示的な拒否、当たる Allow がなければ暗黙の拒否
- 条件：演算子どうし・キーどうしは AND、1つのキーの複数の値は OR、否定の演算子では NOR。キーが無いときは、ふつうの演算子は満たさない・否定の演算子は満たす・`IfExists` は満たす・`ForAllValues` は満たす・`ForAnyValue` は満たさない・`Null` はキーの有無を見る
- 入力していないキーは、既定では「わからない」として扱い、利用者が選べば「リクエストに無い」として判定する
- 判定しないもの：ほかのポリシー、Principal、ポリシー変数（`${...}`）、IPv6 の条件
- 操作の種類（読む・変更・削除・実行・受け渡し）は操作名の先頭の動詞から推し量る

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `kengen-yomitoki/` にこのフォルダの中身を置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/kengen-yomitoki/` で表示されることを確認する
4. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/kengen-yomitoki/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの手順の下（`top`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：読み解く・読み下し結果・操作で試す・見比べる（貼り付けたポリシーを扱う画面のため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスのこのフォルダには置けません
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- AWS「Policy evaluation logic」：https://docs.aws.amazon.com/IAM/latest/UserGuide/AccessPolicyLanguage_EvaluationLogic.html
- AWS「AWS エンフォースメントコードロジックがリクエストを評価してアクセスを許可または拒否する方法」：https://docs.aws.amazon.com/ja_jp/IAM/latest/UserGuide/reference_policies_evaluation-logic_policy-eval-denyallow.html
- AWS「The difference between explicit and implicit denies」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_evaluation-logic_AccessPolicyLanguage_Interplay.html
- AWS「Policy evaluation for requests within a single account」：https://docs.aws.amazon.com/en_us/IAM/latest/UserGuide/reference_policies_evaluation-logic_policy-eval-basics.html
- AWS「Grammar of the IAM JSON policy language」：https://docs.aws.amazon.com/en_en/IAM/latest/UserGuide/reference_policies_grammar.html
- AWS「IAM JSON policy elements: Version」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_version.html
- AWS「IAM JSON policy elements: Action」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_action.html
- AWS「IAM JSON policy elements: NotAction」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_notaction.html
- AWS「IAM JSON policy elements: Resource」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_resource.html
- AWS「IAM JSON policy elements: NotResource」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_notresource.html
- AWS「AWS JSON policy elements: Principal」：https://docs.aws.amazon.com/en_us/IAM/latest/UserGuide/reference_policies_elements_principal.html
- AWS「IAM JSON policy elements: Condition」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_condition.html
- AWS「IAM JSON policy elements: Condition operators」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_elements_condition_operators.html
- AWS「Conditions with multiple context keys or values」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_condition-logic-multiple-context-keys-or-values.html
- AWS「Set operators for multivalued context keys」：https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_condition-single-vs-multi-valued-context-keys.html
- AWS「Grant a user permissions to pass a role to an AWS service」：https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_passrole.html
- AWS「Security best practices in IAM」：https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html
