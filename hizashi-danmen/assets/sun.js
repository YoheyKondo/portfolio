/* ヒザシ断面：太陽位置と断面の計算（ブラウザでも Node でも動く）
   太陽位置は Jean Meeus『Astronomical Algorithms』にもとづく低精度式（米国海洋大気庁 NOAA の
   太陽計算機と同じ系統）で、赤緯・均時差・時角から高度と方位を求める。
   時刻はすべて日本標準時（JST = UT+9）。各都市の経度で真太陽時に直してから時角を出す。 */
(function (root) {
'use strict';
const D = Math.PI / 180;
const sinD = x => Math.sin(x * D), cosD = x => Math.cos(x * D), tanD = x => Math.tan(x * D);

// グレゴリオ暦の日付（JSTの0時）のユリウス日
function julianDayJST0(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const a = Math.floor(y / 100), b = 2 - a + Math.floor(a / 4);
  // UT 0時のユリウス日から9時間引く（JSTの0時 = 前日UT15時）
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + b - 1524.5 - 9 / 24;
}

// 赤緯（度）と均時差（分）
function solarParams(jd) {
  const T = (jd - 2451545) / 36525;
  const L0 = ((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360 + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = sinD(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) + sinD(2 * M) * (0.019993 - 0.000101 * T) + sinD(3 * M) * 0.000289;
  const om = 125.04 - 1934.136 * T;
  const lam = L0 + C - 0.00569 - 0.00478 * sinD(om);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * cosD(om);
  const decl = Math.asin(sinD(eps) * sinD(lam)) / D;
  const y = tanD(eps / 2) ** 2;
  const eot = 4 / D * (y * sinD(2 * L0) - 2 * e * sinD(M) + 4 * e * y * sinD(M) * cosD(2 * L0)
    - 0.5 * y * y * sinD(4 * L0) - 1.25 * e * e * sinD(2 * M));
  return { decl, eot };
}

// 日付 {y,m,d}、JST の時刻 h（時、小数可）、緯度・経度（度）→ 高度・方位（北=0°、東回り）
function sunPos(date, h, lat, lon) {
  const jd = julianDayJST0(date.y, date.m, date.d) + h / 24;
  const { decl, eot } = solarParams(jd);
  const tst = h * 60 + eot + 4 * (lon - 135);      // 真太陽時（分）。JSTは東経135度の平均太陽時
  const H = tst / 4 - 180;                         // 時角（度）。真太陽時の正午で0
  const cz = sinD(lat) * sinD(decl) + cosD(lat) * cosD(decl) * cosD(H);
  const alt = Math.asin(Math.max(-1, Math.min(1, cz))) / D;
  const azS = Math.atan2(sinD(H), cosD(H) * sinD(lat) - tanD(decl) * cosD(lat)) / D; // 南から西回り
  const az = (azS + 180 + 360) % 360;
  return { alt, az, decl, eot, H, tst };
}

// 南中時刻（JST・時）。均時差の変化を考えて3回反復する
function transit(date, lon) {
  let h = 12;
  for (let i = 0; i < 3; i++) { const { eot } = solarParams(julianDayJST0(date.y, date.m, date.d) + h / 24); h = (720 - eot - 4 * (lon - 135)) / 60; }
  return h;
}

// 日の出・日の入り（JST・時）。太陽の上辺が地平線に接する高度 -0.833°（大気差＋視半径）で求める
function riseSet(date, lat, lon, h0 = -0.833) {
  const f = h => sunPos(date, h, lat, lon).alt - h0;
  const tr = transit(date, lon);
  const solve = (a, b) => { let fa = f(a); if (fa * f(b) > 0) return null; for (let i = 0; i < 50; i++) { const m = (a + b) / 2, fm = f(m); if (fa * fm <= 0) b = m; else { a = m; fa = fm; } } return (a + b) / 2; };
  return { rise: solve(tr - 12, tr), set: solve(tr, tr + 12), transit: tr };
}

/* 断面の計算
   p: {floor, fh(階高), sill(窓下端), head(窓上端), balc(バルコニー奥行き), over(上階のバルコニーあり),
       wall(腰壁あり), wallH(腰壁の高さ), bh(前の建物の高さ), bd(前の建物までの距離), room(部屋の奥行き)}
   rel: 太陽の方位と窓の正面とのなす角（度）
   前の建物は窓と平行に左右へ長く続く壁とみなし、太陽光を窓に直角な面へ投影した角度（見かけの高度）で考える。 */
const GRAZE = 85;           // 窓の面と5°以内の、ほぼ横からの光は数えない
const SLAB = 0.2;           // 上階のバルコニー床の厚さの目安（m）
function section(p, alt, rel) {
  if (alt <= 0) return { lit: false, why: 'night' };
  if (Math.abs(rel) >= GRAZE) return { lit: false, why: 'behind' };
  const tp = tanD(alt) / cosD(rel);                 // 見かけの高度の正接
  const prof = Math.atan(tp) / D;
  const hf = (p.floor - 1) * p.fh;                  // 部屋の床の地面からの高さ
  // 窓の面で、光が通れる高さの範囲（床からの高さ）
  let lo = p.sill, hi = p.head, why = '';
  const bld = p.bh - hf - p.bd * tp;                // これより下は前の建物の影
  if (bld > lo) { lo = bld; why = 'building'; }
  if (p.balc > 0 && p.wall) { const w = p.wallH - p.balc * tp; if (w > lo) { lo = w; why = 'wall'; } }
  if (p.balc > 0 && p.over) { const o = (p.fh - SLAB) - p.balc * tp; if (o < hi) { hi = o; if (hi <= lo) why = why || 'over'; } }
  if (hi - lo < 0.01) return { lit: false, why: why || 'over', prof, tp, hf };
  const near = lo / tp, far = hi / tp;              // 床に落ちる日だまりの手前・奥（窓からの距離）
  return { lit: true, prof, tp, hf, lo, hi, near, far, floorLit: near < p.room };
}

// 窓の向き（北=0°、東回り）との差を -180〜180 に
const relAngle = (az, dirAz) => ((az - dirAz + 540) % 360) - 180;

// 1日を刻んで、窓に直射が当たる時間帯（JST）を集める
function daySpans(date, city, dirAz, p, step = 1 / 60) {
  const spans = []; let st = null, hours = 0, floorHours = 0;
  for (let h = 0; h < 24; h += step) {
    const s = sunPos(date, h + step / 2, city.lat, city.lon);
    const r = section(p, s.alt, relAngle(s.az, dirAz));
    if (r.lit) { hours += step; if (r.floorLit) floorHours += step; }
    if (r.lit && st === null) st = h;
    if (!r.lit && st !== null) { spans.push([st, h]); st = null; }
  }
  if (st !== null) spans.push([st, 24]);
  return { spans, hours, floorHours };
}

const api = { sunPos, transit, riseSet, solarParams, julianDayJST0, section, relAngle, daySpans, GRAZE, SLAB };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.HZ = api;
})(this);
