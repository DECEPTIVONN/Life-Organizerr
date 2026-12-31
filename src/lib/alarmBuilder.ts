import { DateTime } from 'luxon';

export interface ClientScheduledAlarm {
  id: string;
  fireAt: number; // UTC epoch ms
  title: string;
  body?: string;
  kind: 'task' | 'routine' | 'pomodoro' | 'timer' | 'reminder' | 'calendar' | 'note' | 'myday' | 'review';
  url: string;
  tag: string;
  recurrence?: string | null;
  timezone: string;
  version?: number;
}

export interface ReviewAlarmSettings {
  weeklyReview?: {
    enabled: boolean;
    dayOfWeek: number; // 0 = Sunday ... 6 = Saturday
    time: string; // HH:mm
  };
  monthlyReview?: {
    enabled: boolean;
    timingType: 'last_day' | 'first_day_next' | 'specific_day';
    dayOfMonth: number;
    time: string; // HH:mm
  };
}

export function getUserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
  } catch {
    return 'America/Sao_Paulo';
  }
}

function parseTime(timeStr?: string): { hour: number; minute: number } | null {
  if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return null;
  const [hStr, mStr] = timeStr.split(':');
  const hour = parseInt(hStr, 10);
  const minute = parseInt(mStr, 10);
  if (isNaN(hour) || isNaN(minute)) return null;
  return { hour, minute };
}

/**
 * Computes next UTC epoch timestamp for a given HH:MM time, optional YYYY-MM-DD date or dayOfWeek.
 */
export function computeNextFireAt(
  timeStr: string,
  dateStr?: string,
  dayOfWeek?: number,
  timeZone?: string
): number | null {
  const parsed = parseTime(timeStr);
  if (!parsed) return null;
  const { hour: h, minute: m } = parsed;

  const tz = timeZone || getUserTimezone();
  const now = DateTime.now().setZone(tz);

  if (dateStr && dateStr.includes('-')) {
    const cleanDate = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
    const [y, mon, d] = cleanDate.split('-').map(Number);
    if (y && mon && d) {
      const target = DateTime.fromObject(
        { year: y, month: mon, day: d, hour: h, minute: m, second: 0, millisecond: 0 },
        { zone: tz }
      );
      if (target.isValid) return target.toMillis();
    }
  }

  if (dayOfWeek !== undefined && dayOfWeek !== null && dayOfWeek >= 0) {
    // 0 = Sunday, 1 = Monday ... 6 = Saturday in JS
    // Luxon: 1 = Monday ... 7 = Sunday
    const normalized = ((dayOfWeek % 7) + 7) % 7;
    const luxonTargetWeekday = normalized === 0 ? 7 : normalized;
    let target = now.set({ hour: h, minute: m, second: 0, millisecond: 0 });

    let daysToAdd = (luxonTargetWeekday - target.weekday + 7) % 7;
    if (daysToAdd === 0 && target.toMillis() <= now.toMillis()) {
      daysToAdd = 7;
    }
    target = target.plus({ days: daysToAdd });
    return target.toMillis();
  }

  // Daily occurrence: today or tomorrow
  let target = now.set({ hour: h, minute: m, second: 0, millisecond: 0 });
  if (target.toMillis() <= now.toMillis()) {
    target = target.plus({ days: 1 });
  }

  return target.toMillis();
}

/**
 * Next occurrence on weekdays (Monday-Friday) at HH:mm.
 */
export function computeNextWorkdayFireAt(timeStr: string, timeZone?: string): number | null {
  const parsed = parseTime(timeStr);
  if (!parsed) return null;
  const tz = timeZone || getUserTimezone();
  const now = DateTime.now().setZone(tz);
  let target = now.set({ hour: parsed.hour, minute: parsed.minute, second: 0, millisecond: 0 });
  if (target.toMillis() <= now.toMillis()) {
    target = target.plus({ days: 1 });
  }
  while (target.weekday > 5) {
    target = target.plus({ days: 1 });
  }
  return target.toMillis();
}

/**
 * Next monthly occurrence strictly after `afterMs` for monthly review timing rules.
 */
export function computeNextMonthlyOccurrence(
  timingType: 'last_day' | 'first_day_next' | 'specific_day',
  dayOfMonth: number,
  timeStr: string,
  afterMs: number,
  timeZone?: string
): number | null {
  const parsed = parseTime(timeStr);
  if (!parsed) return null;
  const tz = timeZone || getUserTimezone();
  let cursor = DateTime.fromMillis(afterMs, { zone: tz });

  const buildForMonth = (base: DateTime): DateTime => {
    let target: DateTime;
    if (timingType === 'last_day') {
      target = base.endOf('month').set({ hour: parsed.hour, minute: parsed.minute, second: 0, millisecond: 0 });
    } else if (timingType === 'first_day_next') {
      target = base.startOf('month').set({ day: 1, hour: parsed.hour, minute: parsed.minute, second: 0, millisecond: 0 });
    } else {
      const safeDay = Math.max(1, Math.min(31, dayOfMonth || 1));
      const day = Math.min(safeDay, base.daysInMonth || 28);
      target = base.set({ day, hour: parsed.hour, minute: parsed.minute, second: 0, millisecond: 0 });
    }
    return target;
  };

  for (let i = 0; i < 24; i++) {
    const candidate = buildForMonth(cursor);
    if (candidate.isValid && candidate.toMillis() > afterMs) {
      return candidate.toMillis();
    }
    cursor = cursor.plus({ months: 1 }).startOf('month');
  }
  return null;
}

/**
 * Next occurrence for a note that repeats monthly on a specific day of month.
 */
export function computeNextMonthlyDayFireAt(
  timeStr: string,
  dayOfMonth: number,
  timeZone?: string,
  afterMs?: number
): number | null {
  return computeNextMonthlyOccurrence(
    'specific_day',
    dayOfMonth,
    timeStr,
    afterMs ?? Date.now(),
    timeZone
  );
}

function getDayOfWeekFromDate(dateStr?: string): number | undefined {
  if (!dateStr || typeof dateStr !== 'string') return undefined;
  const clean = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
  const parts = clean.includes('/') ? clean.split('/') : clean.split('-');
  if (clean.includes('/') && parts.length === 3) {
    // dd/mm/yyyy
    const d = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]), 12, 0, 0);
    return isNaN(d.getTime()) ? undefined : d.getDay();
  }
  if (parts.length === 3) {
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
    return isNaN(d.getTime()) ? undefined : d.getDay();
  }
  return undefined;
}

function getDayOfMonthFromDate(dateStr?: string): number | undefined {
  if (!dateStr || typeof dateStr !== 'string') return undefined;
  const clean = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
  if (clean.includes('/')) {
    const parts = clean.split('/');
    if (parts.length === 3) {
      const day = parseInt(parts[0], 10);
      return isNaN(day) ? undefined : day;
    }
    return undefined;
  }
  const parts = clean.split('-');
  if (parts.length === 3) {
    const day = parseInt(parts[2], 10);
    return isNaN(day) ? undefined : day;
  }
  return undefined;
}

/**
 * Builds the complete list of scheduled alarms across all application modules.
 */
export function buildAllAlarms(
  payload: {
    reminders?: any[];
    dailyTasks?: any[];
    routine?: any[];
    gridRoutine?: Record<string, any>;
    notes?: any[];
    calendarNotes?: any[];
    dailySpaceEnabled?: boolean;
    dailySpaceTime?: string;
    weeklyReviewEnabled?: boolean;
    monthlyReviewEnabled?: boolean;
  } & ReviewAlarmSettings
): ClientScheduledAlarm[] {
  const alarms: ClientScheduledAlarm[] = [];
  const tz = getUserTimezone();
  const now = DateTime.now().setZone(tz);
  const nowMs = now.toMillis();
  const todayStr = now.toFormat('yyyy-MM-dd');

  // 1. Reminders Module (Pomodoro, Countdowns, Specific Reminders)
  if (payload.reminders && Array.isArray(payload.reminders)) {
    payload.reminders.forEach((r) => {
      if (r.status !== 'active' || r.paused) return;

      // Active Pomodoro or Running Timer
      if (r.targetTimestamp && r.targetTimestamp > Date.now()) {
        const isPomo = r.mode === 'pomodoro';
        const isTimer = r.mode === 'timer';
        const kind = isPomo ? 'pomodoro' : isTimer ? 'timer' : 'reminder';
        const tag = isPomo ? 'pomodoro' : `timer-${r.id}`;
        const url = isPomo ? '/#lembretes?tab=pomodoro' : `/#lembretes?tab=timer&id=${r.id}`;

        alarms.push({
          id: String(r.id),
          fireAt: r.targetTimestamp,
          title: isPomo ? `🍅 Pomodoro: ${r.title}` : `⏱️ Timer: ${r.title}`,
          body: r.description || (isPomo ? 'Ciclo de foco concluído!' : 'Tempo esgotado!'),
          kind,
          url,
          tag,
          timezone: tz
        });

        // Pomodoro phase alarms: schedule the whole focus/break plan so cycles continue while closed.
        if (isPomo && Array.isArray(r.pomodoroPhasePlan) && r.pomodoroPhasePlan.length > 0) {
          r.pomodoroPhasePlan.forEach((phase: any, index: number) => {
            if (!phase || !phase.end || phase.end <= Date.now()) return;
            const endsFocus = phase.phase === 'focus';
            alarms.push({
              id: `${r.id}-phase-${index}`,
              fireAt: Number(phase.end),
              title: endsFocus ? `☕ Hora da Pausa! • ${r.title}` : `⚡ Fim da Pausa! Volte ao Foco • ${r.title}`,
              body: endsFocus
                ? `Você completou seu bloco de trabalho. Descanse por ${r.pomodoroBreakMinutes || 5} minutos.`
                : `Descanso finalizado. Vamos para o próximo ciclo${r.pomodoroTotalCycles ? ` (de ${r.pomodoroTotalCycles})` : ''}!`,
              kind: 'pomodoro',
              url: '/#lembretes?tab=pomodoro',
              tag: 'pomodoro-phase',
              timezone: tz
            });
          });
        } else if (isPomo && r.pomodoroPhaseEndTimestamp && r.pomodoroPhaseEndTimestamp > Date.now()) {
          const isFocus = r.pomodoroCurrentPhase === 'focus';
          alarms.push({
            id: `${r.id}-phase`,
            fireAt: r.pomodoroPhaseEndTimestamp,
            title: isFocus ? `☕ Hora da Pausa! • ${r.title}` : `⚡ Fim da Pausa! Volte ao Foco • ${r.title}`,
            body: isFocus ? 'Você completou seu bloco de trabalho. Descanse um pouco!' : 'Descanso finalizado. Vamos para o próximo ciclo!',
            kind: 'pomodoro',
            url: '/#lembretes?tab=pomodoro',
            tag: 'pomodoro-phase',
            timezone: tz
          });
        }
      } else if (r.scheduledTime) {
        const recurrenceMode = r.recurrence && r.recurrence !== 'none' ? r.recurrence : null;
        let fireAt: number | null = null;
        let recurrence: string | null = null;

        if (recurrenceMode === 'daily') {
          fireAt = computeNextFireAt(r.scheduledTime, undefined, undefined, tz);
          recurrence = JSON.stringify({ freq: 'daily', time: r.scheduledTime });
        } else if (recurrenceMode === 'workdays') {
          fireAt = computeNextWorkdayFireAt(r.scheduledTime, tz);
          recurrence = JSON.stringify({ freq: 'workdays', time: r.scheduledTime });
        } else if (recurrenceMode === 'weekly') {
          const dayOfWeek = getDayOfWeekFromDate(r.scheduledDate) ?? now.weekday % 7;
          fireAt = computeNextFireAt(r.scheduledTime, undefined, dayOfWeek, tz);
          recurrence = JSON.stringify({ freq: 'weekly', byDay: [dayOfWeek], time: r.scheduledTime });
        } else {
          fireAt = computeNextFireAt(r.scheduledTime, r.scheduledDate, undefined, tz);
        }

        if (fireAt && fireAt > nowMs) {
          alarms.push({
            id: `reminder-${r.id}`,
            fireAt,
            title: `⏰ Lembrete: ${r.title}`,
            body: r.description || `Lembrete agendado para as ${r.scheduledTime}`,
            kind: 'reminder',
            url: `/#lembretes?id=${r.id}`,
            tag: `reminder-${r.id}`,
            recurrence,
            timezone: tz
          });
        }
      }
    });
  }

  // 2. Checklist Diário (Daily Tasks)
  if (payload.dailyTasks && Array.isArray(payload.dailyTasks)) {
    payload.dailyTasks.forEach((t) => {
      if (t.completed || !t.reminderTime) return;

      const isRecurring = t.isRecurring !== false;
      const dateForTask = isRecurring ? undefined : (t.reminderDate || t.createdDate);
      const fireAt = computeNextFireAt(t.reminderTime, dateForTask, undefined, tz);

      if (fireAt && fireAt > nowMs) {
        const dateTag = dateForTask || todayStr;
        alarms.push({
          id: `task-${t.id}`,
          fireAt,
          title: `Lembrete de Tarefa: ${t.text}`,
          body: `Horário: ${t.reminderTime} | Pilar: ${t.category || 'Geral'}`,
          kind: 'task',
          url: `/#checklist?taskId=${t.id}`,
          tag: `task-${t.id}-${dateTag}`,
          recurrence: isRecurring ? JSON.stringify({ freq: 'daily', time: t.reminderTime }) : null,
          timezone: tz
        });
      }
    });
  }

  // 3. Rotina Diária & Grid Routine
  if (payload.routine && Array.isArray(payload.routine)) {
    payload.routine.forEach((item) => {
      const timeToRemind = item.reminderTime || item.time;
      if (!timeToRemind) return;
      // Range like "08:00 - 09:00" is not a reminder time
      if (!/^\d{1,2}:\d{2}$/.test(String(timeToRemind).trim())) return;
      const cleanTime = String(timeToRemind).trim();

      const isEvDay = item.isEveryDay ?? (item.dayOfWeek === undefined || item.dayOfWeek === -1 || item.dayOfWeek < 0);
      const fireAt = computeNextFireAt(cleanTime, undefined, isEvDay ? undefined : item.dayOfWeek, tz);

      if (fireAt && fireAt > nowMs) {
        alarms.push({
          id: `routine-${item.id}`,
          fireAt,
          title: `Rotina: ${item.task || item.text}`,
          body: `Horário planejado: ${cleanTime} | Bloco de Rotina`,
          kind: 'routine',
          url: '/#rotina',
          tag: `routine-${item.id}-${todayStr}`,
          recurrence: isEvDay
            ? JSON.stringify({ freq: 'daily', time: cleanTime })
            : JSON.stringify({ freq: 'weekly', byDay: [item.dayOfWeek], time: cleanTime }),
          timezone: tz
        });
      }
    });
  }

  if (payload.gridRoutine && typeof payload.gridRoutine === 'object') {
    Object.entries(payload.gridRoutine).forEach(([key, val]: [string, any]) => {
      if (!val || typeof val !== 'object' || !val.text) return;
      const parts = key.split('-');
      // Grid keys look like "08:00-1" (start time + day where 7 = Sunday)
      let dayOfWeek: number | undefined = undefined;
      if (parts.length >= 2) {
        const parsedDay = parseInt(parts[1], 10);
        if (!isNaN(parsedDay)) dayOfWeek = parsedDay === 7 ? 0 : parsedDay;
      }

      const rawTime = val.startTime || val.reminderTime || parts[0];
      if (!rawTime || !/^\d{1,2}:\d{2}$/.test(String(rawTime).trim())) return;
      const timeStr = String(rawTime).trim();

      const isEvDay = dayOfWeek === undefined || dayOfWeek < 0;
      const fireAt = computeNextFireAt(timeStr, undefined, isEvDay ? undefined : dayOfWeek, tz);

      if (fireAt && fireAt > nowMs) {
        alarms.push({
          id: `grid-${key}`,
          fireAt,
          title: `Rotina: ${val.text}`,
          body: `Horário planejado: ${timeStr} | Bloco Semanal`,
          kind: 'routine',
          url: '/#rotina',
          tag: `grid-${key}-${todayStr}`,
          recurrence: isEvDay
            ? JSON.stringify({ freq: 'daily', time: timeStr })
            : JSON.stringify({ freq: 'weekly', byDay: [dayOfWeek], time: timeStr }),
          timezone: tz
        });
      }
    });
  }

  // 4. Standalone Notes
  if (payload.notes && Array.isArray(payload.notes)) {
    payload.notes.forEach((n) => {
      if (!n.reminderTime || n.archived) return;
      const recurrenceMode = n.reminderRecurrence && n.reminderRecurrence !== 'none' ? n.reminderRecurrence : null;

      let fireAt: number | null = null;
      let recurrence: string | null = null;

      if (recurrenceMode === 'daily') {
        fireAt = computeNextFireAt(n.reminderTime, undefined, undefined, tz);
        recurrence = JSON.stringify({ freq: 'daily', time: n.reminderTime });
      } else if (recurrenceMode === 'weekly') {
        const dayOfWeek = getDayOfWeekFromDate(n.reminderDate) ?? now.weekday % 7;
        fireAt = computeNextFireAt(n.reminderTime, undefined, dayOfWeek, tz);
        recurrence = JSON.stringify({ freq: 'weekly', byDay: [dayOfWeek], time: n.reminderTime });
      } else if (recurrenceMode === 'monthly') {
        const dayOfMonth = getDayOfMonthFromDate(n.reminderDate) ?? now.day;
        fireAt = computeNextMonthlyDayFireAt(n.reminderTime, dayOfMonth, tz, nowMs);
        recurrence = JSON.stringify({ freq: 'monthly', dayOfMonth, time: n.reminderTime });
      } else {
        fireAt = computeNextFireAt(n.reminderTime, n.reminderDate, undefined, tz);
      }

      if (fireAt && fireAt > nowMs) {
        alarms.push({
          id: `note-${n.id}`,
          fireAt,
          title: `Nota: ${n.title || 'Lembrete de Nota'}`,
          body: n.content ? n.content.slice(0, 100) : 'Lembrete de anotação rápida',
          kind: 'note',
          url: `/#notas?id=${n.id}`,
          tag: `note-${n.id}`,
          recurrence,
          timezone: tz
        });
      }
    });
  }

  // 5. Calendar Notes
  if (payload.calendarNotes && Array.isArray(payload.calendarNotes)) {
    payload.calendarNotes.forEach((cn) => {
      if (!cn.reminderTime) return;

      const fireAt = computeNextFireAt(cn.reminderTime, cn.date, undefined, tz);
      if (fireAt && fireAt > nowMs) {
        alarms.push({
          id: `cal-${cn.id}`,
          fireAt,
          title: `Agenda: ${cn.title}`,
          body: cn.content ? cn.content.slice(0, 100) : `Compromisso na data ${cn.date}`,
          kind: 'calendar',
          url: `/#agenda?date=${cn.date}`,
          tag: `cal-${cn.id}`,
          timezone: tz
        });
      }
    });
  }

  // 6. Meu Dia (Daily Workspace Reminder)
  if (payload.dailySpaceEnabled !== false && payload.dailySpaceTime) {
    const fireAt = computeNextFireAt(payload.dailySpaceTime, undefined, undefined, tz);
    if (fireAt && fireAt > nowMs) {
      alarms.push({
        id: 'myday-daily',
        fireAt,
        title: 'Meu Dia • Life Organizer',
        body: 'Hora de registrar suas reflexões do dia, checklist, orações e hábitos!',
        kind: 'myday',
        url: '/#meu-dia',
        tag: `myday-${todayStr}`,
        recurrence: JSON.stringify({ freq: 'daily', time: payload.dailySpaceTime }),
        timezone: tz
      });
    }
  }

  // 7. Weekly Review Reminder (configurable day/time, defaults to Sunday 19:00)
  const weeklyEnabled = payload.weeklyReview?.enabled ?? (payload.weeklyReviewEnabled !== false);
  if (weeklyEnabled) {
    const weeklyTime = payload.weeklyReview?.time || '19:00';
    const weeklyDay = typeof payload.weeklyReview?.dayOfWeek === 'number' ? payload.weeklyReview.dayOfWeek : 0;
    const weeklyFireAt = computeNextFireAt(weeklyTime, undefined, weeklyDay, tz);
    if (weeklyFireAt && weeklyFireAt > nowMs) {
      alarms.push({
        id: 'review-weekly',
        fireAt: weeklyFireAt,
        title: 'Revisão Semanal • Life Organizer',
        body: 'Fechamento de ciclo semanal! Revise seus objetivos e planeje a próxima semana.',
        kind: 'review',
        url: '/#revisoes?openReview=weekly',
        tag: `review-weekly-${now.weekNumber}`,
        recurrence: JSON.stringify({ freq: 'weekly', byDay: [weeklyDay], time: weeklyTime }),
        timezone: tz
      });
    }
  }

  // 8. Monthly Review Reminder
  const monthlyEnabled = payload.monthlyReview?.enabled ?? (payload.monthlyReviewEnabled !== false);
  if (monthlyEnabled) {
    const monthlyTime = payload.monthlyReview?.time || '20:00';
    const timingType = payload.monthlyReview?.timingType || 'last_day';
    const dayOfMonth = payload.monthlyReview?.dayOfMonth || 30;
    const monthlyFireAt = computeNextMonthlyOccurrence(timingType, dayOfMonth, monthlyTime, nowMs, tz);
    if (monthlyFireAt && monthlyFireAt > nowMs) {
      alarms.push({
        id: 'review-monthly',
        fireAt: monthlyFireAt,
        title: 'Revisão Mensal • Life Organizer',
        body: 'Balanço do mês! Registre suas conquistas, aprendizados e renove suas metas.',
        kind: 'review',
        url: '/#revisoes?openReview=monthly',
        tag: `review-monthly-${now.toFormat('yyyy-MM')}`,
        recurrence: JSON.stringify({ freq: 'monthly-review', timingType, dayOfMonth, time: monthlyTime }),
        timezone: tz
      });
    }
  }

  return alarms;
}
