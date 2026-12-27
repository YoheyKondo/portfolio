# ハシリモタリ

電子ドラムや練習パッドを叩いたタイミングを、クリック（メトロノーム）からのズレとしてミリ秒で測り、キック・スネア・ハイハット・タム・シンバルの楽器ごとに「走り」「もたり」（平均のズレ）とばらつきを表示する練習ツール。

- サーバーなし・ビルドなしの静的サイト（HTML / CSS / JavaScript のみ、外部ライブラリなし）
- 入力は Web MIDI（電子ドラム）、マイク（音の立ち上がりを検出）、PC のキーボード・画面のボタンの3通り
- MIDI の信号とマイクの音声はブラウザの中だけで扱い、録音・保存・送信しない。設定と結果の要約は localStorage にだけ保存
- 公開先：GitHub Pages（`https://yoheykondo.github.io/portfolio/hashiri-motari/`）

## ファイル

| パス | 内容 |
| --- | --- |
| `index.html` | ツール本体（トップ `#top`・準備 `#setup`・パッドの割り当て `#map`・遅れの補正 `#calib`・計測 `#play`・結果 `#result`） |
| `assets/timing.js` | 計算部分：テンポの地図（拍⇔時刻、だんだん速く）、いちばん近いグリッドとズレ、判定、集計（平均・標準偏差・表拍/裏拍・前半/後半）、補正値の算出、メトロノームの先読み予約、MIDI の読み取りと General MIDI の割り当て、保存値の読み直し |
| `assets/onset.js` | マイクの打点検出。AudioWorklet のモジュールとして読み込み（音声処理スレッドで動く）、AudioWorklet がないブラウザでは通常のスクリプトとして予備に使う |
| `assets/app.js` | 画面の切り替え・音（Web Audio）・MIDI・マイク・キーボード入力・表示・localStorage |
| `assets/gate.js` | パスワードの入力画面（番号はヨルカケと同じ。番号そのものは書かず、ハッシュで照合する） |
| `assets/style.css` | 見た目 |
| `guide/reading-timing.html` | 解説：走り・もたりの読み方（平均とばらつき、テンポ別の音符の長さ、グリッド、遅れの補正） |
| `guide/midi-usb-setup.html` | 解説：電子ドラムを USB MIDI でブラウザにつなぐ（対応ブラウザ、許可、General MIDI の音番号） |
| `about.html` | サイトについて・プライバシーポリシー・外部送信・免責 |
| `sitemap.xml` | 検索エンジン向け |

## しくみ（メモ）

- パスワード（2026-12-26 ユーザー決定「折り紙と車クイズ以外には…パスワードをつけて」）: 正しい番号を入れるまで使えない。番号はヨルカケと同じで、リポジトリには書かず、前置き付きの SHA-256 で照合する（`assets/gate.js`）。ページ全体を覆い、覆っている間は後ろを inert にしてキー入力も止める。静的なページなので、本当に人を限る仕組みではない
- クリックは `setTimeout` で 25ms ごとに起きて、先の 120ms 分を `AudioContext` の時刻で予約する（先読み方式）。タイマーのずれは音の時刻に影響しない
- テンポは「拍0からの区切り」の地図で持ち、拍⇔時刻を行き来する。「だんだん速く」は計測開始から4小節ごとに BPM を上げる
- 打点は、補正値を差し引いた時刻で「いちばん近いグリッド」に合わせ、その差をズレ（マイナス＝走り、プラス＝もたり）とする。グリッド間隔の40％より離れた打点（ちょうど中間など）とカウント中の打点は数えない。ちょうど中間は前のグリッドに付けたうえで判定外になる
- MIDI・キーボードのイベント時刻（`performance.now()` 基準）は、直近2秒間の `currentTime − performance.now()` の最大値を使って AudioContext の時刻に直す（`currentTime` が処理の区切りごとにしか進まないため）
- マイクは AudioWorklet の中で音の大きさを見て、背景の音量の数倍と決まった値の大きいほうを超えたサンプルを打点とする（70ms 以内の続く音は同じ打点）。時刻はサンプル単位
- 補正は入力のしかたごとに保存。「クリックに合わせて叩く」（16打のうち最初の4打を捨てた中央値）、マイクのときは「スピーカーの音をマイクで拾う」自動測定、数字の手入力。未補正のときは `outputLatency + baseLatency` の推定値を使う
- 保存キーは `hashiri-motari-v1`。読み込み時に形を確かめ、壊れていれば既定値に戻す
- iPhone の Safari でパッドを続けて叩くと、二度目を拡大と受け取ることがある（2026-12-27 本人の報告。カガリタビと同じ対策）。パッドの上では指を離したときの既定の動きを止め、それでも拡大されていたらパッドに触れたときに倍率を 1 に戻す（`app.js` の `resetZoom`）。実機の iPhone では確かめていない

## 公開手順（GitHub Pages）

1. `YoheyKondo/portfolio` リポジトリの `hashiri-motari/` にこのフォルダの中身を置く
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を `master` / `(root)` にする（設定済みなら不要）
3. 数分後に `https://yoheykondo.github.io/portfolio/hashiri-motari/` で表示されることを確認する（Web MIDI は安全なコンテキスト（HTTPS）でしか使えないため、手元で試すときも安全なコンテキストとして扱われる開き方にする）
4. Google Search Console にサイトを登録し、`sitemap.xml`（`https://yoheykondo.github.io/portfolio/hashiri-motari/sitemap.xml`）を送信する

## 広告を入れるとき（AdSense の審査に通ったあと）

- `<div class="ad-slot" data-ad="...">` が広告を置く場所です。空のあいだは表示されません
  - 置く：トップの説明の下（`top`）、解説記事の導入後と末尾（`article-top` / `article-bottom`）
  - 置かない：準備・割り当て・補正・計測（入力中・計測中）、結果（計測データを扱う画面）
- 広告タグを入れたら、`about.html` の「外部送信について」に送信先・送信される情報・目的・オプトアウト方法の表を追加する（電気通信事業法の外部送信規律）
- 計測中にスクリプトが重くなるとクリックや入力の時刻に影響しうるので、広告は計測の画面に入れない
- AdSense の `ads.txt` はドメインのルートに置く必要があるため、サブパスのこのフォルダには置けません
- アフィリエイトを置く場合は、リンクの近くに「広告」「PR」と表示する

## 出典（2026年12月に確認）

- MDN Web Docs「Web MIDI API」：https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API
- MDN Web Docs「Navigator: requestMIDIAccess() method」：https://developer.mozilla.org/en-US/docs/Web/API/Navigator/requestMIDIAccess
- MDN browser-compat-data（`api/Navigator.json` の `requestMIDIAccess`）：https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/Navigator.json
- MDN Web Docs「MIDIInput: midimessage event」：https://developer.mozilla.org/en-US/docs/Web/API/MIDIInput/midimessage_event
- MDN Web Docs「AudioContext: outputLatency property」：https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/outputLatency
- Mozilla サポート「Site permission add-ons」：https://support.mozilla.org/en-US/kb/site-permission-add-ons
- Wikipedia「General MIDI」（打楽器の割り当て）：https://en.wikipedia.org/wiki/General_MIDI
