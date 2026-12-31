import React, { useEffect, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  Settings,
  X,
  AlertTriangle
} from 'lucide-react';
import { isNativeAndroid } from '../lib/nativeNotifications';
import {
  AppUpdateState,
  checkForUpdate,
  downloadUpdateManually,
  getAppUpdateState,
  installDownloadedUpdate,
  openInstallPermissionSettings,
  recheckInstallPermission,
  subscribeAppUpdater
} from '../lib/appUpdater';

const formatBytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const AppUpdateBanner: React.FC = () => {
  const [update, setUpdate] = useState<AppUpdateState>(() => getAppUpdateState());
  const [hidden, setHidden] = useState(false);
  const nativeAndroid = isNativeAndroid();

  useEffect(() => {
    if (!nativeAndroid) return;
    const unsubscribe = subscribeAppUpdater(setUpdate);
    return unsubscribe;
  }, [nativeAndroid]);

  useEffect(() => {
    setHidden(false);
  }, [update.phase, update.latestVersionCode]);

  if (!nativeAndroid || hidden) return null;

  const visiblePhases = ['available', 'downloading', 'ready', 'permission-required', 'error'];
  if (!visiblePhases.includes(update.phase)) return null;

  const versionLabel = update.latestVersionName || (update.latestVersionCode ? `build ${update.latestVersionCode}` : '');

  return (
    <div className="fixed bottom-20 md:bottom-6 right-3 left-3 md:left-auto md:w-[390px] z-[9999]">
      <div className="bg-zinc-950/95 backdrop-blur-xl border border-orange-500/40 rounded-2xl shadow-2xl shadow-black/60 p-4 text-zinc-100">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-400 shrink-0">
            {update.phase === 'ready' ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : update.phase === 'error' ? (
              <AlertTriangle className="w-5 h-5 text-rose-400" />
            ) : (
              <ArrowUpCircle className="w-5 h-5" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-white">
                  {update.phase === 'downloading' && 'Baixando atualização do Life Organizer'}
                  {update.phase === 'available' && 'Nova versão disponível'}
                  {update.phase === 'ready' && 'Atualização pronta para instalar'}
                  {update.phase === 'permission-required' && 'Permissão necessária para instalar'}
                  {update.phase === 'error' && 'Falha na atualização'}
                </p>
                {versionLabel && (
                  <p className="text-[10px] text-orange-300/90 font-mono mt-0.5 truncate">
                    Versão {versionLabel}
                  </p>
                )}
              </div>
              <button
                onClick={() => setHidden(true)}
                title="Fechar aviso"
                className="p-1 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {update.phase === 'downloading' && (
              <div className="mt-2.5 space-y-1.5">
                <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-orange-500 to-amber-400 transition-all duration-300"
                    style={{ width: `${Math.max(4, update.progress)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono">
                  <span>{update.totalBytes > 0 ? `${formatBytes(update.downloadedBytes)} / ${formatBytes(update.totalBytes)}` : 'Conectando ao GitHub...'}</span>
                  <span>{update.totalBytes > 0 ? `${update.progress.toFixed(0)}%` : ''}</span>
                </div>
              </div>
            )}

            {update.phase === 'available' && (
              <p className="text-[11px] text-zinc-400 mt-1.5 leading-relaxed">
                Uma nova versão do APK está disponível no repositório.
              </p>
            )}

            {update.phase === 'ready' && (
              <p className="text-[11px] text-zinc-400 mt-1.5 leading-relaxed">
                Download concluído. Toque em instalar e confirme no Android para atualizar sem perder seus dados.
              </p>
            )}

            {update.phase === 'permission-required' && (
              <p className="text-[11px] text-zinc-400 mt-1.5 leading-relaxed">
                Nas configurações do Android, ative "Instalar apps desconhecidos" para o Life Organizer. Depois volte e toque em "Já permiti".
              </p>
            )}

            {update.phase === 'error' && (
              <p className="text-[11px] text-rose-300 mt-1.5 leading-relaxed">
                {update.error || 'Não foi possível verificar a atualização.'}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 mt-3">
              {update.phase === 'available' && (
                <button
                  onClick={() => downloadUpdateManually()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-zinc-950 text-[11px] font-bold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> Baixar atualização
                </button>
              )}
              {update.phase === 'ready' && (
                <button
                  onClick={() => installDownloadedUpdate()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-zinc-950 text-[11px] font-bold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> Instalar agora
                </button>
              )}
              {update.phase === 'permission-required' && (
                <>
                  <button
                    onClick={() => openInstallPermissionSettings()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-zinc-950 text-[11px] font-bold transition-colors"
                  >
                    <Settings className="w-3.5 h-3.5" /> Abrir ajustes
                  </button>
                  <button
                    onClick={() => recheckInstallPermission()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Já permiti
                  </button>
                </>
              )}
              {update.phase === 'error' && (
                <button
                  onClick={() => checkForUpdate({ manual: true, autoDownload: true })}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Tentar novamente
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AppUpdateBanner;
