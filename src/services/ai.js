import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../firebase';

const functions = getFunctions(app);

export const fetchWordBreakdown = async (word, contextSentence = '') => {
  try {
    const fetchBreakdown = httpsCallable(functions, 'fetchWordBreakdown', { timeout: 30000 });
    const result = await fetchBreakdown({ word, contextSentence });
    return result.data;
  } catch (error) {
    console.error("Error calling fetchWordBreakdown:", error);
    throw error;
  }
};

export const evaluateSentence = async (word, sentenceType, sentence, mistakePatterns = '', isRevision = false, diagnosedHabit = '', promptSentence = '') => {
  try {
    const evaluate = httpsCallable(functions, 'evaluateSentence', { timeout: 45000 });
    const result = await evaluate({ word, sentenceType, sentence, mistakePatterns, isRevision, diagnosedHabit, promptSentence });
    return result.data;
  } catch (error) {
    console.error("Error calling evaluateSentence:", error);
    throw error;
  }
};

export const evaluateComboSentence = async (words, sentence, mistakePatterns = '', userLevel = 1, isRevision = false, diagnosedHabit = '') => {
  try {
    const evaluate = httpsCallable(functions, 'evaluateComboSentence', { timeout: 45000 });
    const result = await evaluate({ words, sentence, mistakePatterns, userLevel, isRevision, diagnosedHabit });
    return result.data;
  } catch (error) {
    console.error("Error calling evaluateComboSentence:", error);
    throw error;
  }
};

export const generateComboPrompt = async (words, userLevel = 1) => {
  try {
    const fn = httpsCallable(functions, 'generateComboPrompt', { timeout: 25000 });
    const result = await fn({ words, userLevel });
    return result.data;
  } catch (error) {
    console.error("Error calling generateComboPrompt:", error);
    return { promptSentence: '', setting: '', canCombineNaturally: true };
  }
};

export const evaluateQuizAnswer = async (targetWord, sentence, guess, userLevel = 1) => {
  try {
    const evaluateQuiz = httpsCallable(functions, 'evaluateQuizAnswer', { timeout: 30000 });
    const result = await evaluateQuiz({ targetWord, sentence, guess, userLevel });
    return result.data;
  } catch (error) {
    console.error("Error calling evaluateQuizAnswer:", error);
    throw error;
  }
};

export const generateQuizQuestion = async (word, definition, dictionaryWords = [], interval = 1, recentTypes = [], preferredDomain = '', userLevel = 1, activeHabits = []) => {
  try {
    const generateQuiz = httpsCallable(functions, 'generateQuizQuestion', { timeout: 28000 });
    const result = await generateQuiz({ word, definition, dictionaryWords, interval, recentTypes, preferredDomain, userLevel, activeHabits });
    return result.data;
  } catch (error) {
    console.error("Error calling generateQuizQuestion:", error);
    throw error;
  }
};

export const generateCraftExercise = async (pillar, tier, word, definition = '', vaultMistake = null, mistakePatterns = '', dictionaryWords = [], userLevel = 1, opts = {}) => {
  try {
    const fn = httpsCallable(functions, 'generateCraftExercise', { timeout: 28000 });
    const payload = { pillar, tier, word, definition, vaultMistake, mistakePatterns, dictionaryWords, userLevel };
    if (Array.isArray(opts?.supportedTypes) && opts.supportedTypes.length > 0) {
      payload.supportedTypes = opts.supportedTypes;
    }
    if (Array.isArray(opts?.activeHabitKeys) && opts.activeHabitKeys.length > 0) {
      payload.activeHabitKeys = opts.activeHabitKeys;
    }
    const result = await fn(payload);
    return result.data;
  } catch (error) {
    console.error("Error calling generateCraftExercise:", error);
    throw error;
  }
};

export const reportCachedItem = async (targetCollection, targetDocId, reason = 'other', note = '') => {
  try {
    const fn = httpsCallable(functions, 'reportCachedItem', { timeout: 15000 });
    const result = await fn({ targetCollection, targetDocId, reason, note });
    return result.data;
  } catch (error) {
    console.error("Error calling reportCachedItem:", error);
    throw error;
  }
};

export const deleteMyAccount = async () => {
  try {
    const fn = httpsCallable(functions, 'deleteMyAccount', { timeout: 120000 });
    const result = await fn({});
    return result.data;
  } catch (error) {
    console.error("Error calling deleteMyAccount:", error);
    throw error;
  }
};

export const clearPracticeHintsCache = () => {
  practiceHintsPrefetchCache.clear();
};

export const evaluateCraftSubmission = async (pillar, tier, word, challengePrompt, submission, attemptNumber = 1, userLevel = 1, samplePolished = '') => {
  try {
    const fn = httpsCallable(functions, 'evaluateCraftSubmission', { timeout: 45000 });
    const result = await fn({ pillar, tier, word, challengePrompt, submission, attemptNumber, userLevel, samplePolished });
    return result.data;
  } catch (error) {
    console.error("Error calling evaluateCraftSubmission:", error);
    throw error;
  }
};

const PRACTICE_HINTS_TTL_MS = 5 * 60 * 1000;
const practiceHintsPrefetchCache = new Map();

function practiceHintsKey(uid, word, userLevel = 1) {
  return `${uid || 'anon'}::${String(word || '').trim().toLowerCase()}::${Number(userLevel) || 1}`;
}

export const generatePracticeHints = async (word, {
  definition = '',
  contextSentence = '',
  wordFamily = [],
  dictionaryWords = [],
  userLevel = 1
} = {}) => {
  try {
    const fn = httpsCallable(functions, 'generatePracticeHints', { timeout: 15000 });
    const result = await fn({ word, definition, contextSentence, wordFamily, dictionaryWords, userLevel });
    return result.data;
  } catch (error) {
    console.error("Error calling generatePracticeHints:", error);
    throw error;
  }
};

export const prefetchPracticeHints = (uid, word, opts = {}) => {
  if (!uid || !word) return null;
  const { userLevel = 1, contextSentence = '' } = opts;
  const key = practiceHintsKey(uid, word, userLevel, contextSentence);
  const existing = practiceHintsPrefetchCache.get(key);
  if (existing && existing.expiresAt > Date.now()) {
    return existing.promise;
  }
  const promise = generatePracticeHints(word, opts).catch(() => {
    practiceHintsPrefetchCache.delete(key);
    return null;
  });
  practiceHintsPrefetchCache.set(key, {
    expiresAt: Date.now() + PRACTICE_HINTS_TTL_MS,
    promise
  });
  return promise;
};

export const getPrefetchedPracticeHints = (uid, word, userLevel = 1, contextSentence = '') => {
  if (!uid || !word) return null;
  const key = practiceHintsKey(uid, word, userLevel, contextSentence);
  const entry = practiceHintsPrefetchCache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) practiceHintsPrefetchCache.delete(key);
    return null;
  }
  return entry.promise;
};

