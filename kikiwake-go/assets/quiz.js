/* キキワケ号のクイズの組み立てと採点。乱数は引数で受け取り、テストで同じ問題を作り直せるようにする。
   画面からは window.KikiQuiz、テストからは require で使う */
(function (root) {
  'use strict';

  var KINDS = ['sound', 'picture', 'usage'];
  var MODES = [
    { id: 'mix', name: 'まぜこぜ', kinds: KINDS },
    { id: 'sound', name: '{音|おと}だけ', kinds: ['sound'] },
    { id: 'picture', name: '{絵|え}だけ', kinds: ['picture'] },
    { id: 'usage', name: '{使|つか}われ{方|かた}だけ', kinds: ['usage'] }
  ];
  var COUNT = 10;
  var CHOICES = 4;
  var STORE_KEY = 'kikiwake-go:best:v1';

  /* 種を決めると同じ並びになる乱数（0 以上 1 未満） */
  function seeded(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(list, rng) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function modeOf(id) {
    for (var i = 0; i < MODES.length; i++) if (MODES[i].id === id) return MODES[i];
    return MODES[0];
  }

  /* 正解でない選択肢を n 個。同じ仲間（例: きんきゅう車）から1つ入れて、聞き分けがいのある問題にする。
     clash(other) が true の乗り物（音の問題で同じ音の乗り物など）は選ばない */
  function distractors(answer, vehicles, n, rng, clash) {
    var same = [], other = [];
    vehicles.forEach(function (v) {
      if (v.id === answer.id || (clash && clash(v))) return;
      (v.group === answer.group ? same : other).push(v.id);
    });
    same = shuffle(same, rng);
    var picked = same.length ? [same[0]] : [];
    var rest = shuffle(other.concat(same.slice(1)), rng);
    for (var i = 0; picked.length < n && i < rest.length; i++) picked.push(rest[i]);
    return picked;
  }

  /* 種類の並び: モードの種類をできるだけ同じ数ずつ count 個に配って混ぜる */
  function kindPlan(mode, count, rng) {
    var kinds = modeOf(mode).kinds, plan = [];
    for (var i = 0; i < count; i++) plan.push(kinds[i % kinds.length]);
    return shuffle(plan, rng);
  }

  /* 1回分の問題。正解の乗り物は回の中で重ならない。
     rules.canAsk(kind, v): その種類の問題の正解にしてよいか（音の問題は音の種類ごとに1台、絵の問題は絵のある乗り物）
     rules.clash(kind, answer, other): その問題の選択肢に other を並べると答えが2つになるか
     ある種類で出せる乗り物が足りなくなったら、その問題は「使われ方」で出す */
  function makeRound(vehicles, mode, rng, count, rules) {
    rules = rules || {};
    var canAsk = rules.canAsk || function () { return true; };
    var clash = rules.clash || function () { return false; };
    count = Math.min(count || COUNT, vehicles.length);
    var order = shuffle(vehicles, rng), used = {}, out = [];
    var plan = kindPlan(mode, count, rng);
    plan.forEach(function (kind) {
      var v = null, k = kind;
      [kind, 'usage'].some(function (tryKind) {
        for (var i = 0; i < order.length; i++) {
          if (!used[order[i].id] && canAsk(tryKind, order[i])) { v = order[i]; k = tryKind; return true; }
        }
        return false;
      });
      if (!v) return;
      used[v.id] = true;
      var opts = [v.id].concat(distractors(v, vehicles, CHOICES - 1, rng, function (o) { return clash(k, v, o); }));
      out.push({ answer: v.id, kind: k, options: shuffle(opts, rng) });
    });
    return out;
  }

  function isCorrect(question, chosen) { return !!question && question.answer === chosen; }

  function tally(results) {
    var ok = 0;
    results.forEach(function (r) { if (r && r.correct) ok++; });
    return ok;
  }

  function message(correct, total) {
    if (total <= 0) return '';
    var r = correct / total;
    if (r === 1) return 'ぜんぶ{正解|せいかい}！ {音|おと}の{名人|めいじん}です。';
    if (r >= 0.8) return 'すごい！ もう{少|すこ}しで{満点|まんてん}です。';
    if (r >= 0.5) return 'いい{調子|ちょうし}！ {図鑑|ずかん}で{音|おと}を{聞|き}いて、もう{一回|いっかい}。';
    return '{図鑑|ずかん}で{音|おと}を{聞|き}いてから、もう{一回|いっかい}やってみよう。';
  }

  /* 保存してある「いちばんいい点」を読む。形が違う・範囲外の値は捨てて 0 に戻す */
  function sanitizeBest(raw) {
    var out = {};
    MODES.forEach(function (m) { out[m.id] = 0; });
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    MODES.forEach(function (m) {
      var v = raw[m.id];
      if (typeof v === 'number' && isFinite(v) && v >= 0 && v <= COUNT) out[m.id] = Math.floor(v);
    });
    return out;
  }

  function updateBest(best, mode, correct) {
    var b = sanitizeBest(best);
    var id = modeOf(mode).id;
    var improved = correct > b[id];
    if (improved) b[id] = Math.min(COUNT, Math.max(0, Math.floor(correct)));
    return { best: b, improved: improved };
  }

  var api = {
    KINDS: KINDS, MODES: MODES, COUNT: COUNT, CHOICES: CHOICES, STORE_KEY: STORE_KEY,
    seeded: seeded, shuffle: shuffle, modeOf: modeOf, distractors: distractors, kindPlan: kindPlan,
    makeRound: makeRound, isCorrect: isCorrect, tally: tally, message: message,
    sanitizeBest: sanitizeBest, updateBest: updateBest
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KikiQuiz = api;
})(typeof window !== 'undefined' ? window : this);
