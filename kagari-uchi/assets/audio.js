// カガリウチの効果音と BGM。Web Audio の発振器と雑音で合成する（音の素材ファイルは使わない）。
// 鳴らし方はカガリタビの assets/audio.js と同じで、音色と譜面を替えた。
// Why not <audio> で音源を鳴らす: 音源ファイルが要り、1 打ごとの射撃音を重ねると iPhone で遅れる。
(function () {
  'use strict';

  let ac = null, master = null, bgmBus = null, muted = false;

  function ensure() {
    if (ac) {
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      ac = new AC();
    } catch (e) {
      ac = null;
      return false;
    }
    master = ac.createGain();
    master.gain.value = muted ? 0 : 0.45;
    master.connect(ac.destination);
    bgmBus = ac.createGain();
    bgmBus.gain.value = 0.28;
    bgmBus.connect(master);
    return true;
  }

  function setMuted(m) {
    muted = !!m;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.45, ac.currentTime, 0.02);
  }

  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);

  function tone(t, freq, dur, type, vol, slide, dest) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest || master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  let noiseBuf = null;
  function noise(t, dur, vol, from, to, dest) {
    if (!noiseBuf) {
      noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf;
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest || master);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  const SFX = {
    shotMomiji(t) { noise(t, 0.07, 0.32, 3200, 700); tone(t, 520, 0.05, 'square', 0.05, 180); },
    shotRin(t) { noise(t, 0.12, 0.42, 4200, 500); tone(t, 900, 0.08, 'sawtooth', 0.05, 120); },
    empty(t) { tone(t, 1600, 0.03, 'square', 0.04); },
    miss(t) { tone(t, 180, 0.08, 'square', 0.05, 120); },
    reload(t) { tone(t, 700, 0.04, 'square', 0.05); tone(t + 0.09, 980, 0.05, 'square', 0.05); },
    hit(t) { noise(t, 0.05, 0.12, 1800, 900); },
    kill(t) { noise(t, 0.28, 0.25, 900, 120); tone(t, 660, 0.12, 'triangle', 0.08, 990); },
    crit(t) { tone(t, 1320, 0.1, 'triangle', 0.08); tone(t + 0.05, 1760, 0.14, 'triangle', 0.07); },
    hurt(t) { noise(t, 0.25, 0.4, 500, 80); tone(t, 140, 0.22, 'sawtooth', 0.08, 70); },
    coverHit(t) { noise(t, 0.18, 0.3, 700, 160); },
    mikiri(t) { tone(t, 988, 0.08, 'triangle', 0.09); tone(t + 0.07, 1480, 0.18, 'triangle', 0.08); },
    warn(t) { tone(t, 1250, 0.05, 'square', 0.035); },
    burst(t) { noise(t, 0.5, 0.3, 300, 3000); [0, 4, 7, 12].forEach((n, i) => tone(t + i * 0.05, hz(72 + n), 0.3, 'triangle', 0.06)); },
    wave(t) { tone(t, hz(67), 0.12, 'triangle', 0.07); tone(t + 0.12, hz(74), 0.2, 'triangle', 0.07); },
    clear(t) { [0, 4, 7, 12, 16].forEach((n, i) => tone(t + i * 0.1, hz(67 + n), 0.4, 'triangle', 0.07)); },
    fail(t) { [0, -3, -7].forEach((n, i) => tone(t + i * 0.18, hz(60 + n), 0.5, 'triangle', 0.07)); },
    select(t) { tone(t, 880, 0.05, 'triangle', 0.06); },
  };

  function play(name) {
    if (!ensure() || muted || !SFX[name]) return;
    SFX[name](ac.currentTime + 0.005);
  }

  // BGM: ステージごとの和音の進みを、1 小節ずつ先読みで予約して鳴らす
  const SONGS = [
    { bpm: 96, roots: [57, 53, 55, 52] },
    { bpm: 104, roots: [55, 51, 53, 50] },
    { bpm: 116, roots: [52, 48, 50, 47] },
  ];
  let bgmTimer = 0, bgmNext = 0, bgmBar = 0, song = null;
  function bgmTick() {
    if (!ac || !song) return;
    const beat = 60 / song.bpm;
    while (bgmNext < ac.currentTime + 0.4) {
      const root = song.roots[bgmBar % song.roots.length];
      const t = bgmNext;
      tone(t, hz(root - 12), beat * 3.8, 'triangle', 0.12, 0, bgmBus);
      [0, 7, 12, 15, 12, 7, 3, 7].forEach((n, i) => tone(t + i * beat * 0.5, hz(root + 12 + n), beat * 0.45, 'sine', 0.05, 0, bgmBus));
      noise(t, 0.05, 0.08, 4000, 3000, bgmBus);
      noise(t + beat * 2, 0.05, 0.08, 4000, 3000, bgmBus);
      bgmNext += beat * 4;
      bgmBar++;
    }
  }
  function bgm(stage) {
    stopBgm();
    if (!ensure()) return;
    song = SONGS[(stage - 1) % SONGS.length];
    bgmBar = 0;
    bgmNext = ac.currentTime + 0.1;
    bgmTick();
    bgmTimer = setInterval(bgmTick, 200);
  }
  function stopBgm() {
    clearInterval(bgmTimer);
    bgmTimer = 0;
    song = null;
  }

  window.KUAudio = { ensure, play, setMuted, bgm, stopBgm, get muted() { return muted; } };
})();
