/**
 * Shared sync data utilities: meaningfulness checks, consistent scoring,
 * non-destructive merging, and account-scoped localStorage management.
 *
 * Used across auth.ts, App.tsx, and dataRecovery.ts so every code path
 * applies identical rules and never silently wipes user data.
 */

export const SYNC_ARRAY_FIELDS = [
  'dailyTasks',
  'goals',
  'timelines',
  'finances',
  'routine',
  'calendarNotes',
  'monthlyReviews',
  'weeklyReviews',
  'documents',
  'notes',
  'habits',
  'gridRoutine',
  'customCards',
  'projects',
  'reminders',
  'futureEvents',
  'bankAccounts',
  'creditCards',
  'debtItems',
  'budgetLimits',
  'portfolioAssets',
  'investmentTransactions',
  'visionBoardCards',
] as const;

export const ID_MERGED_ARRAY_FIELDS = [
  'dailyTasks',
  'goals',
  'timelines',
  'finances',
  'routine',
  'documents',
  'notes',
  'habits',
  'projects',
  'reminders',
  'futureEvents',
  'bankAccounts',
  'creditCards',
  'debtItems',
  'budgetLimits',
  'portfolioAssets',
  'investmentTransactions',
  'visionBoardCards',
  'customCards',
] as const;

/**
 * localStorage keys that hold personal data belonging to a specific account.
 * Excludes device-level config (Supabase URL/key, device ID, theme preferences,
 * auth registries) so switching accounts never breaks device configuration
 * and never contaminates account B with account A's personal data.
 */
export const ACCOUNT_DATA_LOCALSTORAGE_KEYS: readonly string[] = [
  'mbc_dailyTasks',
  'mbc_calendarNotes',
  'mbc_goals',
  'mbc_timelines',
  'mbc_finances',
  'mbc_routine',
  'mbc_monthlyReviews',
  'mbc_weeklyReviews',
  'mbc_documents',
  'mbc_notes',
  'mbc_bookTracker',
  'mbc_bibleTracker',
  'mbc_habits',
  'mbc_grid_routine',
  'mbc_projects',
  'mbc_reminders',
  'mbc_futureEvents',
  'mbc_area_images_v2',
  'mbc_life_summary_v1',
  'dashboard_custom_cards',
  'mbc_bank_accounts',
  'mbc_credit_cards',
  'mbc_debt_items',
  'mbc_budget_limits_v2',
  'meu_foco_portfolio_assets',
  'meu_foco_investment_transactions',
  'mbc_vision_board_cards_v1',
  'mbc_vb_cards_per_row_v1',
  'mbc_sheet_overrides',
  'mbc_yearly_images',
  'mbc_yearly_books',
  'mbc_overview_years',
  'mbc_xpTotal',
  'mbc_streak',
  'mbc_last_daily_reset',
  'last_daily_reset_date',
  'mbc_focus_training_date',
  'mbc_userBio',
  'mbc_userArchetype',
  'mbc_agent_conversations',
  'mbc_auto_prompts',
  'planner_template_gratitude',
  'planner_template_decretos',
  'planner_template_oracao',
  'mbc_last_local_write',
  'mbc_last_remote_updated_at',
];

export const LOCAL_DATA_OWNER_KEY = 'mbc_local_data_owner_key';

export function getDefaultBookTracker() {
  return {
    bookName: '',
    totalPages: 0,
    deadlineDays: 0,
    pagesRead: 0,
    history: [] as { date: string; pagesReadToday: number; dailyTarget: number }[],
  };
}

export function getDefaultBibleTracker() {
  return {
    vezesNoAno: 1,
    capitulosJaLidos: 0,
    chaptersReadToday: 0,
    history: [] as { date: string; chaptersReadToday: number; dailyTarget: number }[],
  };
}

export function getLocalDataOwnerKey(): string {
  try {
    return (localStorage.getItem(LOCAL_DATA_OWNER_KEY) || '').trim().toUpperCase();
  } catch {
    return '';
  }
}

export function setLocalDataOwnerKey(syncKey: string): void {
  try {
    const clean = String(syncKey || '').trim().toUpperCase();
    if (clean) {
      localStorage.setItem(LOCAL_DATA_OWNER_KEY, clean);
    }
  } catch {}
}

/**
 * Removes all account-scoped personal data keys from localStorage while keeping
 * device configuration (Supabase credentials, device ID, theme, auth dicts).
 */
export function clearAccountLocalStorage(): void {
  try {
    for (const key of ACCOUNT_DATA_LOCALSTORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {}
}

function hasTrackerHistory(tracker: any): boolean {
  if (!tracker || typeof tracker !== 'object' || Array.isArray(tracker)) return false;
  if (Array.isArray(tracker.history) && tracker.history.length > 0) return true;
  if (typeof tracker.pagesRead === 'number' && tracker.pagesRead > 0) return true;
  if (typeof tracker.capitulosJaLidos === 'number' && tracker.capitulosJaLidos > 0) return true;
  return false;
}

/**
 * Returns true if the payload contains at least one non-empty user collection
 * or meaningful tracker progress. Ignores empty arrays and missing/empty objects.
 */
export function hasMeaningfulData(data: any): boolean {
  if (!data || typeof data !== 'object') return false;

  for (const field of SYNC_ARRAY_FIELDS) {
    if (Array.isArray(data[field]) && data[field].length > 0) {
      return true;
    }
  }

  if (Array.isArray(data.masterTemplates) && data.masterTemplates.length > 0) return true;
  if (hasTrackerHistory(data.bookTracker)) return true;
  if (hasTrackerHistory(data.bibleTracker)) return true;

  return false;
}

/**
 * Measures richness of a single Meu Dia / calendar note record.
 */
export function scoreCalendarNote(note: any): number {
  if (!note || typeof note !== 'object') return 0;
  let score = 0;
  if (Array.isArray(note.checklist)) {
    score += note.checklist.length * 3;
  }
  const textFields = [
    'title',
    'content',
    'journalText',
    'gratitudeText',
    'decreesText',
    'prayerText',
    'alterEgoText',
    'foodMorning',
    'foodAfternoon',
    'foodNight',
    'sleepBedTime',
    'sleepWakeTime',
  ];
  for (const f of textFields) {
    if (typeof note[f] === 'string' && note[f].trim().length > 0) {
      score += note[f].trim().length;
    }
  }
  if (typeof note.waterLiters === 'number' && note.waterLiters > 0) score += 2;
  if (note.alterEgoWinner) score += 2;
  return score;
}

/**
 * Consistent richness score for comparing candidate sync keys and backups.
 * Returns -1 when payload has no meaningful data.
 */
export function scoreSyncData(data: any): number {
  if (!hasMeaningfulData(data)) return -1;

  let score = 0;

  if (Array.isArray(data.calendarNotes)) {
    score += data.calendarNotes.length * 10;
    for (const note of data.calendarNotes) {
      if (scoreCalendarNote(note) > 0) score += 2;
    }
  }

  score += (Array.isArray(data.monthlyReviews) ? data.monthlyReviews.length : 0) * 8;
  score += (Array.isArray(data.weeklyReviews) ? data.weeklyReviews.length : 0) * 6;
  score += (Array.isArray(data.dailyTasks) ? data.dailyTasks.length : 0) * 2;
  score += (Array.isArray(data.goals) ? data.goals.length : 0) * 2;
  score += (Array.isArray(data.notes) ? data.notes.length : 0) * 2;
  score += (Array.isArray(data.habits) ? data.habits.length : 0) * 2;
  score += (Array.isArray(data.finances) ? data.finances.length : 0) * 2;
  score += (Array.isArray(data.projects) ? data.projects.length : 0) * 2;
  score += (Array.isArray(data.timelines) ? data.timelines.length : 0) * 2;
  score += (Array.isArray(data.routine) ? data.routine.length : 0) * 1;
  score += (Array.isArray(data.gridRoutine) ? data.gridRoutine.length : 0) * 1;
  score += (Array.isArray(data.documents) ? data.documents.length : 0) * 1;
  score += (Array.isArray(data.reminders) ? data.reminders.length : 0) * 1;
  score += (Array.isArray(data.futureEvents) ? data.futureEvents.length : 0) * 1;
  score += (Array.isArray(data.customCards) ? data.customCards.length : 0) * 1;
  score += (Array.isArray(data.bankAccounts) ? data.bankAccounts.length : 0) * 1;
  score += (Array.isArray(data.creditCards) ? data.creditCards.length : 0) * 1;
  score += (Array.isArray(data.debtItems) ? data.debtItems.length : 0) * 1;
  score += (Array.isArray(data.budgetLimits) ? data.budgetLimits.length : 0) * 1;
  score += (Array.isArray(data.portfolioAssets) ? data.portfolioAssets.length : 0) * 1;
  score += (Array.isArray(data.investmentTransactions) ? data.investmentTransactions.length : 0) * 1;
  score += (Array.isArray(data.visionBoardCards) ? data.visionBoardCards.length : 0) * 1;

  if (Array.isArray(data.bookTracker?.history)) {
    score += data.bookTracker.history.length;
  }
  if (Array.isArray(data.bibleTracker?.history)) {
    score += data.bibleTracker.history.length;
  }

  return score;
}

/**
 * Compares two candidate sync records. Returns true if candidate is strictly better.
 * Tie-breaker: newer updatedAt timestamp.
 */
export function isBetterSyncCandidate(
  candScore: number,
  candUpdatedAt: string | undefined,
  bestScore: number,
  bestUpdatedAt: string | undefined
): boolean {
  if (candScore > bestScore) return true;
  if (candScore < bestScore) return false;
  if (candScore < 0) return false;
  const candTs = candUpdatedAt ? Date.parse(candUpdatedAt) : 0;
  const bestTs = bestUpdatedAt ? Date.parse(bestUpdatedAt) : 0;
  if (Number.isFinite(candTs) && Number.isFinite(bestTs) && candTs > bestTs) return true;
  return false;
}

function mergeTwoCalendarNoteRecords(primary: any, secondary: any): { record: any; changed: boolean } {
  const primaryScore = scoreCalendarNote(primary);
  const secondaryScore = scoreCalendarNote(secondary);

  const richer = secondaryScore > primaryScore ? secondary : primary;
  const weaker = secondaryScore > primaryScore ? primary : secondary;

  let changed = secondaryScore > primaryScore;
  const combined: any = { ...richer };

  // Fill empty text fields from weaker record without overwriting richer content.
  const fillableTextFields = [
    'title',
    'content',
    'journalText',
    'gratitudeText',
    'decreesText',
    'prayerText',
    'alterEgoText',
    'foodMorning',
    'foodAfternoon',
    'foodNight',
    'sleepBedTime',
    'sleepWakeTime',
    'reminderTime',
  ];
  for (const field of fillableTextFields) {
    const richVal = combined[field];
    const weakVal = weaker[field];
    const richEmpty = typeof richVal !== 'string' || richVal.trim().length === 0;
    const weakHasValue = typeof weakVal === 'string' && weakVal.trim().length > 0;
    if (richEmpty && weakHasValue) {
      combined[field] = weakVal;
      changed = true;
    }
  }

  // Keep non-null alterEgoWinner and higher waterLiters
  if (!combined.alterEgoWinner && weaker.alterEgoWinner) {
    combined.alterEgoWinner = weaker.alterEgoWinner;
    changed = true;
  }
  if (typeof weaker.waterLiters === 'number' && weaker.waterLiters > (Number(combined.waterLiters) || 0)) {
    combined.waterLiters = weaker.waterLiters;
    changed = true;
  }

  // Union deletedTaskIds if present
  if (Array.isArray(weaker.deletedTaskIds) && weaker.deletedTaskIds.length > 0) {
    const delSet = new Set<string>([...(Array.isArray(combined.deletedTaskIds) ? combined.deletedTaskIds : []), ...weaker.deletedTaskIds]);
    if (!Array.isArray(combined.deletedTaskIds) || delSet.size !== combined.deletedTaskIds.length) {
      combined.deletedTaskIds = Array.from(delSet);
      changed = true;
    }
  }

  // Union checklist items by id when secondary has tasks missing from richer
  if (Array.isArray(weaker.checklist) && weaker.checklist.length > 0) {
    const baseChecklist = Array.isArray(combined.checklist) ? [...combined.checklist] : [];
    const seenIds = new Set(baseChecklist.map((t: any) => t?.id).filter(Boolean));
    const deletedSet = new Set<string>(Array.isArray(combined.deletedTaskIds) ? combined.deletedTaskIds : []);
    let addedChecklist = false;
    for (const task of weaker.checklist) {
      if (task?.id && !seenIds.has(task.id) && !deletedSet.has(task.id)) {
        baseChecklist.push(task);
        seenIds.add(task.id);
        addedChecklist = true;
      }
    }
    if (addedChecklist) {
      combined.checklist = baseChecklist;
      changed = true;
    }
  }

  return { record: combined, changed };
}

/**
 * Non-destructive merge of calendarNotes (Meu Dia + dated notes).
 * Matches records by `date` (preferred) or `id`. Always preserves every unique
 * date and merges field-level content so nothing is lost.
 */
export function mergeCalendarNotes(
  primary: any[] | undefined,
  secondary: any[] | undefined
): { merged: any[]; changed: boolean } {
  const inputPrimary = Array.isArray(primary) ? primary : [];
  const extra = Array.isArray(secondary) ? secondary : [];

  const base: any[] = [];
  const keyToIndex = new Map<string, number>();
  const getKey = (n: any): string | null => {
    if (!n || typeof n !== 'object') return null;
    if (n.date && typeof n.date === 'string') return `date:${n.date}`;
    if (n.id && typeof n.id === 'string') return `id:${n.id}`;
    return null;
  };

  let changed = false;

  // First, deduplicate and merge any duplicate entries sharing the same date/id inside primary
  // so an empty stub earlier in the array can never shadow a richer record later.
  for (const item of inputPrimary) {
    const k = getKey(item);
    if (!k) {
      base.push(item);
      continue;
    }
    const existingIdx = keyToIndex.get(k);
    if (existingIdx === undefined) {
      keyToIndex.set(k, base.length);
      base.push(item);
    } else {
      const { record } = mergeTwoCalendarNoteRecords(base[existingIdx], item);
      base[existingIdx] = record;
      changed = true;
    }
  }

  for (const item of extra) {
    const k = getKey(item);
    if (!k) continue;
    const existingIdx = keyToIndex.get(k);
    if (existingIdx === undefined) {
      keyToIndex.set(k, base.length);
      base.push(item);
      changed = true;
    } else {
      const existing = base[existingIdx];
      const { record, changed: recChanged } = mergeTwoCalendarNoteRecords(existing, item);
      if (recChanged) {
        base[existingIdx] = record;
        changed = true;
      }
    }
  }

  return { merged: base, changed };
}

function scoreReviewRecord(rec: any): number {
  if (!rec || typeof rec !== 'object') return 0;
  let score = 0;
  if (typeof rec.oneSentence === 'string') score += rec.oneSentence.trim().length;
  if (typeof rec.resumo === 'string') score += rec.resumo.trim().length;
  if (typeof rec.readings === 'string') score += rec.readings.trim().length;
  for (const arrField of ['memorableMoments', 'learnings', 'improvements']) {
    if (Array.isArray(rec[arrField])) {
      score += rec[arrField].filter((x: any) => typeof x === 'string' && x.trim().length > 0).length * 5;
    }
  }
  return score;
}

export function mergeReviewsByKey(
  primary: any[] | undefined,
  secondary: any[] | undefined,
  keyFn: (r: any) => string | null
): { merged: any[]; changed: boolean } {
  const base = Array.isArray(primary) ? [...primary] : [];
  const extra = Array.isArray(secondary) ? secondary : [];
  if (extra.length === 0) return { merged: base, changed: false };

  const keyToIndex = new Map<string, number>();
  for (let i = 0; i < base.length; i++) {
    const k = keyFn(base[i]);
    if (k && !keyToIndex.has(k)) keyToIndex.set(k, i);
  }

  let changed = false;
  for (const item of extra) {
    const k = keyFn(item);
    if (!k) continue;
    const idx = keyToIndex.get(k);
    if (idx === undefined) {
      keyToIndex.set(k, base.length);
      base.push(item);
      changed = true;
    } else if (scoreReviewRecord(item) > scoreReviewRecord(base[idx])) {
      base[idx] = item;
      changed = true;
    }
  }

  return { merged: base, changed };
}

export function mergeArrayById(
  primary: any[] | undefined,
  secondary: any[] | undefined
): { merged: any[]; changed: boolean } {
  const base = Array.isArray(primary) ? [...primary] : [];
  const extra = Array.isArray(secondary) ? secondary : [];
  if (extra.length === 0) return { merged: base, changed: false };

  const seenIds = new Set<string>();
  for (const item of base) {
    if (item && typeof item === 'object' && item.id !== undefined) {
      seenIds.add(String(item.id));
    }
  }

  let changed = false;
  for (const item of extra) {
    if (!item || typeof item !== 'object') continue;
    const id = item.id !== undefined ? String(item.id) : null;
    if (id && !seenIds.has(id)) {
      seenIds.add(id);
      base.push(item);
      changed = true;
    }
  }

  return { merged: base, changed };
}

/**
 * Merges two sync payloads safely.
 *
 * - `mode: 'union'` (used for sync-key migrations, offline restore, and recovery):
 *   unions all ID-based arrays, calendarNotes, and weekly/monthly reviews so zero
 *   records from either source are lost.
 * - `mode: 'safe_apply'` (used for normal realtime/polling remote hydration):
 *   always merges calendarNotes and weekly/monthly reviews, and refuses to
 *   overwrite non-empty local arrays with empty remote arrays (`[]`).
 */
export function mergeSyncPayloads(
  primary: any,
  secondary: any,
  mode: 'union' | 'safe_apply' = 'safe_apply'
): { data: any; changed: boolean } {
  if (!primary || typeof primary !== 'object') {
    return { data: secondary || {}, changed: !!secondary };
  }
  if (!secondary || typeof secondary !== 'object') {
    return { data: primary, changed: false };
  }

  let changed = false;
  const result: any = { ...primary };

  // 1. Always non-destructively merge calendarNotes (Meu Dia)
  const calMerge = mergeCalendarNotes(primary.calendarNotes, secondary.calendarNotes);
  if (calMerge.changed || (!Array.isArray(primary.calendarNotes) && Array.isArray(secondary.calendarNotes))) {
    result.calendarNotes = calMerge.merged;
    if (calMerge.changed) changed = true;
  }

  // 2. Always non-destructively merge monthlyReviews & weeklyReviews
  const mrMerge = mergeReviewsByKey(
    primary.monthlyReviews,
    secondary.monthlyReviews,
    (r) => (r && r.year != null && r.month != null ? `${r.year}-M${r.month}` : (r?.id ? String(r.id) : null))
  );
  if (mrMerge.changed) {
    result.monthlyReviews = mrMerge.merged;
    changed = true;
  }

  const wrMerge = mergeReviewsByKey(
    primary.weeklyReviews,
    secondary.weeklyReviews,
    (r) => (r && r.year != null && r.weekNumber != null ? `${r.year}-W${r.weekNumber}` : (r?.id ? String(r.id) : null))
  );
  if (wrMerge.changed) {
    result.weeklyReviews = wrMerge.merged;
    changed = true;
  }

  // 3. Handle remaining array collections
  for (const field of ID_MERGED_ARRAY_FIELDS) {
    const pArr = primary[field];
    const sArr = secondary[field];

    if (mode === 'union') {
      const m = mergeArrayById(pArr, sArr);
      if (m.changed) {
        result[field] = m.merged;
        changed = true;
      } else if (!Array.isArray(pArr) && Array.isArray(sArr) && sArr.length > 0) {
        result[field] = [...sArr];
        changed = true;
      }
    } else {
      // safe_apply: never let an empty/missing remote array wipe a non-empty local array
      const pEmpty = !Array.isArray(pArr) || pArr.length === 0;
      const sNonEmpty = Array.isArray(sArr) && sArr.length > 0;
      if (pEmpty && sNonEmpty) {
        result[field] = [...sArr];
        changed = true;
      }
    }
  }

  // Protect gridRoutine (can be array or object depending on version)
  if (Array.isArray(secondary.gridRoutine) && secondary.gridRoutine.length > 0) {
    if (!Array.isArray(primary.gridRoutine) || primary.gridRoutine.length === 0) {
      result.gridRoutine = [...secondary.gridRoutine];
      changed = true;
    } else if (mode === 'union') {
      const m = mergeArrayById(primary.gridRoutine, secondary.gridRoutine);
      if (m.changed) {
        result.gridRoutine = m.merged;
        changed = true;
      }
    }
  }

  // Keep richer tracker objects if primary has no progress
  if (!hasTrackerHistory(primary.bookTracker) && hasTrackerHistory(secondary.bookTracker)) {
    result.bookTracker = secondary.bookTracker;
    changed = true;
  }
  if (!hasTrackerHistory(primary.bibleTracker) && hasTrackerHistory(secondary.bibleTracker)) {
    result.bibleTracker = secondary.bibleTracker;
    changed = true;
  }

  return { data: result, changed };
}
