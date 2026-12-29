// Isolated Admin APK build. Preserves tracked User App configuration on all exits.
// The Admin application ID is intentionally distinct from the User App.
import { readFile, writeFile, rename, copyFile, mkdir, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { execSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const configPath = join(root, 'capacitor.config.json');
const gradlePath = join(root, 'android/app/build.gradle');
const stringsPath = join(root, 'android/app/src/main/res/values/strings.xml');
const files = [configPath, gradlePath, stringsPath];
const backup = new Map();
const run = cmd => {
  console.log('\n> ' + cmd);
  execSync(cmd, { cwd: root, stdio: 'inherit', env: process.env });
};
try {
  // Use the project's explicitly configured backend; do not allow a stale
  // machine/user environment variable to silently redirect the Admin APK.
  const envFile = await readFile(join(root, '.env.local'), 'utf8').catch(() => '');
  const envLine = envFile.split(/\r?\n/).find(line => /^\s*VITE_API_URL\s*=/.test(line));
  const fromFile = envLine?.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '') || '';
  if (!fromFile) throw Error('Set VITE_API_URL in .env.local before building the Admin APK.');
  const rawUrl = fromFile;
  let apiOrigin;
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' || u.username || u.password || u.pathname !== '/' || u.search || u.hash) throw Error('invalid origin');
    apiOrigin = u.origin;
  } catch {
    throw Error('VITE_API_URL must be an HTTPS origin without a path or query string.');
  }
  if (process.env.VITE_API_URL && process.env.VITE_API_URL.trim() !== apiOrigin) {
    console.warn('Overriding stale shell VITE_API_URL with the URL in .env.local.');
  }
  process.env.VITE_API_URL = apiOrigin;
  console.log('Admin API URL:', apiOrigin);
  for (const path of files) backup.set(path, await readFile(path));
  const config = JSON.parse(backup.get(configPath).toString());
  if (config.appId !== 'com.jawai.monitor') throw Error('Unexpected original package ID: refusing to modify the User App configuration.');
  config.appId = 'com.jawai.admin';
  config.appName = 'Jaw AI Admin';
  await writeFile(configPath, JSON.stringify(config, null, 2) + '\n');

  const gradle = backup.get(gradlePath).toString();
  if (!/applicationId\s+"com\.jawai\.monitor"/.test(gradle)) throw Error('Unexpected Gradle application ID.');
  await writeFile(gradlePath, gradle.replace(/applicationId\s+"com\.jawai\.monitor"/, 'applicationId "com.jawai.admin"'));

  const strings = backup.get(stringsPath).toString();
  await writeFile(stringsPath, strings
    .replace(/(<string name="app_name">)[^<]*(<\/string>)/, '$1Jaw AI Admin$2')
    .replace(/(<string name="title_activity_main">)[^<]*(<\/string>)/, '$1Jaw AI Admin$2')
    .replace(/(<string name="package_name">)[^<]*(<\/string>)/, '$1com.jawai.admin$2')
    .replace(/(<string name="custom_url_scheme">)[^<]*(<\/string>)/, '$1com.jawai.admin$2'));

  // The normal npm build is the User App. This explicit entry is the live Admin App.
  run('npx vite build --config vite.admin.config.js');
  await rename(join(root, 'dist/index-admin.html'), join(root, 'dist/index.html'));
  const assets=(await readFile(join(root, 'dist/index.html'),'utf8'));
  if (!assets.includes('Jaw AI Admin')) throw Error('Wrong build entry; refusing to package APK.');
  // Assert the actual compiled Admin assets point to the intended API server.
  // This catches stale VITE_API_URL values before producing an installable APK.
  const { readdir } = await import('node:fs/promises');
  const assetFiles = await readdir(join(root, 'dist/assets'));
  const scripts = assetFiles.filter(name => /^index-admin-.*\.js$/.test(name));
  if (scripts.length !== 1) throw Error('Expected exactly one compiled Admin JavaScript bundle.');
  const script = await readFile(join(root, 'dist/assets', scripts[0]), 'utf8');
  if (!script.includes(apiOrigin)) throw Error('Compiled Admin bundle does not contain expected API URL: ' + apiOrigin);
  if (!assets.includes(apiOrigin)) throw Error('Admin page CSP does not contain expected API URL: ' + apiOrigin);
  console.log('Verified compiled Admin API endpoint:', apiOrigin);
  run('npx cap sync android');

  const nativeConfig = JSON.parse(await readFile(join(root,'android/app/src/main/assets/capacitor.config.json'),'utf8'));
  if (nativeConfig.appId !== 'com.jawai.admin') throw Error('Capacitor synced the wrong application ID.');
  const builtGradle=await readFile(gradlePath,'utf8');
  if (!/applicationId\s+"com\.jawai\.admin"/.test(builtGradle)) throw Error('Gradle is not configured for Admin.');
  console.log('Verified live Admin entry and com.jawai.admin Android package.');
  const releaseBuild = process.env.JAWAI_SIGNED_RELEASE === '1';
  run(process.platform === 'win32' ? 'cd android && gradlew.bat ' + (releaseBuild ? 'assembleRelease' : 'assembleDebug') : 'cd android && ./gradlew ' + (releaseBuild ? 'assembleRelease' : 'assembleDebug'));

  const source = join(root, 'android/app/build/outputs/apk', releaseBuild ? 'release/app-release.apk' : 'debug/app-debug.apk');
  await stat(source);
  const folder = join(root, 'builds');
  await mkdir(folder, { recursive: true });
  const target=join(folder,releaseBuild ? 'JawAI-Admin.apk' : 'JawAI-Admin-debug.apk');
  await copyFile(source,target);
  console.log('\nAdmin APK built: ' + target);
  console.log('Application ID: com.jawai.admin (User App remains com.jawai.monitor).');
} catch (error) {
  console.error('\nAdmin APK build failed: '+error.message);
  process.exitCode=1;
} finally {
  for (const [path,content] of backup) {
    try { await writeFile(path,content); } catch (error) { console.error('CRITICAL: restore '+path+' manually: '+error.message);process.exitCode=1; }
  }
}
