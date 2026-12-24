// ユビマイ: 効果音と BGM。音声ファイルを持たず、Web Audio の発振器と雑音で鳴らす（ヨルカケと同じ鳴らし方で、音色と譜面を替えた）。
// Why not 音声ファイルを同梱する: 容量とライセンスの確認が増える。
(function () {
  'use strict';
  let ac = null;
  let master = null;
  let musicBus = null;
  let muted = false;
  let playing = false;
  let step = 0;
  let nextTime = 0;
  let timer = 0;
  let noiseBuf = null;

  function init() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return false;
    if (!ac) {
      ac = new Ctx();
      master = ac.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ac.destination);
      musicBus = ac.createGain();
      musicBus.gain.value = 0.26;
      musicBus.connect(master);
      const len = ac.sampleRate;
      noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    return true;
  }

  function tone(freq, dur, type, vol, slideTo, delay, bus, at) {
    if (!ac) return;
    const t = (at || ac.currentTime) + (delay || 0);
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.15, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus || master);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  function noise(dur, vol, freq, type, delay, bus, at, q) {
    if (!ac) return;
    const t = (at || ac.currentTime) + (delay || 0);
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = type || 'bandpass';
    f.frequency.value = freq || 1200;
    if (q) f.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(vol || 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(bus || master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.03);
  }

  const SFX = {
    tap() { tone(880, 0.05, 'triangle', 0.08); },
    swing() { noise(0.12, 0.16, 2400, 'highpass'); tone(520, 0.1, 'sine', 0.05, 1200); },
    hit() { noise(0.08, 0.3, 900, 'bandpass', 0, null, 0, 0.8); tone(180, 0.09, 'square', 0.1, 70); },
    crit() { noise(0.14, 0.34, 700); tone(1320, 0.18, 'triangle', 0.12, 660); tone(220, 0.16, 'square', 0.12, 60); },
    kill() { noise(0.25, 0.22, 3000, 'highpass'); tone(660, 0.12, 'triangle', 0.1, 1320); tone(990, 0.14, 'triangle', 0.08, 1980, 0.05); },
    dash() { noise(0.18, 0.2, 1600, 'bandpass', 0, null, 0, 0.6); tone(300, 0.16, 'sine', 0.06, 900); },
    jump() { tone(420, 0.14, 'sine', 0.1, 840); },
    land() { noise(0.08, 0.12, 300, 'lowpass'); },
    dodge() { noise(0.16, 0.14, 4000, 'highpass'); },
    perfect() { tone(1568, 0.5, 'sine', 0.12, 1568); tone(2093, 0.5, 'sine', 0.08, 2093, 0.06); noise(0.4, 0.08, 6000, 'highpass'); },
    hurt() { tone(260, 0.22, 'sawtooth', 0.12, 90); noise(0.12, 0.18, 500); },
    skill() { tone(523, 0.12, 'triangle', 0.12); tone(659, 0.12, 'triangle', 0.12, 0, 0.08); tone(784, 0.12, 'triangle', 0.12, 0, 0.16); tone(1046, 0.4, 'triangle', 0.14, 0, 0.24); noise(0.6, 0.12, 5000, 'highpass', 0.2); },
    boom() { noise(0.5, 0.36, 160, 'lowpass'); tone(90, 0.4, 'sine', 0.2, 40); },
    warn() { tone(740, 0.08, 'square', 0.06); tone(740, 0.08, 'square', 0.06, 0, 0.12); },
    clear() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, 0, i * 0.07)); },
    lose() { [392, 349, 311, 262].forEach((f, i) => tone(f, 0.4, 'triangle', 0.1, 0, i * 0.16)); },
    pick() { tone(1046, 0.08, 'triangle', 0.08); tone(1568, 0.12, 'triangle', 0.08, 0, 0.05); },
  };

  // BGM: 128 拍/分の 4 つ打ちに、ベースと和音の刻み。16 分音符ずつ先読みして予約する
  const BPM = 128;
  const S16 = 60 / BPM / 4;
  const BASS = [45, 45, 57, 45, 43, 43, 55, 43, 41, 41, 53, 41, 43, 43, 55, 47];
  const CHORD = [[69, 72, 76], [67, 71, 74], [65, 69, 72], [67, 71, 74]];
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function schedule() {
    if (!ac || !playing) return;
    while (nextTime < ac.currentTime + 0.12) {
      const s = step % 64;
      const beat = s % 4;
      const bar = Math.floor(s / 16);
      if (beat === 0) { tone(120, 0.18, 'sine', 0.5, 45, 0, musicBus, nextTime); }
      if (beat === 2) noise(0.05, 0.12, 8000, 'highpass', 0, musicBus, nextTime);
      if (s % 8 === 4) noise(0.12, 0.2, 1800, 'bandpass', 0, musicBus, nextTime, 0.7);
      if (s % 2 === 0) tone(mtof(BASS[(s / 2) % 16]), S16 * 1.6, 'sawtooth', 0.07, 0, 0, musicBus, nextTime);
      if (s % 16 === 0 || s % 16 === 6 || s % 16 === 10) {
        for (const n of CHORD[bar]) tone(mtof(n), S16 * 2.2, 'triangle', 0.035, 0, 0, musicBus, nextTime);
      }
      nextTime += S16;
      step++;
    }
  }

  const api = {
    unlock() { return init(); },
    play(name) { if (!muted && init() && SFX[name]) SFX[name](); },
    music(on) {
      if (on && init()) {
        if (playing) return;
        playing = true;
        step = 0;
        nextTime = ac.currentTime + 0.05;
        clearInterval(timer);
        timer = setInterval(schedule, 30);
      } else {
        playing = false;
        clearInterval(timer);
      }
    },
    setMuted(m) {
      muted = !!m;
      if (master) master.gain.value = muted ? 0 : 0.5;
    },
    get muted() { return muted; },
  };
  window.YM_AUDIO = api;
})();
