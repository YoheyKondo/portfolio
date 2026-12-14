/* マノメモリ：原稿の分け方・文字数・時間の計算（画面に依存しない部分）
   ブラウザでは window.ManoCore、Node では module.exports で使う */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ManoCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_INPUT = 20000;        // 原稿として扱う最大の長さ（文字列の長さ）
  const SPEEDS = [260, 300, 350]; // 選べる想定の速さ（字/分）
  const PARA_PAUSES = [0, 0.5, 1, 1.5, 2];
  const MARK_PAUSES = [0, 0.3, 0.5, 1];
  const MIN_SEG = 0.3;            // これより短い区間は速さを出さない（押し間違いとみなす）
  const SHORT_GAP = 0.5;          // これより短い間は「ほとんどない」とみなす

  /* 間の記号：全角の「／」だけ（半角の「/」は日付や URL などに使われるので記号とみなさない） */
  const MARK_RE = /／/g;
  const WS_RE = /^\s+$/u;

  let seg = null;
  try { if (typeof Intl !== 'undefined' && Intl.Segmenter) seg = new Intl.Segmenter('ja', {granularity: 'grapheme'}); } catch (e) { seg = null; }
  /* 見た目の1文字ずつに分ける（絵文字の組み合わせも1文字） */
  function graphemes(s) {
    s = String(s == null ? '' : s);
    if (seg) { const out = []; for (const g of seg.segment(s)) out.push(g.segment); return out; }
    return Array.from(s);
  }
  const isSpace = g => WS_RE.test(g) || g === '​' || g === '﻿';

  /* 文字数：空白・改行・間の記号を除いた、見た目の文字の数 */
  function countChars(s) {
    const t = String(s == null ? '' : s).replace(MARK_RE, '');
    let n = 0;
    for (const g of graphemes(t)) if (!isSpace(g)) n++;
    return n;
  }

  function clean(text) {
    let s = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    let truncated = false;
    if (s.length > MAX_INPUT) { s = s.slice(0, MAX_INPUT); truncated = true; }
    return {s, truncated};
  }

  /* 原稿を段落と「間」の区切りに分ける
     split: 'blank'（空行で段落）または 'line'（改行ごとに段落） */
  function parseScript(text, split) {
    const c = clean(text);
    const re = split === 'line' ? /\n/ : /\n[^\S\n]*\n/;
    const paras = [];
    let marks = 0;
    for (const raw of c.s.split(re)) {
      const body = raw.trim();
      if (!body) continue;
      const chunks = body.split(MARK_RE).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => countChars(x) > 0);
      const chars = countChars(body);
      if (!chars) continue;
      const m = chunks.length - 1;
      marks += m;
      paras.push({index: paras.length, text: body, chunks, chars, marks: m});
    }
    const totalChars = paras.reduce((a, p) => a + p.chars, 0);
    return {paras, totalChars, marks, truncated: c.truncated};
  }

  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);

  /* 見積もり（秒）。話す時間＝文字数÷速さ、間＝段落の切れ目と「／」の数×秒 */
  function estimate(parsed, opt) {
    opt = opt || {};
    const cpm = Math.max(1, num(opt.cpm, 300));
    const pp = Math.max(0, num(opt.paraPause, 1));
    const mp = Math.max(0, num(opt.markPause, 0.5));
    const n = parsed && parsed.paras ? parsed.paras.length : 0;
    const chars = parsed ? num(parsed.totalChars, 0) : 0;
    const marks = parsed ? num(parsed.marks, 0) : 0;
    const speak = chars / cpm * 60;
    const gap = Math.max(0, n - 1) * pp + marks * mp;
    return {speak, gap, total: speak + gap, paraGaps: Math.max(0, n - 1), marks};
  }
  /* 1段落の目安の秒数 */
  const expectedSec = (chars, cpm) => (cpm > 0 && chars > 0 ? chars / cpm * 60 : 0);
  /* 指定の分数に入る文字数 */
  const charsFor = (minutes, cpm) => Math.round(Math.max(0, minutes) * Math.max(0, cpm));

  /* 秒を「分:秒」（1時間以上は「時:分:秒」）に */
  function fmtTime(sec) {
    sec = num(sec, 0);
    if (sec < 0) sec = 0;
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    const ss = String(s).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }
  /* 秒を「1分4秒」「38秒」のように */
  function fmtJa(sec) {
    sec = Math.max(0, Math.round(num(sec, 0)));
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    if (h) return `${h}時間${m}分${s ? s + '秒' : ''}`;
    if (m) return `${m}分${s ? s + '秒' : ''}`;
    return `${s}秒`;
  }
  const fmtSec1 = sec => (Math.round(Math.max(0, num(sec, 0)) * 10) / 10).toFixed(1);

  /* 原稿用紙のマス：段落ごとに行を改め、1マス目をあける。
     各マスは {ch, n}。n は数えた文字の通し番号（1から）、空きマスは 0 */
  function gridCells(parsed, cols, max) {
    cols = cols || 20; max = max || 2000;
    const cells = [];
    let n = 0, cut = false;
    const paras = parsed && parsed.paras ? parsed.paras : [];
    outer: for (const p of paras) {
      while (cells.length % cols) cells.push({ch: '', n: 0});
      if (cells.length >= max) { cut = true; break; }
      cells.push({ch: '', n: 0});
      for (const g of graphemes(p.text.replace(MARK_RE, ''))) {
        if (isSpace(g)) continue;
        if (cells.length >= max) { cut = true; break outer; }
        n++;
        cells.push({ch: g, n});
      }
    }
    while (cells.length % cols) cells.push({ch: '', n: 0});
    const rows = Math.max(10, Math.ceil(cells.length / cols));
    while (cells.length < rows * cols) cells.push({ch: '', n: 0});
    return {cells, cut, counted: n};
  }

  /* ---- 計測（タップで段落を進める） ----
     mode 'two'：段落の終わりで1回、次の段落を読み始めるときに1回押す（間も測る）
     mode 'one'：段落を読み終えたら1回押す（すぐ次の段落へ。間は測らない） */
  function createSession(paraCount, mode) {
    return {n: Math.max(0, paraCount | 0), mode: mode === 'one' ? 'one' : 'two', marks: [], phase: paraCount > 0 ? 'ready' : 'empty', index: 0};
  }
  /* marks から状態を作り直す（ひとつ戻すため） */
  function replay(s) {
    const t = s.marks;
    if (!s.n) { s.phase = 'empty'; s.index = 0; return s; }
    if (!t.length) { s.phase = 'ready'; s.index = 0; return s; }
    if (s.mode === 'one') {
      // t[0]=開始、t[k]=第k段落の終わり（＝第k+1段落の始まり）
      const done = t.length - 1;
      if (done >= s.n) { s.phase = 'done'; s.index = s.n - 1; }
      else { s.phase = 'reading'; s.index = done; }
      return s;
    }
    // two：t[0]=第1段落の始まり、t[1]=終わり、t[2]=第2段落の始まり…
    const k = t.length;
    if (k >= 2 * s.n) { s.phase = 'done'; s.index = s.n - 1; }
    else if (k % 2 === 1) { s.phase = 'reading'; s.index = (k - 1) / 2; }
    else { s.phase = 'gap'; s.index = k / 2 - 1; }
    return s;
  }
  /* 押したとき。時刻は秒（単調に増える値） */
  function tap(s, t) {
    if (s.phase === 'empty' || s.phase === 'done') return s;
    t = num(t, 0);
    const last = s.marks.length ? s.marks[s.marks.length - 1] : -Infinity;
    if (t < last) t = last;
    s.marks.push(t);
    return replay(s);
  }
  function undo(s) {
    if (s.marks.length) s.marks.pop();
    return replay(s);
  }

  /* 計測の結果。止めた時点までに読み終えた段落だけを数える */
  function computeResult(paras, s, opt) {
    opt = opt || {};
    const cpm = Math.max(1, num(opt.cpm, 300));
    const t = s.marks;
    const rows = [], gaps = [];
    const n = Math.min(s.n, paras.length);
    for (let i = 0; i < n; i++) {
      let a, b;
      if (s.mode === 'one') { a = t[i]; b = t[i + 1]; }
      else { a = t[2 * i]; b = t[2 * i + 1]; }
      if (a == null || b == null) break;
      const sec = Math.max(0, b - a);
      const chars = paras[i].chars;
      const rate = sec >= MIN_SEG ? chars / sec * 60 : null;
      rows.push({index: i, chars, sec, cpm: rate, expected: expectedSec(chars, cpm)});
      if (s.mode === 'two' && i > 0) gaps.push({after: i - 1, sec: Math.max(0, t[2 * i] - t[2 * i - 1])});
    }
    const speak = rows.reduce((a, r) => a + r.sec, 0);
    const chars = rows.reduce((a, r) => a + r.chars, 0);
    const lastEnd = rows.length ? (s.mode === 'one' ? t[rows.length] : t[2 * rows.length - 1]) : 0;
    const total = rows.length ? Math.max(0, lastEnd - t[0]) : 0;
    const avg = speak >= MIN_SEG ? chars / speak * 60 : null;
    return {
      mode: s.mode, cpm, rows, gaps, total, speak, chars, avg,
      paraCount: s.n, complete: rows.length === s.n && s.n > 0,
      shortGaps: gaps.filter(g => g.sec < SHORT_GAP).length
    };
  }

  /* 目安の帯：想定の速さの ±10%（表示用に丸めた値） */
  const band = cpm => ({lo: Math.round(cpm * 0.9), hi: Math.round(cpm * 1.1)});
  /* 想定より「1割以上」速い・ゆっくりを判定する（ちょうど1割も含む）。
     300 * 1.1 は 330.00000000000006 になるので、10倍して整数どうしで比べる */
  function classify(rate, cpm) {
    if (rate == null || !isFinite(rate)) return 'none';
    return rate * 10 >= cpm * 11 ? 'fast' : rate * 10 <= cpm * 9 ? 'slow' : 'ok';
  }

  /* 見出しと、次の練習のヒント（数値だけを使う。原稿の本文は使わない） */
  function advice(res, opt) {
    opt = opt || {};
    const cpm = res.cpm;
    const pp = Math.max(0, num(opt.paraPause, 1));
    const valid = res.rows.filter(r => r.cpm != null);
    const tips = [];
    let head;
    if (!valid.length) {
      return {head: '読み終えた段落がありません', tips: ['段落を読み終えたら「段落を読み終えた」を押すと、その段落の速さが記録されます。']};
    }
    const fast = valid.filter(r => classify(r.cpm, cpm) === 'fast');
    const slow = valid.filter(r => classify(r.cpm, cpm) === 'slow');
    const overall = classify(res.avg, cpm);
    if (!fast.length && !slow.length) head = 'どの段落も、目安の速さに収まっています';
    else if (fast.length === 1 && valid.length > 1 && overall !== 'fast') head = `第${fast[0].index + 1}段落だけ、速くなっています`;
    else if (overall === 'fast') head = '全体に速めです';
    else if (overall === 'slow') head = '全体にゆっくりめです';
    else if (fast.length && slow.length) head = '段落によって速さにばらつきがあります';
    else if (fast.length) head = `速くなる段落が${fast.length}つあります`;
    else head = `ゆっくりになる段落が${slow.length}つあります`;

    if (fast.length) {
      const top = fast.slice().sort((a, b) => b.cpm - a.cpm)[0];
      const pct = Math.round((top.cpm / cpm - 1) * 100);
      tips.push({k: 'fast', t: `第${top.index + 1}段落は${Math.round(top.cpm)}字/分で、想定（${cpm}字/分）より約${pct}%速くなっています。段落の頭で一呼吸おいてから読み始めてみましょう。`});
    }
    if (res.mode === 'two' && res.gaps.length) {
      const g = res.gaps.slice().sort((a, b) => a.sec - b.sec)[0];
      if (g.sec < SHORT_GAP) tips.push({k: 'gap', t: `第${g.after + 1}段落と第${g.after + 2}段落のあいだの間は${fmtSec1(g.sec)}秒でした。話題が変わるところなので、${pp > 0 ? fmtSec1(Math.max(pp, 1)) : '1.0'}秒ほどあけると区切りが伝わりやすくなります。`});
    }
    if (slow.length) {
      const low = slow.slice().sort((a, b) => a.cpm - b.cpm)[0];
      tips.push({k: 'slow', t: `第${low.index + 1}段落は${Math.round(low.cpm)}字/分で、想定よりゆっくりです。言いにくい言葉や読み方に迷う言葉がないか、原稿を見直してみましょう。`});
    }
    if (opt.estimate && res.complete) {
      const d = res.total - opt.estimate;
      if (Math.abs(d) >= 5) tips.push({k: 'est', t: `全体は${fmtJa(res.total)}で、見積もり（${fmtJa(opt.estimate)}）より${fmtJa(Math.abs(d))}${d > 0 ? '長く' : '短く'}なりました。`});
    }
    if (!tips.length) tips.push({k: 'ok', t: 'この調子です。本番と同じ姿勢・声の大きさでもう一度測ると、より本番に近い数字になります。'});
    return {head, tips};
  }

  /* 保存値の点検（形が違えば既定値） */
  const DEFAULTS = {text: null, cpm: 300, paraPause: 1, markPause: 0.5, split: 'blank', mode: 'two', cueOver: false, cueGap: false};
  function normalizeSettings(v) {
    const o = Object.assign({}, DEFAULTS);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return o;
    if (typeof v.text === 'string') o.text = v.text.slice(0, MAX_INPUT);
    if (SPEEDS.includes(v.cpm)) o.cpm = v.cpm;
    if (PARA_PAUSES.includes(v.paraPause)) o.paraPause = v.paraPause;
    if (MARK_PAUSES.includes(v.markPause)) o.markPause = v.markPause;
    if (v.split === 'blank' || v.split === 'line') o.split = v.split;
    if (v.mode === 'one' || v.mode === 'two') o.mode = v.mode;
    if (typeof v.cueOver === 'boolean') o.cueOver = v.cueOver;
    if (typeof v.cueGap === 'boolean') o.cueGap = v.cueGap;
    return o;
  }
  const okNum = (x, lo, hi) => typeof x === 'number' && isFinite(x) && x >= lo && x <= hi;
  /* 保存する記録（数値だけ） */
  function normalizeRecord(r) {
    if (!r || typeof r !== 'object') return null;
    if (!okNum(r.at, 0, 1e15) || !okNum(r.total, 0, 864000) || !okNum(r.cpm, 1, 2000) || !Array.isArray(r.rows) || r.rows.length > 500) return null;
    if (!(r.avg === null || okNum(r.avg, 0, 1e6))) return null;
    const rows = [];
    for (const x of r.rows) {
      if (!x || !okNum(x.chars, 0, MAX_INPUT) || !okNum(x.sec, 0, 864000) || !(x.cpm === null || okNum(x.cpm, 0, 1e6))) return null;
      rows.push({index: rows.length, chars: x.chars, sec: x.sec, cpm: x.cpm, expected: expectedSec(x.chars, r.cpm)});
    }
    const gaps = [];
    if (Array.isArray(r.gaps)) for (const g of r.gaps.slice(0, 500)) if (g && okNum(g.after, 0, 500) && okNum(g.sec, 0, 864000)) gaps.push({after: g.after | 0, sec: g.sec});
    const mode = r.mode === 'one' ? 'one' : 'two';
    const speak = rows.reduce((a, x) => a + x.sec, 0), chars = rows.reduce((a, x) => a + x.chars, 0);
    const paraCount = okNum(r.paraCount, rows.length, 5000) ? r.paraCount | 0 : rows.length;
    return {at: r.at, mode, cpm: r.cpm, rows, gaps, total: r.total, speak, chars, avg: r.avg, paraCount,
      complete: rows.length === paraCount && paraCount > 0, shortGaps: gaps.filter(g => g.sec < SHORT_GAP).length,
      estimate: okNum(r.estimate, 0, 864000) ? r.estimate : null};
  }

  return {MAX_INPUT, SPEEDS, PARA_PAUSES, MARK_PAUSES, MIN_SEG, SHORT_GAP, DEFAULTS,
    graphemes, countChars, parseScript, estimate, expectedSec, charsFor, fmtTime, fmtJa, fmtSec1, gridCells,
    createSession, tap, undo, replay, computeResult, band, classify, advice, normalizeSettings, normalizeRecord};
});
