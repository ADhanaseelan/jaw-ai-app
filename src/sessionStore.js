// Persist only the server-issued bearer, never a password. One record keeps
// username, role, backend origin and token together across cold starts.
export const SESSION_KEY = 'factorylive-remembered-session-v1';
const LEGACY_KEYS = ['token', 'jawai-token-origin', 'user'];

function tokenExpiry(token) {
  // Original FastAPI token: base64url JSON payload + HMAC. The expiry is
  // only used to discard expired records; the server still authenticates it.
  try {
    const payload = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    const data = JSON.parse(atob(payload));
    return typeof data.e === 'number' && Number.isFinite(data.e) ? data.e * 1000 : null;
  } catch { return null; } // Opaque tokens must be validated by the server.
}

export function validSession(record, origin, now = Date.now()) {
  if (!record || !origin || record.origin !== origin ||
      typeof record.user !== 'string' || !record.user.trim() ||
      typeof record.token !== 'string' || !record.token.trim()) return false;
  const expires = tokenExpiry(record.token);
  return expires === null || expires > now;
}

export function createSessionStore(origin, adapter, legacy) {
  let pending = Promise.resolve();
  const serialize = work => {
    const result = pending.then(work);
    pending = result.catch(() => {});
    return result;
  };
  const clearLegacy = () => {
    for (const key of LEGACY_KEYS) {
      try { legacy?.removeItem(key); } catch { /* unavailable legacy storage */ }
    }
  };
  return {
    restore: () => serialize(async () => {
      const raw = await adapter.read();
      let record = null;
      if (raw != null) {
        try { record = JSON.parse(raw); } catch { /* discard malformed record */ }
      } else {
        // Existing installs used three LocalStorage keys. Migrate once,
        // including to the Android encrypted store, without asking to sign in.
        try {
          record = {origin: legacy?.getItem('jawai-token-origin'),
            token: legacy?.getItem('token'), user: legacy?.getItem('user'), role: null};
        } catch { /* storage unavailable */ }
      }
      if (!validSession(record, origin)) {
        clearLegacy();
        if (raw != null) await adapter.clear();
        return null;
      }
      if (raw == null) await adapter.write(JSON.stringify(record));
      clearLegacy();
      return record;
    }),
    save: record => serialize(async () => {
      if (!validSession(record, origin)) throw Error('The sign-in session is invalid or expired.');
      clearLegacy();
      await adapter.write(JSON.stringify(record));
    }),
    clear: () => serialize(async () => {
      clearLegacy();
      await adapter.clear();
    })
  };
}
