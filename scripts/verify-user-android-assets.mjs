import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const build = resolve(root, 'dist');
const android = resolve(root, 'android/app/src/main/assets/public');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function filesIn(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => {
    const path = resolve(folder, entry.name);
    return entry.isDirectory() ? filesIn(path) : path;
  }))).flat();
}

async function verify() {
  const files = await filesIn(build);
  const javascript = (await Promise.all(files.filter(p => p.endsWith('.js')).map(p => readFile(p, 'utf8')))).join('\n');
  for (const required of ['Runtime', 'Downtime', 'Production Today', 'Analytics & OEE',
    '/api/auth/login', '/api/cloud/latest', '/ws/app', '/api/cloud/reports', 'FactoryLive', 'factorylive-logo.webp', 'Nithil Innovations', 'logo-light.png', 'Remember me for 20 days', '/api/auth/session', '/api/auth/logout', 'SecureSession', '/ws/camera/live', 'LIVE VIDEO', 'Live stream unavailable', 'JPEG PREVIEW', 'Recent alerts', 'Show more', 'Alert data unavailable']) {
    if (!javascript.includes(required)) throw Error('User App build is missing: ' + required);
  }
  for (const forbidden of ['Toggle plant filters', 'Save / edit plant location', '/api/admin/plants', 'Camera lens dusty', 'Crusher started without feed']) {
    if (javascript.includes(forbidden)) throw Error('Unexpected admin runtime: ' + forbidden);
  }
  const config = JSON.parse(await readFile(resolve(root, 'capacitor.config.json'), 'utf8'));
  const nativeConfig = JSON.parse(await readFile(resolve(root, 'android/app/src/main/assets/capacitor.config.json'), 'utf8'));
  const gradle = await readFile(resolve(root, 'android/app/build.gradle'), 'utf8');
  if (config.appId !== 'com.jawai.monitor' || nativeConfig.appId !== config.appId || !/applicationId\s+["']com\.jawai\.monitor["']/.test(gradle)) {
    throw Error('Wrong Android application ID: expected com.jawai.monitor');
  }
  if (config.appName !== 'Factory Live' || nativeConfig.appName !== config.appName) throw Error('Wrong app name');
  for (const brandAsset of ['factorylive-logo.webp', 'factorylive-icon.png']) {
    if (!files.some(p => relative(build,p) === brandAsset)) throw Error('Missing brand asset: ' + brandAsset);
  }
  if (!files.some(p => relative(build, p) === 'index.html')) throw Error('Missing dist/index.html');
  for (const path of files) {
    const dest = resolve(android, relative(build, path));
    if (digest(await readFile(path)) !== digest(await readFile(dest))) throw Error('Stale Android asset: ' + relative(build, path));
  }
  console.log(`Verified ${files.length} Android assets, original User App dashboard, authenticated cloud API and application ID.`);
}
verify().catch(error => { console.error(error.message); process.exitCode = 1; });
