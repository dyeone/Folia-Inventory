// node --test mac-app/installer.test.js
// reopenAfterExit with `touch` standing in for `open`: the "bundle" is a
// marker file, so the test can see when the reopen happened.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { reopenAfterExit } = require('./installer.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await wait(50);
  }
  return check();
}

function tempMarker() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thebae-reopen-'));
  return { dir, marker: path.join(dir, 'theBAE Bridge.app') };
}

test('waits for the quitting app to exit, then opens the bundle', async () => {
  const { dir, marker } = tempMarker();
  const quitting = spawn('/bin/sleep', ['1']);
  try {
    reopenAfterExit(marker, { pid: quitting.pid, opener: '/usr/bin/touch' });
    await wait(400);
    assert.equal(fs.existsSync(marker), false, 'opened while the old copy was still running');
    await new Promise((r) => quitting.once('exit', r));
    assert.ok(await until(() => fs.existsSync(marker)), 'never opened after the old copy exited');
  } finally {
    quitting.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('opens straight away when the app has already quit (path with spaces)', async () => {
  const { dir, marker } = tempMarker();
  const gone = spawn('/usr/bin/true');
  await new Promise((r) => gone.once('exit', r));
  try {
    reopenAfterExit(marker, { pid: gone.pid, opener: '/usr/bin/touch' });
    assert.ok(await until(() => fs.existsSync(marker), 2000));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
