// こいよみの仕組み：日付の進み方、朝の過ごし方と能力・疲れ・お金、夜のメッセージと親しさ、
// 日曜のお出かけ、灯台まつりのエンディングの決め方、保存値の読み直し。画面には触れない。
// 状態（run）は JSON にそのまま保存できる形にし、関数は新しい run を返して元を書き換えない。
//
// Why not 親しさを減らさない: 三人に順に送るだけで全員と仲良くなれてしまい、誰と過ごすかを選ぶ意味がなくなる。
//   そのため、ある程度仲良くなった人（DECAY_FROM 以上）は、連絡しなかった夜ごとに 1 下がる。
(function () {
  'use strict';

  const STATS = ['chi', 'tai', 'kan'];
  const STAT_NAME = { chi: '知性', tai: '体力', kan: '感性' };
  const CHARS = ['hinata', 'shizuku', 'koharu'];

  const LAST_DAY = 30; // 灯台まつりの日
  const INVITE_DAY = 29; // この日の夜に、まつりに誘う
  const FIRST_WEEKDAY = 4; // 4 月 1 日は木曜日（0 = 日曜）
  const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

  const STAT_MAX = 100;
  const AFF_MAX = 100;
  const FATIGUE_MAX = 100;
  const TIRED_AT = 70; // 疲れがこれ以上だと、朝の伸びが半分になる
  const START_MONEY = 3000;
  const MONEY_MAX = 99999;
  const DECAY_FROM = 30;
  const OUTING_FATIGUE = 12;
  const OUTING_AFF = { 1: 2, 2: 6, 3: 10 }; // 行き先の好み（PLACES の like）ごとの親しさ
  const ACCEPT_AFF = 35; // まつりの誘いに乗ってくれる親しさ
  const LOVE_AFF = 80; // 恋のエンディングに要る親しさ
  const LOVE_STAT = 45; // 恋のエンディングに要る、その人の好きな能力
  const NAME_MAX = 8;
  const DEFAULT_NAME = 'ユウ';

  const ACTIVITIES = {
    study: { label: '図書館で勉強する', done: '図書館で勉強した。', gain: { chi: 6 }, fatigue: 12 },
    run: { label: '海沿いを走る', done: '海沿いの道を走った。', gain: { tai: 6 }, fatigue: 15 },
    sketch: { label: '港でスケッチする', done: '港で船や倉庫をスケッチした。', gain: { kan: 6 }, fatigue: 10 },
    work: { label: '市場でアルバイト', done: '朝市でアルバイトをした。', gain: {}, money: 3000, fatigue: 18 },
    rest: { label: '部屋で休む', done: '部屋でのんびり過ごした。疲れがとれた。', gain: {}, fatigue: -40 }
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const copy = (run) => JSON.parse(JSON.stringify(run));

  function weekday(day) {
    return (FIRST_WEEKDAY + day - 1) % 7;
  }
  function isSunday(day) {
    return weekday(day) === 0;
  }
  function dateLabel(day) {
    return { month: 4, day, weekday: WEEKDAYS[weekday(day)], sunday: isSunday(day), saturday: weekday(day) === 6 };
  }

  // その日の始まりの場面
  function startPhase(day) {
    if (day >= LAST_DAY) return 'ending';
    if (isSunday(day)) return 'outing';
    return 'morning';
  }
  // 朝を終えた後の場面（29 日目の夜は、まつりに誘う）
  function nightPhase(day) {
    return day === INVITE_DAY ? 'invite' : 'evening';
  }

  // 制御文字と、文字の向きを変える見えない文字。名前は吹き出しに入るので取り除く
  const CONTROL = new RegExp('[\\u0000-\\u001f\\u007f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069]', 'g');

  function cleanName(raw) {
    const name = String(raw == null ? '' : raw).replace(CONTROL, '').trim();
    return [...name].slice(0, NAME_MAX).join('') || DEFAULT_NAME;
  }

  function newRun() {
    const zero = () => ({ hinata: 0, shizuku: 0, koharu: 0 });
    return {
      day: 1,
      phase: 'morning',
      stats: { chi: 10, tai: 10, kan: 10 },
      money: START_MONEY,
      fatigue: 0,
      sick: false,
      aff: zero(),
      chat: zero(),
      filler: zero(),
      invitee: null,
      accepted: false
    };
  }

  // 朝の過ごし方。疲れているときは伸びが半分、疲れが上限に達すると翌朝は寝込む
  function doActivity(run, key) {
    const act = ACTIVITIES[key];
    if (!act || run.phase !== 'morning' || run.sick) throw new Error('この場面では選べない: ' + key);
    const next = copy(run);
    const tired = run.fatigue >= TIRED_AT;
    const gains = {};
    for (const s of STATS) {
      const g = act.gain[s] || 0;
      if (!g) continue;
      const add = tired ? Math.ceil(g / 2) : g;
      const before = next.stats[s];
      next.stats[s] = clamp(before + add, 0, STAT_MAX);
      gains[s] = next.stats[s] - before;
    }
    const earned = act.money || 0;
    next.money = clamp(next.money + earned, 0, MONEY_MAX);
    next.fatigue = clamp(next.fatigue + act.fatigue, 0, FATIGUE_MAX);
    const fellSick = act.fatigue > 0 && next.fatigue >= FATIGUE_MAX;
    next.sick = fellSick;
    next.phase = nightPhase(next.day);
    return { run: next, gains, earned, tired, fellSick };
  }

  // 寝込んだ朝。何もできず、休むだけ
  function sickRest(run) {
    if (run.phase !== 'morning' || !run.sick) throw new Error('寝込んでいない');
    const next = copy(run);
    next.fatigue = clamp(next.fatigue + ACTIVITIES.rest.fatigue, 0, FATIGUE_MAX);
    next.sick = false;
    next.phase = nightPhase(next.day);
    return next;
  }

  function affLevel(aff) {
    return clamp(Math.floor(aff / 20), 0, 5);
  }

  function canChoose(run, choice) {
    if (!choice.need) return true;
    return Object.keys(choice.need).every((s) => run.stats[s] >= choice.need[s]);
  }

  // 今夜その人に送ったときの会話。順番の出来事に親しさが届いていれば出来事、そうでなければ短い会話
  function pickChat(run, char, story) {
    const events = story.EVENTS[char];
    const i = run.chat[char];
    if (i < events.length && run.aff[char] >= events[i].min) return { kind: 'event', index: i, ev: events[i] };
    const fillers = story.FILLERS[char];
    const j = run.filler[char] % fillers.length;
    return { kind: 'filler', index: j, ev: fillers[j] };
  }

  // 夜を終えて次の日へ。連絡しなかった人のうち、仲良くなっていた人は少し離れる
  function endNight(next, contacted) {
    for (const c of CHARS) {
      if (c !== contacted && next.aff[c] >= DECAY_FROM) next.aff[c] -= 1;
    }
    next.day += 1;
    next.phase = startPhase(next.day);
    return next;
  }

  // 夜のメッセージの返事を選ぶ。選んだ後は次の日の朝になる
  function answerChat(run, char, choiceIndex, story) {
    if (run.phase !== 'evening' || !CHARS.includes(char)) throw new Error('この場面では送れない');
    const pick = pickChat(run, char, story);
    const choice = pick.ev.choices[choiceIndex];
    if (!choice || !canChoose(run, choice)) throw new Error('選べない返事');
    const next = copy(run);
    next.aff[char] = clamp(next.aff[char] + choice.aff, 0, AFF_MAX);
    if (pick.kind === 'event') next.chat[char] += 1;
    else next.filler[char] += 1;
    endNight(next, char);
    return { run: next, pick, choice };
  }

  // だれにも送らずに寝る
  function skipNight(run) {
    if (run.phase !== 'evening') throw new Error('この場面では選べない');
    return endNight(copy(run), null);
  }

  function outingGrade(char, place, story) {
    return story.PLACES[place].like[char];
  }

  // 日曜のお出かけ。お金を使い、疲れて、親しさと少しの能力が増える
  function goOut(run, char, place, story) {
    const p = story.PLACES[place];
    if (run.phase !== 'outing' || !p || !CHARS.includes(char)) throw new Error('この場面では出かけられない');
    if (run.sick) throw new Error('寝込んでいる');
    if (run.money < p.cost) throw new Error('お金が足りない');
    const next = copy(run);
    const grade = outingGrade(char, place, story);
    const gain = OUTING_AFF[grade];
    next.money -= p.cost;
    next.aff[char] = clamp(next.aff[char] + gain, 0, AFF_MAX);
    for (const s of Object.keys(p.gain)) next.stats[s] = clamp(next.stats[s] + p.gain[s], 0, STAT_MAX);
    next.fatigue = clamp(next.fatigue + OUTING_FATIGUE, 0, FATIGUE_MAX);
    endNight(next, char);
    return { run: next, grade, gain };
  }

  // 日曜を家で過ごす（寝込んでいる日曜もこれ）
  function stayHome(run) {
    if (run.phase !== 'outing') throw new Error('この場面では選べない');
    const next = copy(run);
    next.fatigue = clamp(next.fatigue + ACTIVITIES.rest.fatigue, 0, FATIGUE_MAX);
    next.sick = false;
    return endNight(next, null);
  }

  // 29 日目の夜、灯台まつりに誘う（char が null ならひとりで行く）
  function invite(run, char) {
    if (run.phase !== 'invite') throw new Error('この場面では誘えない');
    if (char !== null && !CHARS.includes(char)) throw new Error('知らない相手');
    const next = copy(run);
    next.invitee = char;
    next.accepted = char !== null && run.aff[char] >= ACCEPT_AFF;
    next.day = LAST_DAY;
    next.phase = 'ending';
    return next;
  }

  function endingFor(run, story) {
    const c = run.invitee;
    if (!c || !run.accepted) return 'solo';
    const fav = story.CHARACTERS[c].fav;
    if (run.aff[c] >= LOVE_AFF && run.stats[fav] >= LOVE_STAT) return 'love-' + c;
    return 'friend';
  }

  // ---- 保存値 ----
  // 形が想定と違えば、その部分を捨てる（壊れた保存値で画面が出なくならないように）
  const PHASES = ['morning', 'evening', 'outing', 'invite', 'ending'];
  const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const isCharMap = (m, hi) => !!m && typeof m === 'object' && CHARS.every((c) => isInt(m[c], 0, hi));

  function validRun(r) {
    if (!r || typeof r !== 'object') return false;
    if (!isInt(r.day, 1, LAST_DAY) || !PHASES.includes(r.phase)) return false;
    if (!r.stats || !STATS.every((s) => isInt(r.stats[s], 0, STAT_MAX))) return false;
    if (!isInt(r.money, 0, MONEY_MAX) || !isInt(r.fatigue, 0, FATIGUE_MAX) || typeof r.sick !== 'boolean') return false;
    if (!isCharMap(r.aff, AFF_MAX) || !isCharMap(r.chat, 100) || !isCharMap(r.filler, 10000)) return false;
    if (r.invitee !== null && !CHARS.includes(r.invitee)) return false;
    if (typeof r.accepted !== 'boolean') return false;
    // 場面と日付の組み合わせ（日曜の朝、まつりの前の ending などはありえない）
    const start = startPhase(r.day);
    if (start === 'ending' || start === 'outing') return r.phase === start;
    return r.phase === 'morning' || r.phase === nightPhase(r.day);
  }

  // 主人公の見た目。値は art.js で色と形に引き当てる id。知らない id は既定に戻す
  const LOOKS = {
    hair: ['short', 'bob', 'long', 'tied'],
    hairColor: ['kuro', 'cha', 'kuri', 'gin'],
    skin: ['s1', 's2', 's3'],
    outfit: ['ai', 'shu', 'mori', 'sumi']
  };
  const DEFAULT_LOOK = { hair: 'short', hairColor: 'kuro', skin: 's1', outfit: 'ai' };
  function cleanLook(raw) {
    const look = { ...DEFAULT_LOOK };
    if (!raw || typeof raw !== 'object') return look;
    for (const k of Object.keys(LOOKS)) if (LOOKS[k].includes(raw[k])) look[k] = raw[k];
    return look;
  }

  function parseSave(raw, endingIds) {
    const save = { name: DEFAULT_NAME, look: cleanLook(null), run: null, endings: [] };
    let data = null;
    try {
      data = typeof raw === 'string' ? JSON.parse(raw) : null;
    } catch (e) {
      data = null;
    }
    if (!data || typeof data !== 'object') return save;
    if (typeof data.name === 'string') save.name = cleanName(data.name);
    save.look = cleanLook(data.look);
    if (validRun(data.run)) save.run = data.run;
    if (Array.isArray(data.endings)) save.endings = [...new Set(data.endings.filter((e) => endingIds.includes(e)))];
    return save;
  }

  const CORE = {
    STATS, STAT_NAME, CHARS, LAST_DAY, INVITE_DAY, ACTIVITIES, TIRED_AT, FATIGUE_MAX, ACCEPT_AFF, LOVE_AFF, LOVE_STAT,
    NAME_MAX, DEFAULT_NAME, DECAY_FROM, OUTING_AFF, LOOKS, DEFAULT_LOOK,
    weekday, isSunday, dateLabel, startPhase, cleanName, newRun, doActivity, sickRest, affLevel, canChoose,
    pickChat, answerChat, skipNight, outingGrade, goOut, stayHome, invite, endingFor, validRun, cleanLook, parseSave
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CORE;
  else window.KoiyomiCore = CORE;
})();
