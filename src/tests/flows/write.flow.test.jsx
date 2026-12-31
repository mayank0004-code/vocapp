// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { LazyMotion, domMax } from 'framer-motion';
import { afterEach } from 'vitest';

vi.mock('../../services/db', () => ({
  getDueWords: vi.fn(async () => []),
  updateWordSRS: vi.fn(async () => {}),
  getNextSRSInterval: vi.fn((interval, isCorrect) => (isCorrect ? (interval === 1 ? 3 : 7) : 1)),
  saveLearnedWord: vi.fn(async () => {}),
  saveWordSentenceAddon: vi.fn(async () => {}),
  saveComboLearnedWords: vi.fn(async () => {}),
  restoreArchivedWord: vi.fn(async () => {}),
  stripDerivedWordFields: vi.fn((w) => {
    const copy = { ...(w || {}) };
    delete copy.expiresInDays;
    delete copy.daysUntilArchive;
    delete copy.isArchived;
    delete copy.isArchivingSoon;
    delete copy.queueStart;
    delete copy.dueLabel;
    return copy;
  }),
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
vi.mock('../../services/ai', () => ({
  evaluateSentence: vi.fn(async () => ({ isCorrect: true, feedback: 'Well phrased!', errorTags: [] })),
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
    promptSentence: 'The judge postponed the hearing indefinitely because the key witness was absent.',
    setting: 'Courtroom update',
    canCombineNaturally: true,
  })),
  generatePracticeHints: vi.fn(async () => null),
  getPrefetchedPracticeHints: vi.fn(() => null),
  reportCachedItem: vi.fn(async () => ({ recorded: true, duplicate: false, status: 'active', flagCount: 1 })),
}));
vi.mock('../../firebase', () => ({ db: {}, auth: {}, app: {} }));
const user = { uid: 'u1' };
const none = [];
vi.mock('../../data/DataProvider', () => ({
  useData: () => ({ currentUser: user, craft: {} }),
  useWords: () => ({ allWords: none, dueWords: none, activeSavedWords: none, savedWords: none, archivedWords: none, allPendingWords: none }),
}));
import { SessionOverlay } from '../../features/session/SessionOverlay';
const wait = (ms) => act(() => new Promise(r => setTimeout(r, ms)));
const wd = { word: 'fable', definition: 'a short story with a moral' };

describe('writing practice advances', () => {
  afterEach(() => {
    cleanup();
  });
  it('activates a word with 1 sentence by default and offers Write 2 more now', async () => {
    const db = await import('../../services/db');
    db.saveLearnedWord.mockClear();
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    render(<LazyMotion features={domMax}><SessionOverlay isOpen mode="practice-word" targetWordData={wd} /></LazyMotion>);
    await wait(400);
    expect(document.body.textContent).toMatch(/1 of 1/);
    expect(document.querySelector('.num')?.textContent).toBe('0/1');
    fireEvent.change(document.querySelector('textarea'), { target: { value: 'The old fable teaches a lesson.' } });
    await wait(50);
    fireEvent.click(screen.getByText('Submit to AI tutor'));
    await wait(1800);
    expect(db.saveLearnedWord).toHaveBeenCalledTimes(1);
    const savedPayload = db.saveLearnedWord.mock.calls[0][1];
    expect(savedPayload.factualSentence).toBe('The old fable teaches a lesson.');
    expect(savedPayload.personalSentence).toBeUndefined();
    expect(savedPayload.questionSentence).toBeUndefined();
    expect(document.body.textContent).toMatch(/fable added/);
    expect(document.body.textContent).toMatch(/1 sentence recorded · 2 more unlock on Day 3 & Day 7/);
    expect(document.body.textContent).toMatch(/Write 2 more now/);
    expect(document.querySelector('.num')?.textContent).toBe('1/1');
  }, 20000);

  it('moves through all 3 sentences in full writeMode to the done screen', async () => {
    const db = await import('../../services/db');
    db.saveLearnedWord.mockClear();
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    render(<LazyMotion features={domMax}><SessionOverlay isOpen mode="practice-word" writeMode="full" targetWordData={wd} /></LazyMotion>);
    await wait(400);
    const sentences = ['The old fable teaches a lesson.', 'My favourite fable is about a fox.', 'Which fable do you remember best?'];
    for (let i = 0; i < 3; i++) {
      expect(document.body.textContent).toMatch(new RegExp(`${i + 1} of 3`));
      expect(document.querySelector('.num')?.textContent).toBe(`${i}/3`);
      fireEvent.change(document.querySelector('textarea'), { target: { value: sentences[i] } });
      await wait(50);
      fireEvent.click(screen.getByText('Submit to AI tutor'));
      await wait(1800);
    }
    expect(db.saveLearnedWord.mock.calls.length).toBe(1);
    expect(document.body.textContent).toMatch(/fable added/);
    expect(document.querySelector('.num')?.textContent).toBe('3/3');
  }, 20000);

  it('accepts inflections like -ies for words ending in -y', async () => {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    const subsidyWord = { word: 'subsidy', definition: 'financial aid given by government' };
    const { Write } = await import('../../features/session/steps/Write');
    render(<LazyMotion features={domMax}><Write wordData={subsidyWord} /></LazyMotion>);
    await wait(200);

    fireEvent.change(document.querySelector('textarea'), {
      target: { value: 'The government provided emergency subsidies to small businesses.' }
    });
    await wait(50);
    fireEvent.click(screen.getByText('Submit to AI tutor'));
    await wait(500);

    // Should NOT show the preflight error "Remember to include the word"
    expect(document.body.textContent).not.toMatch(/Remember to include the word/);
  });

  it('passes promptSentence hint to evaluateSentence and guards coach example with target word', async () => {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    const ai = await import('../../services/ai');
    ai.evaluateSentence.mockImplementationOnce(async () => ({
      isCorrect: false,
      feedback: 'Awkward phrasing.',
      structuralDiagnosis: 'Try rewording directly.',
      reframedSentence: 'This sentence does not have the key term.', // Missing target word!
      habitKey: 'literal-collocation'
    }));

    const wordDataWithHint = {
      word: 'prudent',
      definition: 'acting with care and thought',
      example: 'It is prudent to save money for emergencies.',
      practiceHints: { factual: 'It is wise to prepare for difficult times.' }
    };
    const { Write } = await import('../../features/session/steps/Write');
    render(<LazyMotion features={domMax}><Write wordData={wordDataWithHint} /></LazyMotion>);
    await wait(200);

    // Initial rewrite prompt should show the hint
    expect(document.body.textContent).toMatch(/It is wise to prepare for difficult times/);

    fireEvent.change(document.querySelector('textarea'), {
      target: { value: 'He made a prudent act yesterday.' }
    });
    await wait(50);
    fireEvent.click(screen.getByText('Submit to AI tutor'));
    await wait(500);

    // Verify evaluateSentence was called with 'Flexible' (activate mode) and cfg.hint as promptSentence
    expect(ai.evaluateSentence).toHaveBeenCalledWith(
      'prudent',
      'Flexible',
      'He made a prudent act yesterday.',
      expect.anything(),
      false,
      '',
      'It is wise to prepare for difficult times.'
    );

    // Now click stuck button
    fireEvent.click(screen.getByText(/I'm stuck — show coach's example/));
    await wait(100);

    // Coach's example should fallback to wordData.example because reframedSentence missed "prudent"
    expect(document.body.textContent).toMatch(/It is prudent to save money for emergencies/);

    // Click "Copy & adapt"
    fireEvent.click(screen.getByText('Copy & adapt'));
    await wait(50);
    expect(document.querySelector('textarea').value).toBe('It is prudent to save money for emergencies.');

    // Submitting the copied coach example auto-accepts without re-calling evaluateSentence
    ai.evaluateSentence.mockClear();
    fireEvent.click(screen.getByText('Submit revision →'));
    await wait(200);
    expect(ai.evaluateSentence).not.toHaveBeenCalled();
    expect(document.body.textContent).toMatch(/Clean phrasing/);
  });

  it('uses upgraded generatePracticeHints with bonus dictionary words and falls back per-slot when partial', async () => {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    const ai = await import('../../services/ai');
    ai.generatePracticeHints.mockResolvedValueOnce({
      factual: 'Cold-water reefs grow slowly even though deep currents stay candidly harsh.',
      personal: '',
      question: 'Why do calm pilots stay steady when alerts flash?',
      usedDictionaryWords: { factual: ['candidly'], personal: [], question: [] }
    });

    const wordDataWithBaseline = {
      word: 'resilient',
      definition: 'able to recover quickly',
      practiceHints: {
        factual: 'Fallback factual prompt.',
        personal: 'Fallback personal prompt.',
        question: 'Fallback question prompt?'
      }
    };
    const { Write } = await import('../../features/session/steps/Write');
    render(<LazyMotion features={domMax}><Write wordData={wordDataWithBaseline} userLevel={3} writeMode="full" /></LazyMotion>);
    await wait(100);

    expect(document.body.textContent).toMatch(/Cold-water reefs grow slowly/);
    expect(document.body.textContent).toMatch(/From your dictionary:\s*candidly/);

    fireEvent.change(document.querySelector('textarea'), {
      target: { value: 'Deep-sea reefs are surprisingly resilient in harsh currents.' }
    });
    await wait(50);
    fireEvent.click(screen.getByText('Submit to AI tutor'));
    await wait(1200);

    expect(ai.evaluateSentence).toHaveBeenCalledWith(
      'resilient',
      'Factual',
      'Deep-sea reefs are surprisingly resilient in harsh currents.',
      expect.anything(),
      false,
      '',
      'Cold-water reefs grow slowly even though deep currents stay candidly harsh.'
    );
    // Step 2 had empty string in dynamicHints -> falls back per-slot to baseline personal prompt
    expect(document.body.textContent).toMatch(/Fallback personal prompt/);
  });

  it('falls back to baseline hints after 3.5s soft timeout and ignores late AI responses', async () => {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    const ai = await import('../../services/ai');
    let resolveLate;
    ai.generatePracticeHints.mockImplementationOnce(() => new Promise((r) => { resolveLate = r; }));

    const wordDataWithBaseline = {
      word: 'prudent',
      definition: 'careful and wise',
      practiceHints: { factual: 'Baseline careful insight.' }
    };
    const { Write } = await import('../../features/session/steps/Write');
    render(<LazyMotion features={domMax}><Write wordData={wordDataWithBaseline} /></LazyMotion>);

    await wait(3700);
    expect(document.body.textContent).toMatch(/Baseline careful insight/);

    // Late resolution must not overwrite the settled baseline prompt
    await act(async () => {
      resolveLate({ factual: 'Late upgraded insight that should be ignored.', usedDictionaryWords: { factual: ['lateword'] } });
    });
    expect(document.body.textContent).toMatch(/Baseline careful insight/);
    expect(document.body.textContent).not.toMatch(/Late upgraded insight/);
  }, 10000);
});
