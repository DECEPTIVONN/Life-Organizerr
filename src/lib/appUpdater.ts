// Automatic update checker for the Android APK distributed via GitHub Releases.
// Checks the rolling "android-latest" release, downloads the APK in the background
// (DownloadManager) and opens the Android package installer when the user confirms.
import { registerPlugin } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { isNativeAndroid } from './nativeNotifications';

export const UPDATE_REPO_OWNER = 'DECEPTIVONN';
export const UPDATE_REPO_NAME = 'Life-Organizerr';
export const UPDATE_RELEASE_TAG = 'android-latest';
const RELEASE_API_URL = `https://api.github.com/repos/${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}/releases/tags/${UPDATE_RELEASE_TAG}`;
const UPDATE_JSON_MARKER = /<!--\s*PLANNER_UPDATE_JSON\s*([\s\S]*?)-->/;

interface AppUpdaterPlugin {
  getAppInfo(): Promise<{ versionCode: number; versionName: string; packageName: string }>;
  canInstallPackages(): Promise<{ granted: boolean }>;
  openInstallPermissionSettings(): Promise<void>;
  downloadApk(options: { url: string; fileName?: string }): Promise<{ downloadId: number; fileName: string }>;
  getDownloadStatus(options: { downloadId?: number }): Promise<{
    downloadId: number;
    status: string;
    bytesDownloaded: number;
    bytesTotal: number;
    progress: number;
    path?: string;
    reason?: number;
  }>;
  installApk(options: { downloadId?: number }): Promise<{ status: string }>;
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
  notes?: string;
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  downloadId?: number;
  error?: string;
  lastCheckedAt?: number;
  lastMessage?: string;
}

interface ReleaseUpdateInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  notes?: string;
  commit?: string;
  builtAt?: string;
}

let state: AppUpdateState = {
  phase: 'idle',
  currentVersionCode: 0,
  currentVersionName: '',
  progress: 0,
  downloadedBytes: 0,
  totalBytes: -1
};

type Listener = (state: AppUpdateState) => void;
const listeners = new Set<Listener>();

function setState(patch: Partial<AppUpdateState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => {
    try {
      l(state);
    } catch {}
  });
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
      if (parsed && Number.isFinite(versionCode) && versionCode > 0) {
        const assets: any[] = Array.isArray(release.assets) ? release.assets : [];
        const apkAsset = assets.find((a) => a && typeof a.name === 'string' && a.name.endsWith('.apk'));
        const apkUrl = parsed.apkUrl || apkAsset?.browser_download_url;
        if (apkUrl) {
          return {
            versionCode,
            versionName: String(parsed.versionName || release.name || ''),
            apkUrl: String(apkUrl),
            notes: parsed.notes || release.name || '',
            commit: parsed.commit,
            builtAt: parsed.builtAt
          };
        }
      }
    } catch (err) {
      console.warn('[Planner Updater] Invalid update marker:', err);
    }
  }

  // Fallback: use the APK asset and extract build number from release name/tag
  const assets: any[] = Array.isArray(release.assets) ? release.assets : [];
  const apkAsset = assets.find((a) => a && typeof a.name === 'string' && a.name === 'planner-latest.apk');
  if (apkAsset?.browser_download_url) {
    const tagName: string = release.name || release.tag_name || '';
    const numMatch = tagName.match(/build\s*(\d+)/i) || String(release.tag_name || '').match(/(\d+)/);
    if (numMatch) {
      return {
        versionCode: Number(numMatch[1]),
        versionName: tagName,
        apkUrl: apkAsset.browser_download_url,
        notes: tagName
      };
    }
  }
  return null;
}

async function fetchLatestRelease(): Promise<{ info: ReleaseUpdateInfo | null; notPublished?: boolean }> {
  let res: Response;
  try {
    res = await fetch(RELEASE_API_URL, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json'
      }
    });
  } catch (err: any) {
    throw new Error('Não foi possível conectar ao GitHub. Verifique sua internet.');
  }

  if (res.status === 404) {
    return { info: null, notPublished: true };
  }
  if (!res.ok) {
    if (res.status === 403) {
      throw new Error('Limite de consultas ao GitHub atingido. Tente novamente mais tarde.');
    }
    throw new Error(`GitHub respondeu HTTP ${res.status}.`);
  }

  const release = await res.json();
  return { info: parseReleaseInfo(release) };
}

let pollTimer: number | null = null;

function stopPolling() {
  if (pollTimer !== null) {
    window.clearTimeout(pollTimer);
    pollTimer = null;
  }
}

async function startDownload(info: ReleaseUpdateInfo) {
  if (!isNativeAndroid()) return;
  stopPolling();

  setState({
    phase: 'downloading',
    latestVersionCode: info.versionCode,
    latestVersionName: info.versionName,
    apkUrl: info.apkUrl,
    notes: info.notes,
    progress: 0,
    downloadedBytes: 0,
    totalBytes: -1,
    error: undefined,
    lastMessage: 'Baixando atualização...'
  });

  try {
    const fileName = `planner-update-${info.versionCode}.apk`;
    const result = await NativeAppUpdater.downloadApk({ url: info.apkUrl, fileName });
    const downloadId = result.downloadId;
    setState({ downloadId });

    const startedAt = Date.now();
    const poll = async () => {
      if (state.phase !== 'downloading' || state.downloadId !== downloadId) return;

      // Timeout after 15 minutes to avoid polling forever
      if (Date.now() - startedAt > 15 * 60 * 1000) {
        setState({
          phase: 'error',
          error: 'O download da atualização demorou demais. Tente novamente.'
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
          setState({
            phase: 'ready',
            progress: 100,
            lastMessage: 'Atualização baixada. Toque em Instalar para atualizar.'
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
      } catch (err: any) {
        setState({
          phase: 'error',
          error: err?.message || 'Falha ao consultar o download da atualização.'
        });
        return;
      }

      pollTimer = window.setTimeout(poll, 800);
    };

    // Start polling shortly after enqueue
    pollTimer = window.setTimeout(poll, 600);
  } catch (err: any) {
    setState({
      phase: 'error',
      error: err?.message || 'Não foi possível iniciar o download da atualização.'
    });
  }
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
  const { latestVersionCode, latestVersionName, apkUrl, notes } = state;
  if (!apkUrl || !latestVersionCode) {
    await checkForUpdate({ manual: true, autoDownload: true });
    return;
  }
  await startDownload({
    versionCode: latestVersionCode,
    versionName: latestVersionName || '',
    apkUrl,
    notes
  });
}

export async function openInstallPermissionSettings(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NativeAppUpdater.openInstallPermissionSettings();
  } catch (err) {
    console.warn('[Planner Updater] Could not open install settings:', err);
  }
}

export async function installDownloadedUpdate(): Promise<AppUpdateState> {
  if (!isNativeAndroid()) return state;
  if (!state.downloadId) {
    setState({ error: 'Nenhum download concluído para instalar.' });
    return state;
  }

  try {
    const permission = await NativeAppUpdater.canInstallPackages();
    if (!permission.granted) {
      setState({
        phase: 'permission-required',
        lastMessage: 'Permita que o Planner instale aplicativos para concluir a atualização.'
      });
      await openInstallPermissionSettings();
      return state;
    }

    const result = await NativeAppUpdater.installApk({ downloadId: state.downloadId });
    if (result.status === 'permission_required') {
      setState({
        phase: 'permission-required',
        lastMessage: 'Permita que o Planner instale aplicativos para concluir a atualização.'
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
    setState({
      phase: 'error',
      error: err?.message || 'Não foi possível abrir o instalador da atualização.'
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
      recheckInstallPermission().catch(() => {});
      checkForUpdate({ silent: true, autoDownload: true }).catch(() => {});
    });
  } catch (err) {
    console.warn('[Planner Updater] appStateChange listener failed:', err);
  }

  // Initial check shortly after the app opens
  window.setTimeout(() => {
    checkForUpdate({ silent: true, autoDownload: true }).catch(() => {});
  }, 2500);

  // Periodic check while the app is open (every 6 hours)
  window.setInterval(() => {
    checkForUpdate({ silent: true, autoDownload: true }).catch(() => {});
  }, 6 * 60 * 60 * 1000);
}
