const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/level.js');

test('the same level number always builds the same layout', () => {
  assert.deepStrictEqual(L.generateLevel(7), L.generateLevel(7));
});

test('levels 1-1000 are valid: every bolt reachable, every floor joined by a ladder', () => {
  for (let n = 1; n <= 1000; n++) {
    const lv = L.generateLevel(n);
    assert.ok(L.validate(lv), 'level ' + n);
    for (const b of lv.bolts) assert.ok(lv.solid[b.floor][b.x], 'bolt over a girder, level ' + n);
  }
});

test('no gap is wider than the player can jump, and the bottom floor is whole', () => {
  for (let n = 1; n <= 300; n++) {
    const lv = L.generateLevel(n);
    assert.ok(lv.solid[L.FLOORS[0]].every(Boolean));
    for (const r of L.FLOORS) {
      let run = 0;
      const lifts = lv.lifts || [];
      const inShaft = (x) => lifts.length > 1 && x >= Math.min(...lifts.map((l) => l.x)) && x <= Math.max(...lifts.map((l) => l.x));
      for (let x = 0; x < L.W; x++) {
        run = lv.solid[r][x] || inShaft(x) ? 0 : run + 1;
        assert.ok(run <= L.MAX_GAP, `gap of ${run} on row ${r}, level ${n}`);
      }
    }
  }
});

test('difficulty rises with the level', () => {
  const a = L.difficulty(1), b = L.difficulty(12);
  assert.ok(b.sparkInterval < a.sparkInterval);
  assert.ok(b.crawlers > a.crawlers);
});

test('styles rotate and every feature shows up', () => {
  const seen = { ledges: 0, chains: 0, lifts: 0, vanish: 0, bridge: 0, longLadders: 0 };
  for (let n = 1; n <= 50; n++) {
    const lv = L.generateLevel(n);
    assert.strictEqual(lv.style, L.STYLES[(n - 1) % L.STYLES.length]);
    seen.ledges += lv.ledges.length;
    seen.chains += lv.ladders.filter((l) => l.rope).length;
    seen.lifts += lv.lifts.length;
    seen.vanish += lv.effects.filter((e) => e.type === 'vanish').length;
    seen.bridge += lv.effects.filter((e) => e.type === 'bridge').length;
    seen.longLadders += lv.ladders.filter((l) => !l.rope && l.bottom - l.top > 5).length;
  }
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, k);
});

test('booby traps never cut off a bolt, even if they all go off', () => {
  for (let n = 1; n <= 200; n++) {
    const lv = L.generateLevel(n);
    const worst = lv.solid.map((row) => row.slice());
    for (const e of lv.effects) if (e.type === 'vanish') L.applyEffect(worst, e);
    const seen = L.reachable(lv, worst);
    for (const b of lv.bolts) assert.ok(seen.has(b.floor + ',' + b.x), 'level ' + n);
  }
});

test('no dead ends: from every reachable spot you can get back to the start', () => {
  let poles = 0, chains = 0;
  for (let n = 1; n <= 200; n++) {
    const lv = L.generateLevel(n);
    poles += lv.ladders.filter((l) => l.pole).length;
    chains += lv.ladders.filter((l) => l.rope).length;
    const worst = lv.solid.map((row) => row.slice());
    for (const e of lv.effects) if (e.type === 'vanish') L.applyEffect(worst, e);
    const { seen, home } = L.reachable(lv, worst, true);
    for (const k of seen) assert.ok(home.has(k), `level ${n}: stuck at ${k}`);
  }
  assert.ok(poles > 0 && chains > 0);
});

test('every chain, pole, ladder and lift can be got onto', () => {
  for (let n = 1; n <= 300; n++) {
    const lv = L.generateLevel(n);
    const seen = L.reachable(lv);
    const at = (r, c) => [-1, 0, 1].some((dx) => seen.has(r + ',' + (c + dx)));
    for (const l of lv.ladders) {
      if (l.rope) assert.ok(at(l.bottom + 1, l.x) || at(l.bottom + 2, l.x), `level ${n}: chain at ${l.x}`);
      else if (l.pole) assert.ok(at(l.top, l.x), `level ${n}: pole at ${l.x}`);
      else assert.ok(at(l.top, l.x) || at(l.bottom, l.x), `level ${n}: ladder at ${l.x}`);
    }
  }
});

test('every level has a name that fits the status line, the same each time', () => {
  for (let n = 1; n <= 500; n++) {
    const lv = L.generateLevel(n);
    assert.match(lv.name, /^[A-Z0-9 ,.!?'&-]{3,16}$/, `level ${n}: ${lv.name}`);
    assert.strictEqual(L.generateLevel(n).name, lv.name);
  }
  assert.strictEqual(L.generateLevel(1).name, 'FIRST SHIFT');
});

test('endless mode: every new floor joins the one below by a ladder, and can be crossed', () => {
  let below = new Array(40).fill(true);
  for (let i = 0; i < 200; i++) {
    const f = L.endlessFloor(1234 + i * 7919, i, below);
    assert.ok(f.ladders.length >= 1, 'floor ' + i + ' has a ladder');
    for (const c of f.ladders) assert.ok(f.solid[c] && below[c], 'floor ' + i + ': ladder on solid tiles both ends');
    // no gap wider than a jump
    let run = 0;
    for (const t of f.solid) { run = t ? 0 : run + 1; assert.ok(run <= L.MAX_GAP, 'floor ' + i + ': gap too wide'); }
    for (const c of f.bolts) assert.ok(f.solid[c]);
    // the same seed makes the same floor
    assert.deepStrictEqual(L.endlessFloor(1234 + i * 7919, i, below), f);
    below = f.solid;
  }
});
