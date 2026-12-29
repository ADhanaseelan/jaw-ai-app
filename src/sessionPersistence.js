import { Capacitor, registerPlugin } from '@capacitor/core';
import { createSessionStore, SESSION_KEY } from './sessionStore.js';

const SecureSession = registerPlugin('SecureSession');
export function makeSessionPersistence(origin) {
  let legacy = null, browserSession = null;
  try { legacy = globalThis.localStorage ?? null; } catch { /* storage unavailable */ }
  try { browserSession = globalThis.sessionStorage ?? null; } catch { /* storage unavailable */ }
  const adapter = Capacitor.getPlatform() === 'android' ? {
    read: async () => (await SecureSession.read()).value ?? null,
    write: async value => { await SecureSession.write({value}); },
    clear: async () => { await SecureSession.clear(); }
  } : {
    read: async () => browserSession?.getItem(SESSION_KEY) ?? null,
    write: async value => {
      if (!browserSession) throw Error('Device storage is unavailable.');
      browserSession.setItem(SESSION_KEY, value);
      if (browserSession.getItem(SESSION_KEY) !== value) throw Error('Could not save the session.');
    },
    clear: async () => { browserSession?.removeItem(SESSION_KEY); }
  };
  return createSessionStore(origin, adapter, legacy);
}

