'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('Pages publishes matching, revisioned scripts and CSS even with stale files at the old URLs', (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'botman-pages-'));
  t.after(() => fs.rmSync(output, { recursive: true, force: true }));
  const revision = 'a123456789012345678901234567890123456789';
  const easternMinute = () => new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const before = easternMinute();
  execFileSync(process.execPath, ['scripts/build-pages.js', output], {
    env: { ...process.env, GITHUB_SHA: revision },
  });
  const after = easternMinute();
  fs.writeFileSync(path.join(output, 'src/game.js'), 'throw new Error("stale game script");');
  const html = fs.readFileSync(path.join(output, 'index.html'), 'utf8');
  const assets = Array.from(html.matchAll(/(?:src|href)="([^"]+)"/g), (match) => match[1]);
  assert.ok(assets.length > 1);
  for (const asset of assets) {
    assert.ok(asset.startsWith(`assets/${revision.slice(0, 12)}/`), asset);
    assert.ok(fs.statSync(path.join(output, asset)).isFile(), asset);
  }
  const game = assets.find((asset) => asset.endsWith('/game.js'));
  assert.equal(fs.readFileSync(path.join(output, game), 'utf8'), fs.readFileSync('src/game.js', 'utf8'));
  const stamp = assets.find((asset) => asset.endsWith('/build.js'));
  const display = fs.readFileSync(path.join(output, stamp), 'utf8');
  assert.ok([before, after].some((minute) => display.includes(`${minute} EST a123456`)), display);
});
