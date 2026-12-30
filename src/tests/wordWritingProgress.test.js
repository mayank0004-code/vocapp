import { describe, it, expect, vi, beforeEach } from 'vitest';

const docs = new Map();
const addedDocs = [];
let nextId = 1;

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
  addDoc: vi.fn(async (col, payload) => {
    const id = `m${nextId++}`;
    const ref = `${col}/${id}`;
    docs.set(ref, structuredClone(payload));
    addedDocs.push({ id, col, ...structuredClone(payload) });
    return { id };
  }),
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: vi.fn(),
  increment: vi.fn((n) => ({ __inc: n })),
  orderBy: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  arrayUnion: vi.fn((v) => [v]),
}));

import { savePracticeResult } from '../services/db';

describe('savePracticeResult feeds word-writing insights into Progress', () => {
  beforeEach(() => {
    docs.clear();
    addedDocs.length = 0;
    nextId = 1;
  });

  it('skips incomplete deterministic pre-checks', async () => {
    const id = await savePracticeResult('u1', false, ['incomplete'], {
      word: 'prudent',
      originalSentence: 'Too short',
      habitKey: 'other',
      isRevisionAttempt: false,
      isRevisionSuccess: false,
    });
    expect(id).toBeNull();
    expect(addedDocs).toHaveLength(0);
    expect(docs.get('users/u1/profile/mistakes')).toBeUndefined();
    expect(docs.get('users/u1/profile/styleProfile')).toBeUndefined();
  });

  it('records genuine first-attempt slips to Vault, mistakes counts, and styleProfile', async () => {
    const id = await savePracticeResult('u1', false, ['tense'], {
      word: 'prudent',
      originalSentence: 'Yesterday he is prudent about the budget.',
      reframedSentence: 'Yesterday he was prudent about the budget.',
      structuralDiagnosis: 'Time frames mixed.',
      ruleOfThumb: 'Keep past actions in past tense.',
      habitKey: 'tense-drift',
      isRevisionAttempt: false,
      isRevisionSuccess: false,
    });

    expect(id).toBe('m1');
    expect(addedDocs).toHaveLength(1);
    expect(addedDocs[0]).toMatchObject({
      source: 'word-writing',
      pillar: 'grammar',
      habitKey: 'tense-drift',
      tier: 0,
      isRedeemed: false,
      word: 'prudent',
    });
    expect(addedDocs[0].errorTags).toContain('grammar');
    expect(docs.get('users/u1/profile/mistakes')?.grammar).toBe(1);
    expect(docs.get('users/u1/profile/styleProfile')?.habits?.['tense-drift']).toMatchObject({
      count: 1,
      consecutiveSuccesses: 0,
      status: 'needs_attention',
    });
  });

  it('does not double-count failed revision attempts', async () => {
    await savePracticeResult('u1', false, ['tense'], {
      word: 'prudent',
      originalSentence: 'Yesterday he is prudent about the budget.',
      habitKey: 'tense-drift',
      isRevisionAttempt: false,
      isRevisionSuccess: false,
    });
    await savePracticeResult('u1', false, ['tense'], {
      word: 'prudent',
      originalSentence: 'Yesterday he still is prudent about it.',
      habitKey: 'tense-drift',
      isRevisionAttempt: true,
      isRevisionSuccess: false,
    });

    expect(addedDocs).toHaveLength(1);
    expect(docs.get('users/u1/profile/mistakes')?.grammar).toBe(1);
    expect(docs.get('users/u1/profile/styleProfile')?.habits?.['tense-drift']?.count).toBe(1);
  });

  it('marks slip redeemed and advances habit on self-written revision success', async () => {
    const id = await savePracticeResult('u1', false, [], {
      word: 'prudent',
      originalSentence: 'Yesterday he is prudent about the budget.',
      habitKey: 'tense-drift',
      isRevisionAttempt: false,
      isRevisionSuccess: false,
    });

    await savePracticeResult('u1', true, [], {
      word: 'prudent',
      originalSentence: 'Yesterday he was prudent about the budget.',
      habitKey: 'tense-drift',
      isRevisionAttempt: true,
      isRevisionSuccess: true,
      isCoachModel: false,
      resolvedMistakeId: id,
    });

    expect(docs.get(`users/u1/mistakes/${id}`)?.isRedeemed).toBe(true);
    expect(docs.get('users/u1/profile/styleProfile')?.habits?.['tense-drift']?.consecutiveSuccesses).toBe(1);
  });

  it('marks slip redeemed but does not advance habit when coach model was copied', async () => {
    const id = await savePracticeResult('u1', false, [], {
      word: 'prudent',
      originalSentence: 'Yesterday he is prudent about the budget.',
      habitKey: 'tense-drift',
      isRevisionAttempt: false,
      isRevisionSuccess: false,
    });

    await savePracticeResult('u1', true, [], {
      word: 'prudent',
      originalSentence: 'It is prudent to save money for emergencies.',
      habitKey: 'tense-drift',
      isRevisionAttempt: true,
      isRevisionSuccess: true,
      isCoachModel: true,
      resolvedMistakeId: id,
    });

    expect(docs.get(`users/u1/mistakes/${id}`)?.isRedeemed).toBe(true);
    expect(docs.get('users/u1/profile/styleProfile')?.habits?.['tense-drift']?.consecutiveSuccesses).toBe(0);
  });
});
