import { describe, it, expect, vi, beforeEach } from 'vitest';

let storedStats = {};

vi.mock('../firebase', () => ({ db: {}, messaging: null }));
vi.mock('firebase/messaging', () => ({ getToken: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((...segs) => segs.join('/')),
  doc: vi.fn((...segs) => segs.join('/')),
  getDoc: vi.fn(async () => {
    await new Promise(r => setTimeout(r, 15));
    return {
      exists: () => Object.keys(storedStats).length > 0,
      data: () => structuredClone(storedStats),
    };
  }),
  setDoc: vi.fn(async (_ref, payload) => {
    await new Promise(r => setTimeout(r, 10));
    storedStats = { ...storedStats, ...structuredClone(payload) };
  }),
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: vi.fn(),
  increment: vi.fn(n => n),
  addDoc: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  arrayUnion: vi.fn(v => [v]),
}));

import { recordTodayProgress } from '../services/db';

describe('recordTodayProgress serialization', () => {
  beforeEach(() => {
    storedStats = {};
  });

  it('preserves all concurrent review increments for the same user', async () => {
    await Promise.all([
      recordTodayProgress('u1', 'review'),
      recordTodayProgress('u1', 'review'),
      recordTodayProgress('u1', 'review'),
    ]);
    expect(storedStats.today?.reviewsDone).toBe(3);
  });

  it('accumulates concurrent word additions with count parameter', async () => {
    await Promise.all([
      recordTodayProgress('u1', 'word', 3),
      recordTodayProgress('u1', 'word', 1),
    ]);
    expect(storedStats.today?.wordsAdded).toBe(4);
    expect(storedStats.today?.wordWritten).toBe(true);
  });

  it('migrates legacy wordWritten: true to 1 + count without losing progress', async () => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    storedStats = {
      today: {
        date: todayStr,
        reviewsDone: 2,
        wordWritten: true,
      },
    };
    await recordTodayProgress('u1', 'word', 1);
    expect(storedStats.today?.wordsAdded).toBe(2);
    expect(storedStats.today?.wordWritten).toBe(true);
  });
});
