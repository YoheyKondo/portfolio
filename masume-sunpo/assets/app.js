/* マスメ寸法：画面の入力・寸法の表示・コードのプレビュー・書き出し・チェックリスト
   計算は sunpo.js、コードの符号化は qr.js。入力はどこにも保存しない（ページを閉じると消える） */
(function () {
  'use strict';
  const Qr = window.MasumeQr;
  const S = window.MasumeSunpo;
  const $ = (id) => document.getElementById(id);

  const DEFAULT_COLORS = { dark: '#000000', light: '#ffffff' };
  const EXAMPLE = 'https://example.com/menu';
  // PNG の解像度と、ブラウザが扱える大きさに収めるための1辺の上限
  const PNG_DPI = 600;
  const PNG_MAX_PX = 4000; // スマートフォンのブラウザが描ける canvas の面積（約1600万ピクセル）に収める

  const state = {
    use: 'menu',
    text: EXAMPLE,
    distance: S.USES.menu.distance,
    space: S.USES.menu.space,
    method: S.USES.menu.method,
    level: S.USES.menu.level,
    dark: DEFAULT_COLORS.dark,
    light: DEFAULT_COLORS.light,
  };
  let current = null; // { plan, qr }

  /* ---------- 入力欄を作る ---------- */

  function buildUses() {
    const box = $('uses');
    for (const [key, u] of Object.entries(S.USES)) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'use';
      input.value = key;
      const span = document.createElement('span');
      const b = document.createElement('b');
      b.textContent = u.label;
      const small = document.createElement('small');
      small.textContent = `${S.fmtDistance(u.distance)}から`;
      span.append(b, small);
      label.append(input, span);
      box.append(label);
    }
    const free = document.createElement('label');
    free.innerHTML = '<input type="radio" name="use" value="custom"><span><b>自分で決める</b><small>数値を直接入れる</small></span>';
    box.append(free);
  }

  function buildMethods() {
    const sel = $('me');
    for (const [key, m] of Object.entries(S.METHODS)) {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = `${m.label}　1マス ${S.fmt(m.minModule, 2)}mm〜`;
      sel.append(opt);
    }
  }

  function fillForm() {
    $('tx').value = state.text;
    $('di').value = String(Math.round(state.distance / 10));
    $('sp').value = state.space ? String(state.space) : '';
    $('me').value = state.method;
    for (const r of document.querySelectorAll('input[name=lv]')) r.checked = r.value === state.level;
    for (const r of document.querySelectorAll('input[name=use]')) r.checked = r.value === state.use;
    $('cDk').value = state.dark;
    $('cLt').value = state.light;
  }

  function applyUse(key) {
    const u = S.USES[key];
    state.use = key;
    if (u) Object.assign(state, { distance: u.distance, space: u.space, method: u.method, level: u.level });
    fillForm();
    schedule();
  }

  function readForm() {
    state.text = $('tx').value;
    const d = parseFloat($('di').value);
    state.distance = Number.isFinite(d) && d > 0 ? d * 10 : state.distance;
    const sp = parseFloat($('sp').value);
    state.space = Number.isFinite(sp) && sp > 0 ? sp : 0;
    state.method = $('me').value;
    const lv = document.querySelector('input[name=lv]:checked');
    state.level = lv ? lv.value : 'M';
    state.dark = S.parseHex($('cDk').value) ? $('cDk').value : DEFAULT_COLORS.dark;
    state.light = S.parseHex($('cLt').value) ? $('cLt').value : DEFAULT_COLORS.light;
  }

  /* ---------- 表示 ---------- */

  let pending = 0;
  function schedule() {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      render();
    });
  }

  function setNotes(list, items) {
    list.replaceChildren();
    for (const n of items) {
      const li = document.createElement('li');
      li.className = n.level;
      li.textContent = n.text;
      list.append(li);
    }
  }

  function render() {
    const p = S.plan(state);
    const bytes = p.bytes;
    $('txC').textContent = p.empty ? '' : `${[...state.text].length}字・${bytes}バイト${p.version ? `（この型番には ${p.capacity}バイトまで入ります）` : ''}`;

    const t = S.describeTarget(state.text);
    const target = $('target');
    target.replaceChildren();
    if (t) {
      const lines = [t.text, ...t.issues];
      lines.forEach((line, i) => {
        const span = document.createElement('span');
        span.textContent = line;
        if (i > 0) span.className = 'warn';
        target.append(span);
      });
    }

    const c = S.colorCheck(state.dark, state.light);
    $('colorMsg').textContent = c.text;
    $('colorMsg').className = `judge ${c.level}`;

    $('resEmpty').hidden = !p.empty;
    $('resLong').hidden = !p.tooLong;
    const ok = !!p.version;
    $('resBody').hidden = !ok;
    $('sheet').hidden = !ok;
    if (!ok) {
      current = null;
      return;
    }

    $('rTotal').textContent = S.fmt(p.recommended.total);
    $('rCode').textContent = S.fmt(p.recommended.code);
    $('rQuiet').textContent = S.fmt(p.recommended.quiet);
    $('rMin').textContent = `これより小さくしない：余白込み ${S.fmt(p.min.total)}mm（コード ${S.fmt(p.min.code)}mm・余白 ${S.fmt(p.min.quiet)}mm）`;
    $('rMod').textContent = `${S.fmt(p.module, 2)}mm（最小 ${S.fmt(p.minModule, 2)}mm）`;
    $('rVer').textContent = `${p.version}（1辺 ${p.modules}マス）`;
    $('rBytes').textContent = `${p.bytes}バイト・誤り訂正 ${p.input.level}`;
    $('rBy').textContent = p.limitedBy === 'print'
      ? `印刷の細かさ（${S.METHODS[p.input.method].label}）`
      : `読み取る距離（${S.fmtDistance(p.input.distance)}）`;
    setNotes($('rNotes'), p.notes);

    let qr;
    try {
      qr = Qr.encode(state.text, { level: p.input.level });
    } catch {
      current = null;
      $('sheet').hidden = true;
      return;
    }
    current = { plan: p, qr };
    // 色は parseHex で確かめた #rrggbb だけなので、そのまま SVG に入れてよい
    $('code').innerHTML = Qr.toSvg(qr, { quiet: S.QUIET_MODULES, dark: state.dark, light: state.light });
    $('code').setAttribute('aria-label', `作成した二次元コード。型番${qr.version}、1辺${qr.size}マス、余白込み${S.fmt(p.recommended.total)}mm`);
    $('code').parentElement.style.setProperty('--q', String(S.QUIET_MODULES / (qr.size + S.QUIET_MODULES * 2)));
    $('dimX').textContent = `余白込み ${S.fmt(p.recommended.total)}mm`;
    $('dimY').textContent = `コード ${S.fmt(p.recommended.code)}mm`;
    const px = pngPlan(p, qr);
    $('dlInfo').textContent = `SVG は ${S.fmt(p.recommended.total)}mm 四方の実寸で保存します。PNG は1辺 ${px.size}ピクセル（${px.dpi}dpi で ${S.fmt(p.recommended.total)}mm）で、貼り込むときに ${S.fmt(p.recommended.total)}mm に合わせてください。`;
  }

  /* ---------- 書き出し ---------- */

  function pngPlan(p, qr) {
    const span = qr.size + S.QUIET_MODULES * 2;
    // 1マスを整数ピクセルにする（拡大縮小でマスの幅がばらつかないように）
    let perModule = Math.max(1, Math.round((p.module / 25.4) * PNG_DPI));
    if (perModule * span > PNG_MAX_PX) perModule = Math.max(1, Math.floor(PNG_MAX_PX / span));
    const size = perModule * span;
    const dpi = Math.round(size / (p.recommended.total / 25.4));
    return { perModule, size, dpi, span };
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function fileBase(p) {
    return `masume-${S.fmt(p.recommended.total)}mm-v${p.version}${p.input.level}`;
  }

  function saveSvg() {
    if (!current) return;
    const { plan: p, qr } = current;
    const svg = Qr.toSvg(qr, { quiet: S.QUIET_MODULES, dark: state.dark, light: state.light, mm: p.recommended.total });
    download(new Blob([svg], { type: 'image/svg+xml' }), `${fileBase(p)}.svg`);
    toast('SVG を保存しました');
  }

  function savePng() {
    if (!current) return;
    const { plan: p, qr } = current;
    const px = pngPlan(p, qr);
    const cv = document.createElement('canvas');
    cv.width = px.size;
    cv.height = px.size;
    const ctx = cv.getContext('2d');
    if (!ctx) {
      toast('この端末では PNG を作れませんでした。SVG を使ってください');
      return;
    }
    ctx.fillStyle = state.light;
    ctx.fillRect(0, 0, px.size, px.size);
    ctx.fillStyle = state.dark;
    const off = S.QUIET_MODULES * px.perModule;
    for (let y = 0; y < qr.size; y++) {
      for (let x = 0; x < qr.size; x++) {
        if (qr.modules[y][x]) ctx.fillRect(off + x * px.perModule, off + y * px.perModule, px.perModule, px.perModule);
      }
    }
    cv.toBlob((blob) => {
      if (!blob) {
        toast('PNG を作れませんでした。SVG を使ってください');
        return;
      }
      download(blob, `${fileBase(p)}.png`);
      toast('PNG を保存しました');
    }, 'image/png');
  }

  let toastTimer = 0;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('on'), 2200);
  }

  /* ---------- チェックリスト ---------- */

  function updateChecks() {
    const boxes = document.querySelectorAll('#ck input[type=checkbox]');
    const done = [...boxes].filter((b) => b.checked).length;
    $('ckP').textContent = done === boxes.length ? `${boxes.length}項目すべて確かめました` : `${done} / ${boxes.length} 項目を確かめました`;
    $('ckP').classList.toggle('done', done === boxes.length);
  }

  /* ---------- つなぐ ---------- */

  function init() {
    buildUses();
    buildMethods();
    fillForm();

    $('uses').addEventListener('change', (e) => {
      if (e.target.name === 'use') applyUse(e.target.value);
    });
    $('f').addEventListener('input', (e) => {
      if (e.target.name === 'use') return;
      // 数値を自分で変えたら「自分で決める」にする（用途の目安から外れたことが分かるように）
      if (['di', 'sp', 'me'].includes(e.target.id) || e.target.name === 'lv') {
        state.use = 'custom';
        for (const r of document.querySelectorAll('input[name=use]')) r.checked = r.value === 'custom';
      }
      readForm();
      schedule();
    });
    $('f').addEventListener('submit', (e) => e.preventDefault());
    $('cReset').addEventListener('click', () => {
      state.dark = DEFAULT_COLORS.dark;
      state.light = DEFAULT_COLORS.light;
      fillForm();
      schedule();
    });
    $('dlSvg').addEventListener('click', saveSvg);
    $('dlPng').addEventListener('click', savePng);
    $('ck').addEventListener('change', updateChecks);
    updateChecks();
    // 解説ページの「寸法を出す」から来たときは、その用途の目安を入れておく（?use=card など）
    let use = null;
    try {
      use = new URLSearchParams(location.search).get('use');
    } catch {
      use = null;
    }
    if (use && S.USES[use]) applyUse(use);
    render();
  }

  init();
})();
