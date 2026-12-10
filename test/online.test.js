const test = require('node:test');
const assert = require('node:assert');
const { create } = require('../src/online.js');

// A tiny stand-in for Firestore's REST API: create, runQuery and get.
function fakeFirestore() {
  const store = {}; // collection -> [{ name, fields }]
  const calls = [];
  let n = 0;
  async function fetch(url, opts) {
    calls.push({ url, method: opts.method });
    const u = new URL(url);
    const path = decodeURIComponent(u.pathname);
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (opts.method === 'POST' && path.endsWith(':runQuery')) {
      const q = JSON.parse(opts.body).structuredQuery;
      const docs = (store[q.from[0].collectionId] || []).slice()
        .sort((a, b) => Number(b.fields.score.integerValue) - Number(a.fields.score.integerValue)).slice(0, q.limit);
      const keep = q.select.fields.map((f) => f.fieldPath);
      return json(docs.map((d) => ({ document: { name: d.name, fields: Object.fromEntries(Object.entries(d.fields).filter(([k]) => keep.includes(k))) } })));
    }
    if (opts.method === 'POST') {
      const coll = path.split('/').pop();
      const doc = { name: `projects/demo/databases/(default)/documents/${coll}/id${++n}`, fields: JSON.parse(opts.body).fields };
      (store[coll] = store[coll] || []).push(doc);
      return json(doc);
    }
    const name = path.replace(/^\/v1\//, '');
    for (const docs of Object.values(store)) for (const d of docs) if (d.name === name) return json({ name, fields: { replay: d.fields.replay } });
    return { ok: false, status: 404, json: async () => ({}) };
  }
  return { fetch, store, calls };
}

test('turned off without a project: nothing is sent', async () => {
  const fake = fakeFirestore();
  const o = create({ projectId: '', apiKey: '' }, fake.fetch);
  assert.strictEqual(o.on, false);
  assert.strictEqual(await o.submit({ name: 'SAM', score: 1, level: 1, code: 'K7QF-2M9X', speeds: [4], replay: 'AA' }), false);
  assert.strictEqual(await o.top('all'), null);
  assert.strictEqual(fake.calls.length, 0);
});

test('posting runs, listing the best without replays, and fetching one replay', async () => {
  const fake = fakeFirestore();
  const o = create({ projectId: 'demo', apiKey: 'k' }, fake.fetch);
  await o.submit({ name: 'SAM', score: 4200, level: 3, code: 'K7QF-2M9X', speeds: [4], replay: 'AAAA' });
  await o.submit({ name: 'BOB', score: 9000, level: 5, code: 'DAILY-2026-12-10', speeds: [2, 6], replay: 'BBBB' });
  assert.strictEqual(fake.store.scores.length, 2);
  assert.strictEqual(fake.store['daily-2026-12-10'].length, 1); // daily runs also go on that day's table
  const all = await o.top('all');
  assert.deepStrictEqual(all.map((r) => [r.name, r.score, r.level]), [['BOB', 9000, 5], ['SAM', 4200, 3]]);
  assert.deepStrictEqual(all[0].speeds, [2, 6]);
  assert.ok(!('replay' in all[0]));
  const day = await o.top('daily', '2026-12-10');
  assert.strictEqual(day.length, 1);
  assert.strictEqual(await o.replay(all[1].id), 'AAAA');
  assert.ok(fake.calls.every((c) => c.url.includes('key=k')));
});

test('a strange id is never fetched', async () => {
  const fake = fakeFirestore();
  const o = create({ projectId: 'demo', apiKey: 'k' }, fake.fetch);
  assert.strictEqual(await o.replay('https://evil.example/x'), null);
  assert.strictEqual(fake.calls.length, 0);
});
