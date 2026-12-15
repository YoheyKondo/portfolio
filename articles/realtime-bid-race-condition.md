# 締め切り直前の同時入札で「最高額が 2 件」になる問題と、その防ぎ方

WebSocket でリアルタイムに入札を受け付けるオークションでは、締め切りの直前に入札が数ミリ秒の差で重なります。
このとき「現在価格を読んで、上回っていれば登録する」という素直な実装だと、同じ金額の入札が 2 件とも受け付けられたり、現在価格を下回る入札が通ったりします。

この記事では、その競合状態（レースコンディション）がなぜ起きるのかを図で整理し、**判定と更新をデータベースの 1 文にまとめる**ことで防ぐ実装と、WebSocket で結果を配るときの注意点をまとめます。
実務でリアルタイム入札の開発と運用を担当し、同時入札の不具合を調べて直した経験を、特定のサービスに依存しない形に一般化したものです。

- 前提: MySQL 8.0（InnoDB、既定の分離レベル REPEATABLE READ）、PHP 8 と PDO、WebSocket サーバーは PHP の Ratchet を例にしています
- 考え方は Node.js や PostgreSQL でも同じです

## 目次

1. [構成と、問題が起きる場面](#1-構成と問題が起きる場面)
2. [素直な実装のどこで割り込まれるのか](#2-素直な実装のどこで割り込まれるのか)
3. [直し方の候補を比べる](#3-直し方の候補を比べる)
4. [判定と更新を 1 文の UPDATE にまとめる](#4-判定と更新を-1-文の-update-にまとめる)
5. [WebSocket で結果を配るときの注意](#5-websocket-で結果を配るときの注意)
6. [直ったことを確かめる](#6-直ったことを確かめる)
7. [まとめ](#7-まとめ)

## 1. 構成と、問題が起きる場面

入札は WebSocket サーバーが受け取り、MySQL に記録して、確定した価格を同じロット（出品物）を見ている全員に配ります。

```mermaid
flowchart LR
  A[ブラウザ A] -- WebSocket --> LB[ロードバランサー]
  B[ブラウザ B] -- WebSocket --> LB
  LB --> W1[WebSocket サーバー 1]
  LB --> W2[WebSocket サーバー 2]
  W1 --> DB[(MySQL)]
  W2 --> DB
  API[HTTP API・管理画面・自動入札] --> DB
  W1 -. 価格の通知 .- PS[Pub/Sub]
  W2 -. 価格の通知 .- PS
```

「WebSocket サーバーが 1 プロセスなら、メッセージは順番に処理されるので重ならないのでは」と考えたくなります。
確かに、Ratchet のようにイベントループで動き、DB へのクエリが同期（ブロッキング）であれば、1 プロセスの中では入札の処理は重なりません。
しかし実際の運用では、DB に書き込む入り口が 1 つで済むことはまずありません。

- 負荷対策や無停止のデプロイのために、WebSocket サーバーを複数のプロセスやサーバーで動かす
- WebSocket が使えない端末向けの HTTP API、管理画面からの操作、自動入札のバッチも同じテーブルに書く
- Node.js のように DB クライアントが非同期の場合は、1 プロセスの中でもクエリの待ち時間に別の入札の処理が進む

つまり**入札の正しさは、アプリのプロセスではなくデータベースで守る**必要があります。

この記事で使うテーブルは次の 2 つです（説明に必要な列だけにしています）。

```sql
CREATE TABLE lots (
  id             BIGINT UNSIGNED PRIMARY KEY,
  status         ENUM('open', 'closed') NOT NULL,
  current_price  INT UNSIGNED NOT NULL,      -- 開始時は開始価格
  min_increment  INT UNSIGNED NOT NULL,      -- 最低の上げ幅
  leader_user_id BIGINT UNSIGNED NULL,       -- 現在の最高入札者。まだ入札がなければ NULL
  ends_at        DATETIME(3) NOT NULL,
  version        INT UNSIGNED NOT NULL DEFAULT 0  -- 価格が変わるたびに 1 増やす
) ENGINE=InnoDB;

CREATE TABLE bids (
  id         BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  lot_id     BIGINT UNSIGNED NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL,
  amount     INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  KEY idx_lot_amount (lot_id, amount)
) ENGINE=InnoDB;
```

## 2. 素直な実装のどこで割り込まれるのか

最初に書きがちなのは、現在価格を読んでアプリで判定し、通れば登録する実装です。

```php
// 問題のあるコード: 読んでから書くまでの間に、別の入札が割り込める
$stmt = $pdo->prepare('SELECT current_price, min_increment FROM lots WHERE id = ?');
$stmt->execute([$lotId]);
$lot = $stmt->fetch(PDO::FETCH_ASSOC);

if ($amount >= $lot['current_price'] + $lot['min_increment']) {
    $pdo->prepare('INSERT INTO bids (lot_id, user_id, amount, created_at) VALUES (?, ?, ?, NOW(3))')
        ->execute([$lotId, $userId, $amount]);
    $pdo->prepare('UPDATE lots SET current_price = ?, leader_user_id = ? WHERE id = ?')
        ->execute([$amount, $userId, $lotId]);
}
```

現在価格が 10,000 円、上げ幅が 500 円のロットに、A と B が同時に 10,500 円で入札すると、次の順に進むことがあります。

```mermaid
sequenceDiagram
  participant A as 入札 A（10,500 円）
  participant DB as MySQL
  participant B as 入札 B（10,500 円）
  A->>DB: SELECT current_price
  DB-->>A: 10,000
  B->>DB: SELECT current_price
  DB-->>B: 10,000
  Note over A,B: 両方とも「10,500 ≥ 10,000 + 500」で通る
  A->>DB: INSERT bids / UPDATE lots
  B->>DB: INSERT bids / UPDATE lots
  Note over DB: 10,500 円の最高入札が 2 件。<br/>最高入札者は後に書いた B になる
```

確認（Check）した時点と使う（Use）時点の間に状態が変わる、いわゆる TOCTOU（Time of Check to Time of Use）の問題です。
同額が 2 件になるだけでなく、A が 11,000 円、B が 10,500 円のように順番が逆転すると、**現在価格が 11,000 円から 10,500 円に下がる**こともあります。

### トランザクションで囲むだけでは直らない

「BEGIN と COMMIT で囲めばよい」と考えがちですが、InnoDB の既定の分離レベル REPEATABLE READ では、ふつうの `SELECT` はロックを取らない一貫性読み取りです。
A と B のトランザクションは互いを待たずに同じ 10,000 円を読むので、結果は変わりません。

## 3. 直し方の候補を比べる

| 方法 | 複数のプロセス・サーバーで効くか | 注意点 |
| --- | --- | --- |
| アプリ内のロック（mutex など） | 効かない | プロセスやサーバーが増えた時点で素通りになる |
| `SELECT ... FOR UPDATE` でロットの行をロックしてから判定 | 効く | 読む・判定する・書くまでの間ロックを持つので、トランザクションの中で外部呼び出しをしない |
| 条件付きの `INSERT ... SELECT ... WHERE` | 分離レベルによる | READ COMMITTED では読み取り側がロックなしの一貫性読み取りになり、同時に通りうる。REPEATABLE READ ではデッドロックで片方が失敗しうるので再試行が要る |
| **条件付きの `UPDATE`（この記事の方法）** | 効く | 判定に必要な条件をすべて WHERE に書き、影響行数で受け付けたかを決める |

`SELECT ... FOR UPDATE` でも正しく動きます。
それでも条件付き `UPDATE` を選ぶのは、**「判定」と「確定」が 1 文の中で終わり、アプリ側で判定を書き忘れたり、条件がずれたりする余地が残らない**からです。
ロットの行という「1 ロットにつき 1 行」の場所を門番にすることで、同じロットへの入札だけが順番待ちになり、別のロットへの入札は並行して進みます。

## 4. 判定と更新を 1 文の UPDATE にまとめる

```php
<?php
// 入札を 1 件処理する。受け付けたかどうかと、処理後のロットの状態を返す
function placeBid(PDO $pdo, int $lotId, int $userId, int $amount): array
{
    $pdo->beginTransaction();
    try {
        // 判定（受付中か、締め切り前か、上げ幅を満たすか）と価格の更新を 1 文で行う
        $update = $pdo->prepare(<<<'SQL'
            UPDATE lots
               SET current_price  = :amount,
                   leader_user_id = :user_id,
                   version        = version + 1
             WHERE id = :lot_id
               AND status = 'open'
               AND ends_at > NOW(3)
               AND :amount_check >= current_price
                                    + IF(leader_user_id IS NULL, 0, min_increment)
            SQL);
        $update->execute([
            'amount'       => $amount,
            'amount_check' => $amount, // ネイティブのプリペアドでは同じ名前の値を 2 回使えないので分ける
            'user_id'      => $userId,
            'lot_id'       => $lotId,
        ]);

        if ($update->rowCount() !== 1) {
            // 条件に合わなかった。いまの価格を返して、利用者に知らせる
            $pdo->rollBack();
            return ['accepted' => false] + lotState($pdo, $lotId);
        }

        $pdo->prepare('INSERT INTO bids (lot_id, user_id, amount, created_at) VALUES (?, ?, ?, NOW(3))')
            ->execute([$lotId, $userId, $amount]);

        $state = lotState($pdo, $lotId); // 同じトランザクションの中なので、自分が書いた値が読める
        $pdo->commit();
        return ['accepted' => true] + $state;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }
}

function lotState(PDO $pdo, int $lotId): array
{
    $stmt = $pdo->prepare('SELECT current_price, version, ends_at FROM lots WHERE id = ?');
    $stmt->execute([$lotId]);
    return $stmt->fetch(PDO::FETCH_ASSOC) ?: [];
}
```

同じ 2 件の入札は、次のように処理されます。

```mermaid
sequenceDiagram
  participant A as 入札 A（10,500 円）
  participant DB as MySQL
  participant B as 入札 B（10,500 円）
  A->>DB: UPDATE lots ... WHERE 条件
  Note over DB: A がロットの行のロックを取る
  B->>DB: UPDATE lots ... WHERE 条件
  Note over DB: B は A のコミットを待つ
  A->>DB: INSERT bids / COMMIT
  DB-->>A: 1 行更新 → 受け付け
  Note over DB: ロットの行は 10,500 円に。<br/>B の条件を最新の値で評価し直す
  DB-->>B: 0 行更新 → 却下（現在価格 10,500 円を返す）
```

ポイントは、`UPDATE` は対象の行に排他ロックを取り、**ロックを待った後は最新のコミット済みの値で WHERE を評価し直す**ことです（ロックを取る読み取り。ふつうの `SELECT` とはここが違います）。
そのため、どの入り口から、いくつ同時に入札が来ても、1 つのロットについては 1 件ずつ判定されます。

### 実装で気をつけた点

- **時刻はアプリではなく DB の `NOW(3)` で判定する**: アプリサーバーが複数台あると、時計のずれがそのまま締め切りのずれになります。ミリ秒まで比べるため、列も関数も精度 3 にそろえます
- **`NOW()` は文の開始時刻を返す**: ロック待ちの間に締め切りを過ぎても、文を始めた時点で締め切り前なら受け付けます。「締め切り前に届いた入札は有効」という扱いになるので、仕様として決めておきます
- **影響行数で判定する**: PDO の MySQL ドライバーの `rowCount()` は、既定では実際に値が変わった行の数を返します。`version` を必ず 1 増やしているので、受け付けたときは常に 1 になります
- **トランザクションを短く保つ**: ロットの行のロックはコミットまで続きます。通知や外部 API の呼び出しはコミットの後に行います
- **ロック待ちのタイムアウトに備える**: 人気のロットに入札が集中すると、`innodb_lock_wait_timeout` に達することがあります。その場合は「混み合っているのでもう一度」と返し、自動で無限に再試行しないようにします

### 延長ルール（ソフトクローズ）も同じ文に入れられる

締め切り直前に入札があったら締め切りを延ばす、というルールも同じ `UPDATE` の SET に足せます。

```sql
SET current_price  = :amount,
    leader_user_id = :user_id,
    version        = version + 1,
    ends_at        = GREATEST(ends_at, NOW(3) + INTERVAL 60 SECOND)  -- 残り 60 秒を切っていたら延ばす
```

ここで 1 つ落とし穴があります。**MySQL の単一テーブルの UPDATE は、SET を左から順に評価し、後ろの式は更新後の値を見ます。**
たとえば `SET current_price = :amount, previous_price = current_price` と書くと、`previous_price` には新しい価格が入ります。
直前の値を残したいときは、その列を先に書きます（他の多くのデータベースは更新前の値を見るので、移植のときにも気をつけます）。

## 5. WebSocket で結果を配るときの注意

```php
// Ratchet の MessageComponentInterface の一部
public function onMessage(ConnectionInterface $from, $msg): void
{
    $req = json_decode($msg, true);
    if (!is_array($req) || ($req['type'] ?? null) !== 'bid'
        || !is_int($req['lot_id'] ?? null) || !is_int($req['amount'] ?? null) || $req['amount'] <= 0) {
        $from->send(json_encode(['type' => 'error', 'reason' => 'bad_request']));
        return;
    }

    // 入札者はメッセージの中身ではなく、接続時の認証結果から決める（なりすまし防止）
    $userId = $this->userIdByConnection[$from->resourceId] ?? null;
    if ($userId === null) {
        $from->send(json_encode(['type' => 'error', 'reason' => 'unauthenticated']));
        return;
    }

    $result = placeBid($this->pdo, $req['lot_id'], $userId, $req['amount']);
    $from->send(json_encode(['type' => 'bid_result', 'lot_id' => $req['lot_id']] + $result));

    if ($result['accepted']) {
        // placeBid の中でコミットが済んでから配る
        $this->publish($req['lot_id'], [
            'type'    => 'price',
            'lot_id'  => $req['lot_id'],
            'price'   => (int) $result['current_price'],
            'version' => (int) $result['version'],
            'ends_at' => $result['ends_at'],
        ]);
    }
}
```

- **コミットの後に配る**: コミット前に配ると、その後ロールバックされた価格を全員に見せてしまうことがあります
- **却下したときも、いまの価格を返す**: 「なぜ通らなかったのか」が入札者に分かり、すぐに金額を上げ直せます
- **サーバーが複数台なら Pub/Sub で全台に配る**: 入札を受けたサーバーにつながっている人にしか届かない、という状態を避けます（図の Pub/Sub）
- **同期の DB クライアントはイベントループを止める**: Ratchet で PDO を使うと、クエリの間はそのプロセスの全接続の処理が止まります。上の UPDATE のように短い文に保つことが、ここでも効きます

### 受け取る側は version で古い通知を捨てる

複数のサーバーや再接続をはさむと、通知が届く順番は入れ替わりえます。
DB で 1 ずつ増やしている `version` を通知に載せておけば、ブラウザ側で古い通知を捨てられます。

```js
const latestVersion = new Map() // lot_id → 画面に出している version

function onPriceMessage(msg) {
  const shown = latestVersion.get(msg.lot_id) ?? -1
  if (msg.version <= shown) return // すでに新しい価格を出している
  latestVersion.set(msg.lot_id, msg.version)
  renderPrice(msg.lot_id, msg.price, msg.ends_at)
}

socket.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data)
  if (msg.type === 'price') onPriceMessage(msg)
})
```

再接続した直後は、切れていた間の通知を取りこぼしています。
再接続のたびに HTTP で現在の価格と `version` を取り直し、同じ `onPriceMessage` に通すと、取りこぼしと順番の入れ替わりを 1 つの仕組みで扱えます。

## 6. 直ったことを確かめる

競合状態は、ふつうの手動テストではまず再現しません。
同じロットに同じ金額の入札を、別々の接続から同時に投げて確かめます。

```js
// テスト用 DB で実行する。ロット 1 は現在価格 10,000 円、上げ幅 500 円、最高入札者あり、受付中にしておく
import mysql from 'mysql2/promise'

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: 'auction_test',
  connectionLimit: 50,
})

const sql = `UPDATE lots
                SET current_price = ?, leader_user_id = ?, version = version + 1
              WHERE id = ? AND status = 'open' AND ends_at > NOW(3)
                AND ? >= current_price + IF(leader_user_id IS NULL, 0, min_increment)`

const affected = await Promise.all(
  Array.from({ length: 50 }, (_, i) =>
    pool.execute(sql, [10500, 1000 + i, 1, 10500]).then(([result]) => result.affectedRows),
  ),
)
console.log('受け付けた数:', affected.reduce((a, b) => a + b, 0)) // 1 になる
await pool.end()
```

素直な実装（読んでから書く）に同じ負荷をかけると、受け付けた数が 2 以上になることがあり、直す前後の違いを数字で示せます。

本番のデータに対しては、次の 2 つが 0 件であることを定期的に確かめると、もし別の入り口から壊れた書き込みが入っても気づけます。

```sql
-- 後から受け付けた入札のほうが安い（または同額の）組み合わせ
SELECT later.lot_id, later.id, later.amount
  FROM bids AS later
  JOIN bids AS earlier
    ON earlier.lot_id = later.lot_id
   AND earlier.id < later.id
   AND earlier.amount >= later.amount;

-- ロットの現在価格と、入札の最高額が食い違っている
SELECT l.id, l.current_price, b.max_amount
  FROM lots AS l
  JOIN (SELECT lot_id, MAX(amount) AS max_amount FROM bids GROUP BY lot_id) AS b
    ON b.lot_id = l.id
 WHERE l.current_price <> b.max_amount;
```

1 つ目が成り立つのは、同じロットへの `INSERT` がロットの行のロックを持ったまま 1 件ずつ行われ、`id` が受け付けた順に増えるからです。

## 7. まとめ

- 「読んで、判定して、書く」をアプリで分けて行うと、その間に別の入札が割り込む。トランザクションで囲むだけでは防げない
- 正しさはアプリのプロセスではなく DB で守る。判定の条件をすべて `UPDATE` の WHERE に入れ、影響行数で受け付けを決める
- 時刻の判定は DB の時計で行い、`NOW()` が文の開始時刻を返すことや、SET が左から評価されることを仕様として押さえておく
- 通知はコミットの後に配り、`version` で順番の入れ替わりと再接続の取りこぼしを吸収する
- 同時に投げるテストと、データの整合性を確かめる SQL で、直ったことを数字で示す
