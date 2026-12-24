// ネオンワタリ: 効果音と BGM。Web Audio の発振器で合成する（音の素材ファイルは使わない）。
// BGM はステージごとに和音の進みとテンポを変えた短いループを、先読みで少しずつ予約して鳴らす。
// Why not <audio> で音源を鳴らす: 音源ファイルが要り、短い効果音を重ねると iPhone で遅れる。
(function () {
  'use strict';

  let ac = null;
  let master = null;
  let bgmBus = null;
  let muted = false;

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
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ac.destination);
    bgmBus = ac.createGain();
    bgmBus.gain.value = 0.32;
    bgmBus.connect(master);
    return true;
  }

  function setMuted(m) {
    muted = !!m;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.5, ac.currentTime, 0.02);
  }

  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);

  function tone(t, freq, dur, type, vol, slide, dest) {
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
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
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest || master);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  const SFX = {
    jump: (t) => tone(t, 520, 0.12, 'sine', 0.18, 880),
    swing: (t) => noise(t, 0.09, 0.22, 2400, 700),
    swing3: (t) => { noise(t, 0.16, 0.3, 3200, 500); tone(t, 300, 0.14, 'triangle', 0.12, 140); },
    hit: (t) => { tone(t, 220, 0.08, 'square', 0.12, 110); noise(t, 0.06, 0.2, 1800, 600); },
    kill: (t) => { tone(t, 660, 0.09, 'triangle', 0.16, 990); tone(t + 0.07, 990, 0.12, 'triangle', 0.14, 1320); },
    hurt: (t) => { tone(t, 330, 0.22, 'sawtooth', 0.14, 120); },
    note: (t) => { tone(t, 1175, 0.08, 'sine', 0.12); tone(t + 0.06, 1568, 0.12, 'sine', 0.12); },
    heart: (t) => [784, 988, 1175].forEach((f, i) => tone(t + i * 0.07, f, 0.14, 'triangle', 0.14)),
    dash: (t) => noise(t, 0.18, 0.2, 600, 3000),
    skill: (t) => { [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.05, f, 0.3, 'sawtooth', 0.07)); noise(t, 0.4, 0.15, 400, 4000); },
    ring: (t) => tone(t, 180, 0.25, 'sine', 0.12, 360),
    cancel: (t) => tone(t, 1400, 0.1, 'square', 0.08, 700),
    fall: (t) => tone(t, 600, 0.4, 'triangle', 0.14, 120),
    talk: (t) => tone(t, 880, 0.04, 'sine', 0.06),
    boss: (t) => { noise(t, 0.8, 0.3, 200, 1600); tone(t, 90, 0.8, 'sawtooth', 0.16, 60); },
    clear: (t) => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(t + i * 0.09, f, 0.28, 'triangle', 0.15)),
    over: (t) => [440, 392, 330, 262].forEach((f, i) => tone(t + i * 0.16, f, 0.3, 'triangle', 0.14)),
  };

  function play(name) {
    if (muted || !ensure() || !SFX[name]) return;
    try { SFX[name](ac.currentTime + 0.005); } catch (e) { /* 鳴らせなくても遊べる */ }
  }

  // ---------- BGM ----------
  // 曲: 和音（根音の MIDI 番号と、その上に積む音）を 1 小節ずつ、メロディは 8 分音符の並び（null は休み）
  const SONGS = [
    { bpm: 112, chords: [[57, [0, 3, 7]], [53, [0, 4, 7]], [48, [0, 4, 7]], [55, [0, 4, 7]]],
      mel: [69, null, 72, 71, 69, null, 64, null, 65, null, 69, 67, 65, 64, 62, null, 64, null, 67, 69, 72, null, 71, 69, 67, null, 71, null, 69, null, null, null] },
    { bpm: 128, chords: [[50, [0, 3, 7, 10]], [55, [0, 4, 7, 10]], [48, [0, 4, 7, 11]], [57, [0, 3, 7, 10]]],
      mel: [74, 74, null, 72, null, 69, 72, null, 74, null, 77, 76, 74, null, 72, null, 72, 72, null, 71, null, 67, 69, null, 72, 71, 69, null, 64, null, null, null] },
    { bpm: 100, chords: [[52, [0, 3, 7]], [48, [0, 4, 7]], [55, [0, 4, 7]], [50, [0, 3, 7]]],
      mel: [64, null, 67, null, 71, null, 69, 67, 64, null, null, 62, 60, null, 62, null, 64, null, 67, null, 72, null, 71, 69, 67, null, 69, null, 71, null, null, null] },
    { bpm: 140, chords: [[45, [0, 3, 7]], [45, [0, 3, 7]], [41, [0, 4, 7]], [43, [0, 4, 7]]],
      mel: [69, 72, 76, 72, 69, 72, 76, 79, 77, 76, 74, 72, 74, 76, 72, null, 69, 72, 76, 72, 69, 72, 76, 81, 79, 77, 76, 74, 76, null, null, null] },
  ];
  let song = -1;
  let timer = 0;
  let nextAt = 0;
  let step = 0;

  function schedule() {
    if (song < 0 || !ac) return;
    const s = SONGS[song];
    const eighth = 30 / s.bpm;
    while (nextAt < ac.currentTime + 0.25) {
      const t = nextAt;
      const bar = Math.floor(step / 8) % s.chords.length;
      const [root, ivs] = s.chords[bar];
      const inBar = step % 8;
      if (inBar === 0) ivs.forEach((iv) => tone(t, hz(root + 12 + iv), eighth * 7.6, 'triangle', 0.05, 0, bgmBus));
      if (inBar % 2 === 0) tone(t, hz(root - 12 + (inBar === 6 ? 7 : 0)), eighth * 1.7, 'sawtooth', 0.07, 0, bgmBus);
      if (inBar % 4 === 0) tone(t, 120, 0.12, 'sine', 0.22, 45, bgmBus);
      if (inBar % 4 === 2) noise(t, 0.08, 0.12, 3000, 6000, bgmBus);
      else noise(t, 0.03, 0.05, 8000, 9000, bgmBus);
      const n = s.mel[step % s.mel.length];
      if (n != null) tone(t, hz(n), eighth * 0.9, 'square', 0.035, 0, bgmBus);
      nextAt += eighth;
      step++;
    }
  }

  function bgm(i) {
    if (i === song) return;
    song = i;
    clearInterval(timer);
    timer = 0;
    if (i < 0 || muted || !ensure()) return;
    step = 0;
    nextAt = ac.currentTime + 0.1;
    timer = setInterval(schedule, 90);
    schedule();
  }

  function refreshBgm() {
    const i = song;
    song = -2;
    bgm(i);
  }

  window.Neon = window.Neon || {};
  window.Neon.Audio = {
    unlock: ensure,
    play,
    bgm,
    stop: () => bgm(-1),
    setMuted(m) {
      setMuted(m);
      if (m) { clearInterval(timer); timer = 0; } else refreshBgm();
    },
  };
})();
