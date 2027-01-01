import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasMeaningfulData,
  scoreCalendarNote,
  scoreSyncData,
  isBetterSyncCandidate,
  mergeCalendarNotes,
  mergeSyncPayloads,
  clearAccountLocalStorage,
  getLocalDataOwnerKey,
  setLocalDataOwnerKey,
  getDefaultBookTracker,
  getDefaultBibleTracker,
} from './syncData';

test('hasMeaningfulData detects empty vs populated payloads including tracker objects', () => {
  assert.equal(hasMeaningfulData(null), false);
  assert.equal(hasMeaningfulData({}), false);
  assert.equal(
    hasMeaningfulData({
      dailyTasks: [],
      calendarNotes: [],
      bookTracker: getDefaultBookTracker(),
      bibleTracker: getDefaultBibleTracker(),
    }),
    false
  );

  assert.equal(hasMeaningfulData({ dailyTasks: [{ id: '1', title: 'Task' }] }), true);
  assert.equal(hasMeaningfulData({ monthlyReviews: [{ year: 2026, month: 12 }] }), true);
  assert.equal(hasMeaningfulData({ bookTracker: { pagesRead: 12, history: [] } }), true);
  assert.equal(
    hasMeaningfulData({
      bibleTracker: { history: [{ date: '2026-12-01', chaptersReadToday: 2, dailyTarget: 3 }] },
    }),
    true
  );
});

test('scoreSyncData counts calendarNotes, reviews, collections, and tracker history', () => {
  assert.equal(scoreSyncData({}), -1);

  const sparse = scoreSyncData({
    dailyTasks: [{ id: 't1' }],
  });
  const withReviewsAndTrackers = scoreSyncData({
    dailyTasks: [{ id: 't1' }],
    monthlyReviews: [{ year: 2026, month: 11 }],
    weeklyReviews: [{ year: 2026, weekNumber: 48 }],
    bookTracker: { history: [{ date: '2026-12-01', pagesReadToday: 10, dailyTarget: 10 }] },
    bibleTracker: { history: [{ date: '2026-12-01', chaptersReadToday: 3, dailyTarget: 3 }] },
  });
  const withMeuDia = scoreSyncData({
    calendarNotes: [
      { date: '2026-12-01', journalText: 'Dia produtivo' },
      { date: '2026-12-02', checklist: [{ id: 'c1', text: 'Estudar' }] },
    ],
  });

  assert.ok(sparse > 0);
  assert.ok(withReviewsAndTrackers > sparse);
  assert.ok(withMeuDia > sparse);
});

test('isBetterSyncCandidate breaks exact score ties using newer updatedAt timestamp', () => {
  assert.equal(isBetterSyncCandidate(50, '2026-12-01T00:00:00Z', 40, '2026-12-30T00:00:00Z'), true);
  assert.equal(isBetterSyncCandidate(40, '2026-12-30T00:00:00Z', 50, '2026-12-01T00:00:00Z'), false);
  assert.equal(isBetterSyncCandidate(50, '2026-12-30T12:00:00Z', 50, '2026-12-30T10:00:00Z'), true);
  assert.equal(isBetterSyncCandidate(50, '2026-12-30T10:00:00Z', 50, '2026-12-30T12:00:00Z'), false);
  assert.equal(isBetterSyncCandidate(-1, '2026-12-30T12:00:00Z', -1, '2026-12-01T00:00:00Z'), false);
});

test('mergeCalendarNotes keeps all dates, fills missing fields, unions checklist, and honors deletedTaskIds', () => {
  const primary = [
    {
      date: '2026-12-01',
      journalText: 'Texto principal longo de dezembro',
      gratitudeText: '',
      waterLiters: 1,
      checklist: [
        { id: 't1', text: 'Treinar' },
      ],
      deletedTaskIds: ['deleted-1'],
    },
    {
      date: '2026-12-02',
      prayerText: 'Gratidão do dia 2',
    },
  ];
  const secondary = [
    {
      date: '2026-12-01',
      journalText: 'Curto',
      gratitudeText: 'Saúde e família',
      waterLiters: 3,
      alterEgoWinner: 'disciplina',
      checklist: [
        { id: 't1', text: 'Treinar' },
        { id: 't2', text: 'Ler 20 páginas' },
        { id: 'deleted-1', text: 'Item apagado' },
      ],
    },
    {
      date: '2026-12-03',
      journalText: 'Registro recuperado do dia 3',
    },
  ];

  const { merged, changed } = mergeCalendarNotes(primary, secondary);
  assert.equal(changed, true);
  assert.equal(merged.length, 3);

  const day1 = merged.find((n) => n.date === '2026-12-01');
  assert.equal(day1.journalText, 'Texto principal longo de dezembro');
  assert.equal(day1.gratitudeText, 'Saúde e família');
  assert.equal(day1.waterLiters, 3);
  assert.equal(day1.alterEgoWinner, 'disciplina');
  assert.deepEqual(day1.checklist.map((c: any) => c.id), ['t1', 't2']);
  assert.ok(scoreCalendarNote(day1) > scoreCalendarNote(primary[0]));
  assert.ok(merged.some((n) => n.date === '2026-12-02'));
  assert.ok(merged.some((n) => n.date === '2026-12-03'));
});

test('mergeSyncPayloads safe_apply protects non-empty local arrays from empty remote arrays', () => {
  const remote = {
    dailyTasks: [],
    goals: [],
    calendarNotes: [{ date: '2026-12-10', journalText: 'Na nuvem' }],
    monthlyReviews: [],
    bookTracker: getDefaultBookTracker(),
  };
  const local = {
    dailyTasks: [{ id: 'd1', title: 'Local task' }],
    goals: [{ id: 'g1', title: 'Meta 2026' }],
    calendarNotes: [{ date: '2026-12-05', journalText: 'Só local' }],
    monthlyReviews: [{ year: 2026, month: 11, oneSentence: 'Excelente mês' }],
    bookTracker: { bookName: 'Hábitos', pagesRead: 40, history: [{ date: '2026-12-05', pagesReadToday: 10, dailyTarget: 10 }] },
  };

  const { data, changed } = mergeSyncPayloads(remote, local, 'safe_apply');
  assert.equal(changed, true);
  assert.equal(data.dailyTasks.length, 1);
  assert.equal(data.goals.length, 1);
  assert.equal(data.calendarNotes.length, 2);
  assert.equal(data.monthlyReviews.length, 1);
  assert.equal(data.bookTracker.pagesRead, 40);
});

test('mergeSyncPayloads union merges exclusive records from both keys during migration', () => {
  const bestKeyData = {
    dailyTasks: [{ id: 'a1', title: 'Task A' }],
    notes: [{ id: 'n1', title: 'Nota A' }],
    calendarNotes: [{ date: '2026-12-01', journalText: 'Dia 1 A' }],
    weeklyReviews: [{ year: 2026, weekNumber: 49, resumo: 'Semana 49' }],
  };
  const targetKeyData = {
    dailyTasks: [{ id: 'a1', title: 'Task A' }, { id: 'b1', title: 'Task B exclusiva' }],
    notes: [{ id: 'n2', title: 'Nota B exclusiva' }],
    calendarNotes: [{ date: '2026-12-15', journalText: 'Dia 15 B' }],
    weeklyReviews: [{ year: 2026, weekNumber: 50, resumo: 'Semana 50 exclusiva' }],
  };

  const { data, changed } = mergeSyncPayloads(bestKeyData, targetKeyData, 'union');
  assert.equal(changed, true);
  assert.deepEqual(data.dailyTasks.map((t: any) => t.id), ['a1', 'b1']);
  assert.deepEqual(data.notes.map((n: any) => n.id), ['n1', 'n2']);
  assert.equal(data.calendarNotes.length, 2);
  assert.equal(data.weeklyReviews.length, 2);
});

test('clearAccountLocalStorage removes account data while preserving device config', () => {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
  };
  (globalThis as any).localStorage = mockLocalStorage;

  mockLocalStorage.setItem('mbc_supabase_url', 'https://example.supabase.co');
  mockLocalStorage.setItem('mbc_supabase_anon_key', 'anon-key');
  mockLocalStorage.setItem('mbc_device_id', 'dev-1');
  mockLocalStorage.setItem('mbc_calendarNotes', '[{"date":"2026-12-01"}]');
  mockLocalStorage.setItem('mbc_dailyTasks', '[{"id":"1"}]');
  setLocalDataOwnerKey('mbc-oldkey');

  assert.equal(getLocalDataOwnerKey(), 'MBC-OLDKEY');
  clearAccountLocalStorage();

  assert.equal(mockLocalStorage.getItem('mbc_calendarNotes'), null);
  assert.equal(mockLocalStorage.getItem('mbc_dailyTasks'), null);
  assert.equal(mockLocalStorage.getItem('mbc_supabase_url'), 'https://example.supabase.co');
  assert.equal(mockLocalStorage.getItem('mbc_supabase_anon_key'), 'anon-key');
  assert.equal(mockLocalStorage.getItem('mbc_device_id'), 'dev-1');
});

test('mergeCalendarNotes deduplicates empty stub shadowing richer record already inside primary', () => {
  const primaryWithDuplicates = [
    { id: 'stub-1', date: '2026-12-08', title: 'Registro Diário (2026-12-08)', content: '', checklist: [] },
    { id: 'real-1', date: '2026-12-08', title: 'Meu Dia 08/12', journalText: 'Dia incrível!', gratitudeText: 'Saúde' },
  ];
  const { merged, changed } = mergeCalendarNotes(primaryWithDuplicates, []);
  assert.equal(changed, true);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].journalText, 'Dia incrível!');
  assert.equal(merged[0].gratitudeText, 'Saúde');
});

