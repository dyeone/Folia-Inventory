import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acclimateScan, acclimationBump } from './acclimate.js';

const RATE = 200;

test('a plant goes into acclimation and keeps its price', () => {
  for (const status of ['available', 'listed']) {
    assert.deepEqual(acclimateScan({ type: 'plant', status, profitRate: 80 }, RATE), { patch: { status: 'acclimated' } });
  }
  assert.deepEqual(acclimateScan({ type: 'plant', status: 'available', profitRate: null }, RATE), { patch: { status: 'acclimated' } });
});

test('a TC goes into acclimation with the profit-rate bump, which only ever raises', () => {
  assert.deepEqual(acclimateScan({ type: 'tc', status: 'available', profitRate: 80 }, RATE), { patch: { status: 'acclimated', profitRate: 200 } });
  assert.deepEqual(acclimateScan({ type: 'tc', status: 'listed', profitRate: null }, RATE), { patch: { status: 'acclimated', profitRate: 200 } });
  assert.deepEqual(acclimateScan({ type: 'tc', status: 'available', profitRate: 250 }, RATE), { patch: { status: 'acclimated' } }, 'a higher rate wins');
  assert.equal(acclimationBump({ type: 'tc', profitRate: '150' }, RATE), 200);
  assert.equal(acclimationBump({ type: 'plant', profitRate: '150' }, RATE), null);
  assert.equal(acclimationBump({ profitRate: 10 }, RATE), null, 'no type = not a TC');
});

test('sold, boxed-up or already-acclimating items stay out, plant or TC', () => {
  for (const type of ['plant', 'tc']) {
    assert.deepEqual(acclimateScan({ type, status: 'acclimated' }, RATE), { error: 'already in acclimation', already: true });
    for (const status of ['sold', 'shipped', 'delivered', 'consigned', 'converted']) {
      assert.deepEqual(acclimateScan({ type, status }, RATE), { error: `is ${status}` });
    }
  }
});
