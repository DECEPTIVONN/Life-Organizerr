import React, { useState, useEffect } from 'react';
import {
  Bell,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Send,
  Clock,
  Smartphone,
  ShieldCheck,
  Info
} from 'lucide-react';
import {
  getPlatformType,
  isIosStandalone,
  requestNotificationPermission as requestWebNotificationPermission,
  getOrRegisterPushSubscription,
  sendImmediateTestPush,
  scheduleTestAlarmInOneMinute,
  fetchPushDiagnostics
} from '../lib/alarmSync';
import { getUserTimezone } from '../lib/alarmBuilder';
import {
  isNativeAndroid,
  isNativePlatform,
  getNativeNotificationStatus,
  requestNativeNotificationPermission,
  requestNativeExactAlarmPermission,
  scheduleNativeTestAlarm,
  sendNativeImmediateNotification,
  openBatteryOptimizationSettings,
  openAppNotificationSettings,
  NativeNotificationStatus
} from '../lib/nativeNotifications';

interface NotificationSettingsProps {
  syncKey?: string;
  onAlarmsSyncRequest?: () => void;
}

export const NotificationSettings: React.FC<NotificationSettingsProps> = ({
  syncKey = 'GUEST',
  onAlarmsSyncRequest
}) => {
  const isNative = isNativePlatform();
  const isAndroidNative = isNativeAndroid();

  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [hasPushSupport, setHasPushSupport] = useState<boolean>(true);
  const [isStandalone, setIsStandalone] = useState<boolean>(false);
  const [swActive, setSwActive] = useState<boolean>(false);
  const [isSubscribed, setIsSubscribed] = useState<boolean>(false);
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [nativeStatus, setNativeStatus] = useState<NativeNotificationStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const platform = getPlatformType();
  const timezone = getUserTimezone();

  const handleOpenBatterySettings = async () => {
    await openBatteryOptimizationSettings();
    setTimeout(() => { loadStatus(); }, 1500);
  };

  const handleOpenSystemNotificationSettings = async () => {
    await openAppNotificationSettings();
    setTimeout(() => { loadStatus(); }, 1500);
  };

  const triggerAlarmsResync = () => {
    try {
      window.dispatchEvent(new Event('planner:resync-alarms'));
      window.dispatchEvent(new Event('storage'));
    } catch {}
    if (onAlarmsSyncRequest) onAlarmsSyncRequest();
  };

  const loadStatus = async () => {
    if (typeof window === 'undefined') return;

    if (isNative) {
      const status = await getNativeNotificationStatus();
      setNativeStatus(status);
      setPermission(
        status.permission === 'granted' ? 'granted' : status.permission === 'denied' ? 'denied' : 'default'
      );
      setIsSubscribed(status.permission === 'granted');
      return;
    }

    const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    setHasPushSupport(pushSupported);

    if ('Notification' in window) {
      setPermission(Notification.permission);
    }

    setIsStandalone(isIosStandalone());

    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      setSwActive(!!reg?.active);

      if (reg) {
        const sub = await reg.pushManager.getSubscription();
        setIsSubscribed(!!sub);
      }
    }

    const diag = await fetchPushDiagnostics(syncKey);
    setDiagnostics(diag);
  };

  useEffect(() => {
    loadStatus();
  }, [syncKey]);

  const handleEnableNotifications = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      if (isNative) {
        const granted = await requestNativeNotificationPermission();
        if (granted) {
          triggerAlarmsResync();
          setFeedback({
            type: 'success',
            text: 'Notificações nativas ativadas! Os alarmes serão agendados pelo sistema do Android e funcionam com o app fechado.'
          });
        } else {
          setFeedback({
            type: 'error',
            text: 'Permissão de notificações negada. Abra as configurações do Android → Aplicativos → Life Organizer → Notificações para permitir.'
          });
        }
        return;
      }

      const perm = await requestWebNotificationPermission();
      setPermission(perm);

      if (perm === 'granted') {
        const sub = await getOrRegisterPushSubscription();
        setIsSubscribed(!!sub);

        if (sub) {
          if (onAlarmsSyncRequest) onAlarmsSyncRequest();
          setFeedback({
            type: 'success',
            text: 'Notificações ativadas com sucesso! Seu dispositivo está registrado no servidor.'
          });
        } else {
          setFeedback({
            type: 'error',
            text: 'Permissão concedida, mas não foi possível registrar a assinatura Push. Verifique a conexão.'
          });
        }
      } else if (perm === 'denied') {
        setFeedback({
          type: 'error',
          text: 'As notificações foram bloqueadas no navegador. Para reativar, clique no cadeado da barra de endereço e permita notificações.'
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Erro ao ativar notificações.' });
    } finally {
      setLoading(false);
      loadStatus();
    }
  };

  const handleSendTestPush = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      if (isNative) {
        const ok = await sendNativeImmediateNotification(
          'Life Organizer • Notificação de Teste',
          'As notificações nativas do Life Organizer estão funcionando!'
        );
        setFeedback({
          type: ok ? 'success' : 'error',
          text: ok
            ? 'Notificação nativa enviada com sucesso!'
            : 'Não foi possível enviar a notificação. Verifique a permissão de notificações.'
        });
        return;
      }

      const res = await sendImmediateTestPush(syncKey);
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.message
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Falha ao enviar notificação de teste.' });
    } finally {
      setLoading(false);
      loadStatus();
    }
  };

  const handleScheduleTestAlarm = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      if (isNative) {
        const res = await scheduleNativeTestAlarm(60);
        setFeedback({
          type: res.success ? 'success' : 'error',
          text: res.message
        });
        return;
      }

      const res = await scheduleTestAlarmInOneMinute(syncKey);
      setFeedback({
        type: res.success ? 'success' : 'error',
        text: res.message
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Falha ao agendar alarme de teste.' });
    } finally {
      setLoading(false);
      loadStatus();
    }
  };

  const handleExactAlarmPermission = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const granted = await requestNativeExactAlarmPermission();
      triggerAlarmsResync();
      setFeedback({
        type: granted ? 'success' : 'info',
        text: granted
          ? 'Alarmes exatos permitidos! Os lembretes serão disparados no horário exato, inclusive em modo de espera.'
          : 'A permissão de alarmes exatos não foi concedida. Os alarmes continuam funcionando com pequena margem de atraso.'
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Erro ao abrir configuração de alarmes exatos.' });
    } finally {
      setLoading(false);
      loadStatus();
    }
  };

  const handleRepairConnection = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      if (isNative) {
        const granted = await requestNativeNotificationPermission();
        triggerAlarmsResync();
        setFeedback({
          type: granted ? 'success' : 'error',
          text: granted
            ? 'Notificações verificadas e alarmes reagendados no sistema!'
            : 'Permissão de notificações não concedida.'
        });
        return;
      }

      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await sub.unsubscribe().catch(() => {});
        }
      }

      const newSub = await getOrRegisterPushSubscription();
      setIsSubscribed(!!newSub);

      if (onAlarmsSyncRequest) onAlarmsSyncRequest();

      setFeedback({
        type: 'success',
        text: 'Conexão reparada e subscrição renovada com o servidor!'
      });
    } catch (err: any) {
      setFeedback({ type: 'error', text: 'Erro ao reparar conexão: ' + err.message });
    } finally {
      setLoading(false);
      loadStatus();
    }
  };

  const exactAlarmDenied = isAndroidNative && nativeStatus && nativeStatus.exactAlarm !== 'granted';

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-slate-100 shadow-xl space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white flex items-center gap-2">
              {isNative ? 'Notificações Nativas (Android)' : 'Central de Notificações em Segundo Plano'}
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium border ${
                isNative
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
              }`}>
                {isNative ? 'Alarmes do Sistema' : 'VAPID Push'}
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              {isNative
                ? 'Alarmes agendados no próprio Android: disparam com o app fechado, em segundo plano e após reiniciar o celular.'
                : 'Notificações que chegam mesmo com o navegador e o celular fechados ou bloqueados.'}
            </p>
          </div>
        </div>

        <button
          onClick={loadStatus}
          disabled={loading}
          title="Atualizar diagnóstico"
          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Feedback banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-start gap-2.5 border ${
            feedback.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-300'
              : feedback.type === 'error'
              ? 'bg-rose-950/40 border-rose-800/60 text-rose-300'
              : 'bg-blue-950/40 border-blue-800/60 text-blue-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
          ) : feedback.type === 'info' ? (
            <Info className="w-4 h-4 shrink-0 text-blue-400 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
          )}
          <div className="flex-1 leading-relaxed">{feedback.text}</div>
        </div>
      )}

      {/* Diagnostics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {/* Permission */}
        <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
          <span className="text-[11px] text-slate-400 block mb-1">Permissão do Sistema</span>
          <div className="flex items-center gap-1.5">
            {permission === 'granted' ? (
              <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Concedida
              </span>
            ) : permission === 'denied' ? (
              <span className="text-xs font-semibold text-rose-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Bloqueada
              </span>
            ) : (
              <span className="text-xs font-semibold text-amber-400 flex items-center gap-1">
                Pendente
              </span>
            )}
          </div>
        </div>

        {/* Native pending / Web push subscription */}
        {isNative ? (
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
            <span className="text-[11px] text-slate-400 block mb-1">Alarmes agendados no Android</span>
            <div className="flex items-center gap-1.5">
              {(nativeStatus?.pendingCount || 0) > 0 ? (
                <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> {nativeStatus?.pendingCount} agendado(s)
                </span>
              ) : (
                <span className="text-xs font-semibold text-slate-400 flex items-center gap-1">
                  Nenhum alarme pendente
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
            <span className="text-[11px] text-slate-400 block mb-1">Inscrição Push (Servidor)</span>
            <div className="flex items-center gap-1.5">
              {isSubscribed ? (
                <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> Conectado
                </span>
              ) : (
                <span className="text-xs font-semibold text-slate-400 flex items-center gap-1">
                  Desconectado
                </span>
              )}
            </div>
          </div>
        )}

        {/* Timezone / Exact alarm */}
        {isAndroidNative ? (
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
            <span className="text-[11px] text-slate-400 block mb-1">Alarmes exatos</span>
            {nativeStatus?.exactAlarm === 'granted' ? (
              <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Permitido
              </span>
            ) : (
              <span className="text-xs font-semibold text-amber-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> Não permitido
              </span>
            )}
          </div>
        ) : (
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
            <span className="text-[11px] text-slate-400 block mb-1">Fuso Horário IANA</span>
            <span className="text-xs font-medium text-slate-200 truncate block" title={timezone}>
              {timezone}
            </span>
          </div>
        )}

        {/* Pending Alarms in Server / Next alarm native */}
        {isNative ? (
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
            <span className="text-[11px] text-slate-400 block mb-1">Próximo alarme</span>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-400">
                {nativeStatus?.nextFireAt
                  ? new Date(nativeStatus.nextFireAt).toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit'
                    })
                  : '—'}
              </span>
            </div>
          </div>
        ) : (
          <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
            <span className="text-[11px] text-slate-400 block mb-1">Alarmes no Servidor</span>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-400">
                {diagnostics?.pendingAlarmsCount ?? 0} agendado(s)
              </span>
              {diagnostics?.nextFireAt && (
                <span className="text-[10px] text-slate-400" title="Próximo disparo">
                  {new Date(diagnostics.nextFireAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Battery optimization status for Android */}
      {isAndroidNative && nativeStatus && nativeStatus.batteryOptimizationIgnored === false && (
        <div className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-800/40 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-300 space-y-2 flex-1">
            <p className="font-semibold text-amber-200">Libere o Life Organizer da economia de bateria</p>
            <p className="text-slate-400">
              Fabricantes como Xiaomi, Samsung e Motorola podem atrasar ou cancelar alarmes com o app fechado.
              Toque abaixo e escolha "Sem restrições" (ou "Não otimizar").
            </p>
            <button
              onClick={handleOpenBatterySettings}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/30 text-[11px] font-semibold transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" /> Abrir configurações de bateria
            </button>
          </div>
        </div>
      )}

      {isAndroidNative && nativeStatus && nativeStatus.batteryOptimizationIgnored === true && (
        <div className="p-2.5 rounded-xl bg-emerald-950/20 border border-emerald-800/40 text-[11px] text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5" /> Bateria: o Life Organizer está livre de otimização.
        </div>
      )}

      {/* Exact alarm warning for Android */}
      {exactAlarmDenied && permission === 'granted' && (
        <div className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-800/40 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-300 space-y-2 flex-1">
            <p className="font-semibold text-amber-200">Permita alarmes exatos para máxima pontualidade</p>
            <p className="text-slate-400">
              O Android pode atrasar lembretes no modo de espera se a permissão de "Alarmes e lembretes" não estiver ativa.
              Toque abaixo para abrir a configuração e permitir.
            </p>
            <button
              onClick={handleExactAlarmPermission}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/30 text-[11px] font-semibold transition-colors"
            >
              <Clock className="w-3.5 h-3.5" /> Permitir alarmes exatos
            </button>
          </div>
        </div>
      )}

      {/* Primary Actions */}
      <div className="flex flex-wrap items-center gap-3">
        {permission !== 'granted' || !isSubscribed ? (
          <button
            onClick={handleEnableNotifications}
            disabled={loading || (!hasPushSupport && !isNative)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs shadow-lg shadow-amber-500/20 transition-all cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {isNative ? 'Ativar Notificações Nativas' : 'Ativar Notificações no Aparelho'}
          </button>
        ) : (
          <>
            <button
              onClick={handleSendTestPush}
              disabled={loading}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-medium border border-slate-700 transition-colors"
            >
              <Send className="w-3.5 h-3.5 text-amber-400" />
              Enviar Teste Imediato
            </button>

            <button
              onClick={handleScheduleTestAlarm}
              disabled={loading}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white text-xs font-medium border border-slate-700 transition-colors"
            >
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              Testar Alarme Agendado (+1 min)
            </button>

            <button
              onClick={handleRepairConnection}
              disabled={loading}
              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-800/60 hover:bg-slate-700/60 text-slate-400 hover:text-slate-200 text-xs font-medium border border-slate-800 transition-colors ml-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {isNative ? 'Reagendar Alarmes' : 'Reparar Conexão'}
            </button>
          </>
        )}
      </div>

      {/* Platform Instructions */}
      <div className="border-t border-slate-800/80 pt-4 space-y-3">
        {isNative && (
          <div className="p-3.5 rounded-xl bg-emerald-950/20 border border-emerald-800/40 flex items-start gap-3">
            <Smartphone className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-300 space-y-1">
              <p className="font-semibold text-emerald-200">Notificações nativas do aplicativo</p>
              <p className="text-slate-400">
                Tarefas do checklist, rotina, lembretes, timers, pomodoro, notas, agenda, Meu Dia e revisões são
                agendados diretamente no sistema operacional. Eles continuam funcionando com o Life Organizer fechado e
                são restaurados após reiniciar o aparelho.
              </p>
            </div>
          </div>
        )}

        {platform === 'ios' && !isNative && (
          <div className="p-3.5 rounded-xl bg-blue-950/20 border border-blue-800/40 flex items-start gap-3">
            <Smartphone className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-300 space-y-1">
              <p className="font-semibold text-blue-200">Requisito para iPhone / iPad (iOS 16.4+):</p>
              <p className="text-slate-400">
                O iOS só permite notificações com o site fechado se ele estiver instalado como app: toque em{' '}
                <strong className="text-white">Compartilhar</strong> no Safari e selecione{' '}
                <strong className="text-white">"Adicionar à Tela de Início"</strong>. Abra o app pelo ícone criado antes de ativar as notificações.
              </p>
            </div>
          </div>
        )}

        {isAndroidNative && permission !== 'granted' && (
          <div className="p-3.5 rounded-xl bg-rose-950/20 border border-rose-800/40 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-300 space-y-2 flex-1">
              <p className="font-semibold text-rose-200">Notificações bloqueadas no Android</p>
              <p className="text-slate-400">
                Sem a permissão de notificações, nenhum alarme pode aparecer. Abra as configurações do sistema e permita notificações para o Life Organizer.
              </p>
              <button
                onClick={handleOpenSystemNotificationSettings}
                disabled={loading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-500/30 text-[11px] font-semibold transition-colors"
              >
                <Bell className="w-3.5 h-3.5" /> Abrir configurações de notificações
              </button>
            </div>
          </div>
        )}

        {platform === 'android' && (
          <div className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-800/40 flex items-start gap-3">
            <Smartphone className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-300 space-y-1">
              <p className="font-semibold text-amber-200">Dica para Android (Xiaomi, Samsung, Motorola):</p>
              <p className="text-slate-400">
                Para evitar que a economia de bateria do fabricante atrase alarmes: abra as configurações do aparelho, vá em{' '}
                <strong className="text-white">Aplicativos → Life Organizer → Bateria</strong> e selecione{' '}
                <strong className="text-white">"Sem restrições"</strong>.
              </p>
            </div>
          </div>
        )}

        {platform === 'windows' && (
          <div className="p-3.5 rounded-xl bg-slate-950/40 border border-slate-800/80 flex items-start gap-3">
            <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-300 space-y-1">
              <p className="font-semibold text-slate-200">Dica para Windows (Chrome / Edge):</p>
              <p className="text-slate-400">
                Certifique-se de que a opção <strong className="text-white">"Continuar executando aplicativos em segundo plano"</strong> está ativa nas configurações do navegador para receber avisos mesmo sem nenhuma janela aberta.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
