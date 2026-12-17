/* 開発小道具で共通の小さな処理（window.Devkit）。各ツールの app.js より先に読む。
   入力はすべてブラウザの中で扱い、外部へ送らない（fetch や XMLHttpRequest を使わない） */
(function (root) {
  'use strict';

  function $(sel, base) { return (base || document).querySelector(sel); }
  function $$(sel, base) { return Array.prototype.slice.call((base || document).querySelectorAll(sel)); }

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }

  // 保存値が壊れていたり形が違ったりしたら、既定値に戻す（frontend.md の方針）
  function load(key, fallback, check) {
    try {
      var raw = root.localStorage.getItem(key);
      if (raw === null) return fallback;
      var v = JSON.parse(raw);
      if (check && !check(v)) return fallback;
      return v;
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

  function debounce(fn, ms) {
    var t = null;
    return function () {
      var self = this, args = arguments;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  // クリップボードへ。使えないブラウザ（http や古い端末）では、選択してコピーする方法に戻す
  function copy(text, button) {
    function done(ok) {
      if (!button) return ok;
      var label = button.getAttribute('data-label') || button.textContent;
      button.setAttribute('data-label', label);
      button.textContent = ok ? 'コピーしました' : 'コピーできませんでした';
      setTimeout(function () { button.textContent = label; }, 1500);
      return ok;
    }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      return done(ok);
    }
    try {
      if (root.navigator && root.navigator.clipboard && root.isSecureContext) {
        return root.navigator.clipboard.writeText(text).then(function () { return done(true); }, fallback);
      }
    } catch (e) {}
    return Promise.resolve(fallback());
  }

  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // <div class="dk-switch"><button data-value="js" aria-pressed="true">…</button>…</div> の切り替え
  function switchGroup(el, value, onChange) {
    var buttons = $$('button[data-value]', el);
    function set(v, fire) {
      var found = buttons.some(function (b) { return b.getAttribute('data-value') === v; });
      if (!found) v = buttons[0].getAttribute('data-value');
      buttons.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-value') === v ? 'true' : 'false'); });
      if (fire && onChange) onChange(v);
      return v;
    }
    buttons.forEach(function (b) {
      b.type = 'button';
      b.addEventListener('click', function () { set(b.getAttribute('data-value'), true); });
    });
    set(value, false);
    return { set: function (v) { return set(v, true); }, get: function () {
      var on = buttons.filter(function (b) { return b.getAttribute('aria-pressed') === 'true'; })[0];
      return on ? on.getAttribute('data-value') : null;
    } };
  }

  function msg(el, text, kind) {
    if (!el) return;
    el.textContent = text || '';
    el.className = 'dk-msg' + (kind ? ' ' + kind : '');
  }

  root.Devkit = { $: $, $$: $$, esc: esc, load: load, save: save, isObj: isObj, debounce: debounce, copy: copy, download: download, switchGroup: switchGroup, msg: msg };
})(window);
