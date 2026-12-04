// Renderer — talks to the main process via window.bridge / window.app
// (set up in preload.js). Pure DOM, no framework, ~100 lines.

const $ = (id) => document.getElementById(id);

const els = {
  statePill:     $('state-pill'),
  bridge:        $('status-bridge'),
  phone:         $('status-phone'),
  queue:         $('status-queue'),
  error:         $('status-error'),
  btnStart:      $('btn-start'),
  btnStop:       $('btn-stop'),
  btnRestart:    $('btn-restart'),
  btnReconnect:  $('btn-reconnect'),
  cfgView:       $('cfg-view'),
  cfgEdit:       $('cfg-edit'),
  btnEditCfg:    $('btn-edit-cfg'),
  cfgUrl:        $('cfg-url'),
  cfgToken:      $('cfg-token'),
  cfgDevice:     $('cfg-device'),
  inUrl:         $('in-url'),
  inToken:       $('in-token'),
  btnSaveCfg:    $('btn-save-cfg'),
  btnCancelCfg:  $('btn-cancel-cfg'),
  log:           $('log'),
  btnOpenLog:    $('btn-open-log'),
  btnClearLog:   $('btn-clear-log'),
  chkAutoscroll: $('chk-autoscroll'),
  versionLabel:  $('version-label'),
  btnCheckUpdate: $('btn-check-update'),
  updateBanner:  $('update-banner'),
  updateTitle:   $('update-title'),
  updateNotes:   $('update-notes'),
  updateProgress:    $('update-progress'),
  updateProgressBar: $('update-progress-bar'),
  updateStatusLine:  $('update-status-line'),
  btnInstallUpdate:  $('btn-install-update'),
  btnDownloadUpdate: $('btn-download-update'),
  btnDismissUpdate:  $('btn-dismiss-update'),
  liveStatus:    $('live-status'),
  btnWatchToggle: $('btn-watch-toggle'),
  liveEmpty:     $('live-empty'),
  liveBody:      $('live-body'),
  liveCurrent:   $('live-current'),
  liveCount:     $('live-count'),
  liveTop:       $('live-top'),
  liveUpdated:   $('live-updated'),
  liveListings:  $('live-listings'),
  liveFeed:      $('live-feed'),
  liveRaw:       $('live-raw'),
  selRole:       $('sel-role'),
  btnSaveRole:   $('btn-save-role'),
  roleResult:    $('role-result'),
  roleRunning:   $('role-running'),
  printersStatus: $('printers-status'),
  printersResult: $('printers-result'),
  btnRefreshPrinters: $('btn-refresh-printers'),
  selLabel:      $('sel-label'),
  selShipping:   $('sel-shipping'),
  selSlip:       $('sel-slip'),
  selDocument:   $('sel-document'),
  btnTestLabel:  $('btn-test-label'),
  btnTestShipping: $('btn-test-shipping'),
  btnTestSlip:   $('btn-test-slip'),
  btnTestDocument: $('btn-test-document'),
  btnSavePrinters: $('btn-save-printers'),
  pkReady:       $('pk-ready'),
  pkTotal:       $('pk-total'),
  pkSub:         $('pk-sub'),
  pkBar:         $('pk-bar'),
  pkPlants:      $('pk-plants'),
  pkShipped:     $('pk-shipped'),
  pkBrands:      $('pk-brands'),
  pkNote:        $('pk-note'),
  prRows:        $('pr-rows'),
  prNote:        $('pr-note'),
};

// ── State rendering ──────────────────────────────────────────────────
function maskToken(t) {
  if (!t) return '—';
  if (t.length < 12) return '••••';
  return `${t.slice(0, 4)}…${t.slice(-4)}`;
}

// ── Role ─────────────────────────────────────────────────────────────
// state.role is what the RUNNING bridge takes (fixed when it started);
// savedRole is the picker's saved value. Mirrors jobsForRole in
// bridge-runner.js: blank → everything.
const ROLE_TEXT = {
  all: 'Everything (prints + Palmstreet)',
  printer: 'Printing only',
  palmstreet: 'Palmstreet only',
};
const jobsForRole = (v) => {
  const r = String(v || '').toLowerCase().trim();
  return !r || r === 'all' ? 'all' : r === 'printer' ? 'printer' : 'palmstreet';
};
let lastState = {};
let savedRole = null; // unknown until the config loads

function renderRole() {
  const s = lastState;
  els.roleRunning.replaceChildren();
  if (!s.running) {
    els.roleRunning.textContent = 'Bridge stopped — this Mac takes no jobs.';
    return;
  }
  const now = document.createElement('b');
  now.textContent = ROLE_TEXT[s.role] || ROLE_TEXT.all;
  els.roleRunning.append('Running now as: ', now);
  if (savedRole != null && s.role && jobsForRole(savedRole) !== s.role) {
    const warn = document.createElement('span');
    warn.className = 'role-mismatch';
    warn.textContent = ` — saved role is ${ROLE_TEXT[jobsForRole(savedRole)]}; click Restart to switch.`;
    els.roleRunning.append(warn);
  }
}

function applyState(s) {
  lastState = s || {};
  renderRole();
  els.bridge.textContent = s.running ? 'running' : 'stopped';
  els.phone.textContent  = s.phoneConnected ? (s.phoneTarget || 'connected') : 'disconnected';
  els.queue.textContent  = String(s.queued ?? 0);
  els.error.textContent  = s.lastError || 'none';
  els.btnStart.disabled  = !!s.running;
  els.btnStop.disabled   = !s.running;
  els.btnRestart.disabled = false;

  els.statePill.className = 'pill ' + (
    s.lastError ? 'pill-red' :
    (s.running && s.phoneConnected) ? 'pill-emerald' :
    'pill-gray'
  );
  els.statePill.textContent =
    s.lastError ? 'error' :
    (s.running && s.phoneConnected) ? 'live' :
    s.running ? 'starting' : 'idle';
}

function applyConfig(cfg) {
  // Tolerate both keys for one rev — the very first mac-app build wrote
  // BRIDGE_URL into bridge/.env, but the bridge subprocess looks for
  // THEBAE_API_URL. Prefer the canonical name; fall back if a stale
  // .env from that build is still on disk.
  els.cfgUrl.textContent    = cfg.THEBAE_API_URL || cfg.BRIDGE_URL || '—';
  els.cfgToken.textContent  = maskToken(cfg.BRIDGE_TOKEN);
  els.cfgDevice.textContent = cfg.BRIDGE_DEVICE || '(auto)';
}

// ── Log buffer ───────────────────────────────────────────────────────
const MAX_LINES = 1000;
function appendLog(line) {
  els.log.textContent += line + '\n';
  // Trim from the top if we exceed the cap — keeps DOM cheap.
  if (els.log.textContent.length > 200_000) {
    const lines = els.log.textContent.split('\n');
    els.log.textContent = lines.slice(-MAX_LINES).join('\n');
  }
  if (els.chkAutoscroll.checked) {
    els.log.scrollTop = els.log.scrollHeight;
  }
}

// ── Wire it up ───────────────────────────────────────────────────────
window.bridge.onState(applyState);
window.bridge.onLog(appendLog);

els.btnStart.addEventListener('click',     () => window.bridge.start());
els.btnStop.addEventListener('click',      () => window.bridge.stop());
els.btnRestart.addEventListener('click',   () => window.bridge.restart());
els.btnReconnect.addEventListener('click', async () => {
  els.btnReconnect.disabled = true;
  try { await window.bridge.reconnectPhone(); }
  finally { els.btnReconnect.disabled = false; }
});

els.btnEditCfg.addEventListener('click', async () => {
  const cfg = await window.bridge.getConfig();
  els.inUrl.value   = cfg.THEBAE_API_URL || cfg.BRIDGE_URL || '';
  els.inToken.value = cfg.BRIDGE_TOKEN  || '';
  els.cfgView.classList.add('hidden');
  els.cfgEdit.classList.remove('hidden');
});
els.btnCancelCfg.addEventListener('click', () => {
  els.cfgView.classList.remove('hidden');
  els.cfgEdit.classList.add('hidden');
});
els.btnSaveCfg.addEventListener('click', async () => {
  // Merge with the existing .env so other keys (BRIDGE_DEVICE,
  // U2_URL, POLL_MS) survive a save. Also explicitly null out the
  // legacy BRIDGE_URL key so old-build .env files don't sit alongside
  // the new THEBAE_API_URL forever.
  const existing = await window.bridge.getConfig();
  const cfg = await window.bridge.saveConfig({
    ...existing,
    THEBAE_API_URL: els.inUrl.value.trim(),
    BRIDGE_TOKEN:  els.inToken.value.trim(),
    BRIDGE_URL:    '',
    FOLIA_API_URL: '',
  });
  applyConfig(cfg);
  els.cfgView.classList.remove('hidden');
  els.cfgEdit.classList.add('hidden');
});

els.btnClearLog.addEventListener('click', () => { els.log.textContent = ''; });
els.btnOpenLog.addEventListener('click',  () => window.app.openLogFile());

// ── Printers ─────────────────────────────────────────────────────────
// Map each label role to a local CUPS printer. The bridge subprocess reads
// LABEL_PRINTER / SLIP_PRINTER / DOCUMENT_PRINTER from its env at startup, so a
// change here applies on the bridge's next (re)start. Build options with the
// DOM (not string HTML) so a printer name can never inject markup, and keep a
// saved-but-currently-undetected printer visible so a brief unplug doesn't
// silently wipe the choice.
function fillSelect(sel, printers, saved) {
  sel.innerHTML = '';
  const seen = new Set();
  const add = (val, label) => {
    if (seen.has(val)) return;
    seen.add(val);
    const o = document.createElement('option');
    o.value = val;
    o.textContent = label;
    sel.appendChild(o);
  };
  add('', '(system default)');
  for (const p of printers) add(p, p);
  if (saved && !seen.has(saved)) add(saved, `${saved} (not detected)`);
  sel.value = saved || '';
}

async function refreshPrinters() {
  els.printersStatus.textContent = 'Detecting printers…';
  const [list, cfg] = await Promise.all([window.printers.list(), window.bridge.getConfig()]);
  const printers = list.printers || [];
  els.selRole.value = (cfg.BRIDGE_ROLE || '').toLowerCase();
  savedRole = cfg.BRIDGE_ROLE || '';
  renderRole();
  fillSelect(els.selLabel,    printers, cfg.LABEL_PRINTER || '');
  fillSelect(els.selShipping, printers, cfg.SHIPPING_PRINTER || '');
  fillSelect(els.selSlip,     printers, cfg.SLIP_PRINTER || '');
  fillSelect(els.selDocument, printers, cfg.DOCUMENT_PRINTER || '');
  els.printersStatus.textContent = list.error
    ? `Couldn’t detect printers: ${list.error}`
    : `${printers.length} printer${printers.length === 1 ? '' : 's'} detected` +
      (list.default ? ` · system default: ${list.default}` : '');
}

async function testPrinter(sel, btn) {
  els.printersResult.textContent = 'Sending test page…';
  btn.disabled = true;
  try {
    const res = await window.printers.test(sel.value);
    els.printersResult.textContent = res.ok
      ? `Test page sent to ${sel.value || '(system default)'}${res.detail ? ` — ${res.detail}` : ''}.`
      : `Test failed: ${res.error}`;
  } finally {
    btn.disabled = false;
  }
}

els.btnSaveRole.addEventListener('click', async () => {
  els.btnSaveRole.disabled = true;
  try {
    // Main saves only the role key and restarts a running bridge, so the new
    // role applies now instead of at the next Start. Empty = Everything.
    const wasRunning = !!lastState.running;
    if (wasRunning) els.roleResult.textContent = 'Saving and restarting the bridge…';
    const res = await window.bridge.setRole(els.selRole.value);
    if (!res?.ok) {
      els.roleResult.textContent = `Couldn’t apply the role: ${res?.error || 'unknown error'}`;
      return;
    }
    savedRole = els.selRole.value;
    renderRole();
    const name = ROLE_TEXT[res.saved] || res.saved;
    els.roleResult.textContent = res.restarted
      ? `Saved — the bridge restarted as ${name}.`
      : wasRunning
        ? `Saved — the bridge already runs as ${name}.`
        : `Saved. The bridge will run as ${name} when you start it.`;
  } finally {
    els.btnSaveRole.disabled = false;
  }
});

els.btnRefreshPrinters.addEventListener('click', refreshPrinters);
els.btnTestLabel.addEventListener('click',    () => testPrinter(els.selLabel, els.btnTestLabel));
els.btnTestShipping.addEventListener('click', () => testPrinter(els.selShipping, els.btnTestShipping));
els.btnTestSlip.addEventListener('click',     () => testPrinter(els.selSlip, els.btnTestSlip));
els.btnTestDocument.addEventListener('click', () => testPrinter(els.selDocument, els.btnTestDocument));
els.btnSavePrinters.addEventListener('click', async () => {
  els.btnSavePrinters.disabled = true;
  try {
    // Merge with the existing .env so URL/token/device survive the save.
    // An empty value ('(system default)') clears that role — writeEnv drops
    // empty keys, so the bridge falls back to the system default.
    const existing = await window.bridge.getConfig();
    await window.bridge.saveConfig({
      ...existing,
      LABEL_PRINTER:    els.selLabel.value,
      SHIPPING_PRINTER: els.selShipping.value,
      SLIP_PRINTER:     els.selSlip.value,
      DOCUMENT_PRINTER: els.selDocument.value,
    });
    els.printersResult.textContent = 'Saved. Restart the bridge to apply the change.';
  } finally {
    els.btnSavePrinters.disabled = false;
  }
});

// ── Status widget (packing + printers) ───────────────────────────────
// Main pushes fresh snapshots on its own poll cadence (printers 5s,
// packing 15s, both paused while the window is hidden); we just render.
// Everything is built with the DOM, not string HTML, so printer/brand
// names can never inject markup.
const PRINTER_STATE_TEXT = {
  idle: 'ready',
  printing: 'printing',
  paused: 'PAUSED',
  missing: 'not found',
  unset: 'not set',
};

function renderPrinterStatus(st) {
  els.prRows.replaceChildren();
  const roles = st?.roles || [];
  for (const r of roles) {
    const row = document.createElement('div');
    row.className = 'printer-row';

    const dot = document.createElement('span');
    dot.className = `printer-dot is-${r.state}`;
    const role = document.createElement('span');
    role.className = 'printer-role';
    role.textContent = r.title;
    const name = document.createElement('span');
    name.className = 'printer-name';
    name.textContent = r.printer || '—';
    name.title = r.reason ? `${r.printer} — ${r.reason}` : (r.printer || '');
    const state = document.createElement('span');
    state.className = `printer-state is-${r.state}`;
    state.textContent = r.state === 'paused' && r.reason
      ? `PAUSED — ${r.reason}`
      : PRINTER_STATE_TEXT[r.state] || r.state;

    row.append(dot, role, name, state);
    if (r.jobs > 0) {
      const jobs = document.createElement('span');
      jobs.className = 'printer-jobs' +
        (r.state === 'paused' || r.state === 'missing' ? ' is-stuck' : '');
      jobs.textContent = `${r.jobs} in queue`;
      row.append(jobs);
    }
    els.prRows.appendChild(row);
  }
  els.prNote.textContent = st?.error ? `Couldn’t read printer state: ${st.error}` : '';
  els.prNote.classList.toggle('hidden', !st?.error);
}

function renderPackingStatus(st) {
  if (st?.error) {
    els.pkNote.textContent = st.error === 'not-configured'
      ? 'Set THEBAE_API_URL and a bridge token below to see packing progress.'
      : `Couldn’t load packing status: ${st.error}`;
    els.pkNote.classList.remove('hidden');
    return;   // keep the last good numbers on screen through a blip
  }
  els.pkNote.classList.add('hidden');

  const brands = st?.brands || [];
  const sum = (k) => brands.reduce((s, b) => s + (b[k] || 0), 0);
  const boxesOpen = sum('boxesOpen');
  const boxesReady = sum('boxesReady');
  const plantsTotal = sum('plantsTotal');
  const plantsPacked = sum('plantsPacked');
  const boxesShipped = sum('boxesShipped');

  els.pkReady.textContent = String(boxesReady);
  els.pkTotal.textContent = String(boxesOpen);
  els.pkReady.classList.toggle('is-done', boxesOpen > 0 && boxesReady === boxesOpen);
  els.pkSub.textContent =
    boxesOpen === 0 ? 'no open boxes right now' :
    boxesReady === boxesOpen ? 'all boxes packed — ready to ship' :
    'packed & ready to ship';
  const pct = plantsTotal > 0 ? Math.round((plantsPacked / plantsTotal) * 100) : 0;
  els.pkBar.style.width = `${pct}%`;
  els.pkPlants.textContent = plantsTotal > 0
    ? `${plantsPacked} / ${plantsTotal} plants packed (${pct}%)`
    : '—';
  els.pkShipped.textContent = boxesShipped > 0
    ? `${boxesShipped} box${boxesShipped === 1 ? '' : 'es'} shipped today`
    : '';
  els.pkShipped.classList.toggle('hidden', boxesShipped === 0);

  // Per-brand chips only when the work spans more than one brand.
  els.pkBrands.replaceChildren();
  const active = brands.filter(b => b.boxesOpen > 0);
  if (active.length > 1) {
    for (const b of active) {
      const chip = document.createElement('span');
      chip.className = 'widget-brand-chip';
      chip.textContent = `${b.name} ${b.boxesReady}/${b.boxesOpen}`;
      els.pkBrands.appendChild(chip);
    }
  }
  els.pkBrands.classList.toggle('hidden', active.length <= 1);
}

window.printers.onStatus(renderPrinterStatus);
window.packing.onStatus(renderPackingStatus);

// Floating desktop widget — same data, lives on the desktop above other
// windows so it survives closing this window to the menu bar.
const btnDesktopWidget = $('btn-desktop-widget');
function applyDesktopWidget(shown) {
  btnDesktopWidget.textContent = shown ? 'Hide desktop widget' : 'Show desktop widget';
}
btnDesktopWidget.addEventListener('click', async () => {
  btnDesktopWidget.disabled = true;
  try { applyDesktopWidget((await window.desktopWidget.toggle())?.shown); }
  finally { btnDesktopWidget.disabled = false; }
});
window.desktopWidget.onState((s) => applyDesktopWidget(s?.shown));

// ── Show monitor (Chrome-dashboard live) ─────────────────────────────
// The Chrome extension scrapes the Palmstreet seller dashboard during a
// live and keeps the show state on the API; main polls it every 3s and
// pushes here. Everything is DOM-built — buyer names, lot titles, and the
// show title are scraped page text and must never become markup.
const showEls = {
  pill: $('show-pill'),
  empty: $('show-empty'),
  body: $('show-body'),
  title: $('show-title'),
  gross: $('show-gross'),
  orders: $('show-orders'),
  soldCount: $('show-sold-count'),
  current: $('show-current'),
  table: $('show-table'),
  more: $('show-more'),
};
const SHOW_LIVE_FRESH_MS = 20_000;          // extension saves at least every ~5s while live
const SHOW_SHOW_FOR_MS = 12 * 60 * 60 * 1000; // keep the last show on screen half a day
const SHOW_MAX_ROWS = 150;

const fmtMoney = (v) => (v == null || Number.isNaN(Number(v)) ? '—' : `$${Number(v).toLocaleString()}`);

function renderShowMonitor(st) {
  if (!st || st.error) return;   // keep the last good state through a blip
  const show = st.show;
  const age = st.updatedAt ? Date.now() - new Date(st.updatedAt).getTime() : Infinity;
  const hasShow = !!show && age < SHOW_SHOW_FOR_MS;

  showEls.pill.className = 'pill ' + (age < SHOW_LIVE_FRESH_MS ? 'pill-emerald' : 'pill-gray');
  showEls.pill.textContent = age < SHOW_LIVE_FRESH_MS ? 'live' : hasShow ? 'ended' : 'no show';
  showEls.empty.classList.toggle('hidden', hasShow);
  showEls.body.classList.toggle('hidden', !hasShow);
  if (!hasShow) return;

  const brand = st.brandId ? `[${st.brandId.toUpperCase()}] ` : '';
  showEls.title.textContent =
    `${brand}${show.title || 'Live show'}` +
    `${show.streaming ? ` · streaming ${show.streaming}` : ''}` +
    `${show.totals?.net != null ? ` · net ${fmtMoney(show.totals.net)}` : ''}`;
  showEls.gross.textContent = fmtMoney(show.totals?.gross);
  showEls.orders.textContent = show.totals?.orders != null ? String(show.totals.orders) : '—';
  const sold = Array.isArray(show.sold) ? show.sold : [];
  showEls.soldCount.textContent = String(sold.length);
  showEls.current.textContent = show.current
    ? `#${show.current.lot} ${show.current.title || ''} · ${fmtMoney(show.current.price)}`
    : '—';

  // Sold log, latest first. Start = first bid seen, Final = sale price;
  // "3 bids" tooltips the whole trail with times.
  const tb = showEls.table.querySelector('tbody');
  tb.replaceChildren();
  const shown = sold.slice(-SHOW_MAX_ROWS).reverse();
  for (const s of shown) {
    const tr = document.createElement('tr');
    const cells = [
      s.at ? new Date(s.at).toLocaleTimeString() : '—',
      s.lot != null ? String(s.lot) : '—',
      s.title || '—',
      s.bids?.length ? fmtMoney(s.bids[0].price) : '—',
      fmtMoney(s.price),
      s.buyer ? `@${s.buyer}` : '—',
      String(s.bids?.length || 0),
    ];
    cells.forEach((text, i) => {
      const td = document.createElement('td');
      td.textContent = text;
      if (i === 3 || i === 4 || i === 6) td.className = 'num';
      if (i === 6 && s.bids?.length) {
        td.title = s.bids
          .map(b => `${b.t ? new Date(b.t).toLocaleTimeString() : ''} $${b.price}`)
          .join('\n');
      }
      tr.appendChild(td);
    });
    tb.appendChild(tr);
  }
  showEls.more.textContent = sold.length > SHOW_MAX_ROWS
    ? `Showing the latest ${SHOW_MAX_ROWS} of ${sold.length} sold lots.`
    : '';
  showEls.more.classList.toggle('hidden', sold.length <= SHOW_MAX_ROWS);
}

window.showMonitor.onStatus(renderShowMonitor);

// ── Watch live (prototype) ───────────────────────────────────────────
// The bridge scrapes the Palmstreet live screen while watching is on and
// streams snapshots here. We render the current snapshot and derive a rough
// "recently closed" feed by noticing items that left the screen. Exact
// numbers reconcile from the Palmstreet sales export, not this.
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
));

let watching = false;
let prevLabels = new Set();
const closedFeed = [];                 // {label, price, buyer?, confirmed?, at}
const lastPriceByLabel = new Map();
// Sold toasts persist on screen across several 1.5s snapshots — dedupe by
// the verbatim node text so each toast lands in the feed once.
const seenSold = new Set();

function applyWatch(on) {
  watching = !!on;
  els.liveStatus.className = 'pill ' + (on ? 'pill-emerald' : 'pill-gray');
  els.liveStatus.textContent = on ? 'watching' : 'off';
  els.btnWatchToggle.textContent = on ? 'Stop watching' : 'Start watching';
  if (!on) {
    els.liveBody.classList.add('hidden');
    els.liveEmpty.classList.remove('hidden');
    els.liveEmpty.textContent =
      'Turn on watching during a Palmstreet live to see items and prices as they go.';
  }
}

function renderLive(snap) {
  if (!snap || !watching) return;
  if (!snap.live) {
    els.liveBody.classList.add('hidden');
    els.liveEmpty.classList.remove('hidden');
    els.liveEmpty.textContent = snap.error
      ? `Watching… phone unreachable (${snap.error})`
      : 'Watching… waiting for a live (open Palmstreet and go live).';
    return;
  }
  els.liveEmpty.classList.add('hidden');
  els.liveBody.classList.remove('hidden');

  const listings = snap.listings || [];
  els.liveCurrent.textContent = snap.current || '—';
  els.liveCount.textContent = String(listings.length);
  const top = listings.reduce((m, l) => Math.max(m, Number(l.price) || 0), 0);
  els.liveTop.textContent = top > 0 ? `$${top}` : '—';
  els.liveUpdated.textContent = new Date(snap.at || Date.now()).toLocaleTimeString();

  const tb = els.liveListings.querySelector('tbody');
  tb.innerHTML = listings.map(l =>
    `<tr><td>${esc(l.label || '—')}</td><td class="num">${l.price != null ? '$' + esc(l.price) : '—'}</td><td class="num">${l.bids != null ? '+' + esc(l.bids) : ''}</td><td class="num">${esc(l.timer || '')}</td></tr>`
  ).join('');
  for (const l of listings) if (l.label) lastPriceByLabel.set(l.label, l.price);

  // Confirmed sales first: the bridge parsed an actual sold/winner toast,
  // possibly with the buyer's handle.
  for (const s of (snap.sold || [])) {
    if (!s.raw || seenSold.has(s.raw)) continue;
    seenSold.add(s.raw);
    closedFeed.unshift({
      label: s.label || s.raw, buyer: s.buyer, price: s.price,
      confirmed: true, at: Date.now(),
    });
    // The toast names the item — don't double-report it when its listing
    // card leaves the screen a beat later.
    if (s.label) prevLabels.delete(s.label);
  }
  if (seenSold.size > 400) {
    for (const k of seenSold) { seenSold.delete(k); if (seenSold.size <= 200) break; }
  }

  // Rough sold feed: a label present a moment ago and gone now = likely closed.
  const cur = new Set(listings.map(l => l.label).filter(Boolean));
  for (const lbl of prevLabels) {
    if (!cur.has(lbl)) closedFeed.unshift({ label: lbl, price: lastPriceByLabel.get(lbl), at: Date.now() });
  }
  prevLabels = cur;
  if (closedFeed.length > 30) closedFeed.length = 30;
  els.liveFeed.innerHTML = closedFeed.length
    ? closedFeed.map(c =>
        `<div>${new Date(c.at).toLocaleTimeString()} · ${c.confirmed ? '✓ ' : ''}${esc(c.label)}${c.buyer ? ' → @' + esc(c.buyer) : ''} · ${c.price != null ? '$' + esc(c.price) : '—'}</div>`
      ).join('')
    : 'nothing yet';

  els.liveRaw.textContent = (snap.raw || []).join('\n');
}

els.btnWatchToggle.addEventListener('click', async () => {
  els.btnWatchToggle.disabled = true;
  try {
    const res = await window.live.setWatch(!watching);
    applyWatch(res?.watching);
  } finally {
    els.btnWatchToggle.disabled = false;
  }
});
window.live.onUpdate(renderLive);

// ── Updates ──────────────────────────────────────────────────────────
// The app is unsigned, so Squirrel can't silent-update it — but "Update &
// restart" does the manual drag for the operator: download the DMG with a
// progress bar, swap it over the running bundle, relaunch. "Download
// manually" is the always-there fallback (opens the DMG). baseVersionLabel
// keeps the plain "vX.Y.Z" the header shows at rest.
let baseVersionLabel = '';
let pendingUpdateUrl = null;
let installing = false;

function setProgress({ percent = null, indeterminate = false } = {}) {
  els.updateProgress.classList.remove('hidden');
  els.updateProgress.classList.toggle('indeterminate', indeterminate);
  if (!indeterminate) els.updateProgressBar.style.width = `${percent ?? 0}%`;
}
function setStatusLine(text, { error = false } = {}) {
  els.updateStatusLine.textContent = text || '';
  els.updateStatusLine.classList.toggle('hidden', !text);
  els.updateStatusLine.classList.toggle('is-error', error);
}

function applyUpdate(result, { manual = false } = {}) {
  if (installing) return;   // don't let a background re-check disturb an install in flight
  if (result?.status === 'update-available') {
    pendingUpdateUrl = result.url || null;
    els.updateTitle.textContent = `Update available — v${result.latest}`;
    els.updateNotes.textContent = result.notes || '';
    els.updateNotes.classList.toggle('hidden', !result.notes);
    // No URL means the published row is missing its download link — show
    // the banner so the operator knows, but the buttons can't do anything.
    els.btnInstallUpdate.disabled  = !pendingUpdateUrl;
    els.btnDownloadUpdate.disabled = !pendingUpdateUrl;
    els.updateBanner.classList.remove('hidden');
  } else {
    els.updateBanner.classList.add('hidden');
  }

  // A manual check deserves explicit feedback in the header; the silent
  // auto-check stays quiet unless there's actually an update.
  if (manual) {
    els.versionLabel.textContent =
      result?.status === 'up-to-date'        ? `${baseVersionLabel} · up to date` :
      result?.status === 'update-available'  ? baseVersionLabel :
      result?.status === 'error'             ? `${baseVersionLabel} · check failed` :
      result?.status === 'unknown'           ? `${baseVersionLabel} · no build published` :
      baseVersionLabel;
  }
}

async function checkForUpdates({ manual = false } = {}) {
  if (manual) {
    els.btnCheckUpdate.disabled = true;
    els.btnCheckUpdate.textContent = 'Checking…';
  }
  try {
    applyUpdate(await window.app.checkForUpdates(), { manual });
  } finally {
    if (manual) {
      els.btnCheckUpdate.disabled = false;
      els.btnCheckUpdate.textContent = 'Check for updates';
    }
  }
}

// Live progress from the main process during a one-click install.
window.app.onUpdateProgress((p) => {
  if (p.phase === 'downloading') {
    setProgress(p.percent == null ? { indeterminate: true } : { percent: p.percent });
    setStatusLine(p.percent == null ? 'Downloading…' : `Downloading… ${p.percent}%`);
  } else if (p.phase === 'installing') {
    setProgress({ indeterminate: true });
    setStatusLine('Installing…');
  } else if (p.phase === 'relaunching') {
    setProgress({ indeterminate: true });
    setStatusLine('Restarting theBAE Bridge…');
  } else if (p.phase === 'error') {
    setStatusLine(p.error || 'Update failed', { error: true });
  }
});

els.btnCheckUpdate.addEventListener('click', () => checkForUpdates({ manual: true }));

els.btnInstallUpdate.addEventListener('click', async () => {
  if (!pendingUpdateUrl || installing) return;
  installing = true;
  els.btnInstallUpdate.disabled = true;
  els.btnDownloadUpdate.disabled = true;
  els.btnInstallUpdate.textContent = 'Updating…';
  setStatusLine('Starting…');
  setProgress({ percent: 0 });
  const res = await window.app.installUpdate(pendingUpdateUrl);
  // On success the app relaunches and this window goes away; we only reach
  // here on failure (or the dev fallback that opened the browser).
  installing = false;
  els.btnInstallUpdate.textContent = 'Update & restart';
  els.btnInstallUpdate.disabled = false;
  els.btnDownloadUpdate.disabled = false;
  els.updateProgress.classList.add('hidden');
  if (res && res.ok === false) {
    setStatusLine(
      res.fellBackToManual
        ? 'Couldn’t auto-install — opened the installer. Drag theBAE Bridge into Applications, then reopen.'
        : (res.error || 'Update failed'),
      { error: true },
    );
  }
});

els.btnDownloadUpdate.addEventListener('click', () => {
  if (pendingUpdateUrl) window.app.downloadUpdate(pendingUpdateUrl);
});
els.btnDismissUpdate.addEventListener('click', () => {
  if (installing) return;
  els.updateBanner.classList.add('hidden');
});
// Periodic re-checks from the main process (long-idle window).
window.app.onUpdateStatus((result) => applyUpdate(result));

// Initial paint — pull current state + config from main.
(async () => {
  applyState(await window.bridge.getState());
  applyConfig(await window.bridge.getConfig());
  applyWatch((await window.live.getWatch())?.watching);
  refreshPrinters();  // populate the Printers panel; non-blocking
  // Status widget first paint; steady state arrives via the pushes. A failed
  // pull just leaves the placeholders until the next push — don't let it
  // reject unhandled.
  window.printers.getStatus().then(renderPrinterStatus).catch(() => {});
  window.packing.getStatus().then(renderPackingStatus).catch(() => {});
  window.showMonitor.getStatus().then(renderShowMonitor).catch(() => {});
  window.desktopWidget.get().then((r) => applyDesktopWidget(r?.shown)).catch(() => {});
  baseVersionLabel = `v${await window.app.getVersion()}`;
  els.versionLabel.textContent = baseVersionLabel;
  checkForUpdates();  // silent on launch — only the banner speaks up
})();

// ── Chrome extension card ──────────────────────────────────────────────
// The app can't press Chrome's "Load unpacked" for the operator; it keeps
// the folder current and gets them to the right place. Status is read on
// load and after every action.
const extEls = {
  pill: $('ext-pill'), version: $('ext-version'), dir: $('ext-dir'), result: $('ext-result'),
  install: $('btn-ext-install'), reveal: $('btn-ext-reveal'), copy: $('btn-ext-copy'),
};

async function refreshExtension() {
  if (!window.chromeExt || !extEls.pill) return;
  let s = null;
  try { s = await window.chromeExt.getStatus(); } catch { s = null; }
  if (!s) { extEls.pill.textContent = 'unavailable'; extEls.pill.className = 'pill pill-gray'; return; }
  extEls.version.textContent = s.bundledVersion ? `v${s.bundledVersion}` : '—';
  extEls.dir.textContent = s.installDir || '—';
  if (s.error) {
    extEls.pill.textContent = 'copy failed';
    extEls.pill.className = 'pill pill-red';
    extEls.result.textContent = s.error;
  } else if (s.upToDate) {
    extEls.pill.textContent = `v${s.installedVersion} in folder`;
    extEls.pill.className = 'pill pill-emerald';
  } else {
    extEls.pill.textContent = s.installedVersion ? `folder has v${s.installedVersion}` : 'not copied yet';
    extEls.pill.className = 'pill pill-gray';
  }
}

extEls.install?.addEventListener('click', async () => {
  extEls.result.textContent = 'Preparing…';
  try {
    const r = await window.chromeExt.install();
    if (!r?.ok) { extEls.result.textContent = r?.error || 'Could not prepare the extension folder.'; }
    else if (!r.opened) {
      extEls.result.textContent = 'Folder is ready (shown in Finder), but Google Chrome could not be opened — open chrome://extensions yourself, turn on Developer mode, and Load unpacked → that folder.';
    } else {
      extEls.result.textContent = 'Chrome is open on its extensions page and Finder shows the folder. Turn on Developer mode → Load unpacked → pick that folder. Already loaded? Nothing to do — it reloads itself.';
    }
  } catch (e) {
    extEls.result.textContent = e?.message || String(e);
  }
  refreshExtension();
});
extEls.reveal?.addEventListener('click', () => { window.chromeExt.reveal().catch(() => {}); });
extEls.copy?.addEventListener('click', async () => {
  try { const p = await window.chromeExt.copyPath(); extEls.result.textContent = p ? `Copied: ${p}` : 'Nothing to copy yet.'; }
  catch (e) { extEls.result.textContent = e?.message || String(e); }
});
refreshExtension();
