/* 開発小道具の一覧。各ツールの index.html の「ほかの道具」と、devkit/sync-nav.mjs・tests が読む。
   ツールを足したら、ここに 1 行足して node devkit/sync-nav.mjs を実行する */
(function (root) {
  'use strict';
  var TOOLS = [
    { slug: 'regex-check', name: '正規表現チェッカー', note: 'JavaScript と PHP を切り替えて試す' },
    { slug: 'cron-builder', name: 'CRON式メーカー', note: 'crontab と EventBridge の式と次回の実行' },
    { slug: 'json-format', name: 'JSON整形', note: '整形・圧縮・エラーの位置' },
    { slug: 'base64', name: 'Base64変換', note: '文字とファイルのエンコード・デコード' },
    { slug: 'url-encode', name: 'URLエンコード', note: 'エンコード・デコードとクエリの分解' },
    { slug: 'unix-time', name: 'UNIX時間変換', note: 'UNIX時間と日本時間・UTC' },
    { slug: 'uuid-gen', name: 'UUID生成', note: 'v4・v7 をまとめて作る・読む' },
    { slug: 'jwt-decode', name: 'JWTデコード', note: '中身と有効期限を読む' },
    { slug: 'text-diff', name: 'テキスト差分', note: '2つの文章の違いを行と文字で' },
    { slug: 'hash-gen', name: 'ハッシュ計算', note: 'SHA-256・MD5・HMAC' },
    { slug: 'cidr-calc', name: 'サブネット計算', note: 'CIDR からアドレスの範囲と数' },
    { slug: 'chmod-calc', name: 'パーミッション計算', note: 'chmod の数字と rwx' },
    { slug: 'char-count', name: '文字数カウント', note: '文字数・バイト数・行数' },
    { slug: 'password-gen', name: 'パスワード生成', note: '端末の中で強いパスワードを作る' }
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = TOOLS;
  else root.DevkitTools = TOOLS;
})(typeof window !== 'undefined' ? window : this);
