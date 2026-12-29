// 反動の既定値は各撃ち手の部位表。ここにはこの端末で変更した項目だけを保存する。
(function () {
  'use strict';

  const limits = { compression: 0.16, bounce: 1.6, sway: 1.6 };
  const keys = Object.keys(limits);
  function normalize(raw, heroes) {
    let saved;
    try { saved = JSON.parse(raw); } catch {}
    const tuning = {};
    for (const hero of Object.keys(heroes)) {
      const overrides = {};
      for (const key of keys) {
        const value = saved?.tuning?.[hero]?.[key];
        if (Number.isFinite(value) && value >= 0 && value <= limits[key]) overrides[key] = value;
      }
      tuning[hero] = overrides;
    }
    return { showFps: saved?.showFps === true, tuning };
  }

  function connect({ store, heroes, selected, defaults, models, reduce, toggle }) {
    const $ = (id) => document.getElementById(id);
    const dialog = $('settings'), enable = $('meterEnabled'), tuning = $('tuning');
    const buttons = { momiji: $('adjustMomiji'), rin: $('adjustRin'), kohaku: $('adjustKohaku'), ginba_rino: $('adjustGinba_rino') };
    let raw;
    try { raw = localStorage.getItem(store); } catch {}
    const prefs = normalize(raw, heroes);
    function save() {
      try { localStorage.setItem(store, JSON.stringify(prefs)); }
      catch { $('saveNote').textContent = 'この端末では保存できないため、今回だけ適用します。'; }
    }
    let hero, base;
    function display(key) {
      const value = Number($(key).value).toFixed(key === 'compression' ? 1 : 0) + '%';
      $(key + 'Value').textContent = value;
      $(key).setAttribute('aria-valuetext', value);
    }
    function render() {
      const values = { ...base, ...prefs.tuning[hero] };
      for (const key of keys) {
        $(key).value = (values[key] * 100).toFixed(1);
        display(key);
      }
      tuning.disabled = false;
      $('resetMotion').textContent = heroes[hero].name + 'の初期値に戻す';
      $('motionNote').textContent = reduce ? '端末の「動きを減らす」が有効です。反動は停止中です。' : '撃ち手ごとに保存します。0%でその動きを止めます。';
    }
    async function choose(id) {
      hero = id;
      tuning.disabled = true;
      for (const [key, button] of Object.entries(buttons)) button.setAttribute('aria-pressed', String(id === key));
      $('motionNote').textContent = '読み込み中…';
      try {
        const values = await defaults(id);
        if (hero !== id) return;
        base = values;
        render();
      } catch {
        if (hero === id) $('motionNote').textContent = '設定を読めません。撃ち手をもう一度選んでください。';
      }
    }
    function open() {
      if (dialog.open || $('gate')) return;
      choose(selected());
      dialog.showModal();
      dialog.scrollTop = 0;
    }
    for (const button of [$('btnSettings'), $('btnPauseSettings')]) button.addEventListener('click', open);
    $('settingsClose').addEventListener('click', () => dialog.close());
    for (const [id, button] of Object.entries(buttons)) button.addEventListener('click', () => choose(id));
    enable.checked = prefs.showFps;
    enable.addEventListener('change', () => {
      prefs.showFps = enable.checked;
      toggle(prefs.showFps);
      save();
    });
    for (const key of keys) {
      $(key).addEventListener('input', () => {
        if (tuning.disabled) return;
        const value = Math.round(Number($(key).value) * 10) / 1000;
        if (value === base[key]) delete prefs.tuning[hero][key];
        else prefs.tuning[hero][key] = value;
        if (models.has(hero)) models.get(hero).motion[key] = value;
        display(key);
      });
      // 指を滑らせている間にストレージへ連続して書き込まない。
      $(key).addEventListener('change', save);
    }
    $('resetMotion').addEventListener('click', () => {
      prefs.tuning[hero] = {};
      if (models.has(hero)) Object.assign(models.get(hero).motion, base);
      render();
      save();
    });
    return prefs;
  }

  const api = { normalize, connect };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUSettings = api;
})();
