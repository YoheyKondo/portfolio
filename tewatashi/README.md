# テワタシ

招待リンクと返事コードを交換するだけで、2 人のブラウザを直接つなぎ、ファイルや文字を受け渡すツール。WebRTC のデータチャネルを、仲介のサーバー（シグナリングサーバー）なしで使えることを示すデモです。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 接続の情報（SDP）は圧縮して招待リンクの `#` より後ろに入れるので、GitHub Pages には届かない
- ファイルと文字はデータチャネル（DTLS で暗号化）で相手のブラウザへ直接送る。どこにも保管しない
- 外部への送信は STUN サーバー（`stun.l.google.com:19302`）への問い合わせだけ。TURN（中継）は使わない（固定費 0 円のため。2026-12-16 ユーザー決定）
- 何も保存しない（localStorage も使わない）
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/tewatashi/`、配信ブランチは `master`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | 本体（招待する側の最初の画面・招待リンク、招待された側の最初の画面・返事コード、受け渡しの画面、終わり） |
| `assets/core.js` | 画面と WebRTC に依存しない処理：コードの圧縮と読み取り、経路の候補の数え方、確認コード、受け渡しの決まりごと（制御のメッセージの読み取り、ファイル名の無害化、大きさの判定、受け取りの帳簿 `Receiver`）、大きさ・時間・進み具合の表し方 |
| `assets/app.js` | 画面の切り替え・RTCPeerConnection とデータチャネルの組み立て・ファイルの送り出しと受け取り・コピーと共有 |
| `assets/style.css` | 見た目 |
| `guide/cannot-connect.html` | 解説：直接つながらない理由（NAT・STUN・TURN）と試せること |
| `guide/large-files.html` | 解説：大きなファイルを送るときの目安と注意 |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `tests/core.test.mjs` | `core.js` のテスト（`node --test`） |
| `tests/fixtures/datachannel-offer.sdp` | テスト用の SDP（データチャネルだけの offer に近い形。IP アドレスは文書用の範囲） |
| `sitemap.xml` | 検索エンジン向け |

## 処理のしかた（メモ）

- つなぎ方はイトデンワ（1 対 1 の通話）と同じ「招待リンク＋返事コード」。招待する側がデータチャネル付きの offer を作り、経路の候補集めが終わるのを最大 5 秒待ってから招待リンクにする。招待された側は answer を返事コードにする
- コードの形：`F1.`（招待）または `G1.`（返事）＋ base64url。通話のコード（`I1.` / `R1.`）を貼られたら、別のアプリのものだと案内する
- 受け渡しの決まりごと（1 本のデータチャネル、`ordered: true`・再送の上限なし）
  - 文字の制御メッセージ（JSON）：`text`（4,000 字まで）・`file`（id・名前・大きさ・種類）・`end`・`cancel`・`bye`・`hello`
  - ファイルの中身：`file` の後に 16 KiB ずつのバイナリを送り、最後に `end`。受け取る側は大きさが合ったときだけ組み直す（多すぎる・足りないものは捨てる）
  - 送る側は 1 MB ずつ読み出して 16 KiB に分け、送信待ち（`bufferedAmount`）が 4 MB を超えたら `bufferedamountlow`（1 MB）まで待つ
  - ファイルは 1 つずつ順番に送る。どちらからでも送れて、どちらからでも取り消せる
- 大きさ：500 MB を超えると注意を出し、2 GB を超えると送らない（受け取る側が受け取りを断る判定も同じ）。受け取ったファイルは Blob にして、`<a download>` で保存してもらう
- 相手から届くファイル名・種類・文字は、形を確かめてから `textContent` で画面に出す（ファイル名はフォルダの区切り・制御文字・向きを変える文字・先頭の点を消し、120 字までにする）

## 分かっている制約

- TURN がないので、両方が対称型 NAT の内側（会社・学校・一部のモバイル回線）だとつながらない
- 受け取る側は保存するまでファイル全体をメモリに置く。メモリの少ない端末では、500 MB より小さくても失敗することがある
- スマートフォンでほかのアプリに切り替えたり画面を消したりすると、送受信が止まることがある
- 途中で止まったファイルの続きから送り直すことはできない（最初から送り直す）
- 1 つの招待リンクにつなげるのは 1 人だけ

## 確かめ方（2 台）

1. 1 台目で公開ページを開き、「招待リンクを作る」を押す
2. 出てきた招待リンクを LINE などで 2 台目に送る（1 台目のページは開いたままにする）
3. 2 台目でリンクを開き、「返事コードを作る」を押して、出てきた返事コードを 1 台目に送り返す
4. 1 台目で返事コードを貼って「つなぐ」を押す。両方が受け渡しの画面に変わり、確認コードが同じ数字になればよい
5. 両方からファイル（小さいもの・数百 MB のもの）と文字を送り、受け取った側で「保存する」を押して開けるか確かめる
6. 片方を Wi-Fi、もう片方をモバイル回線にして、インターネット越しでもつながるかも確かめる

## 広告を入れるとき

- 受け渡しの画面はファイルを扱う画面なので、広告は置かない。置くなら解説ページ（`guide/`）と `about.html` だけにする（`<div class="ad-slot" data-ad="...">` を置き、CSS で空のときは隠す）
- 広告タグを入れたら、`about.html` の「外部送信について」の表に送信先・送信される情報・目的・オプトアウト方法を足す（電気通信事業法の外部送信規律）

## 出典（2026年12月に確認）

- IETF RFC 8445「Interactive Connectivity Establishment (ICE)」：https://datatracker.ietf.org/doc/html/rfc8445
- MDN「Using WebRTC data channels」：https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Using_data_channels
- MDN「RTCDataChannel: bufferedAmountLowThreshold property」：https://developer.mozilla.org/en-US/docs/Web/API/RTCDataChannel/bufferedAmountLowThreshold
- MDN「RTCPeerConnection: createDataChannel() method」：https://developer.mozilla.org/en-US/docs/web/api/rtcpeerconnection/createdatachannel
