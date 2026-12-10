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
      for (let x = 0; x < L.W; x++) {
        run = lv.solid[r][x] ? 0 : run + 1;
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
