const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/runs.js');
const L = require('../src/level.js');

test('new codes look like XXXX-XXXX and survive normalising', () => {
  for (let i = 0; i < 50; i++) {
    const c = R.newCode();
    assert.match(c, /^[23456789A-HJ-NP-Z]{4}-[23456789A-HJ-NP-Z]{4}$/);
    assert.strictEqual(R.normaliseCode(c.toLowerCase().replace('-', ' ')), c);
  }
  assert.strictEqual(R.normaliseCode('K7QF2M9X'), 'K7QF-2M9X');
  assert.strictEqual(R.normaliseCode('K7QF-2M9'), null);   // too short
  assert.strictEqual(R.normaliseCode('K7QF-2M90'), null);  // 0 is never used
});

test('the daily code is the same for everyone on a date', () => {
  // it turns over at midnight US Eastern time, winter and summer
  assert.strictEqual(R.dailyCode(new Date('2026-12-11T01:57:00Z')), 'DAILY-2026-12-10'); // 8:57 pm EST
  assert.strictEqual(R.dailyCode(new Date('2026-12-11T04:59:00Z')), 'DAILY-2026-12-10');
  assert.strictEqual(R.dailyCode(new Date('2026-12-11T05:00:00Z')), 'DAILY-2026-12-11'); // midnight EST
  assert.strictEqual(R.dailyCode(new Date('2026-07-04T03:59:00Z')), 'DAILY-2026-07-03');
  assert.strictEqual(R.dailyCode(new Date('2026-07-04T04:00:00Z')), 'DAILY-2026-07-04'); // midnight EDT
  assert.strictEqual(R.normaliseCode('daily-2026-12-10'), 'DAILY-2026-12-10');
});

test('a run code decides every level, and different codes give different levels', () => {
  const a = R.runSeed('K7QF-2M9X'), b = R.runSeed('K7QF-2M9Y');
  const la = L.generateLevel(3, R.levelSeed(a, 3)), lb = L.generateLevel(3, R.levelSeed(b, 3));
  assert.deepStrictEqual(la, L.generateLevel(3, R.levelSeed(a, 3)));
  assert.notDeepStrictEqual(la.solid, lb.solid);
});

test('inputs survive encoding', () => {
  const inp = { left: true, right: false, up: true, down: false, fire: true, firePressed: false, tapX: -1, tapY: 1 };
  assert.deepStrictEqual(R.decodeInput(R.encodeInput(inp)), inp);
});

test('frames pack small and unpack exactly', () => {
  const frames = [];
  for (let i = 0; i < 36000; i++) frames.push(Math.floor(i / 23) % 7 === 0 ? 2 : (i % 97 === 0 ? 48 : 0));
  const packed = R.packFrames(frames);
  assert.deepStrictEqual(R.unpackFrames(packed), frames);
  assert.ok(packed.length < 12000, 'ten minutes packs to ' + packed.length + ' chars');
});

test('ghost tracks use compact deltas and retain every sample', () => {
  const track = [];
  for (let i = 0; i < 36000; i++) {
    const x = Math.floor(i / 4) % 512;
    const y = 100 + Math.floor(i / 1000) % 50;
    track.push(((512 + x) * 256 + y) * 128 + (i % 40 < 20 ? 8 : 16));
  }
  const packed = R.packTrack(track);
  assert.ok(packed.startsWith('.'));
  assert.ok(packed.length < R.packFrames(track).length * 0.7);
  assert.deepStrictEqual(R.unpackFrames(packed), track);
  assert.deepStrictEqual(R.unpackFrames(R.packFrames(track)), track);
});

test('ghost track encoding handles large jumps and uses the smaller format', () => {
  const track = [0, 0x7fffffff, 0, ...Array.from({ length: 1000 }, (_, i) => 0x70000000 + i * 128)];
  const packed = R.packTrack(track);
  assert.ok(packed.startsWith('.'));
  assert.deepStrictEqual(R.unpackFrames(packed), track);
  assert.deepStrictEqual(R.unpackFrames(R.packTrack([0, 0, 0])), [0, 0, 0]);
  assert.strictEqual(R.packTrack([0, 0, 0]), R.packFrames([0, 0, 0]));
});

test('a shared replay round-trips, and junk is refused', () => {
  const rep = { code: 'K7QF-2M9X', speeds: [4, 2], name: 'sam', score: 4200, level: 3, when: 1, frames: R.packFrames([0, 0, 2, 2, 2, 16]) };
  const back = R.fromShare(R.toShare(rep));
  assert.strictEqual(back.code, 'K7QF-2M9X');
  assert.deepStrictEqual(back.speeds, [4, 2]);
  assert.strictEqual(back.name, 'SAM');
  assert.deepStrictEqual(R.unpackFrames(back.frames), [0, 0, 2, 2, 2, 16]);
  for (const junk of ['', 'hello', 'BOTMAN1.abc', 'BOTMAN1.!!!.xyz', 'BOTMAN2.a.b']) assert.strictEqual(R.fromShare(junk), null);
});
