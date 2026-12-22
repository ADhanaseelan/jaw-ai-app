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
    throw new Error('dist/index.html is missing. Build the admin demo first.');
  }
  const javascript = files.filter(file => file.endsWith('.js'));
  const content = (await Promise.all(javascript.map(file => readFile(file, 'utf8')))).join('\n');
  for (const label of ['Filter plants', 'All districts', 'All machine types', 'Machine reports', 'Production', 'Plant-wise', 'Machine-wise', 'Download PDF', 'Share PDF', 'Day-wise', 'Month-wise', 'View plant report', 'All reports', 'Combined machine runtime', 'Select by machine type', 'selection', 'selected', 'Create user', 'Create plant', 'No machines configured for this plant.', 'Assigned plant', 'Company name', 'Create machine', 'Submitted for approval', 'Approvals', 'Edit plant & machine', 'My profile', 'Company logo']) {
    if (!content.includes(label)) {
      throw new Error(`The web build is missing the expected Admin UI (${label}). Pull the latest demo branch and rebuild.`);
    }
  }
  for (const removed of ['Offline sample data · not factory readings', 'Current-day sample snapshot:', 'Production totals sum available machine readings, not net plant output.']) {
    if (content.includes(removed)) {
      throw new Error(`The web build still contains removed Reports copy: ${removed}`);
    }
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
  console.log(`Verified ${files.length} Android assets against dist, including Plants filters, machine production/runtime and Reports filters/export.`);
  console.log('The latest web UI is ready for a clean Android APK build.');
}

verify().catch(error => {
  console.error('Android UI verification failed:', error.message);
  process.exitCode = 1;
});

