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
});
