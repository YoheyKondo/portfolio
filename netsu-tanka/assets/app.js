(() => {
'use strict';
/* 画面の操作。計算は netsu.js（window.NetsuTanka）。
   条件はこの端末の localStorage にだけ保存し、URL に条件があればそちらを優先する */
const N = window.NetsuTanka;
const $ = s => document.querySelector(s);
const KEY = 'netsu-tanka:v1';

function load() {
  const fromUrl = N.fromQuery(location.search);
  if (fromUrl) return fromUrl;
  let v = null;
  try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { v = null; }
  return N.sanitize(v);
}
let st = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };

const NUM_FIELDS = ['tatami', 'room', 'hours', 'days', 'pElec', 'pKerosene', 'pCitygas', 'pLpg', 'cop', 'fanW', 'kotatsuW', 'mjCitygas', 'mjLpg', 'comboRoom'];
const SEL_FIELDS = ['building', 'outdoor', 'gas', 'comboMain'];

function fillSelects() {
  $('#building').replaceChildren(...N.BUILDING_KEYS.map(k => new Option(N.BUILDINGS[k].name, k)));
  $('#comboMain').replaceChildren(...N.HEATER_KEYS.filter(k => !N.HEATERS[k].personal).map(k => new Option(N.HEATERS[k].name, k)));
}

/* 外の気温は選択肢にない値（URL で渡された 3℃ など）も、選択肢を1つ足して表す */
function setOutdoor(v) {
  const sel = $('#outdoor');
  const val = String(v);
  if (![...sel.options].some(o => o.value === val)) {
    sel.appendChild(new Option(String(v).replace('-', '−') + '℃', val));
  }
  sel.value = val;
}

function writeForm() {
  NUM_FIELDS.forEach(k => { $('#' + k).value = String(st[k]); });
  $('#building').value = st.building;
  $('#gas').value = st.gas;
  $('#comboMain').value = st.comboMain;
  setOutdoor(st.outdoor);
  $('#comboKotatsu').checked = st.comboKotatsu;
}

/* 入力欄から読んだ値を範囲に収める。数値の欄で範囲外や空欄なら ok を false にする */
function readField(k, raw) {
  const clean = N.sanitize(Object.assign({}, st, { [k]: raw }));
  const ok = typeof N.DEFAULTS[k] !== 'number' || N.num(raw) === clean[k];
  return { clean, ok };
}

const fmtKW = kw => kw < 1 ? Math.round(kw * 1000).toLocaleString('ja-JP') + 'W' : (Math.round(kw * 100) / 100).toFixed(2) + 'kW';
const fmtNum = (n, d) => (Math.round(n * 10 ** d) / 10 ** d).toFixed(d);

function renderBars(cmp) {
  const rows = cmp.rows;
  const max = Math.max(...rows.map(r => r.month), 1);
  const best = rows.find(r => !r.personal && !r.short && r.yen > 0);
  $('#bars').replaceChildren(...rows.map(r => {
    const li = document.createElement('li');
    li.className = 'b' + (r === best ? ' is-best' : '') + (r.personal ? ' is-personal' : '') + (r.short ? ' is-short' : '');
    const head = document.createElement('div');
    head.className = 'b-head';
    const name = document.createElement('span');
    name.className = 'b-name';
    name.textContent = r.name;
    const val = document.createElement('span');
    val.className = 'b-val';
    const m = document.createElement('b');
    m.textContent = N.yen(r.month);
    const per = document.createElement('small');
    per.textContent = '／月　1時間 ' + N.yen1(r.yen);
    val.append(m, per);
    head.append(name, val);
    const track = document.createElement('div');
    track.className = 'b-track';
    const fill = document.createElement('span');
    fill.className = 'b-fill';
    fill.style.transform = 'scaleX(' + (r.month / max).toFixed(4) + ')';
    track.appendChild(fill);
    const sub = document.createElement('p');
    sub.className = 'b-sub';
    const amt = r.unit === 'kWh' ? fmtNum(r.amount, 2) + 'kWh' : fmtNum(r.amount, 3) + r.unit;
    let text;
    if (r.personal) text = '部屋は暖めない。足元だけ。電気 ' + amt + '/時';
    else if (r.yen === 0) text = '暖める必要なし';
    else {
      text = (r.key === 'aircon' ? '電気 ' + amt + '/時（効率 ' + fmtNum(r.eff, 1) + '）' : (N.FUELS[r.fuel].name + ' ' + amt + '/時'));
      if (r.fanKW > 0) text += '＋送風の電気';
      if (r.short) text += '。この広さ・寒さでは暖めきれない目安（最大1.2kW前後で計算）';
    }
    sub.textContent = text;
    li.append(head, track, sub);
    return li;
  }));
  return best;
}

function renderFuel(cmp) {
  const fuels = N.fuelPerKWh(st);
  $('#fuelRows').replaceChildren(...fuels.map(f => {
    const tr = document.createElement('tr');
    [f.name, f.price.toLocaleString('ja-JP') + '円/' + f.unit, fmtNum(f.kwhPerUnit, 2) + 'kWh（' + f.mj + 'MJ）', fmtNum(f.yenPerKWh, 1) + '円'].forEach((t, i) => {
      const td = document.createElement(i === 0 ? 'th' : 'td');
      if (i === 0) td.scope = 'row';
      td.textContent = t;
      tr.appendChild(td);
    });
    return tr;
  }));
  const map = { elec: '#hfElec', kerosene: '#hfKero', citygas: '#hfCity', lpg: '#hfLp' };
  const low = Math.min(...fuels.map(f => f.yenPerKWh));
  fuels.forEach(f => {
    const el = $(map[f.key]);
    el.textContent = fmtNum(f.yenPerKWh, 1);
    el.closest('.tag').classList.toggle('is-low', f.yenPerKWh === low);
  });

  const heaters = cmp.rows.filter(r => !r.personal).slice().sort((a, b) => a.yenPerHeatKWh - b.yenPerHeatKWh);
  $('#heatRows').replaceChildren(...heaters.map(r => {
    const tr = document.createElement('tr');
    const effText = r.key === 'aircon' ? '電気の' + fmtNum(r.eff, 1) + '倍の熱' : Math.round(r.eff * 100) + '%';
    [r.name, N.FUELS[r.fuel].name, effText, fmtNum(r.yenPerHeatKWh, 1) + '円'].forEach((t, i) => {
      const td = document.createElement(i === 0 ? 'th' : 'td');
      if (i === 0) td.scope = 'row';
      td.textContent = t;
      tr.appendChild(td);
    });
    return tr;
  }));
}

function renderCombo() {
  const c = N.combo(st);
  const mainName = N.HEATERS[st.comboMain].name;
  $('#cBaseL').textContent = mainName + '（' + st.room + '℃）';
  $('#cComboL').textContent = mainName + '（' + st.comboRoom + '℃）' + (c.kotatsu ? '＋こたつ' : '');
  $('#cBase').textContent = N.yen(c.baseMonth);
  $('#cCombo').textContent = N.yen(c.comboMonth);
  const d = Math.round(c.diff);
  $('#cDiff').textContent = d === 0 ? '±0円' : (d > 0 ? '+' : '−') + Math.abs(d).toLocaleString('ja-JP') + '円';
  $('#cDiff').closest('.diff').dataset.sign = d > 0 ? 'up' : d < 0 ? 'down' : 'zero';
  const notes = [];
  if (st.comboRoom >= st.room) notes.push('下げた室温が、上で入れた室温（' + st.room + '℃）以上です。');
  if (c.low.short || c.base.short) notes.push(mainName + 'は、この広さ・寒さでは暖めきれない目安です。');
  if (c.kotatsu && c.diff > 0) notes.push('この条件では、室温を下げて浮く分より、こたつの電気代のほうが大きい目安です。');
  notes.push('1日' + st.hours + '時間・月' + st.days + '日で計算' + (c.kotatsu ? '。こたつも同じ時間使う前提です。' : 'しています。'));
  $('#cNote').textContent = notes.join('');
}

function render() {
  const cmp = N.compare(st);
  $('#kNeed').textContent = fmtKW(cmp.needKW);
  const best = renderBars(cmp);
  $('#kBest').textContent = best ? best.name : '—';
  $('#kMeta').textContent = st.tatami + '畳（約' + fmtNum(cmp.areaM2, 1) + 'm²）・' + N.BUILDINGS[st.building].name + '・外' + String(st.outdoor).replace('-', '−') + '℃→室温' + st.room + '℃・1日' + st.hours + '時間×' + st.days + '日';
  const notes = [];
  if (cmp.needKW === 0) notes.push('外の気温が室温より高いので、部屋を暖める必要はない計算です。');
  notes.push('横棒は1か月の目安。部屋を暖める暖房を安い順に並べ、こたつは別にしています。エアコンとファンヒーターは部屋に合った大きさの機種を使う前提です。単価・効率は目安で、実際の費用は機種や使い方で変わります。');
  $('#note').textContent = notes.join('');
  renderFuel(cmp);
  renderCombo();
}

function update() {
  save();
  render();
}

function onInput(e) {
  const el = e.target;
  const k = el.id;
  if (k === 'comboKotatsu') { st.comboKotatsu = el.checked; update(); return; }
  if (!NUM_FIELDS.includes(k) && !SEL_FIELDS.includes(k)) return;
  const raw = el.value;
  const { clean, ok } = readField(k, raw);
  if (NUM_FIELDS.includes(k)) {
    el.setAttribute('aria-invalid', String(!ok));
    if (!ok) return; // 打ちかけ・範囲外は前の値のまま計算する
  }
  st = clean;
  update();
}

function bind() {
  document.addEventListener('input', onInput);
  document.addEventListener('change', e => {
    // 範囲外のまま離れた欄は、使っている値に戻す
    if (NUM_FIELDS.includes(e.target.id) && e.target.getAttribute('aria-invalid') === 'true') {
      e.target.value = String(st[e.target.id]);
      e.target.setAttribute('aria-invalid', 'false');
    }
  });
  $('#f').addEventListener('submit', e => e.preventDefault());
  $('#reset').addEventListener('click', () => {
    st = N.sanitize(null);
    writeForm();
    update();
  });
  $('#share').addEventListener('click', async () => {
    const q = N.toQuery(st);
    const url = location.origin + location.pathname + (q ? '?' + q : '');
    const msg = $('#shareMsg');
    try {
      await navigator.clipboard.writeText(url);
      msg.textContent = 'URL をコピーしました。開いた人には同じ条件で表示されます（単価の値も含みます）。';
    } catch (e) {
      msg.textContent = 'コピーできませんでした。次の URL を手で選んでコピーしてください：' + url;
    }
  });
}

fillSelects();
writeForm();
bind();
render();
document.documentElement.classList.add('js');
})();
