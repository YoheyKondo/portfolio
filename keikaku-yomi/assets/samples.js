/* 例の計画とクエリ。表・列・数値はすべて架空の通販データ。テストからも require で使う */
(function (root) {
'use strict';

const TREE_BEFORE = `-> Sort: o.created_at DESC  (actual time=812..838 rows=1240 loops=1)
    -> Nested loop inner join  (cost=91204 rows=1188) (actual time=2.1..801 rows=1240 loops=1)
        -> Filter: ((o.shop_id = 17) and (o.status = 'shipped'))  (cost=82102 rows=1188) (actual time=1.9..780 rows=1240 loops=1)
            -> Table scan on o  (cost=82102 rows=812400) (actual time=0.05..640 rows=812400 loops=1)
        -> Index lookup on i using idx_order_id (order_id=o.id)  (cost=3.1 rows=3) (actual time=0.01..0.02 rows=3 loops=1240)`;

const TREE_AFTER = `-> Nested loop inner join  (cost=1650 rows=1240) (actual time=0.09..27.8 rows=1240 loops=1)
    -> Index lookup on o using idx_shop_id_status_created_at (shop_id=17, status='shipped') (reverse)  (cost=434 rows=1240) (actual time=0.06..3.2 rows=1240 loops=1)
    -> Index lookup on i using idx_order_id (order_id=o.id)  (cost=0.75 rows=3) (actual time=0.015..0.019 rows=3 loops=1240)`;

const SQL_ORDERS = `SELECT o.id, o.total, i.sku
FROM orders o
JOIN order_items i ON i.order_id = o.id
WHERE o.shop_id = 17 AND o.status = 'shipped'
ORDER BY o.created_at DESC;`;

const TABLE = `+----+-------------+-------+------------+------+---------------+------+---------+------+--------+----------+----------------------------------------------+
| id | select_type | table | partitions | type | possible_keys | key  | key_len | ref  | rows   | filtered | Extra                                        |
+----+-------------+-------+------------+------+---------------+------+---------+------+--------+----------+----------------------------------------------+
|  1 | SIMPLE      | o     | NULL       | ALL  | NULL          | NULL | NULL    | NULL | 812400 |    33.33 | Using where; Using temporary; Using filesort |
|  1 | SIMPLE      | i     | NULL       | ALL  | NULL          | NULL | NULL    | NULL |  98000 |    10.00 | Using where; Using join buffer (hash join)   |
+----+-------------+-------+------------+------+---------------+------+---------+------+--------+----------+----------------------------------------------+
2 rows in set, 1 warning (0.00 sec)`;

const SQL_TABLE = `SELECT o.shop_id, SUM(i.qty) AS qty
FROM orders o
JOIN order_items i ON i.order_id = o.id
WHERE o.created_at >= '2026-12-01'
GROUP BY o.shop_id
ORDER BY qty DESC;`;

const VERTICAL = `*************************** 1. row ***************************
           id: 1
  select_type: PRIMARY
        table: c
   partitions: NULL
         type: ALL
possible_keys: NULL
          key: NULL
      key_len: NULL
          ref: NULL
         rows: 52000
     filtered: 100.00
        Extra: Using where
*************************** 2. row ***************************
           id: 2
  select_type: DEPENDENT SUBQUERY
        table: o
   partitions: NULL
         type: ALL
possible_keys: NULL
          key: NULL
      key_len: NULL
          ref: NULL
         rows: 812400
     filtered: 10.00
        Extra: Using where
2 rows in set, 2 warnings (0.00 sec)`;

const SQL_VERTICAL = `SELECT c.id, c.name,
  (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order
FROM customers c
WHERE DATE(c.created_at) = '2026-12-01';`;

const JSON1 = `{
  "query_block": {
    "select_id": 1,
    "cost_info": {
      "query_cost": "2120.65"
    },
    "ordering_operation": {
      "using_filesort": true,
      "nested_loop": [
        {
          "table": {
            "table_name": "p",
            "access_type": "ref",
            "possible_keys": ["idx_category_id"],
            "key": "idx_category_id",
            "used_key_parts": ["category_id"],
            "key_length": "4",
            "ref": ["const"],
            "rows_examined_per_scan": 4200,
            "rows_produced_per_join": 1386,
            "filtered": "33.00",
            "cost_info": {"read_cost": "420.00", "eval_cost": "138.60", "prefix_cost": "838.60", "data_read_per_join": "1M"},
            "used_columns": ["id", "name", "category_id", "price"],
            "attached_condition": "(\`shop\`.\`p\`.\`price\` between 1000 and 3000)"
          }
        },
        {
          "table": {
            "table_name": "s",
            "access_type": "eq_ref",
            "possible_keys": ["PRIMARY"],
            "key": "PRIMARY",
            "used_key_parts": ["product_id"],
            "key_length": "4",
            "ref": ["shop.p.id"],
            "rows_examined_per_scan": 1,
            "rows_produced_per_join": 1386,
            "filtered": "100.00",
            "cost_info": {"read_cost": "346.50", "eval_cost": "138.60", "prefix_cost": "1323.70", "data_read_per_join": "21K"},
            "used_columns": ["product_id", "qty"]
          }
        }
      ]
    }
  }
}`;

const SQL_JSON1 = `SELECT p.id, p.name, s.qty
FROM products p
JOIN stocks s ON s.product_id = p.id
WHERE p.category_id = 12 AND p.price BETWEEN 1000 AND 3000
ORDER BY p.price;`;

const SAMPLES = [
  {name: 'EXPLAIN ANALYZE（注文の一覧）', plan: TREE_BEFORE, sql: SQL_ORDERS},
  {name: '表形式（店ごとの集計）', plan: TABLE, sql: SQL_TABLE},
  {name: '\\G の縦並び（相関サブクエリ）', plan: VERTICAL, sql: SQL_VERTICAL},
  {name: 'FORMAT=JSON（商品の絞り込み）', plan: JSON1, sql: SQL_JSON1}
];

const API = {SAMPLES, TREE_BEFORE, TREE_AFTER, SQL_ORDERS, TABLE, SQL_TABLE, VERTICAL, SQL_VERTICAL, JSON1, SQL_JSON1};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.KeikakuSamples = API;
})(typeof window !== 'undefined' ? window : this);
