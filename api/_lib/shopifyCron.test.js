import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';

let brands = [];
let calls = [];
let configured = new Set();
let clock = 0;
const db = mock.module(new URL('./supabase.js', import.meta.url), { namedExports: { supabase: {
  from(table) {
    assert.equal(table, 'brands');
    return { select(fields) {
      assert.equal(fields, 'id');
      return { order: async () => ({ data: brands.map((id) => ({ id })), error: null }) };
    } };
  },
} } });
const shopify = mock.module(new URL('./shopify.js', import.meta.url), { namedExports: {
  shopifyConfig: (id) => configured.has(id) ? { brandId: id } : null,
  reconcileShopify: async (id, options) => {
    calls.push({ id, options }); clock += 20000;
    if (id === 'broken') throw new Error('private upstream detail');
    return { processed: 2, remaining: 0, errors: [] };
  },
} });
const { requireShopifyCron, runShopifyStockCron } = await import('./shopifyCron.js');
const { default: handler } = await import('../shopify-cron.js');
const oldSecret = process.env.CRON_SECRET;
after(() => {
  if (oldSecret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = oldSecret;
  db.restore(); shopify.restore();
});

test('cron authentication fails closed for missing, short, or incorrect secrets', () => {
  for (const secret of [undefined, '', 'short']) {
    if (secret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = secret;
    assert.throws(() => requireShopifyCron({ headers: {} }), (e) => e.status === 503);
  }
  process.env.CRON_SECRET = 'x'.repeat(40);
  for (const authorization of [undefined, '', 'Bearer wrong', ['Bearer ' + 'x'.repeat(40)], 'bearer ' + 'x'.repeat(40)]) {
    assert.throws(() => requireShopifyCron({ headers: { authorization } }), (e) => e.status === 401);
  }
  assert.doesNotThrow(() => requireShopifyCron({ headers: { authorization: 'Bearer ' + 'x'.repeat(40) } }));
});

test('cron reconciles only configured DB brands, with stock-only bounded runs and no browser session', async () => {
  brands = ['bae', 'unconfigured', 'bae-gin']; configured = new Set(['bae', 'bae-gin', 'not-a-db-brand']); calls = []; clock = 0;
  const result = await runShopifyStockCron({ now: () => clock });
  assert.deepEqual(calls.map((c) => c.id).sort(), ['bae', 'bae-gin']);
  assert.ok(calls.every((c) => c.options.stockOnly === true && c.options.budgetMs <= 20000));
  assert.equal(result.checked, 2);
  assert.equal(JSON.stringify(result).includes('user'), false);
  assert.equal(JSON.stringify(result).includes('customer'), false);
});

test('cron stops at its overall budget and rotates brands between minutes', async () => {
  brands = ['a', 'b', 'c']; configured = new Set(brands); calls = []; clock = 0;
  const result = await runShopifyStockCron({ budgetMs: 35000, now: () => clock });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.budgetMs, 15000);
  assert.equal(result.pendingBrands, 1);
  calls = []; clock = 60000;
  await runShopifyStockCron({ budgetMs: 1000, now: () => clock });
  assert.equal(calls[0].id, 'b');
});

test('an upstream store failure does not leak details or block the other store', async () => {
  brands = ['broken', 'bae']; configured = new Set(brands); calls = []; clock = 0;
  const result = await runShopifyStockCron({ now: () => clock });
  assert.equal(result.checked, 2);
  assert.equal(result.results.find((r) => r.brandId === 'broken').failed, true);
  assert.equal(JSON.stringify(result).includes('private upstream detail'), false);
});

test('HTTP cron endpoint rejects unauthenticated calls and writes without invoking sync', async () => {
  process.env.CRON_SECRET = 'x'.repeat(40); calls = [];
  const response = () => ({ headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(n) { this.code = n; return this; }, json(data) { this.body = data; return this; } });
  const missing = response(); await handler({ method: 'GET', headers: {}, query: { userId: 'admin', brandId: 'bae' } }, missing);
  assert.equal(missing.code, 401); assert.equal(calls.length, 0);
  const write = response(); await handler({ method: 'POST', headers: { authorization: 'Bearer ' + 'x'.repeat(40) } }, write);
  assert.equal(write.code, 405); assert.equal(calls.length, 0);
  assert.equal(write.headers['Cache-Control'], 'no-store, max-age=0');
});
