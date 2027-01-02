/* センオコシ台の画面。重い処理は worker.js（中身は senokoshi.js）に任せ、ここでは画像の読み込み・設定・表示・保存だけを行う。
   画像も設定も保存しない（localStorage も使わない）。画像はこのブラウザの外へ送らない */
(function () {
  'use strict';
  const S = window.Senokoshi;
  const $ = (id) => document.getElementById(id);
  const MAX_FILE = 40 * 1024 * 1024;
  const COLORS = {
    paper: [247, 244, 234], ink: [37, 34, 30], light: [138, 133, 124],
    thin: [215, 38, 61], island: [224, 138, 0],
  };

  const state = {
    source: null, srcW: 0, srcH: 0, baseName: 'zuan',
    worker: null, workerBroken: false, jobId: 0, timer: 0,
    result: null, work: null, svgUrl: '',
  };

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
  }
  const f2 = (v) => (Math.round(v * 100) / 100).toFixed(v < 1 ? 2 : 1).replace(/\.?0+$/, '') || '0';

  /* ---------- 設定 ---------- */

  function processValue() {
    const r = document.querySelector('input[name="process"]:checked');
    return r ? r.value : 'cut';
  }
  function applyPreset(process) {
    const P = S.PRESETS[process];
    $('minLineMm').value = P.minLineMm;
    $('minAreaMm2').value = P.minAreaMm2;
    $('gapMm').value = P.gapMm;
    $('speckMm2').value = P.speckMm2;
    $('oneBody').checked = P.oneBody;
    $('levels').value = String(P.levels);
    $('levelsField').hidden = P.maxLevels < 2;
    $('oneBodyWrap').hidden = P.output !== 'stroke';
    $('mirror').checked = false;
    $('procNote').textContent = process === 'cut'
      ? '輪郭を切る線（塗りなし）で書き出します。いちばん細い線の初期値は 0.5 mm です。'
      : process === 'engrave'
        ? '塗りつぶしの面で書き出し、濃さを 2 色に分けます。いちばん細い線の初期値は 0.15 mm です。'
        : '塗りつぶしの面で書き出します。版を自分で彫るなら左右反転を選びます。いちばん細い線の初期値は 0.3 mm です。';
  }
  function readOptions() {
    return S.normalizeOptions({
      process: processValue(),
      widthMm: $('widthMm').value,
      threshold: $('autoThreshold').checked ? null : $('threshold').value,
      invert: $('invert').checked,
      levels: $('levels').value,
      minLineMm: $('minLineMm').value,
      minAreaMm2: $('minAreaMm2').value,
      gapMm: $('gapMm').value,
      speckMm2: $('speckMm2').value,
      oneBody: $('oneBody').checked,
      smooth: $('smooth').value,
      mirror: $('mirror').checked,
    });
  }
  function updateHeight() {
    const o = readOptions();
    $('heightOut').textContent = state.srcW ? f2((o.widthMm * state.srcH) / state.srcW) : '—';
  }

  /* ---------- 画像の読み込み ---------- */

  function baseNameOf(name) {
    const b = String(name || '').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60);
    return b || 'zuan';
  }
  function setSource(src, w, h, name) {
    state.source = src;
    state.srcW = w;
    state.srcH = h;
    state.baseName = baseNameOf(name);
    $('fileName').textContent = name + '（' + w + '×' + h + ' 画素）';
    updateHeight();
    schedule(0);
  }
  function loadFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('画像のファイルを選んでください'); return; }
    if (file.size > MAX_FILE) { toast('40MB までの画像にしてください'); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (!img.naturalWidth || !img.naturalHeight) { toast('画像を読めませんでした'); return; }
      setSource(img, img.naturalWidth, img.naturalHeight, file.name);
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast('この画像は読めませんでした。PNG か JPEG で試してください'); };
    img.src = url;
  }

  /* 見本の図案: 太い枠（わずかに途切れる）・山の面・細い光の筋（細すぎる線）・離れた点（外れる小片）・鉛筆の下書き */
  function drawSample() {
    const c = document.createElement('canvas');
    c.width = 1400; c.height = 1000;
    const g = c.getContext('2d');
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    g.fillStyle = '#f4f1e8';
    g.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = 'rgba(120,110,90,' + (rnd() * 0.08).toFixed(3) + ')';
      g.fillRect(rnd() * c.width, rnd() * c.height, 2, 2);
    }
    const wobble = (pts, width, color) => {
      g.strokeStyle = color; g.lineWidth = width; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath();
      pts.forEach(([x, y], i) => {
        const jx = x + (rnd() - 0.5) * 2, jy = y + (rnd() - 0.5) * 2;
        if (i) g.lineTo(jx, jy); else g.moveTo(jx, jy);
      });
      g.stroke();
    };
    const ink = '#1f1c19';
    /* 鉛筆の下書き（刻印の 2 色で薄い色になる） */
    g.globalAlpha = 0.9;
    wobble(Array.from({ length: 40 }, (_, i) => [300 + i * 20, 760 - Math.sin(i / 6) * 60]), 5, '#aaa59b');
    g.globalAlpha = 1;
    /* 枠: 右側にわずかなすき間 */
    const arc = [];
    for (let a = 0.05; a < Math.PI * 2 - 0.05; a += 0.02) arc.push([700 + Math.cos(a) * 430, 500 + Math.sin(a) * 430]);
    wobble(arc, 34, ink);
    /* 山 */
    g.fillStyle = ink;
    g.beginPath();
    g.moveTo(330, 760); g.lineTo(560, 420); g.lineTo(680, 560); g.lineTo(820, 360); g.lineTo(1080, 760);
    g.quadraticCurveTo(700, 820, 330, 760);
    g.fill();
    /* 雪の筋（細すぎる線） */
    wobble([[820, 372], [790, 460], [760, 520]], 5, '#f4f1e8');
    /* 太陽と光の筋 */
    g.beginPath(); g.arc(520, 290, 70, 0, Math.PI * 2); g.fill();
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      wobble([[520 + Math.cos(a) * 95, 290 + Math.sin(a) * 95], [520 + Math.cos(a) * 140, 290 + Math.sin(a) * 140]], k % 2 ? 6 : 16, ink);
    }
    /* 葉の輪郭: 根元がわずかに閉じていない */
    const leaf = [];
    for (let t = 0.04; t <= 0.96; t += 0.02) {
      const a = t * Math.PI * 2;
      leaf.push([960 + Math.sin(a) * 70, 250 - Math.cos(a) * 120 + Math.sin(a * 0.5) * 10]);
    }
    wobble(leaf, 12, ink);
    /* 離れた点 */
    g.fillStyle = ink;
    [[1010, 600, 16], [1050, 650, 7], [400, 560, 9]].forEach(([x, y, r]) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); });
    return c;
  }

  /* ---------- 処理の実行 ---------- */

  function schedule(delay) {
    clearTimeout(state.timer);
    state.timer = setTimeout(runJob, delay === undefined ? 250 : delay);
  }
  function showBusy(text) {
    const b = $('busy');
    b.hidden = !text;
    b.textContent = text || '';
  }
  function getWorker() {
    if (state.workerBroken) return null;
    if (state.worker) return state.worker;
    try {
      const w = new Worker('assets/worker.js');
      w.onmessage = onWorkerMessage;
      w.onerror = (ev) => {
        /* file:// で開いたときなど Worker が使えない環境では、画面のスレッドで処理する */
        ev.preventDefault();
        state.workerBroken = true;
        stopWorker();
        runJob();
      };
      state.worker = w;
      return w;
    } catch (e) {
      state.workerBroken = true;
      return null;
    }
  }
  function stopWorker() {
    if (state.worker) { state.worker.terminate(); state.worker = null; }
  }
  function onWorkerMessage(ev) {
    const m = ev.data || {};
    if (m.id !== state.jobId) return;
    if (m.type === 'progress') showBusy(m.step + '…');
    else if (m.type === 'done') { state.busy = false; showBusy(''); render(m.result); }
    else if (m.type === 'error') { state.busy = false; showBusy(''); toast('処理できませんでした: ' + m.message); }
  }

  function runJob() {
    if (!state.source) return;
    const o = readOptions();
    const size = S.workingSize(state.srcW, state.srcH, o.widthMm);
    const c = document.createElement('canvas');
    c.width = size.w; c.height = size.h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff';
    g.fillRect(0, 0, size.w, size.h);
    g.imageSmoothingQuality = 'high';
    g.drawImage(state.source, 0, 0, size.w, size.h);
    let data;
    try {
      data = g.getImageData(0, 0, size.w, size.h);
    } catch (e) {
      toast('この画像からは色を読み取れませんでした');
      return;
    }
    state.work = c;
    const id = ++state.jobId;
    if (state.busy) stopWorker();
    state.busy = true;
    showBusy('準備しています…');
    const w = getWorker();
    if (w) {
      w.postMessage({ id, rgba: data.data.buffer, w: size.w, h: size.h, options: o }, [data.data.buffer]);
      return;
    }
    /* Worker なし: 表示を更新してから画面のスレッドで処理する */
    setTimeout(() => {
      if (id !== state.jobId) return;
      try {
        const r = S.run(data.data, size.w, size.h, o);
        state.busy = false;
        showBusy('');
        render(r);
      } catch (e) {
        state.busy = false;
        showBusy('');
        toast('処理できませんでした');
      }
    }, 30);
  }

  /* ---------- 表示 ---------- */

  function drawView(r) {
    const cv = $('view');
    cv.width = r.w; cv.height = r.h;
    const g = cv.getContext('2d');
    g.fillStyle = 'rgb(' + COLORS.paper.join(',') + ')';
    g.fillRect(0, 0, r.w, r.h);
    const showOrig = $('showOriginal').checked && state.work;
    if (showOrig) {
      g.globalAlpha = 0.35;
      g.drawImage(state.work, 0, 0);
      g.globalAlpha = 1;
    }
    const img = g.createImageData(r.w, r.h);
    const d = img.data;
    const C = S.CODE;
    const alpha = showOrig ? 200 : 255;
    for (let i = 0, j = 0; i < r.overlay.length; i++, j += 4) {
      const code = r.overlay[i];
      if (code === C.PAPER) continue;
      const col = code === C.THIN ? COLORS.thin : code === C.ISLAND ? COLORS.island : code === C.LIGHT ? COLORS.light : COLORS.ink;
      d[j] = col[0]; d[j + 1] = col[1]; d[j + 2] = col[2]; d[j + 3] = code === C.INK || code === C.LIGHT ? alpha : 255;
    }
    const tmp = document.createElement('canvas');
    tmp.width = r.w; tmp.height = r.h;
    tmp.getContext('2d').putImageData(img, 0, 0);
    g.drawImage(tmp, 0, 0);
    $('viewEmpty').hidden = true;

    const marks = $('marks');
    while (marks.firstChild) marks.removeChild(marks.firstChild);
    marks.setAttribute('viewBox', '0 0 ' + r.w + ' ' + r.h);
    const NS = 'http://www.w3.org/2000/svg';
    const unit = Math.max(r.w, r.h) / 100;
    r.gaps.slice(0, 30).forEach((gp, i) => {
      const cx = (gp.x + gp.tx) / 2, cy = (gp.y + gp.ty) / 2;
      const rad = Math.max(unit * 2.2, Math.hypot(gp.x - gp.tx, gp.y - gp.ty) / 2 + unit);
      const circle = document.createElementNS(NS, 'circle');
      circle.setAttribute('cx', cx); circle.setAttribute('cy', cy); circle.setAttribute('r', rad);
      circle.setAttribute('class', 'gap-ring');
      circle.setAttribute('stroke-width', unit * 0.5);
      marks.append(circle);
      const label = document.createElementNS(NS, 'text');
      label.setAttribute('x', cx + rad + unit * 0.6); label.setAttribute('y', cy - rad * 0.4);
      label.setAttribute('font-size', unit * 3.4);
      label.setAttribute('class', 'gap-no');
      label.textContent = String(i + 1);
      marks.append(label);
    });
  }

  function li(cls, text, sub) {
    const e = el('li', cls, text);
    if (sub) e.append(el('span', 'sub', sub));
    return e;
  }

  function renderReport(r) {
    const o = r.options;
    const nThin = r.thin.parts.length, nIsl = r.islands.pieces.length, nGap = r.gaps.length;
    $('cThin').textContent = r.thin.resolvable ? nThin : '?';
    $('cIsland').textContent = nIsl;
    $('cGap').textContent = nGap;
    const list = $('findings');
    list.replaceChildren();
    if (r.empty) {
      $('verdict').textContent = '線が見つかりませんでした。「白と黒の境目」を動かすか、白い線の図案なら反転を選んでください。';
      return;
    }
    const total = (r.thin.resolvable ? nThin : 0) + nIsl + nGap;
    $('verdict').textContent = total
      ? '幅 ' + f2(r.widthMm) + ' mm で作ると、' + total + ' か所を確かめた方がよさそうです（目安）。'
      : '幅 ' + f2(r.widthMm) + ' mm では、目立つ問題は見つかりませんでした（目安）。';
    if (!r.thin.resolvable) {
      list.append(li('f-warn', '画像が粗く、細すぎる線を測れません。',
        'この寸法では 1 画素が ' + f2(r.mmPerPx) + ' mm（約 ' + Math.round(r.dpi) + ' dpi）で、下限 ' + f2(o.minLineMm) + ' mm より粗いためです。もっと細かくスキャンするか、仕上がりを大きくしてください。'));
    } else if (r.thin.minLinePx < 3) {
      list.append(li('f-warn', '画像がやや粗く、細い線の判定はおおまかです。',
        '下限 ' + f2(o.minLineMm) + ' mm が約 ' + f2(r.thin.minLinePx) + ' 画素にしかなりません。600 dpi 前後でのスキャンをおすすめします。'));
    }
    if (nThin) {
      const min = Math.min.apply(null, r.thin.parts.map((p) => p.widthMm));
      list.append(li('f-thin', '細すぎる線が ' + nThin + ' か所あります（赤）。',
        'いちばん細い所は約 ' + f2(min) + ' mm で、下限は ' + f2(o.minLineMm) + ' mm です。線を太く描き直すか、仕上がりを大きくします。'));
    }
    if (r.islands.detached) {
      list.append(li('f-island', 'ほかとつながらないかたまりが ' + r.islands.detached + ' 個あります（橙）。',
        'ひと続きで切り抜くと、切ったときに外れて落ちます。つなぎ（ブリッジ）を描き足すか、別の部品として扱います。'));
    }
    const tinyOnly = r.islands.pieces.filter((p) => p.tiny && !p.detached).length;
    if (tinyOnly) {
      list.append(li('f-island', '小さすぎる点が ' + tinyOnly + ' 個あります（橙）。',
        f2(o.minAreaMm2) + ' mm² より小さい点は、' + (o.process === 'stamp' ? '版が欠けたり、押してもかすれたりします。' : o.process === 'engrave' ? '彫ると見えなくなることがあります。' : '切ると飛んだり、焦げたりします。')));
    }
    if (nGap) {
      const min = Math.min.apply(null, r.gaps.map((g) => g.gapMm));
      list.append(li('f-gap', '閉じていない線が ' + nGap + ' か所あります（青い丸と番号）。',
        'いちばん狭いすき間は約 ' + f2(min) + ' mm です。' + (o.process === 'cut' ? '囲んだつもりの形が切り抜けません。線をつなげて描き直します。' : 'つなげるつもりなら描き足し、離すつもりなら広げます。')));
      const sub = el('ol', 'gap-list');
      r.gaps.slice(0, 12).forEach((g) => sub.append(el('li', '', 'すき間 約 ' + f2(g.gapMm) + ' mm')));
      const wrap = el('li', 'f-gap-list');
      wrap.append(sub);
      list.append(wrap);
    }
    if (r.removed.dots || r.removed.holes) {
      list.append(li('f-info', 'ゴミとして、点 ' + r.removed.dots + ' 個と小さな穴 ' + r.removed.holes + ' 個を消しました。',
        f2(o.speckMm2) + ' mm² より小さいものです。必要な点まで消えたら「ゴミとして消す点」を小さくします。'));
    }
  }

  function renderSvg(r) {
    if (state.svgUrl) URL.revokeObjectURL(state.svgUrl);
    const blob = new Blob([r.svg], { type: 'image/svg+xml' });
    state.svgUrl = URL.createObjectURL(blob);
    const box = $('svgPreview');
    box.replaceChildren();
    if (r.empty) {
      box.append(el('p', 'view-empty', '線が見つからないので、SVG は空です。'));
    } else {
      const img = el('img');
      img.src = state.svgUrl;
      img.alt = '線起こしした SVG の見た目（幅 ' + f2(r.widthMm) + ' mm）';
      box.append(img);
    }
    $('sSize').textContent = f2(r.widthMm) + ' × ' + f2(r.heightMm) + ' mm';
    $('sContours').textContent = r.stats.contours.toLocaleString('ja-JP');
    $('sNodes').textContent = r.stats.nodes.toLocaleString('ja-JP');
    $('sBytes').textContent = r.stats.bytes < 1024 ? r.stats.bytes + ' B' : (r.stats.bytes / 1024).toFixed(1) + ' KB';
    $('svgCode').value = r.svg;
    $('saveBtn').disabled = r.empty;
    $('copyBtn').disabled = r.empty;
    const o = r.options;
    $('svgNote').textContent = (o.process === 'cut'
      ? '切る線（塗りなし、線の太さ 0.1 mm）で書き出しています。'
      : o.levels > 1 ? '色（灰色の濃さ）ごとに層を分けた塗りつぶしで書き出しています。' : '黒の塗りつぶしで書き出しています。') +
      (o.mirror ? '左右反転しています。' : '') + '単位は mm です。';
  }

  function render(r) {
    state.result = r;
    const o = r.options;
    if (!$('autoThreshold').checked) {
      $('thresholdVal').textContent = String(r.threshold);
    } else {
      $('thresholdVal').textContent = '自動（' + r.threshold + '）';
      $('threshold').value = String(r.threshold);
    }
    $('pxMm').textContent = f2(r.mmPerPx);
    $('scaleNote').textContent = '1 画素 = ' + f2(r.mmPerPx) + ' mm（約 ' + Math.round(r.dpi) + ' dpi 相当）・' + S.PRESETS[o.process].name;
    drawView(r);
    renderReport(r);
    renderSvg(r);
  }

  /* ---------- 保存・コピー ---------- */

  function fileName() {
    const r = state.result;
    if (!r) return 'senokoshi.svg';
    return state.baseName + '-' + r.options.process + '-' + f2(r.widthMm) + 'x' + f2(r.heightMm) + 'mm.svg';
  }
  function save() {
    if (!state.result || !state.svgUrl) return;
    const a = el('a');
    a.href = state.svgUrl;
    a.download = fileName();
    document.body.append(a);
    a.click();
    a.remove();
    toast(fileName() + ' を保存しました');
  }
  async function copy() {
    if (!state.result) return;
    try {
      await navigator.clipboard.writeText(state.result.svg);
      toast('SVG のコードをコピーしました');
    } catch (e) {
      const t = $('svgCode');
      t.closest('details').open = true;
      t.focus();
      t.select();
      toast('コピーできませんでした。選んだコードをコピーしてください');
    }
  }

  /* ---------- つなぎこみ ---------- */

  function init() {
    applyPreset('cut');
    $('fileInput').addEventListener('change', (e) => loadFile(e.target.files && e.target.files[0]));
    const drop = $('drop');
    ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      loadFile(f);
    });
    document.addEventListener('paste', (e) => {
      const items = (e.clipboardData && e.clipboardData.items) || [];
      for (const it of items) {
        if (it.kind === 'file' && /^image\//.test(it.type)) {
          const f = it.getAsFile();
          if (f) { e.preventDefault(); loadFile(new File([f], '貼り付けた画像.png', { type: f.type })); }
          return;
        }
      }
    });
    $('sampleBtn').addEventListener('click', () => {
      const c = drawSample();
      setSource(c, c.width, c.height, '見本の図案');
      $('kakunin').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
    document.querySelectorAll('input[name="process"]').forEach((r) => r.addEventListener('change', () => {
      applyPreset(processValue());
      schedule(0);
    }));
    $('resetPreset').addEventListener('click', () => { applyPreset(processValue()); schedule(0); });
    $('threshold').addEventListener('input', () => {
      $('autoThreshold').checked = false;
      $('thresholdVal').textContent = $('threshold').value;
      schedule();
    });
    $('autoThreshold').addEventListener('change', () => schedule(0));
    $('widthMm').addEventListener('input', () => { updateHeight(); schedule(400); });
    ['invert', 'levels', 'minLineMm', 'minAreaMm2', 'gapMm', 'speckMm2', 'oneBody', 'smooth', 'mirror'].forEach((id) => {
      $(id).addEventListener(id === 'levels' || id === 'smooth' || $(id).type === 'checkbox' ? 'change' : 'input', () => schedule());
    });
    $('showOriginal').addEventListener('change', () => { if (state.result) drawView(state.result); });
    $('saveBtn').addEventListener('click', save);
    $('copyBtn').addEventListener('click', copy);
  }

  init();
})();
