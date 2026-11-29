import assert from 'node:assert/strict';
import { test, beforeEach, after } from 'node:test';
import { scanRecipientHeat, COLD_BELOW_F, HOT_AT_F } from './heatCheck.js';

// A fake weather service: zip → coords (zippopotam), coords → daily highs and
// lows (Open-Meteo, multi-location in request order, one location unwrapped).
// Each zip gets its own latitude so the forecast lookup can find it.
const DAYS = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
let weather; // zip → { max: [], min: [] } (missing → no forecast)
let meteoCalls;
const realFetch = globalThis.fetch;
const latOf = (zip) => (Number(zip) % 9000) / 100;

globalThis.fetch = async (url) => {
  const u = String(url);
  const zm = /zippopotam\.us\/us\/(\d{5})$/.exec(u);
  if (zm) {
    const zip = zm[1];
    if (!weather[zip]) return { ok: false, status: 404, json: async () => ({}) };
    return {
      ok: true,
      status: 200,
      json: async () => ({ places: [{ latitude: String(latOf(zip)), longitude: '-90', 'place name': `Town${zip}`, 'state abbreviation': 'ZZ' }] }),
    };
  }
  if (u.includes('api.open-meteo.com')) {
    meteoCalls.push(u);
    const params = new URL(u).searchParams;
    const lats = params.get('latitude').split(',').map(Number);
    const zipByLat = new Map(Object.keys(weather).map((z) => [latOf(z).toFixed(3), z]));
    const locs = lats.map((lat) => {
      const w = weather[zipByLat.get(lat.toFixed(3))] || {};
      return { daily: { time: DAYS, temperature_2m_max: w.max, temperature_2m_min: w.min } };
    });
    return { ok: true, status: 200, json: async () => (locs.length === 1 ? locs[0] : locs) };
  }
  throw new Error(`unexpected fetch ${u}`);
};
after(() => { globalThis.fetch = realFetch; });
beforeEach(() => { meteoCalls = []; });

const box = (id, buyer, zip) => ({ id, code: `B-${id}`, buyer, buyerUsername: buyer.toLowerCase(), buyerAddress: { zip } });

test('lows below 50°F land on the cold list, coldest first, with the day they bottom out', async () => {
  weather = {
    10001: { max: [55, 58, 60, 57, 54], min: [45.6, 47, 49, 44.2, 46] }, // low 44.2 on day 3
    10002: { max: [62, 64, 66, 65, 63], min: [50, 51, 52, 50.4, 53] },   // exactly 50 → not cold
    10003: { max: [40, 38, 35, 36, 39], min: [28, 25.5, 30, 31, 29] },   // freezing
  };
  const r = await scanRecipientHeat([
    box('a', 'Ann', '10001'),
    box('b', 'Bob', '10002'),
    box('c', 'Cy', '10003'),
    box('c2', 'Cy', '10003'),
  ]);
  assert.equal(r.checked, 3);
  assert.equal(r.hot.length, 0);
  assert.deepEqual(r.cold.map((c) => [c.buyer, c.minTemp, c.lowDay]), [
    ['Cy', 25, '2026-12-01'],
    ['Ann', 44, '2026-12-03'],
  ]);
  // Both of Cy's boxes ride on one recipient row.
  assert.deepEqual(r.cold[0].boxCodes, ['B-c', 'B-c2']);
  // Highs and lows come from ONE forecast request.
  assert.equal(meteoCalls.length, 1);
  assert.match(meteoCalls[0], /daily=temperature_2m_max,temperature_2m_min/);
});

test('a low just under the line reads below it; a hot destination never gets a heat pack', async () => {
  weather = {
    20001: { max: [70, 71, 72, 70, 69], min: [49.9, 52, 53, 54, 55] },
    20002: { max: [95.4, 97, 92, 90, 91], min: [48, 46, 47, 49, 50] },
  };
  const r = await scanRecipientHeat([box('d', 'Dee', '20001'), box('e', 'Eve', '20002')]);
  const dee = r.cold.find((c) => c.buyer === 'Dee');
  assert.equal(dee.minTemp, 49);
  assert.ok(dee.minTemp < COLD_BELOW_F);
  assert.deepEqual(r.hot.map((h) => [h.buyer, h.maxTemp]), [['Eve', 97]]);
  assert.ok(r.hot[0].maxTemp >= HOT_AT_F);
  // Eve's nights drop to 46°F, but her days hit 97°F — insulation only.
  assert.ok(!r.cold.some((c) => c.buyer === 'Eve'));
});

test('a gap in the lows keeps the low day aligned; a forecast without lows is unchecked', async () => {
  weather = {
    30001: { max: [60, 61, 62, 63, 64], min: [null, 41, 55, null, 52] },
    30002: { max: [60, 61, 62, 63, 64] }, // no lows → can't say it's warm enough
  };
  const r = await scanRecipientHeat([box('f', 'Fay', '30001'), box('g', 'Gus', '30002'), box('h', 'Hal', '')]);
  assert.deepEqual(r.cold.map((c) => [c.buyer, c.minTemp, c.lowDay]), [['Fay', 41, '2026-12-01']]);
  assert.deepEqual(r.failed.map((f) => f.buyer).sort(), ['Gus', 'Hal']);
  assert.equal(r.checked, 1);
  assert.equal(r.total, 2);
});
