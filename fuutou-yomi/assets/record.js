/* フウトウヨミ：DNS の DMARC・SPF レコードの文字列の点検
   DNS は引かない（外部へ送らない決まりのため）。貼られた文字列だけを読む。
   そのため SPF の参照回数は、貼ったレコードの一番上の段だけを数えた目安になる（include 先の中身は数えられない）。
   DMARC は RFC 9989（2026年5月）のタグの一覧に合わせ、廃止された pct・rf・ri と、rua のサイズ指定（!10m など）を古い書き方として示す */
(function (root) {
'use strict';

const LV_JA = {h: '要修正', m: '見直し', l: '参考'};

/* dig や DNS の管理画面からの貼り付けを、レコードの文字列にそろえる。
   "..." "..." と分かれた文字列はつなげ、行頭の「名前 TTL IN TXT」も外す */
function normalizeTxt(line) {
  const s = String(line).trim();
  if (s.indexOf('"') < 0) return s;
  const parts = [];
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(s))) parts.push(m[1].replace(/\\(.)/g, '$1'));
  return parts.length ? parts.join('') : s;
}
/* 1 行 1 レコード。v= で始まらない行は前の行の続きとして扱う（長いレコードを折り返して貼った場合） */
function records(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/).map(normalizeTxt).filter(Boolean)) {
    if (/^v\s*=/i.test(line) || !out.length) out.push(line);
    else out[out.length - 1] += ' ' + line;
  }
  return out;
}
const sortLv = a => a.sort((x, y) => 'hml'.indexOf(x.lv) - 'hml'.indexOf(y.lv));

/* ---------- DMARC ---------- */
const DMARC_TAGS = ['v', 'p', 'sp', 'np', 'adkim', 'aspf', 'fo', 'rua', 'ruf', 'psd', 't'];
const REMOVED = {pct: 'pct', rf: 'rf', ri: 'ri'};
function orgOf(d) {
  d = String(d || '').toLowerCase().replace(/\.$/, '');
  const p = d.split('.');
  if (p.length <= 2) return d;
  return p.slice(/\.(co|ne|or|ac|ad|ed|go|gr|lg)\.jp$|\.(co|org|ac|gov)\.uk$|\.(com|net|org)\.(au|cn|tw|br)$/.test(d) ? -3 : -2).join('.');
}

function checkDmarc(text, domain) {
  const recs = records(text);
  const out = [];
  const f = (lv, code, title, detail, guide) => out.push({lv, code, title, detail, guide: guide || ''});
  if (!recs.length) return {ok: false, findings: [], tags: {}};
  const dm = recs.filter(r => /^v\s*=\s*dmarc1/i.test(r)).length;
  if (dm > 1) f('h', 'multi', 'DMARC のレコードが ' + dm + ' つあります', '同じ名前（_dmarc.ドメイン）に DMARC のレコードが複数あると、受信側はすべて捨て、DMARC がないものとして扱います（RFC 9989）。1 つにまとめてください。', 'guide/kaitei.html');
  const rec = recs[0];
  const parts = rec.split(';').map(x => x.trim()).filter(Boolean);
  const tags = Object.create(null), order = [];
  for (const p of parts) {
    const k = p.indexOf('=');
    if (k < 0) { f('m', 'syntax', '「' + p + '」は タグ=値 の形になっていません', 'タグは「p=reject」のように = でつなぎ、タグどうしは ; で区切ります。'); continue; }
    const name = p.slice(0, k).trim(), val = p.slice(k + 1).trim();
    const lname = name.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(tags, lname)) f('m', 'dup', name + ' が 2 回書かれています', '同じタグを 2 回書いたときの扱いは受信側によって違います。1 回にしてください。');
    else { tags[lname] = val; order.push({name, lname, val}); }
  }
  if (!order.length || order[0].name !== 'v' || order[0].val !== 'DMARC1') {
    f('h', 'v', 'v=DMARC1 が先頭にありません', 'DMARC のレコードは「v=DMARC1」で始める決まりで、大文字・小文字も区別されます。先頭が違うレコードは DMARC として扱われません。', 'guide/kihon.html');
  }
  const p = (tags.p || '').toLowerCase();
  const rua = tags.rua ? tags.rua.split(',').map(x => x.trim()).filter(Boolean) : [];
  if (!('p' in tags)) {
    f(rua.length ? 'm' : 'h', 'p-missing', 'p（ポリシー）がありません', rua.length ? 'p がなくても rua が正しければ、受信側は p=none として扱います（RFC 9989）。意図をはっきりさせるため p=none などを書いてください。' : 'p も rua もないレコードは、受信側が DMARC の処理をしません。', 'guide/dankai.html');
  } else if (!['none', 'quarantine', 'reject'].includes(p)) {
    f('h', 'p-bad', 'p=' + tags.p + ' は使えない値です', 'p は none・quarantine・reject のどれかです。', 'guide/dankai.html');
  } else if (p === 'none') {
    f('l', 'p-none', 'p=none（監視だけ）です', '失敗したメールも受信側はふつうどおり扱います。レポートで自分の送信元がすべて合格していると確かめられたら、quarantine へ進めます。', 'guide/dankai.html');
  }
  for (const k of ['sp', 'np']) {
    if (k in tags && !['none', 'quarantine', 'reject'].includes(tags[k].toLowerCase())) f('h', k + '-bad', k + '=' + tags[k] + ' は使えない値です', k + ' は none・quarantine・reject のどれかです。', 'guide/sp-np.html');
  }
  if (!('sp' in tags) && p && p !== 'none') f('l', 'sp-missing', 'sp がないので、サブドメインにも p=' + p + ' が使われます', 'サブドメインから出すメールの準備ができていないなら sp=none などで分けられます。そろっているならこのままで構いません。', 'guide/sp-np.html');
  if (!('np' in tags)) f('l', 'np-missing', 'np（存在しないサブドメイン）がありません', '改訂版（RFC 9989）で加わったタグです。ないときは sp、それもなければ p が使われます。存在しないサブドメインを名乗るなりすましを止めたいなら np=reject を足せます。', 'guide/sp-np.html');
  for (const k of Object.keys(REMOVED)) {
    if (!(k in tags)) continue;
    if (k === 'pct') {
      const v = tags.pct.trim();
      f('m', 'pct', 'pct=' + v + ' は改訂版で廃止された書き方です', v === '0' ? 'RFC 9989 で pct はなくなり、受信側は無視します。pct=0 で試していたなら、代わりに t=y（テスト中）を使います。' : v === '100' ? 'RFC 9989 で pct はなくなりました。pct=100 は消しても意味は変わりません。' : 'RFC 9989 で pct はなくなり、受信側は無視します（一部のメールにだけポリシーを当てる使い方はできなくなりました）。段階を試すなら t=y を使います。', 'guide/kaitei.html');
    } else {
      f('l', k, k + ' は改訂版で廃止されたタグです', 'RFC 9989 で ' + k + ' はなくなり、受信側は無視します。消して構いません。', 'guide/kaitei.html');
    }
  }
  if (!rua.length) f('m', 'rua-missing', 'rua（集計レポートの送り先）がありません', 'rua がないと集計レポートが届かず、どこから自分のドメインのメールが出ているか分かりません。例：rua=mailto:dmarc@example.jp', 'guide/rua.html');
  const dom = String(domain || '').trim().toLowerCase().replace(/^_dmarc\./, '').replace(/\.$/, '');
  for (const u of rua) {
    if (!/^mailto:/i.test(u)) { f('m', 'rua-scheme', 'rua の「' + u + '」は mailto: ではありません', '受信事業者が必ず対応するのは mailto: だけで、ほかは無視されることがあります。', 'guide/rua.html'); continue; }
    if (/![0-9]+[kmgt]?$/i.test(u)) f('l', 'rua-size', 'rua の「' + u + '」の ! のあとの大きさの指定は廃止されました', 'RFC 9989 で、送り先に付けるサイズの上限（!10m など）はなくなり、受信側は無視します。', 'guide/kaitei.html');
    const at = u.replace(/![0-9]+[kmgt]?$/i, '').replace(/^mailto:/i, '').split('@')[1] || '';
    const host = at.toLowerCase().replace(/[?].*$/, '');
    if (!host) f('m', 'rua-addr', 'rua の「' + u + '」はメールアドレスの形になっていません', 'mailto: のあとに送り先のアドレスを書きます。', 'guide/rua.html');
    else if (dom && orgOf(host) !== orgOf(dom)) f('l', 'rua-external', 'rua の送り先 ' + host + ' は別のドメインです', '別のドメインへ送るときは、送り先の側に「' + dom + '._report._dmarc.' + host + '」という TXT（v=DMARC1）が必要です。分析サービスを使うときは、ふつうサービス側が用意しています。', 'guide/rua.html');
  }
  if ('ruf' in tags) f('l', 'ruf', 'ruf（失敗レポート）を頼んでいます', '失敗レポートには件名や宛先など個人情報が入ることがあり、送らない受信事業者も多くあります。このツールは失敗レポートを読み込みません。', 'guide/ruf.html');
  if ('fo' in tags && !('ruf' in tags)) f('l', 'fo', 'ruf がないので fo は使われません', 'fo は失敗レポートを送る条件です。ruf がなければ無視されます。', 'guide/ruf.html');
  for (const k of ['adkim', 'aspf']) {
    if (!(k in tags)) continue;
    const v = tags[k].toLowerCase();
    if (v !== 'r' && v !== 's') f('m', k + '-bad', k + '=' + tags[k] + ' は使えない値です', k + ' は r（緩い）か s（厳しい）です。', 'guide/alignment.html');
    else if (v === 's') f('l', k + '-strict', k + '=s（厳しい一致）です', 'From のドメインと完全に同じでないと合格しません。サブドメインや送信サービスから出すメールが失敗しないか、レポートで確かめてください。', 'guide/alignment.html');
  }
  if ('t' in tags) {
    const v = tags.t.toLowerCase();
    if (v !== 'y' && v !== 'n') f('m', 't-bad', 't=' + tags.t + ' は使えない値です', 't は y（テスト中）か n です。', 'guide/kaitei.html');
    else if (v === 'y') f('l', 't-y', 't=y（テスト中）です', '受信側は書いたポリシーより 1 段軽い扱い（reject なら quarantine、quarantine なら none）を目安にします。p=none のときは意味がありません。', 'guide/kaitei.html');
  }
  if ('psd' in tags) {
    const v = tags.psd.toLowerCase();
    if (!['y', 'n', 'u'].includes(v)) f('m', 'psd-bad', 'psd=' + tags.psd + ' は使えない値です', 'psd は y・n・u のどれかです。', 'guide/kaitei.html');
    else if (v === 'y') f('m', 'psd-y', 'psd=y は公開サフィックスの運営者向けです', '.bank や .gov のような、ほかの人がドメインを登録する場所の運営者が使う値です。ふつうのドメインでは付けません。', 'guide/kaitei.html');
  }
  for (const o of order) {
    if (!DMARC_TAGS.includes(o.lname) && !REMOVED[o.lname]) f('m', 'unknown', o.name + ' は知られていないタグです', '受信側は知らないタグを無視します。綴りを確かめてください。');
  }
  return {ok: true, record: rec, tags, findings: sortLv(out)};
}

/* ---------- SPF ---------- */
const LOOKUP = ['include', 'a', 'mx', 'ptr', 'exists'];
const MECH = ['all', 'include', 'a', 'mx', 'ptr', 'ip4', 'ip6', 'exists'];
const IP4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}(\/([0-9]|[12]\d|3[0-2]))?$/;
const IP6 = /^[0-9a-f:.]*:[0-9a-f:.]*(\/([0-9]|[1-9]\d|1[01]\d|12[0-8]))?$/i;

function checkSpf(text) {
  const recs = records(text);
  const out = [];
  const f = (lv, code, title, detail, guide) => out.push({lv, code, title, detail, guide: guide || ''});
  if (!recs.length) return {ok: false, findings: [], lookups: 0};
  const spf = recs.filter(r => /^v=spf1(\s|$)/i.test(r));
  if (spf.length > 1) f('h', 'multi', 'SPF のレコードが ' + spf.length + ' つあります', '同じドメインに v=spf1 のレコードが 2 つ以上あると、SPF の結果はエラー（permerror）になります（RFC 7208）。1 つにまとめてください。', 'guide/spf.html');
  const rec = spf[0] || recs[0];
  if (!/^v=spf1(\s|$)/i.test(rec)) { f('h', 'v', 'v=spf1 で始まっていません', 'SPF のレコードは「v=spf1」で始めます。', 'guide/spf.html'); return {ok: true, record: rec, findings: sortLv(out), lookups: 0}; }
  const terms = rec.split(/\s+/).slice(1).filter(Boolean);
  let lookups = 0, allTerm = null, redirect = null, afterAll = [];
  const lookupTerms = [];
  for (const t of terms) {
    if (allTerm) { afterAll.push(t); continue; }
    const mod = /^([a-z][a-z0-9_.-]*)=(.*)$/i.exec(t);
    if (mod) {
      const n = mod[1].toLowerCase();
      if (n === 'redirect') { redirect = mod[2]; lookups++; lookupTerms.push(t); }
      else if (n !== 'exp') f('l', 'mod-unknown', t + ' は知られていない修飾子です', '知らない修飾子は無視されます。');
      continue;
    }
    const m = /^([+\-~?]?)([a-z0-9]+)(?::(.*?))?(\/.*)?$/i.exec(t);
    const mech = m ? m[2].toLowerCase() : '';
    if (!m || !MECH.includes(mech)) { f('h', 'mech-unknown', '「' + t + '」は SPF の書き方として読めません', '知らない書き方があると、SPF の結果はエラー（permerror）になります。綴りや空白を確かめてください。', 'guide/spf.html'); continue; }
    const q = m[1] || '+', val = m[3] || '';
    if (LOOKUP.includes(mech)) { lookups++; lookupTerms.push(t); }
    if (mech === 'ptr') f('m', 'ptr', 'ptr は使わないよう求められています', 'RFC 7208 は ptr を「使うべきでない」としています。遅く、当てにならないためです。ip4・ip6・include に置き換えてください。', 'guide/spf.html');
    if ((mech === 'include' || mech === 'exists') && !val) f('h', 'no-domain', mech + ' のあとにドメインがありません', mech + ':ドメイン の形で書きます。', 'guide/spf.html');
    if (mech === 'ip4' && !IP4.test(val)) f('h', 'ip4', 'ip4 の「' + val + '」は IPv4 のアドレスとして読めません', '例：ip4:192.0.2.0/24', 'guide/spf.html');
    if (mech === 'ip6' && !IP6.test(val + (m[4] || ''))) f('h', 'ip6', 'ip6 の「' + val + '」は IPv6 のアドレスとして読めません', '例：ip6:2001:db8::/32', 'guide/spf.html');
    if (mech === 'all') allTerm = q;
  }
  if (afterAll.length) f('m', 'after-all', 'all のあとの「' + afterAll.join(' ') + '」は使われません', 'SPF は左から順に見て、all で必ず止まります。all は最後に置きます。', 'guide/spf.html');
  if (redirect && allTerm) f('l', 'redirect-ignored', 'all があるので redirect は使われません', 'redirect は all がないときだけ使われます。', 'guide/spf.html');
  if (allTerm === '+') f('h', 'plus-all', '+all（だれでも合格）になっています', 'どこから送っても SPF が合格するので、なりすましを防げません。-all か ~all にしてください。', 'guide/spf.html');
  else if (allTerm === '?') f('m', 'neutral-all', '?all（判断しない）になっています', '書いていない送信元も「どちらでもない」になり、SPF が役に立ちにくくなります。送信元を書きそろえたら ~all か -all にします。', 'guide/spf.html');
  else if (!allTerm && !redirect) f('m', 'no-all', 'all も redirect もありません', '最後まで一致しないと結果は「どちらでもない（neutral）」になります。最後に ~all か -all を置きます。', 'guide/spf.html');
  else if (allTerm === '~') f('l', 'soft-all', '~all（ソフトフェイル）です', 'DMARC を quarantine・reject にしていれば、DMARC の判定は -all と同じです。DMARC を見ない受信側には -all の方が強く伝わります。', 'guide/spf.html');
  if (lookups > 10) f('h', 'lookups-over', 'DNS を引く書き方が ' + lookups + ' 個あり、上限の 10 を超えています', 'include・a・mx・ptr・exists・redirect は合わせて 10 回までです。超えると SPF の結果はエラー（permerror）になり、DMARC の SPF 側は合格しません。include 先の中の分も数えるので、実際はもっと多くなります。', 'guide/spf.html');
  else if (lookups >= 8) f('m', 'lookups-near', 'DNS を引く書き方が ' + lookups + ' 個あり、上限の 10 に近いです', 'ここで数えたのは貼ったレコードの一番上の段だけです。include 先の中にも include などがあれば、その分も足されます。', 'guide/spf.html');
  if (rec.length > 255 && String(text).indexOf('"') < 0) f('l', 'long', 'レコードが ' + rec.length + ' 文字あります', 'DNS の TXT は 1 つの文字列が 255 文字までなので、"..." "..." と分けて登録します。管理画面によっては自動で分けます。', 'guide/spf.html');
  return {ok: true, record: rec, findings: sortLv(out), lookups, lookupTerms};
}

const API = {checkDmarc, checkSpf, normalizeTxt, LV_JA};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.FuutouRecord = API;
})(typeof self !== 'undefined' ? self : this);
