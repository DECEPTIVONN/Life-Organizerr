import {
  loadFromSupabase,
  loadFromSupabaseDetailed,
  saveToSupabase,
  saveToSupabaseDetailed,
  getSupabaseClient,
  isSupabaseConfigured
} from './supabase';
import {
  hasMeaningfulData,
  scoreSyncData,
  isBetterSyncCandidate,
  mergeSyncPayloads
} from './syncData';
import { loadOfflineSnapshot } from './indexedDbQueue';
import {
  sanitizeInput,
  isSqlInjectionPattern,
  checkLoginLockout,
  recordFailedLoginAttempt,
  resetFailedLoginAttempts
} from '../utils/security';

export interface AuthUser {
  email: string;
  username: string;
  name: string;
  syncKey: string;
  photo?: string;
  provider: 'email' | 'google' | 'qr' | 'test';
  isSyntheticProfile?: boolean;
}

/**
 * Evaluates candidate sync keys using the shared richness score and updated_at tie-breaker.
 * Keeps `preferredKey` first so exact ties preserve the user's chosen key.
 */
async function pickBestSyncKey(
  candidates: Iterable<string>,
  preferredKey: string
): Promise<{ key: string; score: number; updatedAt?: string; data?: any }> {
  const cleanPreferred = String(preferredKey || '').trim().toUpperCase();
  const ordered = Array.from(
    new Set([
      ...(cleanPreferred ? [cleanPreferred] : []),
      ...Array.from(candidates).map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
    ])
  );

  let bestKey = cleanPreferred || ordered[0] || '';
  let bestScore = -1;
  let bestUpdatedAt: string | undefined;
  let bestData: any;

  for (const key of ordered) {
    try {
      const rec = await loadFromSupabase(key);
      if (rec?.data) {
        const sc = scoreSyncData(rec.data);
        if (isBetterSyncCandidate(sc, rec.updated_at, bestScore, bestUpdatedAt)) {
          bestScore = sc;
          bestKey = key;
          bestUpdatedAt = rec.updated_at;
          bestData = rec.data;
        }
      }
    } catch (e) {}
  }

  return { key: bestKey, score: bestScore, updatedAt: bestUpdatedAt, data: bestData };
}

export interface QrLoginSession {
  sessionId: string;
  pinCode: string;
  status: 'pending' | 'authorized' | 'expired' | 'rejected';
  createdAt: number;
  expiresAt: number;
  user?: AuthUser;
  authorizedAt?: string;
}

async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

function cleanString(str: string): string {
  return str.trim().toLowerCase();
}

/**
 * Dual persistence helper: Saves to both Supabase and LocalStorage
 */
export async function saveAuthRecord(key: string, payload: any): Promise<boolean> {
  // 1. Always persist to localStorage for instant local access and offline reliability
  try {
    localStorage.setItem(`mbc_auth:${key}`, JSON.stringify({ data: payload, updated_at: new Date().toISOString() }));
    
    // Maintain secondary fast-lookup dictionary for accounts
    if (key.startsWith('auth_account:')) {
      const emailKey = key.replace('auth_account:', '').toLowerCase().trim();
      const registryRaw = localStorage.getItem('mbc_registered_accounts_dict') || '{}';
      const dict = JSON.parse(registryRaw);
      dict[emailKey] = payload;
      localStorage.setItem('mbc_registered_accounts_dict', JSON.stringify(dict));
    }

    if (key.startsWith('auth_username:')) {
      const userKey = key.replace('auth_username:', '').toLowerCase().trim();
      const userDictRaw = localStorage.getItem('mbc_registered_usernames_dict') || '{}';
      const dict = JSON.parse(userDictRaw);
      dict[userKey] = payload;
      localStorage.setItem('mbc_registered_usernames_dict', JSON.stringify(dict));
    }
  } catch (err) {
    console.warn('LocalStorage auth save warning:', err);
  }

  // 2. Persist to Supabase if available
  const supaSuccess = await saveToSupabase(key, payload);

  // 3. Maintain a sync-key -> account lookup so login by sync key can restore the existing account
  try {
    if (key.startsWith('auth_account:') && payload && payload.syncKey) {
      const syncLookupKey = `auth_sync:${String(payload.syncKey).trim().toUpperCase()}`;
      const lookupPayload = { email: payload.email };
      try { localStorage.setItem(`mbc_auth:${syncLookupKey}`, JSON.stringify({ data: lookupPayload, updated_at: new Date().toISOString() })); } catch (e) {}
      await saveToSupabase(syncLookupKey, lookupPayload);
    }
  } catch (e) {}

  return supaSuccess || true; // Returns true because local save succeeded
}

/**
 * Dual persistence helper: Loads from Supabase or LocalStorage fallback
 */
export async function loadAuthRecord(key: string): Promise<any | null> {
  // 1. Try Supabase
  const supaRecord = await loadFromSupabase(key);
  if (supaRecord && supaRecord.data) {
    try {
      localStorage.setItem(`mbc_auth:${key}`, JSON.stringify({ data: supaRecord.data, updated_at: supaRecord.updated_at }));
    } catch (e) {}
    return supaRecord.data;
  }

  // 2. LocalStorage direct key
  try {
    const localItem = localStorage.getItem(`mbc_auth:${key}`);
    if (localItem) {
      const parsed = JSON.parse(localItem);
      if (parsed && parsed.data) return parsed.data;
    }
  } catch (e) {}

  // 3. LocalStorage registry dictionary fallback
  if (key.startsWith('auth_account:')) {
    try {
      const emailKey = key.replace('auth_account:', '').toLowerCase().trim();
      const registryRaw = localStorage.getItem('mbc_registered_accounts_dict');
      if (registryRaw) {
        const dict = JSON.parse(registryRaw);
        if (dict && dict[emailKey]) return dict[emailKey];
      }
    } catch (e) {}
  }

  if (key.startsWith('auth_username:')) {
    try {
      const userKey = key.replace('auth_username:', '').toLowerCase().trim();
      const userDictRaw = localStorage.getItem('mbc_registered_usernames_dict');
      if (userDictRaw) {
        const dict = JSON.parse(userDictRaw);
        if (dict && dict[userKey]) return dict[userKey];
      }
    } catch (e) {}
  }

  return null;
}

/**
 * Checks if a username is already registered.
 */
export async function isUsernameAvailable(username: string): Promise<boolean> {
  const cleanUser = cleanString(username).replace(/^@/, '');
  if (!cleanUser) return false;

  const key = `auth_username:${cleanUser}`;
  const record = await loadAuthRecord(key);
  return !record || !record.email;
}

/**
 * Registers a new user with username, email, and password.
 */
export async function registerWithEmail(
  username: string,
  email: string,
  pass: string,
  name?: string
): Promise<{ ok: boolean; user?: AuthUser; message?: string }> {
  if (isSqlInjectionPattern(username) || isSqlInjectionPattern(email) || (name && isSqlInjectionPattern(name))) {
    return { ok: false, message: 'Caracteres ou padrão de texto inválido detectado.' };
  }

  const cleanEmail = cleanString(sanitizeInput(email));
  const rawUsername = sanitizeInput(username).trim().replace(/^@/, '');
  const cleanUser = cleanString(rawUsername).replace(/[^a-z0-9_.]/g, '');

  if (!cleanUser || cleanUser.length < 3) {
    return { ok: false, message: 'O nome de usuário deve conter pelo menos 3 caracteres válidos (letras, números, pontos ou _).' };
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, message: 'Por favor, insira um e-mail válido.' };
  }
  if (!pass || pass.length < 6) {
    return { ok: false, message: 'A senha deve ter pelo menos 6 caracteres.' };
  }

  // 1. Check if username is taken
  const available = await isUsernameAvailable(cleanUser);
  if (!available) {
    return { ok: false, message: 'Este nome de usuário já está em uso. Por favor, escolha outro.' };
  }

  // 2. Check if email is already registered
  const emailRecordKey = `auth_account:${cleanEmail}`;
  const existingEmailAcc = await loadAuthRecord(emailRecordKey);
  if (existingEmailAcc && existingEmailAcc.email) {
    return { ok: false, message: 'Este e-mail já possui uma conta. Faça login para continuar.' };
  }

  // 3. Generate unique syncKey bound to this user
  const passwordHash = await hashPassword(pass.trim());
  const syncKey = `MBC-${cleanUser.toUpperCase()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  const displayName = name || rawUsername;

  const userRecord = {
    email: cleanEmail,
    username: cleanUser,
    name: displayName,
    passwordHash,
    syncKey,
    provider: 'email',
    createdAt: new Date().toISOString()
  };

  // 4. Save to both Supabase & LocalStorage
  await saveAuthRecord(emailRecordKey, userRecord);
  await saveAuthRecord(`auth_username:${cleanUser}`, { email: cleanEmail });

  const authUser: AuthUser = {
    email: cleanEmail,
    username: cleanUser,
    name: displayName,
    syncKey,
    provider: 'email'
  };

  return { ok: true, user: authUser };
}

/**
 * Logs in with email or username or sync key and password.
 */
export async function loginWithEmailOrUsername(
  identifier: string,
  pass: string
): Promise<{ ok: boolean; user?: AuthUser; message?: string }> {
  // 1. Check for active Brute-Force lockout
  const lockout = checkLoginLockout();
  if (lockout.locked) {
    return {
      ok: false,
      message: `Conta temporariamente bloqueada por segurança devido a múltiplas tentativas falhas. Tente novamente em ${lockout.remainingSeconds} segundos.`
    };
  }

  // 2. Validate input and check for SQL Injection vectors
  if (isSqlInjectionPattern(identifier)) {
    recordFailedLoginAttempt();
    return { ok: false, message: 'Caracteres ou padrão de texto inválido detectado.' };
  }

  const cleanId = cleanString(identifier).replace(/^@/, '');
  if (!cleanId || !pass) {
    return { ok: false, message: 'Preencha o e-mail/usuário e a senha.' };
  }

  let targetEmail = cleanId;

  // Check if identifier is a Sync Key (MBC-...)
  if (cleanId.toUpperCase().startsWith('MBC-')) {
    const cleanSync = cleanId.toUpperCase();
    try {
      const registryRaw = localStorage.getItem('mbc_registered_accounts_dict') || '{}';
      const dict = JSON.parse(registryRaw);
      const foundBySync = Object.values(dict).find((acc: any) => String(acc?.syncKey || '').toUpperCase() === cleanSync) as any;
      if (foundBySync?.email) {
        targetEmail = foundBySync.email;
      }
    } catch (e) {}

    // Cloud lookup via auth_sync:<KEY>
    if (!targetEmail.includes('@')) {
      try {
        const lookup = await loadAuthRecord(`auth_sync:${cleanSync}`);
        if (lookup?.email) {
          targetEmail = lookup.email;
        }
      } catch (e) {}
    }

    // Cloud scan fallback across auth_account:* records
    if (!targetEmail.includes('@')) {
      try {
        const client = getSupabaseClient();
        if (client) {
          const { data } = await client
            .from('user_sync')
            .select('data')
            .filter('sync_key', 'like', 'auth_account:%')
            .limit(1000);
          if (Array.isArray(data)) {
            const found = data.find((row: any) => String(row?.data?.syncKey || '').trim().toUpperCase() === cleanSync);
            if (found?.data?.email) {
              targetEmail = found.data.email;
            }
          }
        }
      } catch (e) {}
    }
  }

  // If identifier is not an email, try resolving username -> email
  if (!targetEmail.includes('@')) {
    const userMapKey = `auth_username:${cleanId}`;
    const userMap = await loadAuthRecord(userMapKey);
    if (userMap && userMap.email) {
      targetEmail = userMap.email;
    } else {
      // Direct search in accounts dictionary for username
      const registryRaw = localStorage.getItem('mbc_registered_accounts_dict') || '{}';
      const dict = JSON.parse(registryRaw);
      const foundAcc = Object.values(dict).find((acc: any) => acc.username?.toLowerCase() === cleanId) as any;
      if (foundAcc && foundAcc.email) {
        targetEmail = foundAcc.email;
      }
    }
  }

  // Load account by email
  let accRecord = await loadAuthRecord(`auth_account:${targetEmail}`);

  // Fallback: check if matches local user profile
  if (!accRecord) {
    const localUserEmail = localStorage.getItem('mbc_userEmail')?.toLowerCase().trim();
    const localUserHandle = localStorage.getItem('mbc_userHandle')?.replace(/^@/, '').toLowerCase().trim();
    if (localUserEmail === targetEmail || localUserHandle === cleanId) {
      const inputHash = await hashPassword(pass.trim());
      accRecord = {
        email: localUserEmail || targetEmail,
        username: localUserHandle || cleanId || 'usuario',
        name: localStorage.getItem('mbc_userName') || 'Usuário',
        passwordHash: inputHash,
        syncKey: localStorage.getItem('mbc_sync_key') || `MBC-${cleanId.toUpperCase()}-LOCAL`,
        provider: 'email'
      };
      await saveAuthRecord(`auth_account:${accRecord.email}`, accRecord);
      await saveAuthRecord(`auth_username:${accRecord.username}`, { email: accRecord.email });
    }
  }

  if (!accRecord) {
    recordFailedLoginAttempt();
    if (!isSupabaseConfigured()) {
      return {
        ok: false,
        message: 'Conta não encontrada localmente e o Supabase não está configurado neste dispositivo. Configure a nuvem em Configurações > Sincronização ou use sua chave diretamente.'
      };
    }
    return { ok: false, message: 'Conta não encontrada. Verifique os dados ou recupere a senha.' };
  }

  const inputHash = await hashPassword(pass.trim());

  // Auto-set password hash if missing on account record (e.g., initial local creation)
  if (!accRecord.passwordHash) {
    accRecord.passwordHash = inputHash;
    await saveAuthRecord(`auth_account:${targetEmail}`, accRecord);
  } else if (accRecord.passwordHash !== inputHash) {
    const failInfo = recordFailedLoginAttempt();
    if (failInfo.locked) {
      return {
        ok: false,
        message: 'Senha incorreta. Limite de tentativas excedido! Conta temporariamente bloqueada por 2 minutos por segurança.'
      };
    }
    return { ok: false, message: `Senha incorreta. Restam ${failInfo.remainingAttempts} tentativas antes do bloqueio temporário.` };
  }

  // Successful login: reset failed login attempts counter
  resetFailedLoginAttempts();

  // Resolve the sync key that actually holds this user's data (self-heal corrupted records).
  let resolvedSyncKey = String(accRecord.syncKey || '').trim().toUpperCase();
  const emailLc = String(accRecord.email || '').toLowerCase().trim();
  const candSet = new Set<string>();
  if (resolvedSyncKey) candSet.add(resolvedSyncKey);
  try {
    const client = getSupabaseClient();
    if (client) {
      const { data } = await client.from('user_sync').select('sync_key, data').filter('sync_key', 'like', 'auth_sync:%').limit(1000);
      if (Array.isArray(data)) {
        for (const row of data) {
          if (String(row?.data?.email || '').toLowerCase().trim() === emailLc) {
            const k = String(row.sync_key || '').replace(/^auth_sync:/i, '').trim().toUpperCase();
            if (k) candSet.add(k);
          }
        }
      }
      const { data: d2 } = await client.from('user_sync').select('data').filter('sync_key', 'like', 'auth_account:%').limit(1000);
      if (Array.isArray(d2)) {
        for (const row of d2) {
          if (String(row?.data?.email || '').toLowerCase().trim() === emailLc && row?.data?.syncKey) {
            candSet.add(String(row.data.syncKey).trim().toUpperCase());
          }
        }
      }
    }
  } catch (e) {}
  // Score candidates using shared richness + recency tie-breaker
  const best = await pickBestSyncKey(candSet, resolvedSyncKey);
  if (best.key && best.score >= 0 && best.key !== resolvedSyncKey) {
    resolvedSyncKey = best.key;
    try {
      accRecord.syncKey = resolvedSyncKey;
      await saveAuthRecord(`auth_account:${accRecord.email}`, accRecord);
      await saveAuthRecord(`auth_sync:${resolvedSyncKey}`, { email: accRecord.email });
    } catch (e) {}
  }

  const authUser: AuthUser = {
    email: accRecord.email,
    username: accRecord.username || accRecord.email.split('@')[0],
    name: accRecord.name || accRecord.username,
    syncKey: resolvedSyncKey || accRecord.syncKey,
    photo: accRecord.photo,
    provider: 'email'
  };

  return { ok: true, user: authUser };
}

/**
 * Handles login / signup with Google Account
 */
export async function loginWithGoogleProfile(
  profile: { email: string; name?: string; picture?: string },
  existingSyncKeyOrUser?: string
): Promise<{ ok: boolean; user?: AuthUser; message?: string }> {
  if (!profile || !profile.email) {
    return { ok: false, message: 'Perfil do Google inválido.' };
  }

  const cleanEmail = cleanString(profile.email);
  const emailRecordKey = `auth_account:${cleanEmail}`;
  const existingAcc = await loadAuthRecord(emailRecordKey);

  let syncKey: string = '';
  let username: string = '';

  const rawKeyOrUser = existingSyncKeyOrUser ? cleanString(existingSyncKeyOrUser).replace(/^@/, '') : '';

  if (rawKeyOrUser) {
    if (rawKeyOrUser.toUpperCase() === 'USUARIO_UNICO') {
      syncKey = 'USUARIO_UNICO';
      username = cleanEmail.split('@')[0].replace(/[^a-z0-9_]/g, '');
    } else if (rawKeyOrUser.toUpperCase().startsWith('MBC-')) {
      syncKey = rawKeyOrUser.toUpperCase();
      username = cleanEmail.split('@')[0].replace(/[^a-z0-9_]/g, '');
    } else {
      const userMapKey = `auth_username:${rawKeyOrUser}`;
      const userMap = await loadAuthRecord(userMapKey);
      if (userMap && userMap.email) {
        const linkedAcc = await loadAuthRecord(`auth_account:${userMap.email}`);
        if (linkedAcc && linkedAcc.syncKey) {
          syncKey = linkedAcc.syncKey;
          username = linkedAcc.username || rawKeyOrUser;
        }
      }
    }
  }

  // If a key was provided but holds no meaningful data, discard it so the
  // candidate search below can find a key that actually has the user's data.
  if (syncKey && syncKey.toUpperCase().startsWith('MBC-')) {
    try {
      const rec = await loadFromSupabase(syncKey);
      if (!rec?.data || !hasMeaningfulData(rec.data)) {
        syncKey = '';
        username = '';
      }
    } catch (e) {
      syncKey = '';
      username = '';
    }
  }

  // Collect candidate sync keys bound to this email (existing account, cloud, local).
  const candidates = new Set<string>();
  if (existingAcc && existingAcc.syncKey) candidates.add(String(existingAcc.syncKey).trim().toUpperCase());
  try {
    const localKey = localStorage.getItem('mbc_sync_key');
    if (localKey && localKey.trim()) candidates.add(localKey.trim().toUpperCase());
  } catch (e) {}

  if (!syncKey) {
    try {
      const client = getSupabaseClient();
      if (client) {
        const { data } = await client
          .from('user_sync')
          .select('sync_key, data')
          .filter('sync_key', 'like', 'auth_sync:%')
          .limit(1000);
        if (Array.isArray(data)) {
          for (const row of data) {
            if (String(row?.data?.email || '').toLowerCase().trim() === cleanEmail) {
              const k = String(row.sync_key || '').replace(/^auth_sync:/i, '').trim().toUpperCase();
              if (k) candidates.add(k);
            }
          }
        }
        const { data: d2 } = await client
          .from('user_sync')
          .select('data')
          .filter('sync_key', 'like', 'auth_account:%')
          .limit(1000);
        if (Array.isArray(d2)) {
          for (const row of d2) {
            if (String(row?.data?.email || '').toLowerCase().trim() === cleanEmail && row?.data?.syncKey) {
              candidates.add(String(row.data.syncKey).trim().toUpperCase());
            }
          }
        }
      }
    } catch (e) {}
  }

  if (!syncKey && candidates.size > 0) {
    // Pick the candidate key that holds the most meaningful data (shared scoring + recency tie-break).
    const preferred = existingAcc?.syncKey ? String(existingAcc.syncKey).trim().toUpperCase() : '';
    const best = await pickBestSyncKey(candidates, preferred);
    if (best.key && best.score >= 0) {
      syncKey = best.key;
      username = existingAcc?.username || cleanEmail.split('@')[0].replace(/[^a-z0-9_]/g, '');
    }
  }

  // Prefer existing account key if it has data (already covered by scoring above,
  // but keep a fallback to the account's stored key).
  if (!syncKey && existingAcc && existingAcc.syncKey) {
    syncKey = String(existingAcc.syncKey).trim().toUpperCase();
    username = existingAcc.username || cleanEmail.split('@')[0];
  }

  if (!syncKey) {
    try {
      const localKey = localStorage.getItem('mbc_sync_key');
      if (localKey && localKey.trim()) {
        syncKey = localKey.trim().toUpperCase();
        username = cleanEmail.split('@')[0].replace(/[^a-z0-9_]/g, '');
      }
    } catch (e) {}
  }

  if (!syncKey) {
    username = cleanEmail.split('@')[0].replace(/[^a-z0-9_]/g, '');
    syncKey = `MBC-GOOG-${username.toUpperCase()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
  }

  if (!username) {
    username = existingAcc?.username || cleanEmail.split('@')[0].replace(/[^a-z0-9_]/g, '');
  }

  const userRecord = {
    email: cleanEmail,
    username,
    name: profile.name || username,
    photo: profile.picture,
    syncKey,
    passwordHash: existingAcc?.passwordHash,
    provider: 'google',
    updatedAt: new Date().toISOString()
  };

  await saveAuthRecord(emailRecordKey, userRecord);
  await saveAuthRecord(`auth_username:${username}`, { email: cleanEmail });

  const authUser: AuthUser = {
    email: cleanEmail,
    username,
    name: profile.name || username,
    photo: profile.picture,
    syncKey,
    provider: 'google'
  };

  return { ok: true, user: authUser };
}

/**
 * Recovers account information or resets password using registered email.
 */
export async function recoverAccountByEmail(
  email: string,
  newPassword?: string
): Promise<{ ok: boolean; user?: AuthUser; username?: string; syncKey?: string; message?: string }> {
  const cleanEmail = cleanString(email);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, message: 'Por favor, insira um e-mail válido.' };
  }

  const emailRecordKey = `auth_account:${cleanEmail}`;
  let accRecord = await loadAuthRecord(emailRecordKey);

  // Fallback: Check local profile if matching email
  if (!accRecord) {
    const localEmail = localStorage.getItem('mbc_userEmail')?.toLowerCase().trim();
    if (localEmail === cleanEmail) {
      accRecord = {
        email: cleanEmail,
        username: localStorage.getItem('mbc_userHandle')?.replace(/^@/, '') || cleanEmail.split('@')[0],
        name: localStorage.getItem('mbc_userName') || 'Usuário',
        syncKey: localStorage.getItem('mbc_sync_key') || `MBC-${cleanEmail.split('@')[0].toUpperCase()}-RECOVER`,
        provider: 'email'
      };
    }
  }

  if (!accRecord) {
    return { 
      ok: false, 
      message: 'Nenhuma conta foi encontrada com este e-mail. Se desejar, crie uma nova conta ou entre com o Google.' 
    };
  }

  // If a new password is provided, reset it
  if (newPassword && newPassword.trim()) {
    if (newPassword.trim().length < 6) {
      return { ok: false, message: 'A nova senha deve ter pelo menos 6 caracteres.' };
    }
    const passwordHash = await hashPassword(newPassword.trim());
    accRecord.passwordHash = passwordHash;
    await saveAuthRecord(emailRecordKey, accRecord);
    await saveAuthRecord(`auth_username:${accRecord.username}`, { email: cleanEmail });
  }

  const authUser: AuthUser = {
    email: accRecord.email,
    username: accRecord.username || accRecord.email.split('@')[0],
    name: accRecord.name || accRecord.username,
    syncKey: accRecord.syncKey,
    photo: accRecord.photo,
    provider: accRecord.provider || 'email'
  };

  return {
    ok: true,
    user: authUser,
    username: authUser.username,
    syncKey: authUser.syncKey,
    message: newPassword && newPassword.trim() ? 'Senha redefinida e conta pronta para uso!' : 'Conta localizada com sucesso!'
  };
}

/* =========================================================================
   QR CODE LOGIN AUTHENTICATION SERVICES
   ========================================================================= */

/**
 * Generates a new 5-minute QR Code Login session
 */
export async function createQrLoginSession(): Promise<QrLoginSession> {
  const randNum = Math.floor(100000 + Math.random() * 900000).toString(); // 6-digit PIN
  const sessionRand = Math.random().toString(36).substring(2, 10).toUpperCase();
  const sessionId = `QR-LOG-${sessionRand}-${Date.now().toString(36).toUpperCase()}`;
  const now = Date.now();
  const expiresAt = now + 10 * 60 * 1000; // 10 Minutes (600,000 ms)

  const session: QrLoginSession = {
    sessionId,
    pinCode: randNum,
    status: 'pending',
    createdAt: now,
    expiresAt
  };

  // Persist session
  await saveAuthRecord(`qr_session:${sessionId}`, session);
  await saveAuthRecord(`qr_pin:${randNum}`, { sessionId, expiresAt });
  await saveAuthRecord(`qr_pin:PLN-${randNum}`, { sessionId, expiresAt });

  return session;
}

/**
 * Checks status of an active QR Login session
 */
export async function checkQrLoginSessionStatus(sessionId: string): Promise<QrLoginSession | null> {
  if (!sessionId) return null;
  const record = await loadAuthRecord(`qr_session:${sessionId}`);
  if (!record) return null;

  // Check expiration
  if (record.status === 'pending' && Date.now() > record.expiresAt) {
    record.status = 'expired';
    await saveAuthRecord(`qr_session:${sessionId}`, record);
  }

  return record;
}

/**
 * Authorizes a QR Login session using logged in user profile
 */
export async function authorizeQrLoginSession(
  sessionIdOrPin: string,
  user: AuthUser
): Promise<{ ok: boolean; message: string; sessionId?: string }> {
  if (!sessionIdOrPin || !user) {
    return { ok: false, message: 'Sessão ou usuário inválido.' };
  }

  let targetSessionId = sessionIdOrPin.trim();

  // If input contains a 6-digit PIN (with or without PLN- prefix), resolve to sessionId
  const rawPin = targetSessionId.replace(/\D/g, '');
  if (rawPin.length === 6) {
    let pinMap = await loadAuthRecord(`qr_pin:${rawPin}`);
    if (!pinMap) pinMap = await loadAuthRecord(`qr_pin:PLN-${rawPin}`);
    if (!pinMap) pinMap = await loadAuthRecord(`qr_pin:PLN${rawPin}`);
    if (pinMap && pinMap.sessionId) {
      targetSessionId = pinMap.sessionId;
    } else {
      const { getSupabaseConfig } = await import('./supabase');
      const cfg = getSupabaseConfig();
      if (!cfg.url || !cfg.key) {
        return { ok: false, message: 'Código não encontrado. Para parear entre dispositivos, configure o Supabase em Configurações > Sincronização.' };
      }
      return { ok: false, message: 'Código de pareamento inválido ou expirado.' };
    }
  }

  const session = await loadAuthRecord(`qr_session:${targetSessionId}`);
  if (!session) {
    const { getSupabaseConfig } = await import('./supabase');
    const cfg = getSupabaseConfig();
    if (!cfg.url || !cfg.key) {
      return { ok: false, message: 'Sessão não encontrada. Para parear entre dispositivos, configure o Supabase em Configurações > Sincronização.' };
    }
    return { ok: false, message: 'Código QR ou sessão de login não encontrada.' };
  }

  if (Date.now() > session.expiresAt) {
    session.status = 'expired';
    await saveAuthRecord(`qr_session:${targetSessionId}`, session);
    return { ok: false, message: 'Este código QR expirou (válido por 10 minutos). Gere um novo na tela de login.' };
  }

  if (session.status === 'authorized') {
    return { ok: false, message: 'Esta sessão já foi autorizada anteriormente.' };
  }

  // Update session to authorized
  session.status = 'authorized';
  session.user = user;
  session.authorizedAt = new Date().toISOString();

  await saveAuthRecord(`qr_session:${targetSessionId}`, session);

  return { ok: true, message: 'Aparelho e sessão QR Code autorizados com sucesso!', sessionId: targetSessionId };
}

/**
 * Logs in using only a sync key, without Google or password.
 * Restores the existing account bound to that sync key when available.
 */
export async function loginWithSyncKey(
  syncKey: string
): Promise<{ ok: boolean; user?: AuthUser; message?: string; warning?: string; migratedUpdatedAt?: string }> {
  const cleanKey = String(syncKey || '').trim().toUpperCase();
  if (!cleanKey || cleanKey === 'USUARIO_UNICO') {
    return { ok: false, message: 'Informe uma chave de sincronização válida.' };
  }

  const supabaseReady = isSupabaseConfigured();
  let localSnapshot: any = null;
  try {
    localSnapshot = await loadOfflineSnapshot(`latest_${cleanKey}`);
  } catch (e) {}

  // Collect candidate sync keys that might hold this user's data.
  const candidates = new Set<string>();
  candidates.add(cleanKey);

  let accountRecord: any = null;

  // 1. auth_sync lookup for the entered key
  try {
    const lookup = await loadAuthRecord(`auth_sync:${cleanKey}`);
    if (lookup && lookup.email) {
      const acc = await loadAuthRecord(`auth_account:${lookup.email}`);
      if (acc) {
        accountRecord = acc;
        if (acc.syncKey) candidates.add(String(acc.syncKey).trim().toUpperCase());
      }
    }
  } catch (e) {}

  // 2. Cloud scan for an account record whose syncKey matches the entered key
  if (supabaseReady) {
    try {
      const client = getSupabaseClient();
      if (client) {
        const { data } = await client
          .from('user_sync')
          .select('data')
          .filter('sync_key', 'like', 'auth_account:%')
          .limit(1000);
        if (Array.isArray(data)) {
          const found = data.find((row: any) => String(row?.data?.syncKey || '').trim().toUpperCase() === cleanKey);
          if (found?.data && (!accountRecord || !accountRecord.email)) {
            accountRecord = found.data;
          }
        }
      }
    } catch (e) {}
  }

  // If we now know the email, scan the cloud & local registries for any other sync keys bound to it.
  const knownEmail = accountRecord?.email ? String(accountRecord.email).toLowerCase().trim() : '';
  if (knownEmail) {
    if (supabaseReady) {
      try {
        const client = getSupabaseClient();
        if (client) {
          const { data } = await client
            .from('user_sync')
            .select('sync_key, data')
            .filter('sync_key', 'like', 'auth_sync:%')
            .limit(1000);
          if (Array.isArray(data)) {
            for (const row of data) {
              if (String(row?.data?.email || '').toLowerCase().trim() === knownEmail) {
                const k = String(row.sync_key || '').replace(/^auth_sync:/i, '').trim().toUpperCase();
                if (k) candidates.add(k);
              }
            }
          }
          const { data: d2 } = await client
            .from('user_sync')
            .select('data')
            .filter('sync_key', 'like', 'auth_account:%')
            .limit(1000);
          if (Array.isArray(d2)) {
            for (const row of d2) {
              if (String(row?.data?.email || '').toLowerCase().trim() === knownEmail && row?.data?.syncKey) {
                candidates.add(String(row.data.syncKey).trim().toUpperCase());
              }
            }
          }
        }
      } catch (e) {}
    }
    try {
      const registryRaw = localStorage.getItem('mbc_registered_accounts_dict') || '{}';
      const dict = JSON.parse(registryRaw);
      for (const acc of Object.values(dict) as any[]) {
        if (String(acc?.email || '').toLowerCase().trim() === knownEmail && acc.syncKey) {
          candidates.add(String(acc.syncKey).trim().toUpperCase());
        }
      }
    } catch (e) {}
  }

  // 3. Fallback: scan local account registry for matching sync key
  if (!accountRecord) {
    try {
      const registryRaw = localStorage.getItem('mbc_registered_accounts_dict') || '{}';
      const dict = JSON.parse(registryRaw);
      accountRecord = Object.values(dict).find((acc: any) => String(acc?.syncKey || '').toUpperCase() === cleanKey) || null;
      if (accountRecord?.syncKey) candidates.add(String(accountRecord.syncKey).trim().toUpperCase());
    } catch (e) {}
  }

  // 4. Fallback: scan usernames dict
  if (!accountRecord) {
    try {
      const userDictRaw = localStorage.getItem('mbc_registered_usernames_dict') || '{}';
      const udict = JSON.parse(userDictRaw);
      for (const u of Object.values(udict) as any[]) {
        if (u?.email) {
          const acc = await loadAuthRecord(`auth_account:${u.email}`);
          if (acc && String(acc.syncKey || '').toUpperCase() === cleanKey) {
            accountRecord = acc;
            if (acc.syncKey) candidates.add(String(acc.syncKey).trim().toUpperCase());
            break;
          }
        }
      }
    } catch (e) {}
  }

  // If Supabase is NOT configured and there is no local account/snapshot for this key,
  // fail explicitly instead of silently logging into a generic empty state.
  if (!supabaseReady && !accountRecord && !hasMeaningfulData(localSnapshot)) {
    return {
      ok: false,
      message: 'Supabase não está configurado neste dispositivo. Configure a URL e a Anon Key do Supabase nas variáveis do build (ou em Configurações > Sincronização) para buscar os dados desta chave.'
    };
  }

  // Pick the candidate key that actually holds meaningful data (shared scoring + recency tie-break).
  // Prefer the entered key on exact ties.
  let chosenKey = cleanKey;
  let migratedUpdatedAt: string | undefined;
  let warning: string | undefined;

  if (supabaseReady) {
    const best = await pickBestSyncKey(candidates, cleanKey);
    const bestKey = best.key || cleanKey;

    if (bestKey !== cleanKey && best.score >= 0 && best.data) {
      // Non-destructive migration: merge chosenKey data with any data already under cleanKey
      // instead of blindly overwriting cleanKey.
      try {
        const targetRes = await loadFromSupabaseDetailed(cleanKey);
        const mergedPayload = targetRes.record?.data
          ? mergeSyncPayloads(best.data, targetRes.record.data, 'union').data
          : best.data;
        const saveRes = await saveToSupabaseDetailed(cleanKey, mergedPayload);
        if (saveRes.ok) {
          migratedUpdatedAt = saveRes.updatedAt;
          try { localStorage.setItem('mbc_last_remote_updated_at', saveRes.updatedAt); } catch (e) {}
          chosenKey = cleanKey;
        } else {
          // If migration write failed, keep pointing at the richer key so no data is lost.
          chosenKey = bestKey;
        }
      } catch (e) {
        chosenKey = bestKey;
      }
    } else {
      chosenKey = cleanKey;
      if (best.score < 0 && !hasMeaningfulData(localSnapshot)) {
        warning = 'Nenhum dado encontrado na nuvem para esta chave ainda. Verifique se a chave está correta ou se o Supabase aponta para o mesmo projeto do PC.';
      }
    }
  } else {
    warning = 'Supabase não configurado: operando apenas com dados locais deste dispositivo.';
  }

  // Repair the account record to point at the chosen key.
  if (accountRecord && accountRecord.email) {
    try {
      accountRecord.syncKey = chosenKey;
      await saveAuthRecord(`auth_account:${accountRecord.email}`, accountRecord);
      await saveAuthRecord(`auth_sync:${chosenKey}`, { email: accountRecord.email });
    } catch (e) {}
  }

  let authUser: AuthUser;
  if (accountRecord && accountRecord.email) {
    authUser = {
      email: accountRecord.email,
      username: accountRecord.username || accountRecord.email.split('@')[0],
      name: accountRecord.name || accountRecord.username,
      photo: accountRecord.photo,
      syncKey: chosenKey,
      provider: (accountRecord.provider as any) || 'email'
    };
  } else {
    // Do not fabricate a fake account e-mail; mark explicitly as a sync-key-only profile.
    const username = cleanKey.replace(/^MBC-/, '').split('-')[0].toLowerCase() || 'usuario';
    authUser = {
      email: '',
      username,
      name: username,
      syncKey: chosenKey,
      provider: 'email',
      isSyntheticProfile: true
    };
    if (!warning) {
      warning = 'Nenhum cadastro de e-mail vinculado a esta chave foi encontrado; entrando apenas com os dados da chave.';
    }
  }

  try {
    localStorage.setItem('mbc_sync_key', chosenKey);
  } catch (e) {}

  return { ok: true, user: authUser, warning, migratedUpdatedAt };
}

/**
 * Logs in immediately with an isolated Test/Demo account for exploration and testing.
 */
export async function loginWithTestAccount(): Promise<{ ok: boolean; user: AuthUser }> {
  const testUser: AuthUser = {
    email: 'teste@lifeorganizer.app',
    username: 'teste',
    name: 'Conta Teste',
    syncKey: 'MBC-TESTE-DEMO01',
    provider: 'test'
  };

  return { ok: true, user: testUser };
}


