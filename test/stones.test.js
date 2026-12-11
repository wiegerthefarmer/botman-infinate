const test = require('node:test');
const assert = require('node:assert/strict');
const { step } = require('../src/stones');

test('stones bounce twice on a girder, roll off, and bounce on a lower floor', () => {
  const stone = { x: 20, y: 14, mode: 'fall', v: 45, spin: 0 };
  const solid = (column, row) => column >= 0 && column < 40
    && ((row === 5 && column < 12) || row === 15);
  let raised = false;
  let rolled = false;
  let impacts = 0;
  let lowerImpact = false;
  for (let frame = 0; frame < 360; frame++) {
    if (step(stone, 1 / 60, 8, 25, solid, () => 0.75)) {
      if (stone.y === 40) impacts++;
      if (stone.y === 120) { lowerImpact = stone.mode === 'bounce'; break; }
    }
    if (impacts && stone.y < 40) raised = true;
    if (stone.mode === 'roll') rolled = true;
  }
  assert.equal(impacts, 3);
  assert.ok(raised && rolled && lowerImpact);
});
