/* フウトウヨミ：DMARC 集計レポート（rua）の読み取りと集計
   形式は RFC 9990（2026年5月、名前空間 urn:ietf:params:xml:ns:dmarc-2.0）と、
   それより前の RFC 7489 の形式（名前空間なし、policy_published に pct がある）の両方を読む。
   合否は、受信事業者がレポートに書いた policy_evaluated（DKIM か SPF のどちらかが合格なら DMARC 合格）をそのまま使い、
   こちらでアライメントを計算し直さない（受信側の判断を見るためのツールなので）。
   計算し直すのは、失敗の原因の「推定」のための目安だけ */
(function (root) {
'use strict';

const X = (typeof module !== 'undefined' && module.exports) ? require('./xml.js') : root.FuutouXml;
const NS2 = 'urn:ietf:params:xml:ns:dmarc-2.0';
const POLICIES = ['none', 'quarantine', 'reject'];

const lower = s => String(s || '').trim().toLowerCase();
const int = s => { const n = parseInt(String(s).trim(), 10); return Number.isFinite(n) && n >= 0 ? n : null; };

class NotAggregate extends Error {}

/* XML の木 1 つを、扱いやすい形のレポートにする */
function parseReport(tree, file) {
  if (!tree || tree.n !== 'feedback') {
    throw new NotAggregate('DMARC の集計レポート（<feedback> で始まる XML）ではありません');
  }
  const meta = X.kid(tree, 'report_metadata');
  const pol = X.kid(tree, 'policy_published');
  if (!meta || !pol) throw new NotAggregate('report_metadata か policy_published がありません');
  const warn = [];
  const begin = int(X.txt(meta, 'date_range/begin')), end = int(X.txt(meta, 'date_range/end'));
  if (begin === null || end === null) warn.push('期間（date_range）が読めません');
  const p = lower(X.txt(pol, 'p'));
  const policy = {
    domain: lower(X.txt(pol, 'domain')).replace(/\.$/, ''),
    p: POLICIES.includes(p) ? p : '',
    sp: lower(X.txt(pol, 'sp')),
    np: lower(X.txt(pol, 'np')),
    adkim: lower(X.txt(pol, 'adkim')),
    aspf: lower(X.txt(pol, 'aspf')),
    pct: X.txt(pol, 'pct'),
    testing: lower(X.txt(pol, 'testing')),
    discovery: lower(X.txt(pol, 'discovery_method'))
  };
  if (!policy.domain) warn.push('対象のドメイン（policy_published/domain）がありません');
  const records = [];
  let badCount = 0;
  for (const r of X.kids(tree, 'record')) {
    const row = X.kid(r, 'row');
    const pe = X.kid(row, 'policy_evaluated');
    const count = int(X.txt(row, 'count'));
    if (count === null) { badCount++; continue; }
    const ids = X.kid(r, 'identifiers');
    const auth = X.kid(r, 'auth_results');
    records.push({
      ip: X.txt(row, 'source_ip').toLowerCase(),
      count,
      disposition: lower(X.txt(pe, 'disposition')),
      dkim: lower(X.txt(pe, 'dkim')) === 'pass' ? 'pass' : 'fail',
      spf: lower(X.txt(pe, 'spf')) === 'pass' ? 'pass' : 'fail',
      reasons: X.kids(pe, 'reason').map(x => lower(X.txt(x, 'type'))).filter(Boolean),
      headerFrom: lower(X.txt(ids, 'header_from')).replace(/\.$/, ''),
      envFrom: lower(X.txt(ids, 'envelope_from')).replace(/\.$/, ''),
      authDkim: X.kids(auth, 'dkim').map(d => ({domain: lower(X.txt(d, 'domain')), selector: X.txt(d, 'selector'), result: lower(X.txt(d, 'result'))})),
      authSpf: X.kids(auth, 'spf').map(s => ({domain: lower(X.txt(s, 'domain')), result: lower(X.txt(s, 'result'))}))
    });
  }
  if (badCount) warn.push('通数（count）が読めない行を ' + badCount + ' 行飛ばしました');
  if (!records.length) warn.push('レコード（record）がありません');
  return {
    file: file || '',
    org: X.txt(meta, 'org_name') || '（名前なし）',
    reportId: X.txt(meta, 'report_id'),
    begin, end,
    format: tree.a.xmlns === NS2 ? 'new' : 'old',
    policy, records, warn
  };
}

/* 同じレポートを 2 回数えないための鍵（事業者と report_id） */
const reportKey = r => r.org + '\u0000' + (r.reportId || r.file + r.begin);

/* UTC の日付（レポートの期間はふつう UTC の 1 日） */
function utcDate(sec) {
  if (sec === null || sec === undefined) return '不明';
  const d = new Date(sec * 1000);
  if (isNaN(d.getTime())) return '不明';
  return d.toISOString().slice(0, 10);
}

/* 組織ドメインのおおよその見積もり（公開サフィックスの一覧は持たないので、よくある2段のものだけ見る）。
   Why not 公開サフィックスリスト: 数百 KB あり、このツールの目安の用途には重すぎる */
const TWO_LEVEL = /\.(co|ne|or|ac|ad|ed|go|gr|lg)\.jp$|\.(co|org|ac|gov|me|ltd|plc|net)\.uk$|\.(com|net|org|edu|gov)\.(au|cn|tw|hk|sg|br|mx|tr)$|\.co\.(kr|nz|za|in|id|th)$/;
function orgDomain(d) {
  d = lower(d).replace(/\.$/, '');
  const parts = d.split('.');
  if (parts.length <= 2) return d;
  return parts.slice(TWO_LEVEL.test(d) ? -3 : -2).join('.');
}
const aligned = (a, b) => !!a && !!b && orgDomain(a) === orgDomain(b);

function add(map, key, n, pass) {
  const o = map.get(key) || {key, count: 0, pass: 0};
  o.count += n; o.pass += pass; map.set(key, o);
}
const sortCount = m => [...m.values()].sort((a, b) => b.count - a.count || String(a.key).localeCompare(String(b.key)));

/* 送信元ごとの失敗の原因の推定 */
function hintsFor(rows) {
  const h = new Set();
  let all = 0, dkimOnly = 0;
  for (const r of rows) {
    all += r.count;
    const ok = r.dkim === 'pass' || r.spf === 'pass';
    if (r.dkim === 'pass' && r.spf !== 'pass') dkimOnly += r.count;
    const dkimPassAny = r.authDkim.some(d => d.result === 'pass');
    if (r.dkim !== 'pass' && r.authDkim.some(d => d.result === 'pass' && !aligned(d.domain, r.headerFrom))) h.add('dkim-unaligned');
    if (r.spf !== 'pass' && r.authSpf.some(s => s.result === 'pass' && !aligned(s.domain, r.headerFrom))) h.add('spf-unaligned');
    if (!ok && !dkimPassAny && !r.authSpf.some(s => s.result === 'pass')) h.add('no-auth');
    if (r.dkim !== 'pass' && r.authDkim.some(d => d.result === 'fail' && aligned(d.domain, r.headerFrom))) h.add('dkim-broken');
    if (r.reasons.length) h.add('override');
  }
  if (all && dkimOnly === all) h.add('forward');
  return [...h];
}

/* 1 つのドメインについて、読み込んだレポートを集計する */
function summarize(reports, domain) {
  const domMap = new Map();
  for (const r of reports) add(domMap, r.policy.domain || '（不明）', r.records.reduce((s, x) => s + x.count, 0), 0);
  const domains = sortCount(domMap).map(d => ({domain: d.key, count: d.count}));
  const dom = domain && domMap.has(domain) ? domain : (domains[0] ? domains[0].domain : '');
  const list = reports.filter(r => (r.policy.domain || '（不明）') === dom).sort((a, b) => (a.begin || 0) - (b.begin || 0));
  const sum = {domain: dom, domains, reports: list.length, total: 0, pass: 0, dkimPass: 0, spfPass: 0,
    disp: {none: 0, pass: 0, quarantine: 0, reject: 0, other: 0}, begin: null, end: null, days: 0,
    orgs: [], sources: [], policy: null, oldFormat: 0, newFormat: 0, pctSeen: [], testing: false};
  const days = new Set(), orgs = new Map(), src = new Map();
  for (const r of list) {
    if (r.format === 'old') sum.oldFormat++; else sum.newFormat++;
    if (r.policy.pct && r.policy.pct !== '100' && !sum.pctSeen.includes(r.policy.pct)) sum.pctSeen.push(r.policy.pct);
    if (r.policy.testing === 'y') sum.testing = true;
    if (r.begin !== null && (sum.begin === null || r.begin < sum.begin)) sum.begin = r.begin;
    if (r.end !== null && (sum.end === null || r.end > sum.end)) sum.end = r.end;
    const day = utcDate(r.begin);
    days.add(day);
    sum.policy = r.policy; // 期間の新しいレポートの公開ポリシーが残る
    for (const x of r.records) {
      const ok = x.dkim === 'pass' || x.spf === 'pass' ? x.count : 0;
      sum.total += x.count; sum.pass += ok;
      if (x.dkim === 'pass') sum.dkimPass += x.count;
      if (x.spf === 'pass') sum.spfPass += x.count;
      sum.disp[Object.prototype.hasOwnProperty.call(sum.disp, x.disposition) ? x.disposition : 'other'] += x.count;
      add(orgs, r.org, x.count, ok);
      const key = x.ip || '（IP なし）';
      let s = src.get(key);
      if (!s) { s = {ip: key, count: 0, pass: 0, dkimPass: 0, spfPass: 0, disp: {none: 0, pass: 0, quarantine: 0, reject: 0, other: 0}, rows: [], days: new Map(), orgs: new Map()}; src.set(key, s); }
      s.count += x.count; s.pass += ok;
      if (x.dkim === 'pass') s.dkimPass += x.count;
      if (x.spf === 'pass') s.spfPass += x.count;
      s.disp[Object.prototype.hasOwnProperty.call(s.disp, x.disposition) ? x.disposition : 'other'] += x.count;
      s.rows.push(Object.assign({org: r.org, day}, x));
      add(s.days, day, x.count, ok);
      add(s.orgs, r.org, x.count, ok);
    }
  }
  sum.days = [...days].filter(d => d !== '不明').length;
  sum.orgs = sortCount(orgs).map(o => ({org: o.key, count: o.count, pass: o.pass}));
  sum.sources = [...src.values()].map(s => {
    const rate = s.count ? s.pass / s.count : 0;
    const uniq = f => [...new Set(s.rows.flatMap(f))].filter(Boolean).sort();
    return {
      ip: s.ip, count: s.count, pass: s.pass, dkimPass: s.dkimPass, spfPass: s.spfPass, rate, disp: s.disp,
      kind: s.pass > 0 ? (rate >= 0.95 ? 'ok' : 'part') : misaligned(s.rows) ? 'mis' : 'none',
      headerFrom: uniq(r => [r.headerFrom]),
      dkimDomains: uniq(r => r.authDkim.map(d => d.domain)),
      spfDomains: uniq(r => r.authSpf.map(d => d.domain).concat(r.envFrom ? [r.envFrom] : [])),
      hints: hintsFor(s.rows),
      byDate: [...s.days.values()].sort((a, b) => String(a.key).localeCompare(String(b.key))).map(d => ({date: d.key, count: d.count, pass: d.pass})),
      byOrg: sortCount(s.orgs).map(o => ({org: o.key, count: o.count, pass: o.pass})),
      combos: combos(s.rows)
    };
  }).sort((a, b) => b.count - a.count || a.ip.localeCompare(b.ip));
  sum.stage = judgeStage(sum);
  return sum;
}

/* 合格は 0 通だが、DKIM か SPF はどこかのドメインで通っている送信元（From と合っていないだけ）。
   自分の使う送信サービスで独自ドメインの設定がまだ、という形に多い */
const misaligned = rows => rows.some(r => r.authDkim.some(d => d.result === 'pass') || r.authSpf.some(x => x.result === 'pass'));

/* 認証の内訳（From・エンベロープ・DKIM・SPF・評価の組ごとの通数） */
function combos(rows) {
  const m = new Map();
  for (const r of rows) {
    const dk = r.authDkim.length ? r.authDkim.map(d => d.domain + (d.selector ? '（' + d.selector + '）' : '') + '=' + (d.result || '?')).join('、') : 'なし';
    const sp = r.authSpf.length ? r.authSpf.map(s => s.domain + '=' + (s.result || '?')).join('、') : 'なし';
    const key = [r.headerFrom, r.envFrom, dk, sp, r.dkim, r.spf, r.disposition, r.reasons.join(',')].join('\u0000');
    const o = m.get(key) || {headerFrom: r.headerFrom, envFrom: r.envFrom, dkim: dk, spf: sp, dkimEval: r.dkim, spfEval: r.spf, disposition: r.disposition, reasons: r.reasons, count: 0};
    o.count += r.count; m.set(key, o);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

/* 段階（none → quarantine → reject）の目安。
   合格が 1 通もない送信元は 2 つに分ける。
   - DKIM か SPF はどこかで通っている（From と合っていないだけ）: 設定のまだな自分の送信サービスのことが多いので、
     「自分のものらしい送信元」の失敗として合格率に入れる（進めると届かなくなるおそれがあるので、甘く見ない）
   - 認証がまったく通っていない: なりすましか、まだ何も設定していない送信元。レポートだけでは見分けられないので、
     合格率には入れず、確かめる対象として数を出す */
const GO = 0.98, ALMOST = 0.95, FEW_MSGS = 100, FEW_DAYS = 7;
function judgeStage(sum) {
  const cur = sum.policy ? sum.policy.p : '';
  const next = cur === 'none' || cur === '' ? 'quarantine' : cur === 'quarantine' ? 'reject' : '';
  let lt = 0, lp = 0, ut = 0, us = 0, mt = 0, ms = 0;
  for (const s of sum.sources) {
    if (s.kind === 'none') { ut += s.count; us++; continue; }
    if (s.kind === 'mis') { mt += s.count; ms++; }
    lt += s.count; lp += s.pass;
  }
  const legitRate = lt ? lp / lt : null;
  let level;
  if (!sum.total) level = 'nodata';
  else if (!lp) level = 'nopass';
  else if (legitRate >= GO) level = cur === 'reject' ? 'keep' : 'go';
  else if (legitRate >= ALMOST) level = 'almost';
  else level = 'wait';
  return {
    cur, next, level, legitRate, legitTotal: lt,
    overallRate: sum.total ? sum.pass / sum.total : null,
    unknown: {sources: us, count: ut},
    misaligned: {sources: ms, count: mt},
    few: sum.total < FEW_MSGS || sum.days < FEW_DAYS,
    testing: sum.testing
  };
}

const pctText = (n, d) => d ? (Math.floor(n / d * 1000) / 10).toFixed(1) + '%' : '—';

/* 結果を文章にする（コピー用） */
function toText(sum) {
  const st = sum.stage;
  const out = ['フウトウヨミの集計（判定は推定です。最終確認は各サービスの管理画面で）',
    '対象ドメイン：' + sum.domain,
    '期間：' + utcDate(sum.begin) + ' 〜 ' + utcDate(sum.end && sum.end - 1) + '（UTC）／レポート ' + sum.reports + ' 通',
    '通数：' + sum.total + '（DMARC 合格 ' + sum.pass + '、' + pctText(sum.pass, sum.total) + '）',
    '公開ポリシー：p=' + (st.cur || '不明') + (sum.policy && sum.policy.sp ? ' sp=' + sum.policy.sp : '') + (sum.policy && sum.policy.np ? ' np=' + sum.policy.np : ''),
    '自分のものらしい送信元の合格率：' + (st.legitRate === null ? '—' : pctText(st.legitRate, 1)),
    'From と合っていない送信元（設定不足の可能性）：' + st.misaligned.sources + ' か所（' + st.misaligned.count + ' 通）',
    '認証がまったく通っていない送信元：' + st.unknown.sources + ' か所（' + st.unknown.count + ' 通）', '', '送信元（多い順）'];
  sum.sources.slice(0, 50).forEach(s => out.push(s.ip + '  ' + s.count + '通  合格 ' + pctText(s.pass, s.count) + '  From: ' + (s.headerFrom.join(',') || '-')));
  if (sum.sources.length > 50) out.push('…ほか ' + (sum.sources.length - 50) + ' か所');
  return out.join('\n');
}

const API = {parseReport, summarize, judgeStage, hintsFor, combos, orgDomain, aligned, utcDate, reportKey, toText, pctText, NotAggregate, NS2, GO, ALMOST, FEW_MSGS, FEW_DAYS};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.FuutouReport = API;
})(typeof self !== 'undefined' ? self : this);
