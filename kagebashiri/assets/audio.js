// 影走り: 効果音と BGM。音声ファイルを持たず、Web Audio の発振器で鳴らす。
// 音声ファイルを同梱しないのは、容量とライセンスの確認を増やさないため。
(function () {
  'use strict';
  let ac = null;
  let master = null;
  let musicBus = null;
  let muted = false;
  let track = null;
  let step = 0;
  let nextTime = 0;
  let timer = 0;

  function init() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    if (!ac) {
      ac = new Ctx();
      master = ac.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ac.destination);
      musicBus = ac.createGain();
      musicBus.gain.value = 0.32;
      musicBus.connect(master);
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return true;
  }

  function tone(freq, dur, type = 'square', vol = 0.15, slideTo = 0, delay = 0, bus = master) {
    if (!ac) return;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, vol = 0.2, freq = 1200, type = 'bandpass', delay = 0) {
    if (!ac) return;
    const t = ac.currentTime + delay;
    const len = Math.max(1, Math.floor(ac.sampleRate * dur));
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource();
    src.buffer = buf;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t);
  }

  // 都節音階（ミ・ファ・ラ・シ・ド）で和の響きにする。0 = E4
  const E4 = 329.63;
  const hz = (semi) => E4 * Math.pow(2, semi / 12);
  const seq = (notes, gap, type, vol) => notes.forEach((n, i) => tone(hz(n), gap * 1.6, type, vol, 0, i * gap));

  const SFX = {
    jump: () => tone(330, 0.12, 'square', 0.09, 620),
    wall: () => { tone(260, 0.1, 'square', 0.09, 700); noise(0.05, 0.08, 2000); },
    slash: () => { noise(0.12, 0.22, 3200); tone(900, 0.08, 'sawtooth', 0.05, 300); },
    throw: () => tone(1100, 0.07, 'square', 0.06, 1500),
    coin: () => { tone(988, 0.06, 'square', 0.08); tone(1319, 0.22, 'square', 0.08, 0, 0.06); },
    stomp: () => tone(260, 0.14, 'square', 0.12, 70),
    kill: () => noise(0.22, 0.25, 900, 'lowpass'),
    hurt: () => tone(320, 0.3, 'sawtooth', 0.12, 90),
    break: () => noise(0.18, 0.28, 500),
    bump: () => tone(140, 0.08, 'triangle', 0.2, 90),
    item: () => seq([0, 5, 7, 12], 0.06, 'square', 0.07),
    heal: () => seq([5, 8, 12, 17], 0.07, 'triangle', 0.18),
    oneup: () => seq([7, 12, 13, 17, 19, 24], 0.07, 'square', 0.07),
    lantern: () => { tone(hz(12), 0.3, 'triangle', 0.2); tone(hz(17), 0.5, 'triangle', 0.16, 0, 0.12); },
    empty: () => tone(200, 0.05, 'triangle', 0.15),
    clink: () => tone(1800, 0.06, 'square', 0.05, 2400),
    bosshit: () => { tone(180, 0.16, 'square', 0.14, 60); noise(0.1, 0.2, 1500); },
    die: () => seq([12, 8, 7, 5, 1, 0], 0.11, 'square', 0.08),
    clear: () => seq([0, 1, 5, 7, 8, 12, 8, 12, 17], 0.09, 'square', 0.08),
    boom: () => { noise(0.6, 0.35, 300, 'lowpass'); tone(90, 0.6, 'sawtooth', 0.12, 40); },
  };

  // 8 分音符ごとの譜面。null は休符、数値は E4 からの半音
  const TRACKS = {
    stage: {
      bpm: 132,
      lead: [7, null, 8, 12, 8, 7, 5, null, 7, null, 5, 1, 0, null, null, null,
        5, null, 7, 8, 12, null, 13, 12, 8, 7, 8, null, 7, null, null, null],
      bass: [-24, null, -24, -17, -24, null, -24, -17, -19, null, -19, -16, -24, null, -17, null,
        -24, null, -24, -17, -24, null, -24, -17, -19, null, -19, -16, -17, null, -24, null],
    },
    boss: {
      bpm: 168,
      lead: [12, 13, 12, 8, 7, 8, 7, 5, 1, 5, 1, 0, 1, null, 0, null,
        12, 13, 17, 13, 12, 8, 12, 13, 8, 7, 5, 7, 8, null, 12, null],
      bass: [-24, -24, -12, -24, -24, -24, -12, -24, -23, -23, -11, -23, -23, -23, -11, -23,
        -24, -24, -12, -24, -24, -24, -12, -24, -19, -19, -7, -19, -17, -17, -5, -17],
    },
    // 二の面（山寺）: ゆっくりした都節の旋律
    temple: {
      bpm: 112,
      lead: [0, null, null, 1, 5, null, 1, null, 0, null, -4, null, -5, null, null, null,
        7, null, 8, null, 7, 5, 1, null, 0, null, 1, null, 0, null, null, null],
      bass: [-24, null, null, null, -17, null, null, null, -19, null, null, null, -24, null, -17, null,
        -20, null, null, null, -19, null, null, null, -24, null, -23, null, -24, null, null, null],
    },
    // 三の面（港）: 波に揺られるような速い刻み
    port: {
      bpm: 144,
      lead: [12, null, 13, 12, 8, null, 7, 8, 12, null, 17, null, 13, 12, 8, null,
        7, 8, 7, 5, 1, null, 5, 7, 8, null, 7, null, 5, null, null, null],
      bass: [-24, -12, -24, -12, -19, -7, -19, -7, -20, -8, -20, -8, -19, -7, -17, -5,
        -24, -12, -24, -12, -19, -7, -19, -7, -23, -11, -23, -11, -24, -12, -24, null],
    },
  };

  function schedule() {
    if (!ac || !track) return;
    const t8 = 60 / track.bpm / 2;
    // タブが裏に回るとタイマーが間引かれる。遅れた分をまとめて鳴らさず、今から刻み直す
    if (nextTime < ac.currentTime - 0.2) nextTime = ac.currentTime + 0.02;
    while (nextTime < ac.currentTime + 0.15) {
      const i = step % track.lead.length;
      const delay = Math.max(0, nextTime - ac.currentTime);
      const l = track.lead[i];
      const b = track.bass[i];
      if (l !== null) tone(hz(l), t8 * 0.9, 'square', 0.05, 0, delay, musicBus);
      if (b !== null) tone(hz(b), t8 * 0.8, 'triangle', 0.16, 0, delay, musicBus);
      nextTime += t8;
      step++;
    }
  }

  function music(name) {
    stopMusic();
    if (!ac || !TRACKS[name]) return;
    track = TRACKS[name];
    step = 0;
    nextTime = ac.currentTime + 0.05;
    timer = setInterval(schedule, 40);
    schedule();
  }

  function stopMusic() {
    clearInterval(timer);
    timer = 0;
    track = null;
  }

  function setMuted(v) {
    muted = !!v;
    if (master) master.gain.setValueAtTime(muted ? 0 : 0.5, ac.currentTime);
  }

  window.Kage = window.Kage || {};
  window.Kage.Audio = {
    init,
    sfx(name) { if (!muted && SFX[name]) SFX[name](); },
    music,
    stopMusic,
    setMuted,
    get muted() { return muted; },
    suspend() { if (ac && ac.state === 'running') ac.suspend().catch(() => {}); },
    resume() { if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); },
  };
})();
