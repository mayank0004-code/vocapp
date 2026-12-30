import { describe, it, expect, vi, beforeEach } from 'vitest';

const batchWrites = [];
let batchCommitted = 0;
const deleteDocSpy = vi.fn();

vi.mock('../firebase', () => ({ db: {}, messaging: null }));
vi.mock('firebase/messaging', () => ({ getToken: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn((...segs) => segs.slice(1).join('/')),
  doc: vi.fn((...segs) => segs.slice(1).join('/')),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  getDocs: vi.fn(),
  query: vi.fn((ref) => ref),
  where: vi.fn(),
  deleteDoc: (...args) => deleteDocSpy(...args),
  writeBatch: vi.fn(() => ({
    set: (ref, payload, opts) => batchWrites.push({ ref, payload: structuredClone(payload), opts }),
    commit: async () => { batchCommitted++; },
  })),
  increment: vi.fn((n) => n),
  addDoc: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn((_q, cb) => {
    const oldTs = Date.now() - 30 * 24 * 60 * 60 * 1000;
    cb({
      docs: [
        { id: 'ancient', data: () => ({ word: 'ancient', status: 'pending', createdAt: oldTs }) },
      ],
    });
    return () => {};
  }),
  arrayUnion: vi.fn((v) => [v]),
}));

import {
  stripDerivedWordFields,
  saveComboLearnedWords,
  listenToPendingWords,
} from '../services/db';
import {
  ARCHIVE_DAYS,
  ARCHIVE_MS,
  savedLabel,
  deriveSentenceProgress,
  getDueAddonForReview,
} from '../features/words/wordStatus';
import { matchesTargetWord } from '../features/practice/craft';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('14-day soft archive, spaced production, and Combo Write helpers', () => {
  beforeEach(() => {
    batchWrites.length = 0;
    batchCommitted = 0;
    deleteDocSpy.mockClear();
  });

  it('strips derived display fields without mutating the source object', () => {
    const raw = {
      word: 'prudent',
      definition: 'careful',
      expiresInDays: 2,
      daysUntilArchive: 5,
      isArchived: false,
      isArchivingSoon: false,
      queueStart: 123,
      dueLabel: 'Due now',
    };
    const clean = stripDerivedWordFields(raw);
    expect(clean).toEqual({ word: 'prudent', definition: 'careful' });
    expect(raw.daysUntilArchive).toBe(5);
  });

  it('derives sentence progress strictly from non-empty sentence fields', () => {
    expect(deriveSentenceProgress({ word: 'a' })).toEqual({
      count: 0,
      hasFactual: false,
      hasPersonal: false,
      hasQuestion: false,
      nextMissingSlot: 'personalSentence',
    });
    expect(deriveSentenceProgress({ factualSentence: 'Good fact.', personalSentence: '  ' })).toEqual({
      count: 1,
      hasFactual: true,
      hasPersonal: false,
      hasQuestion: false,
      nextMissingSlot: 'personalSentence',
    });
    expect(deriveSentenceProgress({ factualSentence: 'F', personalSentence: 'P' })).toEqual({
      count: 2,
      hasFactual: true,
      hasPersonal: true,
      hasQuestion: false,
      nextMissingSlot: 'questionSentence',
    });
    expect(deriveSentenceProgress({ factualSentence: 'F', personalSentence: 'P', questionSentence: 'Q?' })).toEqual({
      count: 3,
      hasFactual: true,
      hasPersonal: true,
      hasQuestion: true,
      nextMissingSlot: null,
    });
  });

  it('gates optional Day 3 & Day 7 review follow-ups accurately', () => {
    expect(getDueAddonForReview({ status: 'pending', interval: 7 })).toBeNull();
    expect(getDueAddonForReview({ status: 'learned', interval: 1, factualSentence: 'F.' })).toBeNull();
    expect(getDueAddonForReview({ status: 'learned', interval: 3, factualSentence: 'F.' })).toBe('personalSentence');
    expect(getDueAddonForReview({ status: 'learned', interval: 3, factualSentence: 'F.', personalSentence: 'P.' })).toBeNull();
    expect(getDueAddonForReview({ status: 'learned', interval: 7, factualSentence: 'F.', personalSentence: 'P.' })).toBe('questionSentence');
    expect(getDueAddonForReview({ status: 'learned', interval: 7, factualSentence: 'F.', personalSentence: 'P.', questionSentence: 'Q?' })).toBeNull();
  });

  it('formats 14-day soft archive labels and resets clock via restoredAt', () => {
    const now = 1700000000000;
    expect(ARCHIVE_DAYS).toBe(14);
    expect(ARCHIVE_MS).toBe(14 * DAY_MS);
    expect(savedLabel({ createdAt: now - 15 * DAY_MS }, now)).toBe('Archived');
    expect(savedLabel({ createdAt: now - 13 * DAY_MS }, now)).toBe('Archives in 1d');
    expect(savedLabel({ createdAt: now - 20 * DAY_MS, restoredAt: now - 1 * DAY_MS }, now)).toBe('Saved yesterday');
  });

  it('never auto-deletes pending words older than 14 days in listenToPendingWords', () => {
    let received = [];
    listenToPendingWords('u1', (items) => { received = items; });
    expect(deleteDocSpy).not.toHaveBeenCalled();
    expect(received).toHaveLength(1);
    expect(received[0].word).toBe('ancient');
  });

  it('matchesTargetWord returns false on empty target/text and supports inflections & UK/US', () => {
    expect(matchesTargetWord('', 'Any sentence at all.')).toBe(false);
    expect(matchesTargetWord('   ', 'Any sentence at all.')).toBe(false);
    expect(matchesTargetWord('prudent', '')).toBe(false);
    expect(matchesTargetWord('subsidy', 'Emergency subsidies helped farms.')).toBe(true);
    expect(matchesTargetWord('manoeuvre', 'The maneuver worked cleanly.')).toBe(true);
    expect(matchesTargetWord('prudent', 'Careful planning saves money.')).toBe(false);
  });

  it('saveComboLearnedWords writes passing siblings only and omits comboWords for 1 word', async () => {
    const shared = 'A prudent yet resilient planner accepts candid feedback.';
    await saveComboLearnedWords('u1', [
      { word: 'prudent', definition: 'careful', daysUntilArchive: 4 },
      { word: 'resilient', definition: 'tough', isArchived: false },
    ], shared);

    expect(batchCommitted).toBe(1);
    expect(batchWrites).toHaveLength(2);
    expect(batchWrites[0].payload.comboWords).toEqual(['resilient']);
    expect(batchWrites[1].payload.comboWords).toEqual(['prudent']);
    expect(batchWrites[0].payload.factualSentence).toBe(shared);
    expect(batchWrites[0].payload.status).toBe('learned');
    expect(batchWrites[0].payload.restoredAt).toBeNull();
    expect(batchWrites[0].payload.daysUntilArchive).toBeUndefined();

    // Single passing word (partial save) omits comboWords
    batchWrites.length = 0;
    await saveComboLearnedWords('u1', [{ word: 'candid', definition: 'honest' }], shared);
    expect(batchCommitted).toBe(2);
    expect(batchWrites).toHaveLength(1);
    expect('comboWords' in batchWrites[0].payload).toBe(false);
  });

  it('computes calm daily intake cap math for a 53-word backlog at 3/day', () => {
    const dailyGoal = 3;
    const activeQueueCount = 53;
    const wordsAddedToday = 0;
    const newWordTarget = Math.min(dailyGoal, activeQueueCount);
    const wordsRemainingToday = Math.max(0, newWordTarget - wordsAddedToday);
    const queueDaysEstimate = Math.ceil(activeQueueCount / dailyGoal);
    expect(newWordTarget).toBe(3);
    expect(wordsRemainingToday).toBe(3);
    expect(queueDaysEstimate).toBe(18);
  });
});
