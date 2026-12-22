// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { LazyMotion, domMax } from 'framer-motion';

let n = 0;
vi.mock('../../services/ai', () => ({
  generateCraftExercise: vi.fn(async (pillar, tier, word) => {
    n += 1;
    return { type: 'spot-and-fix', word, clunkySentence: `Clunky number ${n}.`, options: [`Option A${n}`, `Option B${n}`, `Option C${n}`], correctIndex: 0, explanation: `Because ${n}.` };
  }),
  evaluateCraftSubmission: vi.fn(),
  reportCachedItem: vi.fn(async () => ({ recorded: true, duplicate: false, status: 'active', flagCount: 1 })),
}));
vi.mock('../../services/db', async (orig) => {
  const real = await orig();
  return {
    calcCraftLevel: real.calcCraftLevel,
    recordCraftProgress: vi.fn(async () => {}),
    deductCraftXP: vi.fn(async () => {}),
    saveToAnthology: vi.fn(async () => {}),
    getUserMistakePatterns: vi.fn(async () => ''),
    getUserEnglishLevel: vi.fn(async () => ({ level: 1 })),
    recordStudioSlip: vi.fn(async () => {}),
    recordStudioHabitSuccess: vi.fn(async () => {}),
    recordTodayProgress: vi.fn(async () => {}),
  };
});
vi.mock('../../firebase', () => ({ db: {}, auth: {}, app: {}, messaging: null }));
const craftStable = {};
const vaultStable = [];
const userStable = { uid: 'u1' };
const words = [{ id: 'alpha', word: 'alpha', definition: 'a' }, { id: 'bravo', word: 'bravo', definition: 'b' }];
vi.mock('../../data/DataProvider', () => ({
  useData: () => ({ currentUser: userStable, loaded: true }),
  useStats: () => ({ craft: craftStable }),
  useVault: () => ({ allMistakes: vaultStable }),
  useWords: () => ({ allWords: words }),
}));

import { DrillPage } from '../../features/practice/DrillPage';
import { recordCraftProgress } from '../../services/db';
import { evaluateCraftSubmission } from '../../services/ai';
const wait = (ms) => act(() => new Promise(r => setTimeout(r, ms)));

describe('drill advances', () => {
  it('loads a second exercise after the first is answered', async () => {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    render(<LazyMotion features={domMax}><DrillPage skillId={0} initialTier={1} /></LazyMotion>);
    await wait(2500);
    const txt = () => document.body.textContent;
    fireEvent.click(screen.getByText('Option A1'));
    await wait(600);
    const next = screen.getByText(/Next exercise/i);
    fireEvent.click(next);
    await wait(1500);
    expect(/Option A2/.test(txt())).toBe(true);
  }, 20000);

  it('redeems a Tier 3 Vault mistake when the user types its reframed sentence even if the word is outside dictionary', async () => {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    vi.mocked(recordCraftProgress).mockClear();
    vi.mocked(evaluateCraftSubmission).mockClear();

    const targetedMistake = {
      id: 'm-ephemeral',
      word: 'ephemeral',
      pillar: 'grammar',
      originalSentence: 'The joy was ephemeral and they forgets it.',
      reframedSentence: 'The joy was ephemeral, yet they remembered it.',
      ruleOfThumb: 'Keep tense consistent across the clause.',
    };

    render(
      <LazyMotion features={domMax}>
        <DrillPage skillId={0} initialTier={3} mistake={targetedMistake} />
      </LazyMotion>
    );
    await wait(400);

    expect(screen.getByText(/The joy was ephemeral and they forgets it\./i)).toBeTruthy();

    const textarea = screen.getByPlaceholderText(/Rewrite with natural harmony/i);
    fireEvent.change(textarea, { target: { value: 'The joy was ephemeral, yet they remembered it.' } });
    fireEvent.click(screen.getByText(/Redeem sentence/i));
    await wait(200);

    expect(document.body.textContent).toMatch(/Mastered/i);
    expect(evaluateCraftSubmission).not.toHaveBeenCalled();
    expect(recordCraftProgress).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        tier: 3,
        redeemedMistakeId: 'm-ephemeral',
      })
    );
  });
});
