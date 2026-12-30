import { describe, it, expect, vi, beforeEach } from 'vitest';

const docs = new Map();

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
    docs.set(ref, { ...current, ...structuredClone(payload) });
  }),
  runTransaction: vi.fn(),
  writeBatch: vi.fn(),
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  deleteDoc: vi.fn(),
  increment: vi.fn((n) => n),
  addDoc: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  arrayUnion: vi.fn((v) => [v]),
}));

import { maskTargetWord } from '../features/session/reviewQuestion';
import { findRelatedWord } from '../features/words/wordFamily';
import { getTierUnlockStatus } from '../features/practice/craft';
import { updateWordSRS } from '../services/db';

describe('Batch 3 psychology, SRS & word integrity fixes', () => {
  beforeEach(() => {
    docs.clear();
  });

  it('masks exact/family forms without over-masking short words', () => {
    expect(maskTargetWord('The barrier felt bare yesterday.', 'bare')).toBe('The barrier felt [the word] yesterday.');
    expect(maskTargetWord('An article about art.', 'art')).toBe('An article about [the word].');
    expect(maskTargetWord('Her final decision mattered.', 'decide', '', ['decision'])).toBe('Her final [the word] mattered.');
  });

  it('avoids false-positive duplicate blocks on distinct -ly and -ment pairs', () => {
    expect(findRelatedWord('hardly', [{ id: 'hard', word: 'hard' }])).toBeNull();
    expect(findRelatedWord('barely', [{ id: 'bare', word: 'bare' }])).toBeNull();
    expect(findRelatedWord('department', [{ id: 'depart', word: 'depart' }])).toBeNull();
    expect(findRelatedWord('apartment', [{ id: 'apart', word: 'apart' }])).toBeNull();
  });

  it('unlocks Tier 3 Vault Rehab only when open rehabilitable slips exist', () => {
    const onlyFixed = [{ id: '1', originalSentence: 'This is a long sentence.', isRedeemed: true }];
    expect(getTierUnlockStatus({}, onlyFixed)[3].unlocked).toBe(false);

    const hasOpen = [{ id: '2', originalSentence: 'This is a long open sentence.', isRedeemed: false }];
    expect(getTierUnlockStatus({}, hasOpen)[3].unlocked).toBe(true);
  });

  it('keeps the current SRS interval when a review used a hint', async () => {
    await updateWordSRS('u1', 'pragmatic', true, 14, { usedHint: true });
    expect(docs.get('users/u1/vocabulary/pragmatic')?.interval).toBe(14);

    await updateWordSRS('u1', 'pragmatic', true, 14, { usedHint: false });
    expect(docs.get('users/u1/vocabulary/pragmatic')?.interval).toBe(25);
  });
});
