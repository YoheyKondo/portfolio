/* ヒモチ計の例（架空のサイトのヘッダー） */
(function (root) {
'use strict';
const SAMPLES = [
  {name: 'CDN の後ろの HTML', kind: 'auto', text: [
    'HTTP/2 200',
    'content-type: text/html; charset=utf-8',
    'date: Tue, 23 Dec 2026 03:00:42 GMT',
    'cache-control: public, max-age=60, s-maxage=600, stale-while-revalidate=300',
    'etag: "a1b2c3"',
    'vary: Accept-Encoding, Cookie',
    'set-cookie: sid=xxxx; Path=/; HttpOnly',
    'age: 42'
  ].join('\n')},
  {name: 'ハッシュ付きの JS', kind: 'hashed', text: [
    'HTTP/2 200',
    'content-type: text/javascript; charset=utf-8',
    'date: Tue, 23 Dec 2026 03:00:00 GMT',
    'cache-control: public, max-age=31536000, immutable',
    'etag: W/"5e1f-18c2"',
    'last-modified: Mon, 15 Dec 2026 09:12:00 GMT',
    'age: 86400'
  ].join('\n')},
  {name: 'no-cache と no-store', kind: 'api-private', text: [
    'HTTP/1.1 200 OK',
    'Content-Type: application/json',
    'Cache-Control: no-cache, no-store, must-revalidate',
    'Pragma: no-cache',
    'Expires: 0'
  ].join('\n')},
  {name: '指定なし（見込み）', kind: 'auto', text: [
    'HTTP/1.1 200 OK',
    'Date: Tue, 23 Dec 2026 03:00:00 GMT',
    'Content-Type: image/png',
    'Last-Modified: Sun, 23 Nov 2026 03:00:00 GMT',
    'Content-Length: 48213'
  ].join('\n')},
  {name: 'CDN 用の別指定', kind: 'api-public', text: [
    'HTTP/2 200',
    'content-type: application/json',
    'cache-control: max-age=10',
    'cdn-cache-control: max-age=300, stale-while-revalidate=60',
    'etag: "v42"',
    'age: 120'
  ].join('\n')},
  {name: 'curl -v（リダイレクトあり）', kind: 'auto', text: [
    '> GET /blog HTTP/1.1',
    '> Host: example.com',
    '>',
    '< HTTP/1.1 301 Moved Permanently',
    '< Location: https://example.com/blog/',
    '< Cache-Control: max-age=3600',
    '<',
    '> GET /blog/ HTTP/1.1',
    '> Host: example.com',
    '>',
    '< HTTP/1.1 200 OK',
    '< Content-Type: text/html',
    '< Cache-Control: max-age=86400',
    '< Last-Modified: Fri, 19 Dec 2026 08:00:00 GMT',
    '< Date: Tue, 23 Dec 2026 03:00:00 GMT'
  ].join('\n')}
];
const API = {SAMPLES};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.HimochiSamples = API;
})(typeof window !== 'undefined' ? window : this);
