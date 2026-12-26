/* ナガレミハリ：ワークフローの点検ルール、直した例の作成、差分
   すべてブラウザの中で動き、外部へは何も送らない。Node からも require して試せる。 */
(function (root) {
'use strict';

const Y = (typeof module !== 'undefined' && module.exports) ? require('./yaml.js') : root.NagareYaml;
const {get, entry, str, isMap, isSeq, isScalar} = Y;

const LV_JA = {h: '高い', m: '中くらい', l: '参考'};
const LV_ORDER = {h: 0, m: 1, l: 2};
/* 最新の actions/checkout の大きい版（2026年12月に GitHub のリリース一覧で確認） */
const CHECKOUT_LATEST = 7;

/* GitHub の資料「Script injections」が、信用できない値の終わり方として挙げているもの。
   head_branch（workflow_run のブランチ名）は資料の一覧にないが、同じくブランチ名なので加える */
const UNTRUSTED_TAIL = ['body', 'default_branch', 'email', 'head_ref', 'label', 'message', 'name', 'page_name', 'ref', 'title', 'head_branch'];
/* まるごと toJSON などで埋め込むと、上の値を含んでしまう入れ物 */
const UNTRUSTED_OBJ = ['event', 'issue', 'pull_request', 'comment', 'review', 'review_comment', 'head_commit', 'commits', 'pages', 'discussion', 'head', 'workflow_run'];

const GUIDE = {
  injection: 'guide/script-injection.html',
  trigger: 'guide/kiken-trigger.html',
  pin: 'guide/sha-kotei.html',
  checkout: 'guide/sha-kotei.html#checkout',
  perm: 'guide/permissions.html',
  timeout: 'guide/timeout-concurrency.html',
  concurrency: 'guide/timeout-concurrency.html#concurrency',
  yaml: 'guide/script-injection.html'
};

/* ---------- 式（${{ }}）の見分け ---------- */
function findExprs(text) {
  const out = [];
  const re = /\$\{\{([\s\S]*?)\}\}/g;
  let m;
  while ((m = re.exec(text))) out.push({raw: m[0], inner: m[1].trim(), index: m.index});
  return out;
}
function untrustedRefs(inner) {
  const refs = inner.match(/\bgithub\.(?:event(?:\.[A-Za-z_][\w-]*|\[\d+\]|\.\*)*|head_ref)\b/g) || [];
  return refs.filter(r => {
    if (r === 'github.head_ref') return true;
    const segs = r.replace(/\[\d+\]/g, '').split('.');
    const last = segs[segs.length - 1];
    if (UNTRUSTED_TAIL.includes(last)) return true;
    // github.event.issue のように入れ物ごと埋めたもの（toJSON(...) など）
    return UNTRUSTED_OBJ.includes(last) && !/\.\w+\s*$/.test(inner.slice(inner.indexOf(r) + r.length).split(/[)\s,|&]/)[0]);
  });
}
function envNameFor(ref) {
  if (ref === 'github.head_ref') return 'HEAD_REF';
  const segs = ref.replace(/^github\.event\.?/, '').replace(/\[(\d+)\]/g, '_$1').split('.').filter(Boolean);
  const name = (segs.slice(-2).join('_') || 'EVENT').replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
  return /^[0-9]/.test(name) ? 'V_' + name : name;
}

/* ---------- 木の位置の道具 ---------- */
function lastLine(node) {
  if (!node) return 0;
  let m = node.line || 0;
  if (node.dashLine) m = Math.max(m, node.dashLine);
  if (node.srcLines && node.srcLines.length) m = Math.max(m, node.srcLines[node.srcLines.length - 1]);
  if (node.t === 'map') for (const it of node.items) m = Math.max(m, it.kLine, lastLine(it.v));
  if (node.t === 'seq') for (const it of node.items) m = Math.max(m, lastLine(it));
  return m;
}
function firstKeyCol(map) { return isMap(map) && map.items.length && !map.flow ? map.items[0].kCol : null; }
function indentUnit(lines) {
  for (const l of lines) { const m = /^( +)\S/.exec(l); if (m) return Math.min(m[1].length, 4); }
  return 2;
}
const sp = n => ' '.repeat(Math.max(0, n));

/* uses: の値を分ける（owner/repo/path@ref） */
function parseUses(v) {
  if (!v) return null;
  if (v.startsWith('./') || v.startsWith('docker://')) return {local: true, raw: v};
  const m = /^([^/@\s]+)\/([^/@\s]+)((?:\/[^@\s]*)?)@(.+)$/.exec(v);
  if (!m) return {bad: true, raw: v};
  return {owner: m[1], repo: m[2], path: m[3], ref: m[4], raw: v, name: m[1] + '/' + m[2]};
}
const isSha = ref => /^[0-9a-f]{40}$/i.test(ref);
const isFirstParty = u => /^(actions|github)$/i.test(u.owner);
const looksBranch = ref => /^(main|master|develop|dev|trunk|latest|head|stable|release)$/i.test(ref) || !/\d/.test(ref);

/* ---------- 点検 ---------- */
function analyze(text) {
  const p = Y.parse(text);
  if (!p.ok) return {ok: false, error: p.error};
  const doc = p.doc, lines = p.lines;
  if (!isMap(doc)) return {ok: false, error: {msg: 'ワークフローの形（キー: 値の並び）になっていません。.github/workflows にある YAML を貼り付けてください', line: doc.line || 1}};
  const jobsE = entry(doc, 'jobs');
  if (!jobsE || !isMap(jobsE.v)) {
    const isAction = entry(doc, 'runs');
    return {ok: false, error: {msg: isAction ? 'これはアクションの定義ファイル（action.yml）のようです。点検できるのは .github/workflows にあるワークフローの YAML です' : 'jobs: が見つかりません。.github/workflows にあるワークフローの YAML を貼り付けてください', line: isAction ? isAction.kLine : 1}};
  }
  const U = indentUnit(lines);
  const findings = [];
  const add = f => { f.id = 'f' + (findings.length + 1); findings.push(f); };

  /* トリガー */
  const onE = entry(doc, 'on') || entry(doc, 'true');
  const triggers = [];   // {name, line}
  if (onE) {
    const v = onE.v;
    if (isScalar(v) && v.v) for (const t of String(v.v).split(/\s*,\s*/)) triggers.push({name: t, line: v.line});
    else if (isSeq(v)) v.items.forEach(n => { if (str(n)) triggers.push({name: str(n), line: n.line}); });
    else if (isMap(v)) v.items.forEach(it => triggers.push({name: it.k, line: it.kLine}));
  }
  const has = name => triggers.some(t => t.name === name);
  const trig = name => triggers.find(t => t.name === name);

  /* ジョブと手順の一覧 */
  const jobs = jobsE.v.items.map(it => {
    const job = it.v;
    const stepsN = get(job, 'steps');
    const steps = isSeq(stepsN) ? stepsN.items.filter(isMap) : [];
    return {id: it.k, line: it.kLine, node: job, steps};
  });
  const allSteps = [];
  jobs.forEach(j => j.steps.forEach((s, k) => allSteps.push({job: j, step: s, no: k + 1})));
  const stepName = (j, s, no) => 'ジョブ「' + j.id + '」の' + (str(get(s, 'name')) ? '手順「' + str(get(s, 'name')) + '」' : no + '番目の手順');

  /* 実行に使うシェル（pwsh なら環境変数の書き方が変わる） */
  function shellOf(j, s) {
    const direct = str(get(s, 'shell'));
    if (direct) return direct;
    const jd = str(get(get(get(j.node, 'defaults'), 'run'), 'shell'));
    if (jd) return jd;
    const wd = str(get(get(get(doc, 'defaults'), 'run'), 'shell'));
    if (wd) return wd;
    const ro = get(j.node, 'runs-on');
    const roText = JSON.stringify(Y.toJS(ro) || '');
    return /windows/i.test(roText) ? 'pwsh' : 'bash';
  }

  /* 手順に環境変数を足す編集（env: があれば足し、なければ手順の最後に env: を書く） */
  function envEdits(step, pairs) {
    const envE = entry(step, 'env');
    const col = firstKeyCol(step);
    if (col == null) return null;
    if (envE && isMap(envE.v) && !envE.v.flow && envE.v.items.length) {
      const ecol = envE.v.items[0].kCol;
      const exist = new Set(envE.v.items.map(it => it.k));
      const texts = pairs.filter(([n]) => !exist.has(n)).map(([n, v]) => sp(ecol) + n + ': ' + v);
      return texts.length ? [{op: 'ins', after: lastLine(envE.v), texts}] : [];
    }
    if (envE || step.flow) return null;  // env: や手順が { } の書き方のときは、自動では直さない
    return [{op: 'ins', after: lastLine(step), texts: [sp(col) + 'env:'].concat(pairs.map(([n, v]) => sp(col + U) + n + ': ' + v))}];
  }

  /* 1. 信用できない値を run / github-script に直接埋め込む */
  for (const {job, step, no} of allSteps) {
    const runE = entry(step, 'run');
    const usesV = str(get(step, 'uses'));
    const u = parseUses(usesV);
    const scriptE = u && u.name && /^actions\/github-script$/i.test(u.name) ? entry(get(step, 'with'), 'script') : null;
    const target = runE ? runE : scriptE;
    if (!target || !isScalar(target.v) || target.v.v == null) continue;
    const kind = runE ? 'run' : 'script';
    const hits = [];
    const names = new Map();   // 式 → 環境変数名
    const used = new Set();
    const envMap = get(step, 'env');
    if (isMap(envMap)) envMap.items.forEach(it => used.add(it.k));
    for (const ln of target.v.srcLines) {
      for (const ex of findExprs(lines[ln - 1] || '')) {
        const refs = untrustedRefs(ex.inner);
        if (!refs.length) continue;
        if (!names.has(ex.inner)) {
          let base = envNameFor(refs[0]), n = base, k = 2;
          // 既にある同じ名前の環境変数が同じ値なら使い回し、違えば番号を付ける
          const same = isMap(envMap) && envMap.items.find(it => it.k === n && str(it.v) && str(it.v).replace(/\s+/g, '') === ex.raw.replace(/\s+/g, ''));
          while (!same && used.has(n)) n = base + '_' + (k++);
          used.add(n);
          names.set(ex.inner, {name: n, reuse: !!same});
        }
        hits.push({line: ln, raw: ex.raw, inner: ex.inner, index: ex.index, refs});
      }
    }
    if (!hits.length) continue;
    const shell = kind === 'run' ? shellOf(job, step) : 'js';
    const pwsh = /^(pwsh|powershell)/i.test(shell);
    const otherShell = kind === 'run' && !pwsh && !/^(bash|sh)\b/.test(shell);
    const edits = [];
    let note = '';
    if (otherShell) note = 'シェルが ' + shell + ' のため、直した例は作りませんでした。値を環境変数に入れてから、そのシェルの書き方で読み出してください。';
    else {
      for (const h of hits) {
        const line = lines[h.line - 1];
        const name = names.get(h.inner).name;
        let to;
        if (kind === 'script') {
          const before = line[h.index - 1], after = line[h.index + h.raw.length];
          if ((before === '"' || before === "'" || before === '`') && after === before) { edits.push({op: 'sub', line: h.line, from: before + h.raw + after, to: 'process.env.' + name}); continue; }
          to = inQuote(line, h.index) === '`' ? '${process.env.' + name + '}' : 'process.env.' + name;
        } else if (pwsh) {
          to = '$env:' + name;
          if (!note) note = 'PowerShell のため $env:名前 で読み出しています。単一引用符（\'）の中では展開されないので、引用符を確かめてください。';
        } else {
          // '${{ ... }}' のように単一引用符で囲んだだけのときは、引用符ごと "${名前}" にする
          if (line[h.index - 1] === "'" && line[h.index + h.raw.length] === "'" && inQuote(line, h.index - 1) === null) { edits.push({op: 'sub', line: h.line, from: "'" + h.raw + "'", to: '"${' + name + '}"'}); continue; }
          const q = inQuote(line, h.index);
          to = q === '"' ? '${' + name + '}' : q === "'" ? '\'"${' + name + '}"\'' : '"${' + name + '}"';
        }
        edits.push({op: 'sub', line: h.line, from: h.raw, to});
      }
      const pairs = [...names.entries()].filter(([, v]) => !v.reuse).map(([inner, v]) => [v.name, '${{ ' + inner + ' }}']);
      const ee = envEdits(step, pairs);
      if (ee === null) { edits.length = 0; note = (step.flow ? '手順' : 'env:') + 'が { } の書き方のため、直した例は作りませんでした。説明のとおり、値を環境変数に移してください。'; }
      else edits.push(...ee);
    }
    const exprs = [...new Set(hits.map(h => h.raw))];
    const highTrig = ['pull_request_target', 'issue_comment', 'workflow_run', 'issues', 'pull_request_review', 'pull_request_review_comment', 'discussion', 'discussion_comment'].some(has);
    add({rule: 'injection', lv: 'h', line: hits[0].line, job: job.id,
      title: (kind === 'run' ? 'run' : 'github-script の script') + ' に、外から書き換えられる値をそのまま埋め込んでいます',
      where: stepName(job, step, no),
      detail: '式 ' + exprs.join('、') + ' は、プルリクエストのタイトルや本文、ブランチ名、コメントのように、リポジトリの外の人が書ける値です。' +
        '${{ }} はシェルやスクリプトが動く前に文字として差し込まれるので、値の中に「"; コマンド」のような文字があると、そのまま命令として実行されます。' +
        (highTrig ? 'このワークフローは外の人の操作で動くトリガーを使っているため、とくに危険です。' : '') +
        '値はいったん環境変数に入れ、' + (kind === 'run' ? 'シェルの中では "$名前" のように引用符で囲んで読み出します。' : 'スクリプトの中では process.env から読み出します。'),
      fix: {edits, note}, guide: GUIDE.injection});
  }

  /* 2. 危ないトリガー */
  const prHeadRef = v => /pull_request\.head|github\.head_ref|refs\/pull\/|pull_request\.number|github\.event\.number|issue\.number|merge_commit_sha/.test(v || '');
  const prFetchRun = v => /\bgh\s+pr\s+checkout\b|\bgit\s+(fetch|pull|checkout)\b[^\n]*(pull\/|head\.(ref|sha)|head_ref|pr-?\d|\$PR)/i.test(v || '');
  function checkoutsOf(pred) {
    const out = [];
    for (const x of allSteps) {
      const u = parseUses(str(get(x.step, 'uses')));
      const w = get(x.step, 'with');
      if (u && u.name && /^actions\/checkout$/i.test(u.name)) {
        const ref = str(get(w, 'ref')), repo = str(get(w, 'repository'));
        if (pred(ref, repo)) out.push(Object.assign({line: (entry(w, 'ref') || entry(w, 'repository')).kLine}, x));
      }
      const run = str(get(x.step, 'run'));
      if (run && prFetchRun(run)) out.push(Object.assign({line: entry(x.step, 'run').kLine}, x));
    }
    return out;
  }
  function triggerSwapEdit(name, to) {
    const t = trig(name);
    if (!t) return [];
    return [{op: 're', line: t.line, re: new RegExp('\\b' + name + '\\b'), to}];
  }
  if (has('pull_request_target')) {
    const bad = checkoutsOf((ref, repo) => prHeadRef(ref) || /pull_request\.head\.repo/.test(repo || ''));
    const t = trig('pull_request_target');
    const swap = has('pull_request') ? [] : triggerSwapEdit('pull_request_target', 'pull_request');
    if (bad.length) {
      add({rule: 'trigger', lv: 'h', line: bad[0].line, job: bad[0].job.id, title: 'pull_request_target で、プルリクエストのコードを取り出しています',
        where: bad.map(b => stepName(b.job, b.step, b.no)).join('、'),
        detail: 'pull_request_target は、フォークからのプルリクエストでも、元のリポジトリの書き込みできるトークンとシークレットを持って動きます。そこでプルリクエスト側のコードを取り出して動かすと（ビルド・テスト・npm install など）、外の人のコードがシークレットを読んだり、リポジトリに書き込んだりできます。GitHub の資料が、何度も実際の乗っ取りの原因になったと書いている形です。シークレットが要らないなら pull_request に変えます。要るなら、プルリクエストのコードは pull_request で動かし、結果を受けてシークレットを使う処理は workflow_run の別のワークフローに分けます。',
        fix: {edits: swap, note: swap.length ? 'トリガーを pull_request に変えた例です。フォークからのプルリクエストでは、トークンが読み取りだけになり、シークレットも渡りません。' : ''}, guide: GUIDE.trigger});
    } else {
      add({rule: 'trigger', lv: 'm', line: t.line, title: 'pull_request_target を使っています',
        where: 'トリガー（on:）',
        detail: 'pull_request_target は、フォークからのプルリクエストでも、書き込みできるトークンとシークレットを持って動きます。このワークフローではプルリクエストのコードを取り出す書き方は見つかりませんでしたが、プルリクエストのタイトル・ブランチ名などを使う処理を足すと危険になります。シークレットや書き込みが要らないなら pull_request に変えるほうが安全です。なお GitHub は 2026年12月2日から、公開リポジトリでは pull_request_target を既定で止めています（Actions のポリシーで明示的に許可すれば動きます）。',
        fix: {edits: swap, note: swap.length ? 'シークレットや書き込みが要らない場合の例です。' : ''}, guide: GUIDE.trigger});
    }
  }
  if (has('workflow_run')) {
    const t = trig('workflow_run');
    const bad = checkoutsOf(ref => /workflow_run\.(head_sha|head_branch|pull_requests)/.test(ref || ''));
    const dl = allSteps.filter(x => { const u = parseUses(str(get(x.step, 'uses'))); const run = str(get(x.step, 'run')) || ''; return (u && u.name && /^actions\/download-artifact$/i.test(u.name)) || /\bgh\s+run\s+download\b/.test(run); });
    if (bad.length) add({rule: 'trigger', lv: 'h', line: bad[0].line, job: bad[0].job.id, title: 'workflow_run で、元のワークフローのコードを取り出しています',
      where: bad.map(b => stepName(b.job, b.step, b.no)).join('、'),
      detail: 'workflow_run は、元のワークフローがフォークのプルリクエストで動いたときでも、このリポジトリのシークレットと書き込みできるトークンを持って動きます。元のワークフローのコミット（head_sha など）を取り出して実行すると、外の人のコードを強い権限で動かすことになります。取り出す場合は、中身をデータとして読むだけにして、実行しないでください。',
      fix: {edits: [], note: ''}, guide: GUIDE.trigger});
    else if (dl.length) add({rule: 'trigger', lv: 'm', line: entry(dl[0].step, 'uses') ? entry(dl[0].step, 'uses').kLine : dl[0].step.line, job: dl[0].job.id, title: 'workflow_run で、元のワークフローの成果物（artifact）を取り込んでいます',
      where: dl.map(b => stepName(b.job, b.step, b.no)).join('、'),
      detail: '成果物は、元のワークフローの中で外の人のコードが作った可能性があります。GitHub の資料も、ほかのワークフローが上げた成果物は信用できないデータとして扱うよう書いています。取り込んだファイルを実行したり、中の文字を run にそのまま埋め込んだりしないでください。決まった形（数字だけなど）かを確かめてから使います。',
      fix: {edits: [], note: ''}, guide: GUIDE.trigger});
    else add({rule: 'trigger', lv: 'l', line: t.line, title: 'workflow_run を使っています',
      where: 'トリガー（on:）',
      detail: 'workflow_run は、元のワークフローより強い権限（シークレット・書き込みできるトークン）で動きます。元のワークフローのブランチ名や成果物を使う処理を足すときは、外の人が書ける値として扱ってください。',
      fix: {edits: [], note: ''}, guide: GUIDE.trigger});
  }
  if (has('issue_comment')) {
    const t = trig('issue_comment');
    const bad = checkoutsOf(ref => prHeadRef(ref));
    const guarded = JSON.stringify(Y.toJS(doc)).match(/author_association|github\.actor\b|github\.triggering_actor|getCollaboratorPermissionLevel|collaborators\//);
    if (bad.length) add({rule: 'trigger', lv: 'h', line: bad[0].line, job: bad[0].job.id, title: 'issue_comment で、プルリクエストのコードを取り出しています',
      where: bad.map(b => stepName(b.job, b.step, b.no)).join('、'),
      detail: 'issue_comment はコメントを書ける人なら誰でも動かせて、既定のブランチの権限（シークレット・書き込みできるトークン）で動きます。コメントをきっかけにプルリクエストのコードを取り出して実行すると、外の人のコードが強い権限で動きます。動かす前にコメントした人の権限（author_association など）を確かめ、コードはデータとして読むだけにしてください。',
      fix: {edits: [], note: ''}, guide: GUIDE.trigger});
    else add({rule: 'trigger', lv: guarded ? 'l' : 'm', line: t.line, title: guarded ? 'issue_comment を使っています（コメントした人の確認あり）' : 'issue_comment で、コメントした人を確かめずに動きます',
      where: 'トリガー（on:）',
      detail: 'issue_comment は、公開リポジトリならコメントを書ける人なら誰でも動かせて、シークレットと書き込みできるトークンを持って動きます。' + (guarded ? 'コメントした人を確かめる書き方は見つかりましたが、すべてのジョブにかかっているかを確かめてください。' : 'コマンドのように使うなら、ジョブの if: でコメントした人の立場（github.event.comment.author_association が OWNER・MEMBER・COLLABORATOR など）を確かめてから動かしてください。') + 'コメントの本文は外の人が書ける値です。',
      fix: {edits: [], note: '', snippet: guarded ? '' : "if: contains(fromJSON('[\"OWNER\", \"MEMBER\", \"COLLABORATOR\"]'), github.event.comment.author_association)"}, guide: GUIDE.trigger});
  }

  /* 3. actions/checkout の版と認証情報の残し方 */
  const checkoutFix = new Map();   // step → 版の書き換えをするか
  for (const {job, step, no} of allSteps) {
    const usesE = entry(step, 'uses');
    const u = usesE && parseUses(str(usesE.v));
    if (!u || !u.name || !/^actions\/checkout$/i.test(u.name)) continue;
    const w = get(step, 'with');
    const pc = str(get(w, 'persist-credentials'));
    const m = /^v(\d+)/i.exec(u.ref);
    const old = m && +m[1] < CHECKOUT_LATEST;
    const keep = pc == null || !/^false$/i.test(pc);
    if (!old && !keep) continue;
    const edits = [];
    if (old) { edits.push({op: 're', line: usesE.v.srcLines[0], re: /(actions\/checkout)@v\d+[\w.]*/i, to: '$1@v' + CHECKOUT_LATEST}); checkoutFix.set(step, true); }
    if (step.flow) { /* { } の書き方の手順には、行を足す例を作らない */ } else if (keep && pc == null) {
      const withE = entry(step, 'with');
      if (withE && isMap(withE.v) && !withE.v.flow && withE.v.items.length) edits.push({op: 'ins', after: lastLine(withE.v), texts: [sp(withE.v.items[0].kCol) + 'persist-credentials: false']});
      else if (!withE) { const col = firstKeyCol(step); edits.push({op: 'ins', after: lastLine(step), texts: [sp(col) + 'with:', sp(col + U) + 'persist-credentials: false']}); }
    } else if (keep) {
      const pcE = entry(w, 'persist-credentials');
      edits.push({op: 're', line: pcE.v.line, re: /(persist-credentials:\s*)\S+/, to: '$1false'});
    }
    const parts = [];
    if (old) parts.push('actions/checkout の大きい版が ' + m[0] + ' です。最新の大きい版は v' + CHECKOUT_LATEST + '（2026年12月確認）で、v' + CHECKOUT_LATEST + ' では pull_request_target・workflow_run でフォークのプルリクエストを取り出すことを既定で止めるようになりました。版を上げるときは、リリースの説明で変わった点を確かめてください。');
    if (keep) parts.push('persist-credentials を false にしていないため、取り出したあともトークンが手元の設定に残り、後の手順（ほかのアクションやスクリプト）から使えます。あとで git push などをしないなら false にします。');
    add({rule: 'checkout', lv: 'l', line: usesE.kLine, job: job.id, title: old && keep ? 'actions/checkout の版が古く、トークンを残す設定です' : old ? 'actions/checkout の版が古いです' : 'actions/checkout がトークンを残す設定です',
      where: stepName(job, step, no), detail: parts.join(''), fix: {edits, note: ''}, guide: GUIDE.checkout});
  }

  /* 4. タグやブランチでの指定（コミットの SHA で固定していない） */
  const usesList = [];
  for (const {job, step, no} of allSteps) { const e = entry(step, 'uses'); if (e) usesList.push({e, job, where: stepName(job, step, no), step}); }
  for (const j of jobs) { const e = entry(j.node, 'uses'); if (e) usesList.push({e, job: j, where: 'ジョブ「' + j.id + '」（再利用するワークフロー）'}); }
  for (const {e, job, where, step} of usesList) {
    const u = parseUses(str(e.v));
    if (!u || u.local || u.bad || isSha(u.ref)) continue;
    const first = isFirstParty(u), branch = looksBranch(u.ref);
    const lv = first ? 'l' : branch ? 'h' : 'm';
    const ln = e.v.srcLines[0];
    const hasComment = Y.stripComment(lines[ln - 1]) !== lines[ln - 1].replace(/\s+$/, '');
    const label = step && checkoutFix.has(step) ? 'v' + CHECKOUT_LATEST : u.ref;
    const edits = [{op: 're', line: ln, re: /(uses:\s*["']?[^@\s"'#,[\]{}]+)@[^\s"'#,[\]{}]+/, to: '$1@<コミットのSHA（40桁）>'}];
    if (!hasComment) edits.push({op: 'tail', line: ln, text: '  # ' + label});
    add({rule: 'pin', lv, line: e.kLine, job: job.id,
      title: (branch ? 'ブランチ（' + u.ref + '）' : 'タグ（' + u.ref + '）') + 'で ' + u.name + ' を指定しています',
      where,
      detail: (branch ? 'ブランチを指定すると、相手のリポジトリに新しいコミットが入るたびに、確かめていないコードがそのまま動きます。' : 'タグは、相手のリポジトリを乗っ取った人があとから付け替えたり消したりできます。') +
        (first ? 'GitHub が作っているアクションなので急ぎではありませんが、' : '') +
        'コミットの SHA（40桁）で固定すると、確かめた版だけが動きます。SHA はアクションのリポジトリ（フォークではなく本家）のリリースの画面で確かめ、版をコメントで残すと読みやすくなります。',
      fix: {edits, note: 'SHA は自動では調べられないため、<コミットのSHA（40桁）> の所を、確かめた SHA に置き換えてください。'}, guide: GUIDE.pin});
  }

  /* 5. permissions（GITHUB_TOKEN の権限） */
  const topPermE = entry(doc, 'permissions');
  const jobsWithoutPerm = jobs.filter(j => !entry(j.node, 'permissions'));
  const permWriteAll = (e, whereText, job, flow) => {
    const col = e.kCol;
    add({rule: 'perm', lv: 'h', line: e.kLine, job, title: 'permissions: write-all で、トークンにすべての書き込み権限を渡しています',
      where: whereText,
      detail: 'write-all は、コードやリリース、パッケージ、Issue などすべてに書き込める権限です。手順のどれか（使っているアクションを含む）が乗っ取られたとき、被害がリポジトリ全体に広がります。必要な権限だけを書き、書いていない権限は自動で none（なし）になります。',
      fix: flow ? {edits: [], note: 'ジョブが { } の書き方のため、直した例は作りませんでした。'} : {edits: [{op: 're', line: e.kLine, re: /(permissions:)\s*write-all\b/, to: '$1'}, {op: 'ins', after: e.kLine, texts: [sp(col + U) + 'contents: read']}], note: 'ほかに必要な権限（pull-requests: write など）があれば足してください。'}, guide: GUIDE.perm});
  };
  if (topPermE && str(topPermE.v) === 'write-all') permWriteAll(topPermE, 'ワークフロー全体', null);
  for (const j of jobs) { const e = entry(j.node, 'permissions'); if (e && str(e.v) === 'write-all') permWriteAll(e, 'ジョブ「' + j.id + '」', j.id, j.node.flow); }
  if (!topPermE && jobsWithoutPerm.length) {
    add({rule: 'perm', lv: 'm', line: jobsE.kLine, title: 'permissions を書いていません',
      where: jobsWithoutPerm.length === jobs.length ? 'ワークフロー全体' : 'ジョブ ' + jobsWithoutPerm.map(j => '「' + j.id + '」').join(''),
      detail: 'permissions を書かないと、トークンの権限はリポジトリや組織の設定の既定値になり、設定によっては書き込みまでできます。ワークフローの先頭で読み取りだけ（contents: read）にしておき、書き込みが要るジョブだけ、そのジョブの permissions で足すのが安全です。',
      fix: {edits: [{op: 'ins', after: jobsE.kLine - 1, texts: ['permissions:', sp(U) + 'contents: read', '']}], note: '書き込みが要るジョブには、ジョブの下に permissions を書いて必要な権限だけを足してください（ジョブに書くと、ワークフローの先頭の設定は使われません）。'}, guide: GUIDE.perm});
  }
  if (topPermE && isMap(topPermE.v) && jobs.length >= 2) {
    const writes = topPermE.v.items.filter(it => /^write$/i.test(str(it.v) || '')).map(it => it.k);
    if (writes.length) add({rule: 'perm', lv: 'l', line: topPermE.kLine, title: 'ワークフロー全体に書き込みの権限を付けています',
      where: 'ワークフロー全体',
      detail: writes.join('・') + ' の書き込みが、すべてのジョブ（' + jobs.length + '個）に付きます。書き込みが要るジョブが一部だけなら、先頭は読み取りだけにして、そのジョブの permissions で足すと、ほかのジョブが乗っ取られたときの被害を小さくできます。',
      fix: {edits: [], note: ''}, guide: GUIDE.perm});
  }

  /* 6. timeout-minutes */
  for (const j of jobs) {
    if (!isMap(j.node) || entry(j.node, 'uses') || entry(j.node, 'timeout-minutes')) continue;
    const ro = entry(j.node, 'runs-on');
    if (!ro) continue;
    add({rule: 'timeout', lv: 'l', line: j.line, job: j.id, title: 'ジョブ「' + j.id + '」に timeout-minutes がありません',
      where: 'ジョブ「' + j.id + '」',
      detail: '止まったまま進まないジョブは、GitHub のランナーでは上限の 6 時間まで動き続け、その分の時間を使います。ふだんかかる時間に余裕を足した分（例: 15 分）を timeout-minutes に書くと、早めに失敗として止まります。',
      fix: j.node.flow ? {edits: [], note: 'ジョブが { } の書き方のため、直した例は作りませんでした。timeout-minutes: 15 のように足してください。'} : {edits: [{op: 'ins', after: lastLine(ro.v) || ro.kLine, texts: [sp(ro.kCol) + 'timeout-minutes: 15']}], note: '15 分は例です。ふだんの実行時間を見て決めてください。'}, guide: GUIDE.timeout});
  }

  /* 7. concurrency */
  const anyConc = entry(doc, 'concurrency') || jobs.some(j => entry(j.node, 'concurrency'));
  if (!anyConc && ['push', 'pull_request', 'pull_request_target'].some(has)) {
    add({rule: 'concurrency', lv: 'l', line: jobsE.kLine, title: 'concurrency がありません',
      where: 'ワークフロー全体',
      detail: '同じブランチやプルリクエストに続けて push すると、古い実行も最後まで動き、時間を使います。デプロイが同時に2つ走ると、古いほうがあとから終わって上書きすることもあります。concurrency で同じグループの実行を1つにまとめます。下の例は、プルリクエストでは古い実行を取り消し、それ以外（デプロイなど）は途中で止めずに順番を待たせる書き方です。',
      fix: {edits: [{op: 'ins', after: jobsE.kLine - 1, texts: ['concurrency:', sp(U) + 'group: ${{ github.workflow }}-${{ github.ref }}', sp(U) + "cancel-in-progress: ${{ github.event_name == 'pull_request' }}", '']}], note: ''}, guide: GUIDE.concurrency});
  }

  /* YAML の書き方の注意（重複キー） */
  for (const w of p.warnings) add({rule: 'yaml', lv: 'm', line: w.line, title: '同じキーが2回あります', where: w.line + '行目', detail: w.msg + '。どちらか片方にまとめてください。', fix: {edits: [], note: ''}, guide: ''});

  findings.sort((a, b) => LV_ORDER[a.lv] - LV_ORDER[b.lv] || a.line - b.line);
  const counts = {h: 0, m: 0, l: 0};
  findings.forEach(f => { counts[f.lv]++; f.diff = f.fix.edits.length ? unifiedDiff(lines, applyEdits(lines, f.fix.edits)) : ''; });
  // まとめて直した例（checkout の版 → SHA の順に重ねる）
  const ORDER = ['injection', 'trigger', 'checkout', 'pin', 'perm', 'timeout', 'concurrency', 'yaml'];
  const all = [];
  ORDER.forEach(r => findings.filter(f => f.rule === r).sort((a, b) => a.line - b.line).forEach(f => all.push(...f.fix.edits)));
  const fixed = applyEdits(lines, all);
  return {ok: true, findings, counts, triggers: triggers.map(t => t.name), jobs: jobs.map(j => j.id), lines, fixedText: fixed.join('\n'), fixedDiff: unifiedDiff(lines, fixed)};
}

/* 行の中で、位置 pos がどの引用符の中にあるか（シェルの ' と "、JavaScript の ` を大まかに数える） */
function inQuote(line, pos) {
  let q = null;
  for (let k = 0; k < pos; k++) {
    const c = line[k];
    if (q === '"' && c === '\\') { k++; continue; }
    if (q) { if (c === q) q = null; continue; }
    if (c === '\\') { k++; continue; }
    if (c === '"' || c === "'" || c === '`') q = c;
  }
  return q;
}

/* ---------- 編集の適用と差分 ---------- */
function applyEdits(lines, edits) {
  const cur = lines.slice();
  const ins = new Map();   // 行番号 → 後ろに足す行
  for (const e of edits) {
    if (e.op === 'ins') { if (!ins.has(e.after)) ins.set(e.after, []); ins.get(e.after).push(...e.texts); continue; }
    const k = e.line - 1;
    if (k < 0 || k >= cur.length) continue;
    if (e.op === 'sub') { const at = cur[k].indexOf(e.from); if (at >= 0) cur[k] = cur[k].slice(0, at) + e.to + cur[k].slice(at + e.from.length); }
    else if (e.op === 're') cur[k] = cur[k].replace(e.re, e.to);
    else if (e.op === 'tail') cur[k] = cur[k].replace(/\s+$/, '') + e.text;
  }
  const out = [];
  if (ins.has(0)) out.push(...ins.get(0));
  cur.forEach((l, k) => { out.push(l); if (ins.has(k + 1)) out.push(...ins.get(k + 1)); });
  // 最後の行が空でファイルが終わるとき、足した行がその空行の後ろに来ないようにする
  return out;
}

/* 行ごとの差分（Myers の方法）。共通の頭と尻を先に外して、間だけを比べる */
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

function unifiedDiff(a, b, ctx) {
  ctx = ctx == null ? 2 : ctx;
  const ops = diffLines(a, b);
  if (!ops.some(o => o[0] !== '=')) return '';
  const out = ['--- 元のワークフロー', '+++ 直した例'];
  let ai = 0, bi = 0, k = 0;
  const pos = ops.map(o => { const r = {o, ai, bi}; if (o[0] !== '+') ai++; if (o[0] !== '-') bi++; return r; });
  while (k < pos.length) {
    while (k < pos.length && pos[k].o[0] === '=') k++;
    if (k >= pos.length) break;
    let start = Math.max(0, k - ctx), end = k;
    // 変更の塊を、間の同じ行が ctx*2 以下ならつなげる
    for (;;) {
      while (end < pos.length && pos[end].o[0] !== '=') end++;
      let n = end;
      while (n < pos.length && pos[n].o[0] === '=' && n - end < ctx * 2 + 1) n++;
      if (n < pos.length && pos[n].o[0] !== '=' && n - end <= ctx * 2) { end = n; continue; }
      break;
    }
    const stop = Math.min(pos.length, end + ctx);
    const chunk = pos.slice(start, stop);
    const aLen = chunk.filter(c => c.o[0] !== '+').length, bLen = chunk.filter(c => c.o[0] !== '-').length;
    out.push('@@ -' + (pos[start].ai + (aLen ? 1 : 0)) + ',' + aLen + ' +' + (pos[start].bi + (bLen ? 1 : 0)) + ',' + bLen + ' @@');
    chunk.forEach(c => out.push((c.o[0] === '=' ? ' ' : c.o[0]) + c.o[1]));
    k = stop;
  }
  return out.join('\n');
}

/* 結果を文章にする（コピー用） */
function toText(r) {
  if (!r || !r.ok) return '';
  const out = ['ナガレミハリの点検結果（目安です。見落としがありえます。安全の保証ではありません）', '指摘：高い ' + r.counts.h + '・中くらい ' + r.counts.m + '・参考 ' + r.counts.l, ''];
  r.findings.forEach(f => out.push('[' + LV_JA[f.lv] + '] ' + f.line + '行目 ' + f.where + '：' + f.title));
  return out.join('\n');
}

const API = {analyze, applyEdits, diffLines, unifiedDiff, toText, findExprs, untrustedRefs, envNameFor, parseUses, inQuote, LV_JA, CHECKOUT_LATEST, UNTRUSTED_TAIL};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.NagareRules = API;
})(typeof window !== 'undefined' ? window : this);
