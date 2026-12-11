// Rules 9 stone motion. A stone's y coordinate is the bottom of its sprite.
(function (root) {
  'use strict';

  function step(stone, dt, tile, rows, solid, random) {
    if (stone.mode === 'roll') {
      stone.x += stone.vx * dt;
      stone.spin += Math.abs(stone.vx) * dt;
      if (!solid(Math.floor(stone.x / tile), stone.y / tile)) stone.mode = 'fall';
      return false;
    }

    const before = stone.y;
    stone.x += (stone.vx || 0) * dt;
    stone.spin += Math.abs(stone.vx || 0) * dt;
    if (stone.mode === 'bounce') {
      stone.vy += (stone.v * stone.v / 13) * dt;
      stone.y += stone.vy * dt;
      if (stone.vy <= 0) return false;
    } else {
      stone.y += stone.v * 1.5 * dt;
    }

    const column = Math.floor(stone.x / tile);
    for (let row = Math.max(0, Math.ceil(before / tile)); row < rows && row * tile <= stone.y; row++) {
      if (!solid(column, row)) continue;
      const falling = stone.mode === 'fall';
      stone.y = row * tile;
      const rebound = falling ? stone.v * 0.85 : stone.rebound * 0.48;
      stone.vx ||= (random() < 0.5 ? -1 : 1) * stone.v;
      stone.rebound = rebound;
      if (rebound >= stone.v * 0.3) {
        stone.mode = 'bounce';
        stone.vy = -rebound;
      } else stone.mode = 'roll';
      return true;
    }
    return false;
  }

  const api = { step };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Stones = api;
})(typeof window !== 'undefined' ? window : globalThis);
