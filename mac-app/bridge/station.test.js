import assert from 'node:assert/strict';
import { test } from 'node:test';

// index.js refuses to load without a server + token; these are placeholders.
process.env.THEBAE_API_URL ||= 'http://127.0.0.1:9';
process.env.BRIDGE_TOKEN ||= 'test-token';
process.env.U2_URL = 'off';
const { isPrintStation, nextJobPath } = await import('./index.js');

test('the Pi printer station counts as the station; a Mac never does by default', () => {
  assert.equal(isPrintStation({ PRINT_LANGUAGE: 'tspl' }), true, 'the Pi as already installed');
  assert.equal(isPrintStation({ PRINT_LANGUAGE: 'tspl', PRINT_STATION: '1' }), true, 'the Pi installed from now on');
  assert.equal(isPrintStation({}), false, 'a Mac');
  assert.equal(isPrintStation({ BRIDGE_ROLE: 'printer' }), false, 'a Mac set to Printer');
});

test('PRINT_STATION overrides the default either way', () => {
  assert.equal(isPrintStation({ PRINT_STATION: 'yes' }), true);
  assert.equal(isPrintStation({ PRINT_STATION: 'true' }), true);
  assert.equal(isPrintStation({ PRINT_LANGUAGE: 'tspl', PRINT_STATION: '0' }), false);
  assert.equal(isPrintStation({ PRINT_LANGUAGE: 'TSPL', PRINT_STATION: ' ' }), true, 'blank = unset');
});

test('the station says so when it asks for a job', () => {
  assert.equal(nextJobPath({ role: 'printer', brand: '', station: true }), '/api/bridge?action=next&role=printer&station=1');
  assert.equal(nextJobPath({ role: '', brand: 'bae', station: false }), '/api/bridge?action=next&role=all&brand=bae');
});
