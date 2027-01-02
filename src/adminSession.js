// Isolated Admin App session lifetime. Never imported by the User App entry.
export const ADMIN_SESSION_MS = 10 * 60 * 60 * 1000;

export function validAdminSession(record, origin, now = Date.now()) {
  if (!record || typeof record !== 'object' || !origin || record.origin !== origin ||
      typeof record.token !== 'string' || record.token.length < 16 || record.token.length > 4096 ||
      typeof record.username !== 'string' || !record.username ||
      !['admin', 'operator'].includes(record.role) ||
      !Number.isSafeInteger(record.issuedAt) || !Number.isSafeInteger(record.expiresAt) ||
      record.expiresAt - record.issuedAt !== ADMIN_SESSION_MS ||
      record.issuedAt > now + 60000 || record.expiresAt <= now) return false;
  return true;
}

export function adminSessionRecord(origin, token, account, now = Date.now()) {
  const record = {origin,token,username:account.username,role:account.role,
    plant_id:account.plant_id ?? null,issuedAt:now,expiresAt:now+ADMIN_SESSION_MS};
  if (!validAdminSession(record,origin,now)) throw Error('Invalid Admin App session.');
  return record;
}

// Browser uses tab-scoped sessionStorage. Android uses its own app-private
// Android Keystore backed SecureSession plugin (distinct com.jawai.admin UID).
export async function adminSessionStorage() {
  const {Capacitor, registerPlugin} = await import('@capacitor/core');
  if (Capacitor.getPlatform() === 'android') {
    const secure = registerPlugin('SecureSession');
    return {
      read: async () => (await secure.read()).value ?? null,
      write: async value => { await secure.write({value}); },
      clear: async () => { await secure.clear(); }
    };
  }
  return {
    read: async () => sessionStorage.getItem('jaw-admin-session-v1'),
    write: async value => sessionStorage.setItem('jaw-admin-session-v1', value),
    clear: async () => sessionStorage.removeItem('jaw-admin-session-v1')
  };
}
