import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

function buildRevision() {
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
      cwd: import.meta.dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'unversioned';
  }
}

export default defineConfig({
  plugins: [preact()],
  base: './',
  define: { __JAWAI_BUILD_REVISION__: JSON.stringify(buildRevision()) },
});
