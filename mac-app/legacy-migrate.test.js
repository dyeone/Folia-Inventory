const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { migrateLegacySettings } = require('./legacy-migrate.js');

const OLD = 'https://folia-inventory.vercel.app';
const NEW = 'https://thebae-inventory.vercel.app';

function dirs() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-migrate-'));
  const legacyDir = path.join(root, 'folia-bridge-mac');
  const dir = path.join(root, 'thebae-bridge-mac');
  fs.mkdirSync(legacyDir);
  return { root, legacyDir, dir };
}

test('a Folia-era config moves over with the new key and web address', () => {
  const { root, legacyDir, dir } = dirs();
  try {
    fs.writeFileSync(path.join(legacyDir, 'bridge.env'),
      `FOLIA_API_URL=${OLD}\nBRIDGE_TOKEN=tok\nBRIDGE_ROLE=palmstreet\nSHIPPING_PRINTER=_D530_Pro_2\n`);
    fs.writeFileSync(path.join(legacyDir, 'widget-state.json'), '{"x":1}');
    const moved = migrateLegacySettings({ legacyDir, dir, oldApi: OLD, newApi: NEW });
    assert.deepEqual(moved, ['bridge.env', 'widget-state.json']);
    assert.equal(fs.readFileSync(path.join(dir, 'bridge.env'), 'utf8'),
      `THEBAE_API_URL=${NEW}\nBRIDGE_TOKEN=tok\nBRIDGE_ROLE=palmstreet\nSHIPPING_PRINTER=_D530_Pro_2\n`);
    assert.equal(fs.readFileSync(path.join(dir, 'widget-state.json'), 'utf8'), '{"x":1}');
    // The old folder is left alone (Chrome may still load the extension from it).
    assert.ok(fs.existsSync(path.join(legacyDir, 'bridge.env')));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('settings already in the new folder are never overwritten; running twice is harmless', () => {
  const { root, legacyDir, dir } = dirs();
  try {
    fs.writeFileSync(path.join(legacyDir, 'bridge.env'), `FOLIA_API_URL=${OLD}\n`);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'bridge.env'), `THEBAE_API_URL=https://staging.example\n`);
    assert.deepEqual(migrateLegacySettings({ legacyDir, dir, oldApi: OLD, newApi: NEW }), []);
    assert.equal(fs.readFileSync(path.join(dir, 'bridge.env'), 'utf8'), 'THEBAE_API_URL=https://staging.example\n');
    assert.deepEqual(migrateLegacySettings({ legacyDir, dir, oldApi: OLD, newApi: NEW }), []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('no old folder (a fresh Mac) does nothing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-migrate-'));
  try {
    assert.deepEqual(migrateLegacySettings({ legacyDir: path.join(root, 'nope'), dir: path.join(root, 'new'), oldApi: OLD, newApi: NEW }), []);
    assert.ok(!fs.existsSync(path.join(root, 'new')));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
