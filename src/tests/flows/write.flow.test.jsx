// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { LazyMotion, domMax } from 'framer-motion';

vi.mock('../../services/db', () => ({
  getDueWords: vi.fn(async () => []),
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
vi.mock('../../services/ai', () => ({ evaluateSentence: vi.fn(async () => ({ isCorrect: true, feedback: 'Well phrased!', errorTags: [] })) }));
vi.mock('../../firebase', () => ({ db: {}, auth: {}, app: {} }));
const user = { uid: 'u1' };
const none = [];
vi.mock('../../data/DataProvider', () => ({
  useData: () => ({ currentUser: user, craft: {} }),
  useWords: () => ({ allWords: none, dueWords: none }),
}));
import { SessionOverlay } from '../../features/session/SessionOverlay';
const wait = (ms) => act(() => new Promise(r => setTimeout(r, ms)));
const wd = { word: 'fable', definition: 'a short story with a moral' };

describe('writing practice advances', () => {
  it('moves through all 3 sentences to the done screen', async () => {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    render(<LazyMotion features={domMax}><SessionOverlay isOpen mode="practice-word" targetWordData={wd} /></LazyMotion>);
    await wait(400);
    const sentences = ['The old fable teaches a lesson.', 'My favourite fable is about a fox.', 'Which fable do you remember best?'];
    for (let i = 0; i < 3; i++) {
      expect(document.body.textContent).toMatch(new RegExp(`${i + 1} of 3`));
      fireEvent.change(document.querySelector('textarea'), { target: { value: sentences[i] } });
      await wait(50);
      fireEvent.click(screen.getByText('Submit to AI tutor'));
      await wait(1800);
    }
    const db = await import('../../services/db');
    expect(db.saveLearnedWord.mock.calls.length).toBe(1);
    expect(document.body.textContent).toMatch(/fable added/);
  }, 20000);
});
