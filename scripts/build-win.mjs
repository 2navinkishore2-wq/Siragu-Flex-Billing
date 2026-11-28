// Runs electron-builder for Windows with a defined GH_OWNER.
// electron-builder.yml uses ${env.GH_OWNER}; this wrapper supplies a default so
// local builds work before the GitHub repository owner is known.
//
//   node scripts/build-win.mjs            -> build only (no publish)
//   node scripts/build-win.mjs --publish  -> build and publish with GH_TOKEN
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const owner = (process.env.GH_OWNER || 'your-github-account').trim();

/**
 * Bake the Desktop OAuth client into the packaged app. The renderer never sees
 * the secret: it stays in the Electron main process and only the ID token is
 * handed back after the system-browser PKCE flow.
 */
function writeGoogleConfig() {
  let fileEnv = {};
  try {
    for (const line of fs.readFileSync(path.join(process.cwd(), '.env'), 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/);
      if (match) fileEnv[match[1]] = match[2].trim();
    }
  } catch {
    fileEnv = {};
  }
  const clientId = process.env.VITE_GOOGLE_DESKTOP_CLIENT_ID || fileEnv.VITE_GOOGLE_DESKTOP_CLIENT_ID || '';
  const clientSecret =
    process.env.VITE_GOOGLE_DESKTOP_CLIENT_SECRET || fileEnv.VITE_GOOGLE_DESKTOP_CLIENT_SECRET || '';
  const target = path.join(process.cwd(), 'electron', 'google-oauth.json');
  if (!clientId) {
    try {
      fs.unlinkSync(target);
    } catch {
      /* nothing to remove */
    }
    console.warn('No VITE_GOOGLE_DESKTOP_CLIENT_ID in .env — Windows Google sign-in will report missing setup.');
    return;
  }
  fs.writeFileSync(target, JSON.stringify({ clientId, clientSecret }, null, 2));
  console.log('Desktop OAuth client baked into the installer (secret stays in the main process).');
}

writeGoogleConfig();
const publish = process.argv.includes('--publish');

if (publish && !process.env.GH_TOKEN) {
  console.error('GH_TOKEN is required to publish a release.');
  process.exit(1);
}

const args = ['electron-builder', '--win', 'nsis', '--publish', publish ? 'always' : 'never'];
const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';

console.log(`Building Windows installer (update owner: ${owner})`);
const result = spawnSync(command, args, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, GH_OWNER: owner },
});

if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
