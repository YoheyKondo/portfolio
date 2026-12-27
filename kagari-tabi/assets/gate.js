// 合言葉の入力画面（ヨルカケの assets/gate.js と同じ作りで、番号も同じ）。正しい番号を入れるまでゲームを遊べないようにする（2026-12-27 ユーザー決定「画面からはアクセスが簡単にできないように他アプリと同様に（同じ番号の）パスワード設定」。番号そのものはリポジトリに書かない）。
// 正しく入れた端末では、次からは聞かない（localStorage に照合用の値を残す）。
//
// Why not 番号をそのまま書いて比べる: 公開リポジトリなので、ファイルを開いた人にすぐ読まれる。照合はハッシュ（SHA-256）で行う。
//   ただしサーバーのない静的なページなので、ソースを読めば入力画面を飛ばせる。4 桁なら総当たりもすぐ終わる。
//   本当に人を限るなら、サーバー側の認証（ホスティングの変更）が要る。これは目隠しの扉。
// Why not ページを読み込む前に止める: GitHub Pages はファイルを誰にでも返すので、止める場所がない。
(function () {
  'use strict';

  // 番号の前に付けてからハッシュにする（ほかのサイトの同じ番号のハッシュと一致させないため）
  const SALT = 'kagari-tabi:';
  const HASH = 'da5ab93e7a4fe40698e0139f4719c54c90351c65692c69b762013c8b18931e06';
  // 正しく入れた端末に残す。番号を変えたら HASH が変わり、もう一度聞かれる
  const STORE = 'kagari-tabi.gate';

  async function hashPin(pin, subtle) {
    const data = new TextEncoder().encode(SALT + String(pin).trim());
    const buf = await subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function checkPin(pin, subtle) {
    return (await hashPin(pin, subtle)) === HASH;
  }
  // その端末で、もう正しく入れてあるか
  function unlocked(saved) {
    return saved === HASH;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { hashPin, checkPin, unlocked, HASH, STORE };
    return;
  }

  const gate = document.getElementById('gate');
  let saved = null;
  try { saved = localStorage.getItem(STORE); } catch (e) { /* 保存できない端末では毎回聞く */ }
  if (unlocked(saved)) { gate.remove(); return; }

  const form = document.getElementById('gateForm');
  const input = document.getElementById('gatePin');
  const msg = document.getElementById('gateMsg');
  const open = () => {
    try { localStorage.setItem(STORE, HASH); } catch (e) { /* 次も聞くだけ */ }
    gate.remove();
    const next = document.querySelector('.ov:not([hidden]) button:not([hidden])');
    if (next) next.focus({ preventScroll: true });
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const subtle = window.crypto && window.crypto.subtle;
    if (!subtle) { msg.textContent = 'このブラウザでは確かめられません（https で開いてください）'; return; }
    if (await checkPin(input.value, subtle)) { open(); return; }
    msg.textContent = '番号が違います';
    input.value = '';
    input.focus();
  });
  input.focus();
})();
