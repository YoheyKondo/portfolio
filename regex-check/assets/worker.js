/* 正規表現チェッカー：一致を探す処理を画面とは別に動かす。
   バックトラックが止まらない式でも、画面のほうからこの Worker ごと止められる */
/* global importScripts */
importScripts('core.js');

self.onmessage = function (e) {
  var req = e.data || {};
  var res;
  try {
    res = self.RegexCheck.execute(req);
  } catch (err) {
    res = { ok: false, error: { kind: 'internal', msg: '処理の途中で問題が起きました（' + (err && err.message ? err.message : String(err)) + '）' } };
  }
  self.postMessage({ id: req.id, res: res });
};
