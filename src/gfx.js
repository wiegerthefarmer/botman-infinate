// C64-style graphics: the 16-colour palette, an 8x8 font, multicolor sprites and
// character tiles. All artwork here is original to Botman Infinite.
(function (root) {
  'use strict';

  // The C64's 16 colours (a common emulator palette).
  const C64 = [
    '#000000', '#ffffff', '#880000', '#aaffee', '#cc44cc', '#00cc55', '#0000aa', '#eeee77',
    '#dd8855', '#664400', '#ff7777', '#333333', '#777777', '#aaff66', '#0088ff', '#bbbbbb',
  ];
  const BLACK = 0, WHITE = 1, RED = 2, CYAN = 3, PURPLE = 4, GREEN = 5, BLUE = 6, YELLOW = 7,
    ORANGE = 8, BROWN = 9, LRED = 10, DGREY = 11, GREY = 12, LGREEN = 13, LBLUE = 14, LGREY = 15;

  // ---------------------------------------------------------------- font
  // 5x7 glyphs (7x7 for M and W). Strokes are thickened to two pixels where there is room,
  // which gives the chunky look of C64 lettering.
  const GLYPHS = {
    A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
    C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
    D: ['###..', '#..#.', '#...#', '#...#', '#...#', '#..#.', '###..'],
    E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
    F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
    G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
    H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
    K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
    L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
    M: ['##...##', '###.###', '#######', '##.#.##', '##...##', '##...##', '##...##'],
    N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
    O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
    Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
    R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    S: ['.###.', '#...#', '#....', '.###.', '....#', '#...#', '.###.'],
    T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
    W: ['##...##', '##...##', '##...##', '##.#.##', '#######', '###.###', '##...##'],
    X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
    Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
    Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
    0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
    1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    2: ['.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####'],
    3: ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
    4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
    5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
    7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
    '.': ['.....', '.....', '.....', '.....', '.....', '..#..', '..#..'],
    ',': ['.....', '.....', '.....', '.....', '..#..', '..#..', '.#...'],
    '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
    '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
    ':': ['.....', '..#..', '..#..', '.....', '..#..', '..#..', '.....'],
    '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
    '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
    '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
    ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
    "'": ['..#..', '..#..', '.....', '.....', '.....', '.....', '.....'],
    '"': ['.#.#.', '.#.#.', '.....', '.....', '.....', '.....', '.....'],
    '&': ['.##..', '#..#.', '.##..', '.#...', '#.#.#', '#..#.', '.##.#'],
    '=': ['.....', '.....', '#####', '.....', '#####', '.....', '.....'],
    '>': ['.#...', '..#..', '...#.', '....#', '...#.', '..#..', '.#...'],
    '<': ['...#.', '..#..', '.#...', '#....', '.#...', '..#..', '...#.'],
    '*': ['.....', '#.#.#', '.###.', '#####', '.###.', '#.#.#', '.....'],
    '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
    '$': ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],
    "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
    '#': ['.#.#.', '#####', '.#.#.', '.#.#.', '.#.#.', '#####', '.#.#.'],
  };

  // Build an 8x8 bitmap per glyph: true where the pixel is set.
  const FONT = {};
  for (const [ch, rows] of Object.entries(GLYPHS)) {
    const bits = Array.from({ length: 8 }, () => new Array(8).fill(false));
    rows.forEach((row, y) => {
      if (row.length === 7) {
        // Wide letters are drawn as given, already two pixels thick.
        for (let x = 0; x < 7; x++) bits[y][x] = row[x] === '#';
        return;
      }
      for (let x = 0; x < 5; x++) {
        if (row[x] !== '#') continue;
        bits[y][x + 1] = true;
        const n1 = row[x + 1], n2 = row[x + 2];
        if ((n1 === undefined || n1 === '.') && (n2 === undefined || n2 === '.')) bits[y][x + 2] = true;
      }
    });
    FONT[ch] = bits;
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  const glyphCache = new Map();
  function glyph(ch, colour) {
    const key = ch + colour;
    let c = glyphCache.get(key);
    if (c) return c;
    c = makeCanvas(8, 8);
    const g = c.getContext('2d');
    g.fillStyle = C64[colour];
    const bits = FONT[ch];
    if (bits) for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (bits[y][x]) g.fillRect(x, y, 1, 1);
    glyphCache.set(key, c);
    return c;
  }

  // Draw text on the 8x8 character grid (x, y in pixels). scale 2 = big title letters.
  function text(ctx, str, x, y, colour, scale = 1) {
    str = String(str).toUpperCase();
    for (let i = 0; i < str.length; i++) {
      if (str[i] === ' ') continue;
      ctx.drawImage(glyph(str[i], colour), x + i * 8 * scale, y, 8 * scale, 8 * scale);
    }
  }

  // ---------------------------------------------------------------- sprites
  // Multicolor sprites: each character is one double-wide pixel.
  // '.' transparent, '1' shared multicolor 1, '2' sprite colour, '3' shared multicolor 2.
  // Robot poses, 8 double-wide pixels by 12 rows. Right-facing; mirrored for left.
  const ART = {
    stand: [
      '...33...', '...11...', '..2222..', '..3223..', '..2222..', '...11...',
      '.222222.', '.2.22.2.', '.1.22.1.', '..1111..', '..2..2..', '.11..11.',
    ],
    walk1: [ // stride: legs apart, arms swinging
      '...3....', '...1....', '..2222..', '..2233..', '..2222..', '...11...',
      '..2222..', '.2.22.2.', '1..22..1', '..1111..', '.2....2.', '11....11',
    ],
    walk2: [ // passing: legs together, arms in
      '...3....', '...1....', '..2222..', '..2233..', '..2222..', '...11...',
      '..2222..', '..2222..', '...22...', '..1111..', '...22...', '...111..',
    ],
    climbA: [ // back view, left arm reaching up, right arm down, legs apart
      '1..33...', '.2.11...', '..2222..', '..2222..', '..2222..', '...11...',
      '.222222.', '..2222.2', '..2222.1', '..1111..', '.2....2.', '11.....1',
    ],
    climbB: [ // back view, arms straight out, legs together (also the falling pose)
      '...33...', '...11...', '..2222..', '..2222..', '..2222..', '...11...',
      '22222222', '1.2222.1', '..2222..', '..1111..', '..2..2..', '.11..11.',
    ],
    climbC: [ // back view, arms out, legs wide
      '...33...', '...11...', '..2222..', '..2222..', '..2222..', '...11...',
      '22222222', '1.2222.1', '..2222..', '..1111..', '.2....2.', '11....11',
    ],
    ladderA: [ // back view on a ladder: the climbing frames, arms reaching up instead of out
      '.1.33...', '.2.11...', '..2222..', '..2222..', '..2222..', '...11...',
      '.222222.', '..22222.', '..22221.', '..1111..', '.2....2.', '11.....1',
    ],
    ladderB: [ // both hands up, legs together (also sliding down)
      '.1.33.1.', '.2.11.2.', '..2222..', '..2222..', '..2222..', '...11...',
      '.222222.', '..2222..', '..2222..', '..1111..', '..2..2..', '.11..11.',
    ],
    ladderC: [ // both hands up, legs wide
      '.1.33.1.', '.2.11.2.', '..2222..', '..2222..', '..2222..', '...11...',
      '.222222.', '..2222..', '..2222..', '..1111..', '.2....2.', '11....11',
    ],
    leap: [ // mid-jump: leaning forward, front arm reaching, legs tucked
      '....3...', '....1...', '...2222.', '...2233.', '...2222.', '2...11..',
      '.2222222', '..2222.1', '..2222..', '..1111..', '.22..22.', '.1....1.',
    ],
    lie1: [ // flat on its back, head at the left, legs twitching (two frames);
      '32222221', '.2.11.21', // the stars and birds circling its head are drawn by the game
    ],
    lie2: [
      '32222221', '.21112.1',
    ],
    rope1: [ // hand over hand up a chain (also used climbing onto a ledge)
      '...2....', '...21...', '..2222..', '..2222..', '..2222..', '...112..',
      '.222222.', '..2222..', '..2222..', '..1111..', '..2..2..', '..1221..',
    ],
    rope2: [
      '....2...', '...12...', '..2222..', '..2222..', '..2222..', '..211...',
      '.222222.', '..2222..', '..2222..', '..1111..', '.2....2.', '..1221..',
    ],
    pole: [ // sliding down a pole: hands gripping above, legs wrapped round it
      '...22...', '...11...', '..2222..', '..2222..', '..2222..', '...11...',
      '..2222..', '..2222..', '..2222..', '..1111..', '.2.11.2.', '.1....1.',
    ],
    cheer: [ // freshly assembled: both arms raised
      '1..33..1', '2..11..2', '2.2222.2', '2.3223.2', '2.2222.2', '.2.11.2.',
      '..2222..', '..2222..', '...22...', '..1111..', '..2..2..', '.11..11.',
    ],
    thumbsUp: [
      '...33...', '...11...', '..2222..', '..3223.1', '..2222.2', '...11.22',
      '..22222.', '.22222..', '.2.22...', '..1111..', '..2..2..', '.11..11.',
    ],
    arrive: [ // arms and legs flung wide (the title screen uses it)
      '2..33..2', '.2.11.2.', '..2222..', '..3223..', '..2222..', '...11...',
      '..2222..', '..2222..', '..1111..', '.2....2.', '2......2', '1......1',
    ],
    arrow: ['.....2..', '......2.', '22222222', '......2.', '.....2..'],
    crawler1: ['..22..', '.2332.', '222222', '211112', '1.1.1.'],
    crawler2: ['..22..', '.2332.', '222222', '211112', '.1.1.1'],
    stone1: ['.22.', '222.', '2222', '2212', '2112', '.112', '.22.'],
    stone2: ['..2.', '.222', '2222', '2122', '2112', '211.', '.22.'],
    bolt: ['.33.', '3223', '2112', '2112', '2112', '2222', '.22.'],
    spark1: ['.3.', '323', '.3.'],
    spark2: ['3.3', '.2.', '3.3'],
    life: ['.2222.', '.3223.', '.2222.'],
  };

  // Shared colours: [multicolor 1, multicolor 2].
  const SHARED = { player: [GREY, WHITE], crawler: [DGREY, WHITE], bolt: [ORANGE, WHITE], spark: [YELLOW, WHITE] };

  // Robot looks: the paint a robot wears. As on the C64, a sprite has its own
  // colour while the two trim colours are shared, so a look is mostly its body
  // colour. Each player starts in their own seat's look; the looks after those
  // four are for rewards to unlock later. None of them is yellow (sparks),
  // purple (crawlers) or orange (bolts), so the robot never looks like a hazard.
  const LOOKS = [
    { id: 'mint', name: 'MINT', body: LGREEN, trim: [GREEN, WHITE] }, // the default: two-tone green
    { id: 'ice', name: 'ICE', body: CYAN },
    { id: 'cherry', name: 'CHERRY', body: LRED },
    { id: 'sky', name: 'SKY', body: LBLUE },
    { id: 'chrome', name: 'CHROME', body: LGREY, reward: true },
    { id: 'forest', name: 'FOREST', body: GREEN, reward: true },
    { id: 'navy', name: 'NAVY', body: BLUE, reward: true },
    { id: 'ghost', name: 'GHOST', body: WHITE, trim: [GREY, DGREY], reward: true },
  ].map((l) => ({ trim: SHARED.player, ...l }));

  const spriteCache = new Map();
  function sprite(name, colour, shared, flip = false, rot = 0) {
    if (rot) {
      const key = name + ':' + colour + ':' + shared.join(',') + ':' + flip + ':r' + rot;
      let r = spriteCache.get(key);
      if (r) return r;
      const src = sprite(name, colour, shared, flip);
      const odd = rot % 2;
      r = makeCanvas(odd ? src.height : src.width, odd ? src.width : src.height);
      const g = r.getContext('2d');
      g.translate(r.width / 2, r.height / 2);
      g.rotate((rot * Math.PI) / 2);
      g.drawImage(src, -src.width / 2, -src.height / 2);
      spriteCache.set(key, r);
      return r;
    }
    const key = name + ':' + colour + ':' + shared.join(',') + ':' + flip;
    let c = spriteCache.get(key);
    if (c) return c;
    const rows = ART[name === 'walk3' ? 'walk1' : name]; // (walk3: a pose from older ghosts)
    const w = rows[0].length;
    c = makeCanvas(w * 2, rows.length);
    const g = c.getContext('2d');
    rows.forEach((row, y) => {
      for (let i = 0; i < w; i++) {
        const ch = row[flip ? w - 1 - i : i];
        if (ch === '.') continue;
        g.fillStyle = C64[ch === '1' ? shared[0] : ch === '2' ? colour : shared[1]];
        g.fillRect(i * 2, y, 2, 1);
      }
    });
    spriteCache.set(key, c);
    return c;
  }

  // A one-pixel line around the outside of a sprite (not into the gaps between
  // its arms and legs), a pixel bigger each way: drawn at the sprite's x - 1, y - 1.
  function outline(name, colour, flip = false, rot = 0) {
    const key = 'outline:' + name + ':' + colour + ':' + flip + ':' + rot;
    let c = spriteCache.get(key);
    if (c) return c;
    const src = sprite(name, colour, [colour, colour], flip, rot);
    const w = src.width + 2, h = src.height + 2;
    c = makeCanvas(w, h);
    const g = c.getContext('2d');
    g.drawImage(src, 1, 1);
    const px = g.getImageData(0, 0, w, h);
    const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && px.data[(y * w + x) * 4 + 3] > 0;
    // the space outside: everything empty that can be reached from the edges
    const outside = new Uint8Array(w * h), queue = [];
    for (let x = 0; x < w; x++) queue.push([x, 0], [x, h - 1]);
    for (let y = 0; y < h; y++) queue.push([0, y], [w - 1, y]);
    while (queue.length) {
      const [x, y] = queue.pop();
      if (x < 0 || y < 0 || x >= w || y >= h || outside[y * w + x] || solid(x, y)) continue;
      outside[y * w + x] = 1;
      queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    g.clearRect(0, 0, w, h);
    g.fillStyle = C64[colour];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (outside[y * w + x] && (solid(x + 1, y) || solid(x - 1, y) || solid(x, y + 1) || solid(x, y - 1))) g.fillRect(x, y, 1, 1);
    }
    spriteCache.set(key, c);
    return c;
  }

  // The upgrades as little pictures, 8 pixels square: 'shield', 'boots' or
  // 'rotor'. level 0 draws one greyed out; boots are coloured by their level.
  function kitIcon(g, kind, x, y, { level = 1, flash = false, spin = 4 } = {}) {
    const r = (c, rx, ry, w, h) => { g.fillStyle = C64[c]; g.fillRect(x + rx, y + ry, w, h); };
    if (kind === 'shield') {
      const c = level ? (flash ? WHITE : LBLUE) : DGREY;
      r(c, 1, 0, 6, 1); r(c, 0, 1, 8, 4); r(c, 1, 5, 6, 1); r(c, 2, 6, 4, 1); r(c, 3, 7, 2, 1);
      if (level) r(CYAN, 2, 2, 2, 2);
    } else if (kind === 'boots') {
      const c = level ? [ORANGE, LRED, YELLOW][Math.min(level, 3) - 1] : DGREY;
      r(c, 2, 0, 3, 5); r(c, 1, 5, 7, 2); r(level ? GREY : BLACK, 1, 7, 7, 1);
    } else {
      const c = level ? LGREY : DGREY, span = level ? spin : 4;
      r(level ? CYAN : DGREY, 4 - span, 1, span * 2, 1);
      r(c, 3, 2, 2, 4); r(c, 2, 6, 4, 2);
    }
  }

  // ---------------------------------------------------------------- character tiles
  // 4 double-wide pixels by 8 rows, like multicolor characters.
  const TILES = {
    girder: ['3333', '2222', '1..1', '.11.', '.11.', '1..1', '2222', '1111'],
    ladder: ['1..1', '1331', '1..1', '1..1', '1..1', '1331', '1..1', '1..1'],
    chain: ['.2..', '.3..', '.2..', '..2.', '..3.', '..2.', '.2..', '.3..'],
    pole: ['.31.', '.31.', '.31.', '.31.', '.31.', '.31.', '.31.', '.31.'],
    poleTop: ['3333', '.31.', '.31.', '.31.', '.31.', '.31.', '.31.', '.31.'],
  };

  // Girder colours change from level to level: [char colour, mc1, mc2].
  const SCHEMES = [
    { girder: [ORANGE, BROWN, YELLOW], border: BLUE },
    { girder: [LBLUE, BLUE, CYAN], border: DGREY },
    { girder: [GREEN, DGREY, LGREEN], border: BROWN },
    { girder: [PURPLE, RED, LRED], border: BLUE },
    { girder: [GREY, DGREY, LGREY], border: RED },
    { girder: [LRED, RED, YELLOW], border: DGREY },
  ];

  const tileCache = new Map();
  function tile(name, colours) {
    const key = name + colours.join(',');
    let c = tileCache.get(key);
    if (c) return c;
    c = makeCanvas(8, 8);
    const g = c.getContext('2d');
    TILES[name].forEach((row, y) => {
      for (let i = 0; i < 4; i++) {
        const ch = row[i];
        if (ch === '.') continue;
        g.fillStyle = C64[ch === '1' ? colours[1] : ch === '2' ? colours[0] : colours[2]];
        g.fillRect(i * 2, y, 2, 1);
      }
    });
    tileCache.set(key, c);
    return c;
  }

  root.Gfx = {
    outline, kitIcon,
    C64, FONT, ART, SHARED, SCHEMES, LOOKS, text, sprite, tile,
    colour: { BLACK, WHITE, RED, CYAN, PURPLE, GREEN, BLUE, YELLOW, ORANGE, BROWN, LRED, DGREY, GREY, LGREEN, LBLUE, LGREY },
  };
})(window);
