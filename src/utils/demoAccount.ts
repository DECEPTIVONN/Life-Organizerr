export const DEMO_ACCOUNT_SYNC_KEY = 'MBC-TESTE-DEMO01';

const isDemoUserPayload = (raw: string | null): boolean => {
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw);
    return (
      parsed?.provider === 'test' ||
      String(parsed?.syncKey || '').trim().toUpperCase() === DEMO_ACCOUNT_SYNC_KEY
    );
  } catch {
    return false;
  }
};

/**
 * Returns true only for the isolated Test/Demo account.
 * Placeholder/sample data must be limited to this account so new accounts start empty.
 */
export function isDemoAccount(): boolean {
  try {
    const localUser = localStorage.getItem('mbc_auth_user');
    if (localUser) return isDemoUserPayload(localUser);

    const sessionUser = sessionStorage.getItem('mbc_auth_user');
    if (sessionUser) return isDemoUserPayload(sessionUser);

    const syncKey = (localStorage.getItem('mbc_sync_key') || '').trim().toUpperCase();
    return syncKey === DEMO_ACCOUNT_SYNC_KEY;
  } catch {
    return false;
  }
}
