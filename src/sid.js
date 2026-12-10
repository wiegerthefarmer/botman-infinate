// A small software SID (MOS 6581-style) and a 50Hz music/sfx driver.
// Everything lives inside sidModule() so the same code can run in an
// AudioWorklet (via a Blob URL), in a ScriptProcessor fallback, or in Node tests.
(function (root) {
  'use strict';

  function sidModule() {
    const CLOCK = 985248; // PAL C64 clock in Hz
    const FRAME_HZ = 50;  // PAL vertical blank: the music driver ticks here
    const ATTACK_MS = [2, 8, 16, 24, 38, 56, 68, 80, 100, 250, 500, 800, 1000, 3000, 5000, 8000];
    const DECAY_MS = ATTACK_MS.map((v) => v * 3);
    const TRI = 0x10, SAW = 0x20, PULSE = 0x40, NOISE = 0x80;
    const GATE = 0x01, SYNC = 0x02, RING = 0x04, TEST = 0x08;
    const LP = 0x10, BP = 0x20, HP = 0x40;

    // ---------------------------------------------------------------- chip
    function makeVoice() {
      return { freq: 0, pw: 0x800, ctrl: 0, ad: 0, sr: 0, acc: 0, lfsr: 0x7ffff8, env: 0, state: 'release', wrapped: false };
    }

    class SidChip {
      constructor(sampleRate) {
        this.sr = sampleRate;
        this.inc = CLOCK / sampleRate;
        this.v = [makeVoice(), makeVoice(), makeVoice()];
        this.cutoff = 0x400; this.res = 0; this.filtMask = 0; this.mode = LP; this.vol = 15;
        this.low = 0; this.band = 0; this.dc = 0;
      }

      setControl(i, ctrl) {
        const v = this.v[i];
        const was = v.ctrl & GATE, now = ctrl & GATE;
        if (now && !was) v.state = 'attack';
        if (!now && was) v.state = 'release';
        v.ctrl = ctrl;
        if (ctrl & TEST) { v.acc = 0; v.lfsr = 0x7ffff8; }
      }

      // Decay and release run on an exponential curve, as on the real chip.
      // The listed times cover the whole curve: 796 counter steps from 255 to 0.
      expStep(env, ms) {
        const div = env >= 93 ? 1 : env >= 54 ? 2 : env >= 26 ? 4 : env >= 14 ? 8 : env >= 6 ? 16 : 30;
        return 796 / ((ms * this.sr) / 1000) / div;
      }

      envelope(v) {
        if (v.state === 'attack') {
          v.env += 255 / ((ATTACK_MS[v.ad >> 4] * this.sr) / 1000);
          if (v.env >= 255) { v.env = 255; v.state = 'decay'; }
        } else if (v.state === 'decay') {
          const s = (v.sr >> 4) * 17;
          if (v.env > s) v.env = Math.max(s, v.env - this.expStep(v.env, DECAY_MS[v.ad & 15]));
        } else if (v.env > 0) {
          v.env = Math.max(0, v.env - this.expStep(v.env, DECAY_MS[v.sr & 15]));
        }
      }

      clock() {
        const vs = this.v;
        for (let i = 0; i < 3; i++) {
          const v = vs[i];
          v.wrapped = false;
          if (v.ctrl & TEST) continue;
          const prev = v.acc;
          v.acc += v.freq * this.inc;
          // The noise shift register clocks on each rising edge of accumulator bit 19.
          let rises = Math.floor((v.acc + 0x80000) / 0x100000) - Math.floor((prev + 0x80000) / 0x100000);
          if (rises > 16) rises = 16;
          for (let k = 0; k < rises; k++) {
            const bit = ((v.lfsr >> 22) ^ (v.lfsr >> 17)) & 1;
            v.lfsr = ((v.lfsr << 1) | bit) & 0x7fffff;
          }
          if (v.acc >= 0x1000000) { v.acc %= 0x1000000; v.wrapped = true; }
        }
        let filtered = 0, direct = 0;
        for (let i = 0; i < 3; i++) {
          const v = vs[i];
          const src = vs[(i + 2) % 3]; // voice 1 is modulated by voice 3, 2 by 1, 3 by 2
          if ((v.ctrl & SYNC) && src.wrapped) v.acc = 0;
          this.envelope(v);
          const w = v.ctrl & 0xf0;
          if (!w || (i === 2 && (this.mode & 0x80))) continue;
          const acc = Math.floor(v.acc);
          let out = 0xfff;
          if (w & TRI) {
            let msb = acc & 0x800000;
            if ((v.ctrl & RING) && (Math.floor(src.acc) & 0x800000)) msb ^= 0x800000;
            out &= ((msb ? ~acc : acc) >> 11) & 0xfff;
          }
          if (w & SAW) out &= acc >> 12;
          if (w & PULSE) out &= (acc >> 12) >= (v.pw & 0xfff) ? 0xfff : 0;
          if (w & NOISE) {
            const l = v.lfsr;
            out &= (((l >> 22) & 1) << 11) | (((l >> 20) & 1) << 10) | (((l >> 16) & 1) << 9) | (((l >> 13) & 1) << 8) |
              (((l >> 11) & 1) << 7) | (((l >> 7) & 1) << 6) | (((l >> 4) & 1) << 5) | (((l >> 2) & 1) << 4);
          }
          const s = ((out - 2048) / 2048) * (v.env / 255);
          if (this.filtMask & (1 << i)) filtered += s; else direct += s;
        }
        // State-variable filter, roughly following the 6581's cutoff range.
        const fc = Math.min(30 + this.cutoff * 5.8, this.sr * 0.2);
        const f = 2 * Math.sin((Math.PI * fc) / this.sr);
        const damp = 1.4 - this.res * 0.075;
        this.low += f * this.band;
        const high = filtered - this.low - damp * this.band;
        this.band += f * high;
        let fout = 0;
        if (this.mode & LP) fout += this.low;
        if (this.mode & BP) fout += this.band;
        if (this.mode & HP) fout += high;
        const mix = (direct + fout) * (this.vol / 15) * 0.22;
        // Gentle DC blocker, like the output capacitor.
        this.dc += (mix - this.dc) * 0.0005;
        return Math.max(-1, Math.min(1, mix - this.dc));
      }
    }

    // ---------------------------------------------------------------- notes
    const NAMES = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
    function note(name) {
      const m = /^([a-g])(#?)(\d)$/.exec(name);
      if (!m) throw new Error('bad note ' + name);
      return NAMES[m[1]] + (m[2] ? 1 : 0) + Number(m[3]) * 12;
    }
    function freqReg(n) {
      const hz = 440 * Math.pow(2, (n - 57) / 12);
      return Math.max(0, Math.min(0xffff, Math.round((hz * 16777216) / CLOCK)));
    }

    // ---------------------------------------------------------------- instruments
    // table: one step per 50Hz frame, the last step repeats.
    //   w = waveform bits, n = semitone offset, f = absolute frequency register.
    // arp: semitone offsets cycled every frame (the classic C64 "chord").
    // pw/pwSweep: pulse width and its per-frame sweep (bounces 0x100..0xF00).
    // vib: [delay frames, depth in semitones, period in frames]. slide: semitones per frame.
    // gate: frames before the gate is released automatically.
    const INST = {
      bass: { ad: 0x0a, sr: 0x9a, table: [{ w: PULSE, n: 12 }, { w: PULSE }], pw: 0x280, pwSweep: 0x18 },
      kick: {
        ad: 0x08, sr: 0x00, gate: 4, pw: 0x800,
        table: [{ w: NOISE, f: 0x3000 }, { w: PULSE, f: 0x0d00 }, { w: PULSE, f: 0x0900 }, { w: PULSE, f: 0x0600 }, { w: PULSE, f: 0x0480 }, { w: PULSE, f: 0x0300 }],
      },
      snare: {
        ad: 0x00, sr: 0xf9, gate: 3, pw: 0x800,
        table: [{ w: NOISE, f: 0x4400 }, { w: PULSE, f: 0x1800 }, { w: NOISE, f: 0x2c00 }, { w: NOISE, f: 0x2600 }, { w: NOISE, f: 0x2200 }],
      },
      arpMin: { ad: 0x05, sr: 0x76, table: [{ w: PULSE }], arp: [0, 3, 7], pw: 0x500, pwSweep: 0x28 },
      arpMaj: { ad: 0x05, sr: 0x76, table: [{ w: PULSE }], arp: [0, 4, 7], pw: 0x500, pwSweep: 0x28 },
      lead: { ad: 0x18, sr: 0xa9, table: [{ w: PULSE, n: 12 }, { w: PULSE, n: 12 }, { w: PULSE }], pw: 0x380, pwSweep: 0x30, vib: [10, 0.22, 6] },
      lead2: { ad: 0x08, sr: 0xa8, table: [{ w: SAW, n: 12 }, { w: SAW }], vib: [8, 0.18, 5] },
      jingle: { ad: 0x05, sr: 0x99, table: [{ w: PULSE, n: 12 }, { w: PULSE }], arp: [0, 12], pw: 0x600, pwSweep: 0x40 },
      tri: { ad: 0x08, sr: 0xa8, table: [{ w: TRI }] },
      // Plain square-wave organ for the opening: no filter, no sweep, no vibrato.
      organ: { ad: 0x09, sr: 0x7a, pw: 0x800, table: [{ w: PULSE }] },
      organHit: { ad: 0x04, sr: 0x65, pw: 0x800, table: [{ w: PULSE }] },

      // sound effects
      jump: { ad: 0x09, sr: 0x00, table: [{ w: PULSE }], pw: 0x300, slide: 0.9, gate: 6 },
      step: { ad: 0x01, sr: 0x00, table: [{ w: NOISE, f: 0x9000 }], gate: 1 },
      climb: { ad: 0x02, sr: 0x00, table: [{ w: PULSE }, { w: TRI }], pw: 0x400, gate: 1 },
      land: { ad: 0x03, sr: 0x00, table: [{ w: NOISE, f: 0x1800 }, { w: PULSE, f: 0x0600 }], pw: 0x800, gate: 2 },
      bolt: {
        ad: 0x00, sr: 0xa9, gate: 9, pw: 0x800,
        table: [{ w: PULSE }, { w: PULSE }, { w: PULSE, n: 4 }, { w: PULSE, n: 4 }, { w: PULSE, n: 7 }, { w: PULSE, n: 7 }, { w: PULSE, n: 12 }],
      },
      warn: { ad: 0x00, sr: 0xf0, gate: 9, pw: 0x800, table: [{ w: SAW }, { w: SAW }, { w: SAW }, { w: 0 }, { w: 0 }, { w: SAW }, { w: SAW }, { w: SAW }, { w: 0 }] },
      spark: { ad: 0x04, sr: 0x00, table: [{ w: NOISE }], slide: -1.2, gate: 1 },
      clank: { ad: 0x03, sr: 0x00, gate: 2, pw: 0x300, table: [{ w: NOISE, f: 0x5000 }, { w: PULSE }, { w: PULSE, n: -5 }] },
      power: { ad: 0x05, sr: 0x99, gate: 22, pw: 0x400, pwSweep: 0x60, table: [{ w: PULSE }], arp: [0, 4, 7, 12], slide: 0.25 },
      // Death tumble, as measured: a converging two-octave "boing" per bounce, a
      // crash and a two-tone clang on each girder, a whistle that falls with height.
      boing: {
        ad: 0x00, sr: 0x60, gate: 20,
        table: [17152, 17152, 2144, 2144, 14432, 14432, 2544, 2544, 12128, 12128, 3032, 3032, 10176, 10176, 3608, 3608, 8576, 8576, 4288, 4288].map((f) => ({ w: SAW, f })),
      },
      crash: { ad: 0x1a, sr: 0x00, gate: 24, table: [{ w: NOISE, f: 8096 }] },
      clang: {
        ad: 0x00, sr: 0x60, gate: 24, pw: 0x800,
        table: [17152, 17152, 17152, 12832, 12832, 12832].map((f) => ({ w: PULSE, f })), loop: true,
      },
      whistle: { ad: 0x00, sr: 0x40, pw: 0x800, table: [{ w: PULSE }] },
      thud: { ad: 0x00, sr: 0x50, gate: 30, pw: 0x800, table: [...Array(14).fill({ w: PULSE, f: 2144 }), { w: PULSE, f: 1604 }] },
      slide: { ad: 0x00, sr: 0x90, table: [{ w: NOISE }], slide: -0.35 },
      twinkle: { ad: 0x00, sr: 0x99, gate: 30, table: [{ w: TRI }], arp: [0, 7, 12, 19, 24, 19, 12, 7] },
      die: {
        ad: 0x00, sr: 0xfa, gate: 48,
        table: [{ w: NOISE, n: 24 }, { w: NOISE, n: 12 }, { w: NOISE, n: 6 }, { w: SAW }], slide: -0.45, vib: [4, 0.8, 3],
      },
    };

    const SFX = {
      jump: { inst: 'jump', note: note('c4'), len: 12, voice: 1 },
      step: { inst: 'step', note: 0, len: 2, voice: 0 },
      climb: { inst: 'climb', note: note('g4'), len: 3, voice: 0 },
      land: { inst: 'land', note: 0, len: 4, voice: 0 },
      bolt: { inst: 'bolt', note: note('c6'), len: 22, voice: 2 },
      warn: { inst: 'warn', note: note('a3'), len: 12, voice: 1 },
      spark: { inst: 'spark', note: note('c7'), len: 22, voice: 0 },
      die: { inst: 'die', note: note('c5'), len: 80, voice: 2 },
      dazed: { inst: 'thud', note: 0, len: 40, voice: 1 },
      boing: { inst: 'boing', note: 0, len: 26, voice: 0 },
      slide: { inst: 'slide', note: note('c7'), len: 60, voice: 2 },
      crash: { inst: 'crash', note: 0, len: 40, voice: 1 },
      clang: { inst: 'clang', note: 0, len: 30, voice: 2 },
      whistle: { inst: 'whistle', note: 0, len: 600, voice: 2 },
      clank: { inst: 'clank', note: note('g3'), len: 6, voice: 0 },
      power: { inst: 'power', note: note('c4'), len: 40, voice: 2 },
    };

    // ---------------------------------------------------------------- songs
    // Track tokens, one per row: "a4" new note, "a4:lead" new note + instrument,
    // "." hold, "-" release, "K"/"S" kick and snare.
    function parse(str) {
      return str.trim().split(/\s+/).map((t) => {
        if (t === '.') return null;
        if (t === '-') return { off: true };
        if (t === 'K') return { n: note('c3'), i: 'kick' };
        if (t === 'S') return { n: note('c3'), i: 'snare' };
        const [n, i] = t.split(':');
        return { n: note(n), i };
      });
    }

    // Original title theme: a minor progression Am F C G Am F G E.
    function titleSong() {
      const chords = [['a', 'm'], ['f', 'M'], ['c', 'M'], ['g', 'M'], ['a', 'm'], ['f', 'M'], ['g', 'M'], ['e', 'M']];
      const bassBar = (r) => `K . ${r}2:bass ${r}3 S . ${r}2:bass ${r}3 K . ${r}2:bass ${r}3 S . ${r}3:bass ${r}2`;
      const arpBar = (r, q) => `${r}4:${q === 'm' ? 'arpMin' : 'arpMaj'} . . . . . ${r}4 . . . - . ${r}4 . . -`;
      const melodyA = [
        'a4:lead . . . c5 . e5 . d5 . c5 . a4 . . -',
        'c5 . . . a4 . c5 . f5 . e5 . c5 . . -',
        'e5 . . . g5 . e5 . c5 . d5 . e5 . . -',
        'd5 . . . b4 . g4 . b4 . d5 . g5 . . -',
        'a5 . . . g5 . e5 . a5 . g5 . e5 . c5 .',
        'f5 . . . e5 . c5 . a4 . c5 . f5 . . -',
        'g5 . . . f5 . d5 . b4 . d5 . g5 . . .',
        'g#5 . . . . . e5 . b4 . e5 . g#4 . . -',
      ];
      const melodyB = [
        'e5:lead2 . a5 . e5 . a5 . c6 . b5 . a5 . e5 .',
        'f5 . a5 . f5 . a5 . c6 . a5 . f5 . c5 .',
        'g5 . e5 . c5 . e5 . g5 . c6 . g5 . e5 .',
        'd5 . g5 . b5 . d6 . b5 . g5 . d5 . b4 .',
        'c6 . . . b5 . . . a5 . . . e5 . . .',
        'f5 . . . a5 . . . c6 . . . a5 . . .',
        'b5 . . . d6 . . . g5 . . . b5 . d6 .',
        'e6 . . . . . . . - . . . e5 . g#5 .',
      ];
      const rest = '- . . . . . . . . . . . . . . .';
      const intro = [chords[0], chords[0]];
      const bass = [...intro, ...chords, ...chords].map(([r]) => bassBar(r)).join(' ');
      const arps = [...intro, ...chords, ...chords].map(([r, q]) => arpBar(r, q)).join(' ');
      const lead = [rest, rest, ...melodyA, ...melodyB].join(' ');
      return { speed: 6, loopRow: 32, tracks: [parse(bass), parse(arps), parse(lead)], filter: { mask: 1, cutoff: 0x2a0, res: 11, mode: LP, wobble: 0x120 } };
    }

    // The opening: voices enter one at a time on a held chord, then plain block
    // chords restruck together, before the full arrangement takes over.
    function titleIntro() {
      const held = (n, wait, len) => ['- '.repeat(wait).trim(), n + ':organ', '. '.repeat(len - 1).trim()].filter(Boolean).join(' ');
      const opening = [
        held('a2', 0, 32) + ' ' + held('f2', 0, 32),
        held('e4', 8, 24) + ' ' + held('c4', 8, 24),
        held('a4', 16, 8) + ' ' + held('c5', 0, 8) + ' ' + held('a4', 16, 8) + ' ' + held('f4', 0, 8),
      ];
      // Block chords, one row each: bass, inner voice, tune on top.
      const chords = [
        ['a2', 'c4', 'e5 e5 e5 e5 d5 d5 c5 c5'],
        ['f2', 'a3', 'c5 c5 c5 c5 a4 a4 c5 c5'],
        ['c3', 'e4', 'e5 e5 g5 g5 e5 e5 c5 c5'],
        ['g2', 'd4', 'd5 d5 d5 d5 b4 b4 d5 d5'],
        ['a2', 'c4', 'e5 e5 e5 e5 a5 a5 g5 g5'],
        ['f2', 'a3', 'f5 f5 e5 e5 c5 c5 a4 a4'],
        ['g2', 'b3', 'b4 b4 d5 d5 g5 g5 f5 f5'],
        ['e2', 'g#3', 'e5 . . . g#4 . . -'],
      ];
      const v1 = chords.map(([b]) => `${b}:organHit ${b} ${b} ${b} ${b} ${b} ${b} ${b}`).join(' ');
      const v2 = chords.map(([, m]) => `${m}:organHit ${m} ${m} ${m} ${m} ${m} ${m} ${m}`).join(' ');
      const v3 = chords.map(([, , t], i) => (i === 0 ? t.replace(/^(\S+)/, '$1:organHit') : t)).join(' ');
      return {
        speed: 8, next: 'titleMain',
        tracks: [parse(opening[0] + ' ' + v1), parse(opening[1] + ' ' + v2), parse(opening[2] + ' ' + v3)],
        filter: { mask: 0, cutoff: 0x400, res: 0, mode: LP },
      };
    }

    const SONGS = {
      title: titleIntro(),
      titleMain: titleSong(),
      start: {
        speed: 4,
        tracks: [
          parse('c3:bass . g2 . c3 . . . . . . . . . . -'),
          parse('e4:jingle . g4 . e4 . g4 . c5 . . . . . . -'),
          parse('c5:jingle . e5 . g5 . c6 . . . e6 . c6 . . -'),
        ],
        filter: { mask: 1, cutoff: 0x300, res: 8, mode: LP },
      },
      clear: {
        speed: 4,
        tracks: [
          parse('c3:bass . . . f3 . . . g3 . . . c3 . . . . . . -'),
          parse('e4:arpMaj . . . f4 . . . g4 . . . c5 . . . . . . -'),
          parse('g5:jingle a5 b5 c6 . . a5 . b5 . d6 . c6 . . . . . . -'),
        ],
        filter: { mask: 1, cutoff: 0x300, res: 8, mode: LP },
      },
      over: {
        speed: 9,
        tracks: [
          parse('c3:bass . b2 . a#2 . a2 . . . . -'),
          parse('e4:tri . d#4 . d4 . c#4 . . . . -'),
          parse('g4:lead . f#4 . f4 . e4 . . . . -'),
        ],
        filter: { mask: 1, cutoff: 0x200, res: 12, mode: LP },
      },
    };

    // ---------------------------------------------------------------- driver
    class Engine {
      constructor(sampleRate) {
        this.chip = new SidChip(sampleRate);
        this.samplesPerFrame = sampleRate / FRAME_HZ;
        this.countdown = 0;
        this.music = [0, 1, 2].map(() => ({ inst: null, n: 0, frame: 0, gate: false, retrig: false, pw: 0x800, pwDir: 1 }));
        this.sfx = [null, null, null];
        this.song = null;
        this.muted = false;
        this.frameCount = 0;
      }

      command(m) {
        if (m.cmd === 'song') this.playSong(m.name);
        else if (m.cmd === 'stop') this.stopSong();
        else if (m.cmd === 'sfx') this.playSfx(m.name, m.note, m.opts);
        else if (m.cmd === 'silence') this.sfx = [null, null, null];
        else if (m.cmd === 'mute') this.muted = !!m.value;
      }

      playSong(name) {
        const s = SONGS[name];
        if (!s) return;
        this.song = { def: s, row: 0, tick: 0, filter: s.filter };
        for (const ch of this.music) { ch.inst = null; ch.gate = false; }
        const f = s.filter;
        this.chip.filtMask = f.mask; this.chip.res = f.res; this.chip.mode = f.mode; this.chip.cutoff = f.cutoff;
      }

      stopSong() {
        this.song = null;
        for (const ch of this.music) ch.gate = false;
      }

      // opts: { freq: absolute start frequency register, fslide: change per frame }
      playSfx(name, n, opts) {
        const d = SFX[name];
        if (!d) return;
        const inst = INST[d.inst];
        this.sfx[d.voice] = {
          inst, n: n === undefined ? d.note : n, frame: 0, len: (opts && opts.len) || d.len, gate: true, retrig: true, pw: inst.pw || 0x800, pwDir: 1,
          freq: opts && opts.freq, fslide: opts && opts.fslide,
        };
      }

      triggerNote(ch, tok) {
        if (tok.off) { ch.gate = false; return; }
        if (tok.i) ch.inst = INST[tok.i];
        if (!ch.inst) return;
        ch.n = tok.n; ch.frame = 0; ch.gate = true; ch.retrig = true;
        if (tok.i || ch.inst.pwSweep === undefined) ch.pw = ch.inst.pw || 0x800;
      }

      runChannel(i, ch) {
        const chip = this.chip;
        const v = chip.v[i];
        const I = ch.inst;
        if (!I) { chip.setControl(i, v.ctrl & ~GATE); return; }
        const step = I.table[I.loop ? ch.frame % I.table.length : Math.min(ch.frame, I.table.length - 1)];
        let n = ch.n + (step.n || 0);
        if (I.arp) n += I.arp[ch.frame % I.arp.length];
        if (I.slide) n += I.slide * ch.frame;
        if (I.vib && ch.frame > I.vib[0]) n += Math.sin(((ch.frame - I.vib[0]) * 2 * Math.PI) / I.vib[2]) * I.vib[1];
        v.freq = step.f !== undefined ? step.f
          : ch.freq !== undefined ? Math.max(0, Math.min(0xffff, Math.round(ch.freq + (ch.fslide || 0) * ch.frame)))
          : freqReg(n);
        if (I.pwSweep) {
          ch.pw += I.pwSweep * ch.pwDir;
          if (ch.pw > 0xf00 || ch.pw < 0x100) { ch.pwDir = -ch.pwDir; ch.pw = Math.max(0x100, Math.min(0xf00, ch.pw)); }
        }
        v.pw = ch.pw;
        v.ad = I.ad; v.sr = I.sr;
        const gate = ch.gate && !(I.gate && ch.frame >= I.gate);
        if (ch.retrig) { chip.setControl(i, step.w); ch.retrig = false; }
        chip.setControl(i, step.w | (gate ? GATE : 0));
        ch.frame++;
      }

      tick() {
        this.frameCount++;
        const s = this.song;
        if (s) {
          if (s.tick === 0) {
            const tracks = s.def.tracks;
            const len = tracks[0].length;
            if (s.row >= len) {
              if (s.def.loopRow !== undefined) s.row = s.def.loopRow;
              else if (s.def.next) { this.playSong(s.def.next); return this.tick(); }
              else { this.stopSong(); }
            }
            if (this.song) {
              for (let i = 0; i < 3; i++) {
                const tok = tracks[i][s.row];
                if (tok) this.triggerNote(this.music[i], tok);
              }
              s.row++;
            }
          }
          if (this.song) {
            s.tick = (s.tick + 1) % s.def.speed;
            const f = s.filter;
            this.chip.cutoff = f.cutoff + (f.wobble ? Math.round(Math.sin(this.frameCount / 23) * f.wobble) : 0);
          }
        }
        for (let i = 0; i < 3; i++) {
          const fx = this.sfx[i];
          if (fx) {
            // Sound effects are never filtered.
            this.chip.filtMask &= ~(1 << i);
            this.runChannel(i, fx);
            if (fx.frame >= fx.len) {
              this.sfx[i] = null;
              if (this.song) this.chip.filtMask = this.song.filter.mask;
            }
          } else {
            this.runChannel(i, this.music[i]);
          }
        }
        this.chip.vol = this.muted ? 0 : 15;
      }

      render(out) {
        for (let k = 0; k < out.length; k++) {
          if (this.countdown <= 0) { this.tick(); this.countdown += this.samplesPerFrame; }
          this.countdown--;
          out[k] = this.chip.clock();
        }
      }
    }

    return { CLOCK, SidChip, Engine, SONGS, SFX, INST, note, freqReg, TRI, SAW, PULSE, NOISE };
  }

  // ---------------------------------------------------------------- browser glue
  class SidAudio {
    constructor() { this.ctx = null; this.node = null; this.port = null; this.muted = false; this.pending = []; }

    // Must be called from inside a key, click or tap handler: browsers only allow
    // sound to start from a user gesture, and iPhones/iPads only on a finished tap.
    init() {
      if (this.ctx) { this.unlock(); return; }
      const AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return;
      // iOS 16.4+: play through the speaker even when the ring/silent switch is on.
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* not supported */ }
      this.ctx = new AC();
      this.unlock();
      this.connect();
    }

    unlock() {
      const ctx = this.ctx;
      if (!ctx) return;
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      // Playing a short silent buffer inside the gesture is what unlocks older iOS.
      try {
        const b = ctx.createBufferSource();
        b.buffer = ctx.createBuffer(1, 1, 22050);
        b.connect(ctx.destination);
        b.start(0);
      } catch (e) { /* ignore */ }
    }

    get running() { return !!(this.ctx && this.ctx.state === 'running' && this.port); }

    async connect() {
      try {
        if (!this.ctx.audioWorklet) throw new Error('no AudioWorklet');
        const code = `const M=(${sidModule.toString()})();
          class SidProcessor extends AudioWorkletProcessor{
            constructor(){super();this.e=new M.Engine(sampleRate);this.port.onmessage=(ev)=>this.e.command(ev.data);}
            process(_i,outputs){const o=outputs[0];this.e.render(o[0]);for(let c=1;c<o.length;c++)o[c].set(o[0]);return true;}
          }
          registerProcessor('sid',SidProcessor);`;
        const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
        // Some sandboxed pages never settle this promise, so give up after 2 seconds.
        await Promise.race([
          this.ctx.audioWorklet.addModule(url),
          new Promise((_, reject) => setTimeout(() => reject(new Error('worklet timeout')), 2000)),
        ]);
        this.node = new AudioWorkletNode(this.ctx, 'sid', { outputChannelCount: [1] });
        this.port = this.node.port;
      } catch (err) {
        // Fallback: run the same engine on the main thread.
        const engine = new (sidModule().Engine)(this.ctx.sampleRate);
        this.node = this.ctx.createScriptProcessor(2048, 0, 1);
        this.node.onaudioprocess = (e) => engine.render(e.outputBuffer.getChannelData(0));
        this.port = { postMessage: (m) => engine.command(m) };
      }
      this.node.connect(this.ctx.destination);
      if (this.muted) this.port.postMessage({ cmd: 'mute', value: true });
      for (const m of this.pending) this.port.postMessage(m);
      this.pending = [];
    }

    send(m) {
      if (this.port) this.port.postMessage(m);
      else if (m.cmd !== 'sfx' && m.cmd !== 'silence') { this.pending = this.pending.filter((p) => p.cmd === 'mute'); this.pending.push(m); }
    }
    song(name) { this.send({ cmd: 'song', name }); }
    stop() { this.send({ cmd: 'stop' }); }
    sfx(name, note, opts) { this.send({ cmd: 'sfx', name, note, opts }); }
    silence() { this.send({ cmd: 'silence' }); }
    toggleMute() { this.muted = !this.muted; this.send({ cmd: 'mute', value: this.muted }); }
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { sidModule };
  else { root.sidModule = sidModule; root.SidAudio = SidAudio; }
})(typeof window !== 'undefined' ? window : globalThis);
