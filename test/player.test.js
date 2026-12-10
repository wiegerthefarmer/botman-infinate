const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/player.js');

// A flat world: floors on rows 10 and 15 (40px apart), optional gaps and ladders.
function world({ gaps = [], ladders = [], speed = 4 } = {}) {
  const W = 40, H = 25, TILE = 8;
  const floors = { 10: true, 15: true, 24: true };
  return {
    TILE, W, H, speed, ladders,
    solid: (c, r) => !!floors[r] && c >= 0 && c < W && !gaps.some(([row, a, b]) => row === r && c >= a && c <= b),
  };
}
const NONE = {};
function run(p, env, inp, frames) {
  const events = [];
  for (let i = 0; i < frames; i++) events.push(...P.update(p, typeof inp === 'function' ? inp(i) : inp, env));
  return events;
}

test('walking moves 4px per step, one step every <speed> frames, alternating two poses', () => {
  const env = world({ speed: 4 });
  const p = P.create(100, 80, 1);
  const poses = [];
  for (let i = 0; i < 16; i++) { P.update(p, { right: true }, env); poses.push(P.pose(p).name); }
  assert.strictEqual(p.x, 116); // 4 steps in 16 frames
  const stepPoses = poses.filter((_, i) => i % 4 === 3);
  assert.deepStrictEqual(stepPoses, ['walk1', 'walk2', 'walk1', 'walk2']);
  run(p, env, NONE, 4);
  assert.strictEqual(P.pose(p).name, 'stand');
});

test('speed setting changes the step interval', () => {
  for (const speed of [1, 4, 8]) {
    const env = world({ speed });
    const p = P.create(100, 80, 1);
    run(p, env, { right: true }, 24);
    assert.strictEqual(p.x, 100 + 4 * Math.floor(24 / speed), 'speed ' + speed);
  }
});

test('running jump follows the fixed arc: 12px high, 44px long, 15 steps, lands where it started', () => {
  const env = world();
  const p = P.create(100, 80, 1);
  let minY = 80;
  const ys = [];
  run(p, env, (i) => { minY = Math.min(minY, p.y); ys.push(p.y); return i < 4 ? { right: true, fire: true } : NONE; }, 4 * 16);
  assert.strictEqual(80 - minY, 12);
  assert.strictEqual(p.x, 144);
  assert.strictEqual(p.y, 80);
  assert.strictEqual(p.state, 'stand');
});

test('no steering in the air', () => {
  const env = world();
  const a = P.create(100, 80, 1), b = P.create(100, 80, 1);
  run(a, env, (i) => (i < 4 ? { right: true, fire: true } : NONE), 60);
  run(b, env, (i) => (i < 4 ? { right: true, fire: true } : { left: true }), 60);
  assert.strictEqual(a.x, b.x);
});

test('fire alone jumps straight up', () => {
  const env = world();
  const p = P.create(100, 80, 1);
  run(p, env, (i) => (i < 4 ? { fire: true } : NONE), 4 * 16);
  assert.strictEqual(p.x, 100);
  assert.strictEqual(p.y, 80);
});

test('walking off an edge drops straight down; one floor is survivable', () => {
  const env = world({ gaps: [[10, 14, 16]] });
  const p = P.create(108, 80, 1); // edge of the gap that starts at x=112
  const ev = run(p, env, () => (p.state === 'stand' || p.state === 'walk') && p.y === 80 ? { right: true } : NONE, 200);
  assert.ok(ev.includes('land'));
  assert.ok(!ev.includes('died'));
  assert.strictEqual(p.y, 120);
  assert.strictEqual(p.x, 116); // fell straight down from where support ran out
});

test('a two-floor fall is fatal: tumble, then lie down, then done', () => {
  const env = world({ gaps: [[10, 14, 16], [15, 13, 17]] });
  const p = P.create(108, 80, 1);
  const ev = run(p, env, () => (p.state === 'stand' || p.state === 'walk') && p.y === 80 ? { right: true } : NONE, 400);
  assert.ok(ev.includes('died'));
  assert.ok(ev.includes('done'));
  assert.strictEqual(p.state, 'dead');
  assert.strictEqual(p.y, 192);
});

test('climbing moves 2px a step through four poses and stops at the floors', () => {
  const ladder = { x: 12, top: 10, bottom: 15 };
  const env = world({ ladders: [ladder] });
  const p = P.create(100, 120, 1);
  const seen = new Set();
  run(p, env, (i) => { seen.add(P.pose(p).name + P.pose(p).flip); return { up: true }; }, 4 * 30);
  assert.strictEqual(p.y, 80);
  assert.strictEqual(p.x, 100);
  assert.ok(seen.size >= 4);
  run(p, env, { right: true }, 4);
  assert.strictEqual(p.state, 'walk');
  assert.strictEqual(p.x, 104);
});
