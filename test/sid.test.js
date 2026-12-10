const test = require('node:test');
const assert = require('node:assert');
const { sidModule } = require('../src/sid.js');
const M = sidModule();

function render(cmds, seconds) {
  const e = new M.Engine(44100);
  cmds.forEach((c) => e.command(c));
  const buf = new Float32Array(Math.round(44100 * seconds));
  e.render(buf);
  let sum = 0;
  for (const x of buf) { assert.ok(Number.isFinite(x)); assert.ok(Math.abs(x) <= 1); sum += x * x; }
  return Math.sqrt(sum / buf.length);
}

test('frequency registers match the PAL clock', () => {
  // A4 = 440Hz -> 440 * 2^24 / 985248 = 7493
  assert.strictEqual(M.freqReg(M.note('a4')), 7493);
});

test('songs play and stay within range', () => {
  for (const name of Object.keys(M.SONGS)) assert.ok(render([{ cmd: 'song', name }], 2) > 0.02, name);
});

test('every sound effect makes a sound', () => {
  for (const name of Object.keys(M.SFX)) assert.ok(render([{ cmd: 'sfx', name }], 0.5) > 0.002, name);
});

test('mute silences the chip', () => {
  assert.ok(render([{ cmd: 'song', name: 'title' }, { cmd: 'mute', value: true }], 1) < 0.001);
});

test('the title song loops instead of stopping', () => {
  const e = new M.Engine(44100);
  e.command({ cmd: 'song', name: 'title' });
  e.render(new Float32Array(44100 * 70));
  assert.ok(e.song, 'still playing after 70 seconds');
});

test('every song has tracks of equal length', () => {
  for (const [name, song] of Object.entries(M.SONGS)) {
    const lens = song.tracks.map((t) => t.length);
    assert.ok(lens.every((l) => l === lens[0]), `${name}: ${lens}`);
  }
});

test('the title opens with the plain organ part, then moves on to the full theme', () => {
  const e = new M.Engine(44100);
  e.command({ cmd: 'song', name: 'title' });
  e.render(new Float32Array(44100 * 5));
  assert.strictEqual(e.song.def, M.SONGS.title);
  e.render(new Float32Array(44100 * 25));
  assert.strictEqual(e.song.def, M.SONGS.titleMain);
});
