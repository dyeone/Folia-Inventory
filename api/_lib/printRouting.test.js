import assert from 'node:assert/strict';
import { after, beforeEach, mock, test } from 'node:test';
import { claimScope, applyScope, isStationParam, stationOnlyFrom } from './printRouting.js';

// ── The rules ───────────────────────────────────────────────────────────────

test('with the switch off, roles route exactly as before', () => {
  assert.equal(claimScope({ role: 'printer' }), 'print');
  assert.equal(claimScope({ role: 'all' }), 'all');
  assert.equal(claimScope({ role: 'palmstreet' }), 'nonprint');
  assert.equal(claimScope({ role: '' }), 'nonprint', 'pre-role bridges never get prints');
  assert.equal(claimScope({ role: 'printer', station: true }), 'print');
});

test('with the switch on, only the printer station gets labels, whatever a Mac is set to', () => {
  const on = { stationOnly: true };
  assert.equal(claimScope({ ...on, role: 'printer', station: true }), 'print');
  assert.equal(claimScope({ ...on, role: 'all', station: true }), 'all');
  assert.equal(claimScope({ ...on, role: 'printer' }), 'none', 'a printer-only Mac takes nothing');
  assert.equal(claimScope({ ...on, role: 'all' }), 'nonprint', 'an Everything Mac keeps its phone jobs');
  assert.equal(claimScope({ ...on, role: 'palmstreet' }), 'nonprint');
  assert.equal(claimScope({ ...on, role: undefined }), 'nonprint');
});

test('scopes narrow the job query', () => {
  const calls = [];
  const q = { eq: (...a) => { calls.push(['eq', ...a]); return q; }, neq: (...a) => { calls.push(['neq', ...a]); return q; } };
  applyScope(q, 'print'); applyScope(q, 'nonprint'); applyScope(q, 'all');
  assert.deepEqual(calls, [['eq', 'action', 'print'], ['neq', 'action', 'print']]);
});

test('only an explicit station=1 / switch=true counts', () => {
  for (const v of ['1', 'true', 'YES', ' 1 ']) assert.equal(isStationParam(v), true, v);
  for (const v of [undefined, null, '', '0', 'false', 'printer']) assert.equal(isStationParam(v), false, String(v));
  assert.equal(stationOnlyFrom({ stationOnly: true }), true);
  for (const d of [undefined, null, {}, { stationOnly: 'true' }, { stationOnly: 1 }]) assert.equal(stationOnlyFrom(d), false);
});

// ── /api/bridge?action=next end to end, against a fake database ─────────────

const db = {
  routing: null,          // app_settings 'print_routing' data, or null = no row
  jobs: [],               // queued jobs, oldest first
  jobQueries: 0,          // bridge_jobs candidate selects
  routingReads: 0,
  stationBeats: [],       // app_settings upserts
};

// A chainable stand-in for the supabase-js query builder: records each call,
// then answers when awaited or .maybeSingle()'d.
function query(table) {
  const ops = [];
  const answer = () => resolve(table, ops);
  const q = new Proxy({}, {
    get(_, prop) {
      if (prop === 'then') return (ok, bad) => Promise.resolve().then(answer).then(ok, bad);
      if (prop === 'maybeSingle') return () => Promise.resolve().then(answer);
      return (...args) => { ops.push([prop, ...args]); return q; };
    },
  });
  return q;
}
const has = (ops, name) => ops.find(([op]) => op === name);

function resolve(table, ops) {
  if (table === 'users') {
    if (has(ops, 'update')) return { error: null };
    return { data: { id: 'u1', role: 'admin', active: true, displayName: 'Bridge' }, error: null };
  }
  if (table === 'app_settings') {
    const up = has(ops, 'upsert');
    if (up) { db.stationBeats.push(up[1]); return { error: null }; }
    db.routingReads += 1;
    assert.deepEqual(has(ops, 'eq'), ['eq', 'id', 'print_routing']);
    return { data: db.routing ? { data: db.routing } : null, error: null };
  }
  if (table === 'bridge_jobs') {
    const upd = has(ops, 'update');
    const id = ops.find(([op, col]) => op === 'eq' && col === 'id')?.[2];
    if (upd) {
      const job = db.jobs.find((j) => j.id === id);
      db.jobs = db.jobs.filter((j) => j.id !== id);
      return { data: { ...job, ...upd[1] }, error: null };
    }
    db.jobQueries += 1;
    const only = ops.find(([op, col]) => op === 'eq' && col === 'action')?.[2];
    const not = ops.find(([op, col]) => op === 'neq' && col === 'action')?.[2];
    const job = db.jobs.find((j) => (!only || j.action === only) && (!not || j.action !== not));
    return { data: job || null, error: null };
  }
  throw new Error(`unexpected table ${table}`);
}

const supabaseMock = mock.module(new URL('./supabase.js', import.meta.url), { namedExports: {
  supabase: { from: query },
  requireAdmin: async () => ({}), requireBrand: async () => ({}), brandIdFromReq: () => 'bae',
  newId: () => 'id', DEFAULT_BRAND: 'bae',
} });
const settingsMock = mock.module(new URL('../settings.js', import.meta.url), { namedExports: {
  sweepLiveShows: async () => {},
} });
mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
const { default: bridge } = await import('../bridge.js');
after(() => { mock.timers.reset(); supabaseMock.restore(); settingsMock.restore(); });

const flush = async () => { for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r)); };

// One /next poll as a bridge would make it. The 9 s idle hold is fake time.
async function poll(params) {
  const res = {
    code: 0, body: null,
    setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, end() { return this; },
  };
  const done = bridge({ method: 'GET', url: '/api/bridge', headers: { authorization: 'Bearer t' }, query: { action: 'next', ...params } }, res);
  await flush();
  mock.timers.tick(9_000);
  await done;
  assert.equal(res.code, 200, JSON.stringify(res.body));
  return res.body.job;
}

beforeEach(() => {
  mock.timers.tick(60_000); // past the routing cache and station heartbeat windows
  db.jobs = [
    { id: 'label-1', action: 'print', status: 'queued' },
    { id: 'list-1', action: 'listing', status: 'queued' },
  ];
  db.jobQueries = 0; db.routingReads = 0; db.stationBeats = [];
});

test('switch off: a Mac on Everything still takes the label (today\'s behaviour)', async () => {
  db.routing = null;
  assert.equal((await poll({ role: 'all' })).id, 'label-1');
});

test('switch on: a Mac on Everything skips the label and takes its phone job', async () => {
  db.routing = { stationOnly: true };
  assert.equal((await poll({ role: 'all' })).id, 'list-1');
  assert.equal(db.jobs.some((j) => j.id === 'label-1'), true, 'the label is still waiting for the station');
});

test('switch on: a Mac on Printer gets nothing and never touches the queue', async () => {
  db.routing = { stationOnly: true };
  assert.equal(await poll({ role: 'printer' }), null);
  assert.equal(db.jobQueries, 0);
  assert.equal(db.jobs.length, 2);
});

test('switch on: the printer station gets the label', async () => {
  db.routing = { stationOnly: true };
  assert.equal((await poll({ role: 'printer', station: '1' })).id, 'label-1');
});

test('the station checks in, at most once per 30 s', async () => {
  db.routing = null;
  await poll({ role: 'printer', station: '1' });
  await poll({ role: 'printer', station: '1' });
  assert.equal(db.stationBeats.length, 1);
  assert.equal(db.stationBeats[0].id, 'print_station');
  assert.equal(db.stationBeats[0].data.lastSeen, new Date(db.stationBeats[0].data.lastSeen).toISOString());
  await poll({ role: 'all' });
  assert.equal(db.stationBeats.length, 1, 'other bridges never check in as the station');
});

test('the switch is read once per poll and cached briefly, not per claim attempt', async () => {
  db.routing = { stationOnly: true };
  await poll({ role: 'all' });
  await poll({ role: 'all' });
  assert.equal(db.routingReads, 1);
  mock.timers.tick(11_000);
  db.routing = null; // turned off — takes effect on the next read
  assert.equal((await poll({ role: 'all' })).id, 'label-1');
  assert.equal(db.routingReads, 2);
});
