// The off-screen maintenance crew. Everything drawn here is presentation only.
(function (root) {
  'use strict';

  const canvas = document.getElementById('crew');
  const ctx = canvas.getContext('2d');
  const { sprite, SHARED, LOOKS, text, colour: K } = root.Gfx;
  const reducedMotion = root.matchMedia('(prefers-reduced-motion: reduce)');

  function rect(colour, x, y, w, h) {
    ctx.fillStyle = colour;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  function label(value, x, y, colour = K.LBLUE) {
    text(ctx, value, Math.round(x), Math.round(y), colour);
  }

  function robot(pose, look, x, floor, flip, size = 1) {
    const image = sprite(pose, look.body, look.trim, flip);
    const w = Math.ceil(image.width * size), h = Math.ceil(image.height * size);
    ctx.drawImage(image, Math.round(x - w / 2), Math.round(floor - h), w, h);
  }

  function bolt(x, y) {
    ctx.drawImage(sprite('bolt', K.ORANGE, SHARED.bolt), Math.round(x), Math.round(y));
  }

  function parallax(w, h, cameraX, cameraY) {
    rect('#080d18', 0, 0, w, h);
    for (const [i, spacing, colour] of [[0.09, 54, '#121e2f'], [0.24, 92, '#1a2a3c']]) {
      const offsetX = (cameraX * i) % spacing, offsetY = (cameraY * i) % spacing;
      for (let x = -spacing; x < w + spacing; x += spacing) {
        rect(colour, x - offsetX, 0, 2, h);
        for (let y = -spacing; y < h + spacing; y += spacing) {
          rect(colour, x - offsetX, y + offsetY, spacing, 2);
          rect('#23354a', x - offsetX + 4, y + offsetY + 6, 2, 2);
        }
      }
    }
  }

  function room(x, y, active, title) {
    rect('#0a1624', x, y, 108, 48);
    rect('#233e50', x, y, 108, 1);
    rect('#335768', x, y + 45, 108, 3);
    rect('#172b3c', x, y + 48, 108, 2);
    rect('#182d3c', x + 4, y + 13, 100, 1);
    label(title, x + 6, y + 4);
    rect(active ? '#d3a454' : '#416271', x + 99, y + 6, 2, 3);
  }

  function gallery(x, y, scene, t, flip, lively) {
    room(x, y, lively, 'CREW');
    for (let i = 0; i < 4; i++) {
      const cheer = lively || (Math.floor(t * 2 + i * 1.7) % 8 === 2);
      const shift = cheer && Math.floor(t * 9 + i) % 2 ? 2 : 0;
      const name = scene.onlineNames[i];
      const cx = x + 15 + i * 26;
      robot(cheer ? 'cheer' : 'stand', LOOKS[i], cx, y + 41 - shift, flip);
      if (name) label(name, cx - name.length * 4, y + 14, K.GREY);
    }
    rect('#467585', x + 4, y + 42, 100, 1);
  }

  function stores(x, y, scene, t, receiving) {
    room(x, y, receiving, 'BOLT STORE');
    const beltY = y + 31;
    rect('#314b61', x + 5, beltY, 63, 5);
    for (let i = 0; i < 8; i++) rect('#60809a', x + 6 + (i * 8 + Math.floor(t * 12)) % 60, beltY + 2, 2, 1);
    if (receiving) bolt(x + (reducedMotion.matches ? 61 : 6 + Math.min(55, Math.floor(scene.sinceBolt * 86))), beltY - 7);
    rect('#253645', x + 70, y + 21, 32, 22);
    rect('#59656a', x + 70, y + 21, 32, 1);
    for (let i = 0; i < Math.min(6, scene.bolts); i++) bolt(x + 73 + (i % 3) * 9, y + 33 - Math.floor(i / 3) * 7);
    label(String(scene.bolts).padStart(4, '0').slice(-4), x + 8, y + 36, K.LGREY);
    robot(receiving ? 'climbA' : 'stand', LOOKS[3], x + 50, beltY - 1, false);
  }

  function nursery(x, y, t) {
    room(x, y, false, 'NURSERY');
    for (let i = 0; i < 3; i++) {
      const cx = x + 15 + i * 23, awake = Math.floor(t * 1.8 + i * 1.7) % 4 === 1;
      rect('#355565', cx - 8, y + 31, 16, 10);
      robot(awake ? 'cheer' : 'stand', LOOKS[(i + 1) % 4], cx, y + 36, false, 0.55);
      rect('#638788', cx - 8, y + 37, 16, 2);
    }
    robot(Math.floor(t * 2) % 3 === 1 ? 'climbA' : 'stand', LOOKS[0], x + 87, y + 44, true);
  }

  function workshop(x, y, t, rebuilding) {
    room(x, y, rebuilding, 'REBUILD BAY');
    const pulse = rebuilding && Math.floor(t * 8) % 2;
    rect('#3b5664', x + 49, y + 30, 51, 4);
    rect('#304756', x + 53, y + 34, 3, 10);
    rect('#304756', x + 92, y + 34, 3, 10);
    robot(rebuilding ? 'climbB' : 'stand', LOOKS[1], x + 37, y + 45, false);
    rect('#729799', x + 59, y + 26, 10, 4);
    rect('#789977', x + 77, y + 23, 9, 7);
    rect('#dce9bc', x + 79, y + 25, 2, 1);
    rect('#dce9bc', x + 83, y + 25, 2, 1);
    if (pulse) {
      rect('#fff0a4', x + 72, y + 22, 1, 7);
      rect('#fff0a4', x + 69, y + 25, 7, 1);
    }
  }

  function shaft(x, h, y, t, bolts, flip) {
    const rail = x + (flip ? 9 : 83);
    rect('#101b28', x + 3, 0, 102, h);
    rect('#284255', rail, 0, 2, h);
    rect('#284255', rail + 16, 0, 2, h);
    for (let rung = 8; rung < h; rung += 12) {
      rect('#1b3042', rail + 2, rung, 14, 1);
    }
    const lift = Math.round(16 + (Math.sin(t / 3) + 1) * Math.max(0, y - 38) / 2);
    rect('#2a4556', rail + 2, lift, 14, 12);
    rect('#577788', rail + 2, lift, 14, 1);
    if (bolts) bolt(rail + 5, lift + 3);

    // Spare crates and conduit below the workrooms.
    const lower = y + 120, crateX = x + (flip ? 36 : 15);
    for (let row = lower; row + 22 < h; row += 29) {
      rect('#21394b', x + 4, row + 18, 100, 2);
      for (let i = 0; i < 3; i++) {
        const loc = crateX + i * 18;
        rect('#253645', loc, row + 5, 14, 13);
        rect('#425965', loc, row + 5, 14, 1);
        if (bolts > (row - lower) / 29 * 3 + i) rect('#a77e46', loc + 5, row + 9, 4, 3);
      }
    }
  }

  function draw(view, scene) {
    canvas.hidden = !scene;
    if (!scene) return;
    const bounds = view.getBoundingClientRect();
    const sideSpace = Math.min(bounds.left, canvas.clientWidth - bounds.right);
    const pixels = sideSpace >= 112 ? Math.min(2, sideSpace / 112) : 2;
    const w = Math.ceil(canvas.clientWidth / pixels), h = Math.ceil(canvas.clientHeight / pixels);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.imageSmoothingEnabled = false;
    const left = bounds.left / pixels, right = bounds.right / pixels;
    const top = bounds.top / pixels, bottom = bounds.bottom / pixels;
    const t = reducedMotion.matches ? 0 : scene.clock;
    const offsetY = reducedMotion.matches ? 0 : scene.height, offsetX = reducedMotion.matches ? 0 : scene.x;
    const receiving = scene.sinceBolt < 0.9;
    const lively = scene.state === 'clear' || receiving;
    parallax(w, h, offsetX, offsetY);
    const sideY = Math.max(4, Math.round((top + bottom - 112) / 2));
    if (left >= 112 && w - right >= 112 && h >= 125) {
      const lx = Math.round((left - 108) / 2), rx = Math.round((right + w - 108) / 2);
      shaft(lx, h, sideY, t, 0, false);
      shaft(rx, h, sideY, t + (reducedMotion.matches ? 0 : 1.5), scene.bolts, true);
      gallery(lx, sideY, scene, t, false, lively);
      nursery(lx, sideY + 57, t);
      stores(rx, sideY, scene, t, receiving);
      workshop(rx, sideY + 57, t, scene.rebuilding);
      if (top >= 13) label('CLIMB FOR GOOD', Math.round((w - 112) / 2), 4, K.GREY);
      if (h - bottom >= 13) label('CARGO DESTINATION SEALED', Math.round((w - 192) / 2), h - 11, K.GREY);
      return;
    }

    // Narrow screens show the crew in the space above and below the playfield.
    const pair = w >= 224;
    const x = Math.max(0, Math.round((w - (pair ? 224 : 108)) / 2));
    if (top >= 53) {
      const stack = !pair && top >= 109;
      const y = Math.round((top - (stack ? 104 : 50)) / 2);
      gallery(x, y, scene, t, false, lively);
      if (pair || stack) stores(pair ? x + 116 : x, stack ? y + 54 : y, scene, t, receiving);
    }
    if (h - bottom >= 53) {
      const y = Math.round(bottom + (h - bottom - 50) / 2);
      if (pair && top >= 53) {
        nursery(x, y, t);
        workshop(x + 116, y, t, scene.rebuilding);
      } else if (scene.rebuilding || top >= 109 && Math.floor(t / 6) % 2 === 1) workshop(x, y, t, true);
      else if (top >= 109 && !receiving) nursery(x, y, t);
      else stores(x, y, scene, t, receiving);
    }
  }

  root.Crew = { draw };
})(window);
