/* フウトウヨミ：選んだファイルを開いてレポートにする（Web Worker の中でも、画面の側でも動く） */
(function (root) {
'use strict';

const node = typeof module !== 'undefined' && module.exports;
const U = node ? require('./unpack.js') : root.FuutouUnpack;
const X = node ? require('./xml.js') : root.FuutouXml;
const R = node ? require('./report.js') : root.FuutouReport;

const MAX_FILES = 1000;

/* files: name と arrayBuffer() を持つもの（File） の配列。
   戻り値: {reports, problems: [{name, msg}], dup: 重なって飛ばした数} */
async function processFiles(files, onProgress) {
  const reports = [], problems = [], seen = new Set();
  let dup = 0;
  const budget = {left: U.LIMITS.total};
  const list = [...files].slice(0, MAX_FILES);
  if (files.length > MAX_FILES) problems.push({name: '（ほか ' + (files.length - MAX_FILES) + ' 個）', msg: '一度に読めるのは ' + MAX_FILES + ' 個までです'});
  for (let k = 0; k < list.length; k++) {
    const f = list[k];
    if (onProgress) onProgress(k, list.length);
    try {
      if (f.size > U.LIMITS.file) { problems.push({name: f.name, msg: 'ファイルが大きすぎます（' + Math.round(U.LIMITS.file / 1048576) + 'MB まで）'}); continue; }
      const bytes = new Uint8Array(await f.arrayBuffer());
      const {items, problems: ps} = await U.extract(f.name, bytes, budget);
      ps.forEach(p => problems.push({name: p.name, msg: p.msg}));
      for (const it of items) {
        let rep;
        try { rep = R.parseReport(X.parse(it.text), it.name); } catch (err) {
          problems.push({name: it.name, msg: err instanceof R.NotAggregate ? err.message : 'XML として読めません：' + err.message + (err.line ? '（' + err.line + '行目のあたり）' : '')});
          continue;
        }
        const key = R.reportKey(rep);
        if (seen.has(key)) { dup++; continue; }
        seen.add(key);
        reports.push(rep);
        rep.warn.forEach(w => problems.push({name: it.name, msg: w}));
      }
    } catch (err) {
      problems.push({name: f.name, msg: err.message || '読み込めませんでした'});
      if (err instanceof U.TooBig) break;
    }
  }
  if (onProgress) onProgress(list.length, list.length);
  return {reports, problems, dup};
}

const API = {processFiles, MAX_FILES};
if (node) module.exports = API;
else root.FuutouLoad = API;
})(typeof self !== 'undefined' ? self : this);
