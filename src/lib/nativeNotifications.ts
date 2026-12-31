// Native Android/iOS notification scheduler backed by @capacitor/local-notifications.
// Alarms are scheduled with the OS AlarmManager, so they fire even when the app is
// closed, in the background, or after a device reboot.
import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import {
  LocalNotifications,
  LocalNotificationSchema,
  Schedule
} from '@capacitor/local-notifications';
import {
  ClientScheduledAlarm,
  getUserTimezone,
  computeNextMonthlyOccurrence
} from './alarmBuilder';

export const ALARM_CHANNEL_ID = 'planner-alarms';
const LAST_SYNC_KEY = 'planner_native_last_sync';
const MAX_NATIVE_NOTIFICATIONS = 250;

export function isNativePlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export async function ensureAlarmChannel(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await LocalNotifications.createChannel({
      id: ALARM_CHANNEL_ID,
      name: 'Alarmes e Lembretes',
      description: 'Lembretes de tarefas, rotina, notas, timers, pomodoro e revisões.',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#f97316'
    });
  } catch (err) {
    console.warn('[Planner Native] Could not create notification channel:', err);
  }
}

export interface NativeNotificationStatus {
  permission: 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' | 'unknown';
  exactAlarm: 'granted' | 'denied' | 'unknown';
  pendingCount: number;
  nextFireAt: number | null;
  lastSyncAt: number | null;
}

export async function getNativeNotificationStatus(): Promise<NativeNotificationStatus> {
  const status: NativeNotificationStatus = {
    permission: 'unknown',
    exactAlarm: 'unknown',
    pendingCount: 0,
    nextFireAt: null,
    lastSyncAt: null
  };

  try {
    const saved = localStorage.getItem(LAST_SYNC_KEY);
    if (saved) status.lastSyncAt = Number(saved) || null;
  } catch {}

  if (!isNativePlatform()) return status;

  try {
    const perm = await LocalNotifications.checkPermissions();
    status.permission = (perm.display as any) || 'unknown';
  } catch {}

  if (isNativeAndroid()) {
    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      status.exactAlarm = (exact.exact_alarm as any) || 'unknown';
    } catch {
      status.exactAlarm = 'granted';
    }
  } else {
    status.exactAlarm = 'granted';
  }

  try {
    const pending = await LocalNotifications.getPending();
    const notifications = pending.notifications || [];
    status.pendingCount = notifications.length;
    let next: number | null = null;
    for (const n of notifications) {
      const at: any = n.schedule?.at;
      if (at) {
        const ms = at instanceof Date ? at.getTime() : new Date(at).getTime();
        if (!isNaN(ms) && (next === null || ms < next)) {
          next = ms;
        }
      }
    }
    status.nextFireAt = next;
  } catch {}

  return status;
}

export async function requestNativeNotificationPermission(): Promise<boolean> {
  if (!isNativePlatform()) return false;
  await ensureAlarmChannel();
  try {
    const result = await LocalNotifications.requestPermissions();
    return result.display === 'granted';
  } catch (err) {
    console.warn('[Planner Native] Permission request failed:', err);
    return false;
  }
}

export async function requestNativeExactAlarmPermission(): Promise<boolean> {
  if (!isNativeAndroid()) return true;
  try {
    const result = await LocalNotifications.changeExactNotificationSetting();
    return result.exact_alarm === 'granted';
  } catch (err) {
    console.warn('[Planner Native] Exact alarm setting request failed:', err);
    return false;
  }
}

/**
 * Deterministic positive 32-bit id for a string key.
 */
function hashKey(key: string): number {
  let hash = 5381;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) + hash + key.charCodeAt(i)) | 0;
  }
  return (hash & 0x7fffffff) % 2100000000 + 1;
}

function parseRecurrence(raw?: string | null): any | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function parseHHMM(time?: string): { hour: number; minute: number } | null {
  if (!time || typeof time !== 'string' || !time.includes(':')) return null;
  const [h, m] = time.split(':').map((v) => parseInt(v, 10));
  if (isNaN(h) || isNaN(m)) return null;
  return { hour: h, minute: m };
}

interface NativeEntryDraft {
  idKey: string;
  title: string;
  body: string;
  extra: Record<string, any>;
  schedule: Schedule;
  exact: boolean;
}

function makeExtra(alarm: ClientScheduledAlarm): Record<string, any> {
  return {
    url: alarm.url,
    alarmId: alarm.id,
    tag: alarm.tag,
    kind: alarm.kind
  };
}

function buildOneShotDraft(
  idKey: string,
  alarm: ClientScheduledAlarm,
  fireAt: number,
  exactGranted: boolean
): NativeEntryDraft | null {
  if (!fireAt || fireAt <= Date.now()) return null;
  return {
    idKey,
    title: alarm.title,
    body: alarm.body || 'Lembrete agendado',
    extra: makeExtra(alarm),
    schedule: {
      at: new Date(fireAt),
      allowWhileIdle: true
    },
    exact: exactGranted
  };
}

function buildCronDraft(
  idKey: string,
  alarm: ClientAlarmForDraft,
  on: { weekday?: number; day?: number; hour: number; minute: number },
  exactGranted: boolean
): NativeEntryDraft {
  return {
    idKey,
    title: alarm.title,
    body: alarm.body || 'Lembrete agendado',
    extra: makeExtra(alarm as ClientScheduledAlarm),
    schedule: {
      on,
      allowWhileIdle: true
    },
    exact: exactGranted
  };
}

type ClientAlarmForDraft = Pick<ClientScheduledAlarm, 'id' | 'title' | 'body' | 'url' | 'tag' | 'kind'>;

function buildDraftsForAlarm(alarm: ClientScheduledAlarm, exactGranted: boolean): NativeEntryDraft[] {
  const drafts: NativeEntryDraft[] = [];
  const recurrence = parseRecurrence(alarm.recurrence);
  const tz = alarm.timezone || getUserTimezone();

  if (!recurrence) {
    const d = buildOneShotDraft(alarm.id, alarm, alarm.fireAt, exactGranted);
    if (d) drafts.push(d);
    return drafts;
  }

  const time = parseHHMM(recurrence.time);
  const freq = recurrence.freq;

  if (freq === 'daily' && time) {
    drafts.push(
      buildCronDraft(
        alarm.id,
        alarm,
        { hour: time.hour, minute: time.minute },
        exactGranted
      )
    );
    return drafts;
  }

  if (freq === 'weekly' && time) {
    const days: number[] = Array.isArray(recurrence.byDay) && recurrence.byDay.length > 0
      ? recurrence.byDay
      : [0];
    days.forEach((jsDay) => {
      const normalized = ((Number(jsDay) % 7) + 7) % 7;
      drafts.push(
        buildCronDraft(
          days.length > 1 ? `${alarm.id}-d${normalized}` : alarm.id,
          alarm,
          { weekday: normalized + 1, hour: time.hour, minute: time.minute },
          exactGranted
        )
      );
    });
    return drafts;
  }

  if (freq === 'workdays' && time) {
    // Monday (1) to Friday (5) in JS day numbering -> plugin weekday 2..6
    for (let jsDay = 1; jsDay <= 5; jsDay++) {
      drafts.push(
        buildCronDraft(
          `${alarm.id}-d${jsDay}`,
          alarm,
          { weekday: jsDay + 1, hour: time.hour, minute: time.minute },
          exactGranted
        )
      );
    }
    return drafts;
  }

  if (freq === 'monthly' && time) {
    const dayOfMonth = Math.max(1, Math.min(31, Number(recurrence.dayOfMonth) || 1));
    if (dayOfMonth <= 28) {
      drafts.push(
        buildCronDraft(
          alarm.id,
          alarm,
          { day: dayOfMonth, hour: time.hour, minute: time.minute },
          exactGranted
        )
      );
    } else {
      // Days 29-31 do not exist in every month: schedule the next 12 real occurrences.
      let cursor = Date.now();
      for (let i = 0; i < 12; i++) {
        const next = computeNextMonthlyOccurrence('specific_day', dayOfMonth, recurrence.time, cursor, tz);
        if (!next) break;
        const d = buildOneShotDraft(`${alarm.id}-m${i}`, alarm, next, exactGranted);
        if (d) drafts.push(d);
        cursor = next;
      }
    }
    return drafts;
  }

  if (freq === 'monthly-review' && time) {
    const timingType = recurrence.timingType || 'last_day';
    const dayOfMonth = Number(recurrence.dayOfMonth) || 30;
    let cursor = Date.now();
    for (let i = 0; i < 12; i++) {
      const next = computeNextMonthlyOccurrence(timingType, dayOfMonth, recurrence.time, cursor, tz);
      if (!next) break;
      const d = buildOneShotDraft(`${alarm.id}-m${i}`, alarm, next, exactGranted);
      if (d) drafts.push(d);
      cursor = next;
    }
    return drafts;
  }

  // Unknown recurrence: fallback to next known occurrence
  const fallback = buildOneShotDraft(alarm.id, alarm, alarm.fireAt, exactGranted);
  if (fallback) drafts.push(fallback);
  return drafts;
}

function toNativeNotification(draft: NativeEntryDraft, numericId: number): LocalNotificationSchema {
  return {
    id: numericId,
    title: draft.title,
    body: draft.body,
    largeBody: draft.body,
    channelId: ALARM_CHANNEL_ID,
    autoCancel: true,
    foreground: true,
    isExactNotification: draft.exact,
    extra: draft.extra,
    schedule: draft.schedule
  };
}

/**
 * Replaces all pending native alarms with the provided alarm set.
 * Must be called on every relevant data change so cancelled/completed items disappear.
 * Calls are serialized so rapid state changes never interleave cancel/schedule operations.
 */
let nativeScheduleChain: Promise<boolean> = Promise.resolve(false);

export function scheduleNativeAlarms(alarms: ClientScheduledAlarm[]): Promise<boolean> {
  const run = nativeScheduleChain.catch(() => false).then(() => doScheduleNativeAlarms(alarms));
  nativeScheduleChain = run;
  return run;
}

async function doScheduleNativeAlarms(alarms: ClientScheduledAlarm[]): Promise<boolean> {
  if (!isNativePlatform()) return false;

  try {
    await ensureAlarmChannel();
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      return false;
    }

    let exactGranted = true;
    if (isNativeAndroid()) {
      try {
        const exact = await LocalNotifications.checkExactNotificationSetting();
        exactGranted = exact.exact_alarm === 'granted';
      } catch {
        exactGranted = false;
      }
    }

    const drafts: NativeEntryDraft[] = [];
    for (const alarm of alarms) {
      const alarmDrafts = buildDraftsForAlarm(alarm, exactGranted);
      drafts.push(...alarmDrafts);
      if (drafts.length >= MAX_NATIVE_NOTIFICATIONS) break;
    }

    const usedIds = new Set<number>();
    const notifications: LocalNotificationSchema[] = drafts
      .slice(0, MAX_NATIVE_NOTIFICATIONS)
      .map((draft) => {
        let numericId = hashKey(draft.idKey);
        while (usedIds.has(numericId)) {
          numericId = (numericId % 2100000000) + 1;
          if (numericId <= 0) numericId = 1;
        }
        usedIds.add(numericId);
        return toNativeNotification(draft, numericId);
      });

    // Clear previous alarms (pending + delivered records managed by schedule ids)
    try {
      const pending = await LocalNotifications.getPending();
      const pendingIds = (pending.notifications || []).map((n) => ({ id: n.id }));
      if (pendingIds.length > 0) {
        await LocalNotifications.cancel({ notifications: pendingIds });
      }
    } catch (err) {
      console.warn('[Planner Native] Could not clear previous alarms:', err);
    }

    if (notifications.length > 0) {
      const result = await LocalNotifications.schedule({ notifications });
      if (result?.warning) {
        console.warn('[Planner Native] Scheduled with warning:', result.warning);
      }
    }

    try {
      localStorage.setItem(LAST_SYNC_KEY, String(Date.now()));
    } catch {}

    return true;
  } catch (err) {
    console.error('[Planner Native] Failed to schedule native alarms:', err);
    return false;
  }
}

let immediateCounter = 0;

export async function sendNativeImmediateNotification(
  title: string,
  body?: string,
  options?: { tag?: string; extra?: Record<string, any> }
): Promise<boolean> {
  if (!isNativePlatform()) return false;
  try {
    await ensureAlarmChannel();
    let perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      const requested = await requestNativeNotificationPermission();
      if (!requested) return false;
    }

    immediateCounter = (immediateCounter + 1) % 1000;
    const numericId = 2000000000 + immediateCounter;
    await LocalNotifications.schedule({
      notifications: [
        {
          id: numericId,
          title,
          body: body || 'Notificação do Planner',
          largeBody: body,
          channelId: ALARM_CHANNEL_ID,
          autoCancel: true,
          foreground: true,
          extra: {
            url: options?.extra?.url || '/',
            tag: options?.tag || `immediate-${numericId}`,
            ...(options?.extra || {})
          }
        }
      ]
    });
    return true;
  } catch (err) {
    console.error('[Planner Native] Immediate notification failed:', err);
    return false;
  }
}

export async function scheduleNativeTestAlarm(seconds = 60): Promise<{ success: boolean; message: string }> {
  if (!isNativePlatform()) {
    return { success: false, message: 'Teste nativo disponível apenas no aplicativo Android.' };
  }
  try {
    const granted = await requestNativeNotificationPermission();
    if (!granted) {
      return { success: false, message: 'Permissão de notificações negada. Ative nas configurações do aparelho.' };
    }
    await ensureAlarmChannel();

    let exactGranted = true;
    if (isNativeAndroid()) {
      try {
        const exact = await LocalNotifications.checkExactNotificationSetting();
        exactGranted = exact.exact_alarm === 'granted';
      } catch {
        exactGranted = false;
      }
    }

    const fireAt = Date.now() + Math.max(5, seconds) * 1000;
    await LocalNotifications.schedule({
      notifications: [
        {
          id: 2099999990,
          title: 'Planner • Alarme de Teste',
          body: `Este alarme foi agendado pelo sistema nativo para daqui a ${Math.round(Math.max(5, seconds) / 60 * 10) / 10} min. Funciona com o app fechado.`,
          largeBody: 'Este alarme foi agendado pelo sistema nativo e funciona com o aplicativo fechado ou em segundo plano.',
          channelId: ALARM_CHANNEL_ID,
          autoCancel: true,
          foreground: true,
          extra: {
            url: '/#lembretes',
            alarmId: 'native-test',
            kind: 'reminder',
            tag: 'native-test'
          },
          isExactNotification: exactGranted,
          schedule: {
            at: new Date(fireAt),
            allowWhileIdle: true
          }
        }
      ]
    });

    return {
      success: true,
      message: 'Alarme de teste agendado! Você pode fechar ou bloquear o celular agora.'
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Falha ao agendar alarme de teste nativo.' };
  }
}

export interface NativeNavigationDetail {
  url: string;
  alarmId?: string;
  kind?: string;
  source: 'native-notification';
}

let navigationListener: PluginListenerHandle | null = null;

export async function attachNativeNotificationNavigation(): Promise<void> {
  if (!isNativePlatform()) return;
  if (navigationListener) return;

  try {
    navigationListener = await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const extra = (action.notification?.extra || {}) as Record<string, any>;
      const url: string = extra.url || '/';
      try {
        window.dispatchEvent(
          new CustomEvent<NativeNavigationDetail>('planner:navigate', {
            detail: {
              url,
              alarmId: extra.alarmId,
              kind: extra.kind,
              source: 'native-notification'
            }
          })
        );
      } catch (err) {
        console.warn('[Planner Native] Navigation dispatch failed:', err);
      }
    });
  } catch (err) {
    console.warn('[Planner Native] Could not attach notification listener:', err);
  }
}
