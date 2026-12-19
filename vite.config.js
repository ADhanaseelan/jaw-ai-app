import { execFileSync } from 'node:child_process';
import { defineConfig, loadEnv } from 'vite';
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

export default defineConfig(({command,mode})=>{
  if(command==='build'){
    const raw=loadEnv(mode,process.cwd(),'VITE_').VITE_API_URL||process.env.VITE_API_URL;
    let u;try{u=new URL(raw);}catch{}
    if(!u||u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw new Error('Set VITE_API_URL=https://your-server in .env.local before production build.');
  }
  return {
  plugins: [preact()],
  base: './',
  define: { __JAWAI_BUILD_REVISION__: JSON.stringify(buildRevision()) },
  };
});
