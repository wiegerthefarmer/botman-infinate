// Runs: seed codes, the daily run, and compact replays.
// A run is decided by its code: every level's layout and every spark follow from
// it, so a recording of the joystick each frame is enough to replay the run.
// Works in the browser (window.Runs) and in Node (module.exports) for tests.
(function (root) {
  'use strict';

  // No 0/O or 1/I, so codes survive being read aloud or copied by hand.
  const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function randomInt(n) {
    if (root.crypto && root.crypto.getRandomValues) {
      const a = new Uint32Array(1);
      root.crypto.getRandomValues(a);
      return a[0] % n;
    }
    return Math.floor(Math.random() * n);
  }

  // A fresh code like "K7QF-2M9X".
  function newCode() {
    let s = '';
    for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
    return s.slice(0, 4) + '-' + s.slice(4);
  }

  // Everyone gets the same daily run: its code is the date in US Eastern time, so
  // it turns over at midnight there (daylight saving included), the same moment
  // for everyone in the world.
  const EASTERN = (() => {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }); } catch (e) { return null; }
  })();
  function dailyCode(date = new Date()) {
    if (EASTERN) {
      const p = {};
      for (const x of EASTERN.formatToParts(date)) p[x.type] = x.value;
      return 'DAILY-' + p.year + '-' + p.month + '-' + p.day;
    }
    return 'DAILY-' + new Date(date.getTime() - 5 * 3600e3).toISOString().slice(0, 10); // no time zones here: Eastern standard time
  }

  // Tidy a typed code: upper case, spaces and dashes ignored, dash put in the middle.
  // Returns null unless it is 8 valid characters (or a daily code).
  function normaliseCode(input) {
    const raw = String(input || '').toUpperCase().trim();
    if (/^DAILY-\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const chars = raw.replace(/[^A-Z0-9]/g, '');
    if (chars.length !== 8 || [...chars].some((c) => !ALPHABET.includes(c))) return null;
    return chars.slice(0, 4) + '-' + chars.slice(4);
  }

  const runSeed = (code) => fnv1a(code);

  // Each level of a run gets its own seed.
  function levelSeed(seed, level) {
    let h = (seed ^ Math.imul(level, 0x9e3779b1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    return (h ^ (h >>> 16)) >>> 0;
  }

  // ---------------------------------------------------------------- input frames
  const BITS = { left: 1, right: 2, up: 4, down: 8, fire: 16, firePressed: 32, tapL: 64, tapR: 128, tapU: 256, tapD: 512 };

  function encodeInput(inp) {
    let m = 0;
    if (inp.left) m |= BITS.left;
    if (inp.right) m |= BITS.right;
    if (inp.up) m |= BITS.up;
    if (inp.down) m |= BITS.down;
    if (inp.fire) m |= BITS.fire;
    if (inp.firePressed) m |= BITS.firePressed;
    if (inp.tapX < 0) m |= BITS.tapL;
    if (inp.tapX > 0) m |= BITS.tapR;
    if (inp.tapY < 0) m |= BITS.tapU;
    if (inp.tapY > 0) m |= BITS.tapD;
    return m;
  }

  function decodeInput(m) {
    return {
      left: !!(m & BITS.left), right: !!(m & BITS.right), up: !!(m & BITS.up), down: !!(m & BITS.down),
      fire: !!(m & BITS.fire), firePressed: !!(m & BITS.firePressed),
      tapX: (m & BITS.tapR ? 1 : 0) - (m & BITS.tapL ? 1 : 0),
      tapY: (m & BITS.tapD ? 1 : 0) - (m & BITS.tapU ? 1 : 0),
    };
  }

  // ---------------------------------------------------------------- packing
  // Frames are run-length encoded as (mask, count) pairs of variable-length
  // integers, then written in URL-safe base64.
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
      s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
      if (i + 1 < bytes.length) s += B64[(n >> 6) & 63];
      if (i + 2 < bytes.length) s += B64[n & 63];
    }
    return s;
  }

  function fromBase64(s) {
    const out = [];
    let buf = 0, bits = 0;
    for (const ch of s) {
      const v = B64.indexOf(ch);
      if (v < 0) throw new Error('bad replay text');
      buf = (buf << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
    }
    return out;
  }

  function packFrames(frames) {
    const bytes = [];
    const varint = (n) => { do { let b = n & 127; n >>>= 7; if (n) b |= 128; bytes.push(b); } while (n); };
    for (let i = 0; i < frames.length;) {
      let j = i;
      while (j < frames.length && frames[j] === frames[i]) j++;
      varint(frames[i]); varint(j - i);
      i = j;
    }
    return toBase64(bytes);
  }

  // Ghost samples contain a position and a pose. Store position differences and
  // only store the pose when it changes; the marker preserves old recordings.
  function packTrack(track) {
    const bytes = [];
    const varint = (n) => { do { let b = n & 127; n >>>= 7; if (n) b |= 128; bytes.push(b); } while (n); };
    let previousPosition = 0, previousPose = 0;
    for (let i = 0; i < track.length;) {
      let j = i + 1;
      while (j < track.length && track[j] === track[i]) j++;
      const position = Math.floor(track[i] / 128), pose = track[i] % 128;
      const delta = position - previousPosition;
      const signed = ((delta << 1) ^ (delta >> 31)) >>> 0;
      const poseChanged = pose !== previousPose, repeated = j - i > 1;
      varint(signed * 4 + (poseChanged ? 1 : 0) + (repeated ? 2 : 0));
      if (poseChanged) varint(pose);
      if (repeated) varint(j - i);
      previousPosition = position; previousPose = pose;
      i = j;
    }
    const packed = '.' + toBase64(bytes);
    const original = packFrames(track);
    return packed.length < original.length ? packed : original;
  }

  function unpackFrames(text) {
    const deltaEncoded = text.startsWith('.');
    const bytes = fromBase64(deltaEncoded ? text.slice(1) : text);
    const frames = [];
    let p = 0, previousPosition = 0, previousPose = 0;
    const varint = () => {
      let n = 0, shift = 0, b;
      do {
        if (p >= bytes.length) throw new Error('bad replay text');
        b = bytes[p++]; n |= (b & 127) << shift; shift += 7;
      } while (b & 128);
      return n >>> 0;
    };
    while (p < bytes.length) {
      let mask = varint();
      let count;
      if (deltaEncoded) {
        const flags = mask & 3, signed = mask >>> 2;
        previousPosition += (signed >>> 1) ^ -(signed & 1);
        if (flags & 1) previousPose = varint();
        if (previousPosition < 0 || previousPosition > 0xffffff || previousPose > 127) throw new Error('bad replay text');
        mask = previousPosition * 128 + previousPose;
        count = flags & 2 ? varint() : 1;
      } else count = varint();
      if (count > 1e7 || frames.length + count > 1e7) throw new Error('bad replay text');
      for (let k = 0; k < count; k++) frames.push(mask);
    }
    return frames;
  }

  // ---------------------------------------------------------------- sharing
  // A replay as one line of text: "BOTMAN1." + header + "." + frames.
  const PREFIX = 'BOTMAN1';

  function cleanHeader(h) {
    const code = normaliseCode(h.code);
    if (!code) return null;
    const speeds = Array.isArray(h.speeds) ? h.speeds.slice(0, 4).map((v) => Math.max(1, Math.min(8, Math.round(Number(v) || 4)))) : null;
    if (!speeds || !speeds.length) return null;
    return {
      code,
      speeds,
      name: String(h.name || '???').toUpperCase().replace(/[^A-Z0-9.! ]/g, '').slice(0, 3) || '???',
      score: Math.max(0, Math.min(9999999, Math.round(Number(h.score) || 0))),
      level: Math.max(1, Math.min(9999, Math.round(Number(h.level) || 1))),
      when: Math.max(0, Math.round(Number(h.when) || 0)),
      quit: !!h.quit,
    };
  }

  function toShare(replay) {
    const h = cleanHeader(replay);
    const json = JSON.stringify(h);
    const bytes = [...json].map((c) => c.charCodeAt(0) & 255);
    return PREFIX + '.' + toBase64(bytes) + '.' + replay.frames;
  }

  // Returns a replay ({...header, frames: packed text}) or null if the text is not one.
  function fromShare(text) {
    try {
      const parts = String(text || '').trim().replace(/\s+/g, '').split('.');
      if (parts.length !== 3 || parts[0] !== PREFIX) return null;
      const json = String.fromCharCode(...fromBase64(parts[1]));
      const h = cleanHeader(JSON.parse(json));
      if (!h) return null;
      unpackFrames(parts[2]); // check that it decodes
      return { ...h, frames: parts[2] };
    } catch (e) {
      return null;
    }
  }

  const api = {
    ALPHABET, newCode, dailyCode, normaliseCode, runSeed, levelSeed,
    encodeInput, decodeInput, packFrames, packTrack, unpackFrames, toShare, fromShare,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Runs = api;
})(typeof window !== 'undefined' ? window : globalThis);
