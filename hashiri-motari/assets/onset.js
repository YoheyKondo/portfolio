/* ハシリモタリ：マイクの音の立ち上がり（打点）を見つける処理
   このファイルは2通りに読み込まれる。
   1) AudioWorklet のモジュールとして（ブラウザの音声処理スレッドの中。音声はどこにも送らず、打点の位置だけを返す）
   2) 通常の <script> として（AudioWorklet がないブラウザ向けの予備と、Node でのテスト用）
   音声は保存も送信もしない。 */
(function (root) {
'use strict';

/* 感度 1〜3 → しきい値。数字が大きいほど小さな音でも拾う */
const SENS = {1: {abs: 0.12, ratio: 10}, 2: {abs: 0.06, ratio: 7}, 3: {abs: 0.03, ratio: 5}};

class OnsetDetector {
  constructor(sampleRate, sens) {
    this.sr = sampleRate || 48000;
    this.refractory = Math.round(this.sr * 0.07);     // 70ms 以内の続く音は同じ打点とみなす
    this.decay = Math.exp(-1 / (this.sr * 0.03));     // 包絡線の減衰（約30ms）
    this.alpha = 1 - Math.exp(-1 / (this.sr * 0.5));  // 背景の音量の追従（約0.5秒）
    this.floor = 0.002;
    this.env = 0;
    this.last = -Infinity;
    this.armed = true;
    this.setSens(sens || 2);
  }
  setSens(s) { const p = SENS[s] || SENS[2]; this.absTh = p.abs; this.ratio = p.ratio; }
  /* samples: Float32Array、startFrame: 最初のサンプルの番号。見つけた打点のサンプル番号を返す */
  process(samples, startFrame) {
    const out = [];
    for (let i = 0; i < samples.length; i++) {
      const frame = startFrame + i;
      const a = Math.abs(samples[i]);
      const prev = this.env;
      this.env = a > prev ? a : prev * this.decay;
      const th = Math.max(this.absTh, this.floor * this.ratio);
      if (!this.armed && frame - this.last >= this.refractory && this.env < th * 0.5) this.armed = true;
      /* 余韻が小さくなるのを待つだけだと、大きな音のあとは 70ms を過ぎても次の打点を拾えない（約110ms 待つ）。
         余韻（包絡線）の3倍を超えて急に大きくなった音は、新しい打点として扱う。
         2倍だと、低い音（30〜40Hz）の揺れの山を打点と取り違えることがある */
      const attack = a > prev * 3;
      if ((this.armed || attack) && frame - this.last >= this.refractory && a > th) {
        out.push(frame);
        this.last = frame;
        this.armed = false;
      }
      if (this.armed) this.floor += (a - this.floor) * this.alpha;
    }
    return out;
  }
}

if (typeof AudioWorkletProcessor === 'function' && typeof registerProcessor === 'function') {
  class HashiriOnsetProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      /* sampleRate と currentFrame は AudioWorklet の中の決まった変数 */
      this.det = new OnsetDetector(sampleRate, 2);
      this.port.onmessage = e => { if (e.data && e.data.sens) this.det.setSens(e.data.sens); };
    }
    process(inputs) {
      const ch = inputs[0] && inputs[0][0];
      if (ch && ch.length) {
        const f = this.det.process(ch, currentFrame);
        if (f.length) this.port.postMessage({onsets: f, sampleRate});
      }
      return true;
    }
  }
  registerProcessor('hashiri-onset', HashiriOnsetProcessor);
} else if (typeof module === 'object' && module.exports) {
  module.exports = {OnsetDetector, SENS};
} else if (root) {
  root.HashiriOnset = {OnsetDetector, SENS};
}
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
