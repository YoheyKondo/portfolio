/* 1 チャンネル分の重い計算（K 特性のフィルタとトゥルーピークの補間）を、画面を止めないよう別のスレッドで行う。
   decodeAudioData は Worker の中では使えないため、ファイルを読んで音にするところまでは画面の側（app.js）で行い、
   ここには 1 チャンネルずつ受け取る */
/* global importScripts, Loudness */
importScripts('loudness.js');

self.onmessage = (e) => {
  const d = e.data || {};
  try {
    const r = Loudness.analyzeChannel(d.data, d.fs);
    self.postMessage({ id: d.id, result: r }, [r.sums.buffer]);
  } catch (err) {
    self.postMessage({ id: d.id, error: String(err && err.message || err) });
  }
};
