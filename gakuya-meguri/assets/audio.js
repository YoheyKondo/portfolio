// ガクヤメグリ: 効果音と BGM。ヨルカケ（../yoru-kake/assets/audio.js）と同じ鳴らし方で、音色と譜面を替えた。音声ファイルを持たず、Web Audio の発振器で鳴らす。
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

  // 古い劇場の、少し怪しくて明るい響き（ト短調寄り）。0 = A4
  const A4 = 440;
  const hz = (semi) => A4 * Math.pow(2, semi / 12);
  const seq = (notes, gap, type, vol) => notes.forEach((n, i) => tone(hz(n), gap * 1.6, type, vol, 0, i * gap));

  const SFX = {
    jump: () => tone(392, 0.12, 'square', 0.08, 700),
    jump2: () => { tone(587, 0.1, 'square', 0.07, 1175); tone(1568, 0.08, 'triangle', 0.05, 0, 0.05); },
    swing: () => { noise(0.07, 0.15, 3200); tone(760, 0.06, 'triangle', 0.08, 400); },
    fin: () => { noise(0.18, 0.24, 2000); tone(480, 0.16, 'sawtooth', 0.07, 160); },
    hit: () => { tone(220, 0.08, 'square', 0.1, 110); noise(0.06, 0.18, 1600); },
    kill: () => { noise(0.18, 0.2, 900, 'lowpass'); seq([10, 15], 0.05, 'square', 0.05); },
    star: () => { seq([12, 16, 19, 24], 0.04, 'triangle', 0.12); noise(0.2, 0.1, 5000, 'highpass'); },
    dash: () => { noise(0.22, 0.24, 1800); tone(200, 0.2, 'sawtooth', 0.07, 600); },
    burst: () => { tone(hz(7), 0.45, 'sine', 0.2, hz(19)); tone(hz(12), 0.45, 'triangle', 0.1, 0, 0.05); },
    break: () => { noise(0.35, 0.3, 500, 'lowpass'); tone(90, 0.3, 'square', 0.1, 45); },
    dispel: () => { seq([3, 7, 10, 15], 0.05, 'sine', 0.12); noise(0.3, 0.08, 3000); },
    door: () => { tone(160, 0.12, 'square', 0.06, 120); noise(0.12, 0.08, 700, 'lowpass', 0.05); },
    locked: () => { tone(140, 0.08, 'square', 0.08); tone(120, 0.1, 'square', 0.08, 0, 0.1); },
    item: () => seq([7, 12, 16], 0.06, 'square', 0.06),
    shard: () => { seq([0, 4, 7, 12, 16, 19], 0.06, 'triangle', 0.14); },
    heal: () => seq([0, 4, 7, 12], 0.07, 'triangle', 0.18),
    save: () => { tone(hz(12), 0.3, 'triangle', 0.18); tone(hz(19), 0.5, 'triangle', 0.14, 0, 0.12); },
    swap: () => seq([7, 12], 0.05, 'square', 0.07),
    hurt: () => tone(330, 0.26, 'sawtooth', 0.11, 110),
    down: () => seq([7, 3, 0, -5], 0.12, 'square', 0.07),
    talk: () => tone(880, 0.03, 'square', 0.03),
    gate: () => { tone(110, 0.25, 'square', 0.06, 160); noise(0.25, 0.1, 900, 'lowpass'); },
    boss: () => { tone(110, 0.5, 'sawtooth', 0.12, 55); noise(0.4, 0.2, 400, 'lowpass'); },
    note: () => tone(1046, 0.08, 'triangle', 0.06, 784),
    clear: () => seq([0, 3, 7, 10, 12, 15, 19, 24], 0.08, 'square', 0.07),
  };

  // 8 分音符ごとの譜面。null は休符、数値は A4 からの半音
  const TRACKS = {
    lobby: {
      bpm: 104,
      lead: [10, null, 13, null, 17, 15, 13, null, 10, null, 8, 10, 13, null, null, null,
        5, null, 8, null, 10, 13, 12, 10, 8, null, 5, null, 3, null, null, null],
      bass: [-14, null, -2, null, -9, null, -2, null, -16, null, -4, null, -11, null, -4, null,
        -19, null, -7, null, -14, null, -7, null, -16, null, -4, null, -14, null, -2, null],
    },
    hall: {
      bpm: 124,
      lead: [10, 13, 17, null, 15, 13, 10, null, 8, 10, 13, null, 12, null, null, null,
        10, 13, 17, 22, 20, 17, 15, 13, 12, 10, 8, 10, 5, null, null, null],
      bass: [-14, null, -14, -2, -16, null, -16, -4, -18, null, -18, -6, -19, null, -7, null,
        -14, null, -14, -2, -16, null, -16, -4, -19, null, -19, -7, -14, null, -2, null],
    },
    storage: {
      bpm: 116,
      lead: [5, null, 8, 10, null, 8, 5, null, 3, null, 5, 8, null, 5, 3, null,
        1, null, 3, 5, null, 8, 10, null, 8, 5, 3, 1, 3, null, null, null],
      bass: [-19, null, null, -7, -19, null, null, -7, -21, null, null, -9, -21, null, -9, null,
        -23, null, null, -11, -23, null, null, -11, -19, null, -7, null, -19, null, -7, null],
    },
    naraku: {
      bpm: 96,
      lead: [null, 1, null, 5, null, 4, null, 1, null, -2, null, 1, 4, null, null, null,
        null, 1, null, 5, null, 8, null, 7, 5, null, 4, null, 1, null, null, null],
      bass: [-23, null, -23, null, -11, null, -23, null, -24, null, -24, null, -12, null, -24, null,
        -23, null, -23, null, -11, null, -23, null, -19, null, -20, null, -23, null, -11, null],
    },
    boss: {
      bpm: 164,
      lead: [10, 13, 10, 8, 6, 8, 6, 5, 1, 5, 1, -2, 0, null, 1, null,
        10, 13, 17, 13, 15, 13, 10, 13, 8, 6, 5, 6, 5, null, 10, null],
      bass: [-26, -26, -14, -26, -26, -26, -14, -26, -22, -22, -10, -22, -24, -24, -12, -24,
        -26, -26, -14, -26, -19, -19, -7, -19, -21, -21, -9, -21, -26, -26, -14, -26],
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

  (window.Gakuya = window.Gakuya || {}).Audio = {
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
