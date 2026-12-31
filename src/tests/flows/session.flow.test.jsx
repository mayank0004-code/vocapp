// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { LazyMotion, domMax } from 'framer-motion';

vi.mock('../../services/db', () => ({
  getDueWords: vi.fn(async () => [
    { id: 'alpha', word: 'alpha', definition: 'first letter thing', interval: 1, example: 'An alpha example sentence here.' },
    { id: 'bravo', word: 'bravo', definition: 'second letter thing', interval: 3, example: 'A bravo example sentence here.' },
    { id: 'charlie', word: 'charlie', definition: 'third letter thing', interval: 3, example: 'A charlie example sentence here.' },
  ]),
  updateWordSRS: vi.fn(async () => {}),
  getNextSRSInterval: vi.fn((interval, isCorrect) => (isCorrect ? (interval === 1 ? 3 : 7) : 1)),
  saveLearnedWord: vi.fn(async () => {}),
  saveWordSentenceAddon: vi.fn(async () => {}),
  saveComboLearnedWords: vi.fn(async () => {}),
  restoreArchivedWord: vi.fn(async () => {}),
  stripDerivedWordFields: vi.fn((w) => ({ ...(w || {}) })),
  recordReviewResult: vi.fn(async () => {}),
  getUserEnglishLevel: vi.fn(async () => ({ level: 1 })),
  getWordBankQuestions: vi.fn(async () => []),
  updateQuestionBankResult: vi.fn(async () => {}),
  recordTodayProgress: vi.fn(async () => {}),
  exportQuestionBankToExcel: vi.fn(),
  getUserMistakePatterns: vi.fn(async () => ''),
  savePracticeResult: vi.fn(async () => {}),
  deleteLearnedWord: vi.fn(), deletePendingWord: vi.fn(), restorePendingWord: vi.fn(),
  listenToAllWords: vi.fn((_, cb) => { cb([]); return () => {}; }),
  listenToPendingWords: vi.fn((_, cb) => { cb([]); return () => {}; }),
  listenToUserStats: vi.fn((_, cb) => { cb({ currentStreak: 0, highestStreak: 0, activeDates: [] }); return () => {}; }),
  listenToMistakeCounts: vi.fn((_, cb) => { cb({}); return () => {}; }),
  listenToMistakeVault: vi.fn((_, cb) => { cb([]); return () => {}; }),
  listenToAnthology: vi.fn((_, cb) => { cb([]); return () => {}; }),
  listenToCraftStats: vi.fn((_, cb) => { cb({}); return () => {}; }),
  listenToStyleProfile: vi.fn((_, cb) => { cb({ habits: {} }); return () => {}; }),
  getUserSettings: vi.fn(async () => ({ notificationsEnabled: false, timingMode: 'smart', customTime: '18:00', englishLevel: 1, autoAdjustLevel: true })),
  saveUserSettings: vi.fn(async () => {}),
  calcCraftLevel: vi.fn(() => ({ level: 1, rank: 'Apprentice', nextThreshold: 100, currentBase: 0, isCapped: false, nextRequirement: '' })),
  healOvershotIntervals: vi.fn(async () => {}),
  CANONICAL_HABITS: {},
}));
vi.mock('../../services/ai', () => ({
  evaluateSentence: vi.fn(),
  evaluateComboSentence: vi.fn(async () => ({
    wordEvaluations: [],
    sentenceIsNatural: true,
    allWordsValid: true,
    isClean: true,
    isRevisionSuccess: false,
    feedback: 'Smooth combo!',
    errorTags: [],
  })),
  generateComboPrompt: vi.fn(async () => ({
    promptSentence: 'The team delayed the plan until next month.',
    setting: 'Team meeting',
    canCombineNaturally: true,
  })),
  generatePracticeHints: vi.fn(async () => null),
  getPrefetchedPracticeHints: vi.fn(() => null),
  reportCachedItem: vi.fn(async () => ({ recorded: true, duplicate: false, status: 'active', flagCount: 1 })),
}));
vi.mock('../../firebase', () => ({ db: {}, auth: {}, app: {}, provider: {}, clearLocalData: vi.fn() }));
vi.mock('../../data/DataProvider', () => ({
  DataProvider: ({ children }) => <>{children}</>,
  FreezeData: ({ children }) => <>{children}</>,
  useData: () => ({ currentUser: { uid: 'u1' }, craft: {}, words: [], pendingWords: [] }),
  useWords: () => ({ allWords: [], dueWords: [], savedWords: [], activeSavedWords: [], archivedWords: [], allPendingWords: [], masteredWords: [], learningWords: [], loading: false, loaded: false }),
  useStats: () => ({ stats: { currentStreak: 0, highestStreak: 0, activeDates: [] }, todayPlan: { date: '2026-11-19', itemsDone: 0, totalItems: 2, drillsRemaining: 2, reviewsDone: 0, wordWritten: false }, craft: {}, totalCraftXp: 0, totalCraftSolved: 0, craftLevelInfo: { level: 1, rank: 'Apprentice' }, currentStreak: 0, highestStreak: 0, loaded: true }),
  useVault: () => ({ allMistakes: [], openMistakes: [], fixedMistakes: [], mistakeCounts: {} }),
  useAnthology: () => ({ anthology: [] }),
  useSettings: () => ({ settings: { englishLevel: 1 }, updateSettings: vi.fn() }),
}));

import { SessionOverlay } from '../../features/session/SessionOverlay';
import WordsScreen from '../../features/words/WordsScreen';
import NavStackProvider from '../../app/NavStack';
import { getDueWords } from '../../services/db';

const wait = (ms) => act(() => new Promise(r => setTimeout(r, ms)));

describe('review session advances', () => {
  beforeEach(() => {
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('goes from card 1 to card 2 to card 3', async () => {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    render(<LazyMotion features={domMax}><SessionOverlay isOpen mode="reviews" /></LazyMotion>);
    await wait(300);
    expect(screen.getByText(/review 1 of 3/)).toBeTruthy();

    for (let i = 1; i <= 2; i++) {
      fireEvent.click(screen.getByText('Show answer'));
      await wait(100);
      fireEvent.click(screen.getByText(i === 1 ? 'Knew it' : "Didn't know"));
      await wait(700);
      if (i === 2) { fireEvent.click(screen.getByText(/Next word/)); await wait(900); }
      else await wait(900);
    }
    expect(screen.getByText(/review 3 of 3/)).toBeTruthy();
  }, 20000);

  it('unmounts SessionOverlay cleanly after completing session on phone and laptop', async () => {
    getDueWords.mockResolvedValue([
      { id: 'alpha', word: 'alpha', definition: 'first letter thing', interval: 1, example: 'An alpha example sentence here.' },
    ]);

    for (const isLaptop of [false, true]) {
      window.matchMedia = (q = '') => ({
        matches: isLaptop && q.includes('1024px'),
        media: q,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
      });

      const onBgClick = vi.fn();
      function Host() {
        const [open, setOpen] = useState(true);
        return (
          <LazyMotion features={domMax}>
            <button onClick={onBgClick}>Underlying button</button>
            <SessionOverlay isOpen={open} mode="reviews" onClose={() => setOpen(false)} />
          </LazyMotion>
        );
      }

      render(<Host />);
      await wait(150);
      fireEvent.click(screen.getByText('Show answer'));
      await wait(50);
      fireEvent.click(screen.getAllByText('Knew it')[0]);
      await wait(600);

      expect(screen.getByText('Session complete')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await wait(500);

      expect(screen.queryByRole('dialog', { name: 'Session' })).toBeNull();
      fireEvent.click(screen.getByText('Underlying button'));
      expect(onBgClick).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it('unmounts SessionOverlay cleanly when closed mid-session after grading Didnt know', async () => {
    getDueWords.mockResolvedValue([
      { id: 'alpha', word: 'alpha', definition: 'first letter thing', interval: 1, example: 'An alpha example sentence here.' },
    ]);
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });

    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <LazyMotion features={domMax}>
          <SessionOverlay isOpen={open} mode="reviews" onClose={() => setOpen(false)} />
        </LazyMotion>
      );
    }

    render(<Host />);
    await wait(150);
    fireEvent.click(screen.getByText('Show answer'));
    await wait(50);
    fireEvent.click(screen.getByText("Didn't know"));
    await wait(100);
    fireEvent.click(screen.getByRole('button', { name: 'End session' }));
    await wait(500);

    expect(screen.queryByRole('dialog', { name: 'Session' })).toBeNull();
  });

  it('does not hijack ArrowDown on laptop when WordsScreen is inactive', async () => {
    window.matchMedia = (q = '') => ({
      matches: q.includes('1024px'),
      media: q,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    });

    render(
      <LazyMotion features={domMax}>
        <NavStackProvider>
          <WordsScreen isActive={false} />
        </NavStackProvider>
      </LazyMotion>
    );
    await wait(50);

    const ev = new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true, bubbles: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });
});
