// 戦場・指・主人公の座標変換。姿勢を変えても、照準と当たり判定は戦場の上に残す。
(function () {
  'use strict';

  function viewport(w, h, density, portrait) {
    const width = portrait ? 360 : 480, height = portrait ? 560 : 270;
    const scale = Math.min(w / width, h / height);
    const ratio = Math.min(portrait ? 2 : 3, density || 1);
    return { width, height, scale, ratio, portrait };
  }

  // 立ち上がりの終盤は横画面の下に隠れていた靴まで見える。接地後は靴底を基準にする。
  const PORTRAIT_HERO_SCALE = 0.8;
  const LANDSCAPE_HERO_SCALE = 1.05;

  function layer(portrait, ground) {
    const scale = portrait ? PORTRAIT_HERO_SCALE : LANDSCAPE_HERO_SCALE;
    return portrait ? { x: 9, y: 554 - Math.max(267, ground) * scale, scale }
      : { x: 67 * (1 - scale), y: 267 * (1 - scale), scale };
  }

  const world = (layer, [x, y]) => [layer.x + layer.scale * x, layer.y + layer.scale * y];
  const local = (layer, [x, y]) => [(x - layer.x) / layer.scale, (y - layer.y) / layer.scale];

  function pointer(rect, view, event, first) {
    const touch = event.pointerType === 'touch';
    const x = (event.clientX - rect.left) * view.width / rect.width;
    const y = (event.clientY - rect.top) * view.height / rect.height;
    const lift = touch && view.portrait && !first ? 40 / view.scale : 0;
    return {
      point: [Math.min(view.width, Math.max(0, x)), Math.min(view.height, Math.max(0, y - lift))],
      peek: view.portrait && y >= 400,
      ignore: touch && first && event.clientX < 24,
      assist: touch ? Math.max(15, 22 / view.scale) : 12,
    };
  }

  function enemy(slot, kind, view) {
    const { z } = slot;
    const height = { kiri: 34, koumori: 22, banjin: 56, kagerou: 60, boss: 118 }[kind];
    const boss = kind === 'boss';
    const size = boss ? 194 : Math.max(36 / view.scale, 40 + 75 * z);
    const x = boss ? 214 : 126 + (slot.x - 220) * 0.79;
    const y = boss ? 338 : 202 + z * 193;
    return { x, y, scale: size / (1.1 * height) };
  }

  const api = { viewport, layer, local, world, pointer, enemy };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.KUInput = api;
})();
