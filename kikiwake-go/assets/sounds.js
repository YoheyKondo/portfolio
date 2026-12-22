/* キキワケ号の音。録音は使わず、Web Audio の発振器とノイズで乗り物の音を合成する。
   RECIPES は音の楽譜（純粋なデータ）で、テストからも読む。play() はブラウザでだけ動く。
   画面からは window.KikiSounds、テストからは require で使う。

   なぜ録音ファイルを使わないか: 実在の録音は権利の確認が要り、ファイルも重くなる。
   日本の緊急車両のサイレンの音型（救急車の2音の交互など）は広く知られた特徴なので、それを再現する。

   イベントの種類
   - tone : 発振器。path は [開始からの秒, 周波数] の折れ線。chord は周波数の倍率（和音）
   - noise: ホワイトノイズをフィルターに通す。f から f2 へ周波数を動かせる
   - bell : 金属の鐘。基音 f に partials の倍率の音を重ね、decay 秒で減衰する
   共通: t 開始秒、dur 長さ、gain 音量、attack / release 立ち上がり・消え際の秒、am 音量の揺れ（rate Hz、depth 0〜1） */
(function (root) {
  'use strict';

  function tone(t, dur, path, o) {
    o = o || {};
    return { k: 'tone', t: t, dur: dur, path: path, wave: o.wave || 'sine', gain: o.gain || 0.2,
      attack: o.attack || 0.01, release: o.release || 0.03, chord: o.chord || [1], lp: o.lp || 0, am: o.am || null };
  }
  function flat(f, dur) { return [[0, f], [dur, f]]; }
  function noise(t, dur, filter, f, o) {
    o = o || {};
    return { k: 'noise', t: t, dur: dur, filter: filter, f: f, f2: o.f2 || f, q: o.q || 1, gain: o.gain || 0.3,
      attack: o.attack || 0.005, release: o.release || 0.05, am: o.am || null };
  }
  function bell(t, f, o) {
    o = o || {};
    return { k: 'bell', t: t, f: f, gain: o.gain || 0.25, decay: o.decay || 0.4, partials: o.partials || [1, 2.76, 5.4] };
  }

  function ambulance() {
    // 日本の救急車: 960Hz と 770Hz を約0.65秒ずつ交互に（「ピー」「ポー」）
    var ev = [];
    for (var i = 0; i < 3; i++) {
      var t = i * 1.3;
      ev.push(tone(t, 0.62, flat(960, 0.62), { wave: 'square', gain: 0.11, lp: 2600 }));
      ev.push(tone(t + 0.65, 0.62, flat(770, 0.62), { wave: 'square', gain: 0.11, lp: 2600 }));
    }
    return ev;
  }

  function police() {
    // 電子サイレン: 低い音から上がって下がる（「ウ〜」）を2回
    var up = 1.2, down = 0.95, ev = [];
    for (var i = 0; i < 2; i++) {
      ev.push(tone(i * (up + down), up + down, [[0, 480], [up, 1100], [up + down, 480]],
        { wave: 'sawtooth', gain: 0.1, lp: 2200, attack: 0.05, release: 0.08 }));
    }
    return ev;
  }

  function firetruck() {
    // モーターサイレン（ゆっくり上がり、長く下がる）に、警鐘「カンカン」を重ねる
    var ev = [tone(0, 3.6, [[0, 260], [1.4, 880], [1.9, 880], [3.6, 420]],
      { wave: 'triangle', gain: 0.22, lp: 1800, attack: 0.3, release: 0.4, chord: [1, 2] })];
    for (var i = 0; i < 4; i++) {
      ev.push(bell(0.15 + i * 0.9, 1180, { gain: 0.2, decay: 0.32, partials: [1, 1.52, 2.21, 2.93] }));
      ev.push(bell(0.45 + i * 0.9, 1180, { gain: 0.2, decay: 0.32, partials: [1, 1.52, 2.21, 2.93] }));
    }
    return ev;
  }

  function car() {
    // 2つの高さを同時に鳴らすクラクション「プッ・プー」を2回
    var ev = [];
    for (var i = 0; i < 2; i++) {
      var t = i * 1.25;
      ev.push(tone(t, 0.14, flat(415, 0.14), { wave: 'square', gain: 0.09, lp: 3000, chord: [1, 1.25] }));
      ev.push(tone(t + 0.26, 0.7, flat(415, 0.7), { wave: 'square', gain: 0.09, lp: 3000, chord: [1, 1.25] }));
    }
    return ev;
  }

  function truck() {
    // バック警報: 同じ高さの短い音を間をあけて4回
    var ev = [];
    for (var i = 0; i < 4; i++) ev.push(tone(i * 0.9, 0.45, flat(1040, 0.45), { wave: 'square', gain: 0.08, lp: 3500 }));
    return ev;
  }

  function bicycle() {
    // ベル: 高い鐘をすばやく何回もはじく「チリリン」を2回
    var ev = [];
    for (var r = 0; r < 2; r++) {
      for (var i = 0; i < 9; i++) ev.push(bell(r * 1.0 + i * 0.055, 2900, { gain: 0.09, decay: 0.28, partials: [1, 1.48, 2.32] }));
    }
    return ev;
  }

  function train() {
    // 「ガタン・ゴトン」（低い打撃音の組）をくり返し、途中で警笛「ファーン」
    var ev = [noise(0, 3.6, 'lowpass', 220, { gain: 0.05, attack: 0.3, release: 0.3 })];
    for (var i = 0; i < 4; i++) {
      var t = i * 0.9;
      ev.push(noise(t, 0.11, 'lowpass', 180, { gain: 0.9, q: 1.2 }));
      ev.push(noise(t + 0.2, 0.11, 'lowpass', 150, { gain: 0.9, q: 1.2 }));
    }
    ev.push(tone(0.9, 1.5, flat(349, 1.5), { wave: 'sawtooth', gain: 0.08, lp: 1700, attack: 0.06, release: 0.25, chord: [1, 1.26] }));
    return ev;
  }

  function tram() {
    // 軽い鐘「チンチン」を2組と、低い走行音
    var ev = [noise(0, 2.8, 'lowpass', 160, { gain: 0.06, attack: 0.4, release: 0.4 })];
    [0.1, 0.38, 1.5, 1.78].forEach(function (t) {
      ev.push(bell(t, 1560, { gain: 0.22, decay: 0.55, partials: [1, 2.4, 3.9] }));
    });
    return ev;
  }

  function steam() {
    // 汽笛の和音「ポーッ」のあと、蒸気をはき出す「シュッシュッ」がだんだん速く
    var ev = [
      tone(0, 1.3, flat(523, 1.3), { wave: 'sine', gain: 0.11, attack: 0.08, release: 0.25, chord: [1, 1.26, 1.5] }),
      noise(0, 1.3, 'bandpass', 1500, { gain: 0.06, q: 2, attack: 0.08, release: 0.25 })
    ];
    var t = 1.45, gap = 0.36;
    while (t < 3.7) {
      ev.push(noise(t, 0.14, 'bandpass', 900, { gain: 0.5, q: 0.8, release: 0.1 }));
      t += gap;
      gap = Math.max(0.2, gap - 0.025);
    }
    return ev;
  }

  function ship() {
    // 低い汽笛「ボーッ」を長く、うしろに波の音
    return [
      noise(0, 3.4, 'lowpass', 420, { gain: 0.08, attack: 0.6, release: 0.6, am: { rate: 0.4, depth: 0.6 } }),
      tone(0.2, 2.6, flat(98, 2.6), { wave: 'sawtooth', gain: 0.22, lp: 620, attack: 0.15, release: 0.45, chord: [1, 1.5] })
    ];
  }

  function airplane() {
    // ジェット: 風のような音がだんだん高く大きくなり、高い「キーン」がまじる
    return [
      noise(0, 3.4, 'bandpass', 300, { f2: 1400, q: 0.7, gain: 0.5, attack: 1.4, release: 0.6 }),
      tone(0.4, 3.0, [[0, 2700], [3.0, 3500]], { wave: 'sine', gain: 0.025, attack: 1.0, release: 0.5 })
    ];
  }

  function helicopter() {
    // 回る羽根が空気をたたく音: 低いノイズと低音を、1秒に約11回の揺れで区切る
    return [
      noise(0, 3.2, 'lowpass', 520, { gain: 0.6, q: 0.9, attack: 0.4, release: 0.4, am: { rate: 11, depth: 0.95 } }),
      tone(0, 3.2, flat(62, 3.2), { wave: 'sine', gain: 0.25, attack: 0.4, release: 0.4, am: { rate: 11, depth: 0.9 } })
    ];
  }

  /* ---- ここから下は、乗り物を増やしたときに足した音 ---- */

  function bus() {
    // 低めのクラクション「プー」のあと、空気のブレーキ・ドアの「プシュー」。うしろにアイドリング
    return [
      noise(0, 3.0, 'lowpass', 140, { gain: 0.12, attack: 0.3, release: 0.3, am: { rate: 14, depth: 0.5 } }),
      tone(0.1, 0.7, flat(311, 0.7), { wave: 'square', gain: 0.09, lp: 2000, chord: [1, 1.26] }),
      noise(1.2, 1.0, 'highpass', 2600, { gain: 0.35, attack: 0.02, release: 0.8 }),
      noise(2.4, 0.5, 'highpass', 3000, { gain: 0.25, attack: 0.02, release: 0.4 })
    ];
  }

  function packer() {
    // ごみを押しこむ油圧の「ウィーン」が上がって止まるのを2回。うしろにエンジン
    return [
      noise(0, 3.4, 'lowpass', 160, { gain: 0.14, attack: 0.3, release: 0.3, am: { rate: 12, depth: 0.5 } }),
      tone(0.2, 1.4, [[0, 260], [1.0, 480], [1.4, 480]], { wave: 'sawtooth', gain: 0.07, lp: 1200, attack: 0.2, release: 0.15 }),
      tone(1.8, 1.4, [[0, 260], [1.0, 480], [1.4, 480]], { wave: 'sawtooth', gain: 0.07, lp: 1200, attack: 0.2, release: 0.15 })
    ];
  }

  function sweeper() {
    // 回るブラシが路面をこする「シャカシャカ」（高い帯のノイズを1秒に約7回ゆらす）と、吸いこむ音
    return [
      noise(0, 3.2, 'bandpass', 2600, { q: 1.2, gain: 0.45, attack: 0.3, release: 0.4, am: { rate: 7, depth: 0.8 } }),
      noise(0, 3.2, 'bandpass', 700, { q: 0.8, gain: 0.18, attack: 0.4, release: 0.4 })
    ];
  }

  function sprinkler() {
    // 水をまく「シャーッ」。ゆっくり強弱がつく
    return [
      noise(0, 3.2, 'highpass', 3200, { gain: 0.3, attack: 0.4, release: 0.6, am: { rate: 0.8, depth: 0.5 } }),
      noise(0, 3.2, 'lowpass', 150, { gain: 0.12, attack: 0.3, release: 0.3, am: { rate: 13, depth: 0.5 } })
    ];
  }

  function snow() {
    // 雪を吹き飛ばす「ゴォーッ」（中くらいの帯のノイズ）と、太いエンジン
    return [
      noise(0, 3.4, 'bandpass', 550, { f2: 800, q: 0.7, gain: 0.6, attack: 0.6, release: 0.5 }),
      tone(0, 3.4, flat(48, 3.4), { wave: 'sawtooth', gain: 0.16, lp: 300, attack: 0.4, release: 0.4, am: { rate: 16, depth: 0.5 } })
    ];
  }

  function airHorn() {
    // 大きな車のエアホーン「パァーン」を2回。低く太い2つの音
    return [
      tone(0, 0.9, flat(233, 0.9), { wave: 'sawtooth', gain: 0.09, lp: 1600, attack: 0.04, release: 0.15, chord: [1, 1.26] }),
      tone(1.2, 1.4, flat(233, 1.4), { wave: 'sawtooth', gain: 0.09, lp: 1600, attack: 0.04, release: 0.3, chord: [1, 1.26] })
    ];
  }

  function bike() {
    // オートバイ: アイドリングからエンジンをふかす「ブォン」「ブォーン」
    return [
      tone(0, 3.4, [[0, 55], [0.4, 55], [0.75, 160], [1.1, 70], [1.6, 70], [2.3, 210], [3.0, 90], [3.4, 70]],
        { wave: 'sawtooth', gain: 0.18, lp: 1400, attack: 0.1, release: 0.3, am: { rate: 24, depth: 0.4 } })
    ];
  }

  function diesel() {
    // 工事の車のディーゼル「ドドドド」と、途中で油圧の腕を動かす音
    return [
      tone(0, 3.4, flat(46, 3.4), { wave: 'sawtooth', gain: 0.22, lp: 380, attack: 0.3, release: 0.4, am: { rate: 9, depth: 0.7 } }),
      noise(0, 3.4, 'lowpass', 260, { gain: 0.2, attack: 0.3, release: 0.4, am: { rate: 9, depth: 0.7 } }),
      tone(1.2, 1.4, [[0, 300], [0.8, 520], [1.4, 520]], { wave: 'triangle', gain: 0.05, lp: 1500, attack: 0.2, release: 0.2 })
    ];
  }

  function mixer() {
    // 回る筒の中でコンクリートがころがる「ゴロゴロ」（1秒に約1回のうねり）と、エンジン
    return [
      noise(0, 3.6, 'lowpass', 240, { gain: 0.55, q: 0.8, attack: 0.4, release: 0.5, am: { rate: 1.1, depth: 0.85 } }),
      tone(0, 3.6, flat(52, 3.6), { wave: 'sawtooth', gain: 0.1, lp: 300, attack: 0.4, release: 0.4, am: { rate: 12, depth: 0.5 } })
    ];
  }

  function forklift() {
    // フォークリフト: トラックのバック警報より速く高い「ピピピピ」と、電気モーターの「ウィーン」
    var ev = [tone(0, 3.0, [[0, 700], [1.2, 1300], [3.0, 1300]], { wave: 'sine', gain: 0.05, attack: 0.3, release: 0.4 })];
    for (var i = 0; i < 10; i++) ev.push(tone(0.1 + i * 0.3, 0.14, flat(2200, 0.14), { wave: 'square', gain: 0.05, lp: 4000 }));
    return ev;
  }

  function tractor() {
    // 畑の機械の「ポンポンポン」: 1秒に約6回の、くっきり区切れたエンジン音
    return [
      tone(0, 3.2, flat(62, 3.2), { wave: 'square', gain: 0.12, lp: 500, attack: 0.2, release: 0.3, am: { rate: 6, depth: 1 } }),
      noise(0, 3.2, 'lowpass', 420, { gain: 0.25, attack: 0.2, release: 0.3, am: { rate: 6, depth: 1 } })
    ];
  }

  function shinkansen() {
    // 新幹線の通過: 風を切る音が近づいて大きく高くなり、通り過ぎると低く遠ざかる
    return [
      noise(0, 1.7, 'bandpass', 350, { f2: 1600, q: 0.6, gain: 0.7, attack: 1.6, release: 0.05 }),
      noise(1.7, 1.6, 'bandpass', 1600, { f2: 300, q: 0.6, gain: 0.7, attack: 0.05, release: 1.5 }),
      tone(0.6, 2.4, [[0, 1500], [1.1, 1500], [1.3, 1150], [2.4, 1100]], { wave: 'sine', gain: 0.03, attack: 0.5, release: 1.0 })
    ];
  }

  function dieselLoco() {
    // ディーゼル機関車: 重いエンジンの音と、高い汽笛「ピィーッ」
    return [
      tone(0, 3.4, flat(40, 3.4), { wave: 'sawtooth', gain: 0.22, lp: 300, attack: 0.3, release: 0.4, am: { rate: 7, depth: 0.6 } }),
      noise(0, 3.4, 'lowpass', 200, { gain: 0.18, attack: 0.3, release: 0.4, am: { rate: 7, depth: 0.6 } }),
      tone(0.8, 1.2, flat(1150, 1.2), { wave: 'square', gain: 0.05, lp: 3000, attack: 0.03, release: 0.15 })
    ];
  }

  function eloco() {
    // 電気機関車: モーターの音が高くなっていき、高い汽笛「ピィーッ」を長めに
    return [
      tone(0, 3.4, [[0, 300], [3.4, 1100]], { wave: 'sine', gain: 0.05, attack: 0.4, release: 0.4, chord: [1, 2] }),
      noise(0, 3.4, 'lowpass', 180, { gain: 0.08, attack: 0.4, release: 0.4 }),
      tone(0.4, 1.6, flat(1250, 1.6), { wave: 'square', gain: 0.05, lp: 3000, attack: 0.03, release: 0.2 })
    ];
  }

  function monorail() {
    // モノレール: レールのつなぎ目の音がなく、モーターの「ウィーン」が上がっていく
    return [
      tone(0, 3.4, [[0, 200], [2.6, 900], [3.4, 950]], { wave: 'sine', gain: 0.07, attack: 0.5, release: 0.5, chord: [1, 1.5] }),
      noise(0, 3.4, 'bandpass', 500, { q: 0.6, gain: 0.12, attack: 0.6, release: 0.6 })
    ];
  }

  function cable() {
    // ケーブルカー: 発車の合図のベル「カンカンカン」と、綱を巻く機械のうなり
    var ev = [tone(1.2, 2.2, flat(120, 2.2), { wave: 'triangle', gain: 0.1, attack: 0.5, release: 0.4, chord: [1, 2] })];
    [0, 0.3, 0.6].forEach(function (t) { ev.push(bell(t, 880, { gain: 0.22, decay: 0.6, partials: [1, 2.32, 4.25] })); });
    return ev;
  }

  function prop() {
    // プロペラ機: うなるような「ブーン」。羽根が空気を切る細かいゆれ
    return [
      tone(0, 3.4, [[0, 95], [3.4, 112]], { wave: 'sawtooth', gain: 0.14, lp: 900, attack: 0.8, release: 0.6, am: { rate: 32, depth: 0.5 } }),
      noise(0, 3.4, 'bandpass', 600, { q: 0.7, gain: 0.15, attack: 0.8, release: 0.6, am: { rate: 32, depth: 0.5 } })
    ];
  }

  function boat() {
    // 小さな船: 「ポンポンポン」というエンジンと、短い汽笛「ボッ」を2回
    return [
      tone(0, 3.4, flat(70, 3.4), { wave: 'square', gain: 0.1, lp: 450, attack: 0.2, release: 0.3, am: { rate: 4.5, depth: 1 } }),
      noise(0, 3.4, 'lowpass', 400, { gain: 0.1, attack: 0.3, release: 0.4, am: { rate: 0.4, depth: 0.6 } }),
      tone(1.4, 0.4, flat(175, 0.4), { wave: 'sawtooth', gain: 0.14, lp: 900, attack: 0.03, release: 0.08, chord: [1, 1.5] }),
      tone(2.0, 0.4, flat(175, 0.4), { wave: 'sawtooth', gain: 0.14, lp: 900, attack: 0.03, release: 0.08, chord: [1, 1.5] })
    ];
  }

  function vacuum() {
    // 太いホースで吸い上げるポンプの「ブォーン」。低いうなりに、吸いこむ空気の音が重なる
    return [
      tone(0, 3.2, [[0, 70], [0.6, 95], [3.2, 95]], { wave: 'sawtooth', gain: 0.14, lp: 500, attack: 0.5, release: 0.4, am: { rate: 9, depth: 0.3 } }),
      noise(0.3, 2.9, 'bandpass', 900, { f2: 1300, q: 0.9, gain: 0.32, attack: 0.6, release: 0.5, am: { rate: 2.2, depth: 0.4 } })
    ];
  }

  function melody() {
    // 移動販売の車が来たことを知らせる、明るい短い曲（ド・ミ・ソ・ド・ソ・ミ・ド）
    var notes = [523, 659, 784, 1047, 784, 659, 523], ev = [];
    for (var i = 0; i < notes.length; i++) {
      ev.push(tone(i * 0.32, 0.3, flat(notes[i], 0.3), { wave: 'triangle', gain: 0.16, attack: 0.01, release: 0.12 }));
      ev.push(bell(i * 0.32, notes[i], { gain: 0.05, decay: 0.3 }));
    }
    return ev;
  }

  /* 音の種類（vehicles.js の sound）ごとの楽譜 */
  var RECIPES = {
    ambulance: ambulance(), fire: firetruck(), police: police(),
    carHorn: car(), backup: truck(), bell: bicycle(),
    bus: bus(), packer: packer(), sweeper: sweeper(), sprinkler: sprinkler(), snow: snow(),
    airHorn: airHorn(), bike: bike(), diesel: diesel(), mixer: mixer(), forklift: forklift(), tractor: tractor(),
    train: train(), shinkansen: shinkansen(), tram: tram(), steam: steam(),
    dieselLoco: dieselLoco(), eloco: eloco(), monorail: monorail(), cable: cable(),
    jet: airplane(), prop: prop(), heli: helicopter(), shipHorn: ship(), boat: boat(),
    vacuum: vacuum(), melody: melody()
  };

  function eventEnd(e) { return e.k === 'bell' ? e.t + e.decay : e.t + e.dur; }

  function duration(id) {
    var ev = RECIPES[id];
    if (!ev) return 0;
    var end = 0;
    for (var i = 0; i < ev.length; i++) end = Math.max(end, eventEnd(ev[i]));
    return end;
  }

  /* 音に出てくる周波数（テストで、耳に聞こえる範囲に収まっているかを見る） */
  function frequencies(e) {
    if (e.k === 'bell') return e.partials.map(function (p) { return e.f * p; });
    if (e.k === 'noise') return [e.f, e.f2];
    var out = [];
    e.path.forEach(function (pt) { e.chord.forEach(function (c) { out.push(pt[1] * c); }); });
    return out;
  }

  /* ---- ここから下はブラウザでだけ動く ---- */
  var ctx = null, master = null, noiseBuf = null, current = null;

  function audioContext() {
    if (ctx) return ctx;
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    var comp = ctx.createDynamicsCompressor();
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(comp);
    comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function envelope(param, t0, e) {
    var end = t0 + e.dur, a = Math.min(e.attack, e.dur / 2), r = Math.min(e.release, e.dur / 2);
    param.setValueAtTime(0, t0);
    param.linearRampToValueAtTime(e.gain, t0 + a);
    param.setValueAtTime(e.gain, end - r);
    param.linearRampToValueAtTime(0, end);
  }

  function withAm(node, e, t0, sources) {
    if (!e.am) return node;
    var amp = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
    amp.gain.value = 1 - e.am.depth / 2;
    lfo.frequency.value = e.am.rate;
    depth.gain.value = e.am.depth / 2;
    lfo.connect(depth);
    depth.connect(amp.gain);
    lfo.start(t0);
    lfo.stop(t0 + e.dur + 0.05);
    sources.push(lfo);
    node.connect(amp);
    return amp;
  }

  function schedule(e, t0, bus, sources) {
    if (e.k === 'bell') {
      e.partials.forEach(function (p, i) {
        var o = ctx.createOscillator(), g = ctx.createGain(), d = e.decay / (1 + i * 0.5);
        o.frequency.value = e.f * p;
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(e.gain / Math.pow(i + 1, 0.7), t0 + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
        o.connect(g);
        g.connect(bus);
        o.start(t0);
        o.stop(t0 + d + 0.02);
        sources.push(o);
      });
      return;
    }
    var env = ctx.createGain();
    envelope(env.gain, t0, e);
    var out = withAm(env, e, t0, sources);
    out.connect(bus);
    if (e.k === 'noise') {
      var src = ctx.createBufferSource(), f = ctx.createBiquadFilter();
      src.buffer = noiseBuf;
      src.loop = true;
      f.type = e.filter;
      f.Q.value = e.q;
      f.frequency.setValueAtTime(e.f, t0);
      if (e.f2 !== e.f) f.frequency.linearRampToValueAtTime(e.f2, t0 + e.dur);
      src.connect(f);
      f.connect(env);
      src.start(t0);
      src.stop(t0 + e.dur + 0.02);
      sources.push(src);
      return;
    }
    var dest = env;
    if (e.lp) {
      var lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = e.lp;
      lp.connect(env);
      dest = lp;
    }
    e.chord.forEach(function (c) {
      var o = ctx.createOscillator();
      o.type = e.wave;
      o.frequency.setValueAtTime(e.path[0][1] * c, t0);
      for (var i = 1; i < e.path.length; i++) o.frequency.linearRampToValueAtTime(e.path[i][1] * c, t0 + e.path[i][0]);
      o.connect(dest);
      o.start(t0);
      o.stop(t0 + e.dur + 0.02);
      sources.push(o);
    });
  }

  function stop() {
    if (!current) return;
    var c = current;
    current = null;
    clearTimeout(c.timer);
    try {
      c.bus.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      setTimeout(function () { c.sources.forEach(function (s) { try { s.stop(); } catch (err) {} }); c.bus.disconnect(); }, 120);
    } catch (err) {}
    if (c.onend) c.onend();
  }

  /* 音の種類 id の音を鳴らす。鳴っている音は止める。onend は鳴り終わり・止めたときに1回呼ぶ。
     鳴らせない環境では false を返す */
  function play(id, onend) {
    stop();
    var ev = RECIPES[id];
    if (!ev || !audioContext()) return false;
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
    var bus = ctx.createGain(), sources = [], t0 = ctx.currentTime + 0.05;
    bus.connect(master);
    ev.forEach(function (e) { schedule(e, t0 + e.t, bus, sources); });
    var me = { bus: bus, sources: sources, onend: onend || null, id: id };
    me.timer = setTimeout(function () {
      if (current !== me) return;
      current = null;
      bus.disconnect();
      if (me.onend) me.onend();
    }, (duration(id) + 0.15) * 1000);
    current = me;
    return true;
  }

  function playing() { return current ? current.id : null; }

  var api = { RECIPES: RECIPES, duration: duration, frequencies: frequencies, play: play, stop: stop, playing: playing };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KikiSounds = api;
})(typeof window !== 'undefined' ? window : this);
