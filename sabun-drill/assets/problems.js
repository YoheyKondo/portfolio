/* 差分ドリルの問題集（すべてこのサイトのために書いたオリジナルの問題）
   diff は1行ごとに先頭1文字で種類を表す（' ' 変更なし / '-' 消した行 / '+' 足した行）。
   String.raw を使うのは、コード中の \n や \d をそのまま残すため。
   answers.line は差分の行番号（1始まり）。alt はその行の代わりに指摘しても正解にする行。
   match は検査用（その行に含まれるはずの文字列）で、画面には出さない。 */
(function (root) {
'use strict';
const D = String.raw;

const CATS = ['端数処理', '税率・税額', '浮動小数', '日付・暦', 'タイムゾーン', '文字・全角半角', '桁・ゼロ埋め', '型・入力値', 'その他'];

const PROBLEMS = [
{
  id: 'd01', fn: 'invoiceTotal', minutes: 3, guide: 'tax-rounding',
  title: '請求書の税込合計を「1行ずつ計算する形」に書き換えました',
  tags: ['消費税・端数', '軽減税率'],
  file: 'billing/invoiceTotal.js',
  rule: '10%と8%（軽減税率）の商品が混ざる請求書です。社内ルールは「1枚の請求書につき、税率ごとに税抜金額を合計して、税率ごとに1回だけ円未満を切り捨てる」。items の price は税抜単価（円）、rate は 10 か 8 です。',
  diff: D`
 // 請求書1枚分の税込合計
 function invoiceTotal(items) {
-  let subtotal = 0;
-  for (const it of items) subtotal += it.price * it.qty;
-  return Math.floor(subtotal * 1.1);
+  let total = 0;
+  for (const it of items) {
+    // 1行ずつ税込にしてから合計する
+    const line = it.price * it.qty;
+    total += Math.round(line * 1.1);
+  }
+  return total;
 }`,
  answers: [{line: 10, cats: ['端数処理', '税率・税額'], match: 'Math.round(line * 1.1)'}],
  notes: [
    {line: 10, title: '1行ずつ端数処理している', body: '商品の行ごとに税込にして丸めてから合計しています。社内ルールは「税率ごとに1回だけ」です。適格請求書（インボイス）に書く消費税額も、国税庁の説明では1枚の請求書につき税率ごとに1回の端数処理とされ、品目ごとに端数処理して合計するやり方は認められていません。しかも `Math.round` は四捨五入で、ルールの「切り捨て」とも違います。'},
    {line: 10, title: '8%の商品も10%で計算している', body: '`1.1` を固定で掛けているので、軽減税率の商品まで10%になります。元のコードも同じ問題を持っていました。書き換えのついでに直すべき箇所です。'}
  ],
  fixed: D`
function invoiceTotal(items) {
  // 税率ごとに税抜金額を合計する
  const base = {};
  for (const it of items) base[it.rate] = (base[it.rate] || 0) + it.price * it.qty;
  let total = 0;
  for (const rate of Object.keys(base)) {
    // 税率ごとに1回だけ切り捨てる（整数で掛けてから割る）
    total += base[rate] + Math.floor(base[rate] * Number(rate) / 100);
  }
  return total;
}`,
  point: '税率ごとに集計してから、税率ごとに1回だけ丸める。'
},
{
  id: 'd02', fn: 'warekiYear', minutes: 3, guide: 'review-business-logic',
  title: '和暦の年を出す関数を短くしました',
  tags: ['和暦', '元号'],
  file: 'report/wareki.js',
  rule: '帳票に和暦の年を出します。平成以降の日付だけを扱います。社内帳票では1年目を「元年」と書きます（例：令和元年、平成31年）。令和は2019年5月1日から始まりました。',
  diff: D`
 // 帳票に出す和暦の年（平成以降の日付だけ）
 // 社内帳票では1年目を「元年」と書く
 function warekiYear(date) {
   const y = date.getFullYear();
-  const reiwaStart = new Date(2019, 4, 1); // 2019年5月1日
-  if (date >= reiwaStart) return eraLabel('令和', y - 2018);
+  if (y >= 2019) return eraLabel('令和', y - 2018);
   return eraLabel('平成', y - 1988);
 }

 function eraLabel(era, n) {
-  return era + (n === 1 ? '元' : n) + '年';
+  return era + n + '年';
 }`,
  answers: [
    {line: 7, cats: ['日付・暦'], match: 'if (y >= 2019)'},
    {line: 13, cats: ['日付・暦'], match: 'return era + n'}
  ],
  notes: [
    {line: 7, title: '年だけで元号を切り替えている', body: '令和は2019年5月1日からです。年だけで判定すると、2019年1月1日〜4月30日（本当は平成31年）まで「令和」になります。元号の境目は年の途中にあるので、日付で比べる必要があります。'},
    {line: 13, title: '「元年」の表記が消えた', body: '書き換えで `n === 1` の分岐がなくなり、「令和1年」と出ます。帳票のルールが「元年」なら、この分岐は残します。消えた行（12行目）も、差分レビューでは見落としやすい場所です。'}
  ],
  fixed: D`
function warekiYear(date) {
  const y = date.getFullYear();
  const reiwaStart = new Date(2019, 4, 1); // 2019年5月1日
  if (date >= reiwaStart) return eraLabel('令和', y - 2018);
  return eraLabel('平成', y - 1988);
}

function eraLabel(era, n) {
  return era + (n === 1 ? '元' : n) + '年';
}`,
  point: '元号の境目は年の途中。年ではなく日付で比べる。'
},
{
  id: 'd03', fn: 'findCustomers', minutes: 2, guide: 'review-business-logic',
  title: 'CSV の得意先コードを「数値にそろえる」修正',
  tags: ['コード', 'CSV'],
  file: 'import/customers.js',
  rule: 'CSV の1列目は得意先コードです。コードは6桁で、先頭に0がつくもの（001234 など）もあります。得意先マスタは6桁の文字列をキーにしています。',
  diff: D`
 // CSV の得意先コード（6桁・先頭0あり）で、得意先マスタを引く
 // master: { '001234': {...}, ... }
 function findCustomers(csvText, master) {
   return csvText.trim().split('\n').map(function (row) {
     const cols = row.split(',');
-    const code = cols[0].trim();
+    const code = Number(cols[0]); // 数値にそろえる
     return { code: code, customer: master[code] || null };
   });
 }`,
  answers: [{line: 7, cats: ['桁・ゼロ埋め', '型・入力値'], match: 'Number(cols[0])'}],
  notes: [
    {line: 7, title: '数値にすると先頭の0が消える', body: '`Number("001234")` は `1234` になり、マスタのキー `"001234"` と一致しません。先頭が0でないコードだけは見つかるので、テストデータによっては気づけません。コードは「数」ではなく「文字列」として扱い、桁をそろえたいなら `padStart(6, "0")` で埋めます。'}
  ],
  fixed: D`
function findCustomers(csvText, master) {
  return csvText.trim().split('\n').map(function (row) {
    const cols = row.split(',');
    const code = cols[0].trim().padStart(6, '0');
    return { code: code, customer: master[code] || null };
  });
}`,
  point: 'コード類は文字列のまま扱う。先頭の0も値の一部。'
},
{
  id: 'd04', fn: 'slipDate', minutes: 2, guide: 'review-business-logic',
  title: '伝票日付を出す処理を1行にまとめました',
  tags: ['日本時間', 'UTC'],
  file: 'slip/slipDate.js',
  rule: '伝票日付は日本時間（UTC+9）の日付です。サーバーは UTC で動いています。',
  diff: D`
 // 伝票日付（日本時間の日付）を 'YYYY-MM-DD' で返す
 function slipDate(now) {
-  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
-  return jst.toISOString().slice(0, 10);
+  return now.toISOString().slice(0, 10);
 }`,
  answers: [{line: 5, cats: ['タイムゾーン'], alt: [3], match: 'now.toISOString()'}],
  notes: [
    {line: 5, title: 'UTC の日付になっている', body: '`toISOString()` はいつも UTC で表します。日本時間の0:00〜8:59は UTC ではまだ前日なので、その時間帯に作った伝票が前日の日付になります。消された3行目の「9時間進める」処理は、ちゃんと意味がありました。'}
  ],
  fixed: D`
function slipDate(now) {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return jst.toISOString().slice(0, 10);
}`,
  point: 'toISOString は UTC。日本時間の日付が要るなら9時間ずらすか、タイムゾーンを指定する。'
},
{
  id: 'd05', fn: 'priceTable', minutes: 2, guide: 'tax-rounding',
  title: '税込単価の計算を「読みやすく」しました',
  tags: ['消費税・端数', '浮動小数'],
  file: 'catalog/priceTable.js',
  rule: '商品一覧に税込単価を出します。標準税率10%の商品だけです。社内ルールは「円未満切り上げ」。price は税抜単価（円・整数）です。',
  diff: D`
 // 商品一覧に出す税込単価（10%、円未満切り上げ）
 function priceTable(products) {
   return products.map(function (p) {
-    const withTax = Math.ceil(p.price * 110 / 100);
+    const withTax = Math.ceil(p.price * 1.1);
     return { code: p.code, price: withTax };
   });
 }`,
  answers: [{line: 5, cats: ['浮動小数', '端数処理'], match: 'p.price * 1.1'}],
  notes: [
    {line: 5, title: '小数の掛け算で、ちょうどの値が少し大きくなる', body: '`1.1` はコンピューターの中ではぴったり表せません。`100 * 1.1` は `110.00000000000001` になり、切り上げると `111` 円です。税抜100円の商品が111円と表示されます。元のコードのように整数で掛けてから100で割ると、こうしたずれを避けられます。'}
  ],
  fixed: D`
function priceTable(products) {
  return products.map(function (p) {
    const withTax = Math.ceil(p.price * 110 / 100);
    return { code: p.code, price: withTax };
  });
}`,
  point: 'お金は整数で計算する。1.1 のような小数を掛けてから切り上げない。'
},
{
  id: 'd06', fn: 'billingMonth', minutes: 3, guide: 'review-business-logic',
  title: '20日締めの判定をすっきりさせました',
  tags: ['締め日', '年またぎ'],
  file: 'billing/billingMonth.js',
  rule: '20日締めです。20日までの取引はその月分、21日以降の取引は翌月分として請求します。戻り値は請求する年と月（1〜12）です。',
  diff: D`
 // 20日締め：21日以降の取引は翌月分の請求になる
 // 戻り値は { year, month }（month は 1〜12）
 function billingMonth(date) {
   let year = date.getFullYear();
   let month = date.getMonth() + 1;
-  if (date.getDate() > 20) {
-    month += 1;
-    if (month === 13) { month = 1; year += 1; }
-  }
+  // 20日を過ぎたら翌月分
+  if (date.getDate() >= 20) month += 1;
   return { year: year, month: month };
 }`,
  answers: [
    {line: 11, cats: ['日付・暦'], match: '>= 20'},
    {line: 8, cats: ['日付・暦'], match: 'month === 13'}
  ],
  notes: [
    {line: 11, title: '締め日当日が翌月分になっている', body: 'コメントは「20日を過ぎたら」なのに、条件が `>= 20` で、20日ちょうどの取引まで翌月分になります。境目の1日は、差分でいちばん見るべき場所です。'},
    {line: 8, title: '12月の翌月が「13月」になる', body: '年をまたぐ処理（8行目）が消えています。12月21日以降の取引は `{ year: 2026, month: 13 }` のようになります。消えた行が何をしていたかを必ず確かめます。'}
  ],
  fixed: D`
function billingMonth(date) {
  let year = date.getFullYear();
  let month = date.getMonth() + 1;
  if (date.getDate() > 20) {
    month += 1;
    if (month === 13) { month = 1; year += 1; }
  }
  return { year: year, month: month };
}`,
  point: '締め日の境目（当日を含むか）と、12月→1月の年またぎを確かめる。'
},
{
  id: 'd07', fn: 'normalizePostal', minutes: 2, guide: 'review-business-logic',
  title: '郵便番号チェックから「不要そうな処理」を外しました',
  tags: ['全角半角', '入力チェック'],
  file: 'form/postal.js',
  rule: '郵便番号の入力欄です。全角数字や全角のハイフン（１２３－４５６７）で入力されても受け付け、半角7桁にして保存します。',
  diff: D`
 // 郵便番号の入力チェック（全角で入力されても受け付ける）
 function normalizePostal(input) {
-  const s = input.normalize('NFKC').trim();
+  const s = input.trim();
   if (!/^\d{3}-?\d{4}$/.test(s)) return null;
   return s.replace('-', '');
 }`,
  answers: [{line: 4, cats: ['文字・全角半角'], alt: [3], match: 'input.trim()'}],
  notes: [
    {line: 4, title: '全角の入力をはじいてしまう', body: '`normalize("NFKC")` は全角の英数字や記号を半角にそろえる処理でした。外すと、正規表現の `\\d` は半角の数字にしか合わないので「１２３－４５６７」が不正な入力になります。コメントにある仕様を、消えた行が支えていました。'}
  ],
  fixed: D`
function normalizePostal(input) {
  const s = input.normalize('NFKC').trim();
  if (!/^\d{3}-?\d{4}$/.test(s)) return null;
  return s.replace('-', '');
}`,
  point: '消えた行は「なくても動くか」ではなく「何のためにあったか」で見る。'
},
{
  id: 'd08', fn: 'slipNo', minutes: 2, guide: 'review-business-logic', noBug: true,
  title: '伝票番号のゼロ埋めを padStart に置き換えました',
  tags: ['ゼロ埋め', '問題なしの回もある'],
  file: 'slip/slipNo.js',
  rule: '伝票番号は「INV-年-連番」。連番は4桁になるよう左を0で埋めます。10000件目からは5桁のまま出します（番号を切り詰めない）。',
  diff: D`
 // 伝票番号：'INV-' + 年 + '-' + 連番（4桁ゼロ埋め。10000件目からは5桁で出す）
 function slipNo(year, seq) {
-  return 'INV-' + year + '-' + ('0000' + seq).slice(-4);
+  return 'INV-' + year + '-' + String(seq).padStart(4, '0');
 }`,
  answers: [],
  notes: [
    {line: 4, title: 'この変更は承認してよい', body: '`padStart(4, "0")` は足りない分だけ左に0を足し、4桁を超える番号はそのまま返します。元の `slice(-4)` は末尾4桁だけを取るので、10000件目が「0000」、12345件目が「2345」になり、番号が重なっていました。書き換えでルールどおりになっています。'}
  ],
  fixed: '',
  point: '指摘のない差分もある。ルールと照らして正しければ承認する。'
},
{
  id: 'd09', fn: 'taxFromGross', minutes: 2, guide: 'tax-rounding',
  title: 'レシートの消費税額の計算を単純にしました',
  tags: ['消費税', '税込から逆算'],
  file: 'pos/taxFromGross.js',
  rule: 'レジの売上は税込金額で記録しています。レシートに税率ごとの消費税額を出すため、税込金額から税額を求めます。社内ルールは円未満切り捨てです。',
  diff: D`
 // 税込金額から、その税率の消費税額を出す（円未満切り捨て）
 // gross: 税込金額（円・整数）  rate: 10 または 8
 function taxFromGross(gross, rate) {
-  return Math.floor(gross * rate / (100 + rate));
+  // 税率を掛ければ税額になる
+  return Math.floor(gross * rate / 100);
 }`,
  answers: [{line: 6, cats: ['税率・税額'], match: 'gross * rate / 100'}],
  notes: [
    {line: 6, title: '税込金額に税率を掛けている', body: '税率を掛けてよいのは税抜金額です。税込金額から税額を出すときは、10%なら 10/110、8%なら 8/108 を掛けます。税込11,000円の税額は1,000円ですが、この式では1,100円になります。コメントがもっともらしいほど見落としやすい例です。'}
  ],
  fixed: D`
function taxFromGross(gross, rate) {
  return Math.floor(gross * rate / (100 + rate));
}`,
  point: '税込から税額を出すときは 税率/(100+税率) を掛ける。'
},
{
  id: 'd10', fn: 'adjustToBusinessDay', minutes: 3, guide: 'review-business-logic',
  title: '支払日を営業日にずらす処理を書き直しました',
  tags: ['祝日', '営業日'],
  file: 'payment/businessDay.js',
  rule: '支払日が土日・祝日（会社カレンダーの休日）にあたるときは、その前の営業日に支払います。holidays は会社カレンダーの休日の一覧です。',
  diff: D`
 // 支払日が土日・祝日なら前の営業日にずらす
 // holidays: 'YYYY-MM-DD' の配列（会社カレンダー）
 function adjustToBusinessDay(date, holidays) {
   const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
-  while (isOff(d, holidays)) d.setDate(d.getDate() - 1);
+  // 土日は営業日でないので翌日にずらす
+  while (d.getDay() === 0 || d.getDay() === 6) {
+    d.setDate(d.getDate() + 1);
+  }
   return d;
 }

 function isOff(d, holidays) {
   const w = d.getDay();
   return w === 0 || w === 6 || holidays.includes(ymd(d));
 }

 function ymd(d) {
   return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
 }`,
  answers: [
    {line: 7, cats: ['日付・暦'], match: 'd.getDay() === 0 || d.getDay() === 6'},
    {line: 8, cats: ['日付・暦'], match: 'd.getDate() + 1'}
  ],
  notes: [
    {line: 7, title: '祝日を見ていない', body: '土日だけを判定していて、`holidays` を使う `isOff` が呼ばれなくなりました。たとえば2026年は9月21日（敬老の日）・22日（休日）・23日（秋分の日）が続きます。22日（火）が支払日でも、そのまま22日に支払う結果になります。'},
    {line: 8, title: 'ずらす向きが逆', body: 'ルールは「前の営業日」なのに、`+ 1` で翌日へ進めています。コメントも一緒に書き換わっているので、コメントではなく背景のルールと照らします。'}
  ],
  fixed: D`
function adjustToBusinessDay(date, holidays) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  while (isOff(d, holidays)) d.setDate(d.getDate() - 1);
  return d;
}

function isOff(d, holidays) {
  const w = d.getDay();
  return w === 0 || w === 6 || holidays.includes(ymd(d));
}

function ymd(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}`,
  point: '休日の判定は土日だけでなく祝日まで。ずらす向き（前か後か）も確かめる。'
},
{
  id: 'd11', fn: 'sumAmounts', minutes: 2, guide: 'review-business-logic',
  title: '金額の合計をアロー関数で短くしました',
  tags: ['入力値', '型'],
  file: 'form/sumAmounts.js',
  rule: '入力フォームの金額欄（文字列）を合計します。空欄は0円として数えます。金額は半角の整数で入力される前提です。',
  diff: D`
 // 入力フォームの金額欄（文字列）を合計する
 // rows: [{ amount: '1200' }, ...]  空欄は 0 とみなす
 function sumAmounts(rows) {
-  return rows.reduce(function (sum, r) { return sum + (parseInt(r.amount, 10) || 0); }, 0);
+  return rows.reduce((sum, r) => sum + (r.amount || 0), 0);
 }`,
  answers: [{line: 5, cats: ['型・入力値'], match: 'r.amount || 0'}],
  notes: [
    {line: 5, title: '文字列のまま足している', body: 'フォームの値は文字列なので、`0 + "1200"` は数の足し算ではなく文字のつなぎ合わせになり、合計が `"012000800"` のような文字列になります。元のコードの `parseInt` は数に直すために必要でした。なお `parseInt("1,200", 10)` は `1` になるので、カンマ入りの入力を許すなら別の対策も要ります。'}
  ],
  fixed: D`
function sumAmounts(rows) {
  return rows.reduce(function (sum, r) { return sum + (parseInt(r.amount, 10) || 0); }, 0);
}`,
  point: '画面から来る値は文字列。足す前に数へ直す。'
},
{
  id: 'd12', fn: 'isOpen', minutes: 2, guide: 'review-business-logic',
  title: '申込締切の時刻の書き方をそろえました',
  tags: ['締切', 'タイムゾーン'],
  file: 'entry/deadline.js',
  rule: '申込の締切日は、日本時間でその日の終わり（23:59:59）まで受け付けます。',
  diff: D`
 // 申込締切の判定。締切日は日本時間でその日の終わりまで受け付ける
 // deadline: '2026-12-01' のような文字列
 function isOpen(now, deadline) {
-  const end = new Date(deadline + 'T23:59:59.999+09:00');
+  const end = new Date(deadline + 'T23:59:59.999Z');
   return now.getTime() <= end.getTime();
 }`,
  answers: [{line: 5, cats: ['タイムゾーン'], match: "999Z'"}],
  notes: [
    {line: 5, title: '締切が UTC の23:59になっている', body: '末尾の `Z` は UTC を表します。UTC の23:59は日本時間では翌日の8:59なので、締切日の翌朝まで申込を受け付けてしまいます。日本時間で区切るなら `+09:00` を付けます。'}
  ],
  fixed: D`
function isOpen(now, deadline) {
  const end = new Date(deadline + 'T23:59:59.999+09:00');
  return now.getTime() <= end.getTime();
}`,
  point: '時刻の文字列の Z と +09:00 は9時間ちがう。'
},
{
  id: 'd13', fn: 'lineAmount', minutes: 3, guide: 'tax-rounding',
  title: '明細金額の計算を1行にまとめました',
  tags: ['端数処理', '浮動小数'],
  file: 'billing/lineAmount.js',
  rule: '部品の単価は銭（小数第2位）まであります。明細金額は「単価×数量」の円未満を四捨五入します。unitPrice は "1.15" のような文字列です。',
  diff: D`
 // 明細金額 = 単価 × 数量（円未満四捨五入）
 // unitPrice は "1.15" のような小数第2位までの文字列
 function lineAmount(unitPrice, qty) {
-  const sen = Math.round(Number(unitPrice) * 100); // 銭（1/100円）の整数にする
-  return Math.round(sen * qty / 100);
+  return Math.round(Number(unitPrice) * qty);
 }`,
  answers: [{line: 6, cats: ['浮動小数', '端数処理'], match: 'Number(unitPrice) * qty'}],
  notes: [
    {line: 6, title: 'ちょうど0.5円のときに切り捨てられる', body: '単価1.15円×50個は57.5円なので、四捨五入で58円のはずです。ところが小数のまま掛けると `57.49999999999999` になり、57円になります。元のコードは銭の整数にしてから掛けていたので、この誤差が出ませんでした。'}
  ],
  fixed: D`
function lineAmount(unitPrice, qty) {
  const sen = Math.round(Number(unitPrice) * 100); // 銭（1/100円）の整数にする
  return Math.round(sen * qty / 100);
}`,
  point: '小数の単価は、いったん整数（銭）にしてから掛ける。'
},
{
  id: 'd14', fn: 'paymentDate', minutes: 3, guide: 'review-business-logic',
  title: '「翌月末払い」の計算を分かりやすくしました',
  tags: ['月末', '日付'],
  file: 'payment/paymentDate.js',
  rule: '支払日は「締め日の翌月の末日」です。締め日は月末のこともあります。',
  diff: D`
 // 支払日：締め日の翌月末日
 function paymentDate(closing) {
-  return new Date(closing.getFullYear(), closing.getMonth() + 2, 0);
+  const d = new Date(closing.getTime());
+  d.setMonth(d.getMonth() + 1); // 翌月へ
+  d.setDate(lastDayOfMonth(d)); // その月の末日
+  return d;
 }

 function lastDayOfMonth(d) {
   return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
 }`,
  answers: [{line: 5, cats: ['日付・暦'], match: 'd.setMonth(d.getMonth() + 1)'}],
  notes: [
    {line: 5, title: '月末から1か月進めると、月があふれる', body: '1月31日に `setMonth` で1か月足すと「2月31日」になり、Date は3月3日として扱います。そのあと末日にそろえると3月31日です。1月末締めの支払日が、2月末ではなく3月末になってしまいます。月を進めるときは、先に日を1日にするか、元のコードのように「翌々月の0日」を使います。'}
  ],
  fixed: D`
function paymentDate(closing) {
  return new Date(closing.getFullYear(), closing.getMonth() + 2, 0);
}`,
  point: '31日や月末から月を足すと、短い月を飛び越える。'
},
{
  id: 'd15', fn: 'isValidName', minutes: 2, guide: 'review-business-logic',
  title: '氏名の文字数チェックを簡単にしました',
  tags: ['文字数', '異体字'],
  file: 'form/name.js',
  rule: '氏名は1〜20文字までです。画面に見える文字の数で数えます。「𠮷」（つちよし）のような文字の入った氏名も受け付けます。',
  diff: D`
 // 氏名は20文字まで（画面に見える文字の数で数える）
 function isValidName(name) {
-  const len = Array.from(name).length;
+  const len = name.length;
   return len >= 1 && len <= 20;
 }`,
  answers: [{line: 4, cats: ['文字・全角半角'], match: 'name.length'}],
  notes: [
    {line: 4, title: '1文字を2と数える文字がある', body: 'JavaScript の `length` は UTF-16 の単位で数えるので、「𠮷」や絵文字のような文字は1文字で `2` になります。こうした文字を含む氏名は、20文字以内でもはじかれることがあります。`Array.from(name).length` ならコードポイント単位で数えます。結合文字まで厳密に数えるなら `Intl.Segmenter` も使えます。'}
  ],
  fixed: D`
function isValidName(name) {
  const len = Array.from(name).length;
  return len >= 1 && len <= 20;
}`,
  point: 'length は「文字数」ではなく UTF-16 の単位の数。'
},
{
  id: 'd16', fn: 'standardRate', minutes: 2, guide: 'tax-rounding',
  title: '税率の切り替え日の判定を短くしました',
  tags: ['消費税', '日付の文字列'],
  file: 'tax/standardRate.js',
  rule: '過去の取引も扱うシステムです。標準税率は2019年10月1日から10%、それより前は8%として計算します（この問題では軽減税率は考えません）。date は "2019-10-01" のような文字列です。',
  diff: D`
 // 取引日の標準税率（2019年10月1日から10%、それより前は8%）
 // date: 'YYYY-MM-DD' の文字列
 function standardRate(date) {
-  const [y, m, d] = date.split('-').map(Number);
-  return (y * 10000 + m * 100 + d) >= 20191001 ? 10 : 8;
+  return date >= '2019-10-1' ? 10 : 8;
 }`,
  answers: [{line: 6, cats: ['日付・暦', '桁・ゼロ埋め', '税率・税額'], match: "'2019-10-1'"}],
  notes: [
    {line: 6, title: '文字列の比べ方で、10月1日〜9日が8%になる', body: '文字列どうしは先頭から1文字ずつ比べます。`"2019-10-01"` と `"2019-10-1"` では9文字目の `"0"` と `"1"` を比べて前者が小さくなり、10月1日〜9日が「切り替え前」と判定されます。日付を文字列で比べるなら、両方を同じ桁数（ゼロ埋め）にそろえる必要があります。'}
  ],
  fixed: D`
function standardRate(date) {
  return date >= '2019-10-01' ? 10 : 8;
}`,
  point: '日付の文字列を比べるなら、桁数をそろえる。'
},
{
  id: 'd17', fn: 'fiscalYear', minutes: 2, guide: 'review-business-logic',
  title: '会計年度の判定をシンプルにしました',
  tags: ['年度', '月の番号'],
  file: 'report/fiscalYear.js',
  rule: '会計年度は4月始まりです。2026年4月1日〜2027年3月31日が2026年度です。',
  diff: D`
 // 会計年度（4月始まり）。2027年3月31日は2026年度
 function fiscalYear(date) {
   const y = date.getFullYear();
-  return date.getMonth() + 1 >= 4 ? y : y - 1;
+  return date.getMonth() >= 4 ? y : y - 1;
 }`,
  answers: [{line: 5, cats: ['日付・暦'], match: 'date.getMonth() >= 4'}],
  notes: [
    {line: 5, title: '4月が前の年度になる', body: '`getMonth()` は0始まりで、4月は `3` です。`+ 1` を消したので、4月の日付が前の年度に入ります。月の番号が0始まりか1始まりかは、差分の中だけでは分かりにくいところです。'}
  ],
  fixed: D`
function fiscalYear(date) {
  const y = date.getFullYear();
  return date.getMonth() + 1 >= 4 ? y : y - 1;
}`,
  point: 'Date の月は0始まり。4月は 3。'
},
{
  id: 'd18', fn: 'sortByNo', minutes: 2, guide: 'review-business-logic',
  title: '並べ替えをアロー関数で書き直しました',
  tags: ['並べ替え', '比較関数'],
  file: 'catalog/sortByNo.js',
  rule: '商品一覧を商品番号（数値）の小さい順に並べます。',
  diff: D`
 // 商品一覧を商品番号（数値）の小さい順に並べる
 function sortByNo(items) {
-  return items.slice().sort(function (a, b) { return a.no - b.no; });
+  return items.slice().sort((a, b) => a.no > b.no);
 }`,
  answers: [{line: 4, cats: ['その他', '型・入力値'], match: 'a.no > b.no'}],
  notes: [
    {line: 4, title: '比較関数が true / false を返している', body: '`sort` の比較関数は「負の数・0・正の数」を返す約束です。`a.no > b.no` は `true`（1）か `false`（0）しか返さず、「前に来る」を表せないので、並び順が正しくなりません。どう並ぶかは保証されておらず、ブラウザ（JavaScript エンジン）によって結果が変わることもあります。たとえば番号 10, 9, 100, 2 の配列は、Chrome などでは並べ替えられずにそのままの順で返ることがあります。'}
  ],
  fixed: D`
function sortByNo(items) {
  return items.slice().sort((a, b) => a.no - b.no);
}`,
  point: 'sort の比較関数は 負・0・正 を返す。'
},
{
  id: 'd19', fn: 'jstDate', minutes: 3, guide: 'review-business-logic', noBug: true,
  title: '日本時間の日付の出し方を Intl に置き換えました',
  tags: ['日本時間', '問題なしの回もある'],
  file: 'util/jstDate.js',
  rule: '日本時間の日付を "YYYY-MM-DD" で返します。サーバーのタイムゾーン設定に左右されないことが条件です。',
  diff: D`
 // 日本時間の日付を 'YYYY-MM-DD' で返す（サーバーのタイムゾーンに左右されないように）
 function jstDate(now) {
-  const t = new Date(now.getTime() + 9 * 60 * 60 * 1000);
-  return t.toISOString().slice(0, 10);
+  const parts = new Intl.DateTimeFormat('en-US', {
+    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit'
+  }).formatToParts(now);
+  const get = (type) => parts.find((p) => p.type === type).value;
+  return get('year') + '-' + get('month') + '-' + get('day');
 }`,
  answers: [],
  notes: [
    {line: 5, title: 'この変更は承認してよい', body: 'タイムゾーンに `Asia/Tokyo` を指定して年・月・日を取り出しているので、サーバーがどのタイムゾーンでも日本時間の日付になります。`formatToParts` で部品ごとに取り出しているので、区切り文字の違いにも左右されません。元の「9時間進めて UTC で読む」書き方も、現在の日付なら同じ結果です。'}
  ],
  fixed: '',
  point: '書き方が変わっただけの差分は、結果が同じかを確かめて承認する。'
},
{
  id: 'd20', fn: 'renewalDate', minutes: 2, guide: 'review-business-logic',
  title: '契約の更新日を setFullYear で出すようにしました',
  tags: ['うるう年', '応当日'],
  file: 'contract/renewal.js',
  rule: '契約の更新日は、開始日の1年後の同じ日です。その日がない場合（2月29日開始など）は、その月の末日にします。',
  diff: D`
 // 契約の更新日：開始日の1年後の同じ日。その日がない月は月末にする
 function renewalDate(start) {
-  const y = start.getFullYear() + 1, m = start.getMonth();
-  const last = new Date(y, m + 1, 0).getDate();
-  return new Date(y, m, Math.min(start.getDate(), last));
+  const d = new Date(start.getTime());
+  d.setFullYear(d.getFullYear() + 1);
+  return d;
 }`,
  answers: [{line: 7, cats: ['日付・暦'], match: 'setFullYear'}],
  notes: [
    {line: 7, title: '2月29日開始が3月1日になる', body: 'うるう年の2月29日に1年足すと、翌年に2月29日がないので Date は3月1日にします。ルールは「その月の末日」なので2月28日のはずです。元のコードは月末に合わせる処理を持っていました。'}
  ],
  fixed: D`
function renewalDate(start) {
  const y = start.getFullYear() + 1, m = start.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(start.getDate(), last));
}`,
  point: 'うるう日・月末の「その日がない」場合を確かめる。'
}
];

/* diff の文字列を行の配列にする。t は ' ' '-' '+' のどれか */
function parseDiff(src) {
  const rows = src.replace(/^\n/, '').split('\n');
  return rows.map(function (r) {
    const t = r.charAt(0);
    if (t === '-' || t === '+') return {t: t, code: r.slice(1)};
    return {t: ' ', code: r.slice(1)};
  });
}

PROBLEMS.forEach(function (p, i) {
  p.no = i + 1;
  p.lines = parseDiff(p.diff);
  p.fixedCode = p.fixed ? p.fixed.replace(/^\n/, '') : '';
});

const api = {CATS: CATS, PROBLEMS: PROBLEMS, parseDiff: parseDiff};
root.SabunProblems = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
