/* タテクミ帖：ページの画像（JPEG）を並べた PDF を組み立てる
   ブラウザでは window.TatekumiPdf、Node では module.exports として使う。
   Why not PDF ライブラリ（pdf-lib・jsPDF など）を使う: 公開ページに外部のパッケージを読み込まない決まりがあり、
   縦書きの日本語の書体を PDF に埋め込むと書体ごとに数MBになる。ページを画像にして貼れば、書体も縦組みの補正も見たとおりに残る */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TatekumiPdf = api;
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

function latin1(s) {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
}

// PDF の文字列（題など日本語を含むもの）は UTF-16BE の16進で書く
function pdfText(s) {
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return '<' + hex + '>';
}

function fmt(n) { return (Math.round(n * 100) / 100).toString(); }

function pdfDate(d) {
  const p = n => String(n).padStart(2, '0');
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

// pages: [{ jpeg: Uint8Array, w: 画像の幅px, h: 画像の高さpx }]
// opt: { wPt, hPt: ページの大きさ（pt）, title, date }
function buildPdf(pages, opt) {
  if (!Array.isArray(pages) || !pages.length) throw new Error('ページがありません');
  const o = opt || {};
  const wPt = o.wPt;
  const hPt = o.hPt;
  const parts = [];
  const offsets = [];
  let size = 0;
  const push = (b) => { parts.push(b); size += b.length; };
  const put = (s) => push(latin1(s));
  const begin = (n) => { offsets[n] = size; put(`${n} 0 obj\n`); };

  put('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])); // バイナリを含むことを示す注釈行

  const n = pages.length;
  const pageObj = i => 4 + i * 3;
  begin(1); put('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin(2);
  put(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${n} >>\nendobj\n`);
  begin(3);
  const info = ['/Producer (tatekumi-cho)'];
  if (o.title) info.push('/Title ' + pdfText(String(o.title)));
  if (o.date instanceof Date) info.push(`/CreationDate (${pdfDate(o.date)})`);
  put(`<< ${info.join(' ')} >>\nendobj\n`);

  pages.forEach((pg, i) => {
    const p = pageObj(i);
    begin(p);
    put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(wPt)} ${fmt(hPt)}] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>\nendobj\n`);
    const content = `q ${fmt(wPt)} 0 0 ${fmt(hPt)} 0 0 cm /Im0 Do Q\n`;
    begin(p + 1);
    put(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
    begin(p + 2);
    put(`<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`);
    push(pg.jpeg);
    put('\nendstream\nendobj\n');
  });

  const count = 4 + n * 3;
  const xref = size;
  let x = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let k = 1; k < count; k++) x += String(offsets[k]).padStart(10, '0') + ' 00000 n \n';
  put(x);
  put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(size);
  let at = 0;
  for (const b of parts) { out.set(b, at); at += b.length; }
  return out;
}

return { buildPdf, pdfText, pdfDate };
});
