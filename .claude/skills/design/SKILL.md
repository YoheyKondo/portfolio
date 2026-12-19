---
name: design
description: portfolio の画面（HTML / CSS）を新しく作る・作り直すときの、AI っぽい無難な見た目を避けるための指針。方向性の宣言、タイポグラフィ、色、モーション、背景の決め方と、同梱フォントの使い方。画面やアプリの見た目を作る・変えるときに使う。
---

# 画面のデザイン

AI が作る UI は、統計的に無難な選択（Inter、白背景に紫のグラデーション、角丸カードの並び、控えめな太さ）に寄りやすい（Anthropic「Improving frontend design through Skills」）。
ここではそれを避ける決め方を、このリポジトリの制約（ビルドなし・外部から読み込まない・日本語の UI）に合わせて書く。
規約の正本は `.claude/rules/frontend.md`。作った後の確認は `/design-review`。

## 1. 要件を詰める（コードを書く前）

次がはっきりしないまま作り始めない。分からないものは AskUserQuestion でまとめて聞く。

- 誰が、どんな場面で使うか（例: 台所で手が濡れている、飲み会の帰りにスマホで）
- 使う人が一番知りたいこと・一番押すボタンは何か
- 似たサービスと比べて、このアプリが違うところはどこか

## 2. 方向性を宣言する

実装の前に、次の 4 つを 1〜2 行ずつ書く（PR の本文にも載せる）。

- **目的**: 画面が果たす役割
- **トーン**: 例「台所の冷凍庫のラベル」「居酒屋の品書き」「駅の発車標」。題材の現物から借りる
- **制約**: 使う場面（屋外・片手・暗い部屋）、アクセシビリティ、同梱フォントの範囲
- **差別化**: 同じ題材の普通のサイトと比べて、どこを強く見せるか

## 3. タイポグラフィ

- 見出しには、トーンに合う同梱フォント（下の表）を 1 つ選ぶ。本文はシステムの日本語ゴシックのまま（長文の読みやすさと読み込みの軽さのため）
- 太さは極端に対比させる（見出し 800〜900 と本文 400）。500 と 700 のような近い太さの組み合わせを避ける
- 大きさは大胆に跳ばす。トップの見出しは本文の 3 倍以上、小見出しは 1.5 倍以上
- 数字・時刻・寸法は Space Grotesk か JetBrains Mono にして、桁をそろえる（`font-variant-numeric: tabular-nums`）
- Inter・Roboto・Arial を英字の主役にしない。本文の行間は 1.7〜2.0

## 4. 色とテーマ

- 色は `:root` の CSS 変数で定義する。支配的な色 1 つと、鋭いアクセント 1 つを決め、均等に薄く散らしたパレットにしない
- 白地に紫のグラデーションを使わない。題材の現物の色から取る（例: 冷凍庫の霜、提灯の朱、青焼き図面）
- 本文の文字と背景のコントラストは 4.5:1 以上

## 5. モーション

- 一番効く瞬間に絞る。基本は「ページを開いたとき、見出し → 本文 → 主ボタンの順に少しずつ現れる」1 回だけ
- 動かすのは `transform` と `opacity` だけ（レイアウトを動かさない。カクつきの原因になる）
- `@media (prefers-reduced-motion: reduce)` では動きを止め、最初から表示する
- 結果の表示など、操作への反応は 200ms 以内で終える

## 6. 背景

- 単色ベタで終わらせず、CSS のグラデーションの重ね合わせや模様（方眼・格子・水玉など）で奥行きを出す。画像ファイルや外部の素材は使わない
- 題材とつなげる（例: 寸法の題材なら方眼、夜の窓なら滲んだ光）。文字の後ろは模様を薄くし、コントラストを落とさない

## 同梱フォント

`fonts/<slug>/font.css` を、アプリの `assets/style.css` の先頭で `@import url("../../fonts/<slug>/font.css");` として読む（トップは `fonts/<slug>/font.css`）。
日本語フォントは文字の範囲ごとに分かれたファイルなので、ブラウザはページで使う文字の分だけ読む。`font-family` には必ずシステムフォントを後ろに並べる。

| slug | フォント | 太さ | 向いているトーン | 使っている場所 |
| --- | --- | --- | --- | --- |
| `shippori-mincho-b1` | Shippori Mincho B1 | 800 | 端正・編集物 | トップ・kengen-yomitoki |
| `zen-maru-gothic` | Zen Maru Gothic | 900 | やわらかい・生活 | koori-dandori・sabun-drill |
| `dela-gothic-one` | Dela Gothic One | 400 | 太く威勢がいい・品書き | itajikan・hashiri-motari・netsu-tanka |
| `zen-kaku-gothic-new` | Zen Kaku Gothic New | 900 | 硬質・図面 | hizashi-danmen・csv-kenpindai・masume-sunpo |
| `kaisei-opti` | Kaisei Opti | 700 | 静か・夜・原稿 | shizuku-yomi・mano-memori |
| `murecho` | Murecho | 800 | 幾何学的・寸法 | hakobimichi |
| `yuji-syuku` | Yuji Syuku | 400 | 筆・年中行事 | susuharai-cho |
| `dotgothic16` | DotGothic16 | 400 | ドット・発車標 | job-jikokuhyo |
| `jetbrains-mono` | JetBrains Mono | 400 / 700 | 等幅の数字・コード | トップ・job-jikokuhyo・kengen-yomitoki・csv-kenpindai・sabun-drill |
| `space-grotesk` | Space Grotesk | 500 / 700 | 数字・寸法 | hizashi-danmen・hakobimichi など |

- 追加するときは `bash .claude/skills/design/fetch-font.sh "<名前>" "<太さ>" <slug>`（Google Fonts の OFL フォントだけ。`OFL.txt` も一緒に置かれる）。上の表にも足す
- 太さは 1 つに絞る（日本語フォントは 1 つの太さで 1〜5MB ある）。同じトーンなら既存のフォントを使い回す

## 外部のデザイン用スキルについて

人気の数で選ばない。同じ依頼を出して出力を見比べ、このリポジトリの題材で良い方を取り入れる（スキルの推奨より、題材に合うかを優先する）。
外部のスキルやプラグインは入れず、良い考え方だけをこのスキルに足す（2026-12-14 ユーザー決定）。
