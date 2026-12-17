# ウツシエ

パソコンの画面（画面全体・ウィンドウ・タブのどれか）を、サーバーを通さずに相手のブラウザへそのまま映すツール。見せる側が招待リンクを相手に送り、相手が返す「返事コード」を貼ると、2台のブラウザが WebRTC で直接つながり、画面の映像（選べばタブや画面の音も）が相手に届きます。見る側はスマートフォンでも使えます。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 画面の映像は2台のあいだで直接やり取りし（DTLS-SRTP で暗号化）、どのサーバーにも保存しません
- 接続の下調べに Google の STUN サーバー（`stun.l.google.com:19302`）だけを使います。中継（TURN）サーバーは置かないので、会社や学校のネットワークなど、つながらない組み合わせがあります
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/utsushie/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（始める・招待・共有中・返事・見る・終わり・エラーの画面） |
| `assets/core.js` | 画面に依存しない処理：招待・返事コードの作成と読み取り（圧縮・base64url・取り違えの検出）、接続できる範囲の判定、確認コード、合図（共有中・一時停止・止めた・終了）の作成と検査、送り出しに対応しているかの判定、案内の文言 |
| `assets/app.js` | 画面の切り替え・画面共有（getDisplayMedia）・WebRTC の接続・映像の表示・全画面表示 |
| `assets/style.css` | 見た目 |
| `guide/share-safely.html` | 解説：画面共有で見せすぎないために（タブ・ウィンドウ・画面全体の違い） |
| `guide/devices.html` | 解説：画面を送れる端末と見られる端末 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `tests/fixtures/chrome-screen-offer.sdp` | テスト用の SDP（文書用の IP アドレスで作った架空のもの） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- 接続のしかたはイトデンワと同じ「招待リンク＋返事コード」。SDP から TCP の候補を除き、6字の合い札と一緒に `deflate-raw` で圧縮して base64url にし、招待は `I1.`、返事は `R1.` を付けて URL の `#` の後ろに置く（`#` より後ろはサーバーに送られない）
- 候補を集め終わるまで最長5秒待ってからコードを作る（あとから候補を足すやり方は使わない）
- 見せる側は映像の送信枠だけ（音を選んだときは音の枠も）を作り、見る側は受信専用。見る側のカメラやマイクは使わない
- 共有を一時停止すると `replaceTrack(null)` で映像を止め、データチャネルで「一時停止」の合図を送る。ブラウザの「共有を停止」で止めたときは「止めた」の合図を送り、選び直せるようにする
- 合図は決まった種類（`live` / `paused` / `stopped` / `bye`）の JSON だけを受け付け、512字を超えるものや形が違うものは無視する
- 2台の DTLS 指紋から SHA-256 で8桁の確認コードを作り、両方の画面に出す（電話などで読み合わせると、間に別の人が入っていないか確かめられる）
- 送り出しに対応しているかは端末名ではなく `getDisplayMedia` があるかで判定し、ないときは見る側として使う案内を出す

## 制約

- 送れるのはパソコンのブラウザ（Chrome・Edge・Firefox・Safari）。iPhone・iPad は Safari 27 から送れる（MDN のブラウザ対応表）が、実機ではまだ試していない。Android のブラウザは送れない
- 音を送れるのは Chrome と Edge だけ（Windows と ChromeOS は画面全体の音、macOS と Linux はタブの音だけ）。タブは、選ぶ窓の「タブの音声も共有する」をオンにしたときだけ音が入る。「音も送る」は最初からオンにしてあり、選んだ画面に音が入っていないときは見せる側に理由と選び直し方を出す
- 見る側は、ブラウザが自動で音を出させないとき（スマートフォンに多い）は映像だけ先に出し、「音を出す」を押すと音が出る。相手が音を送っていないときは、そう表示する
- 中継サーバーがないため、両方とも厳しいファイアウォールの中にいるときなどはつながらない
- 見る側は1人だけ（1回の招待で1人）

## 確かめ方

1. パソコンでページを開き、「画面を選ぶ」で見せたいタブかウィンドウを選ぶ
2. 招待リンクをスマートフォンに送り、スマートフォンのブラウザで開く
3. スマートフォンに出た返事コードをパソコンに送り、パソコンの「返事コード」欄に貼って「相手に画面を映す」を押す
4. スマートフォンに画面が映ること、両方の確認コードが同じこと、一時停止・選び直し・終了がスマートフォン側の表示に反映されることを確かめる
5. 同じ Wi-Fi のときと、スマートフォンをモバイル回線にしたときの両方で試す

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `utsushie/` にこのフォルダの中身を置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/utsushie/` で表示されることを確認する
4. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/utsushie/sitemap.xml`）を送信する

## STUN サーバーを変えるとき

- `assets/core.js` の `ICE_SERVERS` を書き換える（たとえば Cloudflare の `stun:stun.cloudflare.com:3478`）
- あわせて `about.html` の「外部送信について」の表と、この README の説明を変える
- イトデンワと同じものにそろえておくと、説明が1つで済む

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：解説記事の導入後と末尾（`guide/*.html` の `article-top` / `article-bottom`）
  - 置かない：ツール本体のすべての画面（共有中の画面や相手の画面を映すため、また広告が誤って映り込まないようにするため）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスのままでは置けません。ユーザーサイトのルートに置くか、独自ドメインに移すときに対応してください

## 出典（2026年12月に確認）

- MDN「MediaDevices: getDisplayMedia() method」：https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia
- MDN「Using the Screen Capture API」：https://developer.mozilla.org/en-US/docs/Web/API/Screen_Capture_API/Using_Screen_Capture
- MDN browser-compat-data（`api/MediaDevices.json`）：https://github.com/mdn/browser-compat-data/blob/main/api/MediaDevices.json
- W3C「Screen Capture」：https://www.w3.org/TR/screen-capture/
- W3C「WebRTC: Real-Time Communication in Browsers」：https://www.w3.org/TR/webrtc/
