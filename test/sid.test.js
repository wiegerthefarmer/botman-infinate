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

test('the title opens with the organ chords, then moves on to the full theme', () => {
  const e = new M.Engine(44100);
  e.command({ cmd: 'song', name: 'title' });
  e.render(new Float32Array(44100 * 5));
  assert.strictEqual(e.song.def, M.SONGS.title);
  e.render(new Float32Array(44100 * 25));
  assert.strictEqual(e.song.def, M.SONGS.titleMain);
});

test('generated themes are well formed and play within range', () => {
  for (let i = 0; i < 60; i++) {
    const t = M.makeTheme(i);
    for (const song of [t.intro, t.main]) {
      const lens = song.tracks.map((x) => x.length);
      assert.ok(lens.every((l) => l === lens[0]), `tune ${i}: ${lens}`);
      for (const tr of song.tracks) for (const tok of tr) if (tok && !tok.off) assert.ok(tok.n >= 24 && tok.n <= 96, `tune ${i}: note ${tok.n}`);
    }
  }
  for (const i of [0, 5, 17]) {
    const e = new M.Engine(44100);
    e.command({ cmd: 'theme', index: i });
    const b = new Float32Array(44100 * 4);
    e.render(b);
    let sum = 0;
    for (const x of b) { assert.ok(Number.isFinite(x) && Math.abs(x) <= 1); sum += x * x; }
    assert.ok(Math.sqrt(sum / b.length) > 0.02, 'tune ' + i + ' is audible');
  }
});

test("each opening walks once through its theme's own chords, then the theme starts", () => {
  for (const i of [0, 1, 2, 9]) {
    const t = M.makeTheme(i);
    const bass = t.intro.tracks[0].filter((tok) => tok && !tok.off).map((tok) => tok.n % 12);
    assert.deepStrictEqual(bass, t.spec.chords.map(([root]) => root), 'tune ' + i);
    const e = new M.Engine(44100);
    e.command({ cmd: 'theme', index: i });
    const seconds = (t.intro.tracks[0].length * t.intro.speed) / 50;
    e.render(new Float32Array(Math.ceil(44100 * (seconds + 1))));
    assert.strictEqual(e.song.def, e.custom.main, 'tune ' + i + ' moved on to its main theme');
  }
});

test('different tune numbers give different themes', () => {
  const sigs = new Set();
  for (let i = 1; i <= 20; i++) sigs.add(JSON.stringify(M.themeSpec(i).melodyA));
  assert.ok(sigs.size >= 18);
});

test('the death song is Chopin\'s march over an oom-pah bass, and fits the time spent dazed', () => {
  const d = M.SONGS.death;
  const tune = d.tracks[1].filter((t) => t && !t.off).map((t) => t.n);
  assert.deepStrictEqual(tune.slice(0, 7), ['a#4', 'a#4', 'a#4', 'a#4', 'c#5', 'c5', 'c5'].map(M.note));
  const seconds = (d.tracks[0].length * d.speed) / 50;
  assert.ok(seconds <= 2.6, seconds);
});

test('title tunes are mostly in major keys', () => {
  let major = 0;
  for (let i = 1; i <= 60; i++) if (M.themeSpec(i).chords[0][1] === 'M') major++;
  assert.ok(major >= 45, major);
  assert.strictEqual(M.themeSpec(0).chords[0][1], 'M');
});
