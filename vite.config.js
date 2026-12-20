import { execFileSync } from 'node:child_process';
import { defineConfig, loadEnv } from 'vite';
import preact from '@preact/preset-vite';

function buildRevision() {
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
      cwd: import.meta.dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch { return 'unversioned'; }
}

export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const raw = process.env.VITE_API_URL || loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL;
    let url;
    try { url = new URL(raw); } catch {}
    const localDebug = mode === 'local-test' && url?.protocol === 'http:';
    if (!url || (!localDebug && url.protocol !== 'https:') || url.username ||
        url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('Set VITE_API_URL to your original user-app HTTPS backend origin in .env.local. For an explicit local HTTP debug build, use --mode local-test.');
    }
  }
  return {
    plugins: [preact()], base: './',
    define: { __JAWAI_BUILD_REVISION__: JSON.stringify(buildRevision()) },
  };
});
