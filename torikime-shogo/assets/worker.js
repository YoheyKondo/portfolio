/* トリキメ照合：大きな定義の読み込みと照合を、画面と別の糸で行う（入力中に画面が固まらないように） */
/* global importScripts */
'use strict';
importScripts('yaml.js', 'torikime.js');
self.onmessage = e => {
  const d = e.data || {};
  try {
    self.postMessage({type: 'done', out: self.Torikime.compare(d.oldText, d.newText)});
  } catch (err) {
    self.postMessage({type: 'error', msg: (err && err.message) || '照合できませんでした'});
  }
};
