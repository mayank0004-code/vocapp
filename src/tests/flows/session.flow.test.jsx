// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { LazyMotion, domMax } from 'framer-motion';

vi.mock('../../services/db', () => ({
  getDueWords: vi.fn(async () => [
    { id: 'alpha', word: 'alpha', definition: 'first letter thing', interval: 1, example: 'An alpha example sentence here.' },
    { id: 'bravo', word: 'bravo', definition: 'second letter thing', interval: 3, example: 'A bravo example sentence here.' },
    { id: 'charlie', word: 'charlie', definition: 'third letter thing', interval: 3, example: 'A charlie example sentence here.' },
  ]),
  updateWordSRS: vi.fn(async () => {}),
  saveLearnedWord: vi.fn(async () => {}),
  recordReviewResult: vi.fn(async () => {}),
  getUserEnglishLevel: vi.fn(async () => ({ level: 1 })),
  getWordBankQuestions: vi.fn(async () => []),
  updateQuestionBankResult: vi.fn(async () => {}),
  recordTodayProgress: vi.fn(async () => {}),
  exportQuestionBankToExcel: vi.fn(),
  getUserMistakePatterns: vi.fn(async () => ''),
  savePracticeResult: vi.fn(async () => {}),
  deleteLearnedWord: vi.fn(), deletePendingWord: vi.fn(), restorePendingWord: vi.fn(),
}));
vi.mock('../../services/ai', () => ({ evaluateSentence: vi.fn() }));
vi.mock('../../firebase', () => ({ db: {}, auth: {}, app: {} }));
vi.mock('../../data/DataProvider', () => ({
  useData: () => ({ currentUser: { uid: 'u1' }, craft: {} }),
  useWords: () => ({ allWords: [], dueWords: [] }),
}));

import { SessionOverlay } from '../../features/session/SessionOverlay';

const wait = (ms) => act(() => new Promise(r => setTimeout(r, ms)));

describe('review session advances', () => {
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
});
