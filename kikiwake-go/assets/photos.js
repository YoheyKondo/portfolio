/* キキワケ号の写真の一覧と、その出どころ（作者・ライセンス・元のページ）。
   写真は再利用が許されたもの（パブリックドメイン・CC0・CC BY・CC BY-SA）だけを、縮小して photos/ に置く。
   クレジットは図鑑の写真の下と credits.html に出す（CC BY / CC BY-SA は作者名・ライセンス・元のページの表示が条件のため）。
   画面からは window.KikiPhotos、テストからは require で使う */
(function (root) {
  'use strict';

  var LICENSES = {
    'PD': { name: 'パブリックドメイン', url: '' },
    'CC0': { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/deed.ja' },
    'CC BY 2.0': { name: 'CC BY 2.0', url: 'https://creativecommons.org/licenses/by/2.0/deed.ja' },
    'CC BY 3.0': { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/deed.ja' },
    'CC BY 4.0': { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/deed.ja' },
    'CC BY-SA 2.0': { name: 'CC BY-SA 2.0', url: 'https://creativecommons.org/licenses/by-sa/2.0/deed.ja' },
    'CC BY-SA 3.0': { name: 'CC BY-SA 3.0', url: 'https://creativecommons.org/licenses/by-sa/3.0/deed.ja' },
    'CC BY-SA 4.0': { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/deed.ja' }
  };

  /* 乗り物の id ごとの写真。1枚は { file: 'photos/<id>-1.webp', author, license（LICENSES のキー）, source（元のページの URL） }。
     まだ写真がない乗り物は空のまま（画面では絵か仲間の目印を出す） */
  var PHOTOS = {};

  function photosOf(id) {
    var list = PHOTOS[id];
    return Array.isArray(list) ? list : [];
  }

  function licenseOf(photo) {
    return (photo && LICENSES[photo.license]) || null;
  }

  var api = { LICENSES: LICENSES, PHOTOS: PHOTOS, photosOf: photosOf, licenseOf: licenseOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KikiPhotos = api;
})(typeof window !== 'undefined' ? window : this);
