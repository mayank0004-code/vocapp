import { describe, it, expect, vi, beforeEach } from 'vitest';

const docs = new Map();
let txCount = 0;

vi.mock('../firebase', () => ({ db: {}, messaging: null }));
vi.mock('firebase/messaging', () => ({ getToken: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((...segs) => segs.slice(1).join('/')),
  doc: vi.fn((...segs) => segs.slice(1).join('/')),
  getDoc: vi.fn(async (ref) => {
    const val = docs.get(ref);
    return {
      exists: () => val !== undefined,
      data: () => (val === undefined ? undefined : structuredClone(val)),
    };
  }),
  setDoc: vi.fn(async (ref, payload, opts) => {
    const current = opts?.merge ? (structuredClone(docs.get(ref)) || {}) : {};
    for (const [k, v] of Object.entries(payload)) {
      if (v && typeof v === 'object' && v.__inc !== undefined) {
        current[k] = (current[k] || 0) + v.__inc;
      } else {
        current[k] = structuredClone(v);
      }
    }
    docs.set(ref, current);
  }),
  runTransaction: vi.fn(async (_db, fn) => {
    txCount++;
    const tx = {
      get: async (ref) => {
        const val = docs.get(ref);
        return {
          exists: () => val !== undefined,
          data: () => (val === undefined ? undefined : structuredClone(val)),
        };
      },
      set: (ref, payload, opts) => {
        const current = opts?.merge ? (structuredClone(docs.get(ref)) || {}) : {};
        for (const [k, v] of Object.entries(payload)) {
          if (v && typeof v === 'object' && v.__inc !== undefined) {
            current[k] = (current[k] || 0) + v.__inc;
          } else {
            current[k] = structuredClone(v);
          }
        }
        docs.set(ref, current);
      },
    };
    return fn(tx);
  }),
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: vi.fn(),
  increment: vi.fn((n) => ({ __inc: n })),
  addDoc: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  arrayUnion: vi.fn((v) => [v]),
}));

import { healOvershotIntervals, recordCraftProgress, deductCraftXP } from '../services/db';

describe('Batch 1 data & SRS fixes', () => {
  beforeEach(() => {
    docs.clear();
    txCount = 0;
  });

  it('preserves legitimate 60-day SRS milestone while healing legacy 50-day overshoot', async () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    await healOvershotIntervals('u1', [
      { id: 'w60', word: 'pragmatic', interval: 60, nextReviewDate: now + 59 * DAY_MS },
      { id: 'w50', word: 'legacy', interval: 50, nextReviewDate: now + 49 * DAY_MS },
    ]);

    expect(docs.get('users/u1/vocabulary/w60')).toBeUndefined();
    expect(docs.get('users/u1/vocabulary/w50')?.interval).toBe(40);
  });

  it('uses runTransaction for recordCraftProgress and deductCraftXP without losing XP', async () => {
    await recordCraftProgress('u1', { pillar: 'grammar', tier: 1, xpGained: 15 });
    await recordCraftProgress('u1', { pillar: 'grammar', tier: 1, xpGained: 15 });
    const deducted = await deductCraftXP('u1', { pillar: 'grammar', xpLost: 5 });

    expect(txCount).toBe(3);
    expect(deducted).toEqual({ previousXp: 30, newXp: 25, xpLost: 5 });
    expect(docs.get('users/u1/profile/craft')?.grammar).toMatchObject({
      xp: 25,
      solved: 2,
      tierCompletions: { 1: 2, 2: 0, 3: 0, 4: 0 },
    });

    const clamped = await deductCraftXP('u1', { pillar: 'flow', xpLost: 5 });
    expect(clamped).toEqual({ previousXp: 0, newXp: 0, xpLost: 0 });
  });
});
