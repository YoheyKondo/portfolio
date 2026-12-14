/* 差分ドリルの計算部分（画面に触れない）。日付の出題順・採点・成績の集計・保存値の検査 */
(function (root) {
'use strict';

const DAY = 24 * 60 * 60 * 1000;
const JST_OFFSET = 9 * 60 * 60 * 1000;
/* この日を「1問目」として毎日1問ずつ進める（日本時間） */
const START = '2026-12-14';

const pad2 = n => String(n).padStart(2, '0');

/* 日本時間の日付 'YYYY-MM-DD'。日本は UTC+9 固定として計算する */
function jstDateStr(ms) {
  const d = new Date(ms + JST_OFFSET);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}
function isDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
/* 1970-01-01 からの通算日数（暦の上の日数。時刻は関係ない） */
function dayNumber(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
}
function addDays(dateStr, n) {
  const t = new Date((dayNumber(dateStr) + n) * DAY);
  return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
}
/* その日に出す問題の番号（0始まり） */
function indexForDate(dateStr, count) {
  const k = dayNumber(dateStr) - dayNumber(START);
  return ((k % count) + count) % count;
}
/* 今日から過去 count 日分の [日付, 問題の番号]。新しい順 */
function schedule(todayStr, count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const d = addDays(todayStr, -i);
    out.push({date: d, index: indexForDate(d, count)});
  }
  return out;
}
function formatJa(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const w = '日月火水木金土'.charAt(new Date(Date.UTC(y, m - 1, d)).getUTCDay());
  return m + '月' + d + '日（' + w + '）';
}

/* 採点。picks は {行番号: [理由...]}。approved は「承認する」を押したか */
function grade(problem, picks, approved) {
  const p = approved ? {} : picks;
  const lines = Object.keys(p).map(Number);
  const items = problem.answers.map(a => {
    const cand = [a.line].concat(a.alt || []);
    const hitLine = cand.find(n => p[n]);
    const reasons = hitLine ? p[hitLine] : [];
    return {line: a.line, hit: !!hitLine, hitLine: hitLine || null, reasonOk: !!hitLine && reasons.some(r => a.cats.includes(r)), cat: a.cats[0]};
  });
  const covered = new Set();
  problem.answers.forEach(a => [a.line].concat(a.alt || []).forEach(n => covered.add(n)));
  const wrongLines = lines.filter(n => !covered.has(n));
  const found = items.filter(x => x.hit).length;
  const total = items.length;
  const reasonOk = items.filter(x => x.reasonOk).length;
  const perfect = found === total && wrongLines.length === 0 && (problem.noBug ? !!approved : !approved);
  return {items: items, hits: items.map(x => x.hit), found: found, total: total, reasonOk: reasonOk, wrong: wrongLines.length, wrongLines: wrongLines, approved: !!approved, perfect: perfect};
}

/* 保存値の形を確かめる。おかしいところは捨てる */
function cleanPicks(v, problem) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  const n = problem ? problem.lines.length : 999;
  Object.keys(v).forEach(k => {
    const line = Number(k);
    if (!Number.isInteger(line) || line < 1 || line > n) return;
    if (problem && problem.lines[line - 1].t === ' ') return;
    if (!Array.isArray(v[k])) return;
    const rs = v[k].filter(r => typeof r === 'string' && root.SabunProblems.CATS.includes(r));
    if (rs.length) out[line] = Array.from(new Set(rs));
  });
  return out;
}
const isCount = n => Number.isInteger(n) && n >= 0 && n < 1000;
function cleanScore(s) {
  if (!s || typeof s !== 'object') return null;
  if (!isCount(s.found) || !isCount(s.total) || !isCount(s.wrong) || !isCount(s.reasonOk) || s.found > s.total) return null;
  if (!Array.isArray(s.hits) || s.hits.length !== s.total || s.hits.filter(h => h === true).length !== s.found) return null;
  return {found: s.found, total: s.total, wrong: s.wrong, reasonOk: Math.min(s.reasonOk, s.found), hits: s.hits.slice(), approved: !!s.approved, perfect: !!s.perfect, date: isDateStr(s.date) ? s.date : ''};
}
function emptyState() { return {v: 1, rec: {}, days: {}}; }
/* 問題の id → 問題。プロトタイプを持たない入れ物にして、"constructor" や "toString" などの名前に反応しないようにする */
function problemMap(problems) {
  const byId = Object.create(null);
  problems.forEach(p => { byId[p.id] = p; });
  return byId;
}
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
/* 壊れた項目はひとつずつ捨て、残りの成績は残す */
function cleanState(raw, problems) {
  const st = emptyState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return st;
  const byId = problemMap(problems);
  const rec = raw.rec, days = raw.days;
  if (rec && typeof rec === 'object' && !Array.isArray(rec)) {
    Object.keys(rec).forEach(id => {
      try {
        if (!has(byId, id)) return;
        const p = byId[id], r = rec[id];
        if (!r || typeof r !== 'object') return;
        const first = cleanScore(r.first);
        if (!first || first.total !== p.answers.length) return;
        const last = r.last && typeof r.last === 'object' ? r.last : {};
        st.rec[id] = {first: first, last: {picks: cleanPicks(last.picks, p), approved: !!last.approved}};
      } catch (e) { /* この項目だけ捨てる */ }
    });
  }
  if (days && typeof days === 'object' && !Array.isArray(days)) {
    Object.keys(days).forEach(d => {
      try {
        const x = days[d];
        if (!isDateStr(d) || !x || typeof x !== 'object' || !has(byId, x.id)) return;
        st.days[d] = {id: x.id, perfect: !!x.perfect};
      } catch (e) { /* この項目だけ捨てる */ }
    });
  }
  return st;
}

/* 連続日数：今日（まだなら昨日）からさかのぼって、毎日の1問を解いた日が続く数 */
function streak(days, todayStr) {
  let d = days[todayStr] ? todayStr : addDays(todayStr, -1);
  let n = 0;
  while (days[d] && n < 10000) { n++; d = addDays(d, -1); }
  return n;
}

/* 成績の集計（初回の回答で数える） */
function stats(state, problems, cats) {
  let solved = 0, found = 0, total = 0, wrong = 0, perfect = 0;
  const byCat = {};
  cats.forEach(c => { byCat[c] = {found: 0, total: 0}; });
  problems.forEach(p => {
    const r = state.rec[p.id];
    if (!r) return;
    solved++;
    found += r.first.found; total += r.first.total; wrong += r.first.wrong;
    if (r.first.perfect) perfect++;
    /* 指摘すべき行ごとに、その行の主な分類で数える */
    p.answers.forEach((a, i) => {
      const c = byCat[a.cats[0]];
      c.total++;
      if (r.first.hits[i]) c.found++;
    });
  });
  const list = cats.map(c => ({cat: c, found: byCat[c].found, total: byCat[c].total, rate: byCat[c].total ? byCat[c].found / byCat[c].total : null})).filter(x => x.total > 0);
  let weak = null;
  list.forEach(x => { if (x.rate < 1 && (!weak || x.rate < weak.rate)) weak = x; });
  return {solved: solved, found: found, total: total, wrong: wrong, perfect: perfect, rate: total ? found / total : null, list: list, weak: weak};
}

const api = {START, jstDateStr, isDateStr, dayNumber, addDays, indexForDate, schedule, formatJa, grade, cleanPicks, cleanState, emptyState, problemMap, has, streak, stats};
root.SabunDrill = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
