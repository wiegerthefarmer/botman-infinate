// World leaderboard on Google Firebase (Cloud Firestore), through its REST API.
// Each finished run is posted with its replay, to the all-time table ("scores")
// and, for daily runs, to that day's table ("daily-YYYY-MM-DD"). Lists are fetched
// without the replays; a replay is fetched only when someone wants to watch it.
// Turned off until src/online-config.js names a Firebase project (see docs/ONLINE.md).
(function (root) {
  'use strict';

  const TIMEOUT_MS = 8000;

  function create(config, fetchImpl) {
    const cfg = config || {};
    const doFetch = fetchImpl || (root.fetch && root.fetch.bind(root));
    const on = !!(cfg.projectId && cfg.apiKey && doFetch);
    const base = on ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents` : '';
    const key = on ? `key=${encodeURIComponent(cfg.apiKey)}` : '';

    async function call(url, options) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
      try {
        const res = await doFetch(url, { ...options, signal: ctrl ? ctrl.signal : undefined });
        if (!res.ok) throw new Error('leaderboard answered ' + res.status);
        return await res.json();
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    const collectionFor = (board, date) => (board === 'daily' ? 'daily-' + date : 'scores');

    // Firestore's typed values, both ways.
    const str = (v) => ({ stringValue: String(v) });
    const int = (v) => ({ integerValue: String(Math.round(v)) });
    function plain(fields) {
      const out = {};
      for (const [k, v] of Object.entries(fields || {})) {
        if ('stringValue' in v) out[k] = v.stringValue;
        else if ('integerValue' in v) out[k] = Number(v.integerValue);
        else if ('timestampValue' in v) out[k] = v.timestampValue;
      }
      return out;
    }

    function clean(row) {
      const name = String(row.name || '').toUpperCase().replace(/[^A-Z0-9.! ]/g, '').slice(0, 3);
      const speeds = String(row.speeds || '').split(',').map(Number).filter((n) => n >= 1 && n <= 8);
      return {
        id: row.id, name: name || '???',
        score: Math.max(0, Number(row.score) || 0), level: Math.max(1, Number(row.level) || 1),
        code: String(row.code || ''), speeds: speeds.length ? speeds : [4],
      };
    }

    // Post one run. Returns true when stored.
    async function submit(run) {
      if (!on) return false;
      const body = {
        fields: {
          name: str(run.name), score: int(run.score), level: int(run.level),
          code: str(run.code), speeds: str(run.speeds.join(',')), replay: str(run.replay),
          created: { timestampValue: new Date().toISOString() }, v: int(1),
        },
      };
      const post = (collection) => call(`${base}/${collection}?${key}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      await post('scores');
      if (run.code.startsWith('DAILY-')) await post(collectionFor('daily', run.code.slice(6)));
      return true;
    }

    // The best runs on a board, without their replays.
    async function top(board, date, limit = 10) {
      if (!on) return null;
      const query = {
        structuredQuery: {
          from: [{ collectionId: collectionFor(board, date) }],
          select: { fields: ['name', 'score', 'level', 'code', 'speeds'].map((fieldPath) => ({ fieldPath })) },
          orderBy: [{ field: { fieldPath: 'score' }, direction: 'DESCENDING' }],
          limit,
        },
      };
      const rows = await call(`${base}:runQuery?${key}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(query),
      });
      return (Array.isArray(rows) ? rows : [])
        .filter((r) => r && r.document)
        .map((r) => clean({ id: r.document.name, ...plain(r.document.fields) }));
    }

    // One run's packed replay, by the id that top() returned.
    async function replay(id) {
      if (!on || !/^projects\/[^?#]+\/documents\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(id)) return null;
      const doc = await call(`https://firestore.googleapis.com/v1/${id}?${key}&mask.fieldPaths=replay`, { method: 'GET' });
      const r = plain(doc.fields).replay;
      return typeof r === 'string' ? r : null;
    }

    return { on, submit, top, replay };
  }

  const api = { create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Online = create(root.BOTMAN_ONLINE, null);
})(typeof window !== 'undefined' ? window : globalThis);
