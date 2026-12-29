// 射撃の当たり判定と連射間隔。端末の表示倍率にかかわらず戦場の座標で判定する。
(function () {
  'use strict';

  const weapons = {
    momiji: { interval: 0.115, damage: 1 },
    rin: { interval: 0.49, damage: 4 },
    ginba_rino: { interval: 0.235, damage: 2 },
    kohaku: { interval: 0.24, damage: 2 },
  };
  const life = { kiri: 5, koumori: 4, banjin: 7, kagerou: 8, boss: 15 };

  function health(kind, diff) {
    return life[kind] + (diff === 'easy' ? -1 : diff === 'hard' ? 2 : 0);
  }

  function position(rect, x, y) {
    return [(x - rect.left) * 480 / rect.width, (y - rect.top) * 270 / rect.height];
  }

  function aim(enemies, point, top, assist) {
    let hit = null, distance = Infinity;
    for (const e of enemies) {
      if (!e.alive) continue;
      const cy = (top(e) + e.y) / 2;
      const radius = (e.kind === 'boss' ? 42 : e.kind === 'banjin' ? 25 : 18) * e.scale;
      const d = Math.hypot(e.x - point[0], cy - point[1]);
      if (d < distance && d < Math.max(radius, assist)) {
        hit = { enemy: e, center: [e.x, cy], precise: d <= Math.max(5, radius * 0.55) };
        distance = d;
      }
    }
    return hit;
  }

  function fire(hero, precise, rapid) {
    const w = weapons[hero];
    const crit = hero === 'rin' && precise;
    return { damage: w.damage * (crit ? 2 : 1), crit, interval: w.interval * (rapid ? 0.6 : 1) };
  }

  function rank(result) {
    if (!result.cleared) return '－';
    const accuracy = result.keys / Math.max(1, result.keys + result.misses);
    const score = 80 * accuracy + Math.max(0, 20 - 4 * result.hpLost);
    return score >= 90 ? 'S' : score >= 78 ? 'A' : score >= 62 ? 'B' : 'C';
  }

  const api = { health, position, aim, fire, rank };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUAction = api;
})();
