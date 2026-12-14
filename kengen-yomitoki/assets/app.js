(() => {
'use strict';
const E = window.KengenEngine;
const KEY = 'kengen-yomitoki-v1';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const pretty = o => JSON.stringify(o, null, 2);

/* 例のポリシー（アカウント ID は AWS の資料で例に使われる値） */
const SAMPLES = [
  {n: '集計ジョブ用のロール', d: {Version: '2012-10-17', Statement: [
    {Sid: 'ReadReports', Effect: 'Allow', Action: ['s3:GetObject', 's3:ListBucket'], Resource: ['arn:aws:s3:::example-reports', 'arn:aws:s3:::example-reports/*']},
    {Sid: 'WriteSummary', Effect: 'Allow', Action: ['s3:PutObject', 's3:DeleteObject'], Resource: '*'},
    {Sid: 'RunTasks', Effect: 'Allow', Action: ['ecs:RunTask', 'iam:PassRole'], Resource: '*'},
    {Sid: 'Logs', Effect: 'Allow', Action: 'logs:*', Resource: 'arn:aws:logs:ap-northeast-1:111122223333:log-group:/jobs/*'}]}},
  {n: '読み取り中心（絞った例）', d: {Version: '2012-10-17', Statement: [
    {Sid: 'ReadBucket', Effect: 'Allow', Action: ['s3:GetObject', 's3:ListBucket'], Resource: ['arn:aws:s3:::example-reports', 'arn:aws:s3:::example-reports/*'], Condition: {Bool: {'aws:SecureTransport': 'true'}}},
    {Sid: 'PassOnlyTaskRole', Effect: 'Allow', Action: 'iam:PassRole', Resource: 'arn:aws:iam::111122223333:role/report-task-role', Condition: {StringEquals: {'iam:PassedToService': 'ecs-tasks.amazonaws.com'}}},
    /* グローバルなサービス（窓口が us-east-1 にある）は除く。AWS のドキュメントの例と同じ並び */
    {Sid: 'DenyOutsideTokyo', Effect: 'Deny', NotAction: ['cloudfront:*', 'iam:*', 'organizations:*', 'route53:*', 'support:*'], Resource: '*', Condition: {StringNotEquals: {'aws:RequestedRegion': 'ap-northeast-1'}}}]}},
  {n: '管理者と同じ強さ', d: {Version: '2012-10-17', Statement: {Effect: 'Allow', Action: '*', Resource: '*'}}},
  {n: 'Allow と NotAction', d: {Version: '2012-10-17', Statement: [
    {Sid: 'AllExceptIam', Effect: 'Allow', NotAction: 'iam:*', Resource: '*'}]}},
  {n: '誰でも読めるバケット', d: {Version: '2012-10-17', Statement: [
    {Sid: 'PublicRead', Effect: 'Allow', Principal: '*', Action: 's3:GetObject', Resource: 'arn:aws:s3:::example-site/*'}]}},
  {n: '信頼ポリシー', d: {Version: '2012-10-17', Statement: [
    {Effect: 'Allow', Principal: {Service: 'ecs-tasks.amazonaws.com'}, Action: 'sts:AssumeRole'}]}}
];
const OLD = {Version: '2012-10-17', Statement: [
  {Sid: 'ReadReports', Effect: 'Allow', Action: ['s3:GetObject', 's3:ListBucket'], Resource: ['arn:aws:s3:::example-reports', 'arn:aws:s3:::example-reports/*']},
  {Sid: 'WriteSummary', Effect: 'Allow', Action: ['s3:PutObject', 's3:DeleteObject'], Resource: 'arn:aws:s3:::example-summary/*'},
  {Sid: 'RunTasks', Effect: 'Allow', Action: ['ecs:RunTask'], Resource: 'arn:aws:ecs:ap-northeast-1:111122223333:task-definition/report:*'},
  {Sid: 'Logs', Effect: 'Allow', Action: ['logs:CreateLogStream', 'logs:PutLogEvents'], Resource: 'arn:aws:logs:ap-northeast-1:111122223333:log-group:/jobs/*'}]};

/* 保存した状態（壊れた値なら既定値に戻す） */
const DEF = () => ({strict: false, plain: true, keep: false, absent: false, pol: pretty(SAMPLES[0].d), old: pretty(OLD), neu: '', act: 'iam:PassRole', res: 'arn:aws:iam::111122223333:role/admin', ctx: ''});
let st = DEF();
const LIM = E.MAX_CHARS;
try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of ['strict', 'plain', 'keep', 'absent']) if (typeof v[k] === 'boolean') st[k] = v[k];
    if (st.keep) for (const k of ['pol', 'old', 'neu', 'act', 'res', 'ctx']) if (typeof v[k] === 'string' && v[k].length <= LIM) st[k] = v[k];
  }
} catch (e) { st = DEF(); }
function save() {
  const o = {strict: st.strict, plain: st.plain, keep: st.keep, absent: st.absent};
  if (st.keep) Object.assign(o, {pol: st.pol, old: st.old, neu: st.neu, act: st.act, res: st.res, ctx: st.ctx});
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* 保存できない環境では保存しない */ }
}

let last = null;  // 直近の読み下し結果
const LV = E.LV_JA;
const KIND = {identity: 'ID ベースのポリシー（ユーザー・グループ・ロールに付けるもの）として読みました。', resource: 'Principal があるため、リソースベースのポリシー（バケットポリシーなど）として読みました。', trust: 'Principal と sts:AssumeRole があるため、ロールの信頼ポリシーとして読みました。'};

function showError(err) {
  const box = $('#err');
  if (!err) { box.hidden = true; box.textContent = ''; return; }
  box.hidden = false;
  box.innerHTML = '<b>読み込めませんでした</b>：' + esc(err.msg) + (err.line ? '<br><span class="small">' + esc(err.line) + '行目 ' + esc(err.col) + '文字目のあたり</span>' : '');
  if (err.line) {
    const ta = $('#pol'), lines = ta.value.split('\n');
    let pos = 0;
    for (let k = 0; k < err.line - 1 && k < lines.length; k++) pos += lines[k].length + 1;
    pos += Math.max(0, err.col - 1);
    try { ta.focus(); ta.setSelectionRange(pos, Math.min(ta.value.length, pos + 1)); } catch (e) {}
  }
}

function renderResult(r) {
  $('#nh').textContent = r.counts.h; $('#nm').textContent = r.counts.m; $('#nl').textContent = r.counts.l;
  $('#rKind').textContent = KIND[r.kind] + '文の数：' + r.statements.length;
  $('#stmts').innerHTML = r.views.map((v, k) => {
    const s = r.statements[k];
    const eff = v.effect === 'Allow' ? '<span class="eff a">許可</span>' : v.effect === 'Deny' ? '<span class="eff d">拒否</span>' : '<span class="eff x">読めない</span>';
    return `<div class="st"><div class="hd"><span>${esc(v.sid)}</span>${eff}</div><div class="bd">` +
      `<ul class="say">${v.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` +
      `<dl class="kv"><dt>対象</dt><dd>${v.res.map(esc).join('<br>')}</dd>` +
      (v.principal ? `<dt>相手</dt><dd>${esc(v.principal)}</dd>` : '') +
      `<dt>条件</dt><dd>${v.cond.map(esc).join('<br>')}</dd></dl>` +
      (s.issues && s.issues.length ? `<p class="small warn-t">${s.issues.map(esc).join('<br>')}</p>` : '') +
      '</div></div>';
  }).join('');
  $('#risks').innerHTML = r.findings.length ? r.findings.map(f =>
    `<div class="risk ${f.lv}"><div class="lv">${esc(LV[f.lv])}・${esc(f.sid)}</div><b>${esc(f.title)}</b><p>${esc(f.detail)}</p>${f.fix ? `<pre>${esc(f.fix)}</pre>` : ''}</div>`
  ).join('') : '<p class="card">目立つ注意は見つかりませんでした。ただし、見つからないことは安全の保証ではありません。</p>';
}

function noResult(msg) {
  const box = $('#noRes');
  box.hidden = !msg; box.textContent = msg || '';
}
function run() {
  noResult(null);
  st.pol = $('#pol').value; save();
  const r = E.analyze(st.pol, {strict: st.strict, plain: st.plain});
  if (!r.ok) { showError(r.error); last = null; return; }
  showError(null);
  last = r; renderResult(r);
  if (location.hash === '#result') show(); else location.hash = 'result';
}
function ensureResult() {
  if (last) return true;
  const r = E.analyze($('#pol').value, {strict: st.strict, plain: st.plain});
  if (!r.ok) return false;
  last = r; renderResult(r); return true;
}

/* 操作で試す */
const VERDICT = {
  allow: ['a', '許可される', 'このポリシーの Allow の文に当たり、当たる Deny の文はありません。'],
  deny: ['d', '明示的に拒否される', 'Deny の文に当たりました。明示的な拒否は、ほかのどの許可よりも優先されます。'],
  implicit: ['i', '暗黙的に拒否される', '当たる Allow の文がありません。何も許可されていない操作は、既定で拒否されます。'],
  unknown: ['u', '条件しだい', '条件の結果がわからない文があります。条件のキーと値を入力すると判定できることがあります。']
};
function renderTry() {
  const out = $('#tOut');
  const r = E.analyze($('#pol').value, {strict: st.strict, plain: st.plain});
  if (!r.ok) { out.innerHTML = `<div class="err"><b>ポリシーが読めません</b>：${esc(r.error.msg)}<br><a href="#check">「読み解く」画面で直す</a></div>`; return; }
  const act = $('#tAct').value.trim();
  if (!act) { out.innerHTML = '<p class="card">操作名を入れて「判定する」を押してください。</p>'; return; }
  const pc = E.parseContext($('#tCtx').value);
  const ev = E.evaluate(r, {action: act, resource: $('#tRes').value, context: pc.map, absentMode: st.absent});
  const v = VERDICT[ev.decision];
  let note = '';
  if (ev.decision === 'implicit' && ev.denyMaybe) note = '<p class="small">条件しだいで当たる Deny の文もありますが、どちらにしても拒否になります。</p>';
  if (ev.decision === 'unknown' && ev.denyMaybe) note = '<p class="small">Allow の文には当たりますが、条件しだいで Deny の文にも当たります。</p>';
  const mark = x => x === true ? '当たる' : x === false ? '当たらない' : 'わからない';
  out.innerHTML = `<div class="verdict ${v[0]}"><span class="small">${esc(ev.action)} → ${esc(ev.resource)}</span><b>${esc(v[1])}</b><p>${esc(v[2])}</p>${note}</div>` +
    (pc.errors.length ? `<div class="err">${pc.errors.map(esc).join('<br>')}</div>` : '') +
    '<h2 class="h3">文ごとの判定</h2><div class="tbl"><table><thead><tr><th>文</th><th>効果</th><th>操作</th><th>リソース</th><th>結果</th></tr></thead><tbody>' +
    ev.trace.map(t => `<tr><td>${esc(t.sid)}</td><td>${t.effect === 'Allow' ? '許可' : t.effect === 'Deny' ? '拒否' : '-'}</td><td>${t.effect ? esc(mark(t.action)) : '-'}</td><td>${t.effect && t.action ? esc(mark(t.resource)) : '-'}</td><td>${esc(t.why)}${t.conds && t.conds.length ? '<ul class="cl">' + t.conds.map(c => `<li><code>${esc(c.op)}</code> ${esc(c.key)}：${esc(c.why)}</li>`).join('') + '</ul>' : ''}</td></tr>`).join('') +
    '</tbody></table></div><p class="small">このポリシー1つだけでの判定です。ほかのポリシーやアカウントの設定によって、実際の結果は変わります。Principal（相手）は判定に含めていません。</p>';
}

/* 見比べ */
function renderDiff() {
  st.old = $('#dOld').value; st.neu = $('#dNew').value; save();
  const d = E.diff(st.old, st.neu, {strict: st.strict, plain: st.plain});
  const out = $('#dOut');
  if (!d.ok) {
    const bad = [];
    if (!d.a.ok) bad.push('前の版：' + d.a.error.msg + (d.a.error.line ? '（' + d.a.error.line + '行目）' : ''));
    if (!d.b.ok) bad.push('新しい版：' + d.b.error.msg + (d.b.error.line ? '（' + d.b.error.line + '行目）' : ''));
    out.innerHTML = `<div class="err"><b>読み込めませんでした</b><br>${bad.map(esc).join('<br>')}</div>`;
    return;
  }
  const ST = {new: '新しく増えた文', gone: 'なくなった文', changed: '変わった文', same: '変わらない文'};
  const added = d.added.filter(f => f.lv !== 'l');
  out.innerHTML =
    `<div class="cnt two"><div class="h"><b>${added.length}</b>この変更で増える注意（高い・中）</div><div class="l"><b>${d.removed.filter(f => f.lv !== 'l').length}</b>なくなる注意（高い・中）</div></div>` +
    (added.length ? added.map(f => `<div class="risk ${f.lv}"><div class="lv">${esc(LV[f.lv])}・${esc(f.sid)}</div><b>${esc(f.title)}</b><p>${esc(f.detail)}</p></div>`).join('') : '<p class="card">この変更で増える「高い注意」「中くらい」はありません。</p>') +
    '<h2>文ごとの増減</h2>' +
    d.groups.map(g => `<div class="df"><div class="dh"><span>${esc(g.sid)}</span><span class="small">${esc(ST[g.status])}</span></div>${g.rows.map(x => `<div class="${x.t}"><span aria-hidden="true">${x.t === 'add' ? '＋' : x.t === 'del' ? '－' : '　'}</span><span class="sr">${x.t === 'add' ? '増えた：' : x.t === 'del' ? '減った：' : '同じ：'}</span>${esc(x.x)}</div>`).join('')}</div>`).join('');
}

/* コピー */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove('on'), 1800);
}
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  return new Promise((ok, ng) => {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let done = false;
    try { done = document.execCommand('copy'); } catch (e) { done = false; }
    ta.remove(); done ? ok() : ng(new Error('copy'));
  });
}

/* 画面の切り替え */
const VIEWS = ['top', 'check', 'result', 'try', 'diff'];
function show() {
  let v = (location.hash || '#top').slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  let fellBack = false;
  if (v === 'result' && !ensureResult()) { v = 'check'; fellBack = true; }
  noResult(fellBack ? ($('#pol').value.trim() ? 'まだ表示できる読み下し結果がありません。いま入っている JSON は読み取れないため、直してから「読み解く」を押してください。' : 'まだ表示できる読み下し結果がありません。ポリシーの JSON を貼り付けて「読み解く」を押してください。') : null);
  if (v === 'diff' && !$('#dNew').value.trim()) $('#dNew').value = $('#pol').value;
  if (v === 'try') renderTry();
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('[data-nav]').forEach(a => { const on = a.dataset.nav === (v === 'result' ? 'check' : v); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.title = (v === 'top' ? '' : ({check: 'ポリシーを読み解く', result: '読み下し結果', try: '操作で試す', diff: '2つの版を見比べる'}[v] + '｜')) + '権限ヨミトキ｜AWS の IAM ポリシー（JSON）を日本語で読み下して危ない書き方を示す';
  try { window.scrollTo(0, 0); } catch (e) {}
}

/* 初期化 */
$('#samples').innerHTML = SAMPLES.map((s, k) => `<button type="button" class="chip" data-sample="${k}">${esc(s.n)}</button>`).join('');
$('#pol').value = st.pol; $('#dOld').value = st.old; $('#dNew').value = st.neu;
$('#tAct').value = st.act; $('#tRes').value = st.res; $('#tCtx').value = st.ctx;
$('#strict').checked = st.strict; $('#plain').checked = st.plain; $('#keep').checked = st.keep; $('#absent').checked = st.absent;

$('#go').addEventListener('click', run);
$('#clear').addEventListener('click', () => { $('#pol').value = ''; st.pol = ''; last = null; showError(null); save(); $('#pol').focus(); });
$('#pol').addEventListener('input', () => { last = null; });
$('#samples').addEventListener('click', e => {
  const b = e.target.closest('[data-sample]'); if (!b) return;
  const s = SAMPLES[+b.dataset.sample]; if (!s) return;
  $('#pol').value = pretty(s.d); st.pol = $('#pol').value; last = null; showError(null); save();
});
for (const id of ['strict', 'plain', 'keep', 'absent']) $('#' + id).addEventListener('change', e => { st[id] = e.target.checked; last = null; save(); });
$('#tf').addEventListener('submit', e => { e.preventDefault(); st.act = $('#tAct').value; st.res = $('#tRes').value; st.ctx = $('#tCtx').value; save(); renderTry(); });
$('#dGo').addEventListener('click', renderDiff);
$('#dSwap').addEventListener('click', () => { const a = $('#dOld').value; $('#dOld').value = $('#dNew').value; $('#dNew').value = a; renderDiff(); });
$('#copy').addEventListener('click', () => {
  if (!ensureResult()) return;
  copyText(E.toText(last)).then(() => toast('コピーしました'), () => toast('この環境ではコピーできませんでした'));
});
document.addEventListener('click', e => { if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = 'top'; } });
window.addEventListener('hashchange', show);
show();
})();
