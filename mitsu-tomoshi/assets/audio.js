/* ミツトモシ：効果音と BGM。音声ファイルを持たず、Web Audio の発振器で鳴らす（影走りと同じ作り。曲と音色は別物）。
   音声ファイルを同梱しないのは、容量とライセンスの確認を増やさないため */
(function () {
'use strict';
let ac = null;
let master = null;
let musicBus = null;
let muted = false;
let track = null;
let trackName = '';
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
    musicBus.gain.value = 0.3;
    musicBus.connect(master);
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  return true;
}

function tone(freq, dur, type, vol, slideTo, delay, bus) {
  if (!ac) return;
  const t = ac.currentTime + (delay || 0);
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(vol || 0.12, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(bus || master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur, vol, freq, type, delay) {
  if (!ac) return;
  const t = ac.currentTime + (delay || 0);
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buf;
  const f = ac.createBiquadFilter();
  f.type = type || 'bandpass';
  f.frequency.value = freq || 1200;
  const g = ac.createGain();
  g.gain.setValueAtTime(vol || 0.2, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

// 0 = D4。森の曲は長調の五音音階（レ・ミ・ファ#・ラ・シ）
const D4 = 293.66;
const hz = (semi) => D4 * Math.pow(2, semi / 12);
const seq = (notes, gap, type, vol) => notes.forEach((n, i) => tone(hz(n), gap * 1.6, type, vol, 0, i * gap));

const SFX = {
  swing: () => noise(0.09, 0.16, 3600),
  spin: () => { noise(0.25, 0.2, 2600); tone(500, 0.25, 'sawtooth', 0.05, 1200); },
  punch: () => { noise(0.06, 0.16, 900, 'lowpass'); tone(160, 0.07, 'square', 0.05, 90); },
  dash: () => { noise(0.2, 0.18, 1800, 'highpass'); tone(300, 0.2, 'square', 0.06, 700); },
  bolt: () => tone(880, 0.12, 'triangle', 0.12, 1500),
  hit: () => { tone(220, 0.07, 'square', 0.1, 120); noise(0.05, 0.15, 2400); },
  parry: () => tone(1700, 0.08, 'square', 0.06, 2300),
  down: () => noise(0.2, 0.22, 800, 'lowpass'),
  hurt: () => tone(300, 0.25, 'sawtooth', 0.12, 90),
  fall: () => seq([7, 4, 2, 0], 0.09, 'square', 0.07),
  ready: () => tone(hz(14), 0.12, 'triangle', 0.14),
  heal: () => seq([7, 11, 14, 19], 0.06, 'triangle', 0.16),
  revive: () => seq([2, 7, 11, 14], 0.07, 'triangle', 0.16),
  lvup: () => seq([0, 4, 7, 12, 14, 19], 0.06, 'square', 0.07),
  lit: () => { tone(hz(12), 0.4, 'triangle', 0.18); tone(hz(16), 0.5, 'triangle', 0.14, 0, 0.12); tone(hz(19), 0.7, 'triangle', 0.12, 0, 0.24); },
  chest: () => seq([0, 4, 7, 11, 12], 0.07, 'square', 0.07),
  pick: () => { tone(988, 0.06, 'square', 0.07); tone(1319, 0.16, 'square', 0.07, 0, 0.06); },
  swap: () => tone(600, 0.1, 'triangle', 0.12, 900),
  rush: () => tone(160, 0.18, 'sawtooth', 0.06, 320),
  puff: () => noise(0.12, 0.1, 700, 'lowpass'),
  root: () => { noise(0.3, 0.3, 300, 'lowpass'); tone(80, 0.3, 'square', 0.1, 50); },
  roar: () => { tone(110, 0.5, 'sawtooth', 0.12, 70); noise(0.4, 0.15, 400, 'lowpass'); },
  bossdown: () => { noise(0.8, 0.35, 300, 'lowpass'); tone(90, 0.8, 'sawtooth', 0.12, 40); },
  move: () => tone(700, 0.04, 'square', 0.05),
  open: () => tone(500, 0.08, 'triangle', 0.1, 800),
  close: () => tone(700, 0.08, 'triangle', 0.1, 400),
  nope: () => tone(160, 0.08, 'square', 0.08),
  clear: () => seq([0, 4, 7, 12, 11, 7, 12, 16, 19, 24], 0.1, 'square', 0.07),
};

// 8 分音符ごとの譜面。null は休符、数値は D4 からの半音
const TRACKS = {
  forest: {
    bpm: 120,
    lead: [7, null, 9, 12, 14, null, 12, 9, 7, null, 4, null, 2, null, null, null,
      4, null, 7, 9, 12, null, 14, 16, 14, 12, 9, null, 7, null, null, null],
    bass: [-12, null, -5, null, -10, null, -3, null, -15, null, -8, null, -12, null, -5, null,
      -17, null, -10, null, -15, null, -8, null, -12, null, -5, null, -10, -8, -5, null],
  },
  spring: {
    bpm: 92,
    lead: [14, null, 12, null, 9, null, 7, null, 9, null, null, null, 4, null, null, null,
      7, null, 9, null, 12, null, 14, null, 12, null, null, null, 9, null, null, null],
    bass: [-12, null, null, null, -5, null, null, null, -15, null, null, null, -10, null, null, null,
      -17, null, null, null, -10, null, null, null, -12, null, null, null, -5, null, null, null],
  },
  boss: {
    bpm: 156,
    lead: [3, 2, 3, 7, 8, 7, 3, 2, 0, null, 2, 3, 2, null, -2, null,
      3, 2, 3, 8, 10, 8, 7, 3, 7, 8, 7, 3, 2, null, 0, null],
    bass: [-12, -12, -12, -12, -16, -16, -16, -16, -14, -14, -14, -14, -17, -17, -17, -17,
      -12, -12, -12, -12, -16, -16, -16, -16, -9, -9, -9, -9, -7, -7, -7, -7],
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
    if (l !== null) tone(hz(l), t8 * 0.9, 'square', 0.045, 0, delay, musicBus);
    if (b !== null) tone(hz(b), t8 * 0.85, 'triangle', 0.15, 0, delay, musicBus);
    nextTime += t8;
    step++;
  }
}

function music(name) {
  if (name === trackName && track) return;
  stopMusic();
  if (!ac || !TRACKS[name]) return;
  track = TRACKS[name];
  trackName = name;
  step = 0;
  nextTime = ac.currentTime + 0.05;
  timer = setInterval(schedule, 40);
  schedule();
}

function stopMusic() {
  clearInterval(timer);
  timer = 0;
  track = null;
  trackName = '';
}

function setMuted(v) {
  muted = !!v;
  if (master) master.gain.setValueAtTime(muted ? 0 : 0.5, ac.currentTime);
}

window.MAAudio = {
  init,
  sfx(name) { if (!muted && ac && SFX[name]) SFX[name](); },
  music,
  stopMusic,
  setMuted,
  get muted() { return muted; },
  suspend() { if (ac && ac.state === 'running') ac.suspend().catch(() => {}); },
  resume() { if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); },
};
})();
