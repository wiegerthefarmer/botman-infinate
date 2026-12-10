// Procedural level generation for Boltwalker.
// Works in the browser (window.Level) and in Node (module.exports) so it can be tested.
(function (root) {
  'use strict';

  const W = 40;          // tiles across
  const H = 25;          // tiles down
  const TILE = 8;        // pixels per tile: one C64 character cell
  const FLOORS = [24, 19, 14, 9, 4]; // girder rows, bottom to top
  const MAX_GAP = 3;     // widest gap the player can always jump

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Deterministic seed for a level number, so level N is always the same layout.
  function seedFor(level) {
    let h = (2166136261 ^ level) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    return (h ^ (h >>> 16)) >>> 0;
  }

  function difficulty(level) {
    return {
      maxGapsPerFloor: Math.min(1 + Math.ceil(level / 2), 5),
      laddersPerFloor: level <= 3 ? 2 : 1,
      bolts: 8 + Math.min(level, 12),
      crawlers: Math.min(5, Math.floor((level - 1) / 2)),
      crawlerSpeed: Math.min(18 + level * 2.5, 40), // pixels per second
      sparkInterval: Math.max(1.3, 4.5 - level * 0.3), // seconds between new sparks
      // Sparks drift in, then turn and dive at the player when lined up, 1.5x faster.
      sparkSpeed: Math.min(30 + level * 3, 70), // pixels per second, before turning
      maxSparks: Math.min(1 + Math.floor((level - 1) / 3), 4),
    };
  }

  function build(level, seed) {
    const rnd = mulberry32(seed);
    const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const d = difficulty(level);

    const solid = Array.from({ length: H }, () => new Array(W).fill(false));
    for (const r of FLOORS) for (let x = 0; x < W; x++) solid[r][x] = true;

    // Punch gaps in every floor except the bottom one. Each gap keeps at least
    // two solid tiles on both sides so there is always somewhere to land.
    for (let i = 1; i < FLOORS.length; i++) {
      const r = FLOORS[i];
      const n = ri(1, d.maxGapsPerFloor);
      for (let g = 0; g < n; g++) {
        const w = ri(2, MAX_GAP);
        const x0 = ri(3, W - 3 - w);
        let clear = true;
        for (let x = x0 - 2; x < x0 + w + 2; x++) if (!solid[r][x]) clear = false;
        if (!clear) continue;
        for (let x = x0; x < x0 + w; x++) solid[r][x] = false;
      }
    }

    // Ladders join each floor to the one above. Never stack two ladders in one
    // column, and keep ladders in the same span apart.
    const ladders = [];
    const usedCols = new Set();
    for (let i = 0; i < FLOORS.length - 1; i++) {
      const bottom = FLOORS[i], top = FLOORS[i + 1];
      const want = d.laddersPerFloor;
      const placed = [];
      for (let tries = 0; tries < 400 && placed.length < want; tries++) {
        const c = ri(2, W - 3);
        if (!solid[bottom][c] || !solid[top][c] || !solid[top][c - 1] || !solid[top][c + 1]) continue;
        if (usedCols.has(c) || usedCols.has(c - 1) || usedCols.has(c + 1)) continue;
        if (placed.some((p) => Math.abs(p - c) < 8)) continue;
        placed.push(c);
      }
      for (const c of placed) {
        ladders.push({ x: c, top, bottom });
        usedCols.add(c);
      }
    }

    const start = { x: rnd() < 0.5 ? 2 : W - 3, row: FLOORS[0] };

    // Bolts sit one tile above a solid girder tile.
    const bolts = [];
    const taken = new Set();
    for (let tries = 0; tries < 2000 && bolts.length < d.bolts; tries++) {
      const r = FLOORS[ri(0, FLOORS.length - 1)];
      const c = ri(1, W - 2);
      const key = r * W + c;
      if (!solid[r][c] || taken.has(key)) continue;
      if (ladders.some((l) => l.x === c && r >= l.top && r <= l.bottom)) continue;
      if (r === start.row && Math.abs(c - start.x) < 4) continue;
      taken.add(key);
      bolts.push({ x: c, row: r - 1, floor: r });
    }

    // Crawlers patrol solid runs on the upper floors.
    const crawlers = [];
    const runs = [];
    for (let i = 1; i < FLOORS.length; i++) {
      const r = FLOORS[i];
      let s = -1;
      for (let x = 0; x <= W; x++) {
        const on = x < W && solid[r][x];
        if (on && s < 0) s = x;
        if (!on && s >= 0) { if (x - s >= 6) runs.push({ row: r, from: s, to: x - 1 }); s = -1; }
      }
    }
    for (let i = 0; i < d.crawlers && runs.length; i++) {
      const run = runs.splice(ri(0, runs.length - 1), 1)[0];
      const minX = run.from * TILE + 6, maxX = (run.to + 1) * TILE - 6; // crawler half-width
      crawlers.push({
        row: run.row, minX, maxX,
        x: minX + rnd() * (maxX - minX),
        dir: rnd() < 0.5 ? -1 : 1,
        speed: d.crawlerSpeed,
      });
    }

    return {
      level, seed, W, H, TILE, FLOORS,
      solid, ladders, bolts, crawlers, start,
      sparkInterval: d.sparkInterval,
      sparkSpeed: d.sparkSpeed,
      maxSparks: d.maxSparks,
    };
  }

  // Breadth-first search over (row, column) standing spots: walk, hop gaps of
  // up to MAX_GAP tiles, climb ladders, and drop one floor through a gap.
  // Returns the set of reachable spots as "row,col" strings.
  function reachable(lv) {
    const { solid, ladders, start } = lv;
    const seen = new Set();
    const q = [[start.row, start.x]];
    const visit = (r, c) => {
      const k = r + ',' + c;
      if (c < 0 || c >= W || !solid[r][c] || seen.has(k)) return;
      seen.add(k); q.push([r, c]);
    };
    seen.add(start.row + ',' + start.x);
    while (q.length) {
      const [r, c] = q.shift();
      for (let dx = -(MAX_GAP + 1); dx <= MAX_GAP + 1; dx++) {
        if (dx === 0) continue;
        const step = Math.sign(dx);
        let gap = true;
        for (let x = c + step; x !== c + dx; x += step) if (x < 0 || x >= W || solid[r][x]) gap = false;
        if (Math.abs(dx) === 1 || gap) visit(r, c + dx);
      }
      for (const l of ladders) {
        if (l.x !== c) continue;
        if (l.bottom === r) visit(l.top, c);
        if (l.top === r) visit(l.bottom, c);
      }
      // Walk off an edge into a gap and land on the floor below.
      const fi = FLOORS.indexOf(r);
      if (fi > 0) {
        for (const dx of [-1, 1]) {
          const x = c + dx;
          if (x >= 0 && x < W && !solid[r][x]) visit(FLOORS[fi - 1], x);
        }
      }
    }
    return seen;
  }

  function validate(lv) {
    const seen = reachable(lv);
    if (lv.ladders.length < FLOORS.length - 1) return false;
    for (let i = 0; i < FLOORS.length - 1; i++) {
      if (!lv.ladders.some((l) => l.bottom === FLOORS[i])) return false;
    }
    return lv.bolts.length > 0 && lv.bolts.every((b) => seen.has(b.floor + ',' + b.x));
  }

  function generateLevel(level, seed) {
    let s = seed === undefined ? seedFor(level) : seed >>> 0;
    for (let attempt = 0; attempt < 50; attempt++) {
      const lv = build(level, s);
      if (validate(lv)) return lv;
      s = (s + 0x9e3779b9) >>> 0;
    }
    throw new Error('Could not generate a valid level ' + level);
  }

  const api = { W, H, TILE, FLOORS, MAX_GAP, seedFor, difficulty, generateLevel, validate, reachable };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Level = api;
})(typeof window !== 'undefined' ? window : globalThis);
