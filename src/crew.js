// The off-screen maintenance crew. Everything drawn here is presentation only.
(function (root) {
  'use strict';

  const canvas = document.getElementById('crew');
  const ctx = canvas.getContext('2d');
  const { C64, sprite, SHARED, LOOKS, text, colour: K } = root.Gfx;
  const reducedMotion = root.matchMedia('(prefers-reduced-motion: reduce)');
  const ROOM = 108;
  const ROOM_H = 48;

  function rect(colour, x, y, w, h) {
    ctx.fillStyle = C64[colour];
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  function label(value, x, y, colour = K.LBLUE) {
    text(ctx, value, Math.round(x), Math.round(y), colour);
  }

  function robot(pose, look, x, floor, flip = false, size = 1) {
    const image = sprite(pose, look.body, look.trim, flip);
    const w = Math.ceil(image.width * size), h = Math.ceil(image.height * size);
    ctx.drawImage(image, Math.round(x - w / 2), Math.round(floor - h), w, h);
  }

  function cargo(pose, x, y, colour = K.ORANGE, trim = SHARED.bolt) {
    ctx.drawImage(sprite(pose, colour, trim), Math.round(x - 4), Math.round(y - 3));
  }

  function parallax(w, h, cameraX, cameraY, detail = true) {
    const fill = (colour, x, y, width, height) => {
      ctx.fillStyle = colour;
      ctx.fillRect(Math.round(x), Math.round(y), width, height);
    };
    fill('#080d18', 0, 0, w, h);
    for (const [i, spacing, colour] of (detail ? [[0.09, 54, '#121e2f'], [0.24, 92, '#1a2a3c']] : [[0.09, 54, '#121e2f']])) {
      const offsetX = (cameraX * i) % spacing, offsetY = (cameraY * i) % spacing;
      for (let x = -spacing; x < w + spacing; x += spacing) {
        fill(colour, x - offsetX, 0, 2, h);
        for (let y = -spacing; y < h + spacing; y += spacing) {
          fill(colour, x - offsetX, y + offsetY, spacing, 2);
          fill('#23354a', x - offsetX + 4, y + offsetY + 6, 2, 2);
        }
      }
    }
  }

  function room(x, y, active, title) {
    rect(K.BLACK, x, y, ROOM, ROOM_H);
    rect(K.DGREY, x, y, ROOM, 2);
    rect(K.DGREY, x, y + 14, ROOM, 1);
    rect(K.GREY, x, y + ROOM_H - 3, ROOM, 1);
    rect(K.DGREY, x, y + ROOM_H - 2, ROOM, 2);
    label(title, x + 4, y + 4);
    rect(active ? K.YELLOW : K.DGREY, x + ROOM - 7, y + 6, 3, 3);
  }

  function belt(x, y, w, t) {
    rect(K.DGREY, x, y, w, 5);
    rect(K.GREY, x, y + 4, w, 1);
    for (let i = Math.floor(t * 12) % 8; i < w; i += 8) rect(K.GREY, x + i, y + 1, 2, 1);
  }

  function stores(x, y, scene, t, receiving, cheer) {
    room(x, y, receiving.length > 0, 'BOLT STORE');
    belt(x + 3, y + 35, 102, t);
    const stored = Math.max(0, scene.bolts - receiving.length);
    label(String(stored).slice(-6), x + 6, y + 22, K.LGREY);
    const loading = scene.transfers.filter((age) => age >= 0.55 && age < 1.2).length;
    for (let i = 0; i < Math.min(3, loading); i++) cargo('bolt', x + 79 + i * 8, y + 30);
    for (const age of receiving) {
      const travel = reducedMotion.matches ? 0.85 : age / 0.7;
      cargo(age < 0.18 ? 'spark1' : 'bolt', x + 6 + travel * 96, y + 31, K.YELLOW);
    }
    robot(cheer ? 'cheer' : Math.floor(t * 4) % 2 ? 'walk1' : 'walk2', LOOKS[3], x + 57, y + 35);
  }

  function nursery(x, y, t, cheer) {
    room(x, y, cheer, 'NURSERY');
    for (let i = 0; i < 3; i++) {
      const cx = x + 14 + i * 23, awake = cheer || Math.floor(t * 2 + i * 1.7) % 5 === 1;
      rect(K.DGREY, cx - 8, y + 31, 16, 10);
      robot(awake ? 'cheer' : 'stand', LOOKS[(i + 1) % 4], cx, y + 36, false, 0.55);
      rect(K.GREY, cx - 8, y + 37, 16, 2);
    }
    robot(cheer ? 'cheer' : Math.floor(t * 2) % 2 ? 'climbA' : 'stand', LOOKS[0], x + 88, y + 44, true);
  }

  function workshop(x, y, t, work, cheer) {
    room(x, y, work.length > 0, 'REBUILD BAY');
    belt(x + 4, y + 39, 61, t);
    rect(K.DGREY, x + 65, y + 18, 24, 21);
    rect(K.GREY, x + 65, y + 18, 24, 2);
    const press = work.some((age) => age >= 1.85 && age < 2.15);
    rect(K.LGREY, x + 74, y + 21, 6, press ? 12 : 5);
    for (const age of work) {
      if (age < 1.85) cargo('bolt', x + 8 + (age - 1.2) * 92, y + 35);
      else if (age >= 2.15) cargo('life', x + 78 + (age - 2.15) * 18, y + 34, K.LGREEN, SHARED.player);
    }
    if (press) cargo('spark2', x + 76, y + 35, K.YELLOW);
    robot(cheer ? 'cheer' : press ? 'climbB' : 'stand', LOOKS[1], x + 38, y + 39);
  }

  function botBay(x, y, scene, t, lifting, cheer) {
    const active = scene.rebuilding || lifting.length > 0;
    room(x, y, active, 'BOT BAY');
    const lives = Math.max(0, scene.lives);
    rect(K.DGREY, x + 4, y + 29, 86, 2);
    for (let i = 0; i < lives; i++) robot('stand', scene.look, x + 10 + i * 13, y + 28, false, 0.72);

    // Parts on the lift rise from the press to the deployment hatch.
    const progress = scene.assembly === null ? (lifting.length ? (lifting[0] - 2.65) / 0.6 : 0) : scene.assembly;
    const top = y + 37 - Math.floor(progress * 19);
    rect(K.DGREY, x + 92, y + 17, 1, 26);
    rect(K.DGREY, x + 104, y + 17, 1, 26);
    rect(active ? K.YELLOW : K.GREY, x + 93, top + 4, 11, 2);
    if (active) cargo('life', x + 97, top, scene.look.body, scene.look.trim);
    label(String(lives), x + 5, y + 34, K.LGREEN);
    robot(cheer ? 'cheer' : active || Math.floor(t * 2) % 2 ? 'climbA' : 'stand', LOOKS[2], x + 70, y + 44, true);
  }

  function phoneStrip(w, top, scene) {
    const y = Math.floor(top - 22);
    if (y < 0 || w < 144) return;
    rect(K.BLACK, 0, y, w, 20);
    rect(K.DGREY, 0, y + 19, w, 1);
    cargo('bolt', 12, y + 9);
    const incoming = scene.transfers.some((age) => age < 0.7);
    label(String(scene.bolts).slice(-5), 23, y + 6, incoming ? K.YELLOW : K.LGREY);
    label('BAY', w - 70, y + 6);
    cargo(scene.rebuilding ? 'spark1' : 'life', w - 34, y + 9, scene.look.body, scene.look.trim);
    label(String(Math.max(0, scene.lives)), w - 22, y + 6, K.LGREEN);
  }

  function draw(view, scene) {
    canvas.hidden = !scene;
    if (!scene) return;
    const bounds = view.getBoundingClientRect();
    const side = Math.min(bounds.left, canvas.clientWidth - bounds.right);
    const pixels = side >= 112 ? Math.min(2, side / 112) : 2;
    const w = Math.ceil(canvas.clientWidth / pixels), h = Math.ceil(canvas.clientHeight / pixels);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.imageSmoothingEnabled = false;
    const left = bounds.left / pixels, right = bounds.right / pixels;
    const top = bounds.top / pixels, bottom = bounds.bottom / pixels;
    const compact = left < 112 || w - right < 112 || h < 126;
    if (scene.menu) {
      parallax(w, h, reducedMotion.matches ? 0 : scene.clock * 12, 0, !compact);
      return;
    }
    if (compact) {
      rect(K.BLACK, 0, 0, w, h);
      phoneStrip(w, top, scene);
      return;
    }

    const t = reducedMotion.matches ? 0 : scene.clock;
    parallax(w, h, reducedMotion.matches ? 0 : scene.x, reducedMotion.matches ? 0 : scene.height);
    const lx = Math.round((left - ROOM) / 2), rx = Math.round((right + w - ROOM) / 2);
    const y = Math.max(4, Math.round((top + bottom - 104) / 2));
    const receiving = scene.transfers.filter((age) => age < 0.7);
    const shipping = scene.transfers.filter((age) => age >= 0.7 && age < 1.2);
    const work = scene.transfers.filter((age) => age >= 1.2 && age < 2.65);
    const lifting = scene.transfers.filter((age) => age >= 2.65);
    const cheer = scene.state === 'clear' || scene.lifeFlash;

    // The factory belt connects the store to the press through the service shaft.
    belt(lx + 100, y + 35, rx - lx - 100, t);
    for (const age of shipping) {
      const x = lx + 101 + (age - 0.7) * 2 * (rx - lx - 106);
      cargo('bolt', x, y + 32);
    }
    stores(lx, y, scene, t, receiving, cheer);
    workshop(rx, y, t, work, cheer);
    nursery(lx, y + 55, t, cheer);
    botBay(rx, y + 55, scene, t, lifting, cheer);
  }

  root.Crew = { draw };
})(window);
