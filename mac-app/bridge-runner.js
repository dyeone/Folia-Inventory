const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

// BridgeRunner wraps the Node bridge subprocess + the ADB reconnect
// shell script so the Electron main process can manage them from one
// object.
//
// State surface:
//   { running, phoneConnected, phoneTarget, queued, lastError, lastLogAt }
//
// Events:
//   'log'   (string)  — every line of bridge stdout/stderr
//   'state' (object)  — emitted whenever any field above changes
//
// Logs are also tee'd to ~/Library/Logs/thebae-bridge/bridge.log so the
// operator can grep through them after a long shift.

// The jobs a bridge started with this BRIDGE_ROLE value takes. Mirrors
// bridge/index.js (blank → asks for 'all') and api/bridge.js roleActionFilter
// (anything but printer/all → non-print jobs only).
function jobsForRole(value) {
  const r = String(value || '').toLowerCase().trim();
  if (!r || r === 'all') return 'all';
  if (r === 'printer') return 'printer';
  return 'palmstreet';
}
// What the role picker can save ('' = Everything).
const SAVED_ROLES = new Set(['', 'printer', 'palmstreet']);

class BridgeRunner extends EventEmitter {
  constructor({ bridgeDir, configPath, logDir }) {
    super();
    this.bridgeDir = bridgeDir;
    // Where the bridge's config (THEBAE_API_URL, BRIDGE_TOKEN, …) lives. The
    // caller passes a path in the app's userData dir, which survives app
    // updates — the old behavior kept it in bridgeDir/.env INSIDE the app
    // bundle, so every update wiped it and the operator had to re-enter the
    // URL + token. Fall back to the in-bundle path when no configPath is given
    // (e.g. running the bridge standalone from the CLI).
    this.configPath = configPath || path.join(bridgeDir, '.env');
    this.proc = null;
    this.reconnectProc = null;
    this.state = {
      running: false,
      phoneConnected: false,
      phoneTarget: null,
      queued: 0,
      lastError: null,
      lastLogAt: null,
      // The jobs the RUNNING bridge takes ('all' | 'printer' | 'palmstreet'),
      // fixed when it started; null while stopped. Can differ from the saved
      // role, which only applies from the next start.
      role: null,
    };

    // Persistent log file — tail-friendly for an operator wanting to
    // diagnose without keeping the app window open.
    logDir = logDir || path.join(os.homedir(), 'Library', 'Logs', 'thebae-bridge');
    fs.mkdirSync(logDir, { recursive: true });
    this._logFile = path.join(logDir, 'bridge.log');
    this._logStream = fs.createWriteStream(this._logFile, { flags: 'a' });

    // One-time migration: if config still lives in the old in-bundle .env and
    // we now have a persistent location, copy it across so an existing
    // install's URL + token carry over on this upgrade.
    this._migrateLegacyConfig();
  }

  // Copy a legacy in-bundle bridge/.env into the persistent configPath the
  // first time we run with one, so the operator's settings survive the move.
  // Best-effort: a failure here just means the config UI shows blanks once.
  _migrateLegacyConfig() {
    try {
      const legacy = path.join(this.bridgeDir, '.env');
      if (this.configPath !== legacy &&
          !fs.existsSync(this.configPath) && fs.existsSync(legacy)) {
        fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
        fs.copyFileSync(legacy, this.configPath);
        this._line(`→ Migrated bridge config to ${this.configPath}`);
      }
    } catch { /* best-effort; config UI can re-enter */ }
  }

  logFilePath() { return this._logFile; }

  getState() { return { ...this.state }; }

  _setState(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('state', this.getState());
  }

  _line(line, fromStderr = false) {
    // Live-monitor snapshots are a structured side-channel ("[[LIVE]] {json}"),
    // not log noise — parse, emit to listeners, and skip the scrollback/file.
    if (line.startsWith('[[LIVE]] ')) {
      try { this.emit('live', JSON.parse(line.slice(9))); } catch { /* malformed — drop */ }
      return;
    }
    const stamped = `[${new Date().toISOString()}] ${line}`;
    this._logStream.write(stamped + '\n');
    this.emit('log', line);

    // Sniff well-known patterns from bridge/index.js + start.sh /
    // reconnect.sh prep scripts to keep the UI state in sync without
    // a separate IPC channel.

    // Device presence. A serial-bearing line (startup pin / reconnect) is
    // the authoritative "connected" signal. The bridge also logs device
    // drop/return events mid-session that carry no serial — sniff those
    // too, or the UI keeps showing "live" while the phone is unplugged.
    const usbMatch = line.match(/(?:Bridge\s+(?:pinned to|will use)\s+device|Found USB device)\s+(\S+)/i);
    if (usbMatch) {
      this._setState({ phoneConnected: true, phoneTarget: usbMatch[1] });
    } else if (/device back\b|device link restored/i.test(line)) {
      this._setState({ phoneConnected: true });
    } else if (/device dropped|device link lost|device unresponsive|no devices\/emulators found|device offline|device not found/i.test(line)) {
      this._setState({ phoneConnected: false });
    }

    if (/queued/i.test(line)) {
      const m = line.match(/(\d+)\s+queued/i);
      if (m) this._setState({ queued: parseInt(m[1], 10) });
    }
    if (fromStderr && /error|fail|✗/i.test(line)) {
      this._setState({ lastError: line.slice(0, 200) });
    }
    // Clear a stale error once the bridge demonstrably recovers — a
    // completed job or an explicit recovery line. Without this, a single
    // transient warning (a u2 hiccup, a Vercel cold-start blip, a cable
    // jiggle) latches the status pill red forever even though the bridge
    // is fine, so the operator can't tell a live outage from old news.
    if (this.state.lastError &&
        (/\bjob\s+\S+\s+done\s*$/i.test(line) ||
         /recovered|resuming fast path|re-kicked|back on fast path|device back\b|device link restored/i.test(line))) {
      this._setState({ lastError: null });
    }
    this._setState({ lastLogAt: new Date().toISOString() });
  }

  // Build the env for spawned children. macOS GUI apps inherit a
  // stripped PATH (no /opt/homebrew/bin, no /usr/local/bin), so `node`
  // and `adb` aren't reachable from the bridge subprocess unless we
  // prepend the common Homebrew + system paths ourselves. Without this
  // patch the bridge dies with exit 127 (command not found) from the
  // very first call.
  _childEnv() {
    const extra = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
    const seen = new Set();
    const cur = (process.env.PATH || '').split(':').filter(Boolean);
    const merged = [...extra, ...cur].filter(p => {
      if (seen.has(p)) return false;
      seen.add(p);
      return true;
    });
    // Inject the persisted config (THEBAE_API_URL, BRIDGE_TOKEN, …) as env
    // vars so the bridge gets it without an in-bundle .env. start.sh only
    // sources bridgeDir/.env when that file exists (it no longer does — config
    // lives in userData), and index.js reads these straight from process.env;
    // either way the values flow through here, surviving app updates.
    return {
      ...process.env,
      ...this.readEnv(),
      PATH: merged.join(':'),
      NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --unhandled-rejections=warn`.trim(),
    };
  }

  // Sniff for stale `node .../bridge/index.js` processes that aren't
  // owned by this mac-app (e.g., one the operator launched from a
  // terminal a week ago and forgot about). Two competing bridges
  // race for jobs on Vercel; the stale one usually has no working
  // device pin and fails every job it claims. Kill them before
  // starting our own.
  _killStaleBridges() {
    try {
      const out = require('node:child_process')
        .execFileSync('pgrep', ['-f', 'node.*bridge/index\\.js'], { encoding: 'utf8' });
      const pids = out.split('\n').map(s => s.trim()).filter(Boolean)
        .map(s => parseInt(s, 10))
        .filter(p => Number.isFinite(p) && p !== process.pid);
      for (const pid of pids) {
        try {
          process.kill(pid, 'SIGTERM');
          this._line(`→ Killed stale bridge process pid=${pid}`);
        } catch { /* permission / already dead */ }
      }
    } catch { /* pgrep returns 1 when no matches — normal */ }
  }

  // Start the bridge subprocess. If already running, no-op.
  start() {
    if (this.proc) return { ok: true, already: true };
    this._killStaleBridges();
    const startScript = path.join(this.bridgeDir, 'start.sh');
    const indexJs = path.join(this.bridgeDir, 'index.js');
    const cmd = fs.existsSync(startScript) ? 'bash' : 'node';
    const args = fs.existsSync(startScript) ? [startScript] : [indexJs];
    const env = this._childEnv();
    this._line(`→ Starting bridge: ${cmd} ${args.join(' ')}`);
    try {
      this.proc = spawn(cmd, args, {
        cwd: this.bridgeDir,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      this._line(`✗ Spawn failed: ${e.message}`, true);
      this._setState({ running: false, lastError: e.message, role: null });
      return { ok: false, error: e.message };
    }
    this._setState({ running: true, lastError: null, role: jobsForRole(env.BRIDGE_ROLE) });
    this._wireLines(this.proc.stdout, false);
    this._wireLines(this.proc.stderr, true);
    this.proc.on('exit', (code, signal) => {
      this._line(`→ Bridge exited (code=${code} signal=${signal || 'none'})`);
      this.proc = null;
      this._setState({ running: false, phoneConnected: false, role: null });
    });
    return { ok: true };
  }

  // Returns a Promise that resolves only once the child has actually
  // exited. restart() (main.js) does `await stop(); start()`, and start()
  // no-ops when this.proc is still set — so stop() MUST NOT resolve until
  // the start()-registered 'exit' handler has cleared this.proc, or the
  // restart silently leaves the bridge stopped. The 'exit' handler runs
  // first (registered earlier), then our once('exit') resolves, so by the
  // time the caller's await returns this.proc === null.
  stop() {
    if (!this.proc) return Promise.resolve({ ok: true, already: true });
    this._line('→ Stopping bridge');
    const proc = this.proc;
    return new Promise((resolve) => {
      let settled = false;
      const done = (res) => { if (!settled) { settled = true; resolve(res); } };
      // Resolve however the process dies — clean SIGTERM exit or the
      // SIGKILL fallback below (uncatchable, so 'exit' always fires).
      let killTimer = null;
      proc.once('exit', () => { clearTimeout(killTimer); done({ ok: true }); });
      try {
        // SIGTERM asks the bridge to terminate; SIGKILL after 4s is the
        // safety net for a process that's wedged and ignores it.
        proc.kill('SIGTERM');
      } catch (e) {
        this._line(`✗ Stop failed: ${e.message}`, true);
        return done({ ok: false, error: e.message });
      }
      killTimer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch { /* already gone */ } }, 4000);
    });
  }

  // Save this Mac's role, and restart a running bridge so the new role applies
  // now. The bridge reads BRIDGE_ROLE once, at startup: before this, saving
  // "Palmstreet only" changed nothing until the next Start, so a Mac kept
  // claiming print jobs it was told to leave alone. Only the role key is
  // written; the baked-in builtin.env values stay out of the machine config.
  async setRole(role) {
    const value = String(role ?? '').toLowerCase().trim();
    if (!SAVED_ROLES.has(value)) return { ok: false, error: `Unknown role "${role}"` };
    this.writeEnv({ ...this._parseEnvFile(this.envPath()), BRIDGE_ROLE: value });
    const saved = jobsForRole(this.readEnv().BRIDGE_ROLE);
    if (!this.proc || this.state.role === saved) {
      return { ok: true, saved, restarted: false };
    }
    this._line(`→ Role changed to ${saved} — restarting the bridge`);
    await this.stop();
    const res = this.start();
    return { ok: !!res.ok, saved, restarted: !!res.ok, error: res.error };
  }

  // "Watch live" toggle — a flag file the bridge's poll loop checks. Creating
  // it turns on the live-screen scraper (idle cycles only); removing it turns
  // it off (the default). Same dir the bridge resolves its own .watch-live from.
  watchFlagPath() { return path.join(this.bridgeDir, '.watch-live'); }
  isWatchLive() { try { return fs.existsSync(this.watchFlagPath()); } catch { return false; } }
  setWatchLive(on) {
    try {
      if (on) fs.writeFileSync(this.watchFlagPath(), String(Date.now()));
      else fs.rmSync(this.watchFlagPath(), { force: true });
      this._line(on
        ? `→ Watch live ON (snapshots recorded to ${path.join(this.bridgeDir, 'live-captures')} for calibration)`
        : '→ Watch live off');
    } catch (e) {
      this._line(`✗ watch-live toggle failed: ${e.message}`, true);
    }
    return this.isWatchLive();
  }

  // Re-run bridge/reconnect.sh — re-pins the USB device, refreshes the
  // tcp:9008 forward, and bounces u2 if it died. Useful after a cable
  // blip without bouncing the whole bridge.
  reconnectPhone() {
    return new Promise((resolve) => {
      if (this.reconnectProc) {
        return resolve({ ok: false, error: 'Reconnect already running' });
      }
      const script = path.join(this.bridgeDir, 'reconnect.sh');
      if (!fs.existsSync(script)) {
        return resolve({ ok: false, error: 'reconnect.sh not found' });
      }
      this._line('→ Running reconnect.sh');
      this.reconnectProc = spawn('bash', [script], {
        cwd: this.bridgeDir,
        env: this._childEnv(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      this._wireLines(this.reconnectProc.stdout, false);
      this._wireLines(this.reconnectProc.stderr, true);
      this.reconnectProc.on('exit', (code) => {
        this.reconnectProc = null;
        this._line(`→ reconnect.sh exited (code=${code})`);
        resolve({ ok: code === 0 });
      });
    });
  }

  _wireLines(stream, fromStderr) {
    let buf = '';
    stream.on('data', (chunk) => {
      buf += chunk.toString('utf-8');
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        if (line.length) this._line(line, fromStderr);
      }
    });
    stream.on('end', () => {
      if (buf.length) this._line(buf, fromStderr);
    });
  }

  // Bridge config (THEBAE_API_URL + BRIDGE_TOKEN + optional others). The mac
  // app reads + edits this file directly so the operator never has to touch
  // the terminal. Lives at configPath (the app's userData dir) so it survives
  // app updates, not in the app bundle where every update would wipe it.
  envPath() { return this.configPath; }

  readEnv() {
    // Baked-in defaults first, machine config second — so a stock install
    // works with zero setup, and any value the operator enters in the config
    // panel (their own token, a staging URL) wins over the baked ones.
    // builtin.env is written into the bundle by publish-release.sh at build
    // time; a dev build simply doesn't have one.
    return {
      ...this._parseEnvFile(path.join(this.bridgeDir, 'builtin.env')),
      ...this._parseEnvFile(this.envPath()),
    };
  }

  _parseEnvFile(file) {
    const out = {};
    try {
      const txt = fs.readFileSync(file, 'utf-8');
      for (const raw of txt.split('\n')) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq < 1) continue;
        const k = line.slice(0, eq).trim();
        let v = line.slice(eq + 1).trim();
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
          v = v.slice(1, -1);
        }
        out[k] = v;
      }
    } catch { /* file might not exist yet */ }
    // Folia-era configs say FOLIA_API_URL; read it as THEBAE_API_URL so an
    // old file still wins over the baked-in default (and is saved back under
    // the new name).
    if (out.FOLIA_API_URL && !out.THEBAE_API_URL) out.THEBAE_API_URL = out.FOLIA_API_URL;
    delete out.FOLIA_API_URL;
    return out;
  }

  writeEnv(cfg) {
    const lines = [];
    for (const [k, v] of Object.entries(cfg)) {
      if (v == null || v === '') continue;
      // Quote if value contains whitespace or special chars.
      const needsQuote = /[\s#"]/.test(v);
      lines.push(`${k}=${needsQuote ? JSON.stringify(v) : v}`);
    }
    // Ensure the parent dir exists — configPath lives in userData, which
    // normally exists, but a first-ever write shouldn't depend on that.
    fs.mkdirSync(path.dirname(this.envPath()), { recursive: true });
    fs.writeFileSync(this.envPath(), lines.join('\n') + '\n', 'utf-8');
  }
}

module.exports = { BridgeRunner, jobsForRole };
