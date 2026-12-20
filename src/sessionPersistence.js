import { Capacitor, registerPlugin } from '@capacitor/core';
import { createSessionStore, SESSION_KEY } from './sessionStore.js';

const SecureSession = registerPlugin('SecureSession');
export function makeSessionPersistence(origin) {
  let legacy = null;
  try { legacy = globalThis.localStorage ?? null; } catch { /* storage unavailable */ }
  const adapter = Capacitor.getPlatform() === 'android' ? {
    read: async () => (await SecureSession.read()).value ?? null,
    write: async value => { await SecureSession.write({value}); },
    clear: async () => { await SecureSession.clear(); }
  } : {
    read: async () => legacy?.getItem(SESSION_KEY) ?? null,
    write: async value => {
      if (!legacy) throw Error('Device storage is unavailable.');
      legacy.setItem(SESSION_KEY, value);
      if (legacy.getItem(SESSION_KEY) !== value) throw Error('Could not save the session.');
    },
    clear: async () => { legacy?.removeItem(SESSION_KEY); }
  };
  return createSessionStore(origin, adapter, legacy);
}
