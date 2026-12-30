'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  validateDictionaryEntry,
  validatePracticeHints,
  validateFlashcardEntry,
  validateClozeEntry,
  validateCraftExercise,
  validateComboEvaluation
} = require('./validators');

test('validateDictionaryEntry enforces strict allowlist and strips PII/extra fields', () => {
  const res = validateDictionaryEntry({
    isValid: true,
    word: 'Prudent',
    wordFamily: ['prudence', 'prudently', 'imprudent', 'prudent'],
    partOfSpeech: 'Adjective',
    baseLemma: 'prudent',
    definition: 'Acting with or showing care and thought for the future.',
    origin: 'Latin prudens',
    vibeCheck: 'Thoughtful, measured, professional.',
    contextMeaning: 'Making careful long-term choices.',
    collocations: ['prudent choice', 'prudent investment'],
    example: 'A prudent saver sets aside an emergency fund.',
    commonMistakes: ['Confusing prudent with shy.'],
    practiceHints: {
      factual: 'Central banks raise rates slowly to keep inflation steady.',
      personal: 'I was prudent before buying my first apartment.', // leaks target word!
      question: 'When did caution save you from a costly mistake'
    },
    userId: 'SHOULD_BE_STRIPPED',
    contextSentence: 'PRIVATE_CONTEXT_SHOULD_BE_STRIPPED'
  });

  assert.equal(res.ok, true);
  assert.equal(res.canonicalKey, 'prudent');
  assert.deepEqual(res.value.wordFamily, ['prudence', 'prudently']);
  assert.equal(res.value.partOfSpeech, 'adjective');
  assert.equal(res.value.practiceHints.personal, '');
  assert.equal(res.value.practiceHints.question.endsWith('?'), true);
  assert.equal('userId' in res.value, false);
  assert.equal('contextSentence' in res.value, false);
});

test('validatePracticeHints flags partial responses as incomplete', () => {
  const partial = validatePracticeHints({
    factual: 'Cities plant street trees to cool dense concrete neighborhoods down.',
    personal: 'I stayed resilient when the project plan shifted suddenly.', // leaks resilient!
    question: 'What daily habit keeps your focus steady under pressure?'
  }, 'resilient', ['resilience']);

  assert.equal(partial.ok, true);
  assert.equal(partial.complete, false);
  assert.equal(partial.validCount, 2);
  assert.equal(partial.value.personal, '');

  const full = validatePracticeHints({
    factual: 'Cities plant street trees to cool dense concrete neighborhoods down.',
    personal: 'My team bounced back quickly after losing a major client.',
    question: 'What daily habit keeps your focus steady under pressure?'
  }, 'resilient', ['resilience']);
  assert.equal(full.ok, true);
  assert.equal(full.complete, true);
  assert.equal(full.validCount, 3);
});

test('validateFlashcardEntry rejects leaked answers and preserves valid secondary meanings', () => {
  const leaked = validateFlashcardEntry({
    primary: {
      definition: 'An official penalty or approval.',
      question: 'Which word means a formal sanction?',
      relatesTo: 'Trade disputes.',
      memoryTrigger: 'A seal on a contract.'
    }
  }, 'sanction');
  assert.equal(leaked.ok, false);

  const good = validateFlashcardEntry({
    partOfSpeech: 'verb/noun',
    primary: {
      definition: 'A threatened penalty for disobeying a law.',
      question: 'What term describes an official trade penalty?',
      relatesTo: 'Countries often respond to treaty breaches with restrictions.',
      memoryTrigger: 'Picture a referee holding up a red card to a nation.'
    },
    hasSecondaryMeaning: true,
    secondary: {
      definition: 'Official permission or approval for an action.',
      question: 'What term means granting formal approval to proceed?',
      relatesTo: 'A board approves a new policy before launch.',
      memoryTrigger: 'A green rubber stamp approving the plan.',
      secondarySummary: 'Official approval (e.g., the board gave its approval).'
    }
  }, 'sanction');
  assert.equal(good.ok, true);
  assert.equal(good.value.hasSecondaryMeaning, true);
  assert.equal(good.value.secondary.secondarySummary.includes('Official approval'), true);
});

test('validateClozeEntry enforces single blank and rejects leaks', () => {
  assert.equal(validateClozeEntry({
    question: 'The prudent CFO delayed the ________ plan.',
    explanation: 'Fits the meaning.'
  }, 'prudent', 'workplace', 'Workplace', 3).ok, false);

  const ok = validateClozeEntry({
    question: 'The ________ CFO delayed the risky expansion until cash flow stabilized.',
    explanation: 'Shows careful judgment before committing funds.'
  }, 'prudent', 'workplace', 'Workplace', 3);
  assert.equal(ok.ok, true);
  assert.equal(ok.value.question.includes('________'), true);
});

test('validateCraftExercise mirrors craft.js parity and blocks fallbacks', () => {
  // Diverged 3rd option rejected (checks overlap 1-2 as well!)
  const diverged = validateCraftExercise({
    type: 'spot-and-fix',
    options: [
      'The team remained resilient during the long quarterly budget freeze.',
      'The team remained resilient during the long quarterly budget freeze, anyway.',
      'Birds fly south every autumn across wide mountain ranges.'
    ],
    correctIndex: 0,
    explanation: 'Concise ending.'
  }, 'flow', 1, 'resilient');
  assert.equal(diverged.ok, false);

  // Pure verb tense hijack in Flow rejected
  const tenseHijack = validateCraftExercise({
    type: 'spot-and-fix',
    options: [
      'The resilient team refuse the offer yesterday.',
      'The resilient team refuses the offer yesterday.',
      'The resilient team refused the offer yesterday.'
    ],
    correctIndex: 2,
    explanation: 'Past tense harmony.'
  }, 'flow', 1, 'resilient');
  assert.equal(tenseHijack.ok, false);

  // Punctuation with zero punctuation variance rejected
  const punctHijack = validateCraftExercise({
    type: 'spot-and-fix',
    options: [
      'The resilient team refuse the offer yesterday.',
      'The resilient team refuses the offer yesterday.',
      'The resilient team refused the offer yesterday.'
    ],
    correctIndex: 2,
    explanation: 'Tense error.'
  }, 'punctuation', 1, 'resilient');
  assert.equal(punctHijack.ok, false);

  // Hardcoded fallback fingerprint rejected
  const fallback = validateCraftExercise({
    type: 'spot-and-fix',
    options: [
      'The project was resilient yesterday, but today they gives up too easily.',
      'The project was resilient yesterday, but today they give up too easily.',
      'The project is resilient yesterday, but today they giving up too easily.'
    ],
    correctIndex: 1,
    explanation: 'Harmony.'
  }, 'grammar', 1, 'resilient');
  assert.equal(fallback.ok, false);

  // Valid spot-and-fix accepted with strict allowlist & canonical habitKey
  const valid = validateCraftExercise({
    type: 'spot-and-fix',
    habitKey: 'comma-splice',
    options: [
      'The plan was resilient, it survived every setback.',
      'The plan was resilient; it survived every setback.',
      'The plan was resilient it survived every setback.'
    ],
    correctIndex: 1,
    explanation: 'A semicolon cleanly links two complete thoughts.',
    vaultMistake: { originalSentence: 'PRIVATE_LEAK' }
  }, 'punctuation', 1, 'resilient');
  assert.equal(valid.ok, true);
  assert.equal(valid.habitKey, 'comma-splice');
  assert.equal('vaultMistake' in valid.payload, false);

  // Valid tap-to-swap accepted
  const swap = validateCraftExercise({
    type: 'tap-to-swap',
    beforeText: 'The plan looked resilient, ',
    afterText: ' the budget tightened suddenly.',
    currentWeakToken: 'and so',
    swappableTokens: ['and so', 'even after', 'wherefore'],
    correctToken: 'even after',
    explanation: 'Clear contrast.'
  }, 'flow', 2, 'resilient');
  assert.equal(swap.ok, true);

  // tap-to-punctuate rejects marks not present in allowedMarks
  const badPunct = validateCraftExercise({
    type: 'tap-to-punctuate',
    segments: ['The plan looked resilient', 'however it failed.'],
    correctMarks: [':'],
    allowedMarks: ['none', ',', ';', '—'],
    targetSentence: 'The plan looked resilient: however it failed.',
    explanation: 'Colon.'
  }, 'punctuation', 1, 'resilient');
  assert.equal(badPunct.ok, false);
  assert.equal(badPunct.reason, 'mark_not_allowed');

  // meaningInSentence is sanitized and preserved when provided
  const withMeaning = validateCraftExercise({
    type: 'tap-to-punctuate',
    segments: ['The plan looked resilient', 'yet it still needed revision.'],
    correctMarks: [','],
    allowedMarks: ['none', ',', ';', '—'],
    targetSentence: 'The plan looked resilient, yet it still needed revision.',
    meaningInSentence: 'Here, "resilient" means able to withstand setbacks.',
    explanation: 'Comma before coordinating conjunction.'
  }, 'punctuation', 1, 'resilient');
  assert.equal(withMeaning.ok, true);
  assert.equal(withMeaning.payload.meaningInSentence, 'Here, "resilient" means able to withstand setbacks.');
});

test('validateComboEvaluation enforces deterministic presence, habit clamping, and reframedSentence guards', () => {
  const requested = [
    { word: 'prudent', definition: 'wise and careful' },
    { word: 'resilient', definition: 'able to recover quickly' },
    { word: 'candid', definition: 'truthful and straightforward' }
  ];

  // Deterministic presence overrides hallucinated AI "isValid: true" for missing word
  // and recovers a dropped word evaluation entry.
  const partial = validateComboEvaluation({
    wordEvaluations: [
      { word: 'prudent', isValid: true, note: 'Natural choice.' },
      { word: 'candid', isValid: true, note: 'AI hallucinated this.' }
      // "resilient" dropped by AI
    ],
    sentenceIsNatural: true,
    habitKey: 'made-up-habit',
    reframedSentence: 'Only prudent planners stay calm.' // misses resilient & candid -> cleared
  }, requested, 'A prudent leader stays resilient through every setback.');

  const byWord = Object.fromEntries(partial.wordEvaluations.map((w) => [w.word, w]));
  assert.equal(byWord.prudent.present, true);
  assert.equal(byWord.prudent.isValid, true);
  assert.equal(byWord.resilient.present, true);
  assert.equal(byWord.resilient.isValid, false);
  assert.equal(byWord.candid.present, false);
  assert.equal(byWord.candid.isValid, false);
  assert.equal(partial.allWordsValid, false);
  assert.equal(partial.isClean, false);
  assert.equal(partial.habitKey, 'other');
  assert.equal(partial.reframedSentence, '');

  // Verbatim echo reframedSentence is cleared even when all words are present
  const echo = validateComboEvaluation({
    wordEvaluations: [
      { word: 'prudent', isValid: true, note: 'Good.' },
      { word: 'resilient', isValid: true, note: 'Good.' }
    ],
    sentenceIsNatural: true,
    reframedSentence: 'A prudent leader stays resilient!'
  }, requested.slice(0, 2), 'a prudent leader stays resilient.');
  assert.equal(echo.isClean, true);
  assert.equal(echo.allWordsValid, true);
  assert.equal(echo.habitKey, '');
  assert.equal(echo.reframedSentence, '');

  // Valid reframedSentence containing all target words is preserved
  const improved = validateComboEvaluation({
    wordEvaluations: [
      { word: 'prudent', isValid: true, note: 'Fine.' },
      { word: 'resilient', isValid: false, note: 'Awkward form.' }
    ],
    sentenceIsNatural: false,
    habitKey: 'literal-collocation',
    reframedSentence: 'A prudent leader stays resilient during crises.'
  }, requested.slice(0, 2), 'A prudent leader stays resiliently during crises.');
  assert.equal(improved.habitKey, 'literal-collocation');
  assert.equal(improved.reframedSentence, 'A prudent leader stays resilient during crises.');
});
