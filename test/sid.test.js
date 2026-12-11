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

test('replay pause silences audio and preserves the song position', () => {
  const engine = new M.Engine(44100);
  const reference = new M.Engine(44100);
  for (const e of [engine, reference]) {
    e.command({ cmd: 'song', name: 'title' });
    e.render(new Float32Array(4096));
  }
  const paused = new Float32Array(4096).fill(1);
  engine.command({ cmd: 'pause', value: true });
  engine.render(paused);
  assert.ok(paused.every((sample) => sample === 0));
  assert.strictEqual(engine.frameCount, reference.frameCount);
  engine.command({ cmd: 'pause', value: false });
  const resumed = new Float32Array(4096), expected = new Float32Array(4096);
  engine.render(resumed);
  reference.render(expected);
  assert.deepStrictEqual(resumed, expected);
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

test('the title opens with the slow build-up, then moves on to the full theme', () => {
  const e = new M.Engine(44100);
  e.command({ cmd: 'song', name: 'title' });
  e.render(new Float32Array(44100 * 3));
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

test("each opening builds its theme's home chord one slow note at a time, then the theme starts", () => {
  for (const i of [0, 1, 2, 9, 23]) {
    const t = M.makeTheme(i);
    const [root, q] = t.spec.chords[0];
    // each voice plays one long note, entering in turn, low to high
    const entries = t.intro.tracks.map((tr) => {
      const row = tr.findIndex((tok) => tok && !tok.off);
      assert.strictEqual(tr.filter((tok) => tok && !tok.off).length, 1, 'tune ' + i + ': one note per voice');
      return { row, n: tr[row].n };
    });
    const rows = entries.map((x) => x.row), ns = entries.map((x) => x.n);
    assert.ok(rows[0] > 0 && rows[1] > rows[0] && rows[2] > rows[1], 'tune ' + i + ': voices enter one at a time');
    assert.ok(ns[1] > ns[0] && ns[2] > ns[1], 'tune ' + i + ': the notes climb');
    assert.deepStrictEqual(ns.map((n) => n - ns[0]), [0, q === 'm' ? 3 : 4, 7], 'tune ' + i + ': root, third, fifth');
    assert.strictEqual(ns[0] % 12, root, 'tune ' + i + ': on the home chord');
    // about a second between entries, like the cartridge
    const gap = ((rows[1] - rows[0]) * t.intro.speed) / 50;
    assert.ok(gap > 0.9 && gap < 1.3, 'tune ' + i + ': ' + gap + ' s between notes');
    const e = new M.Engine(44100);
    e.command({ cmd: 'theme', index: i });
    const seconds = (t.intro.tracks[0].length * t.intro.speed) / 50;
    e.render(new Float32Array(Math.ceil(44100 * (seconds + 1))));
    assert.strictEqual(e.song.def, e.custom.main, 'tune ' + i + ' moved on to its main theme');
  }
});

test('each opening leads straight into its song: no gap, same chord, the tune lands on high do', () => {
  for (let i = 0; i < 40; i++) {
    const t = M.makeTheme(i);
    const last = t.intro.tracks.map((tr) => tr[tr.length - 1]);
    assert.ok(last.every((tok) => !tok || !tok.off), 'tune ' + i + ': the chord is still ringing on the last row');
    const rootNote = t.intro.tracks[0].find((tok) => tok && !tok.off).n;
    const lead = t.main.tracks[2][0];
    assert.ok(lead && !lead.off, 'tune ' + i + ': the melody starts on the downbeat');
    assert.strictEqual(lead.n, rootNote + 12, 'tune ' + i + ': on the high do');
    assert.strictEqual(t.main.tracks[1][0].n % 12, t.spec.chords[0][0], 'tune ' + i + ': over the same chord');
  }
});

test('different tune numbers give different themes', () => {
  const sigs = new Set();
  for (let i = 1; i <= 20; i++) sigs.add(JSON.stringify(M.themeSpec(i).melodyA));
  assert.ok(sigs.size >= 18);
});

test('the death song is Chopin\'s march, slow, clear, and timed to the daze and the rebuild', () => {
  const Player = require('../src/player.js');
  const d = M.SONGS.death;
  const notes = (tr) => tr.filter((t) => t && !t.off);
  const tune = notes(d.tracks[1]).map((t) => t.n);
  assert.deepStrictEqual(tune, ['a#4', 'a#4', 'a#4', 'a#4', 'c#5', 'c5', 'c5', 'a#4', 'a#4', 'a4', 'a#4'].map(M.note));
  const row = d.speed / 50; // seconds per sixteenth
  assert.ok(row >= 0.12, 'slow: ' + row + ' s per sixteenth');
  // each part in its own register, so nothing muddies the tune
  const top = (tr) => Math.max(...notes(tr).map((t) => t.n)), bottom = (tr) => Math.min(...notes(tr).map((t) => t.n));
  assert.ok(bottom(d.tracks[1]) > top(d.tracks[2]) + 12, 'melody well above the rocking part');
  assert.ok(bottom(d.tracks[2]) > top(d.tracks[0]), 'rocking part above the toll');
  // the long last note lands while the robot is being put back together, and the
  // march is over by the time it is back under control
  const lie = Player.LIE_FRAMES / 60, built = (Player.LIE_FRAMES + Player.ASSEMBLED) / 60;
  let lastRow = -1;
  d.tracks[1].forEach((t, i) => { if (t && !t.off) lastRow = i; });
  const lastStart = lastRow * row;
  assert.ok(lastStart > lie && lastStart < built, 'last note at ' + lastStart);
  const end = d.tracks[0].length * row;
  assert.ok(end <= (Player.LIE_FRAMES + Player.ARRIVE_FRAMES) / 60 + 0.3, 'over at ' + end);
});

test('title tunes are mostly in major keys', () => {
  let major = 0;
  for (let i = 1; i <= 60; i++) if (M.themeSpec(i).chords[0][1] === 'M') major++;
  assert.ok(major >= 45, major);
  assert.strictEqual(M.themeSpec(0).chords[0][1], 'M');
});

test('the opening notes fall when the title robot rises (0.48, 1.56, 2.64 s) and the tune starts at 4.2 s', () => {
  for (const i of [0, 3, 11]) {
    const t = M.makeTheme(i);
    const row = t.intro.speed / 50;
    const starts = t.intro.tracks.map((tr) => tr.findIndex((tok) => tok && !tok.off) * row);
    assert.deepStrictEqual(starts.map((x) => x.toFixed(2)), ['0.48', '1.56', '2.64']);
    assert.strictEqual((t.intro.tracks[0].length * row).toFixed(2), '4.20');
  }
});

test('sound effects play on their own chip: the music never drops out under them', () => {
  const e = new M.Engine(44100);
  e.command({ cmd: 'song', name: 'bumblebee' });
  e.render(new Float32Array(4410));
  const before = e.chip.v.map((v) => v.freq);
  for (const name of ['shot', 'crumble', 'step', 'jump']) e.command({ cmd: 'sfx', name });
  e.render(new Float32Array(441));
  // the music's voices still play their own notes; the effects are on the other chip
  assert.ok(e.fxChip.v.some((v) => v.env > 0), 'effects sound');
  assert.ok(e.chip.v.every((v, i) => e.music[i].inst && v.freq > 0), 'music voices still playing');
  assert.ok(before.length === 3);
});

test('the title tune continues from its current position and fades out in a submenu', () => {
  const engine = new M.Engine(44100);
  engine.playTheme(0);
  engine.playSong('main');
  const song = engine.song;
  const { tracks, speed } = song.def;
  const frames = tracks[0].length * speed;
  for (let frame = 0; frame < frames - 50; frame++) engine.tick();
  const row = song.row;
  engine.command({ cmd: 'finishTheme', value: true });
  assert.strictEqual(engine.song, song);
  assert.strictEqual(song.row, row);
  engine.tick();
  assert.strictEqual(engine.musicGain, 0.5);
  for (let frame = 0; frame < frames; frame++) engine.tick();
  assert.strictEqual(engine.song, null);
  assert.strictEqual(engine.musicGain, 0);
  engine.command({ cmd: 'finishTheme', value: false });
  assert.strictEqual(engine.song.def, song.def);
  assert.strictEqual(engine.musicGain, 1);
});

test('replay speed advances the death march without speeding up effects or other songs', () => {
  const engine = new M.Engine(44100);
  engine.playSong('death');
  engine.command({ cmd: 'replayRate', value: 2 });
  engine.playSfx('jump');
  const effect = engine.sfx.find(Boolean);
  engine.tick();
  assert.strictEqual(engine.song.tick, 2);
  assert.strictEqual(effect.frame, 1);

  engine.command({ cmd: 'replayRate', value: 4 });
  engine.tick();
  assert.strictEqual(engine.song.tick, 6);
  assert.strictEqual(effect.frame, 2);

  engine.playSong('start');
  engine.tick();
  assert.strictEqual(engine.song.tick, 1);
});
