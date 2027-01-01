// Live timer notifications for the Android APK.
//
// The native foreground service (TimerForegroundService.java) shows an ongoing
// notification that updates every second for quick timers, scheduled alerts and
// Pomodoro sessions, with Pause/Resume, +5 min and Complete actions. It also
// vibrates when the time finishes and sends the resulting state changes back to
// JavaScript through events so the reminders list stays in sync.
import { PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { isNativeAndroid } from './nativeNotifications';

export interface LiveTimerSpec {
  id: string;
  sessionKey: number;
  mode: 'timer' | 'pomodoro' | 'cronometer';
  title: string;
  body?: string;
  category?: string;
  targetAt: number;
  paused: boolean;
  pausedRemainMs?: number;
  durationMs?: number;
  phase?: 'focus' | 'break';
  phaseEndAt?: number;
  phasePausedRemainMs?: number;
  cycle?: number;
  totalCycles?: number;
  focusMinutes?: number;
  breakMinutes?: number;
  scheduledTime?: string;
  scheduledDate?: string;
}

export interface LiveTimerEvent {
  eid?: string;
  type: 'finished' | 'complete' | 'phase' | 'pause' | 'resume' | 'add5';
  id: string;
  mode?: string;
  phase?: 'focus' | 'break';
  cycle?: number;
  phaseEndAt?: number;
  targetAt?: number;
  remainingMs?: number;
  phaseRemainingMs?: number;
}

interface LiveTimerPlugin {
  syncTimers(options: { timers: LiveTimerSpec[] }): Promise<{ available: boolean; active?: boolean }>;
  consumePendingActions(): Promise<{ actions: LiveTimerEvent[] }>;
  addListener(
    eventName: 'timerEvent',
    listenerFunc: (event: LiveTimerEvent) => void
  ): Promise<PluginListenerHandle>;
}

const LiveTimer = registerPlugin<LiveTimerPlugin>('LiveTimer');

let liveServiceActive = false;
let liveEventHandler: ((event: LiveTimerEvent) => void) | null = null;
let liveListener: PluginListenerHandle | null = null;

/**
 * True when the Android live timer foreground service is available (notification
 * permission granted). When true, the native service owns countdown/phase
 * transitions for active timers so the JS ticker does not duplicate them.
 */
export function isLiveTimerServiceActive(): boolean {
  return liveServiceActive;
}

export function buildLiveTimerSpecs(reminders: any[]): LiveTimerSpec[] {
  const specs: LiveTimerSpec[] = [];
  if (!Array.isArray(reminders)) return specs;
  const now = Date.now();

  for (const r of reminders) {
    if (!r || r.status !== 'active' || !r.id) continue;
    if (r.mode !== 'timer' && r.mode !== 'pomodoro' && r.mode !== 'cronometer') continue;

    let targetAt = 0;
    if (r.mode === 'cronometer') {
      if (r.scheduledDate && r.scheduledTime) {
        const parsed = new Date(`${r.scheduledDate}T${r.scheduledTime}:00`).getTime();
        if (!isNaN(parsed)) targetAt = parsed;
      }
      if (!targetAt && r.targetTimestamp) targetAt = Number(r.targetTimestamp);
    } else if (r.targetTimestamp) {
      targetAt = Number(r.targetTimestamp);
    }

    if (r.paused) {
      const remainMs = Number(r.remainingSecondsWhenPaused);
      if (targetAt <= 0 && !(remainMs > 0)) continue;
    } else if (targetAt <= 0) {
      continue;
    }

    const sessionKey = Number(r.targetTimestamp) || targetAt;
    const spec: LiveTimerSpec = {
      id: String(r.id),
      sessionKey,
      mode: r.mode,
      title: String(r.title || (r.mode === 'pomodoro' ? 'Sessão Pomodoro' : r.mode === 'timer' ? 'Timer Rápido' : 'Alerta Agendado')),
      body: r.description ? String(r.description) : '',
      category: r.category ? String(r.category) : '',
      targetAt,
      paused: !!r.paused,
      durationMs: r.durationSeconds ? Math.max(0, Number(r.durationSeconds)) * 1000 : 0
    };

    if (r.paused) {
      const remain = Number(r.remainingSecondsWhenPaused);
      spec.pausedRemainMs = remain > 0 ? remain * 1000 : Math.max(0, targetAt - now);
      if (r.mode === 'pomodoro') {
        const phaseRemain = Number(r.pomodoroPhaseRemainingSeconds);
        spec.phasePausedRemainMs = phaseRemain > 0
          ? phaseRemain * 1000
          : Math.max(0, (Number(r.pomodoroPhaseEndTimestamp) || targetAt) - now);
      }
      if (targetAt <= 0) {
        spec.targetAt = now + (spec.pausedRemainMs || 0);
      }
    }

    if (r.mode === 'pomodoro') {
      spec.phase = r.pomodoroCurrentPhase === 'break' ? 'break' : 'focus';
      spec.phaseEndAt = Number(r.pomodoroPhaseEndTimestamp) || 0;
      spec.cycle = Number(r.pomodoroCurrentCycle) || 1;
      spec.totalCycles = Number(r.pomodoroTotalCycles) || 1;
      spec.focusMinutes = Number(r.pomodoroFocusMinutes) || 25;
      spec.breakMinutes = Number(r.pomodoroBreakMinutes) || 5;
    }

    if (r.mode === 'cronometer') {
      spec.scheduledTime = r.scheduledTime ? String(r.scheduledTime) : '';
      spec.scheduledDate = r.scheduledDate ? String(r.scheduledDate) : '';
      spec.cycle = 1;
      spec.totalCycles = 1;
    }

    specs.push(spec);
    if (specs.length >= 8) break;
  }

  return specs;
}

/**
 * Sends the current active timers to the native foreground service. Returns true
 * when the service is available to own live notifications (permission granted).
 */
export async function syncNativeLiveTimers(reminders: any[] | undefined, enabled: boolean): Promise<boolean> {
  if (!isNativeAndroid()) {
    liveServiceActive = false;
    return false;
  }

  if (!enabled) {
    liveServiceActive = false;
    try {
      await LiveTimer.syncTimers({ timers: [] });
    } catch {}
    return false;
  }

  const specs = buildLiveTimerSpecs(reminders || []);
  try {
    const result = await LiveTimer.syncTimers({ timers: specs });
    liveServiceActive = !!result?.available;
    return liveServiceActive;
  } catch (err) {
    liveServiceActive = false;
    console.warn('[Life Organizer Native] Live timer sync failed:', err);
    return false;
  }
}

export async function attachLiveTimerListener(onEvent: (event: LiveTimerEvent) => void): Promise<void> {
  liveEventHandler = onEvent;
  if (!isNativeAndroid() || liveListener) return;
  try {
    liveListener = await LiveTimer.addListener('timerEvent', (event: any) => {
      if (liveEventHandler && event && typeof event.type === 'string' && typeof event.id === 'string') {
        liveEventHandler(event as LiveTimerEvent);
      }
    });
  } catch (err) {
    console.warn('[Life Organizer Native] Could not attach live timer listener:', err);
  }
}

export async function consumePendingLiveTimerActions(): Promise<LiveTimerEvent[]> {
  if (!isNativeAndroid()) return [];
  try {
    const result = await LiveTimer.consumePendingActions();
    const actions = Array.isArray(result?.actions) ? result.actions : [];
    return actions.filter((a: any) => a && typeof a.type === 'string' && typeof a.id === 'string');
  } catch {
    return [];
  }
}
