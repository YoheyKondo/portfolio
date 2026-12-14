(() => {
'use strict';
const HK = window.HK, D = window.HKDraw;
const KEY = 'hakobimichi-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const nameOf = (s, i) => (typeof s.name === 'string' && s.name.trim()) || `区間${i + 1}`; // 名前が空でも判定の表示が欠けないように
const fmt = v => String(Math.round(v * 10) / 10);

let st;
try { st = HK.sanitize(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { st = HK.sanitize(null); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };

const GRADE = {ok: '通る', tight: 'ギリギリ', ng: '通らない', na: '未入力'};
const DIMNAME = {W: '幅', D: '奥行', H: '高さ'};

function slackText(r) {
  if (r.invalid) return '';
  if (r.ok) return '余裕 ' + Math.floor(r.slack) + 'cm';
  if (r.kind === 'corner' && !r.ceiling && r.mode === 'turn') return '長さが ' + Math.ceil(-r.slack) + 'cm 超過';
  return '不足 ' + Math.ceil(-r.slack) + 'cm';
}
function howText(r, dims) {
  if (r.invalid) return '寸法を入れてください';
  const ori = HK.ORI_LABEL[r.v] || '';
  if (r.kind === 'open') {
    const tail = `（通れる幅${fmt(r.Wd)}×高さ${fmt(r.Hd)}cm）`;
    return `${ori}：断面 ${fmt(r.p)}×${fmt(r.q)}cm${tail}`;
  }
  if (r.ceiling) return `天井が低く、どの向きでも上下に収まりません（使える高さ${fmt(r.Hc)}cm）`;
  if (r.mode === 'thick') return `${ori}：太さ${fmt(r.w)}cmが通路（${fmt(Math.min(r.A, r.B))}cm）より太い`;
  const how = r.mode === 'turn' ? '斜めに回す' : '回さずにずらして曲がる';
  const lim = r.mode === 'turn' && r.maxL > 0 ? `・この太さなら長さ${Math.floor(r.maxL)}cmまで` : '';
  return `${ori}：平面 ${fmt(r.w)}×${fmt(r.L)}cmを${how}${lim}`;
}

/* ---------- 入力画面 ---------- */
const fieldsOf = s => s.k === 'open'
  ? [['w', '有効幅'], ['h', '高さ']]
  : [['a', '手前の幅'], ['b', '曲がった先の幅'], ['h', '天井高']];

function renderSegs() {
  const n = st.segs.length;
  $('#segs').innerHTML = n ? st.segs.map((s, i) => `<div class="seg" data-seg="${i}">
    <div class="hd"><b>${i + 1}.</b><input data-i="${i}" data-f="name" value="${esc(s.name)}" maxlength="30" aria-label="区間${i + 1}の名前"><span class="kind">${s.k === 'open' ? 'ドア・開口' : '曲がり角'}</span></div>
    <div class="dims">${fieldsOf(s).map(([f, lb]) => `<div><label class="f" for="s${i}${f}">${lb}</label><div class="unit"><input id="s${i}${f}" type="number" inputmode="decimal" min="0" step="0.5" data-i="${i}" data-f="${f}" value="${s[f] || ''}"></div></div>`).join('')}${s.k === 'open' ? '<div></div>' : ''}</div>
    <div class="ft"><span class="pill na" data-pill="${i}">未入力</span>
      <button class="x" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="区間${i + 1}を上へ">↑</button><button class="x" data-down="${i}" ${i === n - 1 ? 'disabled' : ''} aria-label="区間${i + 1}を下へ">↓</button><button class="x" data-del="${i}">削除</button></div>
  </div>`).join('') : '<p class="empty">区間がありません。下のボタンで、玄関から順にドアや曲がり角を足してください。</p>';
  updatePills();
}
function updatePills() {
  const ev = HK.evaluate(st);
  ev.base.forEach((r, i) => {
    const el = document.querySelector(`[data-pill="${i}"]`); if (!el) return;
    const g = ev.verdict === 'noitem' ? 'na' : HK.grade(r);
    const lg = ev.legs && ev.legs[i];
    el.className = 'pill ' + g;
    el.textContent = g === 'na' ? '未入力' : (g === 'ng' && lg && lg.ok) ? '脚を外せば通る' : GRADE[g] + '・' + slackText(r);
  });
}
function bindItem() {
  $('#itemType').value = st.type;
  $('#dW').value = st.W || ''; $('#dD').value = st.D || ''; $('#dH').value = st.H || '';
  $('#legs').checked = st.legs; $('#legH').value = st.legH || ''; $('#legH').disabled = !st.legs;
  $('#margin').value = [0, 1, 2, 3, 5, 10].includes(st.m) ? String(st.m) : '3';
  st.m = +$('#margin').value;
}
const numIn = v => { const x = parseFloat(v); return Number.isFinite(x) && x >= 0 ? Math.min(x, 2000) : 0; };

/* ---------- 判定画面 ---------- */
function fixes(ev) {
  const out = [];
  const res = ev.use;
  res.forEach((r, i) => {
    if (r.invalid || r.ok) return;
    const s = st.segs[i], nm = esc(s.name);
    if (r.kind === 'open') {
      if (r.short === 'width') out.push(`<li><b>${nm}：通れる幅があと${Math.ceil(r.p - r.Wd)}cm必要</b>ドア板を外すと、通れる幅が少し広がる場合があります。外せる造りか、外してよいか（賃貸なら管理会社や大家さん）を確かめ、作業は販売店や運送業者に相談してください。</li>`);
      else out.push(`<li><b>${nm}：高さがあと${Math.ceil(r.q - r.Hd)}cm必要</b>向きを変えても高さが足りません。開口の上枠の高さを測り直してください。</li>`);
    } else if (r.ceiling) {
      out.push(`<li><b>${nm}：天井が低く立てられません</b>天井の低い場所（梁や照明の下）を除いて測り直すか、ほかの経路を検討してください。</li>`);
    } else if (r.mode === 'turn' && r.maxL > 0) {
      out.push(`<li><b>${nm}：この角は太さ${fmt(r.w)}cmなら長さ${Math.floor(r.maxL)}cmまで</b>この向きで水平に回す場合の上限です（余裕込み）。これより短い商品を選ぶか、分解・組立式の商品を検討してください。</li>`);
    } else {
      out.push(`<li><b>${nm}：通路より太く、回せません</b>いちばん細い向きでも${fmt(r.w)}cmあり、通路（余裕込み${fmt(Math.min(r.A, r.B))}cm）より太いです。</li>`);
    }
  });
  if (ev.verdict === 'legs') out.push(`<li><b>脚を外して運ぶ</b>高さが${fmt(st.H)}cmから${fmt(st.legH)}cmになる前提で判定しています。外し方は商品の説明書で確かめてください。</li>`);
  if (ev.verdict === 'ng' && !st.legs && st.type === 'free') out.push(`<li><b>脚が外せるか確かめる</b>脚を外せる商品なら、入力画面で「脚を外せる」にチェックして高さを入れると、もう一度判定します。</li>`);
  if (ev.verdict === 'ng' && st.type === 'upright') out.push(`<li><b>立てたまま運ぶ前提です</b>冷蔵庫・洗濯機などは、横にしてよいかどうかを取扱説明書や販売店で確かめてください。この判定では向きを変えていません。</li>`);
  if (ev.verdict === 'ng') {
    out.push(`<li><b>購入前に販売店へ相談</b>搬入経路の下見をしてもらえるか、分解して運べるか、2つに分かれる商品があるかを聞いてみてください。</li>`);
    out.push(`<li><b>窓やベランダからの搬入</b>できるかどうかは、販売店や運送業者が建物を見て判断します。自分たちで吊り上げるのは危険なので避けてください。</li>`);
  }
  if (ev.verdict === 'tight' || res.some(r => HK.grade(r) === 'tight')) out.push(`<li><b>ギリギリの区間は測り直す</b>手すり・ドアノブ・巾木・照明などの出っ張りの内側で、いちばん狭いところを測ってください。片側の余裕を増やして判定し直すのも手です。</li>`);
  if (!out.length) out.push(`<li><b>計算の上では大きな問題はありません</b>実際の搬入では、出っ張りや人が立つ場所も必要です。念のため販売店や運送業者にも伝えておくと安心です。</li>`);
  return out.join('');
}

function verdictHtml(ev) {
  const ngNames = ev.base.map((r, i) => (!r.invalid && !r.ok) ? nameOf(st.segs[i], i) : null).filter(Boolean);
  switch (ev.verdict) {
    case 'ok': return ['', `<b>計算の上では通る見込みです</b><span>${ev.base.filter(r => !r.invalid).length}区間すべてで余裕があります（片側${st.m}cmの余裕込み）。</span>`];
    case 'tight': return ['tight', `<b>通る見込みですが、ギリギリの区間があります</b><span>余裕が${HK.TIGHT}cm未満の区間があります。出っ張りの内側で測り直してください。</span>`];
    case 'legs': return ['', `<b>脚を外せば通る見込みです</b><span>そのままでは ${esc(ngNames.join('・'))} で引っかかります。</span>`];
    case 'noitem': return ['bad', `<b>運ぶものの寸法を入れてください</b><span>幅・奥行・高さのすべてが必要です。</span>`];
    case 'noseg': return ['bad', `<b>経路の寸法を入れてください</b><span>ドアや曲がり角を1つ以上入力すると判定します。</span>`];
    default: return ['bad', `<b>このままでは通らない区間があります</b><span>${esc(ngNames.join('・'))}。下の対策を見て、販売店や運送業者にも相談してください。</span>`];
  }
}

function renderResult() {
  const ev = HK.evaluate(st);
  const [cls, html] = verdictHtml(ev);
  const v = $('#verdict'); v.className = 'verdict' + (cls ? ' ' + cls : ''); v.innerHTML = html;
  $('#itemSum').textContent = `運ぶもの：幅${fmt(st.W)}×奥行${fmt(st.D)}×高さ${fmt(st.H)}cm${st.legs && st.legH > 0 && st.legH < st.H ? `（脚を外すと高さ${fmt(st.legH)}cm）` : ''}・${st.type === 'upright' ? '立てたまま運ぶ' : '向きは自由'}・片側の余裕${st.m}cm`;
  const dims = HK.itemDims(st, ev.verdict === 'legs');
  if (ev.verdict === 'noitem') { $('#segList').innerHTML = ''; $('#fixes').innerHTML = ''; drawResultFig(null); return; }
  $('#segList').innerHTML = ev.use.map((r, i) => {
    const s = st.segs[i], g = HK.grade(r), b0 = ev.base[i];
    const note = (ev.verdict === 'legs' && !b0.ok && r.ok) ? '脚を外した場合 · ' : '';
    return `<li><span class="pill ${g}">${GRADE[g]}</span><span><b>${esc(nameOf(s, i))}</b><small>${note}${esc(howText(r, dims))}</small></span><span class="num">${esc(slackText(r))}</span></li>`;
  }).join('') || '<li><span></span><span>区間がありません</span><span></span></li>';
  $('#fixes').innerHTML = ev.verdict === 'noseg' ? '' : fixes(ev);
  const corners = ev.use.map((r, i) => ({r, s: st.segs[i]})).filter(x => x.r.kind === 'corner' && !x.r.invalid && !x.r.ceiling);
  corners.sort((a, b) => a.r.slack - b.r.slack);
  drawResultFig(corners[0] || null);
}
function drawResultFig(c) {
  const el = $('#resFig');
  if (!c) {
    el.innerHTML = '';
    $('#figTitle').textContent = '曲がり角の図';
    $('#figNote').textContent = '曲がり角を入力すると、いちばん厳しい角を真上から見た図で表示します。';
    el.parentElement.hidden = true; return;
  }
  el.parentElement.hidden = false;
  const r = c.r;
  const label = (r.ok ? '' : '通らない · ') + HK.ORI_LABEL[r.v];
  el.innerHTML = D.cornerSVG(r, {rawA: c.s.a, rawB: c.s.b, label});
  $('#figTitle').textContent = 'いちばん厳しい角：' + (c.s.name.trim() || '名前なしの角');
  $('#figNote').textContent = r.mode === 'thick'
    ? `真上から見た図。荷物の厚みが通路の幅より大きく、この向きでは角に入れません。通路の幅は片側${st.m}cmの余裕を引いた幅で計算しています。`
    : r.mode === 'turn'
    ? `真上から見た図。角の内側に触れながら斜めに回す、いちばん苦しい角度の位置で描いています。通路の幅は片側${st.m}cmの余裕を引いた幅で計算しています。`
    : `真上から見た図。この向きなら、荷物を回さずに角の中でずらして曲がれます。通路の幅は片側${st.m}cmの余裕を引いた幅で計算しています。`;
}
function resultText() {
  const ev = HK.evaluate(st);
  const [, html] = verdictHtml(ev);
  const tmp = document.createElement('div'); tmp.innerHTML = html;
  const lines = ['【ハコビミチの判定（2次元の簡略計算による目安）】', tmp.querySelector('b').textContent, $('#itemSum').textContent, ''];
  ev.use.forEach((r, i) => {
    const s = st.segs[i], f = fieldsOf(s).map(([k, lb]) => `${lb}${fmt(s[k])}`).join('・');
    lines.push(`${i + 1}. ${nameOf(s, i)}（${f}cm）：${GRADE[HK.grade(r)]} ${slackText(r)}`);
  });
  return lines.join('\n');
}

/* ---------- 画面切り替え ---------- */
const VIEWS = ['top', 'route', 'result'];
function show() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'top';
  document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('nav a[data-v]').forEach(a => { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v === 'route') { bindItem(); renderSegs(); }
  if (v === 'result') renderResult();
  window.scrollTo(0, 0);
}
function heroFig() {
  const fit = HK.cornerFit(90, 85, 60, 125);
  $('#heroFig').innerHTML = D.cornerSVG(fit, {});
}

/* ---------- 操作 ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.back !== undefined) { if (history.length > 1) history.back(); else location.hash = 'top'; return; }
  if (t.id === 'judge') { location.hash = 'result'; return; }
  if (t.id === 'addOpen') { if (st.segs.length >= 20) return; st.segs.push({k: 'open', name: 'ドア', w: 0, h: 0}); save(); renderSegs(); focusLast(); return; }
  if (t.id === 'addCorner') { if (st.segs.length >= 20) return; st.segs.push({k: 'corner', name: '曲がり角', a: 0, b: 0, h: 0}); save(); renderSegs(); focusLast(); return; }
  if (t.dataset.del) { st.segs.splice(+t.dataset.del, 1); save(); renderSegs(); return; }
  if (t.dataset.up || t.dataset.down) {
    const i = +(t.dataset.up || t.dataset.down), j = t.dataset.up ? i - 1 : i + 1;
    if (j < 0 || j >= st.segs.length) return;
    [st.segs[i], st.segs[j]] = [st.segs[j], st.segs[i]]; save(); renderSegs(); return;
  }
  if (t.id === 'reset') { if (!window.confirm('入力を見本の寸法に戻しますか？')) return; st = HK.sanitize(HK.DEFAULT); save(); bindItem(); renderSegs(); return; }
  if (t.id === 'clear') {
    if (!window.confirm('入力した寸法をすべて消しますか？')) return;
    st = HK.sanitize({type: st.type, W: 0, D: 0, H: 0, legs: false, legH: 0, m: 3, segs: []}); save(); bindItem(); renderSegs(); return;
  }
  if (t.id === 'copy') {
    const txt = resultText();
    Promise.resolve().then(() => navigator.clipboard.writeText(txt)).then(() => { $('#copied').textContent = 'コピーしました'; }, () => { $('#copied').textContent = 'コピーできませんでした'; });
  }
});
function focusLast() { const ins = document.querySelectorAll('#segs .seg:last-child .dims input'); if (ins[0]) ins[0].focus(); }

document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset && t.dataset.i !== undefined) {
    const s = st.segs[+t.dataset.i]; if (!s) return;
    if (t.dataset.f === 'name') s.name = t.value.slice(0, 30); else s[t.dataset.f] = numIn(t.value);
    save(); updatePills(); return;
  }
  const map = {dW: 'W', dD: 'D', dH: 'H', legH: 'legH'};
  if (map[t.id]) { st[map[t.id]] = numIn(t.value); save(); updatePills(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'itemType') { st.type = t.value === 'upright' ? 'upright' : 'free'; save(); updatePills(); }
  if (t.id === 'legs') { st.legs = t.checked; $('#legH').disabled = !st.legs; save(); updatePills(); }
  if (t.id === 'margin') { st.m = +t.value; save(); updatePills(); }
});

heroFig();
window.addEventListener('hashchange', show);
show();
})();
