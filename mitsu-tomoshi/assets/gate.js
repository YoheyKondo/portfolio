// 合言葉の入力画面。正しい番号を入れるまで使えないようにする（2026-12-26 ユーザー決定「折り紙と車クイズ以外には…パスワードをつけて」）。
// 番号はヨルカケ ../../yoru-kake/assets/gate.js と同じ。番号そのものはリポジトリに書かない。
// 正しく入れた端末では、次からは聞かない（localStorage に照合用の値を残す）。
//
// Why not 番号をそのまま書いて比べる: 公開リポジトリなので、ファイルを開いた人にすぐ読まれる。照合はハッシュ（SHA-256）で行う。
//   ただしサーバーのない静的なページなので、ソースを読めば入力画面を飛ばせる。4 桁なら総当たりもすぐ終わる。
//   本当に人を限るなら、サーバー側の認証（ホスティングの変更）が要る。これは目隠しの扉。
// Why not ページを読み込む前に止める: GitHub Pages はファイルを誰にでも返すので、止める場所がない。
// Why not ヨルカケと同じく画面の中の重ねる画面にする: この作品は説明や設定もページに並ぶので、ページ全体を覆う。
//   覆っている間は後ろを inert にして、本体が注目を移したり押されたりしないようにする。本体は window でキーを受けているので、
//   キーも window の捕捉の段階で止める（入力欄で押した Enter で後ろのゲームが始まらないように。文字の入力と送信は既定の動作なので止まらない）。
(function () {
  'use strict';

  // 番号の前に付けてからハッシュにする（ほかのサイトの同じ番号のハッシュと一致させないため）
  const SALT = 'mitsu-tomoshi:';
  const HASH = '5b59817a241f5a4685efb3c1510fcbf8146541f56982f25a9919c75c19bbf140';
  // 正しく入れた端末に残す。番号を変えたら HASH が変わり、もう一度聞かれる
  const STORE = 'mitsu-tomoshi.gate';
  // 開いたあとに注目を移す先（null なら動かさない）
  const NEXT = '#title:not([hidden]) button:not([hidden])';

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

  // この script はページの部品のあと、本体の script の前に置くので、ここで後ろの部品はそろっている
  const behind = Array.from(document.body.children).filter((el) => el !== gate && el.tagName !== 'SCRIPT' && !el.inert);
  for (const el of behind) el.inert = true;
  const KEY_EVENTS = ['keydown', 'keypress', 'keyup'];
  const hold = (e) => e.stopPropagation();
  for (const type of KEY_EVENTS) window.addEventListener(type, hold, true);

  const form = document.getElementById('gateForm');
  const input = document.getElementById('gatePin');
  const msg = document.getElementById('gateMsg');
  const open = () => {
    try { localStorage.setItem(STORE, HASH); } catch (e) { /* 次も聞くだけ */ }
    for (const type of KEY_EVENTS) window.removeEventListener(type, hold, true);
    for (const el of behind) el.inert = false;
    gate.remove();
    const next = NEXT && document.querySelector(NEXT);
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
