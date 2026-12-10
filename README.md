# Boltwalker

An endless girder-climbing platformer, made as a love letter to the Commodore 64.

Climb ladders, hop gaps and collect every bolt on the screen while dodging sparks
and crawlers. Each level is built from a seed, so level 12 is always the same
level 12, and the levels never run out.

The look and sound follow real C64 hardware limits. All the art, music and level
designs are original.

- **Screen:** 320×200 inside a PAL border (384×272), using only the C64's 16 colours.
- **Sprites and tiles:** sprites are multicolor (double-wide pixels, two shared
  colours), and girders and ladders are 8×8 character tiles.
- **Sound:** a software SID chip (`src/sid.js`) with triangle, sawtooth, pulse and
  noise waveforms, ADSR envelopes, ring modulation, sync and a resonant filter.
  A 50 Hz driver plays the music and sound effects, the way C64 music players did.
- **Music:** an original title theme, with jingles for level start, level clear and
  game over.

## Play

Open `index.html` in a browser. Or serve the folder, which lets the sound run on
the browser's audio thread:

```sh
npm start        # then visit http://localhost:8000
```

| Key | Action |
| --- | --- |
| ← → or A D | walk |
| ↑ ↓ or W S | climb ladders |
| Z, X or Space | jump |
| P / Esc | pause |
| M | sound on/off |

On phones and tablets, touch buttons appear under the screen.

Falling one floor is fine, but falling two will scrap your robot.

## Code

| File | What it does |
| --- | --- |
| `src/level.js` | Seeded level generator, plus a reachability check that every level must pass |
| `src/sid.js` | SID chip emulation, music/sfx driver, instruments and songs |
| `src/gfx.js` | C64 palette, 8×8 font, sprite and tile artwork |
| `src/game.js` | Game loop, physics, enemies, screens |

## Tests

```sh
npm test
```

The tests generate levels 1–1000 and check that every bolt can be reached. They
also render the music and every sound effect to check that each makes sound and
never clips.
