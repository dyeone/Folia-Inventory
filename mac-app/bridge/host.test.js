// Every finished job records which machine ran it (result.host), so a stray
// bridge on another Mac can be named from bridge_jobs. Run with:
//   node --test mac-app/bridge/host.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';

// index.js validates env at import time; satisfy it before importing.
process.env.THEBAE_API_URL ||= 'http://test';
process.env.BRIDGE_TOKEN ||= 'test';
process.env.U2_URL ||= 'off';
const { withHost } = await import('./index.js');

test('a print result keeps its fields and gains the host', () => {
  assert.deepEqual(
    withHost({ printer: 'Box_labels', copies: 1, requestId: 'Box_labels-12' }, 'thebae-printer'),
    { printer: 'Box_labels', copies: 1, requestId: 'Box_labels-12', host: 'thebae-printer' },
  );
});

test('a failed job (no result) still says where it ran', () => {
  assert.deepEqual(withHost(null, 'Old-Mac'), { host: 'Old-Mac' });
  assert.deepEqual(withHost(undefined, 'Old-Mac'), { host: 'Old-Mac' });
});

test('non-object results and an unknown host are left alone', () => {
  assert.equal(withHost('ok', 'Old-Mac'), 'ok');
  assert.deepEqual(withHost([1, 2], 'Old-Mac'), [1, 2]);
  assert.deepEqual(withHost({ a: 1 }, null), { a: 1 });
  assert.equal(withHost(null, null), null);
});

test('the default host is this machine, without .local', () => {
  const r = withHost({});
  assert.equal(typeof r.host, 'string');
  assert.doesNotMatch(r.host, /\.local$/i);
});
