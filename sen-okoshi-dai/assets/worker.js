/* センオコシ台の重い処理（白黒分け・判定・線起こし）を画面とは別のスレッドで動かす。
   画面からは { id, rgba, w, h, options } を受け取り、段階ごとに progress を、最後に done か error を返す */
self.importScripts('senokoshi.js');

self.onmessage = function (ev) {
  const msg = ev.data || {};
  const id = msg.id;
  try {
    const rgba = new Uint8ClampedArray(msg.rgba);
    const result = self.Senokoshi.run(rgba, msg.w, msg.h, msg.options, function (step) {
      self.postMessage({ id, type: 'progress', step });
    });
    self.postMessage({ id, type: 'done', result }, [result.overlay.buffer]);
  } catch (e) {
    self.postMessage({ id, type: 'error', message: String((e && e.message) || e) });
  }
};
