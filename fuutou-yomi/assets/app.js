(() => {
'use strict';
const R = window.FuutouReport, C = window.FuutouRecord, L = window.FuutouLoad;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const num = n => Number(n || 0).toLocaleString('ja-JP');
const pct = (n, d) => R.pctText(n, d);

/* 読み込んだレポートは画面を閉じるまでメモリにだけ置く（保存しない） */
let loaded = {reports: [], problems: [], dup: 0};
let sum = null, cur = 0, domSel = '';

/* ---------- 例のレポート（架空のドメインと、文書用の IP アドレス） ---------- */
function sampleFiles() {
  const day = 86400, start = Math.floor(Date.UTC(2026, 11, 14) / 1000);
  const rows = k => [
    {ip: '192.0.2.10', n: 170 + k * 7, dkim: 'pass', spf: 'pass', dk: [['example.jp', 'pass']], sp: [['example.jp', 'pass']]},
    {ip: '198.51.100.25', n: 40 + k * 3, dkim: 'fail', spf: 'fail', dk: [['mailer.example.net', 'pass']], sp: [['bounce.example.net', 'pass']], env: 'bounce.example.net'},
    {ip: '198.51.100.26', n: 6 + (k % 3), dkim: 'pass', spf: 'pass', dk: [['example.jp', 'pass']], sp: [['example.jp', 'pass']]},
    {ip: '192.0.2.200', n: 3, dkim: 'pass', spf: 'fail', dk: [['example.jp', 'pass']], sp: [['forward.example.org', 'pass']], env: 'forward.example.org'},
    {ip: '203.0.113.77', n: k % 2 ? 9 : 4, dkim: 'fail', spf: 'fail', dk: [], sp: [['example.jp', 'fail']]}
  ];
  const xml = (org, k, share) => {
    const b = start + k * day;
    const recs = rows(k).map(r => {
      const n = Math.max(1, Math.round(r.n * share));
      return `<record><row><source_ip>${r.ip}</source_ip><count>${n}</count><policy_evaluated><disposition>none</disposition><dkim>${r.dkim}</dkim><spf>${r.spf}</spf></policy_evaluated></row>` +
        `<identifiers><header_from>example.jp</header_from>${r.env ? `<envelope_from>${r.env}</envelope_from>` : ''}</identifiers><auth_results>` +
        r.dk.map(d => `<dkim><domain>${d[0]}</domain><selector>s1</selector><result>${d[1]}</result></dkim>`).join('') +
        r.sp.map(s => `<spf><domain>${s[0]}</domain><scope>mfrom</scope><result>${s[1]}</result></spf>`).join('') + '</auth_results></record>';
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8"?><feedback xmlns="urn:ietf:params:xml:ns:dmarc-2.0"><version>1.0</version>` +
      `<report_metadata><org_name>${org}</org_name><email>dmarc-noreply@${org}</email><report_id>${org}-${k}</report_id><date_range><begin>${b}</begin><end>${b + day}</end></date_range></report_metadata>` +
      `<policy_published><domain>example.jp</domain><discovery_method>treewalk</discovery_method><p>none</p><np>none</np><adkim>r</adkim><aspf>r</aspf><testing>n</testing></policy_published>${recs}</feedback>`;
  };
  const files = [];
  for (let k = 0; k < 7; k++) {
    files.push(new File([xml('mail.example', k, 0.7)], `mail.example!example.jp!${start + k * day}!${start + (k + 1) * day}.xml`, {type: 'text/xml'}));
    files.push(new File([xml('inbox.example', k, 0.3)], `inbox.example!example.jp!${start + k * day}!${start + (k + 1) * day}.xml`, {type: 'text/xml'}));
  }
  return files;
}

/* ---------- 読み込み（Web Worker で。使えない環境では画面の側で） ---------- */
function setProgress(done, total) {
  const box = $('#prog');
  if (total === null) { box.hidden = true; return; }
  box.hidden = false;
  $('#progText').textContent = total ? '開いています… ' + done + ' / ' + total : '開いています…';
  $('#progBar').style.width = (total ? Math.round(done / total * 100) : 0) + '%';
}
function viaWorker(files) {
  return new Promise((ok, ng) => {
    let w;
    try { w = new Worker('assets/worker.js'); } catch (e) { ng(e); return; }
    w.onmessage = e => {
      const d = e.data || {};
      if (d.type === 'progress') setProgress(d.done, d.total);
      else if (d.type === 'done') { w.terminate(); ok(d.out); }
      else if (d.type === 'error') { w.terminate(); ng(new Error(d.msg)); }
    };
    w.onerror = e => { e.preventDefault(); w.terminate(); ng(new Error('worker')); };
    w.postMessage({files});
  });
}
let busy = false;
async function load(files) {
  if (busy || !files || !files.length) return;
  busy = true; showError(null); setProgress(0, files.length);
  let out;
  try {
    try {
      out = await viaWorker([...files]);
    } catch (e) {
      // Why not エラーで止める: file:// で開いたときや古いブラウザでは Worker が作れない。中身は同じ処理なので画面の側で続ける
      out = await L.processFiles([...files], setProgress);
    }
  } catch (e) {
    showError('読み込めませんでした：' + (e.message || ''));
    busy = false; setProgress(0, null); return;
  }
  busy = false; setProgress(0, null);
  if (!out.reports.length) {
    showError('集計レポートが見つかりませんでした。' + (out.problems[0] ? '（' + out.problems[0].name + '：' + out.problems[0].msg + '）' : ''));
    return;
  }
  loaded = out; domSel = ''; cur = 0;
  build();
  if (location.hash === '#kekka') show(); else location.hash = 'kekka';
}
function showError(msg) { const b = $('#err'); b.hidden = !msg; b.textContent = msg || ''; }

/* ---------- 集計結果 ---------- */
const KIND = {ok: '合格', part: '一部失敗', mis: 'From と不一致', none: '認証なし'};
const HINT = {
  'dkim-unaligned': ['DKIM の署名が別のドメイン', 'DKIM の署名は通っていますが、署名のドメインが From のドメインと合っていません。送信サービスで「独自ドメインの DKIM（自分のドメインでの署名）」を設定すると合格します。', 'guide/gen-in.html#service'],
  'spf-unaligned': ['SPF は通るがドメインが違う', 'SPF は合格していますが、エンベロープ（Return-Path）のドメインが From と合っていません。送信サービスの「独自の Return-Path（バウンスのドメイン）」を設定するか、DKIM で合格させます。', 'guide/gen-in.html#service'],
  'no-auth': ['認証がまったく通っていない', 'DKIM の署名も SPF の合格もありません。自分の知らない送信元なら、なりすましの可能性があります。自分の使っているサービスなら、SPF と DKIM の設定がまだです。', 'guide/gen-in.html#spoof'],
  'dkim-broken': ['自分のドメインの DKIM が失敗', '自分のドメインの署名はあるのに検証に失敗しています。途中で本文が書き換えられた（メーリングリスト・セキュリティ機器・転送）か、DNS の公開鍵が古い可能性があります。', 'guide/gen-in.html#list'],
  forward: ['転送されたメールに多い形', 'DKIM だけで合格し、SPF は失敗しています。転送やメーリングリストを通ったメールによくある形で、DKIM で合格しているので問題ありません。', 'guide/gen-in.html#forward'],
  override: ['受信側が扱いを変えた', '受信事業者が転送・メーリングリスト・テストなどの理由で、ポリシーと違う扱いをした行があります（reason）。', 'guide/yomikata.html#reason']
};
const REASON = {forwarded: '転送', sampled_out: '抽出から外した', trusted_forwarder: '信頼できる転送', mailing_list: 'メーリングリスト', local_policy: '受信側の方針', policy_test_mode: 'テスト中（t=y）', other: 'その他'};
const DISP = {none: '何もしない', pass: '合格（そのまま）', quarantine: '迷惑メールへ', reject: '受け取らない', other: 'そのほか'};

function stageHTML(st) {
  const order = ['none', 'quarantine', 'reject'];
  const stamps = order.map(p => `<span class="st${p === st.cur ? ' now' : ''}${p === st.next && (st.level === 'go') ? ' nx' : ''}">${p}</span>`).join('');
  const rate = st.legitRate === null ? '—' : pct(st.legitRate, 1);
  const lr = '自分のものらしい送信元（合格が1通でもあるか、DKIM・SPF がどこかで通っている送信元）の合格率は ' + rate + ' です。';
  let h, cls, body;
  if (st.level === 'nodata') { h = '集計できるメールがありません'; cls = 'wait'; body = 'レポートに通数のある行がありません。'; }
  else if (st.level === 'nopass') { h = 'まだ合格したメールがありません'; cls = 'wait'; body = 'どの送信元も DMARC に合格していません。まず自分の送信元に SPF と DKIM を設定し、From のドメインと合わせます。いま強い段階にすると、自分のメールも届かなくなります。'; }
  else if (st.level === 'keep') { h = 'reject のまま保てています'; cls = 'go'; body = lr + '新しい送信サービスを使い始めるときは、先に SPF・DKIM を設定してください。'; }
  else if (st.level === 'go') { h = st.next + ' へ進める目安です'; cls = 'go'; body = lr + (st.next === 'quarantine' ? 'まず p=quarantine に t=y（テスト中）を付けて受信側の扱いを1段軽くし、レポートで様子を見てから t=y を外す進め方もあります。' : 'p=reject にすると、失敗したメールは受け取られなくなります。t=y を付けて試してから進めることもできます。'); }
  else if (st.level === 'almost') { h = 'もう少しで ' + st.next + ' へ進めます'; cls = 'almost'; body = lr + '目安は ' + pct(R.GO, 1) + ' 以上です。下の「一部失敗」「From と不一致」の送信元の原因を確かめてください。'; }
  else { h = 'まだ ' + (st.cur || 'none') + ' のままが安全です'; cls = 'wait'; body = lr + 'いま進めると自分のメールの一部が届かなくなるおそれがあります。下の送信元の失敗の原因から直してください。'; }
  const extra = [];
  if (st.misaligned.sources) extra.push('DKIM・SPF は通っているのに From のドメインと合っていない送信元が ' + st.misaligned.sources + ' か所（' + num(st.misaligned.count) + ' 通）あります。自分の使う送信サービスなら、独自ドメインの設定をすると合格します。心当たりがなければ、合格率から外して考えて構いません。');
  if (st.unknown.sources && st.level !== 'nopass') extra.push('認証がまったく通っていない送信元が ' + st.unknown.sources + ' か所（' + num(st.unknown.count) + ' 通）あります。なりすましか、まだ何も設定していない自分の送信元です。自分のものがないか確かめてから進めてください。');
  if (st.few) extra.push('通数（' + R.FEW_MSGS + ' 通）か日数（' + R.FEW_DAYS + ' 日）が少ないので、目安としては弱めです。');
  if (st.testing) extra.push('レポートに t=y（テスト中）が出ています。受信側は書いたポリシーより1段軽い扱いをしています。');
  return `<div class="stamps" aria-label="いまの段階は ${esc(st.cur || '不明')}">${stamps}</div><div><h3 class="${cls}">${esc(h)}</h3><p>${esc(body)}</p>${extra.map(x => `<p class="small">${esc(x)}</p>`).join('')}<p class="small"><a href="guide/dankai.html">段階の進め方を読む</a></p></div>`;
}

function srcItem(s, k) {
  const w = s.count ? Math.round(s.pass / s.count * 100) : 0;
  return `<li><button type="button" class="si ${s.kind}" data-s="${k}" aria-pressed="${k === cur}"><span class="ip">${esc(s.ip)}</span><span class="n">${num(s.count)} 通</span>` +
    `<span class="meter" aria-hidden="true"><i style="width:${w}%"></i></span>` +
    `<span class="sub"><span class="kd">${KIND[s.kind]}</span>　合格 ${pct(s.pass, s.count)}　From: ${esc(s.headerFrom.join('、') || '—')}</span></button></li>`;
}
function bar(n, d) { const w = d ? Math.round(n / d * 100) : 0; return `<span class="bar2" aria-hidden="true"><i style="width:${w}%"></i></span>`; }
function renderDetail() {
  const box = $('#detail');
  const s = sum && sum.sources[cur];
  if (!s) { box.innerHTML = ''; return; }
  const hints = s.hints.map(h => HINT[h] ? `<li class="${h === 'no-auth' || h === 'dkim-broken' ? 'warn' : ''}"><b>${esc(HINT[h][0])}</b>${esc(HINT[h][1])} <a href="${esc(HINT[h][2])}">くわしく</a></li>` : '').join('');
  const disp = Object.keys(DISP).filter(k => s.disp[k]).map(k => DISP[k] + ' ' + num(s.disp[k])).join('、');
  box.innerHTML = `<div class="dcard ${s.kind}"><span class="small">${KIND[s.kind]}の送信元</span><h3>${esc(s.ip)}</h3>` +
    `<div class="kv"><div><b>${num(s.count)}</b>通数</div><div><b>${pct(s.pass, s.count)}</b>DMARC 合格</div><div><b>${num(s.dkimPass)}</b>DKIM で合格</div><div><b>${num(s.spfPass)}</b>SPF で合格</div></div>` +
    (hints ? `<h4>原因の推定</h4><ul class="hints">${hints}</ul>` : '') +
    `<p class="small">受信側の扱い：${esc(disp || '—')}<br>From：${esc(s.headerFrom.join('、') || '—')}<br>DKIM の署名ドメイン：${esc(s.dkimDomains.join('、') || 'なし')}<br>SPF・エンベロープのドメイン：${esc(s.spfDomains.join('、') || 'なし')}</p>` +
    `<h4>日別（UTC の日付）</h4><div class="tbl"><table><thead><tr><th scope="col">日付</th><th scope="col">通数</th><th scope="col">合格</th></tr></thead><tbody>` +
    s.byDate.map(d => `<tr><td class="mono">${esc(d.date)}</td><td class="num">${num(d.count)}</td><td class="num">${pct(d.pass, d.count)}${bar(d.pass, d.count)}</td></tr>`).join('') + '</tbody></table></div>' +
    `<h4>受信事業者別</h4><div class="tbl"><table><thead><tr><th scope="col">受信事業者</th><th scope="col">通数</th><th scope="col">合格</th></tr></thead><tbody>` +
    s.byOrg.map(o => `<tr><td>${esc(o.org)}</td><td class="num">${num(o.count)}</td><td class="num">${pct(o.pass, o.count)}${bar(o.pass, o.count)}</td></tr>`).join('') + '</tbody></table></div>' +
    `<h4>認証の内訳</h4><div class="tbl"><table><thead><tr><th scope="col">通数</th><th scope="col">From／エンベロープ</th><th scope="col">DKIM</th><th scope="col">SPF</th><th scope="col">評価</th></tr></thead><tbody>` +
    s.combos.slice(0, 30).map(c => `<tr><td class="num">${num(c.count)}</td><td>${esc(c.headerFrom || '—')}<br><span class="small">${esc(c.envFrom || '—')}</span></td><td class="mono">${esc(c.dkim)}</td><td class="mono">${esc(c.spf)}</td>` +
      `<td>DKIM ${c.dkimEval === 'pass' ? '合格' : '失敗'}・SPF ${c.spfEval === 'pass' ? '合格' : '失敗'}<br><span class="small">${esc(DISP[c.disposition] || c.disposition || '—')}${c.reasons.length ? '（' + esc(c.reasons.map(r => REASON[r] || r).join('、')) + '）' : ''}</span></td></tr>`).join('') +
    '</tbody></table></div>' + (s.combos.length > 30 ? `<p class="small">ほか ${s.combos.length - 30} 通りは省きました。</p>` : '') + '</div>';
}

const SHOW_MAX = 200;
function build() {
  sum = R.summarize(loaded.reports, domSel);
  const doms = sum.domains;
  $('#domRow').hidden = doms.length < 2;
  $('#dom').innerHTML = doms.map(d => `<option value="${esc(d.domain)}"${d.domain === sum.domain ? ' selected' : ''}>${esc(d.domain)}（${num(d.count)} 通）</option>`).join('');
  $('#rTitle').textContent = sum.domain + ' の集計結果';
  $('#rMeta').textContent = '期間：' + R.utcDate(sum.begin) + ' 〜 ' + R.utcDate(sum.end && sum.end - 1) + '（UTC）／レポート ' + sum.reports + ' 通・受信事業者 ' + sum.orgs.length + ' か所' +
    (sum.policy ? '／公開ポリシー：p=' + (sum.policy.p || '不明') + (sum.policy.sp ? ' sp=' + sum.policy.sp : '') + (sum.policy.np ? ' np=' + sum.policy.np : '') : '');
  $('#nTotal').textContent = num(sum.total);
  $('#nRate').textContent = pct(sum.pass, sum.total);
  $('#nUnknown').textContent = num(sum.stage.unknown.sources);
  $('#stage').innerHTML = stageHTML(sum.stage);
  const notes = [];
  if (sum.oldFormat) notes.push('改訂前（RFC 7489）の形式のレポートが ' + sum.oldFormat + ' 通あります。受信事業者が新しい形式に移るまでは混ざります。');
  if (sum.pctSeen.length) notes.push('古いレポートに pct=' + sum.pctSeen.join('・') + ' が出ています。pct は改訂版で廃止され、受信側は無視するようになります。試すときは t=y を使います。');
  if (loaded.dup) notes.push('同じレポートが ' + loaded.dup + ' 通重なっていたので、1 回だけ数えました。');
  $('#notes').innerHTML = notes.map(n => `<li>${esc(n)}</li>`).join('');
  $('#slist').innerHTML = sum.sources.slice(0, SHOW_MAX).map(srcItem).join('') || '<li class="small">送信元がありません。</li>';
  $('#smore').textContent = sum.sources.length > SHOW_MAX ? 'ほか ' + (sum.sources.length - SHOW_MAX) + ' か所は通数が少ないため省きました（文章でコピーすると上位 50 か所が入ります）。' : '';
  $('#orgs').innerHTML = sum.orgs.map(o => `<tr><td>${esc(o.org)}</td><td class="num">${num(o.count)}</td><td class="num">${pct(o.pass, o.count)}${bar(o.pass, o.count)}</td></tr>`).join('');
  const pr = loaded.problems;
  $('#probs').hidden = !pr.length;
  $('#probSum').textContent = '読めなかったファイル・注意（' + pr.length + ' 件）';
  $('#probList').innerHTML = pr.slice(0, 200).map(p => `<li><b>${esc(p.name)}</b>：${esc(p.msg)}</li>`).join('');
  renderDetail();
}

/* ---------- レコードの点検 ---------- */
function recBlock(title, r, extra) {
  if (!r.ok) return '';
  const items = r.findings.map(f => `<li class="${f.lv}"><span class="lv">${esc(C.LV_JA[f.lv])}</span><b>${esc(f.title)}</b><p>${esc(f.detail)}${f.guide ? ` <a href="${esc(f.guide)}">くわしく</a>` : ''}</p></li>`).join('');
  return `<h2 class="h3">${esc(title)}</h2><div class="recview">${esc(r.record)}</div>${extra || ''}` +
    (items ? `<ul class="flist">${items}</ul>` : '<p class="okline">目立つ指摘はありません。</p>');
}
function checkRecords() {
  const d = C.checkDmarc($('#dmarcIn').value, $('#domIn').value);
  const s = C.checkSpf($('#spfIn').value);
  const out = $('#recOut');
  if (!d.ok && !s.ok) { out.innerHTML = '<div class="card"><p>DMARC か SPF のレコードを貼ってください。</p></div>'; return; }
  const lk = s.ok ? `<p class="small">DNS を引く書き方（一番上の段だけ）：<b class="mono">${s.lookups}</b> / 10${s.lookupTerms && s.lookupTerms.length ? '（' + esc(s.lookupTerms.join(' ')) + '）' : ''}。include 先の中の分は数えていません。</p>` : '';
  out.innerHTML = recBlock('DMARC', d) + recBlock('SPF', s, lk) + '<p class="small">点検は貼った文字列だけを読んだ目安です。実際に DNS に登録されている値は、DNS の管理画面や各サービスの管理画面で確かめてください。</p>';
}

/* ---------- コピー ---------- */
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

/* ---------- 画面の切り替え ---------- */
const VIEWS = ['top', 'yomu', 'kekka', 'tenken'];
const TITLE = 'フウトウヨミ｜DMARC の集計レポート（XML・.gz・.zip）をブラウザの中だけで読み解く';
function show() {
  let v = (location.hash || '#top').slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  let fell = false;
  if (v === 'kekka' && !sum) { v = 'yomu'; fell = true; }
  const nr = $('#noRes'); nr.hidden = !fell; nr.textContent = fell ? 'まだ集計結果がありません。レポートを選ぶか、例のレポートを読んでください。' : '';
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $$('[data-nav]').forEach(a => { const on = a.dataset.nav === (v === 'kekka' ? 'yomu' : v); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.title = (v === 'top' ? '' : ({yomu: '集計レポートを読む', kekka: '集計結果', tenken: 'レコードの点検'}[v] + '｜')) + TITLE;
  try { window.scrollTo(0, 0); } catch (e) {}
}

/* ---------- 初期化 ---------- */
$('#file').addEventListener('change', e => { const f = e.target.files; load(f && [...f]); e.target.value = ''; });
const drop = $('#drop');
drop.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', e => {
  drop.classList.remove('over');
  const f = e.dataTransfer && e.dataTransfer.files;
  if (f && f.length) { e.preventDefault(); load([...f]); }
});
$('#sample').addEventListener('click', () => load(sampleFiles()));
$('#dom').addEventListener('change', e => { domSel = e.target.value; cur = 0; build(); });
$('#slist').addEventListener('click', e => {
  const b = e.target.closest('[data-s]'); if (!b) return;
  cur = +b.dataset.s;
  $$('#slist [data-s]').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.s === cur)));
  renderDetail();
  // 狭い画面では、詳しい内訳が一覧の下にあるので、そこまで動かす
  if (window.matchMedia('(max-width:900px)').matches) { try { $('#detail').scrollIntoView({block: 'start'}); } catch (err) {} }
});
$('#copyText').addEventListener('click', () => { if (sum) copyText(R.toText(sum)).then(() => toast('コピーしました'), () => toast('この環境ではコピーできませんでした')); });
$('#checkRec').addEventListener('click', checkRecords);
$('#recSample').addEventListener('click', () => {
  $('#domIn').value = 'example.jp';
  $('#dmarcIn').value = '"v=DMARC1; p=quarantine; pct=50; rua=mailto:dmarc@example.jp!10m," "mailto:reports@dmarc.example.net; ri=86400"';
  $('#spfIn').value = 'v=spf1 include:_spf.example.net include:mail.example.com include:send.example.org include:spf.example.info include:relay.example.biz a mx ptr ~all';
  checkRecords();
});
document.addEventListener('click', e => { if (e.target.closest('[data-back]')) { if (history.length > 1) history.back(); else location.hash = 'top'; } });
window.addEventListener('hashchange', show);
show();
})();
