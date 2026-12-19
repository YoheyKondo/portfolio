/* ネツタンカの計算。部屋を暖めるのに要る熱（kW）を出し、暖房ごとに燃料の量と費用に直す。
   画面（app.js）からは window.NetsuTanka、テストからは require で使う。
   数値はすべて目安。熱量の出典は README.md と guide/nenryo-kansan.html に書いている */
(function (root) {
  'use strict';

  var TATAMI_M2 = 1.62; // 不動産の広告で使う1畳の広さ（1.62m²以上）に合わせる

  /* 燃料。mj は1単位あたりの熱（高位発熱量）。price は初期値で、電気以外は「例」 */
  var FUELS = {
    elec: { name: '電気', unit: 'kWh', mj: 3.6, price: 31 },
    kerosene: { name: '灯油', unit: 'L', mj: 36.6, price: 120 },
    citygas: { name: '都市ガス', unit: 'm³', mj: 45, price: 170 },
    lpg: { name: 'LPガス', unit: 'm³', mj: 100, price: 700 }
  };
  var FUEL_KEYS = ['elec', 'kerosene', 'citygas', 'lpg'];

  /* 部屋の熱の逃げやすさ（床1m²・室温と外の差1℃あたりのW）。窓や外壁のある部屋を
     すきま風や換気も含めてざっくり見た、このツールの仮定。断熱の基準値そのものではない */
  var BUILDINGS = {
    old: { name: '木造・断熱が少ない（古い一戸建てなど）', u: 6.5 },
    wood: { name: '木造・断熱あり', u: 4.5 },
    rc: { name: '鉄筋コンクリートの集合住宅', u: 3.5 },
    hi: { name: '断熱のよい新しい家', u: 2.2 }
  };
  var BUILDING_KEYS = ['old', 'wood', 'rc', 'hi'];

  /* エアコンの効率の外気温による補正（外が7℃のときを1とする）。
     外が冷えるほど下がり、0〜5℃あたりは霜取りの運転のぶん落ち込む、という傾向を表す目安 */
  var COP_CURVE = [
    [-20, 0.38], [-15, 0.45], [-10, 0.53], [-7, 0.58], [-5, 0.62], [-2, 0.68], [0, 0.72],
    [2, 0.78], [5, 0.92], [7, 1], [10, 1.06], [15, 1.14], [20, 1.2]
  ];

  /* 暖房。share は燃料の熱のうち部屋の空気を暖める割合。燃焼式は燃えてできた水蒸気が
     持つ熱が部屋の温度にならないぶんを引いている。maxKW は家庭用のよくある最大の出力 */
  var HEATERS = {
    aircon: { name: 'エアコン', fuel: 'elec' },
    kerofan: { name: '石油ファンヒーター', fuel: 'kerosene', share: 0.93, fanW: true },
    gasfan: { name: 'ガスファンヒーター', fuel: 'gas', fanW: true },
    oil: { name: 'オイルヒーター', fuel: 'elec', share: 1, maxKW: 1.2 },
    ceramic: { name: 'セラミックヒーター・電気ストーブ', fuel: 'elec', share: 1, maxKW: 1.2 },
    kotatsu: { name: 'こたつ', fuel: 'elec', personal: true }
  };
  var HEATER_KEYS = ['aircon', 'kerofan', 'gasfan', 'oil', 'ceramic', 'kotatsu'];
  var GAS_SHARE = { citygas: 0.9, lpg: 0.92 };

  var DEFAULTS = {
    tatami: 8, building: 'wood', outdoor: 5, room: 20, hours: 8, days: 30,
    pElec: 31, pKerosene: 120, pCitygas: 170, pLpg: 700,
    gas: 'citygas', mjCitygas: 45, mjLpg: 100,
    cop: 4, fanW: 15, kotatsuW: 150,
    comboMain: 'aircon', comboRoom: 17, comboKotatsu: true
  };

  /* 値の範囲。保存値や URL から読んだ値はここに収め、外れていれば既定値に戻す */
  var RANGES = {
    tatami: [1, 60], outdoor: [-20, 20], room: [10, 28], hours: [0.5, 24], days: [1, 31],
    pElec: [1, 200], pKerosene: [1, 1000], pCitygas: [1, 2000], pLpg: [1, 5000],
    mjCitygas: [10, 70], mjLpg: [50, 150],
    cop: [1, 8], fanW: [0, 100], kotatsuW: [10, 600], comboRoom: [10, 28]
  };

  function num(v) {
    if (typeof v === 'number') return v;
    if (typeof v !== 'string') return NaN;
    var s = v.trim().replace(/[０-９．－]/g, function (c) {
      return c === '．' ? '.' : c === '－' ? '-' : String.fromCharCode(c.charCodeAt(0) - 0xfee0);
    }).replace(/,/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
    return Number(s);
  }

  function sanitize(o) {
    var src = o && typeof o === 'object' ? o : {};
    var out = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      var d = DEFAULTS[k];
      var v = src[k];
      if (typeof d === 'number') {
        var n = num(v);
        var r = RANGES[k];
        out[k] = isFinite(n) && (!r || (n >= r[0] && n <= r[1])) ? n : d;
      } else if (typeof d === 'boolean') {
        out[k] = v === true || v === '1' ? true : v === false || v === '0' ? false : d;
      } else {
        out[k] = d;
      }
    });
    out.building = BUILDINGS[src.building] ? src.building : DEFAULTS.building;
    out.gas = src.gas === 'lpg' || src.gas === 'citygas' ? src.gas : DEFAULTS.gas;
    out.comboMain = HEATERS[src.comboMain] && !HEATERS[src.comboMain].personal ? src.comboMain : DEFAULTS.comboMain;
    return out;
  }

  /* 共有用の URL の問い合わせ部分。既定値と同じ項目は省いて短くする */
  var URL_KEYS = {
    tatami: 't', building: 'b', outdoor: 'o', room: 'r', hours: 'h', days: 'd',
    pElec: 'pe', pKerosene: 'pk', pCitygas: 'pc', pLpg: 'pl', gas: 'g',
    mjCitygas: 'mc', mjLpg: 'ml', cop: 'cop', fanW: 'fw', kotatsuW: 'kw',
    comboMain: 'cm', comboRoom: 'cr', comboKotatsu: 'ck'
  };
  function toQuery(s) {
    var parts = [];
    Object.keys(URL_KEYS).forEach(function (k) {
      if (s[k] === DEFAULTS[k]) return;
      var v = typeof s[k] === 'boolean' ? (s[k] ? '1' : '0') : String(s[k]);
      parts.push(URL_KEYS[k] + '=' + encodeURIComponent(v));
    });
    return parts.join('&');
  }
  function fromQuery(search) {
    var q = String(search || '').replace(/^\?/, '');
    if (!q) return null;
    var map = {};
    q.split('&').forEach(function (p) {
      var i = p.indexOf('=');
      if (i < 1) return;
      var key = p.slice(0, i);
      var val;
      try { val = decodeURIComponent(p.slice(i + 1).replace(/\+/g, ' ')); } catch (e) { return; }
      map[key] = val;
    });
    var o = {};
    var found = false;
    Object.keys(URL_KEYS).forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(map, URL_KEYS[k])) { o[k] = map[URL_KEYS[k]]; found = true; }
    });
    return found ? sanitize(o) : null;
  }

  function copFactor(t) {
    var c = COP_CURVE;
    if (t <= c[0][0]) return c[0][1];
    if (t >= c[c.length - 1][0]) return c[c.length - 1][1];
    for (var i = 1; i < c.length; i++) {
      if (t <= c[i][0]) {
        var a = c[i - 1], b = c[i];
        return a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0]);
      }
    }
    return 1;
  }
  /* 外気温 t のときのエアコンの効率。電気ヒーターより悪くはならないので 1 を下限にする */
  function copAt(base, t) {
    return Math.max(1, base * copFactor(t));
  }

  function areaM2(tatami) { return tatami * TATAMI_M2; }

  /* 部屋を室温 room に保つのに要る熱（kW）。外のほうが暖かければ 0 */
  function heatNeedKW(s, room) {
    var r = room === undefined ? s.room : room;
    var dt = Math.max(0, r - s.outdoor);
    return BUILDINGS[s.building].u * areaM2(s.tatami) * dt / 1000;
  }

  function fuelInfo(s, key) {
    if (key === 'elec') return { key: key, price: s.pElec, mj: 3.6 };
    if (key === 'kerosene') return { key: key, price: s.pKerosene, mj: FUELS.kerosene.mj };
    if (key === 'citygas') return { key: key, price: s.pCitygas, mj: s.mjCitygas };
    return { key: 'lpg', price: s.pLpg, mj: s.mjLpg };
  }

  /* 燃料ごとの、熱（高位発熱量）1kWhあたりの円 */
  function fuelPerKWh(s) {
    return FUEL_KEYS.map(function (k) {
      var f = fuelInfo(s, k);
      return { key: k, name: FUELS[k].name, unit: FUELS[k].unit, price: f.price, mj: f.mj, kwhPerUnit: f.mj / 3.6, yenPerKWh: f.price / (f.mj / 3.6) };
    });
  }

  /* 1つの暖房の1時間あたり。room を渡すと、その室温で計算する */
  function heaterHour(s, key, room) {
    var h = HEATERS[key];
    if (h.personal) {
      var kw = s.kotatsuW / 1000;
      return { key: key, name: h.name, personal: true, needKW: 0, outKW: 0, short: false, amount: kw, unit: 'kWh', fuel: 'elec', yen: kw * s.pElec, yenPerHeatKWh: null };
    }
    var need = heatNeedKW(s, room);
    var out = h.maxKW ? Math.min(need, h.maxKW) : need;
    var short = !!h.maxKW && need > h.maxKW + 1e-9;
    var fuelKey = h.fuel === 'gas' ? s.gas : h.fuel;
    var f = fuelInfo(s, fuelKey);
    var eff;
    if (key === 'aircon') eff = copAt(s.cop, s.outdoor);
    else if (h.fuel === 'gas') eff = GAS_SHARE[fuelKey];
    else eff = h.share;
    var fuelKWh = out / eff; // 燃料の熱（高位発熱量）で何kWh分か
    var amount = fuelKWh * 3.6 / f.mj; // 燃料の量（L・m³・kWh）
    var fanKW = h.fanW && out > 0 ? s.fanW / 1000 : 0;
    var yen = amount * f.price + fanKW * s.pElec;
    var perHeat = f.price / (f.mj / 3.6) / eff; // 送風の電気を除いた、部屋に出る熱1kWhあたり
    return {
      key: key, name: key === 'gasfan' ? h.name + '（' + FUELS[fuelKey].name + '）' : h.name,
      personal: false, needKW: need, outKW: out, short: short, eff: eff,
      fuel: fuelKey, amount: amount, unit: FUELS[fuelKey].unit, fanKW: fanKW, yen: yen, yenPerHeatKWh: perHeat
    };
  }

  function monthly(s, yenPerHour, hours) {
    return yenPerHour * (hours === undefined ? s.hours : hours) * s.days;
  }

  /* 6つの暖房をまとめて計算し、部屋を暖める暖房を安い順に並べる（こたつは最後） */
  function compare(s) {
    var rows = HEATER_KEYS.map(function (k) {
      var r = heaterHour(s, k);
      r.month = monthly(s, r.yen);
      return r;
    });
    var room = rows.filter(function (r) { return !r.personal; }).sort(function (a, b) { return a.yen - b.yen; });
    var personal = rows.filter(function (r) { return r.personal; });
    return { needKW: heatNeedKW(s), areaM2: areaM2(s.tatami), cop: copAt(s.cop, s.outdoor), rows: room.concat(personal) };
  }

  /* 組み合わせ：主な暖房の室温を下げ、こたつを足したときの月額を、下げる前とくらべる */
  function combo(s) {
    var base = heaterHour(s, s.comboMain);
    var low = heaterHour(s, s.comboMain, s.comboRoom);
    var kot = s.comboKotatsu ? heaterHour(s, 'kotatsu') : null;
    var baseMonth = monthly(s, base.yen);
    var comboMonth = monthly(s, low.yen + (kot ? kot.yen : 0));
    return { base: base, low: low, kotatsu: kot, baseMonth: baseMonth, comboMonth: comboMonth, diff: comboMonth - baseMonth };
  }

  function yen(n) {
    var v = Math.round(n);
    return v.toLocaleString('ja-JP') + '円';
  }
  /* 1時間あたりは 1円未満も見たいので小数1桁 */
  function yen1(n) {
    if (n >= 100) return yen(n);
    return (Math.round(n * 10) / 10).toFixed(1) + '円';
  }

  var api = {
    TATAMI_M2: TATAMI_M2, FUELS: FUELS, FUEL_KEYS: FUEL_KEYS, BUILDINGS: BUILDINGS, BUILDING_KEYS: BUILDING_KEYS,
    HEATERS: HEATERS, HEATER_KEYS: HEATER_KEYS, DEFAULTS: DEFAULTS, RANGES: RANGES, COP_CURVE: COP_CURVE,
    num: num, sanitize: sanitize, toQuery: toQuery, fromQuery: fromQuery,
    copFactor: copFactor, copAt: copAt, areaM2: areaM2, heatNeedKW: heatNeedKW,
    fuelPerKWh: fuelPerKWh, heaterHour: heaterHour, monthly: monthly, compare: compare, combo: combo,
    yen: yen, yen1: yen1
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NetsuTanka = api;
})(typeof window !== 'undefined' ? window : this);
