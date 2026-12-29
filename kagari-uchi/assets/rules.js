// カガリウチの遊びの決まり。画面に触れない計算だけを置き、テストから require できるようにする。
// 主人公・難しさ・敵・ステージの表と、言葉の選び方、狙う敵の選び方、隠れているときの当たり方、得点と評価、保存の読み込み。
(function () {
  'use strict';

  const Kana = typeof module !== 'undefined' && module.exports ? require('./kana.js') : window.KUKana;
  const Words = typeof module !== 'undefined' && module.exports ? require('./words.js') : window.KUWords;

  // ---- 主人公 ---------------------------------------------------------------
  // 撃ち手ごとに打ち方の得意が違う（改善点「キャラの個性」）。
  //   モミジ: 速射。弾が多く、続けて打つほど得点の倍率が伸びる。バーストは弾を使わず敵の溜めを止める連射
  //   リン: 狙撃。弾は少ないが、1 つの言葉をミスなしで打ち切ると会心。バーストは狙った敵とその近くを一度に払う
  //   コハク: 均衡。装弾数と装填時間は速射と狙撃の中間。バーストは 5 秒間の連射
  //   銀羽リノ: 速装。装填が最短で、短い連射で敵の溜めを止める。
  const HEROES = {
    momiji: {
      id: 'momiji', name: 'モミジ', style: '速射', mag: 36, reload: 1.1, comboCap: 120, comboStep: 40,
      critMul: 1, burst: 'rapid', burstName: '灯火連射', burstTime: 6,
      lead: '弾が多く、打ち続けるほど得点の倍率が伸びる。バーストのあいだは弾を使わず、敵の溜めが止まる。',
    },
    rin: {
      id: 'rin', name: 'リン', style: '狙撃', mag: 14, reload: 0.7, comboCap: 100, comboStep: 50,
      critMul: 1.6, burst: 'pierce', burstName: '霧裂き', burstTime: 0,
      lead: '弾は少ないが装填が速い。言葉をミスなしで打ち切ると会心。バーストは狙った敵と近くの 2 体を一度に払う。',
    },
    ginba_rino: {
      id: 'ginba_rino', name: '銀羽リノ', style: '速装', mag: 24, reload: 0.55, comboCap: 110, comboStep: 45,
      critMul: 1, burst: 'rapid', burstName: '銀羽の舞', burstTime: 4,
      lead: '隠れると素早く装填。銀羽の舞の間は4秒間、弾が減らず敵の溜めも止まる。',
    },
    kohaku: {
      id: 'kohaku', name: 'コハク', style: '均衡', mag: 24, reload: 0.9, comboCap: 110, comboStep: 45,
      critMul: 1, burst: 'rapid', burstName: '琥珀連射', burstTime: 5,
      lead: '24 発を 0.9 秒で装填。琥珀連射の間は弾を使わず、敵の溜めが 5 秒止まる。',
    },
  };

  // ---- 難しさ ---------------------------------------------------------------
  // tiers は敵の言葉の長さの段の重み、charge は敵の溜めの速さの倍率、kpm は評価の目安の打鍵の速さ
  const DIFFS = {
    easy: { id: 'easy', label: 'やさしい', hp: 14, charge: 0.7, warn: 1.4, tierShift: -1, kpm: 110 },
    normal: { id: 'normal', label: 'ふつう', hp: 10, charge: 1, warn: 1.0, tierShift: 0, kpm: 170 },
    hard: { id: 'hard', label: 'むずかしい', hp: 8, charge: 1.3, warn: 0.75, tierShift: 1, kpm: 240 },
  };
  const DIFF_IDS = Object.keys(DIFFS);

  // ---- 言葉の段 -------------------------------------------------------------
  // 打鍵数で段を決める。1: 〜5 打、2: 6〜9 打、3: 10 打〜。ボスは PHRASES から
  function keysOf(word) { return Kana.romajiOf(word).length; }
  function tierOf(word) {
    const n = keysOf(word);
    return n <= 5 ? 1 : n <= 9 ? 2 : 3;
  }
  const POOLS = { 1: [], 2: [], 3: [], 4: Words.PHRASES.slice() };
  Words.WORDS.forEach((w) => POOLS[tierOf(w)].push(w));

  // ---- 敵 -------------------------------------------------------------------
  // words は倒すまでに打つ言葉の数、tier は言葉の段、charge は撃つまでの秒数、dmg は当たったときの痛さ。
  // rush は突っ込んでくる敵（撃たずに、前まで来たら体当たりする。approach は来るまでの秒数）
  const ENEMIES = {
    kiri: { name: '霧の子', words: 1, tier: 1, charge: 6.0, dmg: 1, score: 1 },
    koumori: { name: '火の粉こうもり', words: 1, tier: 1, rush: true, approach: 7.5, dmg: 1, score: 1 },
    banjin: { name: '石の番人', words: 2, tier: 2, charge: 7.5, dmg: 2, score: 2 },
    kagerou: { name: '影の射手', words: 1, tier: 3, charge: 8.5, dmg: 2, score: 2 },
    boss: { name: '霧の主クロギリ', words: 5, tier: 4, charge: 5.2, dmg: 2, score: 5, boss: true },
  };

  // ---- ステージ -------------------------------------------------------------
  // waves の list は出てくる順の敵、max は同時に出ている数の上限
  const STAGES = [
    {
      id: 1, name: '灯の消えた野原', lead: '霧の子が道をふさいでいる。打ち始めた敵を狙って撃つ。',
      waves: [
        { list: ['kiri', 'kiri', 'kiri', 'kiri', 'kiri'], max: 2 },
        { list: ['kiri', 'koumori', 'kiri', 'kiri', 'koumori', 'kiri'], max: 3 },
        { list: ['kiri', 'banjin', 'kiri', 'koumori', 'kiri'], max: 3 },
      ],
    },
    {
      id: 2, name: '霧の森', lead: '木陰から影の射手が狙ってくる。赤い溜めが満ちる前に隠れる。',
      waves: [
        { list: ['kiri', 'koumori', 'kiri', 'kagerou', 'kiri', 'koumori'], max: 3 },
        { list: ['banjin', 'kiri', 'koumori', 'koumori', 'kiri', 'kagerou'], max: 3 },
        { list: ['kagerou', 'kiri', 'banjin', 'koumori', 'kiri', 'kagerou', 'kiri'], max: 4 },
      ],
    },
    {
      id: 3, name: '篝の塔', lead: '塔の上に霧の主。長い言葉を打ち切って、灯りを取り戻す。',
      waves: [
        { list: ['kiri', 'kagerou', 'koumori', 'banjin', 'kiri', 'koumori', 'kagerou'], max: 4 },
        { list: ['boss'], max: 1, minions: ['kiri', 'koumori'] },
      ],
    },
  ];

  // ---- 乱数（ステージの並びを試しやすいように、種を決められる） ---------------
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function tierFor(kind, diff) {
    const e = ENEMIES[kind];
    if (e.tier >= 4) return 4;
    const shift = (DIFFS[diff] || DIFFS.normal).tierShift;
    return Math.max(1, Math.min(3, e.tier + shift));
  }

  // 言葉を選ぶ。画面に出ている敵と打ち始めの文字が重ならない言葉を優先する（改善点「狙いの迷いをなくす」）。
  // 打ち始めが重なると、最初の 1 打でどちらを狙うか分からず、意図しない敵を狙ってしまう。
  // 重ならない言葉がなければ、同じ言葉だけは避けて選ぶ
  //
  // focus は前回の結果で打ち間違えの多かったキー。FOCUS_RATE の割合で、そのキーを含む言葉を選ぶ（改善点「苦手なキーの練習」）
  const FOCUS_RATE = 0.4;
  function pickWord(tier, usedKeys, usedWords, rand, focus) {
    const pool = POOLS[tier] || POOLS[1];
    const r = rand || Math.random;
    const fresh = pool.filter((w) => !usedWords.has(w));
    const base = fresh.length ? fresh : pool;
    const free = base.filter((w) => !Array.from(Kana.firstKeys(w)).some((k) => usedKeys.has(k)));
    let from = free.length ? free : base;
    if (focus && focus.length && r() < FOCUS_RATE) {
      const hit = from.filter((w) => focus.some((k) => Kana.romajiOf(w).includes(k)));
      if (hit.length) from = hit;
    }
    return from[Math.floor(r() * from.length) % from.length];
  }

  // 狙っていないときに key を打ったら、どの敵を狙うか。打ち始めに合う敵のうち、いちばん危ない（撃つ・ぶつかるのが近い）敵
  // enemies の要素は { id, st（判定の状態）, danger（0〜1、1 で撃つ）, alive }
  function selectTarget(enemies, key) {
    let best = null;
    enemies.forEach((e) => {
      if (!e.alive || !e.st) return;
      const probe = Object.assign({}, e.st, { units: e.st.units });
      if (!Kana.feed(probe, key)) return;
      if (!best || e.danger > best.danger) best = e;
    });
    return best;
  }

  // ---- 得点 -----------------------------------------------------------------
  function comboMul(hero, combo) {
    const h = HEROES[hero] || HEROES.momiji;
    return 1 + Math.min(combo, h.comboCap) / h.comboStep;
  }
  function keyScore(hero, combo, burst) {
    return Math.round(10 * comboMul(hero, combo) * (burst && HEROES[hero]?.burst === 'rapid' ? 2 : 1));
  }
  // 言葉を打ち切ったとき。clean はその言葉をミスなしで打ったか（リンの会心）
  function wordScore(hero, keys, combo, clean) {
    const h = HEROES[hero] || HEROES.momiji;
    const crit = clean && h.critMul > 1;
    return { score: Math.round(keys * 6 * comboMul(hero, combo) * (crit ? h.critMul : 1)), crit };
  }

  // ---- 当たり方 -------------------------------------------------------------
  // 敵の攻撃が届いたとき、誰に当たるか。
  //   見切り: 届く直前（MIKIRI 秒以内）に自分で隠れた。痛くない・遮蔽物も削れない・バーストがたまり、弾が満ちる
  //   遮蔽物: 隠れていて、遮蔽物が残っている
  //   主人公: 出ている、または遮蔽物が壊れている
  const MIKIRI = 0.4;
  function hitResult(hero, now) {
    if (hero.cover && hero.manualHideAt !== null && now - hero.manualHideAt <= MIKIRI) return 'mikiri';
    if (hero.cover && hero.coverHp > 0) return 'cover';
    return 'hero';
  }

  // ---- 評価 -----------------------------------------------------------------
  // 正確さ（60 点）・速さ（30 点。難しさの目安の打鍵の速さで満点）・受けた痛さ（10 点）の合計で決める
  function rankOf(r) {
    if (!r.cleared) return '－';
    const d = DIFFS[r.diff] || DIFFS.normal;
    const acc = r.keys + r.misses ? r.keys / (r.keys + r.misses) : 0;
    const speed = Math.min(1, (r.kpm || 0) / d.kpm);
    const pts = acc * 60 + speed * 30 + Math.max(0, 10 - (r.hpLost || 0) * 2.5);
    return pts >= 90 ? 'S' : pts >= 78 ? 'A' : pts >= 62 ? 'B' : 'C';
  }

  // 苦手なキー（打ち間違えた回数の多い順、2 回以上のものを最大 3 つ）
  function weakKeys(missMap) {
    return Object.entries(missMap || {})
      .filter(([k, n]) => k && n >= 2)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, 3)
      .map(([k, n]) => ({ key: k, count: n }));
  }

  // ---- 保存 -----------------------------------------------------------------
  const STORE = 'kagari-uchi.save';
  function defaultSave() {
    return { v: 1, hero: 'momiji', diff: 'normal', cleared: { easy: 0, normal: 0, hard: 0 }, best: {}, muted: false, focus: [] };
  }
  // 端末に残した値を読む。形が違うところは既定値に戻す（壊れた保存で画面が出なくならないように）
  function normalizeSave(raw) {
    const s = defaultSave();
    let o = raw;
    if (typeof raw === 'string') {
      try {
        o = JSON.parse(raw);
      } catch (e) {
        return s;
      }
    }
    if (!o || typeof o !== 'object') return s;
    if (HEROES[o.hero]) s.hero = o.hero;
    if (DIFFS[o.diff]) s.diff = o.diff;
    s.muted = o.muted === true;
    if (Array.isArray(o.focus)) s.focus = o.focus.filter((k) => typeof k === 'string' && /^[a-z-]$/.test(k)).slice(0, 3);
    if (o.cleared && typeof o.cleared === 'object') {
      DIFF_IDS.forEach((d) => {
        const n = o.cleared[d];
        if (Number.isInteger(n) && n >= 0) s.cleared[d] = Math.min(n, STAGES.length);
      });
    }
    if (o.best && typeof o.best === 'object') {
      Object.keys(o.best).forEach((k) => {
        const m = /^(easy|normal|hard):([1-9])$/.exec(k);
        const b = o.best[k];
        if (!m || Number(m[2]) > STAGES.length || !b || typeof b !== 'object') return;
        if (!Number.isFinite(b.score) || b.score < 0) return;
        s.best[k] = { score: Math.round(b.score), rank: ['S', 'A', 'B', 'C'].includes(b.rank) ? b.rank : 'C' };
      });
    }
    return s;
  }
  // そのステージを選べるか（前のステージをクリアしていれば選べる）
  function stageOpen(save, diff, stage) {
    return stage <= Math.min(STAGES.length, (save.cleared[diff] || 0) + 1);
  }
  // 結果を記録する。新しい最高点なら true
  function record(save, diff, stage, result) {
    const key = `${diff}:${stage}`;
    if (result.cleared) save.cleared[diff] = Math.max(save.cleared[diff] || 0, stage);
    const prev = save.best[key];
    if (!result.cleared && result.score <= 0) return false;
    if (prev && prev.score >= result.score) return false;
    save.best[key] = { score: result.score, rank: ['S', 'A', 'B', 'C'].includes(result.rank) ? result.rank : 'C' };
    return true;
  }

  const KURules = {
    HEROES, DIFFS, DIFF_IDS, ENEMIES, STAGES, POOLS, MIKIRI, STORE, FOCUS_RATE,
    keysOf, tierOf, tierFor, rng, pickWord, selectTarget, comboMul, keyScore, wordScore, hitResult,
    rankOf, weakKeys, defaultSave, normalizeSave, stageOpen, record,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = KURules;
  else window.KURules = KURules;
})();
