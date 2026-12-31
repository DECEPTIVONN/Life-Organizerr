import { listOfflineSnapshots } from './indexedDbQueue';
import { getSupabaseClient } from './supabase';
import { hasMeaningfulData, scoreSyncData } from './syncData';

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

export async function scanRecoverableSyncKeys(currentKey: string): Promise<RecoveredSyncKey[]> {
  const current = String(currentKey || '').trim().toUpperCase();
  const found = new Map<string, RecoveredSyncKey>();

  // 1. IndexedDB offline snapshots
  try {
    const snaps = await listOfflineSnapshots();
    for (const snap of snaps) {
      const key = String(snap.key || '').replace(/^latest_/i, '').trim().toUpperCase();
      if (!key || key === current || key.startsWith('AUTH_') || key.startsWith('QR_')) continue;
      const data = snap.data;
      const hasData = hasMeaningfulData(data);
      const score = scoreSyncData(data);
      if (!found.has(key)) {
        found.set(key, {
          key,
          source: 'Local (offline)',
          hasData,
          score,
          counts: hasData ? summarize(data) : emptyCounts(),
        });
      } else if (hasData && score > found.get(key)!.score) {
        const prev = found.get(key)!;
        prev.hasData = true;
        prev.score = score;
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
          if (!key || key === current || key.startsWith('AUTH_') || key.startsWith('QR_')) continue;
          const rowData = row.data;
          const hasData = hasMeaningfulData(rowData);
          const score = scoreSyncData(rowData);
          if (!found.has(key)) {
            found.set(key, {
              key,
              source: 'Nuvem (Supabase)',
              hasData,
              score,
              counts: hasData ? summarize(rowData) : emptyCounts(),
            });
          } else {
            const prev = found.get(key)!;
            if (hasData && score >= prev.score) {
              prev.hasData = true;
              prev.score = score;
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
    .sort((a, b) => b.score - a.score);
}