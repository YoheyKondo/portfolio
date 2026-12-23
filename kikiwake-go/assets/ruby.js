/* キキワケ号のふりがな。文の中の漢字を {漢字|かな} と書いておき、画面では <ruby> にして出す。
   画面（app.js）からは window.KikiRuby、テストからは require で使う。
   HTML の文字列を組み立てて innerHTML に入れる方法は採らない（データの文がそのまま HTML になってしまうため）。
   parse で区切りの並びにして、画面の側で createElement する */
(function (root) {
  'use strict';

  var MARK = /\{([^|{}]+)\|([^{}]+)\}/g;
  var KANJI = /[\u4e00-\u9fff\u3005]/;

  /* 文を { text, rt } の並びにする。rt がない区切りはふりがななし */
  function parse(s) {
    var out = [], last = 0, m;
    MARK.lastIndex = 0;
    while ((m = MARK.exec(s))) {
      if (m.index > last) out.push({ text: s.slice(last, m.index) });
      out.push({ text: m[1], rt: m[2] });
      last = m.index + m[0].length;
    }
    if (last < s.length) out.push({ text: s.slice(last) });
    return out;
  }

  /* ふりがなを外した文（読み上げの名前や alt に使う） */
  function plain(s) {
    return s.replace(MARK, '$1');
  }

  /* ふりがなの付いていない漢字が残っているか */
  function hasBareKanji(s) {
    return KANJI.test(s.replace(MARK, ''));
  }

  var hira = function (s) {
    return s.replace(/[\u30a1-\u30f6]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
  };

  /* 乗り物の名前と、その読み（ひらがな）から、漢字の塊ごとにふりがなを付けた文を作る。
     名前のかな・カタカナ・記号の部分を読みに当てはめ、残りを漢字の読みにする。
     ATM などの英字も子どもには読めないので、漢字と同じようにふりがなを付ける。
     当てはまらないときは名前全体に読みを付ける */
  var LATIN = /[A-Za-z]/;
  function needsRuby(r) { return KANJI.test(r) || LATIN.test(r); }
  function fromYomi(name, yomi) {
    // 漢字と英字が続くところ（ATM車 など）は、どこで読みを切るか決められないので1つにまとめる
    var runs = name.match(/[\u4e00-\u9fff\u3005A-Za-z]+|[^\u4e00-\u9fff\u3005A-Za-z]+/g) || [];
    if (!runs.some(function (r) { return KANJI.test(r); })) return name;
    var re = new RegExp('^' + runs.map(function (r) {
      return needsRuby(r) ? '(.+?)' : '(' + hira(r).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')';
    }).join('') + '$');
    var m = yomi.match(re);
    if (!m) return '{' + name + '|' + yomi + '}';
    return runs.map(function (r, i) { return needsRuby(r) ? '{' + r + '|' + m[i + 1] + '}' : r; }).join('');
  }

  var api = { parse: parse, plain: plain, hasBareKanji: hasBareKanji, fromYomi: fromYomi };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KikiRuby = api;
})(typeof window !== 'undefined' ? window : this);
