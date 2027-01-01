/* ユルミ測りの画面。判定は yurumi.js（window.Yurumi）に任せ、ここでは入力・表示・コピーだけを行う。
   入力は保存しない（localStorage も使わない）。測った指定だけをページの URL（?r=）に残し、再読み込みや共有で戻せるようにする */
(function () {
  'use strict';
  const Y = window.Yurumi;
  const $ = (id) => document.getElementById(id);
  const MAX_FILE = 2 * 1024 * 1024;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function badge(level) {
    return el('span', 'badge lv-' + level, Y.LEVEL_JA[level] || level);
  }
  const fmt3 = (v) => v.join('.');
  function cmp3(a, b) {
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    return 0;
  }

  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }
  async function copyText(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      toast(done || 'コピーしました');
    } catch (e) {
      toast('コピーできませんでした。選んでコピーしてください');
    }
  }

  /* ---------- 1. 1つの指定を測る ---------- */
  function renderExamples() {
    const box = $('examples');
    for (const ex of Y.EXAMPLES) {
      const b = el('button', 'chip', ex);
      b.type = 'button';
      b.addEventListener('click', () => {
        $('rangeInput').value = ex;
        measure();
      });
      box.append(b);
    }
  }

  function ticksOf(rows) {
    const pts = [];
    const add = (v) => { if (v && !pts.some((p) => cmp3(p, v) === 0)) pts.push(v); };
    for (const r of rows) {
      if (!r.parsed.ok || r.parsed.meta.branch) continue;
      for (const iv of r.parsed.intervals) { add(iv.lo); add(iv.hi); }
    }
    pts.sort(cmp3);
    if (pts.length === 1) add(Y.nextBreaking(pts[0]));
    pts.sort(cmp3);
    return pts;
  }

  function renderLine(rows) {
    const wrap = $('lineWrap');
    wrap.textContent = '';
    const ticks = ticksOf(rows);
    const anyUnbounded = rows.some((r) => r.parsed.ok && r.parsed.intervals.some((iv) => iv.hi === null));
    const right = anyUnbounded ? 82 : 96;
    const pos = (v) => {
      const i = ticks.findIndex((t) => cmp3(t, v) === 0);
      if (ticks.length <= 1) return 30;
      return 4 + (i * (right - 4)) / (ticks.length - 1);
    };
    const nl = el('div', 'nl');
    const vlines = (track) => {
      for (const t of ticks) {
        const v = el('span', 'vl');
        v.style.left = pos(t) + '%';
        track.append(v);
      }
    };
    for (const r of rows) {
      const line = el('div', 'nl-row');
      line.append(el('span', 'nl-name', Y.SYSTEM_JA[r.system]));
      const track = el('div', 'nl-track');
      vlines(track);
      if (!r.parsed.ok) track.append(el('span', 'nl-none', '書けない'));
      else if (r.parsed.meta.branch) track.append(el('span', 'nl-none', 'ブランチ（範囲ではない）'));
      else if (!r.parsed.intervals.length) track.append(el('span', 'nl-none', '当てはまる版なし'));
      else {
        for (const iv of r.parsed.intervals) {
          const a = pos(iv.lo);
          const b = iv.hi === null ? 100 : pos(iv.hi);
          const bar = el('span', 'nl-bar lv-' + r.level + (iv.hi === null ? ' open' : ''));
          bar.style.left = a + '%';
          bar.style.width = Math.max(b - a, 0.8) + '%';
          bar.append(el('i', 'dot in'));
          if (iv.hi !== null) bar.append(el('i', 'dot out'));
          track.append(bar);
        }
      }
      line.append(track);
      nl.append(line);
    }
    const axis = el('div', 'nl-row nl-axis');
    axis.append(el('span', 'nl-name', ''));
    const at = el('div', 'nl-track');
    ticks.forEach((t, i) => {
      // 上限なしの矢印は右端の下の段に置くので、下の段の目盛りは右端を避ける
      const s = el('span', 'tick' + (ticks.length > 4 && i % 2 && !(anyUnbounded && i === ticks.length - 1) ? ' low' : ''), fmt3(t));
      s.style.left = pos(t) + '%';
      at.append(s);
    });
    if (anyUnbounded) {
      const inf = el('span', 'tick inf', '上限なし →');
      at.append(inf);
    }
    axis.append(at);
    nl.append(axis);
    wrap.append(nl);
  }

  function verdictText(m) {
    const ok = m.rows.filter((r) => r.parsed.ok);
    if (!ok.length) return '4方式のどれでも、この指定は読めませんでした。';
    if (ok.length === 1) return Y.SYSTEM_JA[ok[0].system] + ' だけで書ける指定です。';
    if (m.agree) return '書ける方式では、どれも同じ範囲です（' + ok.map((r) => Y.SYSTEM_JA[r.system]).join('・') + '）。';
    const groups = [];
    for (const r of ok) {
      const g = groups.find((x) => x.text === r.text);
      if (g) g.names.push(Y.SYSTEM_JA[r.system]);
      else groups.push({ text: r.text, names: [Y.SYSTEM_JA[r.system]] });
    }
    return '方式によって範囲が違います。' + groups.map((g) => g.names.join('・') + ' は ' + g.text).join('、') + '。';
  }

  function measure(fromUrl) {
    const input = $('rangeInput').value;
    const m = Y.measure(input);
    $('verdict').textContent = verdictText(m);
    $('verdict').className = 'verdict ' + (m.agree ? 'same' : 'diff');
    renderLine(m.rows);
    const tb = $('sysRows');
    tb.textContent = '';
    for (const r of m.rows) {
      const tr = el('tr', 'lv-row-' + r.level);
      tr.append(el('th', 'sys', Y.SYSTEM_JA[r.system]));
      tr.lastChild.scope = 'row';
      const tdL = el('td');
      tdL.append(badge(r.level));
      tr.append(tdL);
      tr.append(el('td', 'rng', r.parsed.ok ? r.text : '—'));
      const tdM = el('td', 'memo');
      if (r.desugar) tdM.append(el('code', 'desugar', r.desugar));
      tdM.append(el('p', '', r.reason));
      if (r.alternative) {
        const p = el('p', 'alt');
        p.append('同じ範囲を ' + Y.SYSTEM_JA[r.system] + ' で書くなら ');
        p.append(el('code', '', r.alternative.text === '' ? '（指定なし）' : r.alternative.text));
        p.append('（' + r.alternative.from.map((s) => Y.SYSTEM_JA[s]).join('・') + ' の意味で）');
        tdM.append(p);
      }
      tr.append(tdM);
      tb.append(tr);
    }
    const hl = $('hints');
    hl.textContent = '';
    for (const h of m.hints) hl.append(el('li', '', h.text));
    hl.hidden = !m.hints.length;
    $('shogoRange').textContent = input.trim() === '' ? '（空）' : input.trim();
    if (!fromUrl) {
      const u = new URL(location.href);
      if (input.trim()) u.searchParams.set('r', input.trim());
      else u.searchParams.delete('r');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    }
    if (!$('checkOut').hidden) check();
  }

  /* ---------- 2. 版の一覧と照合 ---------- */
  const CELL = { yes: ['○', '当てはまる'], no: ['—', '当てはまらない'], unreadable: ['読めない', 'この方式の版として読めない'], 'n/a': ['書けない', '指定をこの方式で書けない'] };
  function check() {
    const text = $('versionsInput').value;
    const err = $('checkErr');
    err.hidden = true;
    const r = Y.checkVersions($('rangeInput').value, text);
    if (!r.count) {
      err.textContent = '版が見つかりません。1.2.3 のような版を、カンマ・空白・改行で区切るか、JSON の配列で貼ってください。';
      err.hidden = false;
      $('checkOut').hidden = true;
      return;
    }
    const pk = $('picked');
    pk.textContent = '';
    pk.append(el('p', 'picked-h', 'いちばん新しく当てはまる版（方式ごと）'));
    const grid = el('div', 'picked-grid');
    for (const s of Y.SYSTEMS) {
      const c = el('div', 'pick');
      c.append(el('span', 'pick-sys', Y.SYSTEM_JA[s]));
      const p = r.picked[s];
      if (!r.parsedBy[s].ok) c.append(el('b', 'pick-v muted', '書けない'));
      else if (!p) c.append(el('b', 'pick-v muted', 'なし'));
      else {
        c.append(el('b', 'pick-v num', p.version));
        if (p.preFallback) c.append(el('span', 'pick-note', 'リリース版が当てはまらないため、プレリリースを選ぶ'));
      }
      grid.append(c);
    }
    pk.append(grid);
    const tb = $('verRows');
    tb.textContent = '';
    for (const row of r.rows) {
      const tr = el('tr', row.differs ? 'differs' : '');
      const th = el('th', 'num', row.version);
      th.scope = 'row';
      tr.append(th);
      for (const s of Y.SYSTEMS) {
        const [mark, label] = CELL[row.cells[s]];
        const td = el('td', 'c-' + row.cells[s].replace('/', ''), mark);
        td.title = label;
        td.setAttribute('aria-label', label);
        tr.append(td);
      }
      tb.append(tr);
    }
    const diffs = r.rows.filter((x) => x.differs).length;
    $('checkNote').textContent = r.count + ' 個の版を照合しました' + (r.truncated ? '（多いので先頭の ' + Y.MAX_VERSIONS + ' 個まで）' : '') + '。' + (diffs ? '色の付いた ' + diffs + ' 行は、方式によって結果が違う版です。' : '方式による違いはありません。') + 'npm・Cargo は 1.2.3 の形（Cargo は先頭の v なし）、pip は 1.2a1 の形、Composer は 1.2.3-beta1 の形の版を読みます。';
    $('checkOut').hidden = false;
  }

  /* ---------- 3. 依存ファイル ---------- */
  let scanResult = null;
  let filter = 'all';
  function scan() {
    const err = $('scanErr');
    err.hidden = true;
    const r = Y.scanManifest($('manifestInput').value);
    if (!r.ok) {
      err.textContent = r.error;
      err.hidden = false;
      $('scanOut').hidden = true;
      scanResult = null;
      return;
    }
    scanResult = r;
    $('scanMeta').textContent = r.label + ' として、' + r.rows.length + ' 件の依存を読みました。' + Y.SYSTEM_JA[r.system] + ' の規則で判定しています。';
    $('nDanger').textContent = r.counts.danger;
    $('nWide').textContent = r.counts.wide;
    $('nNarrow').textContent = r.counts.narrow;
    $('nFixed').textContent = r.counts.fixed;
    $('nAll').textContent = r.rows.length;
    const extra = [];
    if (r.counts.skip) extra.push('対象外（手元の参照・動作環境の条件など）が ' + r.counts.skip + ' 件');
    if (r.counts.error) extra.push('読めない指定が ' + r.counts.error + ' 件');
    if (r.counts.empty) extra.push('当てはまる版がない指定が ' + r.counts.empty + ' 件');
    $('scanNote').textContent = [extra.length ? extra.join('、') + 'あります。' : '', r.note].filter(Boolean).join(' ');
    setFilter('all');
    $('scanOut').hidden = false;
  }
  function setFilter(f) {
    filter = f;
    document.querySelectorAll('.count').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === f)));
    renderDeps();
  }
  function renderDeps() {
    const list = $('deps');
    list.textContent = '';
    if (!scanResult) return;
    const rows = scanResult.rows.filter((r) => filter === 'all' || r.level === filter);
    if (!rows.length) {
      list.append(el('li', 'dep empty', 'この幅の指定はありません。'));
      return;
    }
    for (const r of rows) {
      const li = el('li', 'dep lv-' + r.level);
      const head = el('div', 'dep-head');
      head.append(badge(r.level));
      head.append(el('b', 'dep-name', r.name));
      head.append(el('span', 'dep-sec', r.section));
      li.append(head);
      const spec = el('p', 'dep-spec');
      spec.append(el('code', '', r.spec === '' ? '（空）' : r.spec));
      if (r.range) spec.append(el('span', 'dep-range', r.range));
      li.append(spec);
      li.append(el('p', 'dep-reason', r.reason));
      if (r.suggestions && r.suggestions.length) {
        const ul = el('ul', 'sugg');
        for (const s of r.suggestions) {
          const item = el('li');
          item.append(el('span', 'sugg-l', '書き換え案'));
          item.append(el('code', '', s.text));
          // 「（使っている版）」のような書き込む所のある案は、そのままでは使えないのでコピーを出さない
          if (!/（/.test(s.text)) {
            const b = el('button', 'btn small ghost', 'コピー');
            b.type = 'button';
            b.setAttribute('aria-label', r.name + ' の書き換え案 ' + s.text + ' をコピー');
            b.addEventListener('click', () => copyText(s.text));
            item.append(b);
          }
          item.append(el('span', 'sugg-n', s.note));
          ul.append(item);
        }
        li.append(ul);
      }
      list.append(li);
    }
  }
  function suggestionsText() {
    if (!scanResult) return '';
    const lines = [];
    for (const r of scanResult.rows) {
      for (const s of r.suggestions || []) lines.push('- ' + r.name + ': ' + (r.spec || '（空）') + ' → ' + s.text + '（' + s.note + '）');
    }
    return lines.join('\n');
  }

  function readFile(file) {
    if (!file) return;
    if (file.size > MAX_FILE) {
      $('manifestStatus').textContent = 'ファイルが大きすぎます（2MB まで）。';
      return;
    }
    const fr = new FileReader();
    fr.onload = () => {
      $('manifestInput').value = String(fr.result || '');
      $('manifestStatus').textContent = file.name + ' を読み込みました。';
      scan();
    };
    fr.onerror = () => { $('manifestStatus').textContent = 'ファイルを読めませんでした。'; };
    fr.readAsText(file);
  }

  /* ---------- 4. 待機期間 ---------- */
  function renderConfigs() {
    const c = Y.releaseAgeConfigs($('days').value);
    $('cfgPnpm').textContent = c.pnpm;
    $('cfgNpm').textContent = c.npm;
    $('cfgRenovate').textContent = c.renovate;
  }

  /* ---------- つなぐ ---------- */
  function init() {
    renderExamples();
    const q = new URLSearchParams(location.search).get('r');
    if (q !== null && q.length <= 200) $('rangeInput').value = q;
    $('rangeForm').addEventListener('submit', (e) => {
      e.preventDefault();
      measure();
    });
    $('checkBtn').addEventListener('click', check);
    $('versionsSample').addEventListener('click', () => {
      $('versionsInput').value = Y.SAMPLE_VERSIONS;
      check();
    });
    $('scanBtn').addEventListener('click', scan);
    document.querySelectorAll('[data-sample]').forEach((b) => b.addEventListener('click', () => {
      $('manifestInput').value = Y.SAMPLES[b.dataset.sample];
      $('manifestStatus').textContent = '例を入れました（' + b.textContent + '）。';
      scan();
    }));
    document.querySelectorAll('.count').forEach((b) => b.addEventListener('click', () => setFilter(b.dataset.f)));
    $('copySugg').addEventListener('click', () => {
      const t = suggestionsText();
      if (!t) toast('書き換え案はありません');
      else copyText(t, '書き換え案をコピーしました');
    });
    $('manifestFile').addEventListener('change', (e) => readFile(e.target.files && e.target.files[0]));
    const ta = $('manifestInput');
    ta.addEventListener('dragover', (e) => { e.preventDefault(); ta.classList.add('drop'); });
    ta.addEventListener('dragleave', () => ta.classList.remove('drop'));
    ta.addEventListener('drop', (e) => {
      e.preventDefault();
      ta.classList.remove('drop');
      readFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) scan();
    });
    $('days').addEventListener('input', renderConfigs);
    document.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copyText($(b.dataset.copy).textContent)));
    renderConfigs();
    measure(true);
  }
  init();
})();
