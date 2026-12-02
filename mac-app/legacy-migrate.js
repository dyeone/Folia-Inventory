// Folia → theBAE rename (0.2.32): bring a Folia-era Mac's settings over to
// the renamed app's folder, once. Kept out of main.js so it can be tested
// without Electron (legacy-migrate.test.js).

const fs = require('node:fs');
const path = require('node:path');

// legacyDir: ~/Library/Application Support/folia-bridge-mac
// dir:       the renamed app's userData (…/thebae-bridge-mac)
// Copies bridge.env (key FOLIA_API_URL → THEBAE_API_URL, old web address →
// new) and widget-state.json, never overwriting what the new folder has.
// Returns the names of the files it brought over.
function migrateLegacySettings({ legacyDir, dir, oldApi, newApi }) {
  if (!legacyDir || !dir || path.resolve(legacyDir) === path.resolve(dir)) return [];
  if (!fs.existsSync(legacyDir)) return [];
  fs.mkdirSync(dir, { recursive: true });
  const moved = [];

  const oldEnv = path.join(legacyDir, 'bridge.env');
  const newEnv = path.join(dir, 'bridge.env');
  if (fs.existsSync(oldEnv) && !fs.existsSync(newEnv)) {
    let txt = fs.readFileSync(oldEnv, 'utf8').replace(/^(\s*)FOLIA_API_URL=/gm, '$1THEBAE_API_URL=');
    if (oldApi && newApi) txt = txt.split(oldApi).join(newApi);
    fs.writeFileSync(newEnv, txt);
    moved.push('bridge.env');
  }

  const oldWidget = path.join(legacyDir, 'widget-state.json');
  const newWidget = path.join(dir, 'widget-state.json');
  if (fs.existsSync(oldWidget) && !fs.existsSync(newWidget)) {
    fs.copyFileSync(oldWidget, newWidget);
    moved.push('widget-state.json');
  }
  return moved;
}

module.exports = { migrateLegacySettings };
