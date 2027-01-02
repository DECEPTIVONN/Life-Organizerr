// Automatic update checker for the Android APK distributed via GitHub Releases.
// Checks the rolling "android-latest" release, downloads the APK in the background
// (DownloadManager) and opens the Android package installer when the user confirms.
import { registerPlugin } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { isNativeAndroid } from './nativeNotifications';

export const UPDATE_REPO_OWNER = 'DECEPTIVONN';
export const UPDATE_REPO_NAME = 'Life-Organizer-APK';
export const UPDATE_RELEASE_TAG = 'android-latest';
const RELEASE_API_URL = `https://api.github.com/repos/${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}/releases/tags/${UPDATE_RELEASE_TAG}`;
const UPDATE_JSON_MARKER = /<!--\s*PLANNER_UPDATE_JSON\s*([\s\S]*?)-->/;
const PERSIST_KEY = 'planner_update_state';
const RELEASE_CACHE_KEY = 'planner_update_release_cache';
const RELEASE_ETAG_KEY = 'planner_update_release_etag';
const WIFI_ONLY_KEY = 'planner_update_wifi_only';

interface AppUpdaterPlugin {
  getAppInfo(): Promise<{ versionCode: number; versionName: string; packageName: string }>;
  canInstallPackages(): Promise<{ granted: boolean }>;
  openInstallPermissionSettings(): Promise<void>;
  downloadApk(options: { url: string; fileName?: string; wifiOnly?: boolean }): Promise<{ downloadId: number; fileName: string }>;
  getDownloadStatus(options: { downloadId?: number }): Promise<{
    downloadId: number;
    status: string;
    bytesDownloaded: number;
    bytesTotal: number;
    progress: number;
    path?: string;
    reason?: number;
  }>;
  verifyApk(options: { downloadId?: number; sha256: string }): Promise<{
    valid: boolean;
    sha256?: string;
    hashMatches?: boolean;
    signerMatches?: boolean;
    packageMatches?: boolean;
    versionCode?: number;
    reason?: string;
  }>;
  installApk(options: { downloadId?: number; sha256: string }): Promise<{ status: string }>;
}

const NativeAppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

export type AppUpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'permission-required'
  | 'error';

export interface AppUpdateState {
  phase: AppUpdatePhase;
  currentVersionCode: number;
  currentVersionName: string;
  latestVersionCode?: number;
  latestVersionName?: string;
  apkUrl?: string;
  sha256?: string;
  notes?: string;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  downloadId?: number;
  error?: string;
  lastCheckedAt?: number;
  lastMessage?: string;
  wifiOnly?: boolean;
}

interface ReleaseUpdateInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256: string;
  notes?: string;
  commit?: string;
  builtAt?: string;
}

function readWifiOnlySetting(): boolean {
  try {
    return localStorage.getItem(WIFI_ONLY_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadPersistedState(): Partial<AppUpdateState> {
  try {
    const raw = localStorage.getItem(PERSIST_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const restored: Partial<AppUpdateState> = {};
    const phases: AppUpdatePhase[] = [
      'idle', 'checking', 'up-to-date', 'available', 'downloading', 'ready', 'permission-required', 'error'
    ];
    if (phases.includes(parsed.phase)) restored.phase = parsed.phase;
    if (Number.isFinite(Number(parsed.currentVersionCode))) restored.currentVersionCode = Number(parsed.currentVersionCode);
    if (typeof parsed.currentVersionName === 'string') restored.currentVersionName = parsed.currentVersionName;
    if (Number.isFinite(Number(parsed.latestVersionCode))) restored.latestVersionCode = Number(parsed.latestVersionCode);
    if (typeof parsed.latestVersionName === 'string') restored.latestVersionName = parsed.latestVersionName;
    if (typeof parsed.apkUrl === 'string') restored.apkUrl = parsed.apkUrl;
    if (typeof parsed.sha256 === 'string') restored.sha256 = parsed.sha256;
    if (typeof parsed.notes === 'string') restored.notes = parsed.notes;
    if (Number.isFinite(Number(parsed.progress))) restored.progress = Number(parsed.progress);
    if (Number.isFinite(Number(parsed.downloadedBytes))) restored.downloadedBytes = Number(parsed.downloadedBytes);
    if (Number.isFinite(Number(parsed.totalBytes))) restored.totalBytes = Number(parsed.totalBytes);
    if (Number.isFinite(Number(parsed.downloadId))) restored.downloadId = Number(parsed.downloadId);
    if (typeof parsed.error === 'string') restored.error = parsed.error;
    if (Number.isFinite(Number(parsed.lastCheckedAt))) restored.lastCheckedAt = Number(parsed.lastCheckedAt);
    if (typeof parsed.lastMessage === 'string') restored.lastMessage = parsed.lastMessage;
    // A download state without a downloadId or checksum cannot be resumed.
    if (restored.phase === 'downloading' && (!restored.downloadId || !restored.sha256)) {
      restored.phase = 'idle';
    }
    if ((restored.phase === 'ready' || restored.phase === 'permission-required') && (!restored.downloadId || !restored.sha256)) {
      restored.phase = 'idle';
    }
    return restored;
  } catch {
    return {};
  }
}

let state: AppUpdateState = {
  phase: 'idle',
  currentVersionCode: 0,
  currentVersionName: '',
  progress: 0,
  downloadedBytes: 0,
  totalBytes: -1,
  wifiOnly: readWifiOnlySetting(),
  ...loadPersistedState()
};

type Listener = (state: AppUpdateState) => void;
const listeners = new Set<Listener>();

function persistState() {
  try {
    localStorage.setItem(PERSIST_KEY, JSON.stringify(state));
  } catch {}
}

function setState(patch: Partial<AppUpdateState>) {
  state = { ...state, ...patch };
  persistState();
  listeners.forEach((l) => {
    try {
      l(state);
    } catch {}
  });
}

export function isUpdateWifiOnly(): boolean {
  return state.wifiOnly === true;
}

export function setUpdateWifiOnly(enabled: boolean): void {
  try {
    localStorage.setItem(WIFI_ONLY_KEY, String(!!enabled));
  } catch {}
  setState({ wifiOnly: !!enabled });
}

export function getAppUpdateState(): AppUpdateState {
  return state;
}

export function subscribeAppUpdater(listener: Listener): () => void {
  listeners.add(listener);
  try {
    listener(state);
  } catch {}
  return () => {
    listeners.delete(listener);
  };
}

async function getInstalledInfo(): Promise<{ versionCode: number; versionName: string }> {
  try {
    const info = await NativeAppUpdater.getAppInfo();
    return {
      versionCode: Number(info.versionCode) || 0,
      versionName: info.versionName || ''
    };
  } catch {
    try {
      const info = await CapacitorApp.getInfo();
      return {
        versionCode: parseInt(info.build, 10) || 0,
        versionName: info.version || ''
      };
    } catch {
      return { versionCode: 0, versionName: '' };
    }
  }
}

function parseReleaseInfo(release: any): ReleaseUpdateInfo | null {
  if (!release || typeof release !== 'object') return null;
  const body: string = typeof release.body === 'string' ? release.body : '';
  const match = body.match(UPDATE_JSON_MARKER);
  if (match && match[1]) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const versionCode = Number(parsed.versionCode);
      const sha256 = typeof parsed.sha256 === 'string' ? parsed.sha256.trim().toLowerCase() : '';
      if (parsed && Number.isFinite(versionCode) && versionCode > 0) {
        const assets: any[] = Array.isArray(release.assets) ? release.assets : [];
        const apkAsset = assets.find((a) => a && typeof a.name === 'string' && a.name.endsWith('.apk'));
        const apkUrl = parsed.apkUrl || apkAsset?.browser_download_url;
        if (apkUrl && /^[a-f0-9]{64}$/.test(sha256)) {
          return {
            versionCode,
            versionName: String(parsed.versionName || release.name || ''),
            apkUrl: String(apkUrl),
            sha256,
            notes: parsed.notes || release.name || '',
            commit: parsed.commit,
            builtAt: parsed.builtAt
          };
        }
        if (apkUrl && !sha256) {
          console.warn('[Life Organizer Updater] Release sem SHA-256; atualização ignorada por segurança.');
        }
      }
    } catch (err) {
      console.warn('[Life Organizer Updater] Invalid update marker:', err);
    }
  }

  // Fallback without checksum is rejected: the APK must be verified before install.
  return null;
}

function buildInfoFromVersionJson(meta: any): ReleaseUpdateInfo | null {
  if (!meta || typeof meta !== 'object') return null;
  const versionCode = Number(meta.versionCode);
  const sha256 = typeof meta.sha256 === 'string' ? meta.sha256.trim().toLowerCase() : '';
  const apkUrl = typeof meta.apkUrl === 'string' ? meta.apkUrl : '';
  if (!Number.isFinite(versionCode) || versionCode <= 0 || !apkUrl || !/^[a-f0-9]{64}$/.test(sha256)) {
    return null;
  }
  return {
    versionCode,
    versionName: String(meta.versionName || ''),
    apkUrl,
    sha256,
    notes: meta.notes || '',
    commit: meta.commit,
    builtAt: meta.builtAt
  };
}

async function infoFromReleaseAssets(release: any): Promise<ReleaseUpdateInfo | null> {
  const assets: any[] = Array.isArray(release?.assets) ? release.assets : [];
  const versionAsset = assets.find((a) => a && a.name === 'version.json' && typeof a.browser_download_url === 'string');
  if (!versionAsset) return null;
  try {
    const res = await fetch(`${versionAsset.browser_download_url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return buildInfoFromVersionJson(await res.json());
  } catch {
    return null;
  }
}

function readCachedRelease(): any | null {
  try {
    const raw = localStorage.getItem(RELEASE_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedRelease(release: any, etag: string | null) {
  try {
    if (release) localStorage.setItem(RELEASE_CACHE_KEY, JSON.stringify(release));
    if (etag) localStorage.setItem(RELEASE_ETAG_KEY, etag);
  } catch {}
}

async function readEtag(): Promise<string | null> {
  try {
    return localStorage.getItem(RELEASE_ETAG_KEY);
  } catch {
    return null;
  }
}

async function fetchLatestRelease(): Promise<{ info: ReleaseUpdateInfo | null; notPublished?: boolean; fromCache?: boolean }> {
  const cachedRelease = readCachedRelease();
  const etag = await readEtag();
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (etag) headers['If-None-Match'] = etag;

  let res: Response | null = null;
  try {
    res = await fetch(RELEASE_API_URL, {
      method: 'GET',
      cache: 'no-store',
      headers
    });
  } catch {
    // Offline: use the cached release if available.
    if (cachedRelease) {
      const cachedInfo = parseReleaseInfo(cachedRelease) || await infoFromReleaseAssets(cachedRelease);
      if (cachedInfo) return { info: cachedInfo, fromCache: true };
    }
    throw new Error('Não foi possível conectar ao GitHub. Verifique sua internet.');
  }

  if (res.status === 304) {
    const cachedInfo = cachedRelease
      ? parseReleaseInfo(cachedRelease) || await infoFromReleaseAssets(cachedRelease)
      : null;
    if (cachedInfo) return { info: cachedInfo, fromCache: true };
    throw new Error('Resposta em cache inválida. Tente novamente.');
  }

  if (res.status === 404) {
    return { info: null, notPublished: true };
  }
  if (!res.ok) {
    if (res.status === 403 || res.status === 429) {
      if (cachedRelease) {
        const cachedInfo = parseReleaseInfo(cachedRelease) || await infoFromReleaseAssets(cachedRelease);
        if (cachedInfo) return { info: cachedInfo, fromCache: true };
      }
      throw new Error('Limite de consultas ao GitHub atingido. Tente novamente mais tarde.');
    }
    throw new Error(`GitHub respondeu HTTP ${res.status}.`);
  }

  const release = await res.json();
  writeCachedRelease(release, res.headers.get('ETag'));
  const info = parseReleaseInfo(release) || await infoFromReleaseAssets(release);
  if (!info) {
    throw new Error('A atualização publicada não tem checksum SHA-256 válido.');
  }
  return { info };
}

let pollTimer: number | null = null;

function stopPolling() {
  if (pollTimer !== null) {
    window.clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function startPolling(downloadId: number, sha256: string) {
  stopPolling();
  const startedAt = Date.now();
  const poll = async () => {
    if (state.phase !== 'downloading' || state.downloadId !== downloadId) return;

    // Waiting for Wi-Fi or a slow connection can take long; keep polling for 24h.
    if (Date.now() - startedAt > 24 * 60 * 60 * 1000) {
      setState({
        phase: 'error',
        error: 'O download da atualização demorou demais. Toque em Tentar novamente.'
      });
      return;
    }

    try {
      const status = await NativeAppUpdater.getDownloadStatus({ downloadId });
      const progress = Math.max(0, Math.min(100, Number(status.progress) || 0));
      setState({
        progress,
        downloadedBytes: status.bytesDownloaded || 0,
        totalBytes: status.bytesTotal ?? -1
      });

      if (status.status === 'successful') {
        // Verify SHA-256 and signer certificate before offering the install.
        const verification = await NativeAppUpdater.verifyApk({ downloadId, sha256 });
        if (!verification.valid) {
          setState({
            phase: 'error',
            error: verification.reason || 'A atualização baixada não passou na verificação de integridade e assinatura.'
          });
          return;
        }
        setState({
          phase: 'ready',
          progress: 100,
          lastMessage: 'Atualização baixada e verificada. Toque em Instalar para atualizar.'
        });
        return;
      }
      if (status.status === 'failed') {
        setState({
          phase: 'error',
          error: 'Falha no download da atualização. Verifique a conexão e tente novamente.'
        });
        return;
      }
      // The download can continue in background (including waiting for Wi-Fi).
    } catch (err: any) {
      setState({
        phase: 'error',
        error: err?.message || 'Falha ao consultar o download da atualização.'
      });
      return;
    }

    pollTimer = window.setTimeout(poll, 1200);
  };

  pollTimer = window.setTimeout(poll, 600);
}

async function startDownload(info: ReleaseUpdateInfo) {
  if (!isNativeAndroid()) return;
  stopPolling();

  setState({
    phase: 'downloading',
    latestVersionCode: info.versionCode,
    latestVersionName: info.versionName,
    apkUrl: info.apkUrl,
    sha256: info.sha256,
    notes: info.notes,
    progress: 0,
    downloadedBytes: 0,
    totalBytes: -1,
    downloadId: undefined,
    error: undefined,
    lastMessage: 'Baixando atualização...'
  });

  try {
    const fileName = `planner-update-${info.versionCode}.apk`;
    const result = await NativeAppUpdater.downloadApk({
      url: info.apkUrl,
      fileName,
      wifiOnly: isUpdateWifiOnly()
    });
    const downloadId = result.downloadId;
    setState({
      downloadId,
      lastMessage: isUpdateWifiOnly()
        ? 'Aguardando Wi-Fi / baixando atualização...'
        : 'Baixando atualização...'
    });
    startPolling(downloadId, info.sha256);
  } catch (err: any) {
    setState({
      phase: 'error',
      error: err?.message || 'Não foi possível iniciar o download da atualização.'
    });
  }
}

function resumePersistedDownload() {
  const { downloadId, sha256 } = state;
  if (!downloadId || !sha256) return;
  if (state.phase === 'downloading') {
    NativeAppUpdater.getDownloadStatus({ downloadId })
      .then((status) => {
        if (status.status === 'successful') {
          return NativeAppUpdater.verifyApk({ downloadId, sha256 }).then((verification) => {
            if (verification.valid) {
              setState({
                phase: 'ready',
                progress: 100,
                lastMessage: 'Atualização baixada e verificada. Toque em Instalar para atualizar.'
              });
            } else {
              setState({
                phase: 'error',
                error: verification.reason || 'A atualização baixada não passou na verificação de integridade e assinatura.'
              });
            }
          });
        }
        if (status.status === 'failed') {
          setState({
            phase: 'error',
            error: 'O download anterior falhou. Toque em Tentar novamente.'
          });
          return;
        }
        startPolling(downloadId, sha256);
      })
      .catch(() => startPolling(downloadId, sha256));
  }
}

const PENDING_UPDATE_PHASES: AppUpdatePhase[] = [
  'available',
  'downloading',
  'ready',
  'permission-required',
  'error'
];

/**
 * Clears stale persisted update state after the installed app is already at (or above)
 * the downloaded version. Prevents the "ready/error" banner from sticking after an update.
 */
function clearStaleUpdateForInstalled(installed: { versionCode: number; versionName: string }): boolean {
  const latestKnownCode = Number(state.latestVersionCode) || 0;
  if (
    !installed.versionCode ||
    latestKnownCode <= 0 ||
    installed.versionCode < latestKnownCode ||
    !PENDING_UPDATE_PHASES.includes(state.phase)
  ) {
    return false;
  }

  stopPolling();
  setState({
    phase: 'up-to-date',
    currentVersionCode: installed.versionCode,
    currentVersionName: installed.versionName,
    progress: 0,
    downloadedBytes: 0,
    totalBytes: -1,
    downloadId: undefined,
    apkUrl: undefined,
    sha256: undefined,
    error: undefined,
    lastMessage: `Você está na versão mais recente (${installed.versionName || installed.versionCode}).`
  });
  return true;
}

export async function reconcileInstalledVersion(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    const installed = await getInstalledInfo();
    clearStaleUpdateForInstalled(installed);
  } catch {}
}

export async function checkForUpdate(options?: {
  manual?: boolean;
  autoDownload?: boolean;
  silent?: boolean;
}): Promise<AppUpdateState> {
  const manual = !!options?.manual;
  const autoDownload = options?.autoDownload !== false;
  const silent = !!options?.silent && !manual;

  if (!isNativeAndroid()) {
    if (manual) {
      setState({ phase: 'error', error: 'Atualizações automáticas estão disponíveis apenas no APK Android.' });
    }
    return state;
  }

  // Throttle automatic checks (max once every 10 minutes)
  if (!manual && state.lastCheckedAt && Date.now() - state.lastCheckedAt < 10 * 60 * 1000) {
    return state;
  }

  // Do not interrupt an ongoing download or a ready-to-install update
  if (!manual && (state.phase === 'downloading' || state.phase === 'ready' || state.phase === 'permission-required')) {
    return state;
  }

  const installed = await getInstalledInfo();
  clearStaleUpdateForInstalled(installed);
  const preservePhase =
    state.phase === 'downloading' || state.phase === 'ready' || state.phase === 'permission-required';
  if (!preservePhase) {
    setState({
      phase: 'checking',
      currentVersionCode: installed.versionCode,
      currentVersionName: installed.versionName,
      error: undefined
    });
  } else {
    setState({
      currentVersionCode: installed.versionCode,
      currentVersionName: installed.versionName
    });
  }

  try {
    const { info, notPublished } = await fetchLatestRelease();
    const checkedAt = Date.now();

    if (notPublished || !info) {
      setState({
        phase: 'up-to-date',
        lastCheckedAt: checkedAt,
        latestVersionCode: installed.versionCode,
        latestVersionName: installed.versionName,
        progress: 0,
        downloadedBytes: 0,
        totalBytes: -1,
        downloadId: undefined,
        apkUrl: undefined,
        sha256: undefined,
        error: undefined,
        lastMessage: 'Nenhuma versão publicada ainda ou versão atual é a mais recente.'
      });
      return state;
    }

    if (info.versionCode > installed.versionCode) {
      // Keep an ongoing download, a ready-to-install APK or a pending permission flow
      // when the remote version is the same one already being handled.
      if (preservePhase && state.latestVersionCode === info.versionCode) {
        setState({ lastCheckedAt: checkedAt });
        return state;
      }

      setState({
        phase: 'available',
        lastCheckedAt: checkedAt,
        latestVersionCode: info.versionCode,
        latestVersionName: info.versionName,
        apkUrl: info.apkUrl,
        sha256: info.sha256,
        notes: info.notes,
        lastMessage: `Nova versão disponível: ${info.versionName}`
      });

      if (autoDownload) {
        await startDownload(info);
      }
      return state;
    }

    setState({
      phase: 'up-to-date',
      lastCheckedAt: checkedAt,
      latestVersionCode: info.versionCode,
      latestVersionName: info.versionName,
      progress: 0,
      downloadedBytes: 0,
      totalBytes: -1,
      downloadId: undefined,
      apkUrl: undefined,
      sha256: undefined,
      error: undefined,
      lastMessage: `Você está na versão mais recente (${installed.versionName || installed.versionCode}).`
    });
    return state;
  } catch (err: any) {
    const message = err?.message || 'Erro ao verificar atualizações.';
    if (silent || preservePhase) {
      // Automatic/background checks must not disturb the UI on transient network errors.
      setState({ lastCheckedAt: Date.now() });
      return state;
    }
    setState({
      phase: 'error',
      error: message,
      lastCheckedAt: Date.now(),
      lastMessage: message
    });
    return state;
  }
}

export async function downloadUpdateManually(): Promise<void> {
  if (!isNativeAndroid()) return;
  const { latestVersionCode, latestVersionName, apkUrl, sha256, notes } = state;
  if (!apkUrl || !latestVersionCode || !sha256) {
    await checkForUpdate({ manual: true, autoDownload: true });
    return;
  }
  await startDownload({
    versionCode: latestVersionCode,
    versionName: latestVersionName || '',
    apkUrl,
    sha256,
    notes
  });
}

export async function openInstallPermissionSettings(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NativeAppUpdater.openInstallPermissionSettings();
  } catch (err) {
    console.warn('[Life Organizer Updater] Could not open install settings:', err);
  }
}

export async function installDownloadedUpdate(): Promise<AppUpdateState> {
  if (!isNativeAndroid()) return state;
  if (!state.downloadId) {
    setState({ error: 'Nenhum download concluído para instalar.' });
    return state;
  }
  if (!state.sha256) {
    setState({
      phase: 'error',
      error: 'Atualização sem checksum SHA-256. Verifique novamente para baixar uma versão válida.'
    });
    return state;
  }

  try {
    const permission = await NativeAppUpdater.canInstallPackages();
    if (!permission.granted) {
      setState({
        phase: 'permission-required',
        lastMessage: 'Permita que o Life Organizer instale aplicativos para concluir a atualização.'
      });
      await openInstallPermissionSettings();
      return state;
    }

    const result = await NativeAppUpdater.installApk({ downloadId: state.downloadId, sha256: state.sha256 });
    if (result.status === 'permission_required') {
      setState({
        phase: 'permission-required',
        lastMessage: 'Permita que o Life Organizer instale aplicativos para concluir a atualização.'
      });
      await openInstallPermissionSettings();
      return state;
    }

    setState({
      phase: 'ready',
      lastMessage: 'Instalador aberto. Confirme a instalação no sistema.'
    });
    return state;
  } catch (err: any) {
    const message = err?.message || 'Não foi possível abrir o instalador da atualização.';
    if (/não é mais recente|not newer/i.test(message)) {
      const installed = await getInstalledInfo();
      stopPolling();
      setState({
        phase: 'up-to-date',
        currentVersionCode: installed.versionCode || state.currentVersionCode,
        currentVersionName: installed.versionName || state.currentVersionName,
        progress: 0,
        downloadedBytes: 0,
        totalBytes: -1,
        downloadId: undefined,
        apkUrl: undefined,
        sha256: undefined,
        error: undefined,
        lastMessage: `Você está na versão mais recente (${installed.versionName || installed.versionCode}).`
      });
      return state;
    }
    setState({
      phase: 'error',
      error: message
    });
    return state;
  }
}

export async function recheckInstallPermission(): Promise<void> {
  if (!isNativeAndroid()) return;
  if (state.phase !== 'permission-required') return;
  try {
    const permission = await NativeAppUpdater.canInstallPackages();
    if (permission.granted) {
      await installDownloadedUpdate();
    }
  } catch {}
}

let initialized = false;

export function initAutoUpdater(): void {
  if (initialized || !isNativeAndroid()) return;
  initialized = true;

  try {
    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      reconcileInstalledVersion()
        .catch(() => {})
        .finally(() => {
          recheckInstallPermission().catch(() => {});
          if (state.phase === 'downloading') {
            resumePersistedDownload();
          }
          checkForUpdate({ silent: true, autoDownload: true }).catch(() => {});
        });
    });
  } catch (err) {
    console.warn('[Life Organizer Updater] appStateChange listener failed:', err);
  }

  // Clear stale ready/error state first, then resume any interrupted download.
  reconcileInstalledVersion()
    .catch(() => {})
    .finally(() => {
      resumePersistedDownload();
    });

  // Initial check shortly after the app opens
  window.setTimeout(() => {
    checkForUpdate({ silent: true, autoDownload: true }).catch(() => {});
  }, 2500);

  // Periodic check while the app is open (every 6 hours)
  window.setInterval(() => {
    checkForUpdate({ silent: true, autoDownload: true }).catch(() => {});
  }, 6 * 60 * 60 * 1000);
}
