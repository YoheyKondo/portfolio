// 掃除する場所のデータ。m は1か所あたりの作業時間の目安（分）。
// c は既定の洗剤の系統：dry=乾拭き・ほこり取り / ne=中性・水拭き / al=アルカリ性 / cl=塩素系 / ac=酸性タイプ / unk=わからない
// o は掃除の順番（小さいほど先）。家全体で「高い所 → 低い所」「奥 → 手前（玄関・外まわりは最後）」になるように並べている。
// 製品によって系統は違うため、画面で場所ごとに変えられる。
(function (root) {
  var AREAS = [
    {id:'light',   n:'照明・天井のほこり',     m:20, c:'dry', o:10, g:'高い所'},
    {id:'aircon',  n:'エアコンのフィルター',   m:30, c:'ne',  o:15, g:'高い所'},
    {id:'curtain', n:'カーテン・レール',       m:30, c:'ne',  o:20, g:'高い所'},
    {id:'kanki',   n:'換気扇',                 m:45, c:'al',  o:25, g:'高い所'},
    {id:'hood',    n:'レンジフード',           m:60, c:'al',  o:30, g:'高い所'},
    {id:'window',  n:'窓ガラス・サッシ',       m:40, c:'ne',  o:35, g:'中ほど'},
    {id:'amido',   n:'網戸',                   m:30, c:'ne',  o:40, g:'中ほど'},
    {id:'shelf',   n:'棚・収納の中',           m:40, c:'dry', o:45, g:'中ほど'},
    {id:'fridge',  n:'冷蔵庫の中',             m:30, c:'ne',  o:50, g:'中ほど'},
    {id:'renji',   n:'電子レンジ',             m:15, c:'ne',  o:55, g:'中ほど'},
    {id:'konro',   n:'コンロ・五徳',           m:40, c:'al',  o:60, g:'中ほど'},
    {id:'sink',    n:'シンク・排水口',         m:25, c:'cl',  o:65, g:'水まわり'},
    {id:'bathcl',  n:'浴室のカビ',             m:40, c:'cl',  o:70, g:'水まわり'},
    {id:'bathac',  n:'浴室の水あか・鏡',       m:30, c:'ac',  o:75, g:'水まわり'},
    {id:'senmen',  n:'洗面台',                 m:20, c:'ne',  o:80, g:'水まわり'},
    {id:'toilet',  n:'トイレ',                 m:25, c:'ac',  o:85, g:'水まわり'},
    {id:'floor',   n:'部屋の床・巾木',         m:40, c:'ne',  o:90, g:'床・手前'},
    {id:'veranda', n:'ベランダ',               m:30, c:'ne',  o:95, g:'床・手前'},
    {id:'genkan',  n:'玄関・たたき',           m:20, c:'ne',  o:99, g:'床・手前'}
  ];
  var CHEM = {
    dry:{n:'乾拭き・ほこり取り', s:'乾拭き'},
    ne: {n:'中性・水拭き',       s:'中性'},
    al: {n:'アルカリ性',         s:'アルカリ性'},
    cl: {n:'塩素系',             s:'塩素系'},
    ac: {n:'酸性タイプ',         s:'酸性'},
    unk:{n:'わからない（表示を確認）', s:'系統不明'}
  };
  var DEFAULT_SEL = ['light','kanki','window','renji','sink','bathcl','toilet','genkan'];
  var api = {AREAS:AREAS, CHEM:CHEM, DEFAULT_SEL:DEFAULT_SEL};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SH_DATA = api;
})(this);
