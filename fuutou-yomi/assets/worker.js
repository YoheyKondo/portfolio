/* フウトウヨミ：重い読み込み（展開・XML の読み取り）を画面と別の糸で行う */
/* global importScripts */
'use strict';
importScripts('xml.js', 'unpack.js', 'report.js', 'load.js');
self.onmessage = async e => {
  const files = (e.data && e.data.files) || [];
  try {
    const out = await self.FuutouLoad.processFiles(files, (done, total) => self.postMessage({type: 'progress', done, total}));
    self.postMessage({type: 'done', out});
  } catch (err) {
    self.postMessage({type: 'error', msg: (err && err.message) || '読み込めませんでした'});
  }
};
