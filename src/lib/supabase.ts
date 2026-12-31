import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { getOrCreateDeviceId } from './devices';

let cachedClient: SupabaseClient | null = null;
let cachedUrl = '';
let cachedKey = '';

// Cross-tab broadcast channel for instant (<5ms) sync across multiple tabs/windows on the same device
let broadcastChannel: BroadcastChannel | null = null;
try {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    broadcastChannel = new BroadcastChannel('meu_foco_multi_device_channel');
  }
} catch (e) {
  console.warn('BroadcastChannel initialization error:', e);
}

export function broadcastLocalStateChange(syncKey: string, payload: any, updatedAt: string): void {
  try {
    if (broadcastChannel && syncKey) {
      const devId = getOrCreateDeviceId();
      broadcastChannel.postMessage({
        type: 'LOCAL_STATE_CHANGE',
        syncKey: syncKey.trim().toUpperCase(),
        data: payload,
        updated_at: updatedAt,
        originDeviceId: devId,
        timestamp: Date.now()
      });
    }
  } catch (e) {}
}

export function subscribeToCrossTabSync(
  syncKey: string,
  onUpdate: (data: any, updatedAt: string, originDeviceId?: string) => void
): () => void {
  if (!broadcastChannel || !syncKey) return () => {};

  const cleanKey = syncKey.trim().toUpperCase();
  const currentDevId = getOrCreateDeviceId();

  const handleMessage = (event: MessageEvent) => {
    try {
      const msg = event.data;
      if (
        msg &&
        msg.type === 'LOCAL_STATE_CHANGE' &&
        msg.syncKey === cleanKey &&
        msg.data
      ) {
        onUpdate(msg.data, msg.updated_at || new Date().toISOString(), msg.originDeviceId || currentDevId);
      }
    } catch (err) {
      console.warn('Error handling cross-tab sync message:', err);
    }
  };

  broadcastChannel.addEventListener('message', handleMessage);
  return () => {
    if (broadcastChannel) {
      broadcastChannel.removeEventListener('message', handleMessage);
    }
  };
}

export function getSupabaseConfig(): { url: string; key: string } {
  const metaEnv = (import.meta as any).env || {};
  const envUrl = String(metaEnv.VITE_SUPABASE_URL || '').trim();
  const envKey = String(metaEnv.VITE_SUPABASE_ANON_KEY || '').trim();
  const localUrl = typeof localStorage !== 'undefined' ? String(localStorage.getItem('mbc_supabase_url') || '').trim() : '';
  const localKey = typeof localStorage !== 'undefined' ? String(localStorage.getItem('mbc_supabase_anon_key') || '').trim() : '';
  return {
    url: envUrl || localUrl,
    key: envKey || localKey
  };
}

export function getSupabaseConfigSource(): 'env' | 'local' | 'none' {
  const metaEnv = (import.meta as any).env || {};
  const envUrl = String(metaEnv.VITE_SUPABASE_URL || '').trim();
  const envKey = String(metaEnv.VITE_SUPABASE_ANON_KEY || '').trim();
  if (envUrl && envKey) return 'env';
  const localUrl = typeof localStorage !== 'undefined' ? String(localStorage.getItem('mbc_supabase_url') || '').trim() : '';
  const localKey = typeof localStorage !== 'undefined' ? String(localStorage.getItem('mbc_supabase_anon_key') || '').trim() : '';
  if (localUrl && localKey) return 'local';
  return 'none';
}

export function isSupabaseConfigured(): boolean {
  const { url, key } = getSupabaseConfig();
  return Boolean(url && key);
}

export function setSupabaseConfig(url: string, key: string): void {
  if (url) localStorage.setItem('mbc_supabase_url', url.trim());
  else localStorage.removeItem('mbc_supabase_url');

  if (key) localStorage.setItem('mbc_supabase_anon_key', key.trim());
  else localStorage.removeItem('mbc_supabase_anon_key');

  cachedClient = null;
  cachedUrl = '';
  cachedKey = '';
}

export function getSupabaseClient(): SupabaseClient | null {
  const { url, key } = getSupabaseConfig();
  if (!url || !key) return null;

  if (cachedClient && cachedUrl === url && cachedKey === key) {
    return cachedClient;
  }

  try {
    cachedClient = createClient(url, key);
    cachedUrl = url;
    cachedKey = key;
    return cachedClient;
  } catch (err) {
    console.error('Failed to initialize Supabase client:', err);
    return null;
  }
}

export async function testSupabaseConnection(): Promise<{ ok: boolean; message: string }> {
  const { url, key } = getSupabaseConfig();
  if (!url || !key) {
    return { ok: false, message: 'URL e Anon Key do Supabase não configuradas.' };
  }

  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, message: 'Falha ao criar cliente do Supabase.' };
  }

  try {
    const { error } = await client
      .from('user_sync')
      .select('sync_key')
      .limit(1);

    if (error) {
      if (error.code === 'PGRST301' || error.message?.includes('JWT') || error.code === '401' || (error as any).status === 401) {
        return { ok: false, message: 'Erro 401 (Não Autorizado): A chave Anon / Public Key do Supabase é inválida. Copie a chave anon/public de Project Settings > API.' };
      }
      if (error.code === '42P01' || error.message?.includes('does not exist') || error.message?.includes('not found')) {
        return { ok: false, message: 'A tabela "user_sync" não existe. Acesse o SQL Editor no Supabase e execute o script fornecido no botão "Script SQL".' };
      }
      return { ok: false, message: `Erro no Supabase: ${error.message}` };
    }

    return { ok: true, message: 'Conexão com o Supabase validada e pronta para uso!' };
  } catch (err: any) {
    return { ok: false, message: `Erro ao conectar: ${err?.message || String(err)}` };
  }
}

// Active Supabase realtime channels cache for instant remote broadcasts across multiple devices
const activeChannels = new Map<string, any>();

export function getOrCreateRealtimeChannel(syncKey: string): any | null {
  const client = getSupabaseClient();
  if (!client || !syncKey) return null;
  const cleanKey = syncKey.trim().toUpperCase();

  if (activeChannels.has(cleanKey)) {
    return activeChannels.get(cleanKey);
  }

  try {
    const channel = client.channel(`sync_room_${cleanKey}`, {
      config: {
        broadcast: { ack: false, self: false }
      }
    });
    channel.subscribe((status: string) => {
      if (status === 'SUBSCRIBED') {
        // Channel ready for real-time broadcasts
      }
    });
    activeChannels.set(cleanKey, channel);
    return channel;
  } catch (err) {
    console.warn('Realtime channel creation error:', err);
    return null;
  }
}

export function broadcastRemoteStateChange(syncKey: string, updatedAt: string, originDeviceId?: string): void {
  try {
    const channel = getOrCreateRealtimeChannel(syncKey);
    if (channel) {
      channel.send({
        type: 'broadcast',
        event: 'REMOTE_STATE_UPDATED',
        payload: {
          syncKey: syncKey.trim().toUpperCase(),
          updated_at: updatedAt,
          originDeviceId: originDeviceId || getOrCreateDeviceId(),
          timestamp: Date.now()
        }
      });
    }
  } catch (e) {
    // Non-fatal broadcast error
  }
}

export interface SupabaseSaveResult {
  ok: boolean;
  updatedAt: string;
  error?: string;
}

export interface SupabaseLoadResult {
  status: 'found' | 'not_found' | 'unconfigured' | 'error';
  record: { data: any; updated_at: string; originDeviceId: string } | null;
  error?: string;
}

export async function saveToSupabaseDetailed(
  syncKey: string,
  payload: any,
  originDeviceId?: string
): Promise<SupabaseSaveResult> {
  const nowIso = new Date().toISOString();
  const cleanKey = syncKey.trim().toUpperCase();
  const devId = originDeviceId || getOrCreateDeviceId();

  let ok = false;
  let errorMsg: string | undefined;

  const client = getSupabaseClient();
  if (client && cleanKey) {
    try {
      const payloadWithMeta = typeof payload === 'object' && payload !== null
        ? { ...payload, _originDeviceId: devId }
        : payload;

      const { error } = await client
        .from('user_sync')
        .upsert({
          sync_key: cleanKey,
          data: payloadWithMeta,
          updated_at: nowIso
        }, { onConflict: 'sync_key' });

      if (error) {
        console.error('Supabase save error:', error);
        errorMsg = error.message;
      } else {
        ok = true;
        // Broadcast across different devices worldwide via Realtime (<100ms)
        broadcastRemoteStateChange(cleanKey, nowIso, devId);
      }
    } catch (err: any) {
      console.error('Supabase save exception:', err);
      errorMsg = err?.message || String(err);
    }
  } else if (!cleanKey) {
    errorMsg = 'Chave de sincronização vazia.';
  } else {
    errorMsg = 'Supabase não configurado neste dispositivo.';
  }

  // Broadcast instant update to all other open tabs/windows on this client
  broadcastLocalStateChange(cleanKey, payload, nowIso);

  return { ok, updatedAt: nowIso, error: errorMsg };
}

export async function saveToSupabase(syncKey: string, payload: any, originDeviceId?: string): Promise<boolean> {
  const res = await saveToSupabaseDetailed(syncKey, payload, originDeviceId);
  return res.ok;
}

export async function loadFromSupabaseDetailed(syncKey: string): Promise<SupabaseLoadResult> {
  if (!syncKey) {
    return { status: 'error', record: null, error: 'Chave de sincronização vazia.' };
  }
  const cleanKey = syncKey.trim().toUpperCase();

  const client = getSupabaseClient();
  if (!client) {
    return { status: 'unconfigured', record: null, error: 'Supabase não configurado neste dispositivo.' };
  }

  try {
    const { data, error } = await client
      .from('user_sync')
      .select('data, updated_at')
      .eq('sync_key', cleanKey)
      .maybeSingle();

    if (error) {
      console.warn('Supabase load error:', error);
      return { status: 'error', record: null, error: error.message };
    }

    if (!data) {
      return { status: 'not_found', record: null };
    }

    const supabaseOriginDeviceId = data.data?._originDeviceId || '';
    return {
      status: 'found',
      record: {
        data: data.data,
        updated_at: data.updated_at || '',
        originDeviceId: supabaseOriginDeviceId
      }
    };
  } catch (err: any) {
    console.warn('Supabase load warning:', err);
    return { status: 'error', record: null, error: err?.message || String(err) };
  }
}

export async function loadFromSupabase(syncKey: string): Promise<any | null> {
  const res = await loadFromSupabaseDetailed(syncKey);
  return res.status === 'found' ? res.record : null;
}

export async function loadMetadataFromSupabase(syncKey: string): Promise<{ updated_at?: string; originDeviceId?: string } | null> {
  if (!syncKey) return null;
  const cleanKey = syncKey.trim().toUpperCase();

  const client = getSupabaseClient();
  if (client) {
    try {
      const { data } = await client
        .from('user_sync')
        .select('updated_at')
        .eq('sync_key', cleanKey)
        .maybeSingle();

      if (data?.updated_at) {
        return { updated_at: data.updated_at };
      }
    } catch (e) {}
  }

  return null;
}
