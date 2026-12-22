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
  let policy;
  if (command === 'build') {
    const raw = process.env.VITE_API_URL || loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL;
    let url;
    try { url = new URL(raw); } catch {}
    const localDebug = mode === 'local-test' && url?.protocol === 'http:';
    if (!url || (!localDebug && url.protocol !== 'https:') || url.username ||
        url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('Set VITE_API_URL to your original user-app HTTPS backend origin in .env.local. For an explicit local HTTP debug build, use --mode local-test.');
    }
    const connect = url.origin + ' ' + url.origin.replace(/^http/, 'ws');
    policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self' " + connect + "; object-src 'none'; base-uri 'none'; form-action 'none';";
  }
  return {
    plugins: [preact(), ...(policy ? [{name:'factory-live-csp', transformIndexHtml() {
      return [{tag:'meta',attrs:{'http-equiv':'Content-Security-Policy',content:policy},injectTo:'head-prepend'}];
    }}] : [])], base: './',
    define: { __JAWAI_BUILD_REVISION__: JSON.stringify(buildRevision()) },
  };
});

