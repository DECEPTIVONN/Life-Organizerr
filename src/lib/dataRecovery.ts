import { listOfflineSnapshots } from './indexedDbQueue';
import { loadFromSupabase, getSupabaseClient } from './supabase';

export interface RecoveredSyncKey {
  key: string;
  source: string;
  hasData: boolean;
  counts: {
    tasks: number;
    goals: number;
    notes: number;
    habits: number;
  };
}

function hasMeaningfulData(data: any): boolean {
  if (!data || typeof data !== 'object') return false;
  const fields = [
    'dailyTasks', 'goals', 'timelines', 'finances', 'routine',
    'calendarNotes', 'monthlyReviews', 'weeklyReviews', 'documents',
    'notes', 'bookTracker', 'bibleTracker', 'habits', 'gridRoutine',
    'customCards', 'projects', 'reminders', 'masterTemplates'
  ];
  return fields.some((f) => Array.isArray(data[f]) && data[f].length > 0);
}

function summarize(data: any): RecoveredSyncKey['counts'] {
  return {
    tasks: Array.isArray(data?.dailyTasks) ? data.dailyTasks.length : 0,
    goals: Array.isArray(data?.goals) ? data.goals.length : 0,
    notes: Array.isArray(data?.notes) ? data.notes.length : 0,
    habits: Array.isArray(data?.habits) ? data.habits.length : 0,
  };
}

export async function scanRecoverableSyncKeys(currentKey: string): Promise<RecoveredSyncKey[]> {
  const current = String(currentKey || '').trim().toUpperCase();
  const found = new Map<string, RecoveredSyncKey>();

  // 1. IndexedDB offline snapshots
  try {
    const snaps = await listOfflineSnapshots();
    for (const snap of snaps) {
      const key = String(snap.key || '').replace(/^latest_/i, '').trim().toUpperCase();
      if (!key || key === current) continue;
      const data = snap.data;
      const hasData = hasMeaningfulData(data);
      if (!found.has(key)) {
        found.set(key, {
          key,
          source: 'Local (offline)',
          hasData,
          counts: hasData ? summarize(data) : { tasks: 0, goals: 0, notes: 0, habits: 0 }
        });
      } else if (hasData) {
        const prev = found.get(key)!;
        prev.hasData = true;
        prev.counts = summarize(data);
        prev.source = 'Local (offline)';
      }
    }
  } catch (e) {}

  // 2. Supabase user_sync table
  try {
    const client = getSupabaseClient();
    if (client) {
      const { data, error } = await client.from('user_sync').select('sync_key, data');
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          const key = String(row.sync_key || '').trim().toUpperCase();
          if (!key || key === current) continue;
          const rowData = row.data;
          const hasData = hasMeaningfulData(rowData);
          if (!found.has(key)) {
            found.set(key, {
              key,
              source: 'Nuvem (Supabase)',
              hasData,
              counts: hasData ? summarize(rowData) : { tasks: 0, goals: 0, notes: 0, habits: 0 }
            });
          } else {
            const prev = found.get(key)!;
            if (hasData) {
              prev.hasData = true;
              prev.counts = summarize(rowData);
            }
            prev.source = prev.source.includes('Nuvem') ? prev.source : `${prev.source} + Nuvem`;
          }
        }
      }
    }
  } catch (e) {}

  return Array.from(found.values())
    .filter((k) => k.hasData)
    .sort((a, b) => {
      const totalA = a.counts.tasks + a.counts.goals + a.counts.notes + a.counts.habits;
      const totalB = b.counts.tasks + b.counts.goals + b.counts.notes + b.counts.habits;
      return totalB - totalA;
    });
}