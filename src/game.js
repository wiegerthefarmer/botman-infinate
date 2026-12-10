// Boltwalker: an endless girder-climbing platformer in the style of 1980s C64 games.
(function () {
  'use strict';

  const { W, H, TILE, FLOORS, generateLevel } = window.Level;
  const { C64, SHARED, SCHEMES, text, sprite, tile, colour: K } = window.Gfx;

  // A PAL C64 shows a 320x200 screen inside a border: 384x272 visible pixels.
  const SCREEN_W = W * TILE, SCREEN_H = H * TILE; // 320 x 200
  const OX = 32, OY = 36;
  const CANVAS_W = 384, CANVAS_H = 272;

  const Player = window.Player;
  const { PW, PH } = Player;
  const STEP = 1 / Player.FPS; // the game runs one update per (NTSC) video frame

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  ctx.imageSmoothingEnabled = false;

  const sound = new window.SidAudio();

  // ---------- input ----------
  const keys = {};
  let pressed = {};
  let anyPressed = false;
  const GAME_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];
  addEventListener('keydown', (e) => {
    if (!keys[e.code]) { pressed[e.code] = true; anyPressed = true; }
    keys[e.code] = true;
    sound.init();
    if (GAME_KEYS.includes(e.code)) e.preventDefault();
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  // Any finished tap or click also (re)starts the sound.
  for (const ev of ['pointerup', 'touchend', 'click']) addEventListener(ev, () => sound.init(), { passive: true });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  canvas.addEventListener('pointerdown', () => { sound.init(); anyPressed = true; pressed.Enter = true; });

  for (const btn of document.querySelectorAll('[data-key]')) {
    const code = btn.dataset.key;
    const down = (e) => { e.preventDefault(); sound.init(); if (!keys[code]) { pressed[code] = true; anyPressed = true; } keys[code] = true; };
    const up = (e) => { e.preventDefault(); keys[code] = false; };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('pointercancel', up);
  }

  const input = {
    left: () => keys.ArrowLeft || keys.KeyA,
    right: () => keys.ArrowRight || keys.KeyD,
    up: () => keys.ArrowUp || keys.KeyW,
    down: () => keys.ArrowDown || keys.KeyS,
    fire: () => keys.Space || keys.KeyZ || keys.KeyX,
    firePressed: () => pressed.Space || pressed.KeyZ || pressed.KeyX,
    start: () => pressed.Enter || pressed.Space,
    pause: () => pressed.KeyP || pressed.Escape,
  };

  // ---------- state ----------
  function loadHi() {
    try { return Number(localStorage.getItem('boltwalker.hi') || 0); } catch (e) { return 0; }
  }
  // Speed 1-8 as on the old menus: frames between steps, so 1 is fastest.
  function loadSpeed() {
    try { const v = Number(localStorage.getItem('boltwalker.speed')); return v >= 1 && v <= 8 ? v : 4; } catch (e) { return 4; }
  }
  function saveSpeed() {
    try { localStorage.setItem('boltwalker.speed', String(game.speed)); } catch (e) { /* storage unavailable */ }
  }

  const game = {
    state: 'boot', // boot | loading | title | intro | play | dying | clear | over
    timer: 0,
    paused: false,
    level: 1,
    score: 0,
    lives: 3,
    hi: loadHi(),
    speed: loadSpeed(),
    lv: null,
    scheme: SCHEMES[0],
    bolts: [],
    crawlers: [],
    sparks: [],
    warnings: [],
    particles: [],
    sparkTimer: 0,
    graceTimer: 0,
    time: 0,
    frame: 0,
  };
  const player = {};

  function startLevel(n) {
    game.level = n;
    game.lv = generateLevel(n);
    game.scheme = SCHEMES[(n - 1) % SCHEMES.length];
    game.bolts = game.lv.bolts.map((b) => ({ ...b, got: false }));
    game.crawlers = game.lv.crawlers.map((c) => ({ ...c }));
    spawnPlayer();
    game.state = 'intro';
    game.timer = 2;
    sound.song('start');
  }

  function spawnPlayer() {
    const s = game.lv.start;
    for (const k of Object.keys(player)) delete player[k];
    Object.assign(player, Player.create(s.x * TILE + TILE / 2, s.row * TILE, s.x < W / 2 ? 1 : -1), { stepCount: 0, climbNote: 0 });
    game.sparks = [];
    game.warnings = [];
    game.sparkTimer = game.lv.sparkInterval;
    game.graceTimer = 2;
  }

  function newGame() {
    game.score = 0;
    game.lives = 3;
    sound.stop();
    startLevel(1);
  }

  function toTitle() {
    game.state = 'title';
    game.lv = null;
    sound.song('title');
  }

  function solidAt(c, r) {
    return r >= 0 && r < H && c >= 0 && c < W && game.lv.solid[r][c];
  }

  const env = {
    TILE, W, H,
    solid: solidAt,
    get ladders() { return game.lv.ladders; },
    get speed() { return game.speed; },
  };

  // Enemies run at the same pace as the player: speed 4 is the reference.
  const pace = () => 4 / game.speed;

  function die() {
    if (game.state !== 'play') return;
    if (Player.kill(player)) startDying();
  }

  function startDying() {
    game.state = 'dying';
    game.timer = 8; // safety net; normally the death animation ends it
    sound.sfx('die');
  }

  function burst(x, y, colours, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 70;
      game.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: 0.6 + Math.random() * 0.5, c: colours[i % colours.length] });
    }
  }

  // ---------- update ----------
  function updatePlayer(active) {
    const inp = active ? {
      left: input.left(), right: input.right(), up: input.up(), down: input.down(),
      fire: input.fire(), firePressed: input.firePressed(),
    } : {};
    for (const e of Player.update(player, inp, env)) {
      if (e === 'step') { if (++player.stepCount % 2 === 0) sound.sfx('step'); }
      else if (e === 'climb') { player.climbNote ^= 1; sound.sfx('climb', player.climbNote ? 67 : 72); }
      else if (e === 'jump') sound.sfx('jump');
      else if (e === 'land') sound.sfx('land');
      else if (e === 'died' && game.state === 'play') startDying();
      else if (e === 'done') game.timer = 0;
    }
  }

  function overlapsPlayer(x, y, hw, hh) {
    return Math.abs(x - player.x) < hw + PW / 2 - 1 && Math.abs(y - (player.y - PH / 2)) < hh + PH / 2 - 1;
  }

  function updateWorld(dt) {
    const lv = game.lv;

    for (const b of game.bolts) {
      if (b.got) continue;
      if (overlapsPlayer(b.x * TILE + 4, b.row * TILE + 4, 3, 3)) {
        b.got = true;
        game.score += 100;
        sound.sfx('bolt');
        burst(b.x * TILE + 4, b.row * TILE + 4, [K.YELLOW, K.WHITE, K.ORANGE], 10);
      }
    }
    if (game.bolts.every((b) => b.got)) {
      game.state = 'clear';
      game.timer = 2.6;
      game.bonus = 500 + game.level * 100;
      game.score += game.bonus;
      sound.song('clear');
      return;
    }

    for (const c of game.crawlers) {
      c.x += c.dir * c.speed * pace() * dt;
      if (c.x < c.minX) { c.x = c.minX; c.dir = 1; }
      if (c.x > c.maxX) { c.x = c.maxX; c.dir = -1; }
      if (overlapsPlayer(c.x, c.row * TILE - 3, 5, 2)) die();
    }

    // Sparks: a warning arrow flashes at the edge, then a spark crosses at that height.
    game.graceTimer -= dt;
    game.sparkTimer -= dt;
    if (game.sparkTimer <= 0 && game.graceTimer <= 0) {
      game.sparkTimer = (lv.sparkInterval * (0.7 + Math.random() * 0.6)) / pace();
      const side = Math.random() < 0.5 ? -1 : 1;
      game.warnings.push({ side, y: Math.round(player.y - PH / 2), t: 0.9 });
      sound.sfx('warn');
    }
    for (const w of game.warnings) {
      w.t -= dt;
      if (w.t <= 0) {
        game.sparks.push({ x: w.side < 0 ? -4 : SCREEN_W + 4, y: w.y, vx: -w.side * lv.sparkSpeed * pace() });
        sound.sfx('spark');
      }
    }
    game.warnings = game.warnings.filter((w) => w.t > 0);
    for (const s of game.sparks) {
      s.x += s.vx * dt;
      if (overlapsPlayer(s.x, s.y, 2, 2)) die();
    }
    game.sparks = game.sparks.filter((s) => s.x > -20 && s.x < SCREEN_W + 20);
  }

  function update(dt) {
    game.time += dt;
    for (const q of game.particles) { q.vy += 200 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt; }
    game.particles = game.particles.filter((q) => q.life > 0);

    switch (game.state) {
      case 'boot':
        if (anyPressed) {
          game.state = 'loading';
          game.timer = 1.6;
        }
        break;
      case 'loading':
        game.timer -= dt;
        if (game.timer <= 0) toTitle();
        break;
      case 'title':
        if (pressed.ArrowLeft || pressed.KeyA) { game.speed = Math.max(1, game.speed - 1); saveSpeed(); sound.sfx('climb', 60 + game.speed); }
        if (pressed.ArrowRight || pressed.KeyD) { game.speed = Math.min(8, game.speed + 1); saveSpeed(); sound.sfx('climb', 60 + game.speed); }
        for (let n = 1; n <= 8; n++) if (pressed['Digit' + n]) { game.speed = n; saveSpeed(); }
        if (input.start()) newGame();
        break;
      case 'intro':
        game.timer -= dt;
        if (game.timer <= 0) game.state = 'play';
        break;
      case 'play':
        if (input.pause()) { game.paused = !game.paused; }
        if (game.paused) break;
        updatePlayer(true);
        if (game.state === 'play') updateWorld(dt);
        break;
      case 'dying':
        updatePlayer(false);
        game.timer -= dt;
        if (game.timer <= 0) {
          game.lives -= 1;
          if (game.lives < 0) {
            game.state = 'over';
            game.timer = 1;
            sound.song('over');
            if (game.score > game.hi) {
              game.hi = game.score;
              try { localStorage.setItem('boltwalker.hi', String(game.hi)); } catch (e) { /* storage unavailable */ }
            }
          } else {
            spawnPlayer();
            game.state = 'play';
          }
        }
        break;
      case 'clear':
        game.timer -= dt;
        if (game.timer <= 0) startLevel(game.level + 1);
        break;
      case 'over':
        game.timer -= dt;
        if (game.timer <= 0 && input.start()) toTitle();
        break;
    }
    if (pressed.KeyM) sound.toggleMute();
    pressed = {};
    anyPressed = false;
  }

  // ---------- drawing ----------
  // Screen coordinates: (sx, sy) inside the 320x200 screen.
  const S = (x) => OX + Math.round(x);
  const SY = (y) => OY + Math.round(y);

  function centre(str, row, col, scale = 1) {
    text(ctx, str, OX + Math.floor((SCREEN_W - str.length * 8 * scale) / 2), OY + row * 8, col, scale);
  }

  function drawBorder(colour) {
    ctx.fillStyle = C64[colour];
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.fillStyle = C64[K.BLACK];
    ctx.fillRect(OX, OY, SCREEN_W, SCREEN_H);
  }

  // Disk-loading stripes across the border, as a C64 fast loader would show.
  function drawLoadingBorder() {
    let y = 0;
    while (y < CANVAS_H) {
      const h = 1 + Math.floor(Math.random() * 6);
      ctx.fillStyle = C64[[K.BLUE, K.LBLUE, K.CYAN, K.WHITE, K.PURPLE][Math.floor(Math.random() * 5)]];
      ctx.fillRect(0, y, CANVAS_W, h);
      y += h;
    }
    ctx.fillStyle = C64[K.BLACK];
    ctx.fillRect(OX, OY, SCREEN_W, SCREEN_H);
  }

  function drawLevel() {
    const lv = game.lv;
    const g = game.scheme.girder;
    const girder = tile('girder', g);
    for (const r of FLOORS) {
      for (let c = 0; c < W; c++) if (lv.solid[r][c]) ctx.drawImage(girder, OX + c * TILE, OY + r * TILE);
    }
    const ladder = tile('ladder', [K.GREY, K.GREY, K.LGREY]);
    for (const l of lv.ladders) {
      for (let r = l.top - 1; r < l.bottom; r++) ctx.drawImage(ladder, OX + l.x * TILE, OY + r * TILE);
    }
  }

  function drawBolts() {
    const flash = Math.floor(game.time * 6) % 2;
    for (const b of game.bolts) {
      if (b.got) continue;
      const bob = Math.floor(game.time * 4 + b.x) % 4 === 0 ? 1 : 0;
      ctx.drawImage(sprite('bolt', flash ? K.YELLOW : K.ORANGE, SHARED.bolt), S(b.x * TILE), SY(b.row * TILE + bob));
    }
  }

  function drawPlayer() {
    if (game.state === 'over') return;
    const p = player;
    if (game.graceTimer > 1.4 && game.state === 'play' && Math.floor(game.time * 12) % 2) return;
    const ps = Player.pose(p);
    const img = sprite(ps.name, K.LGREEN, SHARED.player, ps.flip, ps.rot);
    // Feet on p.y; rotated tumble frames are centred on the body instead.
    const top = ps.rot ? p.y - 6 - img.height / 2 : p.y - img.height;
    ctx.drawImage(img, S(p.x - img.width / 2), SY(top));
  }

  function drawCrawlers() {
    for (const c of game.crawlers) {
      const f = Math.floor(game.time * 8 + c.x) % 2 ? 'crawler1' : 'crawler2';
      ctx.drawImage(sprite(f, K.PURPLE, SHARED.crawler, c.dir < 0), S(c.x - 6), SY(c.row * TILE - 5));
    }
  }

  function drawSparks() {
    for (const w of game.warnings) {
      if (Math.floor(w.t * 10) % 2) continue;
      text(ctx, w.side < 0 ? '>' : '<', w.side < 0 ? OX : OX + SCREEN_W - 8, SY(w.y - 4), K.LRED);
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(OX, OY, SCREEN_W, SCREEN_H);
    ctx.clip();
    for (const s of game.sparks) {
      const f = Math.floor(game.time * 20) % 2 ? 'spark1' : 'spark2';
      ctx.drawImage(sprite(f, K.YELLOW, SHARED.spark), S(s.x - 3), SY(s.y - 1));
    }
    ctx.restore();
  }

  function drawParticles() {
    ctx.save();
    ctx.beginPath();
    ctx.rect(OX, OY, SCREEN_W, SCREEN_H);
    ctx.clip();
    for (const q of game.particles) {
      if (q.life < 0.2 && Math.floor(game.time * 20) % 2) continue;
      ctx.fillStyle = C64[q.c];
      ctx.fillRect(S(q.x), SY(q.y), 2, 1);
    }
    ctx.restore();
  }

  function pad(n, len) { return String(n).padStart(len, '0'); }

  function drawHud() {
    text(ctx, 'SCORE ' + pad(game.score, 6), OX, OY, K.WHITE);
    text(ctx, 'HI ' + pad(Math.max(game.hi, game.score), 6), OX + 16 * 8, OY, K.LGREY);
    text(ctx, 'LEVEL ' + pad(game.level, 2), OX + 31 * 8, OY, K.YELLOW);
    const left = game.bolts.filter((b) => !b.got).length;
    text(ctx, 'BOLTS ' + pad(left, 2), OX, OY + 8, K.CYAN);
    for (let i = 0; i < Math.max(0, game.lives); i++) {
      ctx.drawImage(sprite('life', K.LGREEN, SHARED.player), OX + SCREEN_W - 14 - i * 14, OY + 10);
    }
  }

  // Raster bars: horizontal colour bands cycling behind the title, as on C64 intros.
  const BAR = [K.BLUE, K.LBLUE, K.CYAN, K.WHITE, K.CYAN, K.LBLUE, K.BLUE, K.PURPLE, K.LRED, K.YELLOW, K.WHITE, K.YELLOW, K.LRED, K.PURPLE];
  function drawRasterBars(y0, h) {
    for (let y = 0; y < h; y++) {
      const c = BAR[(y + Math.floor(game.time * 30)) % BAR.length];
      ctx.fillStyle = C64[c];
      ctx.fillRect(OX, OY + y0 + y, SCREEN_W, 1);
    }
  }

  function drawTitle() {
    drawRasterBars(20, 36);
    ctx.fillStyle = C64[K.BLACK];
    ctx.fillRect(OX + 72, OY + 26, 176, 24);
    centre('BOLTWALKER', 3.5, K.YELLOW, 2);
    centre('AN ENDLESS GIRDER CLIMB', 8, K.LGREY);
    // Little demo row: bolt, robot, crawler.
    ctx.drawImage(sprite('bolt', Math.floor(game.time * 6) % 2 ? K.YELLOW : K.ORANGE, SHARED.bolt), OX + 108, OY + 91);
    text(ctx, '100', OX + 120, OY + 92, K.WHITE);
    const walk = ['walk1', 'stand', 'walk2', 'stand'][Math.floor(game.time * 8) % 4];
    ctx.drawImage(sprite(walk, K.LGREEN, SHARED.player), OX + 158, OY + 85);
    ctx.drawImage(sprite(Math.floor(game.time * 8) % 2 ? 'crawler1' : 'crawler2', K.PURPLE, SHARED.crawler), OX + 190, OY + 95);
    centre('COLLECT EVERY BOLT', 14, K.WHITE);
    centre('DODGE SPARKS AND CRAWLERS', 15, K.WHITE);
    centre("DON'T FALL TOO FAR", 16, K.WHITE);
    if (Math.floor(game.time * 2) % 2 === 0) centre('PRESS SPACE TO PLAY', 20, K.LGREEN);
    centre('SPEED ' + game.speed + '  (1 FAST - 8 SLOW)', 18, K.YELLOW);
    centre('ARROWS MOVE/CLIMB  Z JUMP', 22, K.GREY);
    centre('LEFT/RIGHT SPEED  P PAUSE  M SOUND', 23, K.GREY);
    if (game.hi) centre('HI SCORE ' + pad(game.hi, 6), 11, K.CYAN);
    if (sound.muted) centre('SOUND OFF - PRESS M', 10, K.LRED);
    else if (!sound.running && Math.floor(game.time * 2) % 2) centre('TAP OR CLICK HERE FOR SOUND', 10, K.LRED);
  }

  function draw() {
    if (game.state === 'loading') drawLoadingBorder();
    else drawBorder(game.state === 'boot' || game.state === 'title' ? K.LBLUE : game.scheme.border);

    switch (game.state) {
      case 'boot':
        centre('BOLTWALKER', 9, K.LBLUE);
        if (Math.floor(game.time * 2) % 2 === 0) centre('PRESS ANY KEY', 12, K.WHITE);
        centre('A LOVE LETTER TO THE C64', 20, K.GREY);
        return;
      case 'loading':
        centre('LOADING', 12, K.WHITE);
        return;
      case 'title':
        drawTitle();
        return;
    }

    drawLevel();
    drawBolts();
    drawCrawlers();
    drawPlayer();
    drawSparks();
    drawParticles();
    drawHud();

    const box = (rows) => {
      ctx.fillStyle = C64[K.BLACK];
      ctx.fillRect(OX + 64, OY + rows[0] * 8 - 4, 192, (rows[1] - rows[0] + 1) * 8 + 8);
    };
    switch (game.state) {
      case 'intro':
        box([11, 13]);
        centre('LEVEL ' + game.level, 11, K.YELLOW);
        centre('GET READY', 13, Math.floor(game.time * 4) % 2 ? K.WHITE : K.LGREY);
        break;
      case 'clear':
        box([11, 13]);
        centre('LEVEL CLEAR!', 11, K.YELLOW);
        centre('BONUS ' + game.bonus, 13, K.WHITE);
        break;
      case 'over':
        box([10, 14]);
        centre('GAME OVER', 10, K.LRED);
        centre('REACHED LEVEL ' + game.level, 12, K.WHITE);
        if (game.timer <= 0 && Math.floor(game.time * 2) % 2 === 0) centre('PRESS SPACE', 14, K.LGREEN);
        break;
    }
    if (game.paused && game.state === 'play') { box([12, 12]); centre('PAUSED', 12, K.WHITE); }
  }

  // ---------- loop ----------
  let last = performance.now(), acc = 0;
  function frame(now) {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= STEP) { update(STEP); acc -= STEP; }
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Exposed for automated smoke tests.
  window.__boltwalker = { game, player, startLevel, sound };
})();
