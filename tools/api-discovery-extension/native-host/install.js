#!/usr/bin/env node
'use strict';

/**
 * Registers the `com.stockmarket.api_discovery` native messaging host for Chrome/Chromium/Brave/Edge.
 * Usage:
 *   yarn api-discovery:install-host [--browser chrome|chromium|brave|edge] [--print] [--soft]
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const HOST_NAME = 'com.stockmarket.api_discovery';
const HERE = __dirname;

function extensionIdFromKey(b64Key) {
  const der = Buffer.from(b64Key, 'base64');
  const hex = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16))).join('');
}

function manifestDir(browser, platform = process.platform, home = os.homedir()) {
  const mac = {
    chrome: 'Google/Chrome',
    chromium: 'Chromium',
    brave: 'BraveSoftware/Brave-Browser',
    edge: 'Microsoft Edge',
  };
  const linux = {
    chrome: 'google-chrome',
    chromium: 'chromium',
    brave: 'BraveSoftware/Brave-Browser',
    edge: 'microsoft-edge',
  };
  if (!mac[browser]) throw new Error(`unknown browser: ${browser}`);
  if (platform === 'darwin') {
    return path.join(home, 'Library/Application Support', mac[browser], 'NativeMessagingHosts');
  }
  if (platform === 'linux') {
    return path.join(home, '.config', linux[browser], 'NativeMessagingHosts');
  }
  throw new Error(`unsupported platform: ${platform} (macOS/Linux only)`);
}

function buildHostManifest({ launcherPath, extensionId }) {
  return {
    name: HOST_NAME,
    description: 'Writes sanitized API & UI discovery captures into the stockmarket KB',
    path: launcherPath,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${extensionId}/`],
  };
}

function main() {
  const args = process.argv.slice(2);
  const soft = args.includes('--soft');
  const printOnly = args.includes('--print');
  const browser = args.includes('--browser') ? args[args.indexOf('--browser') + 1] : 'chrome';

  try {
    const extManifest = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'manifest.json'), 'utf8'));
    const extensionId = extensionIdFromKey(extManifest.key);

    const generatedDir = path.join(HERE, '.generated');
    const launcherPath = path.join(generatedDir, 'run-host.sh');
    const hostPath = path.join(HERE, 'host.js');
    const hostManifest = buildHostManifest({ launcherPath, extensionId });
    const targetDir = manifestDir(browser);
    const targetFile = path.join(targetDir, `${HOST_NAME}.json`);

    if (printOnly) {
      console.log(JSON.stringify({ targetFile, hostManifest }, null, 2));
      return;
    }

    fs.mkdirSync(generatedDir, { recursive: true });
    fs.writeFileSync(
      launcherPath,
      `#!/usr/bin/env bash\nexec "${process.execPath}" "${hostPath}" "$@"\n`,
      { mode: 0o755 }
    );

    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(targetFile, `${JSON.stringify(hostManifest, null, 2)}\n`, 'utf8');
    console.log(`Installed native host manifest: ${targetFile} (extensionId: ${extensionId})`);
  } catch (err) {
    if (soft) {
      console.warn(`api-discovery native host skipped (--soft): ${err.message}`);
      return;
    }
    console.error(`api-discovery native host install failed: ${err.message}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { extensionIdFromKey, manifestDir, buildHostManifest };
