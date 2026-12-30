'use strict';

const { CANONICAL_HABIT_SET } = require('./constants');
const {
  normalizeLookupKey,
  sanitizeTextInput,
  sanitizeHintSentence,
  hasForbiddenTargetLeak,
  containsTargetWord,
  normalizeComparableSentence,
  countWords
} = require('./keys');

const NEGATED_PREFIX_RE = /^(?:im|un|in|dis|non|ir|il)/i;

const FALLBACK_FINGERPRINTS = [
  /yesterday, but today they gives? up too easily\./i,
  /they overcame every obstacle with calm determination\./i,
  /but nobody understood nothing\./i,
  /^describe a challenging moment where being .+ changed the final outcome\.$/i
];

function isFallbackFingerprint(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  return FALLBACK_FINGERPRINTS.some((re) => re.test(s));
}

function cleanStringArray(arr, maxItems = 6, maxLen = 200) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const cleaned = sanitizeTextInput(item, maxLen);
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function cleanWordFamily(arr, canonicalLower) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const cleaned = sanitizeTextInput(item, 40);
    const lower = cleaned.toLowerCase();
    if (!lower || lower === canonicalLower || seen.has(lower)) continue;
    // Exclude trivial negated antonyms like "imprudent" for "prudent"
    if (
      NEGATED_PREFIX_RE.test(lower) &&
      lower.endsWith(canonicalLower) &&
      lower.length - canonicalLower.length >= 2 &&
      lower.length - canonicalLower.length <= 3
    ) {
      continue;
    }
    seen.add(lower);
    out.push(cleaned);
    if (out.length >= 8) break;
  }
  return out;
}

function validateDictionaryEntry(parsed) {
  if (!parsed || typeof parsed !== 'object' || parsed.isValid !== true) {
    return { ok: false, reason: 'not_valid_word' };
  }
  const canonicalKey = normalizeLookupKey(parsed.word);
  if (!canonicalKey) {
    return { ok: false, reason: 'invalid_canonical_word' };
  }
  const definition = sanitizeTextInput(parsed.definition, 500);
  const example = sanitizeTextInput(parsed.example, 400);
  if (definition.length < 8) return { ok: false, reason: 'definition_too_short' };
  if (example.length < 12) return { ok: false, reason: 'example_too_short' };

  const collocations = cleanStringArray(parsed.collocations, 5, 100);
  if (collocations.length === 0) return { ok: false, reason: 'missing_collocations' };

  const wordFamily = cleanWordFamily(parsed.wordFamily, canonicalKey);
  const commonMistakes = cleanStringArray(parsed.commonMistakes, 4, 240);
  const origin = sanitizeTextInput(parsed.origin, 320);
  const vibeCheck = sanitizeTextInput(parsed.vibeCheck, 240);
  const contextMeaning = sanitizeTextInput(parsed.contextMeaning, 320);
  const partOfSpeech = sanitizeTextInput(parsed.partOfSpeech, 40).toLowerCase();
  const baseLemmaRaw = normalizeLookupKey(parsed.baseLemma || parsed.word);
  const baseLemma = baseLemmaRaw || canonicalKey;

  const rawHints = parsed.practiceHints && typeof parsed.practiceHints === 'object' ? parsed.practiceHints : {};
  const cleanSlot = (val) => {
    const s = sanitizeHintSentence(val);
    if (!s || hasForbiddenTargetLeak(canonicalKey, wordFamily, s)) return '';
    return sanitizeTextInput(s, 240);
  };
  const factual = cleanSlot(rawHints.factual);
  const personal = cleanSlot(rawHints.personal);
  let question = cleanSlot(rawHints.question);
  if (question && !question.endsWith('?')) {
    question = `${question.replace(/[.!]+$/, '')}?`;
  }

  return {
    ok: true,
    canonicalKey,
    value: {
      isValid: true,
      word: sanitizeTextInput(parsed.word, 40),
      wordFamily,
      partOfSpeech,
      baseLemma,
      definition,
      origin,
      vibeCheck,
      contextMeaning,
      collocations,
      example,
      commonMistakes,
      practiceHints: { factual, personal, question }
    }
  };
}

function validatePracticeHints(parsed, word, wordFamily = []) {
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, complete: false, validCount: 0, reason: 'invalid_object' };
  }
  const cleanSlot = (val, requireQuestion = false) => {
    const s = sanitizeHintSentence(val);
    if (!s) return '';
    if (hasForbiddenTargetLeak(word, wordFamily, s)) return '';
    const wc = countWords(s);
    if (wc < 4 || wc > 24) return '';
    let finalText = sanitizeTextInput(s, 240);
    if (requireQuestion && !finalText.endsWith('?')) {
      finalText = `${finalText.replace(/[.!]+$/, '')}?`;
    }
    return finalText;
  };

  const factual = cleanSlot(parsed.factual);
  const personal = cleanSlot(parsed.personal);
  const question = cleanSlot(parsed.question, true);
  const validCount = [factual, personal, question].filter(Boolean).length;

  return {
    ok: validCount >= 1,
    complete: validCount === 3,
    validCount,
    value: { factual, personal, question }
  };
}

function validateFlashcardMeaningBlock(block, word, wordFamily = []) {
  if (!block || typeof block !== 'object') return null;
  const definition = sanitizeTextInput(block.definition, 320);
  const question = sanitizeTextInput(block.question, 260);
  const relatesTo = sanitizeTextInput(block.relatesTo, 320);
  const memoryTrigger = sanitizeTextInput(block.memoryTrigger, 320);
  const explanation = sanitizeTextInput(block.explanation || definition, 360);

  if (!definition || !question || !relatesTo || !memoryTrigger) return null;
  if (/_{2,}/.test(question)) return null;
  if (hasForbiddenTargetLeak(word, wordFamily, question)) return null;
  if (hasForbiddenTargetLeak(word, wordFamily, relatesTo)) return null;
  if (hasForbiddenTargetLeak(word, wordFamily, memoryTrigger)) return null;

  return {
    definition,
    question,
    relatesTo,
    memoryTrigger,
    explanation
  };
}

function validateFlashcardEntry(parsed, word, wordFamily = []) {
  const cleanWord = normalizeLookupKey(word);
  if (!cleanWord || !parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'invalid_input' };
  }
  const primary = validateFlashcardMeaningBlock(parsed.primary, word, wordFamily);
  if (!primary) return { ok: false, reason: 'invalid_primary_block' };

  let hasSecondaryMeaning = parsed.hasSecondaryMeaning === true;
  let secondary = null;
  if (hasSecondaryMeaning) {
    secondary = validateFlashcardMeaningBlock(parsed.secondary, word, wordFamily);
    if (!secondary) {
      hasSecondaryMeaning = false;
    } else {
      secondary.secondarySummary = sanitizeTextInput(
        parsed.secondary?.secondarySummary || `${secondary.definition}`,
        320
      );
    }
  }

  return {
    ok: true,
    value: {
      word: sanitizeTextInput(word, 40),
      cleanWord,
      partOfSpeech: sanitizeTextInput(parsed.partOfSpeech, 40).toLowerCase(),
      primary,
      hasSecondaryMeaning,
      secondary
    }
  };
}

function validateClozeEntry(parsed, word, domain, domainName, level) {
  const cleanWord = normalizeLookupKey(word);
  if (!cleanWord || !parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'invalid_input' };
  }
  let question = sanitizeTextInput(parsed.question, 320);
  if (!question || question.length < 18) return { ok: false, reason: 'question_too_short' };
  // Normalize 2+ underscores to exactly 8
  question = question.replace(/_{2,}/g, '________');
  const blanks = question.match(/________/g) || [];
  if (blanks.length !== 1) return { ok: false, reason: 'must_have_single_blank' };
  if (containsTargetWord(word, question.replace('________', ' '))) {
    return { ok: false, reason: 'target_word_leaked' };
  }
  const explanation = sanitizeTextInput(parsed.explanation, 320);
  if (!explanation) return { ok: false, reason: 'missing_explanation' };

  return {
    ok: true,
    value: {
      word: sanitizeTextInput(word, 40),
      cleanWord,
      level: Math.min(5, Math.max(1, parseInt(level, 10) || 1)),
      domain: sanitizeTextInput(domain, 32),
      domainName: sanitizeTextInput(domainName, 60),
      question,
      correctAnswer: sanitizeTextInput(word, 40),
      partOfSpeech: sanitizeTextInput(parsed.partOfSpeech, 40).toLowerCase(),
      explanation
    }
  };
}

function normalizeHabitKey(raw) {
  const k = String(raw || '').trim().toLowerCase();
  return CANONICAL_HABIT_SET.has(k) ? k : '';
}

function validateCraftExercise(parsed, pillar, tier, targetWord) {
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'invalid_object' };
  }
  const p = String(pillar || '').toLowerCase();
  const t = Number(tier) || 1;
  const word = sanitizeTextInput(targetWord || parsed.word, 40);
  const type = String(parsed.type || '').trim();
  const habitKey = normalizeHabitKey(parsed.habitKey);
  const featureTag = sanitizeTextInput(parsed.featureTag, 60);
  const meaningInSentence = sanitizeTextInput(parsed.meaningInSentence, 220);
  const meaningField = meaningInSentence ? { meaningInSentence } : {};

  if (type === 'spot-and-fix') {
    const opts = Array.isArray(parsed.options)
      ? parsed.options.map((o) => sanitizeTextInput(o, 320)).filter(Boolean)
      : [];
    if (opts.length !== 3) return { ok: false, reason: 'spot_and_fix_option_count' };
    if (new Set(opts.map((o) => o.toLowerCase())).size < 3) {
      return { ok: false, reason: 'spot_and_fix_duplicates' };
    }
    if (opts.some(isFallbackFingerprint)) {
      return { ok: false, reason: 'fallback_fingerprint' };
    }
    const idx = Number(parsed.correctIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 2) {
      return { ok: false, reason: 'invalid_correct_index' };
    }

    const toWordSet = (s) => new Set(
      String(s).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2)
    );
    const sets = opts.map(toWordSet);
    const overlap = (a, b) => {
      const denom = Math.max(1, Math.min(a.size, b.size));
      let hits = 0;
      a.forEach((w) => { if (b.has(w)) hits++; });
      return hits / denom;
    };
    if (
      overlap(sets[0], sets[1]) < 0.4 ||
      overlap(sets[0], sets[2]) < 0.4 ||
      overlap(sets[1], sets[2]) < 0.4
    ) {
      return { ok: false, reason: 'options_diverged' };
    }

    if (p === 'punctuation') {
      const punctSigs = new Set(opts.map((o) => o.replace(/[a-zA-Z0-9\s']/g, '')));
      const strippedWords = new Set(
        opts.map((o) => o.toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim())
      );
      if (punctSigs.size < 2 && strippedWords.size >= 2) {
        return { ok: false, reason: 'punctuation_no_variance' };
      }
    }

    if (p === 'context' || p === 'flow') {
      const w0 = opts[0].toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
      const w1 = opts[1].toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
      const w2 = opts[2].toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/);
      if (w0.length === w1.length && w1.length === w2.length) {
        const diffs = [];
        for (let i = 0; i < w0.length; i++) {
          if (w0[i] !== w1[i] || w1[i] !== w2[i]) diffs.push([w0[i], w1[i], w2[i]]);
        }
        if (diffs.length > 0 && diffs.length <= 2) {
          const pureTenseSwap = diffs.every(([a, b, c]) => {
            const prefix = Math.min(a.length, b.length, c.length, 4);
            return prefix >= 3 && a.slice(0, prefix) === b.slice(0, prefix) && b.slice(0, prefix) === c.slice(0, prefix);
          });
          if (pureTenseSwap) return { ok: false, reason: 'pure_tense_swap' };
        }
      }
    }

    const clunkySentence = sanitizeTextInput(parsed.clunkySentence || opts[(idx + 1) % 3], 320);
    const explanation = sanitizeTextInput(parsed.explanation, 360);
    if (!explanation) return { ok: false, reason: 'missing_explanation' };

    return {
      ok: true,
      type,
      habitKey,
      featureTag,
      dedupeText: opts.slice().sort().join('|'),
      payload: {
        type,
        featureTag,
        clunkySentence,
        options: opts,
        correctIndex: idx,
        explanation,
        ...meaningField
      }
    };
  }

  if (type === 'tap-to-swap') {
    if (typeof parsed.beforeText !== 'string' || typeof parsed.afterText !== 'string') {
      return { ok: false, reason: 'missing_before_after' };
    }
    const beforeText = parsed.beforeText.slice(0, 260);
    const afterText = parsed.afterText.slice(0, 260);
    const tokens = cleanStringArray(parsed.swappableTokens, 4, 60);
    const correctToken = sanitizeTextInput(parsed.correctToken, 60);
    const currentWeakToken = sanitizeTextInput(parsed.currentWeakToken, 60);
    if (tokens.length < 2 || !correctToken) return { ok: false, reason: 'invalid_tokens' };
    if (!tokens.some((tok) => tok.toLowerCase() === correctToken.toLowerCase())) {
      return { ok: false, reason: 'correct_token_missing' };
    }
    if (currentWeakToken && currentWeakToken.toLowerCase() === correctToken.toLowerCase()) {
      return { ok: false, reason: 'weak_equals_correct' };
    }
    const joined = `${beforeText}${correctToken}${afterText}`;
    if (!joined.trim() || isFallbackFingerprint(afterText.trim()) || (word && !containsTargetWord(word, joined))) {
      return { ok: false, reason: 'target_word_missing' };
    }
    const distractorSpans = cleanStringArray(parsed.distractorSpans, 3, 60);
    const polishedSentence = sanitizeTextInput(parsed.polishedSentence || joined, 360);
    const explanation = sanitizeTextInput(parsed.explanation, 360);
    if (!explanation) return { ok: false, reason: 'missing_explanation' };

    return {
      ok: true,
      type,
      habitKey,
      featureTag,
      dedupeText: joined,
      payload: {
        type,
        featureTag,
        beforeText,
        afterText,
        currentWeakToken,
        distractorSpans,
        swappableTokens: tokens,
        correctToken,
        polishedSentence,
        explanation,
        ...meaningField
      }
    };
  }

  if (type === 'clause-builder') {
    const clauses = cleanStringArray(parsed.clauses, 6, 120);
    if (clauses.length < 3) return { ok: false, reason: 'too_few_clauses' };
    const targetSentence = sanitizeTextInput(parsed.targetSentence || clauses.join(' '), 360);
    if (!targetSentence || (word && !containsTargetWord(word, targetSentence))) {
      return { ok: false, reason: 'target_word_missing' };
    }
    return {
      ok: true,
      type,
      habitKey,
      featureTag,
      dedupeText: targetSentence,
      payload: {
        type,
        featureTag,
        instruction: sanitizeTextInput(parsed.instruction || 'Tap the phrases in order to build a natural native sentence.', 180),
        clauses,
        targetSentence,
        explanation: sanitizeTextInput(parsed.explanation, 360),
        ...meaningField
      }
    };
  }

  if (type === 'tap-to-punctuate') {
    const segments = Array.isArray(parsed.segments)
      ? parsed.segments.map((s) => sanitizeTextInput(s, 200)).filter(Boolean)
      : [];
    const correctMarks = Array.isArray(parsed.correctMarks)
      ? parsed.correctMarks.map((m) => sanitizeTextInput(m, 10))
      : [];
    if (segments.length < 2 || correctMarks.length !== segments.length - 1) {
      return { ok: false, reason: 'mismatched_segments_marks' };
    }
    const targetSentence = sanitizeTextInput(parsed.targetSentence || segments.join(' '), 360);
    if (word && !containsTargetWord(word, targetSentence)) {
      return { ok: false, reason: 'target_word_missing' };
    }
    const allowedMarks = cleanStringArray(parsed.allowedMarks || ['none', ',', ';', '—'], 5, 10);
    const effectiveAllowed = allowedMarks.length >= 2 ? allowedMarks : ['none', ',', ';', '—'];
    const allowedSet = new Set(effectiveAllowed);
    if (correctMarks.some((mk) => !allowedSet.has(mk))) {
      return { ok: false, reason: 'mark_not_allowed' };
    }
    return {
      ok: true,
      type,
      habitKey,
      featureTag,
      dedupeText: targetSentence,
      payload: {
        type,
        featureTag,
        instruction: sanitizeTextInput(parsed.instruction || 'Tap each pause slot to place the right punctuation mark.', 180),
        segments,
        correctMarks,
        allowedMarks: effectiveAllowed,
        targetSentence,
        explanation: sanitizeTextInput(parsed.explanation, 360),
        ...meaningField
      }
    };
  }

  if (type === 'nuance-duel') {
    const synonymWord = sanitizeTextInput(parsed.synonymWord, 40);
    if (!synonymWord || synonymWord.toLowerCase() === word.toLowerCase()) {
      return { ok: false, reason: 'invalid_synonym' };
    }
    const subType = parsed.subType === 'spot-the-difference' ? 'spot-the-difference' : 'which-word-fits';
    const sentence1 = sanitizeTextInput(parsed.sentence1, 320).replace(/_{2,}/g, '________');
    const sentence2 = subType === 'spot-the-difference'
      ? sanitizeTextInput(parsed.sentence2, 320).replace(/_{2,}/g, '________')
      : '';
    if (!sentence1.includes('________')) return { ok: false, reason: 'missing_blank_1' };
    if (subType === 'spot-the-difference' && !sentence2.includes('________')) {
      return { ok: false, reason: 'missing_blank_2' };
    }
    const correctWord = sanitizeTextInput(parsed.correctWord || parsed.correctMapping?.sentence1 || word, 40);
    const nuanceExplanation = sanitizeTextInput(parsed.nuanceExplanation || parsed.explanation, 420);
    const correctMapping = {
      sentence1: sanitizeTextInput(parsed.correctMapping?.sentence1 || correctWord, 40),
      sentence2: subType === 'spot-the-difference'
        ? sanitizeTextInput(parsed.correctMapping?.sentence2 || synonymWord, 40)
        : ''
    };
    return {
      ok: true,
      type,
      habitKey,
      featureTag: featureTag || 'Nuance Duel',
      dedupeText: `${synonymWord}|${sentence1}|${sentence2}`,
      payload: {
        type,
        subType,
        synonymWord,
        sentence1,
        sentence2,
        correctWord,
        correctMapping,
        hint: sanitizeTextInput(parsed.hint, 200),
        nuanceExplanation,
        explanation: nuanceExplanation,
        ...meaningField
      }
    };
  }

  if (t === 3 && type === 'vault-rehab') {
    const challenge = sanitizeTextInput(parsed.challenge, 320);
    const hint = sanitizeTextInput(parsed.hint, 240);
    const samplePolished = sanitizeTextInput(parsed.samplePolished, 320);
    if (!challenge || !hint || isFallbackFingerprint(challenge)) {
      return { ok: false, reason: 'invalid_vault_rehab' };
    }
    return {
      ok: true,
      type,
      habitKey,
      featureTag: featureTag || 'Sentence Rehab',
      dedupeText: challenge,
      payload: {
        type,
        featureTag: featureTag || 'Sentence Rehab',
        challenge,
        hint,
        samplePolished,
        ...meaningField
      }
    };
  }

  if (t === 4 && type === 'creative-synthesis') {
    const prompt = sanitizeTextInput(parsed.prompt, 320);
    const guideline = sanitizeTextInput(parsed.guideline, 240);
    const samplePolished = sanitizeTextInput(parsed.samplePolished, 320);
    if (!prompt || isFallbackFingerprint(prompt)) {
      return { ok: false, reason: 'invalid_creative_synthesis' };
    }
    return {
      ok: true,
      type,
      habitKey,
      featureTag: featureTag || 'Native Craft',
      dedupeText: prompt,
      payload: {
        type,
        featureTag: featureTag || 'Native Craft',
        prompt,
        guideline,
        samplePolished,
        ...meaningField
      }
    };
  }

  return { ok: false, reason: 'unsupported_or_mismatched_type' };
}

function validateComboEvaluation(parsed, requestedWords = [], originalSentence = '') {
  const safeParsed = parsed && typeof parsed === 'object' ? parsed : {};
  const rawEvals = Array.isArray(safeParsed.wordEvaluations) ? safeParsed.wordEvaluations : [];
  const evalByKey = new Map();
  for (const item of rawEvals) {
    const k = String(item?.word || '').toLowerCase().trim();
    if (k && !evalByKey.has(k)) evalByKey.set(k, item);
  }

  const wordEvaluations = requestedWords.map((req) => {
    const key = String(req.word || '').toLowerCase().trim();
    const present = Boolean(containsTargetWord(req.word, originalSentence));
    const found = evalByKey.get(key);
    if (!present) {
      return {
        word: req.word,
        present: false,
        isValid: false,
        note: 'Not included in your sentence yet.'
      };
    }
    if (!found) {
      return {
        word: req.word,
        present: true,
        isValid: false,
        note: 'Could not verify this word.'
      };
    }
    return {
      word: req.word,
      present: true,
      isValid: Boolean(found.isValid),
      note: sanitizeTextInput(found.note, 200)
    };
  });

  const sentenceIsNatural = Boolean(safeParsed.sentenceIsNatural);
  const allWordsValid = wordEvaluations.length > 0 && wordEvaluations.every((w) => w.isValid);
  const failedPresentWords = wordEvaluations.filter((w) => w.present && !w.isValid);
  const isClean = sentenceIsNatural && failedPresentWords.length === 0;

  let habitKey = normalizeHabitKey(safeParsed.habitKey);
  if (isClean) {
    habitKey = '';
  } else if (!habitKey) {
    habitKey = 'other';
  }

  let reframedSentence = sanitizeTextInput(safeParsed.reframedSentence, 400);
  if (reframedSentence) {
    const origNorm = normalizeComparableSentence(originalSentence);
    const refNorm = normalizeComparableSentence(reframedSentence);
    const hasAllTargets = requestedWords.every((req) => containsTargetWord(req.word, reframedSentence));
    if (!hasAllTargets || (origNorm && refNorm === origNorm)) {
      reframedSentence = '';
    }
  }

  return {
    wordEvaluations,
    sentenceIsNatural,
    allWordsValid,
    isClean,
    feedback: sanitizeTextInput(safeParsed.feedback, 320),
    structuralDiagnosis: isClean ? '' : sanitizeTextInput(safeParsed.structuralDiagnosis, 320),
    habitAlert: isClean ? '' : sanitizeTextInput(safeParsed.habitAlert, 120),
    ruleOfThumb: isClean ? '' : sanitizeTextInput(safeParsed.ruleOfThumb, 240),
    coachHint: isClean ? '' : sanitizeTextInput(safeParsed.coachHint, 240),
    habitKey,
    reframedSentence,
    errorTags: isClean ? [] : (Array.isArray(safeParsed.errorTags) ? cleanStringArray(safeParsed.errorTags, 5, 40) : [habitKey || 'other'])
  };
}

module.exports = {
  isFallbackFingerprint,
  cleanStringArray,
  cleanWordFamily,
  normalizeHabitKey,
  validateDictionaryEntry,
  validatePracticeHints,
  validateFlashcardEntry,
  validateClozeEntry,
  validateCraftExercise,
  validateComboEvaluation
};
