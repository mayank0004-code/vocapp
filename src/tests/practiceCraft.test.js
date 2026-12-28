import { describe, it, expect } from 'vitest';
import {
  getTierUnlockStatus,
  validateExerciseForPillar,
  enrichTapToSwap,
  buildLocalDeckDrill,
  formatClauseChip,
  findDictionaryWord,
  shuffleSpotAndFix,
} from '../features/practice/craft';

describe('Practice Craft Engine Upgrades', () => {
  it('formats singular/plural drill counts and consistent tier names in getTierUnlockStatus', () => {
    const oneLeft = getTierUnlockStatus({ tierCompletions: { 1: 2 } }, []);
    expect(oneLeft[2].unlocked).toBe(false);
    expect(oneLeft[2].reason).toBe('Complete 1 more Spot & Fix drill to unlock Polish');

    const twoLeft = getTierUnlockStatus({ tierCompletions: { 1: 1 } }, []);
    expect(twoLeft[2].reason).toBe('Complete 2 more Spot & Fix drills to unlock Polish');
  });

  it('rejects punctuation drills hijacked by verb tense changes', () => {
    const hijacked = {
      type: 'spot-and-fix',
      word: 'indifferent',
      options: [
        "The manager remained indifferent to the team's struggles yesterday, and refused to help them.",
        "The manager remained indifferent to the team's struggles yesterday, and refuses to help them.",
        "The manager remains indifferent to the team's struggles yesterday, and refused to help them.",
      ],
      correctIndex: 0,
    };
    expect(validateExerciseForPillar(hijacked, 'punctuation', 1)).toBe(false);

    const validPunct = {
      type: 'spot-and-fix',
      word: 'inevitable',
      options: [
        'Change was inevitable we embraced it with open arms.',
        'Change was inevitable, so we embraced it with open arms.',
        'Change was inevitable, we embraced it with open arms.',
      ],
      correctIndex: 1,
    };
    expect(validateExerciseForPillar(validPunct, 'punctuation', 1)).toBe(true);
  });

  it('rejects spot-and-fix with an unrelated 3rd distractor option', () => {
    const broken = {
      type: 'spot-and-fix',
      word: 'consortium',
      options: [
        'The medical consortium announced a major research breakthrough yesterday, but experts still question their safety data.',
        'The medical consortium announced a major research breakthrough yesterday, and experts still questioned their safety data.',
        'A precarious consortium of tech companies formed last year to overhaul the digital infrastructure.',
      ],
      correctIndex: 1,
    };
    expect(validateExerciseForPillar(broken, 'grammar', 1)).toBe(false);
  });

  it('builds deck-word-centered tap-to-punctuate and clause-builder drills from user word examples', () => {
    const deckWord = {
      word: 'abstruse',
      definition: 'difficult to understand',
      example: 'Although the lecture felt abstruse at first, the vivid examples made every concept click.',
    };

    const punctDrill = buildLocalDeckDrill('punctuation', 2, deckWord, 2);
    expect(punctDrill).toBeTruthy();
    expect(punctDrill.word).toBe('abstruse');
    expect(validateExerciseForPillar(punctDrill, 'punctuation', 2)).toBe(true);

    const flowDrill = buildLocalDeckDrill('flow', 1, deckWord, 2);
    expect(flowDrill).toBeTruthy();
    expect(flowDrill.word).toBe('abstruse');
    expect(validateExerciseForPillar(flowDrill, 'flow', 1)).toBe(true);
  });

  it('enriches tap-to-swap with clickable distractor spans', () => {
    const enriched = enrichTapToSwap({
      type: 'tap-to-swap',
      word: 'lucid',
      beforeText: 'Her explanation was completely lucid, ',
      afterText: ' the underlying concepts were notoriously complex.',
      currentWeakToken: 'and',
      swappableTokens: ['and', 'even though', 'because'],
      correctToken: 'even though',
    });
    expect(Array.isArray(enriched.distractorSpans)).toBe(true);
    expect(enriched.distractorSpans.length).toBe(2);
  });

  it('omits opening capitalization and trailing punctuation on clause-builder chips', () => {
    expect(formatClauseChip('Although the explanation was long,', { isFirst: true })).toBe('although the explanation was long');
    expect(formatClauseChip("winning everyone's immediate praise.", { isLast: true })).toBe("winning everyone's immediate praise");
    expect(formatClauseChip('her final summary', {})).toBe('her final summary');
    expect(formatClauseChip('“Even though it rained,', { isFirst: true })).toBe('“even though it rained');
    // Preserve pronoun I / contractions and acronyms
    expect(formatClauseChip('I closed my eyes', { isFirst: true })).toBe('I closed my eyes');
    expect(formatClauseChip("I'm ready to leave,", { isFirst: true })).toBe("I'm ready to leave");
    expect(formatClauseChip('NASA launched the probe,', { isFirst: true })).toBe('NASA launched the probe');
    // Strip ! and ? at the end too
    expect(formatClauseChip('what happens next?', { isLast: true })).toBe('what happens next');
    expect(formatClauseChip('it worked brilliantly!', { isLast: true })).toBe('it worked brilliantly');
  });

  it('shuffles spot-and-fix options while preserving the correct answer text', () => {
    const drill = {
      type: 'spot-and-fix',
      options: ['Wrong A', 'Right B', 'Wrong C'],
      correctIndex: 1,
    };
    const shuffled = shuffleSpotAndFix(drill);
    expect(shuffled.options).toHaveLength(3);
    expect([...shuffled.options].sort()).toEqual(['Right B', 'Wrong A', 'Wrong C']);
    expect(shuffled.options[shuffled.correctIndex]).toBe('Right B');
  });

  it('finds dictionary entries by exact word or wordFamily form', () => {
    const dict = [
      { word: 'succinct', definition: 'brief and clearly expressed', wordFamily: ['succinctly', 'succinctness'] },
      { word: 'subsidy', definition: 'financial aid from government', wordFamily: ['subsidies', 'subsidize'] },
    ];
    expect(findDictionaryWord(dict, 'Succinct')?.word).toBe('succinct');
    expect(findDictionaryWord(dict, 'succinctly')?.word).toBe('succinct');
    expect(findDictionaryWord(dict, 'subsidies')?.word).toBe('subsidy');
    expect(findDictionaryWord(dict, 'unknown')).toBeNull();
  });
});
