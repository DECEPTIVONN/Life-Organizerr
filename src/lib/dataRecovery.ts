import { listOfflineSnapshots, getAllMutations } from './indexedDbQueue';
import { getSupabaseClient } from './supabase';
import {
  hasMeaningfulData,
  scoreSyncData,
  scoreCalendarNote,
  mergeCalendarNotes,
} from './syncData';

export interface RecoveredSyncKey {
  key: string;
  source: string;
  hasData: boolean;
  score: number;
  counts: {
    tasks: number;
    goals: number;
    notes: number;
    habits: number;
    calendarNotes: number;
    reviews: number;
  };
}

export interface MeuDiaSourceSummary {
  label: string;
  totalNotes: number;
  dec2026Count: number;
  richDec2026Count: number;
}

export interface MeuDiaDeepRecoveryResult {
  sources: MeuDiaSourceSummary[];
  mergedNotes: any[];
  recoverableDates: string[];
  dec2026RecoverableDates: string[];
  totalDec2026Found: number;
  scannedAt: string;
}

function summarize(data: any): RecoveredSyncKey['counts'] {
  return {
    tasks: Array.isArray(data?.dailyTasks) ? data.dailyTasks.length : 0,
    goals: Array.isArray(data?.goals) ? data.goals.length : 0,
    notes: Array.isArray(data?.notes) ? data.notes.length : 0,
    habits: Array.isArray(data?.habits) ? data.habits.length : 0,
    calendarNotes: Array.isArray(data?.calendarNotes) ? data.calendarNotes.length : 0,
    reviews: (Array.isArray(data?.monthlyReviews) ? data.monthlyReviews.length : 0)
      + (Array.isArray(data?.weeklyReviews) ? data.weeklyReviews.length : 0),
  };
}

function emptyCounts(): RecoveredSyncKey['counts'] {
  return { tasks: 0, goals: 0, notes: 0, habits: 0, calendarNotes: 0, reviews: 0 };
}

function isDec1To30of2026(dateStr: any): boolean {
  return typeof dateStr === 'string' && dateStr >= '2026-12-01' && dateStr <= '2026-12-30';
}

function summarizeNotesArray(label: string, arr: any[]): MeuDiaSourceSummary {
  const uniqueDates = new Set<string>();
  const decDates = new Set<string>();
  const richDecDates = new Set<string>();
  for (const n of arr) {
    if (!n || typeof n !== 'object') continue;
    const d = typeof n.date === 'string' ? n.date : '';
    if (d) uniqueDates.add(d);
    if (isDec1To30of2026(d)) {
      decDates.add(d);
      if (scoreCalendarNote(n) > 0) richDecDates.add(d);
    }
  }
  return {
    label,
    totalNotes: uniqueDates.size || arr.length,
    dec2026Count: decDates.size,
    richDec2026Count: richDecDates.size,
  };
}

export async function scanRecoverableSyncKeys(currentKey: string): Promise<RecoveredSyncKey[]> {
  const current = String(currentKey || '').trim().toUpperCase();
  const found = new Map<string, RecoveredSyncKey>();

  const register = (key: string, source: string, data: any) => {
    if (!key || key === current || key.startsWith('AUTH_') || key.startsWith('QR_')) return;
    const hasData = hasMeaningfulData(data);
    const score = scoreSyncData(data);
    if (!found.has(key)) {
      found.set(key, {
        key,
        source,
        hasData,
        score,
        counts: hasData ? summarize(data) : emptyCounts(),
      });
    } else {
      const prev = found.get(key)!;
      if (hasData && score > prev.score) {
        prev.hasData = true;
        prev.score = score;
        prev.counts = summarize(data);
      }
      if (!prev.source.includes(source)) {
        prev.source = `${prev.source} + ${source}`;
      }
    }
  };

  // 1. IndexedDB offline snapshots
  try {
    const snaps = await listOfflineSnapshots();
    for (const snap of snaps) {
      const key = String(snap.key || '').replace(/^latest_/i, '').trim().toUpperCase();
      register(key, 'Local (offline)', snap.data);
    }
  } catch (e) {}

  // 2. IndexedDB mutation queue (may contain older snapshots not yet overwritten)
  try {
    const muts = await getAllMutations();
    for (const m of muts) {
      const key = String(m.syncKey || '').trim().toUpperCase();
      register(key, 'Fila local (IndexedDB)', m.payload);
    }
  } catch (e) {}

  // 3. Supabase user_sync table
  try {
    const client = getSupabaseClient();
    if (client) {
      const { data, error } = await client.from('user_sync').select('sync_key, data');
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const key = String(row.sync_key || '').trim().toUpperCase();
          register(key, 'Nuvem (Supabase)', row.data);
        }
      }
    }
  } catch (e) {}

  return Array.from(found.values())
    .filter((k) => k.hasData)
    .sort((a, b) => b.score - a.score);
}

/**
 * Deeply inspects EVERY available local and cloud source (including the current
 * sync key, IndexedDB mutation queue, offline snapshots, localStorage backups,
 * and all non-auth Supabase rows) for Meu Dia / calendarNotes records.
 */
export async function scanMeuDiaDeepRecovery(
  currentKey: string,
  currentNotes: any[]
): Promise<MeuDiaDeepRecoveryResult> {
  const cleanCurrent = String(currentKey || '').trim().toUpperCase();
  const sources: MeuDiaSourceSummary[] = [];

  // Deduplicate current notes first (detects shadowed duplicate dates inside state)
  const initialMerge = mergeCalendarNotes(currentNotes, []);
  let mergedNotes = initialMerge.merged;

  const currentScoreByDate = new Map<string, number>();
  for (const n of Array.isArray(currentNotes) ? currentNotes : []) {
    if (n?.date && typeof n.date === 'string') {
      const prev = currentScoreByDate.get(n.date) ?? -1;
      // Record the FIRST occurrence score as CalendarView.find() would see it
      if (prev === -1) {
        currentScoreByDate.set(n.date, scoreCalendarNote(n));
      }
    }
  }

  sources.push(summarizeNotesArray('Estado atual em tela', Array.isArray(currentNotes) ? currentNotes : []));

  const absorb = (label: string, arr: any[] | undefined) => {
    if (!Array.isArray(arr) || arr.length === 0) return;
    sources.push(summarizeNotesArray(label, arr));
    const res = mergeCalendarNotes(mergedNotes, arr);
    mergedNotes = res.merged;
  };

  // 1. localStorage raw calendarNotes & pending fallback backup
  try {
    const raw = localStorage.getItem('mbc_calendarNotes');
    if (raw) {
      const parsed = JSON.parse(raw);
      absorb('localStorage (mbc_calendarNotes)', parsed);
    }
  } catch (e) {}

  try {
    const rawBackup = localStorage.getItem('mbc_offline_pending_backup');
    if (rawBackup) {
      const parsed = JSON.parse(rawBackup);
      const arr = parsed?.mutation?.payload?.calendarNotes || parsed?.payload?.calendarNotes;
      absorb('localStorage (backup pendente)', arr);
    }
  } catch (e) {}

  // 2. IndexedDB offline snapshots (ALL keys, including current key)
  try {
    const snaps = await listOfflineSnapshots();
    for (const snap of snaps) {
      const key = String(snap.key || '').replace(/^latest_/i, '').trim().toUpperCase();
      if (!key || key.startsWith('AUTH_') || key.startsWith('QR_')) continue;
      const arr = snap.data?.calendarNotes;
      absorb(`Snapshot local (${key})`, arr);
    }
  } catch (e) {}

  // 3. IndexedDB mutation queue (ALL statuses: pending, failed, synced)
  try {
    const muts = await getAllMutations();
    let totalMutNotes = 0;
    const decMutDates = new Set<string>();
    const richDecMutDates = new Set<string>();
    for (const m of muts) {
      const arr = m.payload?.calendarNotes;
      if (!Array.isArray(arr) || arr.length === 0) continue;
      const sum = summarizeNotesArray(`Fila (${m.syncKey || 'sem chave'})`, arr);
      totalMutNotes = Math.max(totalMutNotes, sum.totalNotes);
      for (const n of arr) {
        if (isDec1To30of2026(n?.date)) {
          decMutDates.add(n.date);
          if (scoreCalendarNote(n) > 0) richDecMutDates.add(n.date);
        }
      }
      const res = mergeCalendarNotes(mergedNotes, arr);
      mergedNotes = res.merged;
    }
    if (muts.length > 0) {
      sources.push({
        label: `Fila IndexedDB (${muts.length} registro${muts.length === 1 ? '' : 's'})`,
        totalNotes: totalMutNotes,
        dec2026Count: decMutDates.size,
        richDec2026Count: richDecMutDates.size,
      });
    }
  } catch (e) {}

  // 4. Supabase user_sync (ALL non-auth rows, including current key)
  try {
    const client = getSupabaseClient();
    if (client) {
      const { data, error } = await client.from('user_sync').select('sync_key, data');
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const key = String(row.sync_key || '').trim().toUpperCase();
          if (!key || key.startsWith('AUTH_') || key.startsWith('QR_')) continue;
          const arr = row.data?.calendarNotes;
          const tag = key === cleanCurrent ? 'atual' : 'outra chave';
          absorb(`Supabase ${key} (${tag})`, arr);
        }
      }
    }
  } catch (e) {}

  // Compute exact dates that are new OR richer than what CalendarView currently sees
  const recoverableDates: string[] = [];
  const dec2026All = new Set<string>();
  const dec2026RecoverableDates: string[] = [];

  for (const n of mergedNotes) {
    const d = typeof n?.date === 'string' ? n.date : '';
    if (!d) continue;
    const mergedScore = scoreCalendarNote(n);
    if (isDec1To30of2026(d)) dec2026All.add(d);

    const prevScore = currentScoreByDate.get(d);
    if (prevScore === undefined || mergedScore > prevScore) {
      recoverableDates.push(d);
      if (isDec1To30of2026(d)) {
        dec2026RecoverableDates.push(d);
      }
    }
  }

  recoverableDates.sort();
  dec2026RecoverableDates.sort();

  return {
    sources,
    mergedNotes,
    recoverableDates,
    dec2026RecoverableDates,
    totalDec2026Found: dec2026All.size,
    scannedAt: new Date().toISOString(),
  };
}