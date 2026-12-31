import React, { useEffect, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  Settings,
  AlertTriangle,
  Smartphone
} from 'lucide-react';
import { isNativeAndroid } from '../lib/nativeNotifications';
import {
  AppUpdateState,
  UPDATE_REPO_NAME,
  UPDATE_REPO_OWNER,
  checkForUpdate,
  downloadUpdateManually,
  getAppUpdateState,
  installDownloadedUpdate,
  openInstallPermissionSettings,
  recheckInstallPermission,
  setUpdateWifiOnly,
  subscribeAppUpdater
} from '../lib/appUpdater';

export const AppUpdateCard: React.FC = () => {
  const [update, setUpdate] = useState<AppUpdateState>(() => getAppUpdateState());
  const nativeAndroid = isNativeAndroid();

  useEffect(() => {
    if (!nativeAndroid) return;
    const unsubscribe = subscribeAppUpdater(setUpdate);
    return unsubscribe;
  }, [nativeAndroid]);

  if (!nativeAndroid) return null;

  const busy = update.phase === 'checking' || update.phase === 'downloading';
  const versionLabel = update.latestVersionName || (update.latestVersionCode ? `build ${update.latestVersionCode}` : '');

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 text-slate-100 shadow-xl space-y-4 mt-4">
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <ArrowUpCircle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              Atualizações do Aplicativo
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                GitHub APK
              </span>
            </h3>
            <p className="text-[11px] text-slate-400">
              O app verifica automaticamente novas versões publicadas no repositório {UPDATE_REPO_OWNER}/{UPDATE_REPO_NAME} e baixa o APK.
            </p>
          </div>
        </div>
        <button
          onClick={() => checkForUpdate({ manual: true, autoDownload: true })}
          disabled={busy}
          title="Verificar atualizações"
          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
          <span className="text-[10px] text-slate-400 block mb-1">Versão instalada</span>
          <span className="text-xs font-semibold text-slate-200 font-mono">
            {update.currentVersionName || '—'} ({update.currentVersionCode || '—'})
          </span>
        </div>
        <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
          <span className="text-[10px] text-slate-400 block mb-1">Status</span>
          <span className="text-xs font-semibold flex items-center gap-1.5">
            {update.phase === 'checking' && <span className="text-amber-400">Verificando...</span>}
            {update.phase === 'downloading' && <span className="text-amber-400">Baixando {update.progress.toFixed(0)}%</span>}
            {update.phase === 'up-to-date' && (
              <span className="text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Atualizado
              </span>
            )}
            {update.phase === 'ready' && <span className="text-emerald-400">Pronto para instalar</span>}
            {update.phase === 'permission-required' && <span className="text-amber-400">Aguardando permissão</span>}
            {update.phase === 'error' && (
              <span className="text-rose-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Erro
              </span>
            )}
            {update.phase === 'idle' && <span className="text-slate-400">Aguardando verificação</span>}
            {update.phase === 'available' && <span className="text-orange-400">Nova versão {versionLabel}</span>}
          </span>
        </div>
      </div>

      {update.phase === 'downloading' && (
        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-orange-500 to-amber-400 transition-all duration-300"
            style={{ width: `${Math.max(4, update.progress)}%` }}
          />
        </div>
      )}

      {update.lastMessage && update.phase !== 'error' && (
        <p className="text-[11px] text-slate-400 leading-relaxed">{update.lastMessage}</p>
      )}
      {update.phase === 'error' && (
        <p className="text-[11px] text-rose-300 leading-relaxed">{update.error}</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => checkForUpdate({ manual: true, autoDownload: true })}
          disabled={busy}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${busy ? 'animate-spin' : ''}`} />
          Verificar atualizações
        </button>

        {(update.phase === 'available' || update.phase === 'error') && update.apkUrl && (
          <button
            onClick={() => downloadUpdateManually()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-bold transition-colors"
          >
            <Download className="w-3.5 h-3.5" /> Baixar atualização
          </button>
        )}

        {update.phase === 'ready' && (
          <button
            onClick={() => installDownloadedUpdate()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-bold transition-colors"
          >
            <Download className="w-3.5 h-3.5" /> Instalar atualização
          </button>
        )}

        {update.phase === 'permission-required' && (
          <>
            <button
              onClick={() => openInstallPermissionSettings()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-bold transition-colors"
            >
              <Settings className="w-3.5 h-3.5" /> Abrir ajustes
            </button>
            <button
              onClick={() => recheckInstallPermission()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-colors"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Já permiti
            </button>
          </>
        )}
      </div>

      <label className="flex items-start gap-2.5 text-[11px] text-slate-300 border-t border-slate-800/80 pt-3 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={update.wifiOnly === true}
          onChange={(e) => setUpdateWifiOnly(e.target.checked)}
          disabled={update.phase === 'downloading'}
          className="mt-0.5 accent-orange-500"
        />
        <span>
          Baixar atualizações somente no Wi-Fi
          <span className="block text-[10px] text-slate-500">
            Evita consumo de dados móveis. O download fica aguardando uma rede Wi-Fi.
          </span>
        </span>
      </label>

      <div className="flex items-start gap-2 text-[10px] text-slate-500 border-t border-slate-800/80 pt-3">
        <Smartphone className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <p>
          As atualizações mantêm seus dados locais. O APK é conferido por SHA-256 e assinatura antes de instalar.
          Ao instalar, o Android pedirá confirmação do sistema. Se a instalação for bloqueada, permita "Instalar apps desconhecidos" para o Life Organizer.
        </p>
      </div>
    </div>
  );
};

export default AppUpdateCard;
