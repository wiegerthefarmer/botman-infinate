// Player movement, step by step, in the manner of early-80s C64 platformers:
// the character moves in fixed steps on a frame counter rather than with smooth
// physics. Measured motion it follows:
//   walk   4px a step, two leg poses alternating each step
//   climb  2px a step, four-pose limb cycle
//   jump   fixed arc, 2px up for 6 steps, hang 3, 2px down for 6; no steering in the air
//   fall   straight down, 2px every half step, no sideways drift
//   jump   catches any ladder it passes
//   death  tumbling hops, a plunge through every girder to the bottom of the screen,
//          one last bounce, then lying flat with stars over the head; the next life
//          arrives in a spread-arms pose
// Works in the browser (window.Player) and in Node (module.exports) for tests.
(function (root) {
  'use strict';

  const FPS = 60;            // NTSC video frames per second: the step clock
  const STEP_X = 4;
  const CLIMB_Y = 2;
  const FALL_Y = 2;
  const JUMP_DY = [-2, -2, -2, -2, -2, -2, 0, 0, 0, 2, 2, 2, 2, 2, 2];
  const JUMP_DX = [4, 0, 4, 0, 4, 4, 4, 4, 4, 4, 4, 0, 4, 0, 4];
  // Death script pieces, one entry per half step: [dx (times facing), dy, tumble?].
  const HOP_IN_PLACE = [[0, -2], [0, -2], [0, 0], [0, 0], [0, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 2]];
  const HOP_SIDEWAYS = [[4, -2], [4, -2], [4, 0], [4, 0], [4, 2], [4, 2]];
  const LIE_STEPS = 65;      // steps lying dazed (about 4 seconds at speed 4)
  const ARRIVE_FRAMES = 43;  // frames in the arrival pose before control returns
  const LETHAL_FALL = 44;    // free fall in pixels: one floor (40px) is survivable, two are not
  const PW = 8, PH = 12;     // hitbox

  function create(x, y, face, arriving) {
    return {
      x, y, face: face || 1, state: arriving ? 'arrive' : 'stand', arriveClock: 0,
      deathScript: null, deathStep: 0, plunge: false,
      stepClock: 0, fallClock: 0, fireLatch: false, tapX: 0, tapY: 0,
      walkPhase: 0, climbPhase: 0, ladder: null,
      jumpStep: 0, jumpDir: 0, fallDist: 0,
      lieStep: 0, lieFrame: 0, rot: 0,
    };
  }

  function supported(env, x, y) {
    if (y % env.TILE) return false;
    const r = y / env.TILE;
    return env.solid(Math.floor((x - PW / 2 + 1) / env.TILE), r) || env.solid(Math.floor((x + PW / 2 - 1) / env.TILE), r);
  }

  // A ladder the player can get onto from here going up (dir -1) or down (dir 1).
  function ladderFor(env, x, y, dir) {
    for (const l of env.ladders) {
      const cx = l.x * env.TILE + env.TILE / 2;
      if (Math.abs(x - cx) > STEP_X) continue;
      const top = l.top * env.TILE, bot = l.bottom * env.TILE;
      if (dir < 0 && y > top && y <= bot) return l;
      if (dir > 0 && y >= top && y < bot) return l;
    }
    return null;
  }

  // A ladder whose centre is exactly here and whose span holds this height.
  function ladderAt(env, x, y) {
    for (const l of env.ladders) {
      if (l.x * env.TILE + env.TILE / 2 === x && y >= l.top * env.TILE && y <= l.bottom * env.TILE) return l;
    }
    return null;
  }

  function clampX(env, x) {
    return Math.max(PW / 2, Math.min(env.W * env.TILE - PW / 2, x));
  }

  // Did moving from y0 down to y1 cross a girder top that supports us? Returns that y or -1.
  function landing(env, x, y0, y1) {
    for (let y = Math.floor(y0 / env.TILE + 1) * env.TILE; y <= y1; y += env.TILE) {
      if (y > y0 && supported(env, x, y)) return y;
    }
    return -1;
  }

  function startJump(p, dir) {
    p.state = 'jump'; p.jumpStep = 0; p.jumpDir = dir; p.ladder = null;
    if (dir) p.face = dir;
  }

  function startFall(p) {
    p.state = 'fall'; p.fallDist = 0; p.fallClock = 0; p.ladder = null;
  }

  function alive(p) {
    return p.state !== 'tumble' && p.state !== 'dead' && p.state !== 'arrive';
  }

  // cause 'shot': hop in place, hop sideways, plunge to the bottom, bounce back.
  // cause 'fall': (already landed hard) plunge to the bottom if above it, bounce forward.
  function kill(p, cause) {
    if (!alive(p)) return false;
    const f = p.face;
    const first = cause === 'fall' ? [] : [...HOP_IN_PLACE.map(([dx, dy]) => [dx, dy]), ...HOP_SIDEWAYS.map(([dx, dy]) => [dx * f, dy])];
    const bounceDir = cause === 'fall' ? f : -f;
    p.deathScript = { first, bounce: HOP_SIDEWAYS.map(([dx, dy]) => [dx * bounceDir, dy]) };
    p.state = 'tumble'; p.deathStep = 0; p.plunge = false; p.fallClock = 0; p.ladder = null; p.rot = 0;
    return true;
  }

  // One video frame. inp: {left, right, up, down, fire (held), firePressed (edge)}.
  // env: {speed 1-8, TILE, W, H, solid(c, r), ladders}. Returns sound/game events.
  function update(p, inp, env) {
    const ev = [];
    if (inp.firePressed) p.fireLatch = true;
    const speed = env.speed;
    const halfStep = Math.max(1, Math.round(speed / 2));
    p.stepClock++;
    p.fallClock++;
    const step = p.stepClock >= speed;
    if (step) p.stepClock = 0;
    const fallTick = p.fallClock >= halfStep;
    if (fallTick) p.fallClock = 0;
    // A tap shorter than a step still counts once: remember it until the next step.
    if (inp.tapX) p.tapX = inp.tapX;
    if (inp.tapY) p.tapY = inp.tapY;
    let dirX = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    let dirY = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    if (step) {
      if (!dirX) dirX = p.tapX || 0;
      if (!dirY) dirY = p.tapY || 0;
      p.tapX = p.tapY = 0;
    }

    switch (p.state) {
      case 'tumble': {
        if (!fallTick) break;
        const bottom = (env.bottom !== undefined ? env.bottom : env.H - 1) * env.TILE;
        const sc = p.deathScript;
        if (p.deathStep < sc.first.length) {
          const [dx, dy] = sc.first[p.deathStep++];
          p.x = clampX(env, p.x + dx); p.y = Math.min(bottom, p.y + dy); p.rot = (p.rot + 1) % 4;
        } else if (p.y < bottom) {
          p.y = Math.min(bottom, p.y + FALL_Y); p.plunge = true; // straight down through everything
        } else {
          const k = p.deathStep - sc.first.length;
          if (k < sc.bounce.length) {
            const [dx, dy] = sc.bounce[k];
            p.x = clampX(env, p.x + dx); p.y = Math.min(bottom, p.y + dy); p.rot = (p.rot + 1) % 4; p.plunge = false;
            p.deathStep++;
          } else {
            p.y = bottom; p.state = 'dead'; p.lieStep = 0; ev.push('dazed');
          }
        }
        break;
      }
      case 'arrive':
        if (++p.arriveClock >= ARRIVE_FRAMES) p.state = 'stand';
        break;
      case 'dead':
        if (!step) break;
        p.lieFrame ^= 1;
        if (++p.lieStep === LIE_STEPS) ev.push('done');
        break;

      case 'fall': {
        if (!fallTick) break;
        const y0 = p.y;
        p.y += FALL_Y;
        p.fallDist += FALL_Y;
        const land = landing(env, p.x, y0, p.y);
        if (land >= 0) {
          p.y = land;
          if (p.fallDist > LETHAL_FALL) { kill(p, 'fall'); ev.push('died'); }
          else { p.state = 'stand'; ev.push('land'); }
        } else if (p.y > env.H * env.TILE + 24) {
          kill(p, 'fall'); ev.push('died');
        }
        break;
      }

      case 'jump': {
        if (!step) break;
        const k = p.jumpStep;
        p.x = clampX(env, p.x + JUMP_DX[k] * p.jumpDir);
        const y0 = p.y;
        p.y += JUMP_DY[k];
        p.jumpStep++;
        // Passing a ladder mid-jump catches it.
        if (p.jumpDir && JUMP_DX[k]) {
          const l = ladderAt(env, p.x, p.y);
          if (l) { p.state = 'climb'; p.ladder = l; p.fireLatch = false; ev.push('catch'); break; }
        }
        if (JUMP_DY[k] > 0) {
          const land = landing(env, p.x, y0, p.y);
          if (land >= 0) { p.y = land; p.state = 'stand'; p.fireLatch = false; ev.push('land'); break; }
        }
        if (p.jumpStep >= JUMP_DY.length) {
          if (supported(env, p.x, p.y)) { p.state = 'stand'; ev.push('land'); }
          else startFall(p);
        }
        break;
      }

      case 'climb': {
        if (!step) break;
        const l = p.ladder;
        const top = l.top * env.TILE, bot = l.bottom * env.TILE;
        const atFloor = p.y === top || p.y === bot;
        const fire = inp.fire || p.fireLatch;
        p.fireLatch = false;
        if (atFloor && fire && (dirX || dirY < 0)) { startJump(p, dirX); ev.push('jump'); break; }
        if (atFloor && dirX && !dirY) { p.state = 'stand'; p.ladder = null; walkStep(p, dirX, env, ev); break; }
        if (dirY) {
          const ny = Math.max(top, Math.min(bot, p.y + dirY * CLIMB_Y));
          if (ny !== p.y) { p.y = ny; p.climbPhase = (p.climbPhase + 1) % 4; ev.push('climb'); }
        }
        break;
      }

      default: { // stand / walk
        if (!step) break;
        const fire = inp.fire || p.fireLatch;
        p.fireLatch = false;
        if (fire) { startJump(p, dirX); ev.push('jump'); break; }
        if (dirY) {
          const l = ladderFor(env, p.x, p.y, dirY);
          if (l) {
            p.state = 'climb'; p.ladder = l; p.x = l.x * env.TILE + env.TILE / 2;
            p.y += dirY * CLIMB_Y; p.climbPhase = (p.climbPhase + 1) % 4; ev.push('climb');
            break;
          }
        }
        if (dirX) walkStep(p, dirX, env, ev);
        else p.state = 'stand';
      }
    }
    return ev;
  }

  function walkStep(p, dir, env, ev) {
    p.face = dir;
    p.x = clampX(env, p.x + STEP_X * dir);
    p.walkPhase ^= 1;
    p.state = 'walk';
    ev.push('step');
    if (!supported(env, p.x, p.y)) startFall(p);
  }

  // Which drawing to show: name, mirrored?, quarter-turns of rotation.
  function pose(p) {
    switch (p.state) {
      case 'walk': return { name: p.walkPhase ? 'walk1' : 'walk2', flip: p.face < 0, rot: 0 };
      case 'climb': return { name: ['climbA', 'climbB', 'climbA', 'climbC'][p.climbPhase], flip: p.climbPhase === 2, rot: 0 };
      case 'jump': return { name: 'leap', flip: p.face < 0, rot: 0 };
      case 'fall': return { name: 'climbB', flip: false, rot: 0 };
      case 'tumble': return { name: 'climbB', flip: false, rot: p.plunge ? 1 : p.rot };
      case 'dead': return { name: p.lieFrame ? 'lie1' : 'lie2', flip: p.face < 0, rot: 0 };
      case 'arrive': return { name: 'arrive', flip: false, rot: 0 };
      default: return { name: 'stand', flip: false, rot: 0 };
    }
  }

  const api = { FPS, STEP_X, CLIMB_Y, FALL_Y, JUMP_DX, JUMP_DY, LETHAL_FALL, LIE_STEPS, ARRIVE_FRAMES, PW, PH, create, update, pose, kill, alive, supported, ladderFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Player = api;
})(typeof window !== 'undefined' ? window : globalThis);
