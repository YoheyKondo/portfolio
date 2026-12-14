(() => {
'use strict';
const I = window.ITJ;
const KEY = 'itajikan-v1', CKEY = 'itajikan-check-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let st;
try { st = I.normState(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { st = I.defaults(); }
let chk = { sig: '', done: [] };
try { const v = JSON.parse(localStorage.getItem(CKEY) || 'null'); if (v && typeof v.sig === 'string' && Array.isArray(v.done)) chk = { sig: v.sig, done: v.done.map(Boolean) }; } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };
const saveChk = () => { try { localStorage.setItem(CKEY, JSON.stringify(chk)); } catch (e) {} };

/* ---------- トップの見本 ---------- */
function renderHero() {
  const x = I.compute(I.defaults());
  $('#heroHd').textContent = '飲み会 ' + I.clock(x.w.s) + '〜' + I.clock(x.w.e);
  $('#heroSum').textContent = I.yen(x.total) + '・' + x.rows.length + '人';
  const mid = I.clock(x.w.s + Math.round(x.w.dur / 2));
  $('#heroTl').innerHTML = x.rows.map(r => `<span>${esc(r.n)}</span><span class="bar"><i class="${r.d ? '' : 'nd'}" style="left:${r.startFrac * 100}%;width:${r.lenFrac * 100}%"></i></span><span class="yen">${I.yen(r.amt)}</span>`).join('') +
    `<span></span><span class="ax"><span>${I.clock(x.w.s)}</span><span>${mid}</span><span>${I.clock(x.w.e)}</span></span><span></span>`;
}

/* ---------- 入力 ---------- */
const MODE_HINT = {
  kanji: '幹事以外の人を丸め単位にそろえ、会計との差額を幹事が払います。合計は会計とぴったり合います。',
  even: '全員を1円単位で計算します。割り切れない数円は、端数の大きい人から1円ずつ足します。',
  pool: '全員を丸め単位に切り上げます。会計より多く集まった分は、幹事が預かって次回に回す想定です。'
};
function renderSettings() {
  $('#title').value = st.title; $('#total').value = st.total || '';
  $('#st').value = st.st; $('#en').value = st.en;
  ['base', 'soft', 'mode', 'unit', 'dir'].forEach(k => { $('#' + k).value = String(st[k]); });
  renderModeUi();
}
function renderModeUi() {
  $('#unitBox').hidden = st.mode === 'even';
  $('#dirBox').hidden = st.mode !== 'kanji';
  $('#modeHint').textContent = MODE_HINT[st.mode];
}
const kOpts = k => I.KS.map(v => `<option value="${v}"${v === k ? ' selected' : ''}>傾斜 ${I.kLabel(v)}</option>`).join('');
function renderP() {
  const one = st.P.length <= 1;
  $('#pp').innerHTML = st.P.map((p, i) => `<div class="pp">
    <div><label class="l" for="n${i}">名前</label><input id="n${i}" data-i="${i}" data-f="n" maxlength="20" autocomplete="off" placeholder="参加者${i + 1}" value="${esc(p.n)}"></div>
    <div><label class="l" for="a${i}">来た</label><input id="a${i}" type="time" data-i="${i}" data-f="a" value="${esc(p.a)}"></div>
    <div><label class="l" for="l${i}">帰った</label><input id="l${i}" type="time" data-i="${i}" data-f="l" value="${esc(p.l)}"></div>
    <div class="x">
      <select data-i="${i}" data-f="d" aria-label="${esc(p.n || '参加者' + (i + 1))}の飲み物"><option value="1"${p.d ? ' selected' : ''}>飲む</option><option value="0"${p.d ? '' : ' selected'}>飲まない</option></select>
      <select data-i="${i}" data-f="k" aria-label="${esc(p.n || '参加者' + (i + 1))}の傾斜">${kOpts(p.k)}</select>
      <label class="radio"><input type="radio" name="org" value="${i}"${st.org === i ? ' checked' : ''}>幹事</label>
      <button class="del" data-del="${i}"${one ? ' disabled' : ''} aria-label="${esc(p.n || '参加者' + (i + 1))}を削除">削除</button>
    </div></div>`).join('');
  $('#pCount').textContent = st.P.length + '人';
  $('#addp').disabled = $('#add5').disabled = st.P.length >= I.MAX_PEOPLE;
}
function addPeople(k) {
  for (let j = 0; j < k && st.P.length < I.MAX_PEOPLE; j++) st.P.push({ n: '', a: st.st, l: st.en, d: true, k: 10 });
  save(); renderP();
}
function showErr(list) { $('#err').innerHTML = list.map(e => `<p>${esc(e)}</p>`).join(''); }

/* ---------- 結果 ---------- */
let X = null;
function current() { X = I.compute(st); return X; }
function renderResult() {
  const x = current();
  if (!x.ok) { showErr(x.errs); location.replace('#input'); return false; }
  $('#sumT').textContent = I.yen(x.sum);
  $('#sumN').textContent = x.rows.length + '人・会計 ' + I.yen(x.total) + (x.surplus ? '（余り ' + I.yen(x.surplus) + '）' : '');
  $('#warns').innerHTML = x.warns.map(w => `<p>${esc(w)}</p>`).join('');
  $('#res').innerHTML = x.rows.map(r => `<li><span class="nm">${esc(r.n)}${r.org ? '<span class="tag">幹事</span>' : ''}</span><span class="yen">${I.yen(r.amt)}</span><span class="b" aria-hidden="true"><i class="${r.d ? '' : 'nd'}" style="left:${r.startFrac * 100}%;width:${r.lenFrac * 100}%"></i></span><span class="why">${esc(I.clock(r.from) + '〜' + I.clock(r.to) + '・' + I.why(r))}</span></li>`).join('');
  $('#note').textContent = I.ruleText(x.S) + I.remText(x);
  $('#share').textContent = I.shareText(x);
  $('#copied').textContent = '';
  return true;
}
function renderCollect() {
  const x = current();
  if (!x.ok) { showErr(x.errs); location.replace('#input'); return; }
  const sig = I.sigOf(x);
  if (chk.sig !== sig) { chk = { sig, done: [] }; saveChk(); }
  $('#chk').innerHTML = x.rows.map((r, i) => `<li class="${chk.done[i] ? 'done' : ''}"><input type="checkbox" id="c${i}" data-c="${i}"${chk.done[i] ? ' checked' : ''}><label class="nm" for="c${i}">${esc(r.n)}${r.org ? '<span class="tag">幹事</span>' : ''}</label><span class="yen">${I.yen(r.amt)}</span></li>`).join('');
  const got = x.rows.reduce((a, r, i) => a + (chk.done[i] ? r.amt : 0), 0);
  const left = x.rows.filter((r, i) => !chk.done[i]).length;
  $('#got').textContent = I.yen(got);
  $('#left').textContent = left ? '残り ' + I.yen(x.sum - got) + '・' + left + '人' : '全員そろいました' + (x.surplus ? '（会計より ' + I.yen(x.surplus) + ' 多く集まっています）' : '');
  $('#copied2').textContent = '';
}

/* ---------- コピー ---------- */
function copyText(txt, out) {
  const done = m => { $(out).textContent = m; };
  const fallback = () => {
    try {
      const ta = document.createElement('textarea'); ta.value = txt; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand && document.execCommand('copy'); ta.remove();
      done(ok ? 'コピーしました' : 'コピーできませんでした（文章を長押しして選択してください）');
    } catch (e) { done('コピーできませんでした（文章を長押しして選択してください）'); }
  };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => done('コピーしました'), fallback);
    else fallback();
  } catch (e) { fallback(); }
}

/* ---------- 画面の切り替え ---------- */
const VIEWS = ['top', 'input', 'result', 'collect'];
function show() {
  let v = location.hash.slice(1);
  if (!VIEWS.includes(v)) v = 'top';
  if (v === 'result' && !renderResult()) return;
  if (v === 'collect') { renderCollect(); if (!X || !X.ok) return; }
  if (v === 'input') { renderSettings(); renderP(); }
  document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  const nv = v === 'top' ? 'top' : 'input';
  document.querySelectorAll('nav a[data-nav]').forEach(a => { if (a.dataset.nav === nv) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  window.scrollTo(0, 0);
}

/* ---------- 操作 ---------- */
document.addEventListener('input', e => {
  const t = e.target;
  if (t.closest('#pp') && t.dataset.f === 'n') { st.P[+t.dataset.i].n = t.value.slice(0, 20); save(); return; }
  if (t.id === 'title') { st.title = t.value.slice(0, 30); save(); return; }
  if (t.id === 'total') { const v = Math.floor(Number(t.value)); st.total = Number.isFinite(v) ? Math.max(0, Math.min(99999999, v)) : 0; save(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.closest('#pp')) {
    if (t.name === 'org') { st.org = +t.value; save(); return; }
    const p = st.P[+t.dataset.i]; if (!p) return;
    if (t.dataset.f === 'a' || t.dataset.f === 'l') { if (I.toM(t.value) != null) p[t.dataset.f] = t.value; else t.value = p[t.dataset.f]; }
    if (t.dataset.f === 'd') p.d = t.value === '1';
    if (t.dataset.f === 'k') p.k = +t.value;
    save(); return;
  }
  if (t.id === 'st' || t.id === 'en') {
    const k = t.id, old = st[k];
    if (I.toM(t.value) == null) { t.value = old; return; }
    // 開始・終了と同じ時刻だった人は、新しい時刻についていく
    st.P.forEach(p => { if (k === 'st' && p.a === old) p.a = t.value; if (k === 'en' && p.l === old) p.l = t.value; });
    st[k] = t.value; save(); renderP(); return;
  }
  if (['base', 'soft', 'unit'].includes(t.id)) { st[t.id] = +t.value; save(); return; }
  if (t.id === 'mode' || t.id === 'dir') { st[t.id] = t.value; save(); renderModeUi(); return; }
  if (t.dataset.c != null && t.closest('#chk')) { chk.done[+t.dataset.c] = t.checked; saveChk(); renderCollect(); }
});
document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t || t.disabled) return;
  if (t.dataset.back !== undefined) { if (history.length > 1) history.back(); else location.hash = 'top'; return; }
  if (t.dataset.del != null) {
    const i = +t.dataset.del; if (st.P.length <= 1) return;
    st.P.splice(i, 1);
    if (st.org === i) st.org = 0; else if (st.org > i) st.org--;
    save(); renderP(); return;
  }
  if (t.id === 'addp') { addPeople(1); return; }
  if (t.id === 'add5') { addPeople(5); return; }
  if (t.id === 'calc') {
    const x = I.compute(st);
    if (!x.ok) { showErr(x.errs); return; }
    showErr([]); location.hash = 'result'; return;
  }
  if (t.id === 'reset') {
    if (!window.confirm('入力した内容と集金チェックをすべて消して、最初の状態に戻します。よろしいですか？')) return;
    st = I.defaults(); chk = { sig: '', done: [] };
    try { localStorage.removeItem(KEY); localStorage.removeItem(CKEY); } catch (err) {}
    showErr([]); renderSettings(); renderP(); return;
  }
  if (t.id === 'copy') { if (X && X.ok) copyText(I.shareText(X), '#copied'); return; }
  if (t.id === 'copyLeft') {
    if (!X || !X.ok) return;
    const txt = I.remindText(X, chk.done);
    if (!txt) { $('#copied2').textContent = '幹事以外は全員集金済みです'; return; }
    copyText(txt, '#copied2'); return;
  }
  if (t.id === 'clearChk') { chk.done = []; saveChk(); renderCollect(); }
});

renderHero();
window.addEventListener('hashchange', show);
show();
})();
