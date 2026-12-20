import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const build = resolve(root, 'dist');
const android = resolve(root, 'android/app/src/main/assets/public');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function filesIn(folder) {
  const entries = await readdir(folder, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => {
    const file = resolve(folder, entry.name);
    return entry.isDirectory() ? filesIn(file) : file;
  }));
  return nested.flat();
}

async function verify() {
  const files = await filesIn(build);
  if (!files.some(file => relative(build, file) === 'index.html')) {
    throw new Error('dist/index.html is missing. Build the live app first.');
  }
  const javascript = files.filter(file => file.endsWith('.js'));
  const content = (await Promise.all(javascript.map(file => readFile(file, 'utf8')))).join('\n');
  for (const label of ['Toggle plant filters', 'Filter plants', 'All districts', 'All machine types', 'GPS map', 'My GPS', 'Save / edit plant location', 'tile.openstreetmap.org', 'Address or shared location link', 'Pick on map', 'nominatim.openstreetmap.org', 'Report filters', 'Report filter mode', 'Plant-wise', 'Machine-wise', 'Machine report filter', 'Download PDF', 'Share PDF']) {
    if (!content.includes(label)) {
      throw new Error(`The web build is missing the Plants filter, GPS map or Reports UI (${label}). Pull the latest live branch and rebuild.`);
    }
  }
  for(const forbidden of ['DEMO SNAPSHOT','jawai-admin-demo-staff-v1','demo123','Temporary demo readings','tempDemoData']){
    if(content.includes(forbidden))throw new Error('Demo runtime content found: '+forbidden);
  }
  for(const required of ['/api/auth/login','/api/reports','/ws/app','/ws/camera/','/api/admin/plants','MACHINE_INGEST_KEY']){
    if(!content.includes(required))throw new Error('Missing live integration: '+required);
  }
  for (const file of files) {
    const name = relative(build, file);
    const copied = resolve(android, name);
    let bytes;
    try { bytes = await readFile(copied); }
    catch { throw new Error(`Android asset missing: ${name}. Run npm run sync again.`); }
    if (digest(await readFile(file)) !== digest(bytes)) {
      throw new Error(`Stale Android asset: ${name}. Run npm run sync again.`);
    }
  }
  const manifest = await readFile(resolve(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  for (const permission of ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION']) {
    if (!manifest.includes('android.permission.' + permission)) throw new Error(`Android GPS permission missing: ${permission}`);
  }
  console.log(`Verified ${files.length} Android assets against dist, including Plants filters, GPS map and Reports filters/export.`);
  console.log('The latest web UI is ready for a clean Android APK build.');
}

verify().catch(error => {
  console.error('Android UI verification failed:', error.message);
  process.exitCode = 1;
});
