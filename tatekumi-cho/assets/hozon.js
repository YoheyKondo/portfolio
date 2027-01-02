/* ウタツヅリ：できたファイル（PDF・作業ファイル）を端末に保存する
   ブラウザでは window.TatekumiHozon、Node では module.exports として使う（判定の関数だけをテストする）。
   Why not 作ったらすぐ a.click() で落とすだけ: iPad・iPhone の Safari は、時間のかかる処理のあとの自動の保存や共有を
   押した操作とみなさず止めることがあり、アプリの中のブラウザ（LINE など）はダウンロードそのものを受け付けないことがある。
   そのため PDF はできたあとに「ダウンロード」「共有」「開く」のボタンを出し、押した操作から保存を始める */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TatekumiHozon = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// コンビニのマルチコピー機で印刷するサービス（セブン‐イレブンのネットプリント、シャープのネットワークプリント）は、
// どちらも公式ページに 1ファイル 10MB までとある。少し余裕を持たせて、これを超えたら画質を落として作り直す
const CONBINI_LIMIT = 10 * 1024 * 1024;
const CONBINI_TARGET = Math.floor(CONBINI_LIMIT * 0.95);
// 作り直すときの解像度（dpi）と JPEG の画質。先頭から順に試し、収まったところで止める
const CONBINI_STEPS = [
  { dpi: 200, quality: 0.85 },
  { dpi: 170, quality: 0.78 },
  { dpi: 150, quality: 0.72 },
  { dpi: 120, quality: 0.66 },
];

// iPad は Safari が「Macintosh」を名乗るので、指で触れる画面かどうかで見分ける
function isIOS(nav) {
  const ua = String((nav && nav.userAgent) || '');
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && Number(nav && nav.maxTouchPoints) > 1;
}

// アプリの中のブラウザ（LINE・Instagram・Facebook・X・Google アプリなど）。
// iOS ではどのブラウザも「Safari/」を名乗る（Chrome の CriOS、Firefox の FxiOS も）ので、名乗らないものもアプリの中とみなす
function isInAppBrowser(nav) {
  const ua = String((nav && nav.userAgent) || '');
  if (/\bLine\/|FBAN|FBAV|Instagram|Twitter|MicroMessenger|KAKAOTALK|\bGSA\//.test(ua)) return true;
  return isIOS(nav) && /AppleWebKit/.test(ua) && !/Safari\//.test(ua);
}

// 1,234,567 → "1.2MB"、12,345 → "13KB"
function formatSize(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(n / 1024))}KB`;
}

function fitsConbini(bytes) { return Number(bytes) <= CONBINI_TARGET; }

// 種類（pdf・json など）ごとに最後の URL を1つ持ち、次を作るときに前のものを消す。
// Why not 数秒後に消す: iPad の Safari は「ダウンロードしますか？」と聞いてから読みにいくので、
// 答えるまでに消えていると保存に失敗する
const urls = {};
function objectUrl(kind, blob) {
  if (urls[kind]) URL.revokeObjectURL(urls[kind]);
  urls[kind] = URL.createObjectURL(blob);
  return urls[kind];
}
function clickDownload(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
}
function download(kind, blob, name) {
  const url = objectUrl(kind, blob);
  clickDownload(url, name);
  return url;
}

// 共有の画面（iPad・iPhone の「"ファイル"に保存」、各社の印刷アプリなど）にファイルを渡せるか
function canShareFile(file) {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  } catch (e) { return false; }
}
// 渡した: 'shared'、途中でやめた: 'cancelled'、できなかった: 'failed'
async function shareFile(file) {
  try {
    await navigator.share({ files: [file], title: file.name });
    return 'shared';
  } catch (e) {
    return e && e.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}

return {
  CONBINI_LIMIT, CONBINI_TARGET, CONBINI_STEPS,
  isIOS, isInAppBrowser, formatSize, fitsConbini,
  objectUrl, clickDownload, download, canShareFile, shareFile,
};
});
