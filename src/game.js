// Boltwalker: an endless girder-climbing platformer.
(function () {
  'use strict';

  const { W, H, TILE, generateLevel } = window.Level;
  const HUD = 24;
  const VIEW_W = W * TILE;
  const VIEW_H = H * TILE + HUD;

  const GRAVITY = 900;
  const JUMP_V = 265;
  const RUN = 90;
  const CLIMB = 70;
  const LETHAL_FALL = 130; // pixels; one floor (80px) is safe, two are not
  const PW = 10, PH = 14;
  const STEP = 1 / 120;

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;

  // ---------- input ----------
  const keys = {};
  let pressed = {};
  const GAME_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];
  addEventListener('keydown', (e) => {
    if (!keys[e.code]) pressed[e.code] = true;
    keys[e.code] = true;
    if (GAME_KEYS.includes(e.code)) e.preventDefault();
    audio.unlock();
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  const input = {
    left: () => keys.ArrowLeft || keys.KeyA,
    right: () => keys.ArrowRight || keys.KeyD,
    up: () => keys.ArrowUp || keys.KeyW,
    down: () => keys.ArrowDown || keys.KeyS,
    jump: () => pressed.Space || pressed.KeyZ || pressed.KeyX,
    start: () => pressed.Enter || pressed.Space,
    pause: () => pressed.KeyP || pressed.Escape,
  };

  // Touch controls: buttons in the page carry data-key attributes.
  for (const btn of document.querySelectorAll('[data-key]')) {
    const code = btn.dataset.key;
    const down = (e) => { e.preventDefault(); if (!keys[code]) pressed[code] = true; keys[code] = true; audio.unlock(); };
    const up = (e) => { e.preventDefault(); keys[code] = false; };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('pointercancel', up);
  }

  // ---------- audio ----------
  const audio = {
    ctx: null,
    muted: false,
    unlock() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    },
    tone(freq, dur, type = 'square', vol = 0.08, slide = 0) {
      if (!this.ctx || this.muted) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t);
      o.stop(t + dur);
    },
    jump() { this.tone(330, 0.12, 'square', 0.05, 330); },
    bolt() { this.tone(880, 0.06, 'square', 0.06); setTimeout(() => this.tone(1320, 0.08, 'square', 0.05), 50); },
    die() { this.tone(400, 0.6, 'sawtooth', 0.08, -360); },
    warn() { this.tone(220, 0.08, 'triangle', 0.05); },
    clear() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.12, 'square', 0.06), i * 90)); },
  };

  // ---------- game state ----------
  const game = {
    state: 'title', // title | intro | play | dying | clear | over
    timer: 0,
    paused: false,
    level: 1,
    score: 0,
    lives: 3,
    hi: Number(localStorage.getItem('boltwalker.hi') || 0),
    lv: null,
    bolts: [],
    crawlers: [],
    sparks: [],
    warnings: [],
    sparkTimer: 0,
    graceTimer: 0,
    particles: [],
    time: 0,
  };
  const player = {};

  function startLevel(n) {
    game.level = n;
    game.lv = generateLevel(n);
    game.bolts = game.lv.bolts.map((b) => ({ ...b, got: false }));
    game.crawlers = game.lv.crawlers.map((c) => ({ ...c }));
    spawnPlayer();
    game.state = 'intro';
    game.timer = 1.6;
  }

  function spawnPlayer() {
    const s = game.lv.start;
    Object.assign(player, {
      x: s.x * TILE + TILE / 2, y: s.row * TILE,
      vx: 0, vy: 0, face: s.x < W / 2 ? 1 : -1,
      onGround: true, climbing: false, ladder: null,
      peakY: s.row * TILE, anim: 0,
    });
    game.sparks = [];
    game.warnings = [];
    game.sparkTimer = game.lv.sparkInterval;
    game.graceTimer = 2;
  }

  function newGame() {
    game.score = 0;
    game.lives = 3;
    startLevel(1);
  }

  function solidAt(c, r) {
    return r >= 0 && r < H && c >= 0 && c < W && game.lv.solid[r][c];
  }

  function supported(x, r) {
    return solidAt(Math.floor((x - PW / 2 + 2) / TILE), r) || solidAt(Math.floor((x + PW / 2 - 2) / TILE), r);
  }

  function ladderAt(x, y, dir) {
    for (const l of game.lv.ladders) {
      const cx = l.x * TILE + TILE / 2;
      if (Math.abs(x - cx) > 6) continue;
      const top = l.top * TILE, bot = l.bottom * TILE;
      if (dir < 0 && y > top && y <= bot) return l;
      if (dir > 0 && y >= top && y < bot) return l;
    }
    return null;
  }

  function die(reason) {
    if (game.state !== 'play') return;
    game.state = 'dying';
    game.timer = 1.4;
    game.deathReason = reason;
    audio.die();
    burst(player.x, player.y - PH / 2, '#7ef9ff', 24);
  }

  function burst(x, y, color, n) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 120;
      game.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 0.6 + Math.random() * 0.4, color });
    }
  }

  // ---------- update ----------
  function updatePlayer(dt) {
    const p = player;
    const left = input.left(), right = input.right(), up = input.up(), down = input.down();

    if (!p.climbing && (up || down)) {
      const l = ladderAt(p.x, p.y, up ? -1 : 1);
      if (l && (p.onGround || p.vy >= 0 || up)) {
        p.climbing = true; p.ladder = l; p.onGround = false;
        p.x = l.x * TILE + TILE / 2; p.vx = 0; p.vy = 0;
      }
    }

    if (p.climbing) {
      const l = p.ladder;
      const top = l.top * TILE, bot = l.bottom * TILE;
      const dir = (down ? 1 : 0) - (up ? 1 : 0);
      p.y = Math.min(bot, Math.max(top, p.y + dir * CLIMB * dt));
      if (dir) p.anim += dt * 8;
      const atEnd = p.y === top || p.y === bot;
      if (atEnd && (left || right) && !dir) {
        p.climbing = false; p.ladder = null; p.onGround = true;
      } else {
        return;
      }
    }

    p.vx = (right ? 1 : 0) - (left ? 1 : 0);
    if (p.vx) p.face = p.vx;
    p.vx *= RUN;

    if (p.onGround && input.jump()) {
      p.vy = -JUMP_V; p.onGround = false; p.peakY = p.y;
      audio.jump();
    }

    const prevY = p.y;
    p.x = Math.min(VIEW_W - PW / 2, Math.max(PW / 2, p.x + p.vx * dt));
    if (p.onGround) {
      if (p.vx) p.anim += dt * 10;
      if (!supported(p.x, Math.round(p.y / TILE))) {
        p.onGround = false; p.vy = 0; p.peakY = p.y;
      }
    }
    if (!p.onGround) {
      p.vy = Math.min(p.vy + GRAVITY * dt, 420);
      p.y += p.vy * dt;
      p.peakY = Math.min(p.peakY, p.y);
      if (p.vy >= 0) {
        for (let r = Math.ceil(prevY / TILE); r * TILE <= p.y; r++) {
          if (r * TILE >= prevY && supported(p.x, r)) {
            p.y = r * TILE; p.vy = 0; p.onGround = true;
            if (p.y - p.peakY > LETHAL_FALL) die('fall');
            break;
          }
        }
      }
      if (p.y > H * TILE + 40) die('fall');
    }
  }

  function overlapsPlayer(x, y, hw, hh) {
    const px = player.x, py = player.y - PH / 2;
    return Math.abs(x - px) < hw + PW / 2 - 2 && Math.abs(y - py) < hh + PH / 2 - 2;
  }

  function updateWorld(dt) {
    const lv = game.lv;

    for (const b of game.bolts) {
      if (b.got) continue;
      if (overlapsPlayer(b.x * TILE + 8, b.row * TILE + 8, 5, 5)) {
        b.got = true;
        game.score += 100;
        audio.bolt();
        burst(b.x * TILE + 8, b.row * TILE + 8, '#ffd84a', 10);
      }
    }
    if (game.bolts.every((b) => b.got)) {
      game.state = 'clear';
      game.timer = 2;
      game.score += 500 + game.level * 100;
      audio.clear();
      return;
    }

    for (const c of game.crawlers) {
      c.x += c.dir * c.speed * dt;
      if (c.x < c.minX) { c.x = c.minX; c.dir = 1; }
      if (c.x > c.maxX) { c.x = c.maxX; c.dir = -1; }
      if (overlapsPlayer(c.x, c.row * TILE - 4, 6, 4)) die('crawler');
    }

    // Sparks: a warning flashes at the screen edge, then a spark crosses at that height.
    game.graceTimer -= dt;
    game.sparkTimer -= dt;
    if (game.sparkTimer <= 0 && game.graceTimer <= 0) {
      game.sparkTimer = lv.sparkInterval * (0.7 + Math.random() * 0.6);
      const side = Math.random() < 0.5 ? -1 : 1;
      game.warnings.push({ side, y: player.y - PH / 2, t: 0.8 });
      audio.warn();
    }
    for (const w of game.warnings) {
      w.t -= dt;
      if (w.t <= 0) {
        game.sparks.push({ x: w.side < 0 ? -8 : VIEW_W + 8, y: w.y, vx: -w.side * lv.sparkSpeed, trail: [] });
      }
    }
    game.warnings = game.warnings.filter((w) => w.t > 0);
    for (const s of game.sparks) {
      s.trail.unshift({ x: s.x, y: s.y });
      if (s.trail.length > 8) s.trail.pop();
      s.x += s.vx * dt;
      if (overlapsPlayer(s.x, s.y, 3, 3)) die('spark');
    }
    game.sparks = game.sparks.filter((s) => s.x > -40 && s.x < VIEW_W + 40);
  }

  function updateParticles(dt) {
    for (const q of game.particles) {
      q.vy += 300 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt;
    }
    game.particles = game.particles.filter((q) => q.life > 0);
  }

  function update(dt) {
    game.time += dt;
    updateParticles(dt);

    switch (game.state) {
      case 'title':
        if (input.start()) newGame();
        break;
      case 'intro':
        game.timer -= dt;
        if (game.timer <= 0) game.state = 'play';
        break;
      case 'play':
        if (input.pause()) game.paused = !game.paused;
        if (game.paused) break;
        updatePlayer(dt);
        if (game.state === 'play') updateWorld(dt);
        break;
      case 'dying':
        game.timer -= dt;
        if (game.timer <= 0) {
          game.lives -= 1;
          if (game.lives < 0) {
            game.state = 'over';
            if (game.score > game.hi) {
              game.hi = game.score;
              localStorage.setItem('boltwalker.hi', String(game.hi));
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
        if (input.start()) newGame();
        break;
    }
    if (pressed.KeyM) audio.muted = !audio.muted;
    pressed = {};
  }

  // ---------- drawing ----------
  const COL = {
    bg1: '#0b1026', bg2: '#1b1240',
    girder: '#e2572b', girderDark: '#8f2f17', girderLight: '#ff9a5c',
    ladder: '#9fb4c8', ladderDark: '#56687a',
    bolt: '#ffd84a', boltDark: '#b8901a',
    bot: '#4fe3c1', botDark: '#1f8f78', visor: '#0b1026', eye: '#ff4fa3',
    crawler: '#b06cff', crawlerDark: '#6a34b0',
    spark: '#fff7c2', sparkGlow: '#ffb02e',
    text: '#f3f1ff', dim: '#8d89b8', warn: '#ff3d5a',
  };

  let bgCache = null;
  function drawBackground() {
    if (!bgCache) {
      bgCache = document.createElement('canvas');
      bgCache.width = VIEW_W; bgCache.height = H * TILE;
      const b = bgCache.getContext('2d');
      const g = b.createLinearGradient(0, 0, 0, H * TILE);
      g.addColorStop(0, COL.bg1); g.addColorStop(1, COL.bg2);
      b.fillStyle = g; b.fillRect(0, 0, VIEW_W, H * TILE);
      // distant city silhouette
      b.fillStyle = '#16123a';
      let x = 0;
      const rnd = (s => () => ((s = (s * 16807) % 2147483647) / 2147483647))(7);
      while (x < VIEW_W) {
        const w = 20 + rnd() * 40, h = 40 + rnd() * 140;
        b.fillRect(x, H * TILE - h, w, h);
        b.fillStyle = '#231c55';
        for (let wy = H * TILE - h + 6; wy < H * TILE - 6; wy += 10)
          for (let wx = x + 4; wx < x + w - 4; wx += 8) if (rnd() < 0.25) b.fillRect(wx, wy, 3, 4);
        b.fillStyle = '#16123a';
        x += w + 4;
      }
      for (let i = 0; i < 60; i++) {
        b.fillStyle = rnd() < 0.5 ? '#3b3680' : '#6c66c0';
        b.fillRect(rnd() * VIEW_W, rnd() * H * TILE * 0.6, 1, 1);
      }
    }
    ctx.drawImage(bgCache, 0, HUD);
  }

  function drawGirders() {
    const { solid, FLOORS } = game.lv;
    for (const r of FLOORS) {
      for (let c = 0; c < W; c++) {
        if (!solid[r][c]) continue;
        const x = c * TILE, y = HUD + r * TILE;
        ctx.fillStyle = COL.girderDark;
        ctx.fillRect(x, y, TILE, TILE);
        ctx.fillStyle = COL.girder;
        ctx.fillRect(x, y, TILE, 3);
        ctx.fillRect(x, y + TILE - 3, TILE, 3);
        // truss diagonal
        ctx.strokeStyle = COL.girder;
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (c % 2) { ctx.moveTo(x, y + 3); ctx.lineTo(x + TILE, y + TILE - 3); }
        else { ctx.moveTo(x, y + TILE - 3); ctx.lineTo(x + TILE, y + 3); }
        ctx.stroke();
        ctx.fillStyle = COL.girderLight;
        ctx.fillRect(x + 2, y + 1, 2, 1);
        ctx.fillRect(x + TILE - 4, y + 1, 2, 1);
      }
    }
  }

  function drawLadders() {
    for (const l of game.lv.ladders) {
      const x = l.x * TILE, y0 = HUD + l.top * TILE - 6, y1 = HUD + l.bottom * TILE;
      ctx.fillStyle = COL.ladderDark;
      ctx.fillRect(x + 2, y0, 2, y1 - y0);
      ctx.fillRect(x + TILE - 4, y0, 2, y1 - y0);
      ctx.fillStyle = COL.ladder;
      for (let y = y1 - 4; y > y0; y -= 5) ctx.fillRect(x + 3, y, TILE - 6, 2);
    }
  }

  function drawBolts() {
    for (const b of game.bolts) {
      if (b.got) continue;
      const cx = b.x * TILE + 8, cy = HUD + b.row * TILE + 8 + Math.sin(game.time * 3 + b.x) * 1.5;
      const sx = Math.abs(Math.cos(game.time * 2.5 + b.x * 0.7));
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(Math.max(0.2, sx), 1);
      ctx.fillStyle = COL.boltDark;
      hex(0, 0, 6);
      ctx.fillStyle = COL.bolt;
      hex(0, -0.5, 5);
      ctx.fillStyle = COL.boltDark;
      ctx.beginPath(); ctx.arc(0, 0, 2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function hex(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + (i * Math.PI) / 3;
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  }

  function drawPlayer() {
    if (game.state === 'dying') return;
    const p = player;
    if (game.graceTimer > 0 && game.state === 'play' && Math.floor(game.time * 12) % 2) return;
    const x = Math.round(p.x), y = HUD + Math.round(p.y);
    ctx.save();
    ctx.translate(x, y);
    if (!p.climbing) ctx.scale(p.face, 1);
    // legs
    ctx.fillStyle = COL.botDark;
    const step = p.onGround && p.vx ? Math.sin(p.anim) * 2 : 0;
    if (p.climbing) {
      const s = Math.sin(p.anim) * 2;
      ctx.fillRect(-4, -4 + s, 3, 4); ctx.fillRect(1, -4 - s, 3, 4);
    } else if (!p.onGround) {
      ctx.fillRect(-4, -5, 3, 3); ctx.fillRect(1, -4, 3, 3);
    } else {
      ctx.fillRect(-4 + step, -4, 3, 4); ctx.fillRect(1 - step, -4, 3, 4);
    }
    // body
    ctx.fillStyle = COL.bot;
    ctx.fillRect(-5, -13, 10, 9);
    ctx.fillStyle = COL.botDark;
    ctx.fillRect(-5, -6, 10, 2);
    if (p.climbing) {
      // back view: panel and both arms up
      ctx.fillRect(-2, -11, 4, 3);
      ctx.fillStyle = COL.bot;
      const s = Math.sin(p.anim) * 2;
      ctx.fillRect(-7, -15 - s, 2, 6); ctx.fillRect(5, -15 + s, 2, 6);
    } else {
      // visor + eye
      ctx.fillStyle = COL.visor;
      ctx.fillRect(-1, -11, 6, 4);
      ctx.fillStyle = COL.eye;
      ctx.fillRect(2, -10, 2, 2);
      // arm
      ctx.fillStyle = COL.botDark;
      ctx.fillRect(-3, -8 + (p.onGround ? -step * 0.5 : -2), 2, 4);
    }
    // antenna
    ctx.fillStyle = COL.botDark;
    ctx.fillRect(-1, -16, 1, 3);
    ctx.fillStyle = Math.floor(game.time * 3) % 2 ? COL.eye : COL.bolt;
    ctx.fillRect(-2, -17, 3, 2);
    ctx.restore();
  }

  function drawCrawlers() {
    for (const c of game.crawlers) {
      const x = Math.round(c.x), y = HUD + c.row * TILE;
      const leg = Math.sin(game.time * 14 + c.x) * 1.5;
      ctx.fillStyle = COL.crawlerDark;
      for (let i = -1; i <= 1; i++) ctx.fillRect(x + i * 4 - 1 + (i % 2 ? leg : -leg), y - 3, 2, 3);
      ctx.fillStyle = COL.crawler;
      ctx.beginPath();
      ctx.ellipse(x, y - 4, 7, 5, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + c.dir * 3 - 1, y - 7, 2, 2);
    }
  }

  function drawSparks() {
    for (const w of game.warnings) {
      if (Math.floor(w.t * 10) % 2) continue;
      const x = w.side < 0 ? 4 : VIEW_W - 4, y = HUD + w.y;
      ctx.fillStyle = COL.warn;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - w.side * 8, y - 5);
      ctx.lineTo(x - w.side * 8, y + 5);
      ctx.closePath();
      ctx.fill();
    }
    for (const s of game.sparks) {
      s.trail.forEach((t, i) => {
        ctx.fillStyle = `rgba(255,176,46,${0.5 - i * 0.06})`;
        ctx.fillRect(t.x - 2, HUD + t.y - 2, 4, 4);
      });
      ctx.fillStyle = COL.sparkGlow;
      ctx.beginPath(); ctx.arc(s.x, HUD + s.y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = COL.spark;
      const j = Math.random() * 2;
      ctx.beginPath(); ctx.arc(s.x, HUD + s.y, 2.5 + j * 0.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawParticles() {
    for (const q of game.particles) {
      ctx.globalAlpha = Math.min(1, q.life * 2);
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x - 1, HUD + q.y - 1, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  function text(str, x, y, size, color, align = 'center') {
    ctx.font = `${size}px "Courier New", monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#000';
    ctx.fillText(str, x + 1, y + 1);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawHud() {
    ctx.fillStyle = '#05071a';
    ctx.fillRect(0, 0, VIEW_W, HUD);
    ctx.fillStyle = COL.girder;
    ctx.fillRect(0, HUD - 2, VIEW_W, 2);
    text('SCORE ' + String(game.score).padStart(6, '0'), 8, 12, 14, COL.text, 'left');
    text('HI ' + String(Math.max(game.hi, game.score)).padStart(6, '0'), 180, 12, 14, COL.dim, 'left');
    if (game.lv) {
      text('LEVEL ' + game.level, 330, 12, 14, COL.bolt, 'left');
      const left = game.bolts.filter((b) => !b.got).length;
      text('BOLTS ' + left, 440, 12, 14, COL.text, 'left');
    }
    for (let i = 0; i < Math.max(0, game.lives); i++) {
      ctx.fillStyle = COL.bot;
      ctx.fillRect(VIEW_W - 14 - i * 14, 7, 8, 8);
      ctx.fillStyle = COL.visor;
      ctx.fillRect(VIEW_W - 11 - i * 14, 9, 4, 3);
    }
  }

  function panel(lines) {
    ctx.fillStyle = 'rgba(5,7,26,0.78)';
    ctx.fillRect(0, HUD, VIEW_W, H * TILE);
    lines.forEach(([s, size, color], i) => text(s, VIEW_W / 2, HUD + 140 + i * 30, size, color));
  }

  function draw() {
    drawBackground();
    if (game.lv) {
      drawLadders();
      drawGirders();
      drawBolts();
      drawCrawlers();
      drawPlayer();
      drawSparks();
    }
    drawParticles();
    drawHud();

    const blink = Math.floor(game.time * 2) % 2 === 0;
    switch (game.state) {
      case 'title':
        panel([
          ['BOLTWALKER', 40, COL.bolt],
          ['an endless girder climber', 16, COL.dim],
          ['', 10, COL.text],
          ['Collect every bolt. Dodge sparks and crawlers.', 14, COL.text],
          ['A long fall will scrap you.', 14, COL.text],
          ['', 10, COL.text],
          [blink ? 'PRESS ENTER OR SPACE' : '', 18, COL.text],
          ['arrows/WASD move & climb   Z/X/space jump   P pause   M mute', 12, COL.dim],
        ]);
        break;
      case 'intro':
        text('LEVEL ' + game.level, VIEW_W / 2, HUD + 150, 32, COL.bolt);
        text('seed ' + game.lv.seed.toString(16).padStart(8, '0'), VIEW_W / 2, HUD + 180, 12, COL.dim);
        break;
      case 'clear':
        text('LEVEL CLEAR!', VIEW_W / 2, HUD + 150, 32, COL.bolt);
        text('bonus ' + (500 + game.level * 100), VIEW_W / 2, HUD + 182, 16, COL.text);
        break;
      case 'over':
        panel([
          ['GAME OVER', 40, COL.warn],
          ['score ' + game.score + '   reached level ' + game.level, 16, COL.text],
          ['', 10, COL.text],
          [blink ? 'PRESS ENTER TO TRY AGAIN' : '', 18, COL.text],
        ]);
        break;
    }
    if (game.paused && game.state === 'play') panel([['PAUSED', 32, COL.text], ['press P to resume', 14, COL.dim]]);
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
  window.__boltwalker = { game, player, startLevel };
})();
