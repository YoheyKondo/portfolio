/* サシズ点検：AI 向けの指示書（AGENTS.md・CLAUDE.md など）の点検
   分量の目安、食い違いの候補、重複、秘密情報らしき文字列、古い・混ざったコマンド、親子フォルダの重なりを調べ、
   整理案を差分で作る。すべてブラウザの中で動き、外部へは何も送らない。Node からも require して試せる。 */
(function (root) {
'use strict';

const LV_JA = {h: '高い', m: '中くらい', l: '参考'};
const LV_ORDER = {h: 0, m: 1, l: 2};

/* 入力の上限（1 ファイル・合計・ファイル数）。指示書としてはありえない長さの貼り付けで画面が固まらないように */
const MAX_FILE_CHARS = 200000;
const MAX_TOTAL_CHARS = 600000;
const MAX_FILES = 12;

/* 大きさの目安。
   - 1 ファイル 200 行：Claude Code の資料「How Claude remembers your project」が CLAUDE.md 1 つの目標として挙げる行数
   - 合計 32 KiB：Codex の資料「Custom instructions with AGENTS.md」の project_doc_max_bytes の既定値。超えた分は読まれない */
const LINE_TARGET = 200;
const BYTE_BUDGET = 32 * 1024;
/* トークン数の目盛り（このツールの目安。毎回読む分が多いほど、作業に使える文脈が減る） */
const TOKEN_LIGHT = 2500;
const TOKEN_HEAVY = 6000;

const GUIDE = {
  size: 'guide/bunryou.html',
  conflict: 'guide/kuichigai.html',
  dup: 'guide/kuichigai.html#chouhuku',
  secret: 'guide/himitsu.html',
  scope: 'guide/oyako.html',
  style: 'guide/kakikata.html',
  command: 'guide/kakikata.html#command'
};

/* ---------- 文字数・バイト数・トークン数 ---------- */
function utf8Bytes(text) {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー\u3000-\u303f\uff00-\uffef]/gu;
/* トークン数の目安：日本語（漢字・かな・全角記号）は 1 字 1 トークン、それ以外は空白を除いた 4 字で 1 トークン。
   Why not 実際のトークナイザー: モデルごとに違い、同梱すると数 MB になる。目安としては 2〜3 割のずれで足りる */
function estimateTokens(text) {
  const cjk = (text.match(CJK) || []).length;
  const rest = text.replace(CJK, '').replace(/\s+/g, '');
  return cjk + Math.ceil(rest.length / 4);
}

/* ---------- パス ---------- */
function normPath(p) {
  let s = String(p == null ? '' : p).trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  s = s.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  const parts = [];
  for (const seg of s.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { parts.pop(); continue; }
    parts.push(seg);
  }
  return parts.join('/');
}
function dirOf(path) { const i = path.lastIndexOf('/'); return i < 0 ? '' : path.slice(0, i); }
function baseOf(path) { const i = path.lastIndexOf('/'); return i < 0 ? path : path.slice(i + 1); }
/* a が b と同じか、b の上のフォルダか（'' はすべての上） */
function isAncestorDir(a, b) { return a === '' || a === b || b.startsWith(a + '/'); }

/* ---------- 行の読み取り ---------- */
/* 箇条書きの印や引用の > を外した本文と、コードブロックの中かどうかを行ごとに持つ */
function readLines(text) {
  const raw = text.replace(/\r\n?/g, '\n').split('\n');
  let fence = null;
  return raw.map((s, i) => {
    const t = s.trim();
    const m = t.match(/^(`{3,}|~{3,})/);
    let inFence = fence !== null, isFence = false;
    if (m) {
      if (fence === null) { fence = m[1][0]; isFence = true; inFence = true; }
      else if (m[1][0] === fence) { fence = null; isFence = true; inFence = true; }
    }
    const heading = !inFence && /^#{1,6}\s/.test(t);
    const table = !inFence && /^\|/.test(t);
    const body = t.replace(/^>\s*/, '').replace(/^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '').trim();
    return {n: i + 1, raw: s, text: t, body, inFence, isFence, heading, table};
  });
}
/* 指示として読む行（コードブロック・見出し・表の区切り・空行を除く） */
function isRuleLine(L) {
  if (L.inFence || L.heading || !L.body) return false;
  if (L.table && /^\|?[\s:|-]+\|?$/.test(L.text)) return false;
  if (/^<!--.*-->$/.test(L.text)) return false;
  return true;
}

/* ---------- 肯定・否定の見分け ---------- */
const NEG_JA = /(?:しない|しません|させない|使わない|入れない|書かない|置かない|足さない|持ち込まない|触らない|変えない|消さない|行わない|含めない|頼らない|作らない|出さない|呼ばない|開かない|残さない|付けない|載せない|送らない|読まない|任せない|ないこと|ないで|ないように|てはいけない|てはならない|べきでない|禁止|厳禁|避ける|避けて|控える|不可|やめる|やめて|NG)/;
/* 「少ない」「危ない」などは否定の指示ではない */
const NEG_JA_FALSE = /(?:少ない|危ない|足りない|かもしれない|しれない|違いない|限らない|間違いない|もったいない|つまらない|分からない|わからない|しかない|ほかない)/g;
const NEG_EN = /\b(?:never|don['’]t|do not|does not|must not|mustn['’]t|should not|shouldn['’]t|cannot|can['’]t|avoid|forbidden|prohibited|no longer)\b/i;
const POS_JA = /(?:必ず|常に|いつも|すること|してください|使う|使って|使用する|入れる|書く|置く|守る|従う|優先する|べき|しなければ|ようにする|を通す|を実行する|で行う|にする)/;
const POS_EN = /\b(?:always|must|should|use|prefer|ensure|make sure|required?|run)\b/i;
function polarity(body) {
  const ja = body.replace(NEG_JA_FALSE, '');
  if (NEG_JA.test(ja) || NEG_EN.test(body)) return -1;
  if (POS_JA.test(body) || POS_EN.test(body)) return 1;
  return 0;
}

/* ---------- 話題の語（食い違いを探すため） ---------- */
const STOP_EN = new Set(('the and for with use using used always never dont don’t must should not this that from into when all any are you your before after only make sure also each then than them they have has will can cannot may like such more most other some what which while where here there these those about over under same new our its it\'s let run file files code').split(' '));
const STOP_JA = new Set(('必要 使用 場合 確認 実行 作成 変更 以下 以上 禁止 厳禁 不要 優先 推奨 利用 対応 必須 注意 絶対 自分 全体 基本 原則 前提 一覧 内容 方法 説明 以外 指示 作業 時点 部分 可能 問題 理由 目的 状態 結果 ファイル コード ユーザー').split(' '));
function terms(body) {
  const out = new Map();
  const add = (k, w) => { if (!out.has(k) || out.get(k) < w) out.set(k, w); };
  const code = body.match(/`[^`]+`/g) || [];
  code.forEach(c => add('`' + c.slice(1, -1).trim().toLowerCase(), 3));
  const plain = body.replace(/`[^`]+`/g, ' ');
  (plain.match(/[A-Za-z][A-Za-z0-9_.\-/]{2,}/g) || []).forEach(w => {
    const k = w.toLowerCase().replace(/[.\-/]+$/, '');
    if (k.length >= 3 && !STOP_EN.has(k)) add(k, 2);
  });
  (plain.match(/[\p{Script=Katakana}ー]{3,}/gu) || []).forEach(w => { if (!STOP_JA.has(w)) add(w, 2); });
  (plain.match(/[\p{Script=Han}々]{2,}/gu) || []).forEach(w => { if (!STOP_JA.has(w)) add(w, 1); });
  return out;
}
function sharedTerms(a, b) {
  const shared = [];
  let score = 0, code = false;
  for (const [k, w] of a) if (b.has(k)) { shared.push(k); score += Math.min(w, b.get(k)); if (k[0] === '`') code = true; }
  return {shared, score, code};
}

/* ---------- 似ている文（重複） ---------- */
function sameTerms(a, b) {
  if (a.size !== b.size) return false;
  for (const k of a.keys()) if (!b.has(k)) return false;
  return true;
}
function normSentence(body) {
  return body.toLowerCase().replace(/[\s\u3000]+/g, '').replace(/[、。,.!?！？：:;；「」『』（）()[\]【】"'`*_~]/g, '');
}
function bigrams(s) {
  const m = new Map();
  for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); }
  return m;
}
/* 2 字ずつの組の重なり（Dice 係数）。0〜1 */
function similarity(a, b, A, B) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  A = A || bigrams(a); B = B || bigrams(b);
  let inter = 0;
  for (const [g, n] of A) if (B.has(g)) inter += Math.min(n, B.get(g));
  return 2 * inter / (a.length - 1 + b.length - 1);
}

/* ---------- 秘密情報らしき文字列 ---------- */
/* 名前・見つけ方・本物らしさ。強い形（その会社のキーの形）は高い、代入の形は中くらい */
const SECRET_PATTERNS = [
  {name: 'AWS のアクセスキー ID', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, lv: 'h'},
  {name: 'GitHub のトークン', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/g, lv: 'h'},
  {name: 'Anthropic の API キー', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, lv: 'h'},
  {name: 'OpenAI の API キー', re: /\bsk-(?!ant-)(?:proj-)?[A-Za-z0-9_-]{20,}/g, lv: 'h'},
  {name: 'Slack のトークン', re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g, lv: 'h'},
  {name: 'Google の API キー', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, lv: 'h'},
  {name: 'Stripe の本番キー', re: /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/g, lv: 'h'},
  {name: '秘密鍵', re: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g, lv: 'h'},
  {name: 'JWT（署名つきのトークン）', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, lv: 'h'},
  {name: 'URL に書いたパスワード', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:([^\s@/]+)@/gi, lv: 'h', group: 1},
  {name: 'キー・パスワードらしき値', re: /\b(?:api[_-]?key|secret(?:[_-]?key)?|access[_-]?token|auth[_-]?token|client[_-]?secret|token|password|passwd|pwd)\b["']?\s*[:=]\s*["']?([^\s"'`,;]{8,})/gi, lv: 'm', group: 1}
];
/* 見本・伏せ字・環境変数の参照は秘密ではない */
const PLACEHOLDER = /^(?:<[^>]*>|\$\{?[A-Za-z_][\w.]*\}?|%[A-Za-z_]\w*%|\{\{.*\}\}|x{3,}.*|\*{3,}.*|\.{3,}.*|(?:your|my|example|sample|dummy|test|fake)[_-].*|.*(?:example|placeholder|changeme|dummy|xxxx|redacted|伏せ).*|process\.env\..*|env\(.*|os\.environ.*)$/i;
function maskSecret(s) {
  if (s.length <= 8) return s.slice(0, 2) + '…';
  return s.slice(0, 4) + '…（' + s.length + '文字）';
}
function previewLine(line, secrets) {
  let s = line;
  [...secrets].sort((a, b) => b.start - a.start).forEach(x => { s = s.slice(0, x.start) + maskSecret(x.value) + s.slice(x.end); });
  return s;
}
function findSecrets(line) {
  const out = [];
  const taken = [];
  for (const p of SECRET_PATTERNS) {
    p.re.lastIndex = 0;
    let m;
    while ((m = p.re.exec(line))) {
      const value = p.group ? m[p.group] : m[0];
      const start = p.group ? m.index + m[0].lastIndexOf(value) : m.index;
      const end = start + value.length;
      if (taken.some(t => start < t[1] && end > t[0])) continue;
      if (p.lv !== 'h' || p.group) { if (PLACEHOLDER.test(value) || /^[a-z]+$/.test(value)) continue; }
      taken.push([start, end]);
      out.push({name: p.name, lv: p.lv, value, start, end});
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
function maskLine(line, secrets) {
  let s = line;
  [...secrets].sort((a, b) => b.start - a.start).forEach(x => { s = s.slice(0, x.start) + '<秘密の値を消しました>' + s.slice(x.end); });
  return s;
}

/* ---------- 古い・混ざったコマンド ---------- */
const OLD_COMMANDS = [
  {re: /\bdocker-compose\s+(?:up|down|run|build|exec|logs|ps|pull|start|stop|restart)\b/, name: 'docker-compose', note: 'Docker Compose の古い単独コマンドの書き方です。いまは docker compose（空白区切り）が一般的です。', now: 'docker compose'},
  {re: /\bcreate-react-app\b/, name: 'create-react-app', note: 'Create React App は 2025 年に新規の利用をすすめない扱いになりました。いまの構成と合っているか確かめてください。'},
  {re: /\btslint\b/i, name: 'TSLint', note: 'TSLint は開発が終わり、ESLint への移行がすすめられています。'},
  {re: /\bnode-sass\b/, name: 'node-sass', note: 'node-sass（LibSass）は開発が終わっています。いまは sass（Dart Sass）が一般的です。'},
  {re: /\bbower\s+install\b/, name: 'bower', note: 'Bower は新しいプロジェクトでの利用をすすめていません。'},
  {re: /\bpython3?\s+setup\.py\s+(?:install|develop)\b/, name: 'setup.py install', note: 'setup.py を直接実行する入れ方は setuptools が非推奨にしています。pip install . などが一般的です。'}
];
const MANAGERS = [
  {name: 'npm', re: /\bnpm\s+(?:install|i|ci|run|test|start|exec|add)\b/},
  {name: 'yarn', re: /\byarn(?:\s+(?:add|install|run|test|start|dlx|build|dev|lint)\b|\s*$)/},
  {name: 'pnpm', re: /\bpnpm\s+(?:install|i|add|run|test|start|dlx|exec|build|dev|lint)\b/},
  {name: 'bun', re: /\bbun\s+(?:install|i|add|run|test|x)\b/}
];
const PY_MANAGERS = [
  {name: 'pip', re: /\bpip3?\s+install\b/},
  {name: 'uv', re: /\buv\s+(?:add|sync|run|pip|lock)\b/},
  {name: 'poetry', re: /\bpoetry\s+(?:add|install|run|lock)\b/}
];
const VAGUE = /(?:適切に|適宜|なるべく|できれば|できるだけ|いい感じ|うまく|ちゃんと|しっかり|きれいに|\bif possible\b|\bas needed\b|\btry to\b|\bproperly\b|\bappropriate(?:ly)?\b|\breasonabl[ey]\b)/i;
const SHOUT = /(?:必ず|絶対|厳守|IMPORTANT|CRITICAL|\bMUST\b|\bNEVER\b|\bALWAYS\b|!!|！！|‼)/;
const HOME_PATH = /(?:\/Users\/[A-Za-z0-9._-]+|\/home\/(?!user\b|runner\b|node\b)[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[^\\\s]+)/;

/* ---------- 差分（Myers） ---------- */
function diffLines(a, b) {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const A = a.slice(s, ea), B = b.slice(s, eb);
  const N = A.length, M = B.length, MAX = N + M;
  const ops = [];
  if (MAX > 0) {
    const v = new Map([[1, 0]]), trace = [];
    let done = false;
    for (let d = 0; d <= MAX && !done; d++) {
      trace.push(new Map(v));
      for (let k = -d; k <= d; k += 2) {
        let x = (k === -d || (k !== d && (v.get(k - 1) || 0) < (v.get(k + 1) || 0))) ? (v.get(k + 1) || 0) : (v.get(k - 1) || 0) + 1;
        let y = x - k;
        while (x < N && y < M && A[x] === B[y]) { x++; y++; }
        v.set(k, x);
        if (x >= N && y >= M) { done = true; break; }
      }
    }
    let x = N, y = M;
    for (let d = trace.length - 1; d >= 0; d--) {
      const vv = trace[d], k = x - y;
      const prevK = (k === -d || (k !== d && (vv.get(k - 1) || 0) < (vv.get(k + 1) || 0))) ? k + 1 : k - 1;
      const px = vv.get(prevK) || 0, py = px - prevK;
      while (x > px && y > py) { ops.push(['=', A[x - 1]]); x--; y--; }
      if (d > 0) { if (x === px) ops.push(['+', B[y - 1]]); else ops.push(['-', A[x - 1]]); }
      x = px; y = py;
    }
    ops.reverse();
  }
  return a.slice(0, s).map(l => ['=', l]).concat(ops, a.slice(ea).map(l => ['=', l]));
}
function unifiedDiff(a, b, name, ctx) {
  ctx = ctx == null ? 2 : ctx;
  const ops = diffLines(a, b);
  if (!ops.some(o => o[0] !== '=')) return '';
  const out = ['--- ' + name + '（元）', '+++ ' + name + '（整理案）'];
  const pos = [];
  let ai = 0, bi = 0;
  ops.forEach(o => { pos.push({ai, bi}); if (o[0] !== '+') ai++; if (o[0] !== '-') bi++; });
  let k = 0;
  while (k < ops.length) {
    if (ops[k][0] === '=') { k++; continue; }
    const start = Math.max(0, k - ctx);
    let stop = k;
    while (stop < ops.length) {
      if (ops[stop][0] !== '=') { stop++; continue; }
      let run = 0;
      while (stop + run < ops.length && ops[stop + run][0] === '=') run++;
      if (stop + run >= ops.length || run > ctx * 2) { stop = Math.min(ops.length, stop + ctx); break; }
      stop += run;
    }
    const chunk = ops.slice(start, stop);
    const aLen = chunk.filter(c => c[0] !== '+').length, bLen = chunk.filter(c => c[0] !== '-').length;
    out.push('@@ -' + (pos[start].ai + (aLen ? 1 : 0)) + ',' + aLen + ' +' + (pos[start].bi + (bLen ? 1 : 0)) + ',' + bLen + ' @@');
    chunk.forEach(c => out.push((c[0] === '=' ? ' ' : c[0]) + c[1]));
    k = stop;
  }
  return out.join('\n');
}

/* ---------- 点検 ---------- */
function prepareFiles(input) {
  const list = (Array.isArray(input) ? input : [input]).filter(f => f && typeof f.text === 'string');
  if (!list.length || list.every(f => !f.text.trim())) return {error: '指示書が空です。AGENTS.md や CLAUDE.md の中身を貼り付けてください。'};
  if (list.length > MAX_FILES) return {error: 'ファイルは ' + MAX_FILES + ' 個までです。'};
  let total = 0;
  const seen = new Set();
  const files = [];
  for (let k = 0; k < list.length; k++) {
    const f = list[k];
    if (f.text.length > MAX_FILE_CHARS) return {error: (f.path || (k + 1) + '個目のファイル') + ' が長すぎるため読みません（1 ファイル ' + MAX_FILE_CHARS.toLocaleString('ja-JP') + ' 文字まで）。'};
    total += f.text.length;
    if (total > MAX_TOTAL_CHARS) return {error: '合計が長すぎるため読みません（' + MAX_TOTAL_CHARS.toLocaleString('ja-JP') + ' 文字まで）。'};
    let path = normPath(f.path) || (k === 0 ? 'AGENTS.md' : 'AGENTS-' + (k + 1) + '.md');
    while (seen.has(path)) path = path.replace(/(\.md)?$/, '-2$1');
    seen.add(path);
    const text = f.text.replace(/\r\n?/g, '\n');
    files.push({idx: k, path, dir: dirOf(path), base: baseOf(path), text, lines: readLines(text)});
  }
  return {files};
}

function analyze(input) {
  const prep = prepareFiles(input);
  if (prep.error) return {ok: false, error: prep.error};
  const files = prep.files;
  const findings = [];
  const edits = files.map(() => ({del: new Set(), mask: new Map()}));
  const add = f => findings.push(f);

  /* 1 ファイルごとの数 */
  files.forEach(f => {
    f.lineCount = f.text === '' ? 0 : f.text.split('\n').length - (f.text.endsWith('\n') ? 1 : 0);
    f.bytes = utf8Bytes(f.text);
    f.tokens = estimateTokens(f.text);
    f.rules = f.lines.filter(isRuleLine);
    f.imports = f.lines.filter(L => !L.inFence).flatMap(L => (L.text.replace(/`[^`]*`/g, '').match(/(?:^|\s)@([\w.\-/~]+\.md)\b/g) || []).map(x => x.trim().slice(1)));
  });

  /* 2 大きさ：1 ファイルの行数 */
  files.forEach(f => {
    if (f.lineCount > LINE_TARGET) add({lv: 'm', rule: 'long', fi: f.idx, line: LINE_TARGET + 1,
      title: f.lineCount + ' 行あり、目安の ' + LINE_TARGET + ' 行を超えている',
      detail: '長い指示書は毎回の文脈を多く使い、指示が守られにくくなります。一部のフォルダやファイルの種類にだけ効く指示は、そのフォルダの指示書や、対象を絞って読み込む仕組み（Claude Code の .claude/rules/ など）に分けると、毎回読む分を減らせます。',
      guide: GUIDE.size});
  });

  /* 3 親子の重なり：フォルダごとに、上からたどって読まれる指示書の合計 */
  const dirs = [...new Set(files.map(f => f.dir))].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const scopes = dirs.map(d => {
    const chain = files.filter(f => isAncestorDir(f.dir, d));
    const bytes = chain.reduce((s, f) => s + f.bytes, 0);
    const tokens = chain.reduce((s, f) => s + f.tokens, 0);
    return {dir: d, files: chain.map(f => f.path), bytes, tokens, level: tokens > TOKEN_HEAVY ? 'heavy' : tokens > TOKEN_LIGHT ? 'mid' : 'light'};
  });
  scopes.forEach(s => {
    if (s.bytes > BYTE_BUDGET) {
      const last = files.filter(f => s.files.includes(f.path)).pop();
      add({lv: 'h', rule: 'budget', fi: last.idx, line: 1,
        title: (s.dir ? s.dir + '/ で' : 'ルートで') + '読まれる合計が ' + (s.bytes / 1024).toFixed(1) + ' KiB あり、32 KiB を超えている',
        detail: 'Codex は、ルートから作業フォルダまでの AGENTS.md をつなげて読み、合計が 32 KiB（既定）に達したところで読むのをやめます。超えた分、つまり作業フォルダに近い指示書ほど読まれないおそれがあります。重なった説明を減らすか、フォルダごとに分けてください。',
        guide: GUIDE.scope});
    }
  });

  /* 4 同じフォルダに CLAUDE.md と AGENTS.md がある */
  dirs.forEach(d => {
    const here = files.filter(f => f.dir === d);
    const claude = here.find(f => /^CLAUDE(\.local)?\.md$/i.test(f.base));
    const agents = here.find(f => /^AGENTS\.md$/i.test(f.base));
    if (claude && agents && !claude.imports.some(p => /(^|\/)AGENTS\.md$/i.test(p))) add({lv: 'l', rule: 'pair', fi: claude.idx, line: 1,
      title: '同じフォルダに ' + claude.base + ' と AGENTS.md があり、取り込みの指定がない',
      detail: 'Claude Code は、作業フォルダかその上に CLAUDE.md があると、AGENTS.md を読まずに CLAUDE.md だけを読みます。両方を読ませたいときは、CLAUDE.md に @AGENTS.md と書いて取り込みます。中身を二重に書いているなら、どちらかにまとめると食い違いを防げます。',
      fix: {snippet: '@AGENTS.md'}, guide: GUIDE.scope});
  });

  /* 5 秘密情報らしき文字列（コードブロックの中も見る） */
  files.forEach(f => {
    f.lines.forEach(L => {
      const sec = findSecrets(L.raw);
      if (!sec.length) return;
      edits[f.idx].mask.set(L.n, sec);
      sec.forEach(x => add({lv: x.lv, rule: 'secret', fi: f.idx, line: L.n,
        title: x.name + 'らしき文字列がある（' + maskSecret(x.value) + '）',
        detail: '指示書はリポジトリに入り、AI のサービスにも毎回送られます。本物の値なら、すぐに発行元で無効にして作り直し、指示書には環境変数の名前だけを書いてください。リポジトリの履歴に残った値は、消しても見られるおそれがあります。見本の値なら、<API_KEY> のように見本と分かる書き方にすると誤解を防げます。',
        guide: GUIDE.secret, masked: true}));
    });
  });

  /* 6 重複：同じファイルの中、または一緒に読まれる親子のファイルの間 */
  const rows = [];
  files.forEach(f => f.rules.forEach(L => {
    const norm = normSentence(L.body);
    if (norm.length >= 10) rows.push({f, L, norm, t: terms(L.body), bg: bigrams(norm)});
  }));
  const together = (a, b) => isAncestorDir(a.dir, b.dir) || isAncestorDir(b.dir, a.dir);
  const dupOf = new Map();
  /* 指摘が多すぎると一覧が読めなくなるので 60 件で止める（それだけ重複があれば、まず書き直しが要る） */
  const DUP_LIMIT = 60;
  for (let j = 0; j < rows.length && j < 2500 && dupOf.size < DUP_LIMIT; j++) {
    for (let i = 0; i < j; i++) {
      const A = rows[i], B = rows[j];
      if (!together(A.f, B.f)) continue;
      if (Math.abs(A.norm.length - B.norm.length) > Math.max(A.norm.length, B.norm.length) * 0.35) continue;
      const sim = similarity(A.norm, B.norm, A.bg, B.bg);
      if (sim < 0.7) continue;
      /* 言い回しが近くても、話題の語が違えば別の指示（「日本語で書く」と「英語で書く」など） */
      if (sim < 1 && !sameTerms(A.t, B.t)) continue;
      /* 後に読まれるほう（子のフォルダ、同じなら後の行）を重複として扱う */
      const [keep, drop] = (A.f.dir === B.f.dir ? A.f.idx < B.f.idx || (A.f.idx === B.f.idx && A.L.n < B.L.n) : isAncestorDir(A.f.dir, B.f.dir)) ? [A, B] : [B, A];
      const key = drop.f.idx + ':' + drop.L.n;
      if (dupOf.has(key) || dupOf.size >= DUP_LIMIT) continue;
      dupOf.set(key, true);
      const exact = sim === 1;
      if (exact) edits[drop.f.idx].del.add(drop.L.n);
      add({lv: exact ? 'm' : 'l', rule: 'dup', fi: drop.f.idx, line: drop.L.n, fi2: keep.f.idx, line2: keep.L.n,
        title: exact ? '同じ指示が 2 回ある' : 'ほぼ同じ指示が 2 回ある（' + Math.round(sim * 100) + '% 一致）',
        detail: (keep.f === drop.f ? '同じファイルの ' + keep.L.n + ' 行目' : keep.f.path + ' の ' + keep.L.n + ' 行目') + 'にも' + (exact ? '同じ' : 'ほぼ同じ') + '指示があります。同じことを何度も書くと読む量が増えるだけでなく、片方だけ直したときに食い違いの元になります。' + (exact ? '整理案では後のほうを消しています。' : '言い回しが違うので、整理案では消していません。どちらかにまとめてください。'),
        guide: GUIDE.dup});
    }
  }

  /* 7 食い違いの候補：同じ話題について「する」と「しない」 */
  const ruled = [];
  files.forEach(f => f.rules.forEach(L => {
    const pol = polarity(L.body);
    if (pol) ruled.push({f, L, pol, t: terms(L.body), norm: normSentence(L.body)});
  }));
  const pairs = [];
  for (let j = 0; j < ruled.length && j < 2000; j++) {
    for (let i = 0; i < j; i++) {
      const A = ruled[i], B = ruled[j];
      if (A.pol === B.pol || !together(A.f, B.f)) continue;
      const s = sharedTerms(A.t, B.t);
      if (s.score < 3 && !s.code) continue;
      pairs.push({A, B, s});
    }
  }
  pairs.sort((x, y) => y.s.score - x.s.score);
  const usedPair = new Set();
  pairs.slice(0, 60).forEach(({A, B, s}) => {
    const key = A.f.idx + ':' + A.L.n + '|' + B.f.idx + ':' + B.L.n;
    if (usedPair.has(key) || findings.filter(x => x.rule === 'conflict').length >= 30) return;
    usedPair.add(key);
    const [pos, neg] = A.pol > 0 ? [A, B] : [B, A];
    const later = isAncestorDir(A.f.dir, B.f.dir) && A.f.dir !== B.f.dir ? B : isAncestorDir(B.f.dir, A.f.dir) && A.f.dir !== B.f.dir ? A : null;
    add({lv: s.code || s.score >= 4 ? 'm' : 'l', rule: 'conflict', fi: B.f.idx, line: B.L.n, fi2: A.f.idx, line2: A.L.n,
      title: '「' + s.shared.slice(0, 3).map(t => t.replace(/^`/, '')).join('」「') + '」について、する指示としない指示がある',
      detail: 'する指示：' + pos.f.path + ' ' + pos.L.n + '行目「' + clip(pos.L.body) + '」／しない指示：' + neg.f.path + ' ' + neg.L.n + '行目「' + clip(neg.L.body) + '」。同じ話題に逆向きの指示があると、AI はどちらかを選んで従うことがあります。場面が違うだけなら、それぞれに条件（どのフォルダ・どの作業のときか）を書き足してください。' + (later ? '下のフォルダの ' + later.f.path + ' は後から読まれるので、そちらが優先されやすくなります。' : '') + '語の重なりから見つけた候補で、食い違いでないこともあります。',
      guide: GUIDE.conflict, pair: true});
  });

  /* 8 古い・混ざったコマンド（コードブロックの中も見る） */
  files.forEach(f => {
    f.lines.forEach(L => {
      OLD_COMMANDS.forEach(c => {
        if (c.re.test(L.raw)) add({lv: 'l', rule: 'old-command', fi: f.idx, line: L.n,
          title: c.name + ' を使う書き方がある', detail: c.note + ' 指示書の古いコマンドは、AI がそのまま実行して失敗したり、古い構成に戻したりする元になります。', guide: GUIDE.command});
      });
      if (HOME_PATH.test(L.raw)) add({lv: 'l', rule: 'home-path', fi: f.idx, line: L.n,
        title: '自分の端末のホームフォルダのパスが書いてある',
        detail: 'ユーザー名が見えるうえ、ほかの人の端末や CI では存在しないパスです。リポジトリのルートからの相対パスで書いてください。個人だけの設定なら、リポジトリに入れない個人用の指示書（CLAUDE.local.md など）に分けます。', guide: GUIDE.style});
    });
  });
  scopes.forEach(s => {
    const chain = files.filter(f => s.files.includes(f.path));
    [[MANAGERS, 'Node.js のパッケージマネージャー'], [PY_MANAGERS, 'Python のパッケージ管理']].forEach(([list, label]) => {
      const hits = list.map(m => {
        const at = [];
        chain.forEach(f => f.lines.forEach(L => { if (m.re.test(L.raw)) at.push({f, L}); }));
        return {name: m.name, at};
      }).filter(h => h.at.length);
      if (hits.length < 2) return;
      hits.sort((a, b) => b.at.length - a.at.length);
      const minor = hits[hits.length - 1].at[0];
      const key = 'mix:' + label + ':' + minor.f.idx + ':' + minor.L.n;
      if (findings.some(x => x.key === key)) return;
      add({lv: 'm', rule: 'mixed-command', key, fi: minor.f.idx, line: minor.L.n,
        title: label + 'のコマンドが混ざっている（' + hits.map(h => h.name + ' ' + h.at.length + 'か所').join('・') + '）',
        detail: '一緒に読まれる指示書に、' + hits.map(h => h.name).join('と') + 'のコマンドが両方あります。AI がどちらを使うか迷ったり、ロックファイルを 2 種類作ったりする元になります。実際に使っているほうにそろえてください。',
        guide: GUIDE.command});
    });
  });

  /* 9 書き方：あいまいな言い回しと、強調の多用 */
  files.forEach(f => {
    let vagueCount = 0;
    f.rules.forEach(L => {
      const m = L.body.match(VAGUE);
      if (!m || vagueCount >= 8) return;
      vagueCount++;
      add({lv: 'l', rule: 'vague', fi: f.idx, line: L.n,
        title: '「' + m[0].trim() + '」のようなあいまいな言い回し',
        detail: 'どこまでやれば良いかが人によって変わる言い方は、AI にも同じように伝わりません。数・名前・条件で書くと守られやすくなります（例：「適切にテストする」→「変更したファイルの単体テストを npm test で通す」）。', guide: GUIDE.style});
    });
    const shout = f.rules.filter(L => SHOUT.test(L.body));
    if (shout.length >= 8 && shout.length / Math.max(1, f.rules.length) > 0.25) add({lv: 'l', rule: 'shout', fi: f.idx, line: shout[0].n,
      title: '強調（必ず・絶対・MUST など）が ' + shout.length + ' 行にある',
      detail: '指示の 4 分の 1 以上に強い言葉が付いていて、どれが本当に大事かが伝わりにくくなっています。本当に外せない数個だけに絞り、ほかは普通の言い方にしてください。', guide: GUIDE.style});
  });

  /* 並べ替え：危険度、ファイルの順、行の順 */
  findings.sort((a, b) => LV_ORDER[a.lv] - LV_ORDER[b.lv] || a.fi - b.fi || a.line - b.line);
  findings.forEach(x => { x.file = files[x.fi].path; if (x.fi2 != null) x.file2 = files[x.fi2].path; });
  const counts = {h: 0, m: 0, l: 0};
  findings.forEach(x => counts[x.lv]++);

  /* 整理案：完全に同じ重複を消し、秘密らしき値を伏せる */
  const fixed = files.map(f => {
    const e = edits[f.idx];
    const src = f.text.split('\n');
    const out = [];
    src.forEach((line, i) => {
      const n = i + 1;
      if (e.del.has(n)) return;
      out.push(e.mask.has(n) ? maskLine(line, e.mask.get(n)) : line);
    });
    const text = out.join('\n');
    /* 差分の消す行でも、秘密らしき値は先頭だけを見せる（差分をコピーして貼った先に値が残らないように） */
    const shown = src.map((line, i) => e.mask.has(i + 1) ? previewLine(line, e.mask.get(i + 1)) : line);
    return {path: f.path, text, diff: text === f.text ? '' : unifiedDiff(shown, out, f.path)};
  });
  const fixedDiff = fixed.filter(x => x.diff).map(x => x.diff).join('\n\n');

  return {
    ok: true,
    files: files.map(f => ({path: f.path, dir: f.dir, lineCount: f.lineCount, bytes: f.bytes, tokens: f.tokens, ruleCount: f.rules.length, imports: f.imports, lines: f.text.split('\n')})),
    scopes, findings, counts, fixed, fixedDiff,
    alwaysTokens: scopes.length && scopes[0].dir === '' ? scopes[0].tokens : 0
  };
}
function clip(s) { return s.length > 60 ? s.slice(0, 58) + '…' : s; }

/* 結果を文章にする（コピー用）。秘密らしき値は伏せたまま */
function toText(r) {
  if (!r || !r.ok) return '';
  const out = ['サシズ点検の結果（目安です。見落としや、当てはまらない指摘がありえます）',
    '指摘：高い ' + r.counts.h + '・中くらい ' + r.counts.m + '・参考 ' + r.counts.l, ''];
  r.scopes.forEach(s => out.push((s.dir ? s.dir + '/' : 'ルート') + ' で読まれる分：約 ' + s.tokens.toLocaleString('ja-JP') + ' トークン・' + (s.bytes / 1024).toFixed(1) + ' KiB（' + s.files.join('、') + '）'));
  out.push('');
  r.findings.forEach(f => out.push('[' + LV_JA[f.lv] + '] ' + f.file + ' ' + f.line + '行目：' + f.title));
  return out.join('\n');
}

const API = {analyze, toText, estimateTokens, utf8Bytes, normPath, dirOf, isAncestorDir, readLines, polarity, terms, similarity, normSentence,
  findSecrets, maskLine, maskSecret, diffLines, unifiedDiff, LV_JA, LINE_TARGET, BYTE_BUDGET, TOKEN_LIGHT, TOKEN_HEAVY, MAX_FILES, MAX_FILE_CHARS};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.SashizuCheck = API;
})(typeof window !== 'undefined' ? window : this);
