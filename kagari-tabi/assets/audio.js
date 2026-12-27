// カガリタビ: 効果音と BGM（ネオンワタリの assets/audio.js と同じ鳴らし方で、音色と譜面を替えた）。Web Audio の発振器で合成する（音の素材ファイルは使わない）。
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
    jump: (t) => tone(t, 440, 0.12, 'sine', 0.16, 760),
    punch: (t) => noise(t, 0.07, 0.22, 1800, 500),
    kick: (t) => { noise(t, 0.14, 0.28, 2600, 400); tone(t, 260, 0.12, 'triangle', 0.12, 120); },
    hit: (t) => { tone(t, 200, 0.08, 'square', 0.12, 100); noise(t, 0.06, 0.2, 1500, 500); },
    kill: (t) => { tone(t, 587, 0.09, 'triangle', 0.16, 880); tone(t + 0.07, 880, 0.12, 'triangle', 0.14, 1175); },
    hurt: (t) => tone(t, 300, 0.22, 'sawtooth', 0.14, 110),
    gem: (t) => { tone(t, 1319, 0.07, 'sine', 0.1); tone(t + 0.05, 1760, 0.1, 'sine', 0.1); },
    heart: (t) => [659, 880, 1047].forEach((f, i) => tone(t + i * 0.07, f, 0.14, 'triangle', 0.14)),
    crystal: (t) => [784, 988, 1175, 1568].forEach((f, i) => tone(t + i * 0.08, f, 0.3, 'triangle', 0.13)),
    dash: (t) => noise(t, 0.18, 0.2, 500, 2600),
    evade: (t) => tone(t, 900, 0.12, 'sine', 0.1, 1500),
    skill: (t) => { [494, 622, 740, 988].forEach((f, i) => tone(t + i * 0.05, f, 0.3, 'sawtooth', 0.07)); noise(t, 0.4, 0.14, 300, 3800); },
    orb: (t) => tone(t, 160, 0.25, 'sine', 0.12, 320),
    cancel: (t) => tone(t, 1200, 0.1, 'square', 0.08, 600),
    fall: (t) => tone(t, 520, 0.4, 'triangle', 0.14, 110),
    talk: (t) => tone(t, 784, 0.04, 'sine', 0.06),
    fire: (t) => { noise(t, 0.5, 0.12, 300, 1200); tone(t, 392, 0.3, 'triangle', 0.1, 523); },
    level: (t) => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(t + i * 0.07, f, 0.22, 'square', 0.06)),
    boss: (t) => { noise(t, 0.8, 0.3, 180, 1400); tone(t, 80, 0.8, 'sawtooth', 0.16, 55); },
    clear: (t) => [587, 740, 880, 1175, 1480].forEach((f, i) => tone(t + i * 0.09, f, 0.28, 'triangle', 0.15)),
    over: (t) => [392, 349, 294, 233].forEach((f, i) => tone(t + i * 0.16, f, 0.3, 'triangle', 0.14)),
  };

  function play(name) {
    if (muted || !ensure() || !SFX[name]) return;
    try { SFX[name](ac.currentTime + 0.005); } catch (e) { /* 鳴らせなくても遊べる */ }
  }

  // ---------- BGM ----------
  // 曲: 和音（根音の MIDI 番号と、その上に積む音）を 1 小節ずつ、メロディは 8 分音符の並び（null は休み）
  const SONGS = [
    { bpm: 104, chords: [[50, [0, 4, 7]], [55, [0, 4, 7]], [52, [0, 3, 7]], [57, [0, 4, 7]]],
      mel: [74, null, 76, 78, 81, null, 78, null, 76, null, 74, 71, 74, null, null, null, 74, null, 76, 78, 79, null, 81, 79, 78, null, 76, null, 74, null, null, null] },
    { bpm: 92, chords: [[45, [0, 3, 7]], [41, [0, 4, 7]], [43, [0, 4, 7]], [40, [0, 3, 7]]],
      mel: [69, null, null, 72, 71, null, 69, null, 64, null, null, null, 67, null, 69, null, 72, null, null, 74, 72, null, 71, null, 69, null, null, null, null, null, null, null] },
    { bpm: 118, chords: [[47, [0, 3, 7]], [43, [0, 4, 7]], [50, [0, 4, 7]], [45, [0, 4, 7]]],
      mel: [71, 74, null, 71, 69, null, 67, 69, 71, null, 74, null, 76, 74, 71, null, 69, 71, null, 69, 67, null, 64, 66, 67, null, 69, null, 71, null, null, null] },
    { bpm: 136, chords: [[44, [0, 3, 7]], [44, [0, 3, 7]], [40, [0, 4, 7]], [42, [0, 4, 7]]],
      mel: [68, 71, 75, 71, 68, 71, 75, 80, 78, 76, 75, 73, 75, 76, 71, null, 68, 71, 75, 71, 68, 71, 75, 80, 78, 76, 75, 73, 71, null, null, null] },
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

  window.Kagari = window.Kagari || {};
  window.Kagari.Audio = {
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
