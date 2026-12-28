'use strict';

const MODEL_NAME = 'gemini-3.5-flash-lite';

const SCHEMA_VERSIONS = {
  dictionary: 2,
  alias: 1,
  flashcard: 1,
  cloze: 1,
  practiceHints: 1,
  exercise: 3
};

const POOL_CAPS = {
  cloze: 4,
  exercise: 4
};

const SEEN_LIMITS = {
  exerciseIds: 200,
  clozeIds: 100
};

const CACHE_COLLECTIONS = {
  dictionary: 'dictionary_cache',
  aliases: 'word_aliases',
  flashcards: 'flashcard_cache',
  cloze: 'cloze_pool',
  practiceHints: 'practice_hints_cache',
  exercises: 'exercise_pool',
  reports: 'cache_reports',
  hitShards: 'cache_hit_shards'
};

const REPORTABLE_COLLECTIONS = new Set([
  CACHE_COLLECTIONS.dictionary,
  CACHE_COLLECTIONS.aliases,
  CACHE_COLLECTIONS.flashcards,
  CACHE_COLLECTIONS.cloze,
  CACHE_COLLECTIONS.practiceHints,
  CACHE_COLLECTIONS.exercises
]);

const CANONICAL_HABITS = [
  'clause-stacking',
  'comma-splice',
  'breath-trap',
  'bottom-heavy',
  'tense-drift',
  'subject-verb-split',
  'literal-collocation',
  'other'
];

const CANONICAL_HABIT_SET = new Set(CANONICAL_HABITS);

const ALLOWED_PILLARS = new Set(['grammar', 'flow', 'context', 'punctuation']);

const SAFE_LEGACY_TYPES = [
  'spot-and-fix',
  'tap-to-swap',
  'nuance-duel',
  'vault-rehab',
  'creative-synthesis'
];

const ALL_EXERCISE_TYPES = [
  ...SAFE_LEGACY_TYPES,
  'clause-builder',
  'tap-to-punctuate'
];

const ALL_EXERCISE_TYPE_SET = new Set(ALL_EXERCISE_TYPES);

const ALLOWED_REPORT_REASONS = new Set([
  'wrong_definition',
  'typo_or_grammar',
  'answer_leak',
  'wrong_pillar',
  'offensive',
  'other'
]);

const FLAG_THRESHOLDS = {
  flagged: 3,
  quarantined: 5
};

const HIT_FLUSH = {
  minCount: 25,
  minIntervalMs: 60_000,
  shardCount: 10
};

const INPUT_LIMITS = {
  wordMin: 2,
  wordMax: 40,
  contextSentenceMax: 400,
  definitionMax: 300,
  dictionaryWordsMax: 30,
  mistakePatternsMax: 1500,
  sentenceMax: 500,
  reportNoteMax: 200
};

module.exports = {
  MODEL_NAME,
  SCHEMA_VERSIONS,
  POOL_CAPS,
  SEEN_LIMITS,
  CACHE_COLLECTIONS,
  REPORTABLE_COLLECTIONS,
  CANONICAL_HABITS,
  CANONICAL_HABIT_SET,
  ALLOWED_PILLARS,
  SAFE_LEGACY_TYPES,
  ALL_EXERCISE_TYPES,
  ALL_EXERCISE_TYPE_SET,
  ALLOWED_REPORT_REASONS,
  FLAG_THRESHOLDS,
  HIT_FLUSH,
  INPUT_LIMITS
};
