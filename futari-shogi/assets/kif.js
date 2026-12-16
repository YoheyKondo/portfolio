/* ふたり将棋：棋譜の文字（KIF 形式）と、画面に出す指し手の読み方（画面と通信に依存しない部分）
   KIF は多くの将棋ソフト（棋譜の再生・検討）で読める形式。保存するファイルは UTF-8（BOM 付き）で、拡張子は .kif。
   ブラウザでは window.ShogiKif、Node では module.exports として使う */
(function (root, factory) {
  'use strict';
  const R = typeof module === 'object' && module.exports ? require('./rules.js') : root.ShogiRules;
  const api = factory(R);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShogiKif = api;
})(typeof self !== 'undefined' ? self : this, function (R) {
'use strict';

const ZEN = '０１２３４５６７８９';
const KAN = '〇一二三四五六七八九';
const NAME = { FU: '歩', KY: '香', KE: '桂', GI: '銀', KI: '金', KA: '角', HI: '飛', OU: '玉', TO: 'と', NY: '成香', NK: '成桂', NG: '成銀', UM: '馬', RY: '龍' };
// 盤の駒に書く一文字（成香・成桂・成銀は崩し字の一文字で書くのが習わし）
const FACE = { FU: '歩', KY: '香', KE: '桂', GI: '銀', KI: '金', KA: '角', HI: '飛', OU: '玉', TO: 'と', NY: '杏', NK: '圭', NG: '全', UM: '馬', RY: '龍' };
const SIDE_MARK = ['▲', '△'];
const SIDE_NAME = ['先手', '後手'];

function squareName(sq) {
  return ZEN[R.fileOf(sq)] + KAN[R.rankOf(sq)];
}

// KIF の指し手。prevTo は直前の手の行き先（同じマスなら「同」と書く）
function moveText(m, prevTo) {
  const dest = m.to === prevTo ? '同　' : squareName(m.to);
  if (m.drop) return dest + NAME[m.type] + '打';
  let text = dest + NAME[m.type];
  if (m.promote) text += '成';
  else if (R.PROMOTE[m.type] && (R.inZone(sideOfMove(m), R.rowOf(m.from)) || R.inZone(sideOfMove(m), R.rowOf(m.to)))) text += '不成';
  return text + '(' + R.fileOf(m.from) + R.rankOf(m.from) + ')';
}

// moveText に渡す手には、指した側（side）を持たせる
function sideOfMove(m) {
  return m.side === 1 ? 1 : 0;
}

// 画面の棋譜の欄と、読み上げに使う指し手（▲７六歩 など）
function moveLabel(record, i) {
  const m = Object.assign({ side: record.states[i].turn }, record.moves[i]);
  const prev = i > 0 ? record.moves[i - 1].to : -1;
  return SIDE_MARK[m.side] + moveText(m, prev).replace(/\(\d+\)$/, '');
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function stamp(d) {
  return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

function moveTime(ms) {
  const s = Math.floor(ms / 1000);
  return String(Math.floor(s / 60)).padStart(2, ' ') + ':' + pad2(s % 60);
}

function totalTime(ms) {
  const s = Math.floor(ms / 1000);
  return pad2(Math.floor(s / 3600)) + ':' + pad2(Math.floor((s % 3600) / 60)) + ':' + pad2(s % 60);
}

// 終局の理由（result.reason）ごとの、KIF の最後の行と画面の言葉
const ENDINGS = {
  resign: { kif: '投了', label: '投了' },
  mate: { kif: '詰み', label: '詰み' },
  'no-move': { kif: '詰み', label: '指せる手がない' },
  flag: { kif: '切れ負け', label: '時間切れ' },
  sennichite: { kif: '千日手', label: '千日手' },
  perpetual: { kif: '反則勝ち', label: '連続王手の千日手' },
  declare: { kif: '入玉勝ち', label: '入玉宣言' },
  'declare-fail': { kif: '反則負け', label: '入玉宣言の条件が足りない' },
  abort: { kif: '中断', label: '中断' },
};

function resultLine(result, plies) {
  if (!result) return '';
  if (result.winner === null || result.winner === undefined) {
    return result.reason === 'sennichite' ? 'まで' + plies + '手で千日手' : 'まで' + plies + '手で中断';
  }
  return 'まで' + plies + '手で' + SIDE_NAME[result.winner] + 'の勝ち';
}

// game: { moves: [USI], spent: [ms], names: [先手, 後手], start: Date, end: Date|null, main, byo, result }
function toKif(game, timeLabel) {
  const rec = R.replay(game.moves);
  if (!rec) throw new Error('棋譜を読み直せない');
  const lines = [
    '# ---- ふたり将棋 棋譜ファイル ----',
    '開始日時：' + stamp(game.start),
  ];
  if (game.end) lines.push('終了日時：' + stamp(game.end));
  lines.push('手合割：平手');
  lines.push('先手：' + (game.names[0] || '先手'));
  lines.push('後手：' + (game.names[1] || '後手'));
  if (timeLabel) lines.push('持ち時間：' + timeLabel);
  lines.push('手数----指手---------消費時間--');
  const total = [0, 0];
  rec.moves.forEach((mv, i) => {
    const side = rec.states[i].turn;
    const spent = game.spent[i] || 0;
    total[side] += spent;
    const m = Object.assign({ side }, mv);
    const text = moveText(m, i > 0 ? rec.moves[i - 1].to : -1);
    lines.push(String(i + 1).padStart(4, ' ') + ' ' + padText(text, 14) + ' (' + moveTime(spent) + '/' + totalTime(total[side]) + ')');
  });
  const r = game.result;
  if (r && ENDINGS[r.reason] && r.reason !== 'mate' && r.reason !== 'no-move') {
    lines.push(String(rec.moves.length + 1).padStart(4, ' ') + ' ' + ENDINGS[r.reason].kif);
  } else if (r && (r.reason === 'mate' || r.reason === 'no-move')) {
    lines.push(String(rec.moves.length + 1).padStart(4, ' ') + ' ' + ENDINGS.mate.kif);
  }
  if (r) lines.push(resultLine(r, rec.moves.length));
  return lines.join('\r\n') + '\r\n';
}

// 全角の文字は 2 文字分として幅をそろえる（KIF は等幅で見ることが多い）
function padText(text, width) {
  let w = 0;
  for (const ch of text) w += /[\x20-\x7e]/.test(ch) ? 1 : 2;
  return text + ' '.repeat(Math.max(0, width - w));
}

function fileName(game) {
  const d = game.start;
  const safe = (s) => String(s || '').replace(/[\\/:*?"<>|\s]/g, '').slice(0, 16);
  return 'shogi-' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) +
    (game.names[0] || game.names[1] ? '-' + (safe(game.names[0]) || '先手') + '-' + (safe(game.names[1]) || '後手') : '') + '.kif';
}

return { ZEN, KAN, NAME, FACE, SIDE_MARK, SIDE_NAME, ENDINGS, squareName, moveText, moveLabel, toKif, resultLine, fileName, stamp };
});
