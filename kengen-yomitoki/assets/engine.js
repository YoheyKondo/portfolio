/* 権限ヨミトキ：IAM ポリシー（JSON）の読み取り・読み下し・注意書き・簡易判定
   すべてブラウザの中で動き、外部へは何も送らない。Node からも require して試せる。 */
(function (root) {
'use strict';

const MAX_CHARS = 200000;   // これより長い入力は読まない（端末が固まらないように）
const MAX_DEPTH = 64;       // JSON の入れ子の深さの上限
const MAX_DUPES = 50;       // 重複キーは最初のこの件数だけ位置つきで知らせる

const hasOwn = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const dict = entries => { const o = Object.create(null); for (const [k, v] of entries) o[k] = v; return o; };

/* ---------- JSON の読み取り（位置つきのエラー、重複キーの検出、__proto__ も安全に） ---------- */
function lineCol(text, pos) {
  let line = 1, col = 1;
  for (let i = 0; i < pos && i < text.length; i++) { if (text[i] === '\n') { line++; col = 1; } else col++; }
  return {line, col};
}
class JsonError extends Error { constructor(msg, pos) { super(msg); this.pos = pos; } }

function parseJSON(text) {
  let i = 0;
  const dupes = [];
  let dupeCount = 0;
  const n = text.length;
  const ws = () => { while (i < n && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')) i++; };
  const sepFail = close => { if (text[i] === '/') fail('JSON にはコメント（// や /* */）を書けません'); fail(i >= n ? '途中で終わっています（' + close + ' が足りません）' : '要素のあいだにカンマ（,）がありません'); };
  const fail = (msg, at) => { throw new JsonError(msg, at == null ? i : at); };
  function str() {
    const start = i; i++;
    let out = '';
    for (;;) {
      if (i >= n) fail('文字列が閉じていません（" が足りません）', start);
      const c = text[i];
      if (c === '"') { i++; return out; }
      if (c === '\\') {
        const e = text[i + 1];
        const map = {'"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t'};
        if (e === 'u') {
          const h = text.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(h)) fail('\\u のあとは16進数4桁が必要です');
          out += String.fromCharCode(parseInt(h, 16)); i += 6; continue;
        }
        if (!hasOwn(map, e)) fail('使えないエスケープ（\\' + (e || '') + '）があります');
        out += map[e]; i += 2; continue;
      }
      if (c < ' ') fail(c === '\n' ? '文字列の途中で改行しています（" の閉じ忘れかもしれません）' : '文字列に制御文字が入っています');
      out += c; i++;
    }
  }
  function num() {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 64));
    if (!m) fail('数値の書き方が正しくありません');
    i += m[0].length; return Number(m[0]);
  }
  function lit(word, val) { if (text.startsWith(word, i)) { i += word.length; return val; } fail('読めない文字があります'); }
  function failEnd() { fail('途中で終わっています（} や ] が足りないかもしれません）'); }
  function value(depth, path) {
    if (depth > MAX_DEPTH) fail('入れ子が深すぎます');
    ws();
    if (i >= n) failEnd();
    const c = text[i];
    if (c === '{') return obj(depth, path);
    if (c === '[') return arr(depth, path);
    if (c === '"') return str();
    if (c === '-' || (c >= '0' && c <= '9')) return num();
    if (c === 't') return lit('true', true);
    if (c === 'f') return lit('false', false);
    if (c === 'n') return lit('null', null);
    if (c === "'") fail('文字列は " （ダブルクォート）で囲みます。\' は使えません');
    if (c === '/') fail('JSON にはコメント（// や /* */）を書けません');
    if (c === '}' || c === ']') fail('ここで閉じかっこが来ています。直前のカンマが余分かもしれません');
    fail('読めない文字「' + c + '」があります');
  }
  function obj(depth, path) {
    const o = Object.create(null); i++; ws();
    if (text[i] === '}') { i++; return o; }
    for (;;) {
      ws();
      // 入力の終わりを先に見る。text[i] が undefined のまま下へ進むと、キーの書き方の案内になってしまう
      if (i >= n) failEnd();
      if (text[i] === '}') fail('最後の要素のあとに余分なカンマがあります');
      if (text[i] !== '"') fail(text[i] === "'" ? 'キーは " （ダブルクォート）で囲みます' : 'キーは " で囲んだ文字列で書きます');
      const kpos = i;
      const k = str(); ws();
      if (i >= n) failEnd();
      if (text[i] !== ':') fail('キーのあとに : がありません');
      i++;
      const v = value(depth + 1, path.concat(k));
      if (hasOwn(o, k) && dupeCount++ < MAX_DUPES) dupes.push({path: path.concat(k).join(' › '), key: k, pos: kpos});
      o[k] = v; ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === '}') { i++; return o; }
      sepFail('}');
    }
  }
  function arr(depth, path) {
    const a = []; i++; ws();
    if (text[i] === ']') { i++; return a; }
    for (;;) {
      ws();
      if (text[i] === ']') fail('最後の要素のあとに余分なカンマがあります');
      a.push(value(depth + 1, path.concat('[' + a.length + ']'))); ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === ']') { i++; return a; }
      sepFail(']');
    }
  }
  try {
    const v = value(0, []); ws();
    if (i < n) fail('JSON のあとに余分な文字があります');
    // 行番号は最後に一度だけ、前から順に数える（重複ごとに先頭から数え直さない）
    dupes.sort((a, b) => a.pos - b.pos);
    let line = 1, at = 0;
    for (const d of dupes) { for (; at < d.pos; at++) if (text.charCodeAt(at) === 10) line++; d.line = line; delete d.pos; }
    return {ok: true, value: v, dupes, dupeCount};
  } catch (e) {
    if (!(e instanceof JsonError)) return {ok: false, error: {msg: '読み取れませんでした', line: 0, col: 0}};
    const lc = lineCol(text, e.pos);
    return {ok: false, error: {msg: e.message, line: lc.line, col: lc.col}};
  }
}

/* ---------- ワイルドカード ---------- */
/* * は何文字でも、? は1文字。全体一致。
   正規表現は使わない（* が多いと後戻りで端末が固まるため）。パターンを * で区切った断片を、
   先頭は前に、最後は後ろに固定し、間の断片は左から順にいちばん近い位置で探す。
   読む位置は前にしか進まないので、時間は値の長さにほぼ比例する。 */
function pieceAt(piece, value, at) {
  for (let k = 0; k < piece.length; k++) { const c = piece[k]; if (c !== '?' && c !== value[at + k]) return false; }
  return true;
}
/* value の from から end（含まない）までの間で、piece がいちばん左に当たる位置 */
function findPiece(piece, value, from, end) {
  if (piece.indexOf('?') < 0) { const at = value.indexOf(piece, from); return at >= 0 && at + piece.length <= end ? at : -1; }
  for (let at = from; at + piece.length <= end; at++) if (pieceAt(piece, value, at)) return at;
  return -1;
}
function glob(pattern, value, ci) {
  pattern = String(pattern); value = String(value);
  if (ci) { pattern = pattern.toLowerCase(); value = value.toLowerCase(); }
  const parts = pattern.split('*');
  if (parts.length === 1) return pattern.length === value.length && pieceAt(pattern, value, 0);
  const head = parts[0], tail = parts[parts.length - 1];
  if (head.length + tail.length > value.length) return false;
  if (!pieceAt(head, value, 0) || !pieceAt(tail, value, value.length - tail.length)) return false;
  let pos = head.length;
  const end = value.length - tail.length;
  for (let k = 1; k < parts.length - 1; k++) {
    const piece = parts[k];
    if (!piece) continue;
    const at = findPiece(piece, value, pos, end);
    if (at < 0) return false;
    pos = at + piece.length;
  }
  return true;
}
/* 操作名：大文字小文字を区別しない */
const actionMatch = (pattern, action) => pattern === '*' || glob(pattern, action, true);
/* リソースの ARN：ARN 全体を1つのパターンとして照合する（* は : や / もまたぐ。大文字小文字は区別） */
const resourceMatch = (pattern, arn) => pattern === '*' || glob(pattern, arn, false);
/* 条件の ArnLike など：6つの区切りをそれぞれ照合 */
function arnParts(s) { const p = s.split(':'); return p.length <= 6 ? p : p.slice(0, 5).concat(p.slice(5).join(':')); }
function arnCondMatch(pattern, value) {
  const a = arnParts(pattern), b = arnParts(value);
  if (a.length !== 6 || b.length !== 6) return glob(pattern, value, false);
  return a.every((p, k) => glob(p, b[k], false));
}

/* ---------- サービス名と操作の言い換え ---------- */
const SVC = dict([
  ['s3', 'ファイル保管（S3）'], ['ec2', '仮想サーバー（EC2）'], ['iam', '権限（IAM）'], ['sts', '一時的な認証情報（STS）'],
  ['lambda', '関数（Lambda）'], ['logs', 'ログ（CloudWatch Logs）'], ['cloudwatch', '監視（CloudWatch）'],
  ['dynamodb', '表データ（DynamoDB）'], ['rds', 'データベース（RDS）'], ['ecs', 'コンテナ（ECS）'], ['ecr', 'コンテナイメージ（ECR）'],
  ['eks', 'Kubernetes（EKS）'], ['kms', '暗号鍵（KMS）'], ['secretsmanager', '秘密情報（Secrets Manager）'],
  ['ssm', 'サーバー管理・パラメーター（Systems Manager）'], ['sqs', 'キュー（SQS）'], ['sns', '通知（SNS）'],
  ['events', 'イベント（EventBridge）'], ['scheduler', '定期実行（EventBridge Scheduler）'], ['states', 'ワークフロー（Step Functions）'],
  ['cloudformation', '構成管理（CloudFormation）'], ['cloudfront', '配信（CloudFront）'], ['route53', 'DNS（Route 53）'],
  ['apigateway', 'API（API Gateway）'], ['kinesis', 'ストリーム（Kinesis）'], ['firehose', '転送（Data Firehose）'],
  ['glue', 'データ連携（Glue）'], ['athena', 'クエリ（Athena）'], ['organizations', '組織管理（Organizations）'],
  ['cloudtrail', '操作記録（CloudTrail）'], ['config', '構成記録（Config）'], ['guardduty', '脅威検出（GuardDuty）'],
  ['elasticloadbalancing', 'ロードバランサー（ELB）'], ['autoscaling', '自動スケーリング'], ['codebuild', 'ビルド（CodeBuild）'],
  ['codepipeline', 'パイプライン（CodePipeline）'], ['codecommit', 'リポジトリ（CodeCommit）'], ['ses', 'メール送信（SES）'],
  ['acm', '証明書（ACM）'], ['wafv2', 'WAF'], ['cognito-idp', 'ユーザー認証（Cognito）'], ['bedrock', '生成AI（Bedrock）'],
  ['elasticache', 'キャッシュ（ElastiCache）'], ['backup', 'バックアップ（AWS Backup）'], ['ebs', 'ブロックストレージ（EBS）'],
  ['access-analyzer', 'アクセス分析（IAM Access Analyzer）'], ['tag', 'タグ']
]);
function svcName(svc, plain) {
  if (svc === '*') return 'すべてのサービス';
  const low = svc.toLowerCase();
  return plain && hasOwn(SVC, low) ? SVC[low] : svc;
}
const VERBS = [
  ['read', /^(Get|List|Describe|Head|Read|Search|Query|Scan|BatchGet|View|Lookup|Select|Check|Download|Retrieve|Test|Validate|Simulate|Generate|Estimate|Preview)/],
  ['pass', /^Pass/],
  ['delete', /^(Delete|Remove|Terminate|Detach|Deregister|Disable|Revoke|Untag|Purge|Disassociate|Destroy|Cancel|Schedule[A-Z]?\w*Deletion|Stop|Reject|Leave|Abort|BatchDelete)/],
  ['exec', /^(Run|Start|Invoke|Execute|Send|Publish|Assume|Decrypt|Encrypt|Sign|Reboot|Restart|Connect|Consume|Receive|Poll|Submit|Trigger|Unlock|Login)/],
  ['write', /^/]
];
const VERB_JA = {read: '読む・一覧する', pass: 'ほかのサービスに渡す', delete: '削除・停止する', exec: '起動・実行する', write: '作成・変更する', all: 'すべての操作をする', some: 'パターンに当たる操作をする'};
function verbOf(name) {
  if (name === '*' || name === '') return 'all';
  const head = name.split(/[*?]/)[0];
  if (!head) return 'some';
  for (const [k, re] of VERBS) if (re.test(head)) return k;
  return 'write';
}
function splitAction(a) {
  if (a === '*') return {svc: '*', name: '*'};
  const k = a.indexOf(':');
  return k < 0 ? {svc: '', name: a} : {svc: a.slice(0, k), name: a.slice(k + 1)};
}
function describeAction(a, plain) {
  const {svc, name} = splitAction(a);
  if (a === '*') return 'すべてのサービスのすべての操作';
  if (!svc) return '「' + a + '」（サービス名:操作名 の形ではありません）';
  const s = svcName(svc, plain);
  if (name === '*') return s + ' のすべての操作';
  if (/[*?]/.test(name)) {
    const head = name.split(/[*?]/)[0];
    const v = verbOf(name);
    if (head && /^[\w-]+\*$/.test(name)) return s + ' の「' + head + '」で始まる操作すべて（' + VERB_JA[v] + '）';
    return s + ' の操作のうち「' + name + '」に当たるものすべて';
  }
  return s + ' を' + VERB_JA[verbOf(name)] + '（' + name + '）';
}
function describeResource(r) {
  if (r === '*') return 'すべてのリソース';
  const p = arnParts(r);
  if (p.length === 6 && p[0] === 'arn') {
    const bits = [];
    bits.push(p[2] || '?');
    bits.push(p[3] ? (p[3] === '*' ? 'すべてのリージョン' : 'リージョン ' + p[3]) : 'リージョン指定なし');
    bits.push(p[4] ? (p[4] === '*' ? 'すべてのアカウント' : 'アカウント ' + p[4]) : 'アカウント指定なし');
    const wild = /[*?]/.test(p[5]) ? '（* や ? を含むため複数に当たります）' : '';
    return '「' + p[5] + '」 — ' + bits.join('・') + wild;
  }
  return '「' + r + '」' + (/[*?]/.test(r) ? '（* や ? を含むため複数に当たります）' : '');
}

/* ---------- 条件演算子 ---------- */
const OPS = dict([
  ['StringEquals', {t: 'str', neg: false}], ['StringNotEquals', {t: 'str', neg: true}],
  ['StringEqualsIgnoreCase', {t: 'stri', neg: false}], ['StringNotEqualsIgnoreCase', {t: 'stri', neg: true}],
  ['StringLike', {t: 'like', neg: false}], ['StringNotLike', {t: 'like', neg: true}],
  ['NumericEquals', {t: 'num', cmp: 'eq', neg: false}], ['NumericNotEquals', {t: 'num', cmp: 'eq', neg: true}],
  ['NumericLessThan', {t: 'num', cmp: 'lt', neg: false}], ['NumericLessThanEquals', {t: 'num', cmp: 'le', neg: false}],
  ['NumericGreaterThan', {t: 'num', cmp: 'gt', neg: false}], ['NumericGreaterThanEquals', {t: 'num', cmp: 'ge', neg: false}],
  ['DateEquals', {t: 'date', cmp: 'eq', neg: false}], ['DateNotEquals', {t: 'date', cmp: 'eq', neg: true}],
  ['DateLessThan', {t: 'date', cmp: 'lt', neg: false}], ['DateLessThanEquals', {t: 'date', cmp: 'le', neg: false}],
  ['DateGreaterThan', {t: 'date', cmp: 'gt', neg: false}], ['DateGreaterThanEquals', {t: 'date', cmp: 'ge', neg: false}],
  ['Bool', {t: 'bool', neg: false}], ['BinaryEquals', {t: 'bin', neg: false}],
  ['IpAddress', {t: 'ip', neg: false}], ['NotIpAddress', {t: 'ip', neg: true}],
  ['ArnEquals', {t: 'arn', neg: false}], ['ArnLike', {t: 'arn', neg: false}],
  ['ArnNotEquals', {t: 'arn', neg: true}], ['ArnNotLike', {t: 'arn', neg: true}],
  ['Null', {t: 'null', neg: false}]
]);
const CMP_JA = {eq: 'と等しい', lt: 'より小さい（前）', le: '以下（以前）', gt: 'より大きい（後）', ge: '以上（以後）'};
/* "ForAnyValue:StringLikeIfExists" → {set, base, ifExists, def} */
function parseOp(op) {
  let set = null, rest = op;
  const m = /^(ForAnyValue|ForAllValues):(.*)$/.exec(op);
  if (m) { set = m[1]; rest = m[2]; }
  let ifExists = false;
  if (rest !== 'Null' && /IfExists$/.test(rest) && rest.length > 8) { ifExists = true; rest = rest.slice(0, -8); }
  const def = hasOwn(OPS, rest) ? OPS[rest] : null;
  return {op, set, base: rest, ifExists, def};
}
const SINGLE_KEYS = new Set(['aws:requestedregion', 'aws:sourceip', 'aws:principalarn', 'aws:securetransport', 'aws:currenttime', 'aws:epochtime',
  'aws:multifactorauthpresent', 'aws:principalaccount', 'aws:principalorgid', 'aws:sourcevpc', 'aws:sourcevpce', 'aws:username', 'aws:userid',
  'aws:sourcearn', 'aws:sourceaccount', 'iam:passedtoservice', 'aws:principaltype', 'aws:viaawsservice', 'aws:calledviafirst', 'aws:calledvialast']);

const valList = v => (Array.isArray(v) ? v : [v]).filter(x => x !== null && typeof x !== 'object').map(String);

function describeCondition(cond) {
  const out = [];
  if (!isObj(cond)) return ['（Condition の書き方が正しくないため読めません）'];
  for (const op of Object.keys(cond)) {
    const p = parseOp(op);
    const body = cond[op];
    if (!isObj(body)) { out.push(op + '：（キーと値の組で書かれていません）'); continue; }
    for (const key of Object.keys(body)) {
      const vals = valList(body[key]);
      const q = vals.map(v => '「' + v + '」').join('');
      let s;
      const d = p.def;
      if (!d) s = key + ' に「' + op + '」の条件（このツールが知らない演算子です）';
      else if (d.t === 'null') s = vals[0] === 'true' ? key + ' がリクエストに無い' : key + ' がリクエストにある';
      else if (d.t === 'bool') s = key + ' が ' + vals.join(' / ');
      else if (d.t === 'num' || d.t === 'date') s = key + ' が ' + q + (d.neg ? 'と等しくない' : CMP_JA[d.cmp]);
      else if (d.t === 'ip') s = key + ' が ' + q + (d.neg ? 'のどの範囲にも入らない' : 'のどれかの範囲に入る');
      else {
        const how = d.t === 'stri' ? '（大文字小文字を区別しない）' : d.t === 'like' ? '（* ? のパターン）' : d.t === 'arn' ? '（ARN として照合）' : d.t === 'bin' ? '（バイナリ）' : '（大文字小文字を区別）';
        s = key + ' が ' + q + (vals.length > 1 ? (d.neg ? 'のどれとも一致しない' : 'のどれかと一致する') : (d.neg ? 'と一致しない' : 'と一致する')) + how;
      }
      if (p.set === 'ForAnyValue') s += '（リクエストの値のどれか1つでも）';
      if (p.set === 'ForAllValues') s += '（リクエストの値がすべて。キーが無いときも満たしたことになる）';
      if (p.ifExists) s += '（キーが無いときは満たしたものとみなす）';
      out.push(s);
    }
  }
  return out.length ? out : ['なし'];
}

/* ---------- 文（Statement）の整理 ---------- */
const KNOWN_TOP = new Set(['Version', 'Id', 'Statement']);
const KNOWN_ST = new Set(['Sid', 'Effect', 'Principal', 'NotPrincipal', 'Action', 'NotAction', 'Resource', 'NotResource', 'Condition']);
function strList(v, issues, where) {
  if (v === undefined) return null;
  const a = Array.isArray(v) ? v : [v];
  const out = [];
  a.forEach(x => { if (typeof x === 'string') out.push(x); else issues.push(where + ' に文字列でない値があります（無視しました）'); });
  return out;
}
function principalInfo(p) {
  if (p === undefined) return null;
  if (p === '*') return {any: true, text: '誰でも（匿名を含む）'};
  if (!isObj(p)) return {any: false, text: '（Principal の書き方が読めません）'};
  const parts = [];
  let any = false;
  for (const k of Object.keys(p)) {
    const vs = valList(p[k]);
    if (k === 'AWS' && vs.includes('*')) any = true;
    const label = k === 'AWS' ? 'AWS のアカウント・ユーザー・ロール' : k === 'Service' ? 'サービス' : k === 'Federated' ? '外部の ID プロバイダー' : k === 'CanonicalUser' ? '正規ユーザー ID' : k;
    parts.push(label + '：' + vs.map(v => v === '*' ? '*（誰でも）' : v).join('、'));
  }
  return {any, text: parts.join(' ／ ') || '（空）'};
}

function normStatement(s, idx) {
  const issues = [];
  if (!isObj(s)) return {idx, sid: '文' + (idx + 1), bad: true, issues: ['この文はオブジェクト（{ }）ではないため読めません']};
  for (const k of Object.keys(s)) if (!KNOWN_ST.has(k)) {
    const near = [...KNOWN_ST].find(x => x.toLowerCase() === k.toLowerCase());
    issues.push(near ? '「' + k + '」は「' + near + '」の書き間違いかもしれません（大文字小文字）。このツールは読み飛ばしました' : '知らない要素「' + k + '」があります（読み飛ばしました）');
  }
  const sid = typeof s.Sid === 'string' && s.Sid !== '' ? s.Sid : '文' + (idx + 1);
  const effRaw = s.Effect;
  const effect = effRaw === 'Allow' ? 'Allow' : effRaw === 'Deny' ? 'Deny' : null;
  if (!effect) issues.push(effRaw === undefined ? 'Effect がありません（Allow か Deny）' : 'Effect は「Allow」か「Deny」と書きます（「' + String(effRaw) + '」は読めません）');
  const action = strList(s.Action, issues, 'Action');
  const notAction = strList(s.NotAction, issues, 'NotAction');
  const resource = strList(s.Resource, issues, 'Resource');
  const notResource = strList(s.NotResource, issues, 'NotResource');
  if (action && notAction) issues.push('Action と NotAction が両方あります（どちらか一方にします）');
  if (!action && !notAction) issues.push('Action も NotAction もありません');
  if (resource && notResource) issues.push('Resource と NotResource が両方あります（どちらか一方にします）');
  // 信頼ポリシーなど Principal のある文では Resource を書かないことがあるため、そのときは知らせない
  if (!resource && !notResource && s.Principal === undefined && s.NotPrincipal === undefined) issues.push('Resource / NotResource がありません（対象のリソースを書きます。すべてなら "Resource": "*"）');
  (action || []).concat(notAction || []).forEach(a => { if (a !== '*' && a.indexOf(':') < 0) issues.push('「' + a + '」は「サービス名:操作名」の形になっていません'); });
  const principal = principalInfo(s.Principal);
  const notPrincipal = principalInfo(s.NotPrincipal);
  const condition = s.Condition === undefined ? null : s.Condition;
  if (condition !== null && !isObj(condition)) issues.push('Condition は { 演算子: { キー: 値 } } の形で書きます');
  const conds = [];
  if (isObj(condition)) for (const op of Object.keys(condition)) {
    const p = parseOp(op);
    const body = condition[op];
    if (!isObj(body)) { issues.push('Condition の「' + op + '」の中身が { キー: 値 } になっていません'); continue; }
    for (const key of Object.keys(body)) conds.push({op, p, key, values: valList(body[key])});
  }
  return {idx, sid, hasSid: typeof s.Sid === 'string' && s.Sid !== '', effect, action, notAction, resource, notResource, principal, notPrincipal, condition, conds, issues, bad: false};
}

/* ---------- 注意書きのルール ---------- */
const SENSITIVE = [
  'iam:CreateAccessKey', 'iam:CreateLoginProfile', 'iam:UpdateLoginProfile', 'iam:AttachUserPolicy', 'iam:AttachRolePolicy', 'iam:AttachGroupPolicy',
  'iam:PutUserPolicy', 'iam:PutRolePolicy', 'iam:PutGroupPolicy', 'iam:CreatePolicyVersion', 'iam:SetDefaultPolicyVersion', 'iam:UpdateAssumeRolePolicy',
  'iam:AddUserToGroup', 'iam:CreateUser', 'iam:CreateRole', 'iam:DeleteRolePermissionsBoundary', 'iam:DeleteUserPermissionsBoundary',
  'sts:AssumeRole', 'kms:Decrypt', 'kms:PutKeyPolicy', 'kms:CreateGrant', 'kms:ScheduleKeyDeletion', 'secretsmanager:GetSecretValue',
  'ssm:GetParameter', 'ssm:GetParameters', 'ssm:GetParametersByPath', 'ssm:SendCommand', 's3:PutBucketPolicy', 's3:DeleteBucketPolicy',
  's3:PutBucketAcl', 's3:PutObjectAcl', 's3:PutBucketPublicAccessBlock', 'lambda:AddPermission', 'lambda:UpdateFunctionCode',
  'ec2:AuthorizeSecurityGroupIngress', 'cloudtrail:StopLogging', 'cloudtrail:DeleteTrail', 'cloudtrail:UpdateTrail', 'organizations:LeaveOrganization',
  'logs:DeleteLogGroup', 'guardduty:DeleteDetector'
];
const ESCALATE = new Set(SENSITIVE.filter(a => a.startsWith('iam:')).map(a => a.toLowerCase()));
const HIGH_SVC = new Set(['iam', 'sts', 'organizations', 'kms']);
/* 信頼ポリシーで許可する操作（ロールの引き受けと、そのときに付けるセッションの情報）。
   AssumeRoleWithWebIdentity・WithSAML は含めない。外部の ID プロバイダーを信頼する文は、
   条件（GitHub のリポジトリ名など）がないと誰のトークンでも引き受けられるため、これまでどおり知らせる */
const TRUST_ACT = /^sts:(AssumeRole|TagSession|SetSourceIdentity|SetContext)$/i;

function findingsFor(st, strict) {
  const f = [];
  const add = (lv, rule, title, detail, fix) => f.push({lv, rule, sid: st.sid, idx: st.idx, title, detail, fix: fix || ''});
  if (st.bad) return f;
  st.issues.forEach(m => add('l', 'shape', '書き方の確認', m));
  if (st.effect !== 'Allow') {
    if (st.effect === 'Deny' && st.notAction) add('l', 'deny-notaction', 'Deny と NotAction：書いた操作「以外」を拒否します', 'この文は何も許可しません。許可は別の Allow の文で必要です。');
    if (st.effect === 'Deny' && st.notResource) add('l', 'deny-notresource', 'Deny と NotResource：書いたリソース「以外」への操作を拒否します', '書いたリソース以外のすべてが拒否の対象になります。');
    return f;
  }
  const acts = st.action || [];
  const allAct = acts.includes('*');
  const allRes = !!st.resource && st.resource.includes('*');
  const noRes = !st.resource && !st.notResource;
  const cond = st.conds.length > 0;
  const condKeys = new Set(st.conds.map(c => c.key.toLowerCase()));
  const publicP = (st.principal && st.principal.any);
  // 相手を名指しした Principal の文（ロールの信頼ポリシーなど）では、ロールの引き受けを許可するのが本来の役目で、
  // 条件なしもふつうの書き方なので、重要な操作や書き込みとして数えない。
  // Principal のない文（自分が引き受けられるロールを広げる）と、誰でも（*）が相手の文は、これまでどおり数える
  const namedP = !!st.principal && !st.principal.any;
  const trustAct = a => namedP && TRUST_ACT.test(a);

  if (allAct && allRes) add('h', 'admin', '管理者と同じ強さの許可です（Action も Resource も「*」）', cond ? '条件はありますが、条件を満たせばすべての操作ができます。必要な操作とリソースだけを並べてください。' : 'すべてのサービスのすべての操作を、すべてのリソースに許可します。必要な操作とリソースだけを並べてください。');
  else if (allAct) add('m', 'all-actions', 'すべての操作を許可しています（Action が「*」）', '対象は限られていますが、そのリソースに対する削除や設定変更も含まれます。使う操作だけを並べましょう。');

  if (st.notAction) add(allRes && !cond ? 'h' : 'm', 'allow-notaction', 'Allow と NotAction：書いた操作「以外のすべて」を許可します', 'NotAction に書かなかった操作は、これから増える操作も含めて許可されます。意図より広く許可しやすい書き方です。許可したい操作を Action に並べる形をおすすめします。');
  if (st.notResource) add((allAct || (st.notAction)) ? 'h' : 'm', 'allow-notresource', 'Allow と NotResource：書いたリソース「以外のすべて」を許可します', '書かなかったリソースは、これから作られるものも含めて対象になります。' + (allAct ? 'Action が「*」との組み合わせは特に危険です。' : '') + '対象を Resource に並べる形をおすすめします。');

  if (publicP) add(cond ? 'm' : 'h', 'public', cond ? '誰でも（匿名を含む）が対象です。条件で十分に絞れているか確認してください' : '誰でも（匿名を含む）アクセスできます（Principal が「*」で条件なし）', '公開する意図がなければ、Principal に相手のアカウントやサービスを書き、Condition でさらに絞ってください。');
  if (st.notPrincipal) add('m', 'allow-notprincipal', 'Allow と NotPrincipal：書いた相手「以外」が対象です', '読み違えやすい書き方です。許可したい相手を Principal に並べる形をおすすめします。');

  // サービス名:* の許可
  acts.forEach(a => {
    const {svc, name} = splitAction(a);
    if (a === '*' || name !== '*' || !svc) return;
    const s = svc.toLowerCase();
    const lv = HIGH_SVC.has(s) && (allRes || noRes) ? 'h' : (allRes ? 'm' : 'l');
    add(lv, 'svc-all', a + ' でサービスの操作をすべて許可しています', (HIGH_SVC.has(s) ? '権限や認証情報、暗号鍵、組織を扱うサービスです。' : '') + '削除や設定変更、これから増える操作も含まれます。使う操作だけに絞りましょう。');
  });

  // PassRole
  const passBy = allAct ? [] : acts.filter(a => actionMatch(a, 'iam:PassRole') && !/^iam:\*$/i.test(a));
  if (passBy.length && (allRes || noRes || (st.resource || []).some(r => /:role\/\*$|^arn:[^:]*:iam::[^:]*:\*$|:role\/?$/.test(r)))) {
    const narrowed = condKeys.has('iam:passedtoservice');
    add(narrowed ? 'm' : 'h', 'passrole', 'どのロールでも他のサービスに渡せます（iam:PassRole の対象が広い）', 'ロールを渡されたサービスは、そのロールの権限で動きます。強いロールを渡せると、自分の権限より強いことができてしまいます。渡してよいロールを Resource で名指しし、' + (narrowed ? '' : 'iam:PassedToService で渡し先のサービスも絞ってください。'), '"Resource": "arn:aws:iam::<アカウントID>:role/<渡してよいロール名>",\n"Condition": {"StringEquals": {"iam:PassedToService": "<サービスのプリンシパル>"}}');
  } else if (passBy.length && !condKeys.has('iam:passedtoservice')) {
    add('l', 'passrole-svc', 'iam:PassRole に渡し先の条件がありません', '渡し先のサービスを iam:PassedToService で絞ると、思わぬサービスにロールを渡すのを防げます。');
  }

  // 権限を広げられる操作・重要な操作
  if (!allAct) {
    const pats = acts.filter(a => { const {name} = splitAction(a); return name !== '*'; });
    const hits = SENSITIVE.filter(sa => pats.some(p => actionMatch(p, sa)));
    const esc = hits.filter(h => ESCALATE.has(h.toLowerCase()));
    const other = hits.filter(h => !ESCALATE.has(h.toLowerCase()) && !trustAct(h));
    if (esc.length) add(!cond && (allRes || noRes) ? 'h' : 'm', 'escalate', '権限の設定を変えられる操作が含まれます', esc.join('、') + ' は、利用者やロールにポリシーを付ける・認証情報を作るなど、権限そのものを変える操作です。自分や他人に強い権限を付けられる可能性があります。' + (cond ? '' : '対象を絞り、条件も付けてください。'));
    if (other.length && !cond) add(allRes || noRes ? 'm' : 'l', 'sensitive', '条件なしで重要な操作を許可しています', other.join('、') + ' は、秘密情報の読み出し・公開設定・記録の停止などにつながる操作です。対象のリソースを絞り、必要なら Condition（リージョン、送信元、タグなど）も付けましょう。');
  }

  // 削除系を全リソースに
  if (!allAct && allRes && acts.some(a => { const v = verbOf(splitAction(a).name); return v === 'delete'; })) {
    add('m', 'delete-all', 'すべてのリソースを削除・停止できます', '削除・停止できる対象を、名前やパスの ARN で限定してください。');
  }

  // 条件の使い方
  st.conds.forEach(c => {
    if (!c.p.def) add('l', 'unknown-op', '知らない条件演算子「' + c.op + '」', '綴りや大文字小文字を確かめてください。このツールではこの条件を判定できません。');
    if (c.p.set === 'ForAllValues') {
      const hasNull = st.conds.some(o => o.p.base === 'Null' && o.key.toLowerCase() === c.key.toLowerCase() && o.values.includes('false'));
      if (!hasNull) add('m', 'forallvalues', 'ForAllValues の条件は、キーが無いリクエストでも満たされます', c.key + ' がリクエストに無いと条件が満たされ、許可が広がることがあります。同じキーに "Null": {"' + c.key + '": "false"} を足してください。');
    }
    if (c.p.set && SINGLE_KEYS.has(c.key.toLowerCase())) add('l', 'set-single', c.op + ' を1つの値しか持たないキーに使っています', c.key + ' は値が1つのキーです。ForAnyValue / ForAllValues は複数の値を持つキーのためのもので、1つの値のキーに使うと意図より広くなることがあります。');
    if (c.values.some(v => v.indexOf('${') >= 0)) add('l', 'policy-var', 'ポリシー変数（${...}）を使っています', 'Version が "2012-10-17" のときに変数として扱われます。この画面の判定では変数を展開しません。');
  });

  // 条件のない書き込み
  const writes = acts.some(a => { const v = verbOf(splitAction(a).name); return v !== 'read' && !trustAct(a); }) || !!st.notAction;
  const already = f.some(x => x.lv === 'h' || x.lv === 'm');
  if (writes && !cond && !already) {
    if (strict) add('m', 'write-nocond', '条件のない書き込み・実行（エージェント前提）', '自動で動く仕組み（AI エージェントなど）に渡すなら、Condition でリージョン（aws:RequestedRegion）やタグを絞ると、想定外の場所での変更を防ぎやすくなります。');
    else add('l', 'write-nocond', '書き込み・実行に条件がありません', '必要に応じて aws:RequestedRegion やタグの条件で絞れます。');
  }
  // パターンの途中の *
  acts.forEach(a => { const {name} = splitAction(a); if (name !== '*' && /[*?]/.test(name) && !/^[\w-]+\*$/.test(name)) add('l', 'mid-wild', '「' + a + '」はパターンです', '途中に * や ? がある書き方は、思ったより多くの操作に当たることがあります。当たる操作を一度確かめてください。'); });
  return f;
}

/* ---------- 読み下し全体 ---------- */
function analyze(text, opts) {
  opts = opts || {};
  if (typeof text !== 'string') text = '';
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  if (text.length > MAX_CHARS) return {ok: false, error: {msg: '長すぎます（' + MAX_CHARS.toLocaleString('ja-JP') + '文字まで）。1つのポリシーずつ貼ってください', line: 0, col: 0}};
  if (!text.trim()) return {ok: false, error: {msg: 'ポリシーの JSON を貼り付けてください', line: 0, col: 0}};
  const pr = parseJSON(text);
  if (!pr.ok) return {ok: false, error: pr.error};
  const doc = pr.value;
  if (!isObj(doc)) return {ok: false, error: {msg: Array.isArray(doc) ? 'いちばん外側は { } のオブジェクトにします（[ ] の配列は読めません）' : 'いちばん外側は { "Version": ..., "Statement": ... } のオブジェクトにします', line: 1, col: 1}};
  if (!hasOwn(doc, 'Statement')) {
    const near = Object.keys(doc).find(k => k.toLowerCase() === 'statement');
    if (hasOwn(doc, 'PolicyDocument') || hasOwn(doc, 'Policy')) return {ok: false, error: {msg: 'Statement が見つかりません。PolicyDocument などの中身（Version と Statement の部分）だけを貼ってください', line: 1, col: 1}};
    return {ok: false, error: {msg: near ? '「' + near + '」は「Statement」と書きます（大文字小文字）' : 'Statement が見つかりません', line: 1, col: 1}};
  }
  const rawSt = doc.Statement;
  const list = Array.isArray(rawSt) ? rawSt : [rawSt];
  if (!list.length) return {ok: false, error: {msg: 'Statement が空です', line: 1, col: 1}};
  const notes = [];
  const version = typeof doc.Version === 'string' ? doc.Version : null;
  if (version === null) notes.push({lv: 'l', rule: 'version', sid: '全体', idx: -1, title: 'Version がありません', detail: '"Version": "2012-10-17" を書くのがおすすめです。書かないと、ポリシー変数などの新しい機能が使えません。', fix: ''});
  else if (version === '2008-10-17') notes.push({lv: 'l', rule: 'version', sid: '全体', idx: -1, title: 'Version が古い "2008-10-17" です', detail: '新しいポリシーには "2012-10-17" を使います。古い版ではポリシー変数（${aws:username} など）が変数として扱われません。', fix: ''});
  else if (version !== '2012-10-17') notes.push({lv: 'l', rule: 'version', sid: '全体', idx: -1, title: 'Version「' + version + '」は使える値ではありません', detail: '"2012-10-17" か "2008-10-17" のどちらかです。', fix: ''});
  for (const k of Object.keys(doc)) if (!KNOWN_TOP.has(k)) notes.push({lv: 'l', rule: 'shape', sid: '全体', idx: -1, title: '書き方の確認', detail: '知らない要素「' + k + '」があります（読み飛ばしました）', fix: ''});
  pr.dupes.forEach(d => notes.push({lv: 'l', rule: 'dupe', sid: '全体', idx: -1, title: '同じキーが2回あります（' + d.line + '行目「' + d.key + '」）', detail: '1つの要素に同じキーは1回だけ書きます。この画面では後ろの値を使いました。', fix: ''}));
  if (pr.dupeCount > pr.dupes.length) notes.push({lv: 'l', rule: 'dupe', sid: '全体', idx: -1, title: '同じキーの重複がほかに' + (pr.dupeCount - pr.dupes.length).toLocaleString('ja-JP') + '件あります', detail: '最初の' + pr.dupes.length + '件だけ行番号を示しました。重複はすべて、後ろの値を使っています。', fix: ''});
  const statements = list.map(normStatement);
  const sids = new Map();
  statements.forEach(s => { if (s.hasSid) sids.set(s.sid, (sids.get(s.sid) || 0) + 1); });
  for (const [sid, c] of sids) if (c > 1) notes.push({lv: 'l', rule: 'dupe-sid', sid, idx: -1, title: 'Sid「' + sid + '」が' + c + '回使われています', detail: '見分けやすいよう、Sid は文ごとに変えるのがおすすめです。', fix: ''});
  const plain = opts.plain !== false;
  const views = statements.map(s => explainStatement(s, plain));
  const findings = notes.concat(...statements.map(s => s.bad ? [{lv: 'l', rule: 'shape', sid: s.sid, idx: s.idx, title: '書き方の確認', detail: s.issues[0], fix: ''}] : findingsFor(s, !!opts.strict)));
  const order = {h: 0, m: 1, l: 2};
  findings.sort((a, b) => order[a.lv] - order[b.lv] || a.idx - b.idx);
  const counts = {h: 0, m: 0, l: 0};
  findings.forEach(x => counts[x.lv]++);
  const hasPrincipal = statements.some(s => s.principal || s.notPrincipal);
  const trust = hasPrincipal && statements.every(s => s.bad || (s.action || []).every(a => /^sts:AssumeRole/i.test(a) || /^sts:(TagSession|SetSourceIdentity|SetContext)$/i.test(a)));
  const kind = trust ? 'trust' : hasPrincipal ? 'resource' : 'identity';
  return {ok: true, version, kind, statements, views, findings, counts, doc};
}

function explainStatement(s, plain) {
  if (s.bad) return {sid: s.sid, effect: null, lines: ['（読めない文です）'], res: [], principal: '', cond: []};
  const lines = [];
  (s.action || []).forEach(a => lines.push(describeAction(a, plain)));
  if (s.notAction) lines.push('次の操作「以外」のすべて：' + s.notAction.map(a => describeAction(a, plain)).join('、'));
  let res;
  if (s.resource) res = s.resource.map(describeResource);
  else if (s.notResource) res = ['次のリソース「以外」のすべて：' + s.notResource.map(describeResource).join('、')];
  else res = ['（Resource の指定なし）'];
  let principal = '';
  if (s.principal) principal = s.principal.text;
  if (s.notPrincipal) principal = '次の相手「以外」：' + s.notPrincipal.text;
  return {sid: s.sid, effect: s.effect, lines, res, principal, cond: s.condition === null ? ['なし'] : describeCondition(s.condition)};
}

/* ---------- 簡易判定（このポリシー1枚の中だけ） ---------- */
function parseContext(text) {
  const map = new Map(), errors = [];
  String(text || '').split(/\r?\n/).forEach((line, k) => {
    const t = line.trim();
    if (!t || t[0] === '#') return;
    const e = t.indexOf('=');
    if (e <= 0) { errors.push((k + 1) + '行目：「キー = 値」の形で書いてください'); return; }
    const key = t.slice(0, e).trim(), val = t.slice(e + 1).trim();
    if (!key) { errors.push((k + 1) + '行目：キーがありません'); return; }
    const lk = key.toLowerCase();
    if (!map.has(lk)) map.set(lk, []);
    map.get(lk).push(val);
  });
  return {map, errors};
}
const and3 = rs => rs.includes(false) ? false : rs.includes(null) ? null : true;
const or3 = rs => rs.includes(true) ? true : rs.includes(null) ? null : false;
const not3 = r => r === null ? null : !r;

function ipv4(s) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some(x => x > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}
function inCidr(ip, cidr) {
  const [base, bitsS] = cidr.split('/');
  const a = ipv4(ip), b = ipv4(base);
  if (a === null || b === null) return null;
  const bits = bitsS === undefined ? 32 : Number(bitsS);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  if (bits === 0) return true;
  const mask = (0xFFFFFFFF << (32 - bits)) >>> 0;
  return ((a & mask) >>> 0) === ((b & mask) >>> 0);
}
function toTime(s) {
  s = s.trim();
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  // 時差の書かれていない日時は UTC として読む（端末の時刻帯に左右されないように）
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/i.exec(s);
  if (m) s = m[1] + 'T' + m[2] + 'Z';
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}
function cmp(kind, a, b) {
  if (kind === 'eq') return a === b;
  if (kind === 'lt') return a < b;
  if (kind === 'le') return a <= b;
  if (kind === 'gt') return a > b;
  return a >= b;
}
/* リクエストの値1つ v とポリシーの値1つ p が「一致」するか（否定は呼び出し側） */
function matchOne(d, v, p) {
  if (p.indexOf('${') >= 0) return null;
  switch (d.t) {
    case 'str': return v === p;
    case 'stri': return v.toLowerCase() === p.toLowerCase();
    case 'like': return glob(p, v, false);
    case 'bin': return v === p;
    case 'bool': return v.toLowerCase() === p.toLowerCase();
    case 'arn': return arnCondMatch(p, v);
    case 'ip': return inCidr(v, p);
    case 'num': { const a = Number(v), b = Number(p); if (v.trim() === '' || p.trim() === '' || Number.isNaN(a) || Number.isNaN(b)) return null; return cmp(d.cmp, a, b); }
    case 'date': { const a = toTime(v), b = toTime(p); if (a === null || b === null) return null; return cmp(d.cmp, a, b); }
    default: return null;
  }
}
function single(d, v, pvals) {
  const any = or3(pvals.map(p => matchOne(d, v, p)));
  return d.neg ? not3(any) : any;
}
/* 1つの「演算子・キー」の判定。戻り値 {r: true|false|null, why} */
function evalCond(c, ctx, absentMode) {
  const d = c.p.def;
  if (!d) return {r: null, why: '知らない演算子のため判定できません'};
  const vals = ctx.get(c.key.toLowerCase());
  if (vals === undefined) {
    if (!absentMode) return {r: null, why: c.key + ' の値が入力されていません'};
    if (d.t === 'null') { const want = (c.values[0] || '').toLowerCase(); return want === 'true' ? {r: true, why: 'キーが無い（Null: true）'} : want === 'false' ? {r: false, why: 'キーが無い（Null: false）'} : {r: null, why: 'Null の値は true か false です'}; }
    if (c.p.ifExists) return {r: true, why: 'キーが無いので IfExists により満たしたとみなす'};
    if (c.p.set === 'ForAllValues') return {r: true, why: 'キーが無いので ForAllValues は満たしたことになる'};
    if (c.p.set === 'ForAnyValue') return {r: false, why: 'キーが無いので ForAnyValue は満たさない'};
    if (d.neg) return {r: true, why: 'キーが無いので否定の条件は満たしたことになる'};
    return {r: false, why: 'キーが無いので条件は満たさない'};
  }
  if (d.t === 'null') { const want = (c.values[0] || '').toLowerCase(); return want === 'false' ? {r: true, why: 'キーがある（Null: false）'} : want === 'true' ? {r: false, why: 'キーがある（Null: true）'} : {r: null, why: 'Null の値は true か false です'}; }
  if (d.t === 'ip' && (vals.concat(c.values)).some(x => x.indexOf(':') >= 0)) return {r: null, why: 'IPv6 の判定には対応していません'};
  const per = vals.map(v => single(d, v, c.values));
  let r;
  if (c.p.set === 'ForAllValues') r = and3(per);
  else if (c.p.set === 'ForAnyValue') r = or3(per);
  else r = d.neg ? and3(per) : or3(per);
  return {r, why: r === null ? '値の形が読めないため判定できません' : r ? '満たす' : '満たさない'};
}

function evaluate(analysis, req) {
  const action = String(req.action || '').trim();
  const resource = String(req.resource || '').trim() || '*';
  const ctx = req.context instanceof Map ? req.context : new Map();
  const absentMode = !!req.absentMode;
  const trace = [];
  let denyHit = false, denyMaybe = false, allowHit = false, allowMaybe = false;
  for (const s of analysis.statements) {
    if (s.bad || !s.effect) { trace.push({sid: s.sid, effect: null, applies: 'skip', why: '読めない文のため判定から外しました'}); continue; }
    const t = {sid: s.sid, effect: s.effect, conds: []};
    let actOk;
    if (s.action) actOk = s.action.some(p => actionMatch(p, action));
    else if (s.notAction) actOk = !s.notAction.some(p => actionMatch(p, action));
    else actOk = false;
    t.action = actOk;
    let resOk;
    const resPat = s.resource || s.notResource || null;
    const hasP = !!(s.principal || s.notPrincipal);
    // Resource の無い文：信頼ポリシーなど Principal のある文は、付けた先そのものが対象なので当たるとみなす。
    // それ以外は書き漏れなので、すべてに当たるとはせず「わからない」にする
    if (!resPat) resOk = hasP ? true : null;
    else if (resPat.some(p => p.indexOf('${') >= 0) && !resPat.some(p => p.indexOf('${') < 0 && resourceMatch(p, resource))) resOk = null;
    else { const m = resPat.some(p => p.indexOf('${') < 0 && resourceMatch(p, resource)); resOk = s.resource ? m : !m; }
    t.resource = resOk;
    if (!actOk) { t.applies = 'no'; t.why = s.notAction ? '操作が NotAction に当たるため対象外' : '操作が Action に当たらない'; trace.push(t); continue; }
    if (resOk === false) { t.applies = 'no'; t.why = s.notResource ? 'リソースが NotResource に当たるため対象外' : 'リソースが Resource に当たらない'; trace.push(t); continue; }
    const cr = s.conds.map(c => { const e = evalCond(c, ctx, absentMode); t.conds.push({op: c.op, key: c.key, r: e.r, why: e.why}); return e.r; });
    let condOk = cr.length ? and3(cr) : true;
    if (isObj(s.condition) === false && s.condition !== null) condOk = null;
    const ok = and3([resOk === null ? null : true, condOk]);
    t.applies = ok === true ? 'yes' : ok === null ? 'maybe' : 'no';
    t.why = ok === true ? (cr.length ? '操作・リソース・条件がすべて当たる' : '操作とリソースが当たる（条件なし）') : ok === null ? (resOk === null ? (resPat ? 'リソースにポリシー変数があり判定できない' : 'Resource / NotResource がないため、リソースが当たるか判定できない') : '条件の結果がわからない') : '条件を満たさない';
    if (s.principal || s.notPrincipal) t.why += '（Principal は判定に含めていません）';
    if (s.effect === 'Deny') { if (ok === true) denyHit = true; else if (ok === null) denyMaybe = true; }
    else { if (ok === true) allowHit = true; else if (ok === null) allowMaybe = true; }
    trace.push(t);
  }
  let decision;
  if (denyHit) decision = 'deny';
  else if (allowHit && !denyMaybe) decision = 'allow';
  else if (allowHit || allowMaybe) decision = 'unknown';
  else decision = 'implicit';
  return {decision, denyMaybe, allowMaybe, trace, action, resource};
}

/* ---------- 2つの版の比較 ---------- */
function stKey(s) { return s.hasSid ? 'sid:' + s.sid : 'idx:' + s.idx; }
function itemsOf(s) {
  const out = new Set();
  if (s.bad) return out;
  out.add('効果 ' + s.effect);
  (s.action || []).forEach(a => out.add('操作 ' + a));
  (s.notAction || []).forEach(a => out.add('除く操作 ' + a));
  (s.resource || []).forEach(r => out.add('対象 ' + r));
  (s.notResource || []).forEach(r => out.add('除く対象 ' + r));
  if (s.principal) out.add('相手 ' + s.principal.text);
  s.conds.forEach(c => out.add('条件 ' + c.op + ' ' + c.key + ' = ' + c.values.join(', ')));
  return out;
}
function diff(oldText, newText, opts) {
  const a = analyze(oldText, opts), b = analyze(newText, opts);
  if (!a.ok || !b.ok) return {ok: false, a, b};
  const ka = new Map(a.statements.map(s => [stKey(s), s])), kb = new Map(b.statements.map(s => [stKey(s), s]));
  const groups = [];
  const keys = [...kb.keys()].concat([...ka.keys()].filter(k => !kb.has(k)));
  for (const k of keys) {
    const sa = ka.get(k), sb = kb.get(k);
    const ia = sa ? itemsOf(sa) : new Set(), ib = sb ? itemsOf(sb) : new Set();
    const rows = [];
    ib.forEach(x => rows.push({t: ia.has(x) ? 'same' : 'add', x}));
    ia.forEach(x => { if (!ib.has(x)) rows.push({t: 'del', x}); });
    groups.push({sid: (sb || sa).sid, status: !sa ? 'new' : !sb ? 'gone' : rows.some(r => r.t !== 'same') ? 'changed' : 'same', rows});
  }
  const fk = f => f.rule + '|' + f.sid + '|' + f.title;
  const fa = new Set(a.findings.map(fk)), fb = new Set(b.findings.map(fk));
  return {ok: true, a, b, groups, added: b.findings.filter(f => !fa.has(fk(f))), removed: a.findings.filter(f => !fb.has(fk(f)))};
}

/* ---------- 文章にしてコピー ---------- */
const LV_JA = {h: '高い注意', m: '中くらい', l: '参考'};
function toText(r) {
  if (!r || !r.ok) return '';
  const out = ['権限ヨミトキの読み下し（参考情報。セキュリティ監査ではありません）', ''];
  r.views.forEach(v => {
    out.push('■ ' + v.sid + '（' + (v.effect === 'Allow' ? '許可' : v.effect === 'Deny' ? '拒否' : '読めない文') + '）');
    v.lines.forEach(l => out.push('・' + l));
    out.push('  対象：' + v.res.join('、'));
    if (v.principal) out.push('  相手：' + v.principal);
    out.push('  条件：' + v.cond.join(' ／ '));
  });
  out.push('', '注意書き（高い ' + r.counts.h + '・中 ' + r.counts.m + '・参考 ' + r.counts.l + '）');
  r.findings.forEach(f => out.push('・[' + LV_JA[f.lv] + '] ' + f.sid + '：' + f.title));
  return out.join('\n');
}

const API = {parseJSON, analyze, evaluate, diff, parseContext, toText, actionMatch, resourceMatch, arnCondMatch, glob, describeAction, verbOf, parseOp, evalCond, LV_JA, MAX_CHARS};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.KengenEngine = API;
})(typeof window !== 'undefined' ? window : this);
