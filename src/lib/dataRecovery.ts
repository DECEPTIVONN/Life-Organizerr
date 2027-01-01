import { listOfflineSnapshots, getAllMutations } from './indexedDbQueue';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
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
  updatedAt?: string;
  dec2026Dates?: string[];
  anomalousDates?: string[];
}

export interface MeuDiaDeepRecoveryResult {
  sources: MeuDiaSourceSummary[];
  mergedNotes: any[];
  recoverableDates: string[];
  dec2026RecoverableDates: string[];
  allDec2026DatesFound: string[];
  anomalousDates: string[];
  diagnostics: string[];
  supabaseStatus: {
    configured: boolean;
    error?: string;
    totalRows: number;
    currentKeyUpdatedAt?: string;
    checkedKeys: number;
  };
  totalDec2026Found: number;
  scannedAt: string;
  rawReportText: string;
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

function isIsoDate(dateStr: any): dateStr is string {
  return typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
}

function isDec1To30of2026(dateStr: any): boolean {
  return typeof dateStr === 'string' && dateStr >= '2026-12-01' && dateStr <= '2026-12-30';
}

function looksLikeCalendarNoteObj(obj: any): boolean {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const hasDate = typeof obj.date === 'string' && obj.date.length >= 6;
  const hasNoteField = (
    'journalText' in obj ||
    'gratitudeText' in obj ||
    'decreesText' in obj ||
    'prayerText' in obj ||
    'isDailyRecord' in obj ||
    'sleepBedTime' in obj ||
    'foodMorning' in obj ||
    'alterEgoText' in obj
  );
  return hasDate && hasNoteField;
}

function extractCalendarNotesFromUnknown(value: any, depth = 0): any[] {
  if (depth > 4 || value == null) return [];
  if (Array.isArray(value)) {
    if (value.some(looksLikeCalendarNoteObj)) {
      return value.filter((item) => item && typeof item === 'object' && typeof item.date === 'string');
    }
    const collected: any[] = [];
    for (const item of value) {
      if (item && typeof item === 'object') {
        collected.push(...extractCalendarNotesFromUnknown(item, depth + 1));
      }
    }
    return collected;
  }
  if (typeof value === 'object') {
    if (Array.isArray(value.calendarNotes) && value.calendarNotes.length > 0) {
      return value.calendarNotes;
    }
    const collected: any[] = [];
    for (const key of ['data', 'payload', 'mutation', 'state']) {
      if (value[key] && typeof value[key] === 'object') {
        collected.push(...extractCalendarNotesFromUnknown(value[key], depth + 1));
      }
    }
    return collected;
  }
  return [];
}

function summarizeNotesArray(label: string, arr: any[], updatedAt?: string): MeuDiaSourceSummary {
  const uniqueDates = new Set<string>();
  const decDates = new Set<string>();
  const richDecDates = new Set<string>();
  const anomalousDates = new Set<string>();
  for (const n of arr) {
    if (!n || typeof n !== 'object') continue;
    const d = typeof n.date === 'string' ? n.date.trim() : '';
    if (d) {
      uniqueDates.add(d);
      if (!isIsoDate(d)) {
        anomalousDates.add(d);
      }
    }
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
    updatedAt,
    dec2026Dates: Array.from(decDates).sort(),
    anomalousDates: anomalousDates.size > 0 ? Array.from(anomalousDates).sort() : undefined,
  };
}

function isAuthOrSystemKey(key: string): boolean {
  const upper = key.trim().toUpperCase();
  return !upper || upper.startsWith('AUTH_') || upper.startsWith('QR_') || upper.startsWith('DEVICE_');
}

export async function scanRecoverableSyncKeys(currentKey: string): Promise<RecoveredSyncKey[]> {
  const current = String(currentKey || '').trim().toUpperCase();
  const found = new Map<string, RecoveredSyncKey>();

  const register = (key: string, source: string, data: any) => {
    if (!key || key === current || isAuthOrSystemKey(key)) return;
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

  // 3. Supabase user_sync table (fetch keys first to avoid timeout on large blobs)
  try {
    const client = getSupabaseClient();
    if (client) {
      const { data: keyRows, error: listError } = await client
        .from('user_sync')
        .select('sync_key, updated_at')
        .limit(500);
      if (!listError && Array.isArray(keyRows)) {
        for (const meta of keyRows) {
          const key = String(meta.sync_key || '').trim().toUpperCase();
          if (!key || key === current || isAuthOrSystemKey(key)) continue;
          try {
            const { data: rowData, error: rowError } = await client
              .from('user_sync')
              .select('data')
              .eq('sync_key', meta.sync_key)
              .maybeSingle();
            if (!rowError && rowData?.data) {
              register(key, 'Nuvem (Supabase)', rowData.data);
            }
          } catch (e) {}
        }
      }
    }
  } catch (e) {}

  return Array.from(found.values())
    .filter((k) => k.hasData)
    .sort((a, b) => b.score - a.score);
}

/**
 * Read-only scan of any secondary IndexedDB database present on this origin.
 */
async function scanOtherIndexedDbs(
  onNotesFound: (label: string, notes: any[]) => void,
  diagnostics: string[]
): Promise<void> {
  if (typeof window === 'undefined' || !window.indexedDB) return;
  const anyIdb = window.indexedDB as any;
  if (typeof anyIdb.databases !== 'function') {
    diagnostics.push('Navegador não expõe indexedDB.databases() (scan limitado ao DB principal).');
    return;
  }

  let dbs: Array<{ name?: string; version?: number }> = [];
  try {
    dbs = await anyIdb.databases();
  } catch (err: any) {
    diagnostics.push(`Falha ao listar IndexedDBs: ${err?.message || String(err)}`);
    return;
  }

  const otherDbs = dbs.filter((d) => d?.name && d.name !== 'mbc_offline_sync_db');
  if (otherDbs.length === 0) return;

  diagnostics.push(`Outros IndexedDBs encontrados: ${otherDbs.map((d) => d.name).join(', ')}`);

  for (const dbInfo of otherDbs) {
    const dbName = dbInfo.name!;
    try {
      await new Promise<void>((resolve) => {
        const req = indexedDB.open(dbName);
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
        req.onsuccess = () => {
          const db = req.result;
          const storeNames = Array.from(db.objectStoreNames || []);
          if (storeNames.length === 0) {
            db.close();
            resolve();
            return;
          }
          let remaining = storeNames.length;
          const doneOne = () => {
            remaining--;
            if (remaining <= 0) {
              db.close();
              resolve();
            }
          };
          for (const storeName of storeNames) {
            try {
              const tx = db.transaction([storeName], 'readonly');
              const store = tx.objectStore(storeName);
              const getAllReq = store.getAll();
              getAllReq.onsuccess = () => {
                const rows = Array.isArray(getAllReq.result) ? getAllReq.result : [];
                const foundNotes: any[] = [];
                for (const row of rows) {
                  foundNotes.push(...extractCalendarNotesFromUnknown(row));
                }
                if (foundNotes.length > 0) {
                  onNotesFound(`IDB ${dbName}.${storeName}`, foundNotes);
                }
                doneOne();
              };
              getAllReq.onerror = () => doneOne();
            } catch (e) {
              doneOne();
            }
          }
        };
      });
    } catch (e) {}
  }
}

/**
 * Deeply inspects EVERY available local and cloud source (including the current
 * sync key, ALL localStorage keys, IndexedDB mutation queue, offline snapshots,
 * secondary IndexedDB databases, and all non-auth Supabase rows fetched safely
 * one-by-one) for Meu Dia / calendarNotes records.
 */
export async function scanMeuDiaDeepRecovery(
  currentKey: string,
  currentNotes: any[]
): Promise<MeuDiaDeepRecoveryResult> {
  const cleanCurrent = String(currentKey || '').trim().toUpperCase();
  const sources: MeuDiaSourceSummary[] = [];
  const diagnostics: string[] = [];
  const anomalousDateSet = new Set<string>();
  const allDec2026Set = new Set<string>();

  const supabaseStatus: MeuDiaDeepRecoveryResult['supabaseStatus'] = {
    configured: isSupabaseConfigured(),
    totalRows: 0,
    checkedKeys: 0,
  };

  // Deduplicate current notes first (detects shadowed duplicate dates inside state)
  const initialMerge = mergeCalendarNotes(currentNotes, []);
  let mergedNotes = initialMerge.merged;

  const currentScoreByDate = new Map<string, number>();
  for (const n of Array.isArray(currentNotes) ? currentNotes : []) {
    if (n?.date && typeof n.date === 'string') {
      const prev = currentScoreByDate.get(n.date) ?? -1;
      if (prev === -1) {
        currentScoreByDate.set(n.date, scoreCalendarNote(n));
      }
    }
  }

  const recordSummary = (summary: MeuDiaSourceSummary) => {
    sources.push(summary);
    summary.dec2026Dates?.forEach((d) => allDec2026Set.add(d));
    summary.anomalousDates?.forEach((d) => anomalousDateSet.add(d));
  };

  recordSummary(summarizeNotesArray('Estado atual em tela', Array.isArray(currentNotes) ? currentNotes : []));

  const absorb = (label: string, arr: any[] | undefined, updatedAt?: string) => {
    if (!Array.isArray(arr) || arr.length === 0) return;
    recordSummary(summarizeNotesArray(label, arr, updatedAt));
    const res = mergeCalendarNotes(mergedNotes, arr);
    mergedNotes = res.merged;
  };

  // 1. Scan ALL localStorage keys for calendarNotes or Meu Dia objects
  try {
    const lsKeys = Object.keys(localStorage || {});
    diagnostics.push(`localStorage: ${lsKeys.length} chave(s) verificada(s).`);
    for (const lsKey of lsKeys) {
      let raw: string | null = null;
      try {
        raw = localStorage.getItem(lsKey);
      } catch (e) {
        continue;
      }
      if (!raw || raw.length < 10) continue;
      if (
        lsKey === 'mbc_calendarNotes' ||
        lsKey === 'mbc_offline_pending_backup' ||
        raw.includes('journalText') ||
        raw.includes('gratitudeText') ||
        raw.includes('decreesText') ||
        raw.includes('prayerText') ||
        raw.includes('calendarNotes') ||
        raw.includes('2026-12-')
      ) {
        try {
          const parsed = JSON.parse(raw);
          const arr = lsKey === 'mbc_calendarNotes' && Array.isArray(parsed)
            ? parsed
            : extractCalendarNotesFromUnknown(parsed);
          if (arr.length > 0) {
            absorb(`localStorage (${lsKey})`, arr);
          } else if (raw.includes('2026-12-')) {
            diagnostics.push(`localStorage.${lsKey} menciona "2026-12-" mas não é array calendarNotes.`);
          }
        } catch (e) {
          if (lsKey === 'mbc_calendarNotes') {
            diagnostics.push('localStorage.mbc_calendarNotes contém JSON inválido.');
          }
        }
      }
    }
  } catch (err: any) {
    diagnostics.push(`Erro ao ler localStorage: ${err?.message || String(err)}`);
  }

  // 2. IndexedDB offline snapshots (ALL keys, including current key)
  try {
    const snaps = await listOfflineSnapshots();
    diagnostics.push(`IndexedDB offline_snapshots: ${snaps.length} registro(s).`);
    for (const snap of snaps) {
      const key = String(snap.key || '').replace(/^latest_/i, '').trim().toUpperCase();
      if (!key || isAuthOrSystemKey(key)) continue;
      const arr = extractCalendarNotesFromUnknown(snap.data);
      absorb(`Snapshot local (${key})`, arr, snap.updatedAt);
    }
  } catch (err: any) {
    diagnostics.push(`Erro ao ler offline_snapshots: ${err?.message || String(err)}`);
  }

  // 3. IndexedDB mutation queue (ALL statuses: pending, processing, failed, synced)
  try {
    const muts = await getAllMutations();
    diagnostics.push(`IndexedDB mutation_queue: ${muts.length} registro(s).`);
    if (muts.length > 0) {
      const statusCounts: Record<string, number> = {};
      let totalMutNotes = 0;
      const decMutDates = new Set<string>();
      const richDecMutDates = new Set<string>();
      const anomMutDates = new Set<string>();
      let newestMutIso: string | undefined;
      for (const m of muts) {
        statusCounts[m.status] = (statusCounts[m.status] || 0) + 1;
        if (m.createdAt && !newestMutIso) newestMutIso = new Date(m.createdAt).toISOString();
        const arr = extractCalendarNotesFromUnknown(m.payload);
        if (arr.length === 0) continue;
        const sum = summarizeNotesArray(`Fila (${m.syncKey || 'sem chave'})`, arr);
        totalMutNotes = Math.max(totalMutNotes, sum.totalNotes);
        sum.dec2026Dates?.forEach((d) => decMutDates.add(d));
        sum.anomalousDates?.forEach((d) => anomMutDates.add(d));
        for (const n of arr) {
          if (isDec1To30of2026(n?.date) && scoreCalendarNote(n) > 0) {
            richDecMutDates.add(n.date);
          }
        }
        const res = mergeCalendarNotes(mergedNotes, arr);
        mergedNotes = res.merged;
      }
      diagnostics.push(`Status da fila: ${JSON.stringify(statusCounts)}`);
      recordSummary({
        label: `Fila IndexedDB (${muts.length} mutação/ões)`,
        totalNotes: totalMutNotes,
        dec2026Count: decMutDates.size,
        richDec2026Count: richDecMutDates.size,
        updatedAt: newestMutIso,
        dec2026Dates: Array.from(decMutDates).sort(),
        anomalousDates: anomMutDates.size > 0 ? Array.from(anomMutDates).sort() : undefined,
      });
    }
  } catch (err: any) {
    diagnostics.push(`Erro ao ler mutation_queue: ${err?.message || String(err)}`);
  }

  // 4. Secondary IndexedDB databases (read-only)
  await scanOtherIndexedDbs((label, notes) => absorb(label, notes), diagnostics);

  // 5. Supabase user_sync (query current key explicitly first, then list keys WITHOUT data to avoid timeout)
  const client = getSupabaseClient();
  if (!client) {
    supabaseStatus.error = 'Supabase não configurado neste dispositivo.';
    diagnostics.push('Supabase não configurado neste dispositivo.');
  } else {
    // 5a. Explicit current key check
    if (cleanCurrent) {
      try {
        const { data: currRow, error: currErr } = await client
          .from('user_sync')
          .select('sync_key, updated_at, data')
          .eq('sync_key', cleanCurrent)
          .maybeSingle();
        if (currErr) {
          supabaseStatus.error = currErr.message;
          diagnostics.push(`Supabase (${cleanCurrent}) erro: ${currErr.message}`);
        } else if (currRow) {
          supabaseStatus.currentKeyUpdatedAt = currRow.updated_at || undefined;
          supabaseStatus.checkedKeys += 1;
          const arr = Array.isArray(currRow.data?.calendarNotes) ? currRow.data.calendarNotes : [];
          absorb(`Supabase ${cleanCurrent} (atual)`, arr, currRow.updated_at);
          const nonDailyDec = arr.filter((n: any) => isDec1To30of2026(n?.date) && !n?.isDailyRecord).length;
          if (nonDailyDec > 0) {
            diagnostics.push(`${cleanCurrent}: ${nonDailyDec} registro(s) de Dez/2026 têm isDailyRecord=false.`);
          }
          diagnostics.push(`Supabase ${cleanCurrent}: updated_at=${currRow.updated_at || 'desconhecido'}, calendarNotes=${arr.length}.`);
        } else {
          diagnostics.push(`Supabase ${cleanCurrent}: linha não encontrada.`);
        }
      } catch (err: any) {
        const msg = err?.message || String(err);
        supabaseStatus.error = msg;
        diagnostics.push(`Supabase (${cleanCurrent}) exceção: ${msg}`);
      }
    }

    // 5b. List ALL keys & updated_at only (tiny payload) then inspect non-auth rows individually
    try {
      const { data: keyRows, error: listErr } = await client
        .from('user_sync')
        .select('sync_key, updated_at')
        .limit(500);
      if (listErr) {
        supabaseStatus.error = supabaseStatus.error || listErr.message;
        diagnostics.push(`Supabase listagem erro: ${listErr.message}`);
      } else if (Array.isArray(keyRows)) {
        supabaseStatus.totalRows = keyRows.length;
        const dataRows = keyRows.filter((r) => {
          const k = String(r.sync_key || '').trim().toUpperCase();
          return k && k !== cleanCurrent && !isAuthOrSystemKey(k);
        });
        diagnostics.push(`Supabase user_sync: ${keyRows.length} linha(s) total, ${dataRows.length} outra(s) chave(s) de dados.`);
        for (const meta of dataRows.slice(0, 30)) {
          const rawKey = String(meta.sync_key || '');
          const upperKey = rawKey.trim().toUpperCase();
          try {
            const { data: rowData, error: rowErr } = await client
              .from('user_sync')
              .select('data')
              .eq('sync_key', rawKey)
              .maybeSingle();
            if (rowErr) {
              diagnostics.push(`Supabase (${upperKey}) erro: ${rowErr.message}`);
              continue;
            }
            supabaseStatus.checkedKeys += 1;
            const arr = rowData?.data?.calendarNotes;
            if (Array.isArray(arr) && arr.length > 0) {
              absorb(`Supabase ${upperKey} (outra chave)`, arr, meta.updated_at);
            }
          } catch (err: any) {
            diagnostics.push(`Supabase (${upperKey}) exceção: ${err?.message || String(err)}`);
          }
        }
        if (dataRows.length > 30) {
          diagnostics.push(`Listagem limitada às primeiras 30 outras chaves (de ${dataRows.length}).`);
        }
      }
    } catch (err: any) {
      const msg = err?.message || String(err);
      supabaseStatus.error = supabaseStatus.error || msg;
      diagnostics.push(`Supabase listagem exceção: ${msg}`);
    }
  }

  // Compute exact dates that are new OR richer than what CalendarView currently sees
  const recoverableDates: string[] = [];
  const dec2026RecoverableDates: string[] = [];

  for (const n of mergedNotes) {
    const d = typeof n?.date === 'string' ? n.date : '';
    if (!d) continue;
    const mergedScore = scoreCalendarNote(n);
    if (isDec1To30of2026(d)) allDec2026Set.add(d);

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
  const allDec2026DatesFound = Array.from(allDec2026Set).sort();
  const anomalousDates = Array.from(anomalousDateSet).sort();
  const scannedAt = new Date().toISOString();

  if (anomalousDates.length > 0) {
    diagnostics.push(`Datas fora do formato YYYY-MM-DD: ${anomalousDates.slice(0, 15).join(', ')}`);
  }

  const reportLines = [
    `Diagnostico Meu Dia (Dez/2026) — ${scannedAt}`,
    `Chave ativa: ${cleanCurrent || '(vazia)'}`,
    `Supabase configurado: ${supabaseStatus.configured ? 'sim' : 'nao'}${supabaseStatus.error ? ` | erro: ${supabaseStatus.error}` : ''}`,
    `Supabase linhas: ${supabaseStatus.totalRows} | atual updated_at: ${supabaseStatus.currentKeyUpdatedAt || 'n/a'}`,
    `Fontes com calendarNotes:`,
    ...sources.map((s) =>
      `  - ${s.label}: ${s.totalNotes} total, ${s.dec2026Count} dez(1-30), ${s.richDec2026Count} c/ dados${s.updatedAt ? ` [${s.updatedAt}]` : ''}`
    ),
    `Datas dez(1-30) encontradas: ${allDec2026DatesFound.length > 0 ? allDec2026DatesFound.join(', ') : '(nenhuma)'}`,
    `Recuperaveis: ${recoverableDates.length} (${dec2026RecoverableDates.length} em 1-30/dez)`,
    `Detalhes:`,
    ...diagnostics.map((d) => `  - ${d}`),
  ];

  return {
    sources,
    mergedNotes,
    recoverableDates,
    dec2026RecoverableDates,
    allDec2026DatesFound,
    anomalousDates,
    diagnostics,
    supabaseStatus,
    totalDec2026Found: allDec2026DatesFound.length,
    scannedAt,
    rawReportText: reportLines.join('\n'),
  };
}