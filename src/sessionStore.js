// Only a fixed-lifetime server-issued token is persisted, never a password.
export const SESSION_KEY = 'factorylive-remembered-session-v2';
export const SESSION_MS = 20 * 24 * 60 * 60 * 1000;
const LEGACY_KEYS = ['token', 'jawai-token-origin', 'user', 'factorylive-remembered-session-v1'];

export function sessionClaims(token, now = Date.now()) {
  try {
    if (typeof token !== 'string' || token.length > 4096) return null;
    const [raw, signature, ...rest] = token.split('.');
    if (!raw || !signature || rest.length) return null;
    const b64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const data = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')));
    const issuedAt = data.iat * 1000, expiresAt = data.e * 1000;
    if (!Number.isInteger(data.iat) || !Number.isInteger(data.e) || expiresAt - issuedAt !== SESSION_MS ||
        typeof data.sid !== 'string' || data.sid.length !== 43 || typeof data.u !== 'string' ||
        issuedAt > now + 60000 || expiresAt <= now) return null;
    return {issuedAt, expiresAt, user:data.u};
  } catch { return null; }
}

export function validSession(record, origin, now = Date.now()) {
  if (!record || !origin || record.origin !== origin || typeof record.user !== 'string' ||
      !record.user.trim()) return false;
  const claims = sessionClaims(record.token, now);
  return Boolean(claims && claims.user === record.user && record.expiresAt === claims.expiresAt);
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
      clearLegacy(); // Old long-lived/unenforced sessions require a fresh login.
      const raw = await adapter.read();
      let record = null;
      try { record = raw ? JSON.parse(raw) : null; } catch { /* discard */ }
      if (!validSession(record, origin)) {
        if (raw != null) await adapter.clear();
        return null;
      }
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
