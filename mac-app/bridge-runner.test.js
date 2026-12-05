// node --test mac-app/bridge-runner.test.js
// Saving the role must take effect on a running bridge. A stand-in index.js
// prints the BRIDGE_ROLE it was started with, so the test sees which role the
// live process really has. Logs and config go to a temp dir; stale-bridge
// cleanup is stubbed so the test can never kill a real bridge on this Mac.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { BridgeRunner, jobsForRole } = require('./bridge-runner.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await wait(25);
  }
  return check();
}

function makeRunner({ builtin = '', machine = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thebae-runner-'));
  const bridgeDir = path.join(dir, 'app');
  fs.mkdirSync(bridgeDir);
  fs.writeFileSync(path.join(bridgeDir, 'index.js'),
    "console.log('fake bridge role=' + (process.env.BRIDGE_ROLE || '-') + ' pid=' + process.pid);\n" +
    'setInterval(() => {}, 1000);\n');
  if (builtin) fs.writeFileSync(path.join(bridgeDir, 'builtin.env'), builtin);
  const configPath = path.join(dir, 'bridge.env');
  if (machine != null) fs.writeFileSync(configPath, machine);
  const runner = new BridgeRunner({ bridgeDir, configPath, logDir: path.join(dir, 'logs') });
  runner._killStaleBridges = () => {};
  const lines = [];
  runner.on('log', (l) => lines.push(l));
  // Close the log file before deleting the temp dir (the stream opens lazily).
  const cleanup = async () => {
    await new Promise((r) => runner._logStream.end(r));
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { runner, configPath, lines, cleanup };
}

const started = (lines) => lines.filter((l) => l.startsWith('fake bridge role='));

test('jobsForRole matches what the bridge asks the server for', () => {
  assert.equal(jobsForRole(''), 'all');
  assert.equal(jobsForRole(undefined), 'all');
  assert.equal(jobsForRole('all'), 'all');
  assert.equal(jobsForRole('Printer'), 'printer');
  assert.equal(jobsForRole('palmstreet'), 'palmstreet');
  assert.equal(jobsForRole('something-else'), 'palmstreet'); // server: non-print only
});

test('saving a new role restarts a running bridge with it', async () => {
  const { runner, lines, cleanup } = makeRunner({ machine: 'LABEL_PRINTER=Box_labels\n' });
  try {
    assert.equal(runner.start().ok, true);
    assert.equal(runner.getState().role, 'all');
    assert.ok(await until(() => started(lines).length === 1), 'first bridge never started');
    assert.match(started(lines)[0], /role=-/);

    const res = await runner.setRole('palmstreet');
    assert.deepEqual(res, { ok: true, saved: 'palmstreet', restarted: true, error: undefined });
    assert.equal(runner.getState().running, true);
    assert.equal(runner.getState().role, 'palmstreet');
    assert.ok(await until(() => started(lines).length === 2), 'bridge was not restarted');
    assert.match(started(lines)[1], /role=palmstreet/);
  } finally {
    await runner.stop();
    await cleanup();
  }
});

test('saving the role the bridge already runs with does not restart it', async () => {
  const { runner, lines, cleanup } = makeRunner({ machine: 'BRIDGE_ROLE=palmstreet\n' });
  try {
    runner.start();
    assert.ok(await until(() => started(lines).length === 1));
    const res = await runner.setRole('palmstreet');
    assert.equal(res.restarted, false);
    await wait(300);
    assert.equal(started(lines).length, 1);
  } finally {
    await runner.stop();
    await cleanup();
  }
});

test('a stopped bridge stays stopped; the role applies at the next start', async () => {
  const { runner, lines, cleanup } = makeRunner();
  try {
    const res = await runner.setRole('printer');
    assert.deepEqual(res, { ok: true, saved: 'printer', restarted: false });
    assert.equal(runner.getState().running, false);
    assert.equal(runner.getState().role, null);
    runner.start();
    assert.equal(runner.getState().role, 'printer');
    assert.ok(await until(() => started(lines).length === 1));
    assert.match(started(lines)[0], /role=printer/);
  } finally {
    await runner.stop();
    await cleanup();
  }
});

test('the role is null once the bridge stops', async () => {
  const { runner, lines, cleanup } = makeRunner();
  try {
    runner.start();
    assert.ok(await until(() => started(lines).length === 1));
    await runner.stop();
    assert.equal(runner.getState().running, false);
    assert.equal(runner.getState().role, null);
  } finally {
    await cleanup();
  }
});

test('only the role key is written; other settings stay, baked-in values stay out', async () => {
  const { runner, configPath, cleanup } = makeRunner({
    builtin: 'THEBAE_API_URL=https://baked.example\nBRIDGE_TOKEN=baked-token\n',
    machine: 'LABEL_PRINTER=Box_labels\nBRIDGE_ROLE=printer\n',
  });
  try {
    await runner.setRole('palmstreet');
    const saved = fs.readFileSync(configPath, 'utf8');
    assert.match(saved, /^LABEL_PRINTER=Box_labels$/m);
    assert.match(saved, /^BRIDGE_ROLE=palmstreet$/m);
    assert.doesNotMatch(saved, /baked/);

    // "Everything" clears the key, so the bridge asks for all jobs.
    await runner.setRole('');
    const cleared = fs.readFileSync(configPath, 'utf8');
    assert.doesNotMatch(cleared, /BRIDGE_ROLE/);
    assert.match(cleared, /^LABEL_PRINTER=Box_labels$/m);
  } finally {
    await cleanup();
  }
});

test('an unknown role is refused and nothing is written', async () => {
  const { runner, configPath, cleanup } = makeRunner({ machine: 'BRIDGE_ROLE=printer\n' });
  try {
    const res = await runner.setRole('everything-please');
    assert.equal(res.ok, false);
    assert.match(res.error, /Unknown role/);
    assert.equal(fs.readFileSync(configPath, 'utf8'), 'BRIDGE_ROLE=printer\n');
  } finally {
    await cleanup();
  }
});
