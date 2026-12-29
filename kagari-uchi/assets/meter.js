// 描画を終えたフレームに、次の requestAnimationFrame までの実時間を対応させる。
(function () {
  'use strict';

  const labels = { rise: '立ち上がり', shot: '単発', burst: '連射', down: '隠れる', rest: '待機', total: '全体' };
  const slowMs = 25;
  function phase(game, up, beforeLift) {
    const p = game.pose;
    // 開始演出だけの構えと戻りを、プレイヤー操作の集計に混ぜない。
    if (!game.peeked && p.firedAt < 0) return 'rest';
    if (!up) return p.lift < beforeLift || p.sight > 0 ? 'down' : 'rest';
    if (game.model.poses && (p.lift < 1 || p.sight < 0.78)) return 'rise';
    const holding = game.cooldown > 0 && game.pointer !== null && !game.peek;
    const firing = game.time - p.firedAt <= 0.15 || p.recoil >= 0.07 || holding;
    if (p.firedAt < 0 || !firing) return 'rest';
    return game.shotsHeld > 1 ? 'burst' : 'shot';
  }

  const empty = () => ({ frames: 0, time: 0, work: 0, worst: 0, slow: 0 });
  function add(row, elapsed, work) {
    row.frames++;
    row.time += elapsed;
    row.work += work;
    row.worst = Math.max(row.worst, elapsed);
    if (elapsed >= slowMs) row.slow++;
  }
  const fps = (row) => Math.round(row.frames * 1000 / row.time);
  const cost = (row) => (row.work / row.frames).toFixed(1);

  function create() {
    const totals = Object.fromEntries(Object.keys(labels).map((key) => [key, empty()]));
    // 端末のリフレッシュレートを 60 に丸めない。直近の分だけ再利用し、表示は秒 4 回まで。
    const ring = new Float64Array(256 * 2);
    let count = 0, cursor = 0, last = null, lastWork, lastPhase, refresh = 0;
    function resume() {
      count = cursor = refresh = 0;
      last = null;
    }
    function record(now, current, work) {
      if (last !== null && now > last) {
        const gap = now - last;
        add(totals.total, gap, lastWork);
        add(totals[lastPhase], gap, lastWork);
        ring[cursor] = gap;
        ring[cursor + 1] = lastWork;
        cursor = (cursor + 2) % ring.length;
        count = Math.min(count + 1, ring.length / 2);
        refresh += gap;
      }
      last = now;
      lastPhase = current;
      lastWork = work;
      if (refresh < 250) return null;
      refresh = 0;
      const recent = empty();
      for (let i = 1; i <= count && recent.time < 999.99; i++) {
        const j = (cursor - i * 2 + ring.length) % ring.length;
        add(recent, ring[j], ring[j + 1]);
      }
      return recent;
    }
    return { record, resume, totals };
  }

  function panel() {
    const $ = (id) => document.getElementById(id);
    const box = $('meter'), state = $('meterPhase');
    let meter, previous, method;
    function clearDisplay() {
      if (meter) {
        previous = '';
        state.textContent = '計測中';
        $('meterFps').textContent = '— FPS';
        $('meterTimes').textContent = $('meterSlow').textContent = '';
        box.classList.remove('slow');
      }
    }
    function start(enabled) {
      meter = enabled ? create() : null;
      box.hidden = !meter;
      clearDisplay();
    }
    function frame(now, current, work, renderer) {
      const row = meter.record(now, current, work);
      if (current !== previous || renderer !== method) {
        state.textContent = labels[current] + ' ・ ' + renderer;
        previous = current;
        method = renderer;
      }
      if (!row) return;
      $('meterFps').textContent = fps(row) + ' FPS';
      $('meterTimes').textContent = '処理 ' + cost(row) + '  最長 ' + row.worst.toFixed(1) + ' ms';
      $('meterSlow').textContent = '遅延 ' + row.slow + '回';
      box.classList.toggle('slow', row.slow > 0);
    }
    function summary(id) {
      const view = $(id);
      view.hidden = !meter;
      if (!meter) return;
      const table = document.createElement('table');
      table.createCaption().textContent = '今回の計測（時間はミリ秒）';
      const head = table.createTHead().insertRow();
      for (const name of ['動作', '平均FPS', '処理', '最長', '遅延']) {
        const th = document.createElement('th');
        th.textContent = name;
        head.append(th);
      }
      const body = table.createTBody();
      for (const key of ['rise', 'shot', 'burst', 'down', 'total']) {
        const data = meter.totals[key], row = body.insertRow();
        const th = document.createElement('th');
        th.textContent = labels[key];
        row.append(th);
        const values = data.frames ? [fps(data), cost(data), data.worst.toFixed(1), data.slow + '回'] : ['—', '—', '—', '—'];
        for (const value of values) row.insertCell().textContent = value;
        if (data.slow) row.lastChild.classList.add('slow');
      }
      view.replaceChildren(table);
    }
    return { start, frame, summary, resume() { meter?.resume(); clearDisplay(); } };
  }

  const api = { create, phase, labels, fps, cost, slowMs, panel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUMeter = api;
})();
