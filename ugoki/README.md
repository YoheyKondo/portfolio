# ウゴキ（ugoki）

部位に分けた 2D キャラの絵を、骨と軸で組んで動かす小さなライブラリです。Canvas 2D だけで動き、外部のライブラリは使いません。
作品ではなく共通の部品なので `index.html` を置かず、トップの `index.html` の `NOT_APPS` に入れて作品一覧から外しています（GitHub Pages はフォルダの README.md を index.html にして公開するため、外さないと「そのほか」に出る）。

- 依頼: 2026-12-28 ユーザー「髪の揺れや呼吸表現ができるようなライブラリ開発してどのような素材があると実装できるかの設計も作って」
- 試験台: `https://yoheykondo.github.io/portfolio/ugoki/demo.html`（素材がまだないので、図形で描いた仮のキャラで動かす）
- 素材の決まり（絵を描く人向け）: [素材の設計書](sozai/README.md)
- 作品への組み込み（カガリタビ）は素材が揃ってから。見通しは素材の設計書の 11 節

## できること

| 動き | しくみ |
| --- | --- |
| 骨と軸 | 部位を親子の木にし、親の動きに子がついていく。座標はすべて「全部位で同じ大きさの素材のキャンバス」の上の点で書く |
| 呼吸 | 0（吐き切り）〜1（吸い切り）を、吸う時間を短く・吐く時間を長く繰り返す。部位ごとに伸び縮みとずれの量を決める（胴は腰を軸に上へ伸びる） |
| 髪・裾の揺れ | 房を根元から先への点の鎖にし、元の形へ戻る力と長さの拘束で解く（Verlet）。根元が動くと先が遅れてついてくる。風も当てられる |
| 絵の曲げ | 房の絵を格子に分け、鎖に沿って三角形ごとに曲げて描く（簡単なメッシュ変形）。点のあいだは曲線でつなぎ、関節で角が出ないようにする |
| まばたき | 2〜6 秒のばらつきで閉じて開く。ときどき 2 回続ける。目の差分（開き・半目・閉じ）を切り替える |
| 姿勢の補間 | キーの姿勢のあいだをイージングで補間する（首をかしげる・跳ねる など）。連番のこまを薄く重ねる補助もある |
| 待機の揺らぎ | 時間でなめらかに変わる揺らぎで、首や腕をわずかに動かす |
| 素材の読み込み | rig.json と PNG を読み、透明な余白を切り詰めてリグを組む。rig.json の誤りを一覧で返す |

## ファイル

| パス | 内容 |
| --- | --- |
| `ugoki.js` | 本体（`window.Ugoki`。Node.js からは `require` できる） |
| `demo.html`・`demo.js`・`demo.css` | 試験台。図形で描いた仮のキャラを部位のレイヤーに分け、本番の素材と同じ流れで動かす |
| `sozai/README.md` | 素材の設計書（用意する絵の一覧・書き出しの決まり・軸・重なり順・髪の分け方・まばたき・描き足し・rig.json） |
| `sozai/*.svg` | 設計書の図 |
| `tests/ugoki.test.mjs` | 計算の部分（行列・呼吸・まばたき・ばね・房・皮付け・補間・rig.json の検査・リグ）のテスト。`node --test ugoki/tests/ugoki.test.mjs` |

## 使い方

```html
<canvas id="stage" width="720" height="960"></canvas>
<script src="../ugoki/ugoki.js"></script>
<script>
  Ugoki.loadRig('assets/rig/momiji/').then((rig) => {
    const ctx = document.getElementById('stage').getContext('2d');
    const view = [0.5, 0, 0, 0.5, 0, 0]; // 素材のキャンバスの座標 → 画面の画素
    rig.resetPhysics();
    let last = performance.now();
    requestAnimationFrame(function frame(now) {
      rig.update((now - last) / 1000);
      last = now;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, 720, 960);
      rig.draw(ctx, view);
      requestAnimationFrame(frame);
    });
  });
</script>
```

- `rig.state` で全体の位置（`x`・`y`・`rot`・`scale`）、呼吸の速さ（`breathPerMinute`）と量（`breathAmount`）、待機の揺らぎの量（`idleAmount`）、風（`wind`、房の長さ 100 点あたり先が何点流れるか）、房のかたさの倍率（`stiffnessScale`）を変えられる
- `rig.state.offsets = { head: { rot: 0.1 } }` のように部位ごとの姿勢を足せる。`Ugoki.createTimeline(keys).sample(t)` の結果をそのまま入れると補間の動きになる
- `rig.blinker.blink()` ですぐにまばたきする
- `rig.draw(ctx, view, true)` で骨・軸・鎖・格子を重ねて描く
- 動きを減らす設定（`prefers-reduced-motion`）では、使う側で `breathAmount` と `idleAmount` を 0 にする、自動で動かさない、などを決める（試験台は最初は止めておく）

## 決まりごと

- 外部へ送らない。`loadRig` は相対パスの rig.json と絵だけを読む
- 計算の部分は DOM に触れず、テストから `require` できる形を保つ（描画と読み込みだけがブラウザを使う）
- 揺らすのは髪・服の裾・小物と、呼吸による胴の伸び縮み

## 確認できていないこと

- iPhone・Safari での表示と、スマホで 1 秒 60 回描けるか（この環境ではブラウザで確かめられないため、公開ページで確かめる）
- 本物の素材での見た目（素材がまだないため、図形の仮のキャラでだけ確かめた）
