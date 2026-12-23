/* ヒモチ計の画面：貼り付け・時間軸・書き出しの表示と、この端末への保存 */
(() => {
'use strict';
const C = window.HimochiCache, S = window.HimochiSamples;
const KEY = 'himochi-kei-v1';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const VIEWS = ['top', 'shindan', 'kekka', 'kakidashi'];
const KINDS = ['auto', 'html', 'hashed', 'static', 'image', 'api-private', 'api-public', 'other'];
const RANGE_OPTS = ['auto', '300', '900', '3600', '86400', '604800', '2592000', '31536000'];
const FMTS = ['nginx', 'apache', 'headers'];

/* 保存した状態（壊れた値なら既定値に戻す）。貼った内容は「残す」がオンのときだけ保存する */
const DEF = () => ({keep: false, kind: S.SAMPLES[0].kind, layer: 'cdn', range: 'auto', fmt: 'nginx', text: S.SAMPLES[0].text, choices: {}});
let st = DEF();
try {
  const v = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (typeof v.keep === 'boolean') st.keep = v.keep;
    if (KINDS.includes(v.kind)) st.kind = v.kind;
    if (v.layer === 'cdn' || v.layer === 'none') st.layer = v.layer;
    if (RANGE_OPTS.includes(v.range)) st.range = v.range;
    if (FMTS.includes(v.fmt)) st.fmt = v.fmt;
    if (v.choices && typeof v.choices === 'object' && !Array.isArray(v.choices)) {
      for (const t of C.TYPES) { const p = v.choices[t.id]; if (typeof p === 'string' && (C.POLICIES[p] || p === 'diagnosed')) st.choices[t.id] = p; }
    }
    if (st.keep && typeof v.text === 'string' && v.text.length <= C.MAX_CHARS) st.text = v.text;
  }
} catch (e) { st = DEF(); }
function save() {
  const o = {keep: st.keep, kind: st.kind, layer: st.layer, range: st.range, fmt: st.fmt, choices: st.choices};
  if (st.keep) o.text = st.text;
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* 保存できない環境では保存しない */ }
}

let last = null;  // 直近の診断結果

/* ---------- 画面の切り替え（# で切り替える1ページ） ---------- */
const hist = [];
function show() {
  let v = (location.hash || '#top').slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  if (v === 'kekka' && !last) { diagnose(true); if (!last) { location.replace('#shindan'); return; } }
  if (v === 'kakidashi') renderExport();
  for (const n of VIEWS) $('#v-' + n).classList.toggle('on', n === v);
  for (const a of $$('[data-nav]')) { if (a.dataset.nav === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (hist[hist.length - 1] !== v) hist.push(v);
  window.scrollTo(0, 0);
  const h = $('#v-' + v + ' h1');
  if (h && document.activeElement && document.activeElement !== document.body) { h.setAttribute('tabindex', '-1'); h.focus({preventScroll: true}); }
}
addEventListener('hashchange', show);
$$('[data-back]').forEach(b => b.addEventListener('click', () => {
  if (hist.length > 1) { hist.pop(); location.hash = '#' + hist.pop(); } else location.hash = '#top';
}));

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove('on'), 2200);
}
async function copy(text, selectEl) {
  try { await navigator.clipboard.writeText(text); toast('コピーしました'); }
  catch (e) {
    toast('コピーできませんでした。選んでコピーしてください');
    if (selectEl) { const r = document.createRange(); r.selectNodeContents(selectEl); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  }
}

/* ---------- 貼り付け ---------- */
const ta = $('#hdr');
ta.value = st.text;
$('#kind').value = st.kind; $('#layer').value = st.layer; $('#keep').checked = st.keep; $('#range').value = st.range;
$('#samples').innerHTML = S.SAMPLES.map((s, k) => `<button type="button" class="chip" data-k="${k}">${esc(s.name)}</button>`).join('');
$('#samples').addEventListener('click', e => {
  const b = e.target.closest('[data-k]');
  if (!b) return;
  const s = S.SAMPLES[Number(b.dataset.k)];
  ta.value = s.text; $('#kind').value = s.kind;
  sync(); showErr(null);
  toast('「' + s.name + '」を入れました');
});
function kindHint() {
  const h = C.parseHeaders(ta.value);
  const k = C.detectKind(h);
  $('#kindNow').textContent = $('#kind').value === 'auto' && h.order.length ? 'Content-Type からは「' + C.KIND_JA[k] + '」と見分けました' : '';
}
function sync() {
  st.text = ta.value; st.kind = $('#kind').value; st.layer = $('#layer').value; st.keep = $('#keep').checked;
  last = null; kindHint(); save();
}
ta.addEventListener('input', sync);
$('#kind').addEventListener('change', sync);
$('#layer').addEventListener('change', sync);
$('#keep').addEventListener('change', () => { sync(); toast(st.keep ? '貼った内容をこの端末に残します' : '貼った内容は残しません'); });
$('#clear').addEventListener('click', () => { ta.value = ''; sync(); ta.focus(); });
function showErr(msg) { const e = $('#err'); e.hidden = !msg; e.textContent = msg || ''; }
function diagnose(quiet) {
  const r = C.analyze(ta.value, {kind: st.kind, layer: st.layer});
  if (!r.ok) { if (!quiet) showErr(r.error); return false; }
  showErr(null); last = r; render(r); return true;
}
$('#go').addEventListener('click', () => { if (diagnose(false)) location.hash = '#kekka'; });
$('#range').addEventListener('change', () => { st.range = $('#range').value; save(); if (last) renderTimeline(last); });

/* ---------- 時間軸 ---------- */
const SEG_JA = {fresh: '新鮮', stale: '古いまま返す', revalidate: '確認', refetch: '取り直し', nostore: '保存しない'};
const SRC_JA = {'max-age': 'max-age', 's-maxage': 's-maxage', expires: 'Expires', 'expires-invalid': 'Expires（読めない値）', heuristic: '見込み（Last-Modified から）', none: '指定なし'};
function laneSummary(l) {
  if (!l.stored) return l.why === 'private' ? 'private なので保存しません（本人のブラウザだけ）' : 'no-store なので保存しません';
  const parts = [];
  if (l.noCache) parts.push('no-cache：保存するが毎回確認');
  else parts.push('新鮮 ' + C.fmtDur(l.lifetime) + '（' + SRC_JA[l.src] + '）');
  if (l.stale > 0) parts.push('古いまま返す ' + C.fmtDur(l.stale));
  else if (l.staleWhy) parts.push(l.staleWhy + ' があるので古いまま返さない');
  parts.push(l.after === 'revalidate' ? 'その後は確認（ETag・Last-Modified で 304）' : 'その後は全体を取り直す');
  if (l.immutable && l.lifetime > 0) parts.push('immutable：新鮮な間は再読み込みでも確認しない');
  if (l.sie > 0) parts.push('オリジンの障害時は ' + C.fmtDur(l.sie) + ' 古いまま返せる（stale-if-error）');
  return parts.join(' → ');
}
function renderTimeline(r) {
  const range = st.range === 'auto' ? r.range : Number(st.range);
  const pct = x => (Math.max(0, Math.min(range, x)) / range * 100);
  const lanes = r.lanes.map(l => {
    const segs = C.segments(l, range).map(s => {
      const w = pct(s.to) - pct(s.from);
      const label = w >= 14 ? SEG_JA[s.kind] + (s.kind === 'fresh' || s.kind === 'stale' ? ' ' + C.fmtDur(s.to - s.from) : '') : '';
      return `<span class="seg ${s.kind}" style="width:${w.toFixed(3)}%" title="${esc(SEG_JA[s.kind] + '：' + C.fmtDur(s.from) + '〜' + C.fmtDur(s.to))}">${esc(label)}</span>`;
    }).join('');
    const rem = !l.stored ? '' : l.noCache ? '毎回確認' : l.remaining > 0 ? 'あと ' + C.fmtDur(l.remaining) + ' 新鮮' : l.remaining + l.stale > 0 ? '期限切れ。あと ' + C.fmtDur(l.remaining + l.stale) + ' は古いまま返す' : '期限切れ';
    return `<div class="lane"><div class="lane-h"><b>${esc(l.label)}</b><span class="rem">${esc(rem)}</span></div><div class="bar">${segs}</div><p class="lane-s">${esc(laneSummary(l))}</p></div>`;
  }).join('');
  const nowAt = pct(r.age);
  const ticks = C.ticks(range).map(t => `<span style="left:${(t.at / range * 100).toFixed(2)}%">${esc(t.label)}</span>`).join('');
  const over = r.age > range ? '<p class="small">Age（' + esc(C.fmtDur(r.age)) + '）は表示の範囲より先です。</p>' : '';
  $('#tl').innerHTML = `<div class="tl-in">${lanes}<div class="now${nowAt < 12 ? ' at-start' : nowAt > 88 ? ' at-end' : ''}" style="left:${nowAt.toFixed(2)}%" aria-hidden="true"><span>いま${r.age ? '（Age ' + esc(C.fmtDur(r.age)) + '）' : ''}</span></div></div><div class="ticks">${ticks}</div>${over}<p class="small tl-note">0 はオリジンが応答を作った時点です。帯は、ブラウザや CDN がこの応答をどう扱うかの目安です。</p>`;
}

/* ---------- 結果 ---------- */
const MEANING = {
  'cache-control': 'キャッシュの方針。ブラウザと CDN の両方が読む',
  'cdn-cache-control': 'CDN だけが読む方針（対応している CDN のみ）',
  'surrogate-control': '一部の CDN が独自に読む方針',
  expires: 'この日時まで新鮮（max-age があれば使われない）',
  age: 'CDN などに置かれていた秒数。持ち時間から引かれる',
  date: '応答が作られた日時',
  etag: '中身の目印。再検証で 304 を返すのに使う',
  'last-modified': '最後に変わった日時。再検証と見込みの計算に使う',
  vary: 'この項目の値ごとにキャッシュを分ける',
  'set-cookie': 'Cookie を配る。共有キャッシュに残ると危ない',
  pragma: '古いリクエスト用。応答では効かない',
  'content-type': '中身の種類'
};
function render(r) {
  const p = r.parsed;
  $('#rMeta').textContent = 'ステータス ' + r.status + (p.status ? '' : '（行がないので 200 とみなしました）') + ' ・ ' + C.KIND_JA[r.kind] + (p.responses > 1 ? ' ・ ' + p.responses + ' 個の応答のうち最後を読みました' : '') + (p.bareValue ? ' ・ 値だけなので Cache-Control として読みました' : '');
  $('#rHead').textContent = r.headline;
  const br = r.lanes.find(l => l.id === 'browser'), cdn = r.lanes.find(l => l.id === 'cdn'), strict = r.lanes.find(l => l.id === 'cdn-strict');
  const lead = [];
  lead.push(br.stored ? (br.noCache ? 'ブラウザは保存しますが、使う前に毎回確認します。' : 'ブラウザは ' + C.fmtDur(br.lifetime) + ' 新鮮とみなし' + (br.stale ? '、その後 ' + C.fmtDur(br.stale) + ' は古いまま返しつつ取り直します。' : 'ます。')) : 'ブラウザには保存されません。');
  if (cdn) lead.push(cdn.stored ? (cdn.noCache ? 'CDN も使う前に毎回確認します。' : 'CDN は ' + C.fmtDur(cdn.lifetime) + ' 新鮮とみなし' + (cdn.stale ? '、その後 ' + C.fmtDur(cdn.stale) + ' 古いまま返す可能性があります。' : 'ます。')) : 'CDN には保存されません。');
  if (strict) lead.push('ただし s-maxage があると古い配信を止める CDN では、期限が切れたら毎回オリジンへ取りに行きます。');
  $('#rLead').textContent = lead.join('');
  const bad = r.warnings.filter(w => w.sev === 'bad').length, mid = r.warnings.filter(w => w.sev === 'mid').length;
  const kp = [];
  kp.push(['ブラウザで新鮮', br.stored ? (br.noCache ? '0秒' : C.fmtDur(br.lifetime)) : '保存しない']);
  if (cdn) kp.push(['CDN で新鮮', cdn.stored ? (cdn.noCache ? '0秒' : C.fmtDur(cdn.lifetime)) : '保存しない']);
  const ref = cdn && cdn.stored ? cdn : br;
  kp.push([(ref === cdn ? 'CDN' : 'ブラウザ') + 'の残り' + (r.age ? '（Age ' + C.fmtDur(r.age) + ' を引く）' : ''), ref.stored ? (ref.remaining > 0 ? C.fmtDur(ref.remaining) : '0秒') : '—']);
  kp.push(['警告', bad + mid ? (bad ? '要注意 ' + bad : '') + (bad && mid ? '・' : '') + (mid ? '注意 ' + mid : '') : 'なし', bad ? 'bad' : mid ? 'mid' : 'ok']);
  $('#kpi').innerHTML = kp.map(k => `<div class="${k[2] || ''}"><span>${esc(k[0])}</span><b class="big">${esc(k[1])}</b></div>`).join('');
  renderTimeline(r);
  const SEV = {bad: '要注意', mid: '注意', info: '参考', good: '良い点'};
  $('#warn').innerHTML = r.warnings.length ? r.warnings.map(w => `<div class="flag ${w.sev}"><h3><span class="tag ${w.sev}">${SEV[w.sev]}</span>${esc(w.title)}</h3><p>${esc(w.body)}</p></div>`).join('') : '<p class="card">気になる組み合わせは見つかりませんでした。</p>';
  const rows = [];
  for (const n of p.order) {
    const vals = p.headers[n];
    const show = MEANING[n] || null;
    if (!show) continue;
    for (const v of vals) rows.push(`<tr><th scope="row" data-l="ヘッダー">${esc(n)}</th><td data-l="値"><code>${esc(v.length > 160 ? v.slice(0, 160) + '…' : v)}</code></td><td data-l="意味">${esc(show)}</td></tr>`);
  }
  const others = p.order.filter(n => !MEANING[n]);
  $('#hdrs tbody').innerHTML = rows.join('') + (others.length ? `<tr><th scope="row" data-l="ヘッダー">ほか ${others.length} 件</th><td data-l="値">${esc(others.slice(0, 8).join(', '))}${others.length > 8 ? '…' : ''}</td><td data-l="意味">キャッシュの計算には使いません</td></tr>` : '');
}
function asText(r) {
  const L = ['ヒモチ計の診断結果', r.headline, ''];
  for (const l of r.lanes) L.push('■ ' + l.label + '：' + laneSummary(l));
  if (r.age) L.push('Age：' + C.fmtDur(r.age));
  L.push('');
  const SEV = {bad: '要注意', mid: '注意', info: '参考', good: '良い点'};
  for (const w of r.warnings) L.push('[' + SEV[w.sev] + '] ' + w.title);
  L.push('', '※ 貼ったヘッダーから計算した目安です。CDN の時間は設定で変わることがあります。');
  return L.join('\n');
}
$('#copyAll').addEventListener('click', () => { if (last) copy(asText(last)); });

/* ---------- 書き出し ---------- */
function renderExport() {
  if (!last) diagnose(true);
  const diag = last && last.cacheControl;
  const opts = (sel) => Object.entries(C.POLICIES).map(([id, p]) => `<option value="${id}"${sel === id ? ' selected' : ''}>${esc(p.value)}</option>`).join('') + (diag ? `<option value="diagnosed"${sel === 'diagnosed' ? ' selected' : ''}>いま診断した値：${esc(C.sanitizeValue(diag))}</option>` : '');
  $('#pol tbody').innerHTML = C.TYPES.map(t => {
    let sel = st.choices[t.id] || t.def;
    if (sel === 'diagnosed' && !diag) sel = t.def;
    const p = sel === 'diagnosed' ? null : C.POLICIES[sel];
    return `<tr><th scope="row" data-l="対象">${esc(t.ja)}</th><td data-l="方針"><select data-t="${t.id}" aria-label="${esc(t.ja)}の方針">${opts(sel)}</select></td><td data-l="理由">${esc(sel === t.def ? t.why : p ? p.ja : '診断したヘッダーの値をそのまま使う')}</td></tr>`;
  }).join('');
  renderOut();
}
function renderOut() {
  const rows = C.resolve(st.choices, last && last.cacheControl);
  const gen = {nginx: C.genNginx, apache: C.genApache, headers: C.genHeaders}[st.fmt];
  $('#out').textContent = gen(rows);
  for (const b of $$('[data-fmt]')) { const on = b.dataset.fmt === st.fmt; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
  $('#out').setAttribute('aria-labelledby', 't-' + st.fmt);
}
$('#pol').addEventListener('change', e => {
  const s = e.target.closest('select[data-t]');
  if (!s) return;
  st.choices[s.dataset.t] = s.value; save(); renderExport();
});
$$('[data-fmt]').forEach(b => b.addEventListener('click', () => { st.fmt = b.dataset.fmt; save(); renderOut(); }));
$('.tabs').addEventListener('keydown', e => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const k = FMTS.indexOf(st.fmt) + (e.key === 'ArrowRight' ? 1 : -1);
  st.fmt = FMTS[(k + FMTS.length) % FMTS.length]; save(); renderOut();
  $('#t-' + st.fmt).focus();
});
$('#copyOut').addEventListener('click', () => copy($('#out').textContent, $('#out')));

kindHint();
show();
})();
