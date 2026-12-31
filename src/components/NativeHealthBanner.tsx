import React, { useEffect, useState } from 'react';
import { AlertTriangle, BatteryCharging, Clock, X } from 'lucide-react';
import {
  getNativeNotificationStatus,
  isNativeAndroid,
  NativeNotificationStatus,
  openBatteryOptimizationSettings,
  requestNativeExactAlarmPermission
} from '../lib/nativeNotifications';

const DISMISS_KEY = 'planner_native_health_dismissed_at';
const DISMISS_MS = 12 * 60 * 60 * 1000;

/**
 * Android helper banner shown when notifications are allowed but exact alarms
 * or battery optimization may delay/block scheduled reminders.
 */
export const NativeHealthBanner: React.FC = () => {
  const [status, setStatus] = useState<NativeNotificationStatus | null>(null);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return Date.now() - at < DISMISS_MS;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let mounted = true;
    const refresh = async () => {
      try {
        const s = await getNativeNotificationStatus();
        if (mounted) setStatus(s);
      } catch {}
    };
    const onHealth = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail && typeof detail === 'object') setStatus(detail);
      else refresh();
    };
    refresh();
    window.addEventListener('planner:native-health', onHealth);
    return () => {
      mounted = false;
      window.removeEventListener('planner:native-health', onHealth);
    };
  }, []);

  if (!isNativeAndroid() || dismissed || !status) return null;
  if (status.permission !== 'granted') return null;

  const exactDenied = status.exactAlarm !== 'granted';
  const batteryLimited = status.batteryOptimizationIgnored === false;
  if (!exactDenied && !batteryLimited) return null;

  const close = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
    setDismissed(true);
  };

  return (
    <div
      className="fixed left-3 right-3 md:left-auto md:w-[390px] z-[9997]"
      style={{ top: 'calc(0.75rem + var(--safe-area-inset-top, env(safe-area-inset-top, 0px)))' }}
    >
      <div className="bg-zinc-950/95 backdrop-blur-xl border border-amber-500/40 rounded-2xl shadow-2xl shadow-black/60 p-4 text-zinc-100 space-y-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-white">Melhore a pontualidade dos alarmes</p>
            <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
              {exactDenied && batteryLimited
                ? 'Permita alarmes exatos e libere o Life Organizer da economia de bateria.'
                : exactDenied
                ? 'Permita "Alarmes e lembretes" para o Life Organizer disparar no horário exato.'
                : 'Libere o Life Organizer da economia de bateria para não atrasar lembretes.'}
            </p>
          </div>
          <button
            onClick={close}
            title="Fechar aviso"
            className="p-1 rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {exactDenied && (
            <button
              onClick={async () => {
                await requestNativeExactAlarmPermission();
                window.dispatchEvent(new Event('planner:resync-alarms'));
                try {
                  setStatus(await getNativeNotificationStatus());
                } catch {}
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-[11px] font-bold transition-colors"
            >
              <Clock className="w-3.5 h-3.5" /> Permitir alarmes exatos
            </button>
          )}
          {batteryLimited && (
            <button
              onClick={() => openBatteryOptimizationSettings()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-semibold transition-colors border border-zinc-700"
            >
              <BatteryCharging className="w-3.5 h-3.5" /> Liberar bateria
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default NativeHealthBanner;
