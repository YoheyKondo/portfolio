// ヨルカケ: 効果音と BGM。影走り（../kagebashiri/assets/audio.js）と同じ鳴らし方で、音階と譜面を替えた。音声ファイルを持たず、Web Audio の発振器で鳴らす。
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

  // ニ短調の明るめの旋律で、夜の夢の中のような響きにする。0 = A4
  const A4 = 440;
  const hz = (semi) => A4 * Math.pow(2, semi / 12);
  const seq = (notes, gap, type, vol) => notes.forEach((n, i) => tone(hz(n), gap * 1.6, type, vol, 0, i * gap));

  const SFX = {
    jump: () => tone(392, 0.12, 'square', 0.08, 700),
    jump2: () => tone(587, 0.12, 'square', 0.08, 1047),
    swing: () => { noise(0.08, 0.16, 3400); tone(820, 0.06, 'triangle', 0.08, 420); },
    fin: () => { noise(0.2, 0.26, 2200); tone(520, 0.18, 'sawtooth', 0.07, 160); },
    hit: () => { tone(220, 0.08, 'square', 0.1, 110); noise(0.06, 0.18, 1600); },
    kill: () => { noise(0.18, 0.2, 900, 'lowpass'); seq([12, 17], 0.05, 'square', 0.05); },
    chain: () => { for (let i = 0; i < 4; i++) tone(1400 + i * 120, 0.04, 'square', 0.04, 0, i * 0.03); noise(0.16, 0.18, 4000); },
    step: () => { noise(0.12, 0.22, 2600, 'highpass'); tone(300, 0.12, 'sawtooth', 0.06, 900); },
    shot: () => seq([12, 19], 0.04, 'triangle', 0.14),
    leap: () => tone(330, 0.2, 'triangle', 0.16, 990),
    special: () => { seq([0, 3, 7, 12, 15, 19], 0.05, 'square', 0.07); noise(0.4, 0.2, 800, 'lowpass'); },
    swap: () => seq([7, 12], 0.05, 'square', 0.07),
    hurt: () => tone(330, 0.26, 'sawtooth', 0.11, 110),
    shard: () => { tone(1319, 0.05, 'square', 0.06); tone(1760, 0.16, 'square', 0.06, 0, 0.05); },
    heal: () => seq([0, 4, 7, 12], 0.07, 'triangle', 0.18),
    lamp: () => { tone(hz(12), 0.3, 'triangle', 0.2); tone(hz(19), 0.5, 'triangle', 0.16, 0, 0.12); },
    down: () => seq([7, 3, 0, -5], 0.12, 'square', 0.07),
    clear: () => seq([0, 3, 7, 10, 12, 15, 19, 24], 0.08, 'square', 0.07),
    boss: () => { tone(110, 0.5, 'sawtooth', 0.12, 55); noise(0.4, 0.2, 400, 'lowpass'); },
    shadow: () => { noise(0.14, 0.16, 1200); tone(180, 0.12, 'square', 0.08, 90); },
  };

  // 8 分音符ごとの譜面。null は休符、数値は A4 からの半音
  const TRACKS = {
    town: {
      bpm: 128,
      lead: [0, null, 3, 7, 5, 3, 2, null, 0, null, 2, 3, 5, null, null, null,
        7, null, 10, 12, 10, 7, 5, null, 3, 5, 3, 2, 0, null, null, null],
      bass: [-24, null, -12, null, -17, null, -12, null, -19, null, -7, null, -21, null, -9, null,
        -24, null, -12, null, -17, null, -12, null, -19, null, -7, null, -24, null, -12, null],
    },
    forest: {
      bpm: 112,
      lead: [12, null, 10, null, 7, null, 10, 12, 15, null, 12, null, 10, null, null, null,
        7, null, 8, null, 10, null, 7, 5, 3, null, 5, null, 7, null, null, null],
      bass: [-21, null, null, -9, -16, null, null, -9, -19, null, null, -7, -14, null, -7, null,
        -16, null, null, -4, -19, null, null, -7, -24, null, null, -12, -17, null, -5, null],
    },
    tower: {
      bpm: 140,
      lead: [0, 3, 7, 3, 8, 7, 3, null, 2, 5, 8, 5, 7, null, null, null,
        0, 3, 7, 12, 11, 7, 8, 7, 5, 3, 2, 3, 0, null, null, null],
      bass: [-24, -24, -12, -24, -20, -20, -8, -20, -22, -22, -10, -22, -17, -17, -5, -17,
        -24, -24, -12, -24, -20, -20, -8, -20, -17, -17, -5, -17, -24, null, -12, null],
    },
    boss: {
      bpm: 168,
      lead: [12, 15, 12, 10, 8, 10, 8, 7, 3, 7, 3, 0, 2, null, 3, null,
        12, 15, 19, 15, 17, 15, 12, 15, 10, 8, 7, 8, 7, null, 12, null],
      bass: [-24, -24, -12, -24, -24, -24, -12, -24, -20, -20, -8, -20, -22, -22, -10, -22,
        -24, -24, -12, -24, -17, -17, -5, -17, -19, -19, -7, -19, -24, -24, -12, -24],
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

  window.Yoru = window.Yoru || {};
  window.Yoru.Audio = {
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
