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

test('walking moves 4px per step, one step every <speed> frames, the classic two-step stride', () => {
  const env = world({ speed: 4 });
  const p = P.create(100, 80, 1);
  const poses = [];
  for (let i = 0; i < 16; i++) { P.update(p, { right: true }, env); poses.push(P.pose(p).name); }
  assert.strictEqual(p.x, 116); // 4 steps in 16 frames
  const stepPoses = poses.filter((_, i) => i % 4 === 3);
  assert.deepStrictEqual(stepPoses, ['walk2', 'walk1', 'walk2', 'walk1']);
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
  const ev = run(p, env, () => (p.state === 'stand' || p.state === 'walk') && p.y === 80 ? { right: true } : NONE, 700);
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

test('a fatal landing on a middle floor still plunges to the bottom before lying dazed', () => {
  const env = world({ gaps: [[10, 14, 16]] }); // two floors of drop is impossible here, so start higher
  const p = P.create(116, 40, 1);
  p.state = 'fall'; p.fallDist = 0;
  const ev = run(p, env, NONE, 900);
  assert.ok(ev.includes('died'));
  assert.ok(ev.includes('dazed'));
  assert.strictEqual(p.y, 192); // bottom of the screen, not the floor it hit
});

test('being shot: bounces off each girder it falls onto, falls through, lies dazed at the bottom', () => {
  const env = world();               // floors on rows 10, 15 and 24
  const p = P.create(100, 80, 1);
  assert.ok(P.kill(p, 'shot'));
  assert.ok(!P.alive(p));
  const ev = [];
  const rotations = new Set();
  for (let i = 0; i < 1200; i++) { ev.push(...P.update(p, NONE, env)); rotations.add(P.pose(p).rot); }
  assert.strictEqual(ev.filter((e) => e === 'bounce').length, 2); // the girder on row 15, then the bottom
  assert.deepStrictEqual(ev.filter((e) => e === 'dazed' || e === 'done'), ['dazed', 'done']);
  assert.strictEqual(p.y, 192);
  assert.strictEqual(rotations.size, 4); // spun through all four tumble frames
  assert.ok(P.pose(p).name.startsWith('lie'));
});

test('a tumble falls straight through gaps without bouncing', () => {
  const env = world({ gaps: [[15, 10, 16]] }); // nothing to hit on row 15 under x=100
  const p = P.create(100, 80, 1);
  P.kill(p, 'shot');
  const ev = run(p, env, NONE, 1200);
  assert.strictEqual(ev.filter((e) => e === 'bounce').length, 1); // only the bottom
});

test('jumping off a ladder part-way up', () => {
  const ladder = { x: 12, top: 10, bottom: 15 };
  const env = world({ ladders: [ladder] });
  const p = P.create(100, 120, 1);
  run(p, env, { up: true }, 4 * 4);               // 8px up the ladder
  assert.strictEqual(p.state, 'climb');
  assert.strictEqual(p.y, 112);
  const ev = run(p, env, (i) => (i < 4 ? { right: true, fire: true } : NONE), 4 * 40);
  assert.ok(ev.includes('jump'));
  assert.ok(ev.includes('land'));
  assert.strictEqual(p.y, 120);                    // peaked 20px under the floor above, sank and landed below
  assert.ok(p.x > 100);
  // fire alone does nothing on a ladder; up + fire hops straight up
  const q = P.create(100, 120, 1);
  run(q, env, { up: true }, 4 * 8);
  run(q, env, { fire: true }, 8);
  assert.strictEqual(q.state, 'climb');
  run(q, env, (i) => (i < 4 ? { up: true, fire: true } : NONE), 8);
  assert.strictEqual(q.state, 'jump');
  assert.strictEqual(q.x, 100);
});

test('a sideways jump that gets the feet within 12px under a floor climbs up onto it', () => {
  const ladder = { x: 12, top: 10, bottom: 15 };
  const env = world({ ladders: [ladder] });
  const p = P.create(100, 120, 1);
  run(p, env, { up: true }, 4 * 8);               // 16px up: the jump peaks 12px under the floor at y=80
  const ev = run(p, env, (i) => (i < 4 ? { right: true, fire: true } : NONE), 4 * 40);
  assert.ok(ev.includes('catch'));
  assert.strictEqual(p.y, 80);
  assert.strictEqual(p.state, 'stand');
});

test('on a ladder just under a floor, left or right steps off and climbs up through it', () => {
  const ladder = { x: 12, top: 10, bottom: 15 };
  const env = world({ ladders: [ladder] });
  for (const below of [2, 6, 12]) {
    const p = P.create(100, 120, 1);
    run(p, env, { up: true }, 4 * ((40 - below) / 2)); // stop `below` px under the floor at y=80
    assert.strictEqual(p.y, 80 + below);
    run(p, env, { right: true }, 4 * (below / 2 + 2));
    assert.strictEqual(p.y, 80, 'from ' + below + 'px below');
    assert.ok(p.x > 100);
  }
  // further down, left/right does nothing on a ladder
  const q = P.create(100, 120, 1);
  run(q, env, { up: true }, 4 * 10);              // 20px under the floor
  run(q, env, { right: true }, 16);
  assert.strictEqual(q.state, 'climb');
  assert.strictEqual(q.x, 100);
});

test('a tap shorter than one step still moves one step', () => {
  const env = world({ speed: 8 });
  const p = P.create(100, 80, 1);
  P.update(p, { right: true, tapX: 1 }, env); // pressed and released within one frame
  run(p, env, NONE, 16);
  assert.strictEqual(p.x, 104);
});

test('a new life assembles and cheers before it can move', () => {
  const env = world();
  const p = P.create(100, 80, 1, true);
  run(p, env, { right: true }, P.ARRIVE_FRAMES - 1);
  assert.strictEqual(p.x, 100);
  assert.strictEqual(P.pose(p).name, 'cheer');
  run(p, env, { right: true }, 12);
  assert.ok(p.x > 100);
});

test('a chain climbs you up on its own and ignores down; it sets you on the girder above', () => {
  const chain = { x: 12, top: 10, bottom: 13, rope: true }; // hangs from the floor at y=80 down to y=104
  const env = world({ ladders: [chain] });
  const p = P.create(100, 120, 1);                  // floor 16px below the chain's end
  run(p, env, { up: true }, 4);                     // reach up and grab it
  assert.strictEqual(p.state, 'climb');
  const y0 = p.y;
  run(p, env, { down: true }, 8);                   // down does nothing: it keeps climbing
  assert.ok(p.y < y0);
  assert.ok(P.pose(p).name.startsWith('rope'));
  run(p, env, NONE, 4 * 20);
  assert.strictEqual(p.state, 'stand');
  assert.strictEqual(p.y, 80);
  // a chain can't be climbed down from the top: down just lies flat on the girder
  run(p, env, { down: true }, 8);
  assert.strictEqual(p.state, 'crouch');
  assert.strictEqual(p.y, 80);
});

test('down on a bare girder lies flat for as long as it is held, two pixels high', () => {
  const env = world({});
  const p = P.create(100, 120, 1);
  run(p, env, { down: true }, 8);
  assert.strictEqual(p.state, 'crouch');
  assert.strictEqual(P.height(p), 2);
  assert.strictEqual(P.pose(p).name, 'lie1');
  run(p, env, { down: true, right: true }, 4);       // can't crawl: walking gets it up
  assert.notStrictEqual(p.state, 'crouch');
  run(p, env, { down: true }, 8);
  run(p, env, NONE, 4);                              // letting go gets it up
  assert.strictEqual(p.state, 'stand');
  assert.strictEqual(P.height(p), P.PH);
});

test('a pole slides you down on its own, cannot be climbed up, and is no fall', () => {
  const pole = { x: 12, top: 10, bottom: 15, pole: true };
  const env = world({ ladders: [pole] });
  const p = P.create(100, 80, 1);
  const ev = run(p, env, (i) => (i < 4 ? { down: true } : NONE), 4 * 30);
  assert.ok(ev.includes('pole'));
  assert.ok(!ev.includes('died'));
  assert.strictEqual(p.y, 120);
  assert.strictEqual(p.state, 'stand');
  run(p, env, { up: true }, 16);                    // no climbing back up
  assert.strictEqual(p.y, 120);
});

test('jumping at a chain catches it, sideways or straight up, even when its end is 16px up', () => {
  const chain = { x: 12, top: 10, bottom: 13, rope: true }; // end at y=104; the floor is at y=120
  const env = world({ ladders: [chain] });
  const up = P.create(100, 120, 1);
  const ev = run(up, env, (i) => (i < 4 ? { fire: true } : NONE), 4 * 6);
  assert.ok(ev.includes('catch'));
  assert.strictEqual(up.state, 'climb');
  const side = P.create(84, 120, 1);
  const ev2 = run(side, env, (i) => (i < 4 ? { right: true, fire: true } : NONE), 4 * 8);
  assert.ok(ev2.includes('catch'));
  assert.strictEqual(side.x, 100);
});

test('a moving ladder can be grabbed from the girder tile beside it', () => {
  const lift = { x: 12, top: 12, bottom: 16, lift: true }; // spans y 96..128
  const env = world({ ladders: [lift] });
  const p = P.create(92, 120, 1);                    // 8px left of its centre
  run(p, env, { up: true }, 4);
  assert.strictEqual(p.state, 'climb');
  assert.strictEqual(p.x, 100);
});

test('the screen edges join up like a tunnel: walking off one side comes in at the other', () => {
  const env = world({});
  const p = P.create(12, 120, -1);           // near the left edge, facing left
  run(p, env, { left: true }, 4 * 4);        // four steps left
  assert.strictEqual(p.state === 'walk' || p.state === 'stand', true);
  assert.ok(p.x > 300, 'came in on the right: ' + p.x);
  assert.strictEqual(p.y, 120);              // still on the floor, no fall
  run(p, env, { right: true }, 4 * 6);       // and back out the other way
  assert.strictEqual(p.x, 20);                // 316 + 6 steps of 4 = 340, which is 20 on the left
});

test('jumping straight up off a moving ladder catches it again on the way down', () => {
  const lift = { x: 12, top: 12, bottom: 16, lift: true }; // spans y 96..128, in mid-air
  const env = world({ ladders: [lift] });
  const p = P.create(100, 112, 1);
  Object.assign(p, { state: 'climb', ladder: lift });
  const ev = run(p, env, (i) => (i < 4 ? { up: true, fire: true } : NONE), 4 * 20);
  assert.ok(ev.includes('jump'), 'it jumped');
  assert.ok(ev.includes('catch'), 'and caught the ladder again');
  assert.strictEqual(p.state, 'climb');
  assert.strictEqual(p.ladder, lift);
});

test('jumping straight up at a ladder grabs it', () => {
  const ladder = { x: 12, top: 10, bottom: 15 };   // from the floor at y=80 down to y=120
  const env = world({ ladders: [ladder] });
  const p = P.create(98, 120, 1);                  // a little off its middle
  const ev = run(p, env, (i) => (i < 4 ? { fire: true } : NONE), 4 * 20);
  assert.ok(ev.includes('jump'));
  assert.ok(ev.includes('catch'));
  assert.strictEqual(p.state, 'climb');
  assert.strictEqual(p.x, 100);                    // pulled onto the ladder
});

test('holding a diagonal on a ladder keeps climbing and steps off at the floor it passes', () => {
  const ladder = { x: 12, top: 5, bottom: 15 };    // y 40..120, passing through the floor at y=80
  const env = world({ ladders: [ladder] });
  // up and right from the bottom: climbs (doesn't let go mid-way), steps off onto the floor it passes
  const p = P.create(100, 120, 1);
  run(p, env, { up: true }, 4 * 2);
  assert.strictEqual(p.state, 'climb');
  for (let i = 0; i < 40 && p.state === 'climb'; i++) run(p, env, { up: true, right: true }, 4);
  run(p, env, NONE, 4 * 8);                        // it finishes pulling itself up
  assert.strictEqual(p.state, 'stand');
  assert.strictEqual(p.y, 80, 'on the floor it passed');
  assert.ok(p.x > 100, 'and off to the right');
  // down and right from above that floor: steps off once level with it, not back up
  const q = P.create(100, 80, 1);
  Object.assign(q, { state: 'climb', ladder, y: 56 });
  for (let i = 0; i < 40 && q.state === 'climb'; i++) run(q, env, { down: true, right: true }, 4);
  assert.strictEqual(q.y, 80, 'on the floor below');
  assert.ok(q.x > 100);
});

test('jumping straight up to the edge of a floor climbs onto it', () => {
  // the floor at y=120 starts at x=104; below its edge, a step 16px lower (more than a jump's height)
  const env = world({ gaps: [[15, 0, 12]] });
  env.solid = ((orig) => (c, r) => orig(c, r) || (r === 17 && c <= 13))(env.solid);
  const p = P.create(102, 136, 1);                  // on the step, just under the higher floor's edge
  run(p, env, (i) => (i < 4 ? { fire: true } : NONE), 4 * 20);
  assert.strictEqual(p.state, 'stand');
  assert.strictEqual(p.y, 120, 'climbed onto the floor above');
});

test('a moving ladder is caught by walking into it, jumping into it or falling past it', () => {
  const lift = { x: 12, top: 12, bottom: 16, lift: true }; // spans y 96..128
  const env = world({ ladders: [lift], gaps: [[10, 11, 13], [15, 11, 13]] }); // a shaft through the floors at y=80 and 120
  // walking off the edge of the floor into the shaft
  const walker = P.create(84, 120, 1);
  run(walker, env, { right: true }, 4 * 4);
  assert.strictEqual(walker.state, 'climb', 'walked onto it');
  assert.strictEqual(walker.ladder, lift);
  // a sideways jump that doesn't pass its exact middle
  const jumper = P.create(76, 120, 1);
  const ev = run(jumper, env, (i) => (i < 4 ? { right: true, fire: true } : NONE), 4 * 12);
  assert.ok(ev.includes('catch'), 'jumped onto it');
  assert.strictEqual(jumper.ladder, lift);
  // falling down past it from above
  const faller = P.create(100, 72, 1);
  faller.state = 'fall'; faller.fallDist = 0;
  run(faller, env, NONE, 4 * 12);
  assert.strictEqual(faller.state, 'climb', 'caught while falling');
  assert.strictEqual(faller.ladder, lift);
});

test('rules 3: a hill in the floor is walked up and down, one row a tile', () => {
  const W = 40, TILE = 8;
  // the floor at row 15, bent up a row over columns 12..17
  const solid = (c, r) => c >= 0 && c < W && ((r === 15 && (c < 12 || c > 17)) || (r === 14 && c >= 12 && c <= 17) || r === 24);
  const env = { TILE, W, H: 25, speed: 4, ladders: [], solid, rules: 3 };
  const p = P.create(80, 120, 1);
  const ys = [];
  for (let i = 0; i < 4 * 20; i++) { P.update(p, { right: true }, env); ys.push(p.y); }
  assert.ok(ys.includes(112), 'walked up onto the hill');
  assert.strictEqual(p.y, 120, 'and down the other side');
  assert.ok(p.state === 'walk' || p.state === 'stand', 'without falling: ' + p.state);
  // under rules 2 the same hill is a wall to jump onto, not a slope
  const q = P.create(80, 120, 1);
  for (let i = 0; i < 4 * 20; i++) P.update(q, { right: true }, { ...env, rules: 2 });
  assert.ok(!q.y || q.y !== 112);
});

test('rules 10 hard landings damage legs and reduce walking speed by a quarter', () => {
  const env = { ...world(), rules: 10 };
  const p = P.create(100, 24, 1);
  p.state = 'fall';
  assert.ok(run(p, env, NONE, 60).includes('injured'));
  assert.strictEqual(p.y, 80);
  assert.strictEqual(p.damagedLegs, true);
  run(p, env, { right: true }, 16);
  assert.strictEqual(p.x, 112);
  p.y = 24;
  p.state = 'fall';
  p.fallDist = 0;
  assert.ok(run(p, env, NONE, 60).includes('died'));
});

test('rules 10 can catch a ladder or rope with Up during a long fall or tumble', () => {
  for (const rope of [false, true]) {
    const ladder = { x: 12, top: 10, bottom: 15, rope };
    for (const state of ['fall', 'tumble']) {
      const p = P.create(100, 90, 1);
      p.state = state;
      p.phase = 'plunge';
      p.fallDist = 70;
      const env = { ...world({ ladders: [ladder] }), rules: 10 };
      const events = run(p, env, { up: true }, 2);
      assert.strictEqual(p.state, 'climb');
      assert.strictEqual(p.ladder, ladder);
      assert.strictEqual(p.fallDist, 0);
      assert.strictEqual(events.includes('rescued'), state === 'tumble');
    }
  }
});

test('each level of jump boots increases jump height and distance', () => {
  const leaps = [0, 1, 2, 3].map((jumpBoots) => {
    const p = P.create(100, 120, 1);
    const env = { ...world({ speed: 1 }), jumpBoots };
    P.update(p, { right: true, firePressed: true }, env);
    run(p, env, NONE, 6);
    return [p.x, p.y];
  });
  for (let i = 1; i < leaps.length; i++) {
    assert.ok(leaps[i][0] > leaps[i - 1][0]);
    assert.ok(leaps[i][1] < leaps[i - 1][1]);
  }
});

test('the rotor slows and steers a fall without adding lift', () => {
  const glide = (rotorLevel) => {
    const p = P.create(100, 20, 1);
    p.state = 'fall';
    p.fallDist = 64;
    const env = { ...world(), rules: 10, rotorLevel };
    for (let i = 0; i < 16; i++) {
      const y = p.y;
      P.update(p, { fire: true, right: true }, env);
      assert.ok(p.y >= y);
    }
    return p;
  };
  const standard = glide(0), rotor = glide(1), stacked = glide(3);
  assert.strictEqual(standard.x, 100);
  assert.ok(rotor.x > standard.x && rotor.y < standard.y);
  assert.ok(stacked.x > rotor.x && stacked.y < rotor.y);
  assert.strictEqual(rotor.fallDist, 0);
});

test('a rotor recovers a fall tumble but a bullet hit still needs a shield or a grab', () => {
  const env = { ...world(), rules: 10, rotorLevel: 1 };
  for (const cause of ['fall', 'shot']) {
    const p = P.create(100, 72, 1);
    P.kill(p, cause);
    p.phase = 'plunge';
    const events = run(p, env, { fire: true }, 24);
    assert.strictEqual(events.includes('rescued'), cause === 'fall');
    if (cause === 'fall') {
      assert.strictEqual(p.state, 'stand');
      assert.strictEqual(p.y, 80);
      assert.strictEqual(p.damagedLegs, false);
    }
  }
});

test('rules 11 ladder grabs only rescue tumbles caused by a fall', () => {
  const ladder = { x: 12, top: 10, bottom: 15 };
  const env = { ...world({ ladders: [ladder] }), rules: 11 };
  for (const cause of ['fall', 'shot']) {
    const p = P.create(100, 90, 1);
    P.kill(p, cause);
    p.phase = 'plunge';
    const events = run(p, env, { up: true, fire: true }, 2);
    assert.strictEqual(events.includes('rescued'), cause === 'fall');
    assert.strictEqual(p.state, cause === 'fall' ? 'climb' : 'tumble');
  }
});

test('rules 12 warns on hard falls and starts a tumble in midair past 56 pixels', () => {
  const env = { ...world(), rules: 12, solid: (_, row) => row === 24 };
  const p = P.create(100, 80, 1);
  p.state = 'fall';
  run(p, env, NONE, 46);
  assert.strictEqual(p.fallDist, 46);
  assert.strictEqual(p.state, 'fall');
  const events = run(p, env, NONE, 12);
  assert.ok(events.includes('died'));
  assert.strictEqual(p.state, 'tumble');
  assert.strictEqual(p.phase, 'spin');
  assert.strictEqual(p.y, 138);
});

test('rules 12 measures a jump that becomes a drop from the top of its arc', () => {
  const env = { ...world({ speed: 1 }), rules: 12, solid: (_, row) => row === 24 };
  const p = P.create(100, 80, 1);
  p.state = 'jump';
  p.jumpFrom = p.jumpTop = 80;
  run(p, env, NONE, 21);
  assert.strictEqual(p.state, 'fall');
  assert.strictEqual(p.y, 92);
  assert.strictEqual(p.fallDist, 24); // 12px up to the apex, then 24px down
});

test('a docking lift pauses flush with the platform and can be boarded from the edge', () => {
  const lift = { x: 12, y: 94, h: 24, minY: 80, maxY: 120, dir: 1, lift: true, docks: true };
  const env = { ...world({ ladders: [lift], speed: 1 }), rules: 12 };
  const p = P.create(110, 120, 1);
  P.moveLift(lift, p, 8);
  assert.strictEqual(lift.y + lift.h, 120);
  P.moveLift(lift, p, 8);
  assert.strictEqual(lift.y + lift.h, 120);
  P.update(p, { up: true }, env);
  assert.strictEqual(p.ladder, lift);
  assert.strictEqual(p.state, 'climb');
});

test('rules 12: walking off one floor is safe, jumping off it down to the next damages the legs', () => {
  // floor on row 10 ends at column 14; the next floor down is row 15 (40px below)
  const env = { ...world({ gaps: [[10, 15, 39]], speed: 1 }), rules: 12 };
  const walker = P.create(116, 80, 1);
  const walked = run(walker, env, { right: true }, 60);
  assert.ok(walked.includes('land') && !walked.includes('injured'));
  assert.strictEqual(walker.y, 120);
  assert.strictEqual(walker.damagedLegs, false);

  const jumper = P.create(116, 80, 1);
  const jumped = run(jumper, env, (i) => (i === 0 ? { right: true, fire: true } : NONE), 80);
  assert.ok(jumped.includes('injured'));
  assert.strictEqual(jumper.y, 120);
  assert.strictEqual(jumper.damagedLegs, true);
});

test('rules 12: jump boots height does not count toward a fall', () => {
  const env = { ...world({ gaps: [[10, 15, 39]], speed: 1 }), rules: 12, jumpBoots: 2 };
  const p = P.create(116, 80, 1);
  run(p, env, (i) => (i === 0 ? { right: true, fire: true } : NONE), 80);
  assert.strictEqual(p.y, 120);
  assert.strictEqual(p.state, 'stand');
  assert.strictEqual(p.damagedLegs, true); // the same as a jump without boots, not a tumble
});

test('climbing up a ladder cycles the arms-up frames; climbing down holds both hands up and slides', () => {
  const ladder = { x: 12, top: 10, bottom: 15 };
  const env = { ...world({ ladders: [ladder], speed: 1 }), rules: 12 };
  const p = P.create(100, 120, 1);
  const up = new Set();
  for (let i = 0; i < 8; i++) { P.update(p, { up: true }, env); up.add(P.pose(p).name); }
  assert.deepStrictEqual([...up].sort(), ['ladderA', 'ladderB', 'ladderC']);
  const down = new Set();
  for (let i = 0; i < 4; i++) { P.update(p, { down: true }, env); down.add(P.pose(p).name); }
  assert.deepStrictEqual([...down], ['ladderB']);
});

test('rules 12 forecasts how a fall or jump will end', () => {
  const env = { ...world({ gaps: [[10, 15, 39], [15, 15, 39]], speed: 1 }), rules: 12 };
  const walker = P.create(116, 80, 1);
  walker.state = 'fall'; walker.fallDist = 0;
  assert.strictEqual(P.forecast(walker, { ...world({ gaps: [[10, 15, 39]], speed: 1 }), rules: 12 }), 'land'); // one floor
  const jumper = P.create(116, 80, 1);
  P.update(jumper, { right: true, fire: true }, { ...world({ gaps: [[10, 15, 39]], speed: 1 }), rules: 12 });
  assert.strictEqual(P.forecast(jumper, { ...world({ gaps: [[10, 15, 39]], speed: 1 }), rules: 12 }), 'injured');
  const faller = P.create(130, 80, 1);
  faller.state = 'fall'; faller.fallDist = 0;
  assert.strictEqual(P.forecast(faller, env), 'tumble'); // nothing until the bottom floor
  assert.strictEqual(faller.y, 80, 'the forecast leaves the robot alone');
  assert.strictEqual(P.forecast(P.create(100, 80, 1), env), null);
});

// A swinging rope over a 6-tile gap in the floor on row 15 (columns 10-15), hanging
// from the floor on row 10, like the ones rules 13 levels make.
function swingWorld() {
  const env = { ...world({ gaps: [[15, 10, 15]], speed: 1 }), rules: 13 };
  const sw = { row: 15, from: 10, to: 15, ax: 104, ay: 88, len: 28, amp: Math.asin(22 / 28), period: 140, phase: 0 };
  env.swings = [sw];
  return { env, sw };
}

test('rules 13: a jump into a swinging rope grabs it, and Jump lets go the way it swings', () => {
  const { env, sw } = swingWorld();
  // the rope at its left end: within reach of the left edge
  P.moveSwing(sw, sw.period * 0.75);
  assert.ok(sw.ex <= 84, 'the swing reaches the left edge');
  const p = P.create(76, 120, 1);
  const events = run(p, env, (i) => (i === 0 ? { right: true, fire: true, firePressed: true } : NONE), 6);
  assert.ok(events.includes('catch'));
  assert.strictEqual(p.state, 'swing');
  // ride it to the right end, then let go: a rightward jump that lands past the gap
  let f = sw.period * 0.75;
  for (; f < sw.period * 1.2; f++) { P.moveSwing(sw, f); P.update(p, NONE, env); }
  assert.strictEqual(p.state, 'swing');
  assert.ok(sw.vx > 0 && p.x > 104);
  P.update(p, { fire: true, firePressed: true }, env);
  assert.strictEqual(p.state, 'jump');
  assert.strictEqual(p.jumpDir, 1);
  for (let i = 0; i < 80 && p.state !== 'stand'; i++) P.update(p, NONE, env);
  assert.strictEqual(p.state, 'stand');
  assert.strictEqual(p.y, 120);
  assert.ok(p.x >= 16 * 8, 'landed on the far side: ' + p.x);
});

test('rules 13: walking up to a swinging rope does not grab it', () => {
  const { env, sw } = swingWorld();
  P.moveSwing(sw, sw.period * 0.75);
  const p = P.create(76, 120, 1);
  run(p, env, NONE, 10);
  assert.strictEqual(p.state, 'stand');
});

test('rules 13: the fall forecast lets a rope swing into reach', () => {
  const { env, sw } = swingWorld();
  // jump right off the edge just before the rope arrives: it will be caught, so no warning
  const start = sw.period * 0.75 - 4;
  P.moveSwing(sw, start);
  env.swingClock = start; env.swingRate = 1;
  const p = P.create(76, 120, 1);
  P.update(p, { right: true, fire: true, firePressed: true }, env);
  assert.strictEqual(P.forecast(p, env), 'land');
  // without the rope, the same jump drops into the gap (here all the way to row 24)
  env.swings = [];
  const q = P.create(76, 120, 1);
  P.update(q, { right: true, fire: true, firePressed: true }, env);
  assert.strictEqual(P.forecast(q, env), 'tumble');
});

test('the fall forecast works with an env whose swings is a getter (like the game\'s)', () => {
  const { env: plain, sw } = swingWorld();
  P.moveSwing(sw, 0);
  const env = Object.create(null);
  for (const k of Object.keys(plain)) if (k !== 'swings') env[k] = plain[k];
  Object.defineProperty(env, 'swings', { get: () => [sw], enumerable: true });
  env.swingClock = 0; env.swingRate = 1;
  const p = P.create(76, 120, 1);
  P.update(p, { right: true, fire: true, firePressed: true }, env);
  assert.doesNotThrow(() => P.forecast(p, env));
});
