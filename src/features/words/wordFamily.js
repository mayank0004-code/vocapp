/**
 * Word-family and morphological matching utilities to prevent adding redundant
 * inflections or derivational variants (e.g. "prudence" when "prudent" is saved).
 */

const NEGATING_PREFIXES = ['im', 'un', 'in', 'dis', 'non', 'ir', 'il'];

// Ordered derivational/inflectional rules: [suffix, replacement, minPrefixLen]
const SUFFIX_RULES = [
  ['ently', 'ent', 3],
  ['ency', 'ent', 3],
  ['ence', 'ent', 3],
  ['antly', 'ant', 3],
  ['ancy', 'ant', 3],
  ['ance', 'ant', 3],
  ['ation', 'ate', 3],
  ['ative', 'ate', 3],
  ['ibility', 'ible', 2],
  ['ability', 'able', 2],
  ['ousness', 'ous', 2],
  ['ously', 'ous', 2],
  ['osity', 'ous', 2],
  ['ically', 'ic', 2],
  ['ical', 'ic', 2],
  ['iveness', 'ive', 2],
  ['ively', 'ive', 2],
  ['ivity', 'ive', 2],
  ['iness', 'y', 4],
  ['ily', 'y', 4],
  ['ied', 'y', 4],
  ['ies', 'y', 4],
  ['ness', '', 4],
  ['ment', '', 5],
  ['ity', '', 4],
  ['ly', '', 5],
];

// High-frequency pairs where suffix stripping collides on distinct meanings
const DISTINCT_MEANING_PAIRS = new Set([
  'apart|apartment',
  'bare|barely',
  'depart|department',
  'fair|fairly',
  'fine|finely',
  'hard|hardly',
  'just|justly',
  'late|lately',
  'like|likely',
  'most|mostly',
  'near|nearly',
  'real|really',
  'scarce|scarcely',
  'short|shortly',
  'state|statement',
  'treat|treatment',
]);

function isDistinctMeaningPair(a, b) {
  if (!a || !b) return false;
  const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
  return DISTINCT_MEANING_PAIRS.has(pair);
}

function normalizeWord(word) {
  return String(word || '').trim().toLowerCase();
}

function entryKey(entry) {
  return normalizeWord(entry?.word || entry?.id);
}

function isNegatedPair(a, b) {
  if (!a || !b || a === b) return false;
  return NEGATING_PREFIXES.some((p) => a === p + b || b === p + a);
}

/**
 * Return the set of candidate base forms for a normalized word.
 * Two words are considered morphologically related if their candidate sets intersect.
 */
export function baseCandidates(word) {
  const w = normalizeWord(word);
  const candidates = new Set();
  if (!w) return candidates;
  candidates.add(w);

  for (const [suffix, replacement, minPrefix] of SUFFIX_RULES) {
    if (w.endsWith(suffix) && w.length - suffix.length >= minPrefix) {
      candidates.add(w.slice(0, w.length - suffix.length) + replacement);
    }
  }

  for (const suffix of ['ing', 'ed']) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 4) {
      const stem = w.slice(0, w.length - suffix.length);
      candidates.add(stem);
      candidates.add(stem + 'e');
    }
  }

  if (w.endsWith('es') && w.length - 2 >= 4) {
    candidates.add(w.slice(0, -2));
  } else if (
    w.endsWith('s') &&
    w.length - 1 >= 4 &&
    !w.endsWith('ss') &&
    !w.endsWith('us') &&
    !w.endsWith('is')
  ) {
    candidates.add(w.slice(0, -1));
  }

  return candidates;
}

/**
 * Find an exact case-insensitive match for `input` in `existingWords`.
 */
export function findExactWord(input, existingWords = []) {
  const key = normalizeWord(input);
  if (!key) return null;
  return existingWords.find((entry) => entryKey(entry) === key) || null;
}

/**
 * Find a related word-family or morphological match for `input` in `existingWords`.
 * Returns `{ match, reason }` (`'family'` or `'stem'`), or `null` if none found
 * (including when `input` is already an exact match, which callers handle separately).
 */
export function findRelatedWord(input, existingWords = [], aiWordFamily = []) {
  const key = normalizeWord(input);
  if (!key || !Array.isArray(existingWords) || existingWords.length === 0) return null;

  // Exact match takes precedence and is handled by exact-duplicate checks.
  if (findExactWord(key, existingWords)) return null;

  const safeFamily = Array.isArray(aiWordFamily)
    ? aiWordFamily
        .map(normalizeWord)
        .filter((f) => f && f !== key && !isNegatedPair(key, f))
    : [];

  if (safeFamily.length > 0) {
    const familySet = new Set(safeFamily);
    const familyMatch = existingWords.find((entry) => {
      const k = entryKey(entry);
      return k && familySet.has(k) && !isNegatedPair(key, k);
    });
    if (familyMatch) {
      return { match: familyMatch, reason: 'family' };
    }
  }

  const inputCandidates = baseCandidates(key);
  for (const entry of existingWords) {
    const k = entryKey(entry);
    if (!k || isNegatedPair(key, k) || isDistinctMeaningPair(key, k)) continue;
    const entryCandidates = baseCandidates(k);
    for (const c of inputCandidates) {
      if (entryCandidates.has(c)) {
        return { match: entry, reason: 'stem' };
      }
    }
  }

  return null;
}

/**
 * Sample up to `limit` learned dictionary words for prompt reinforcement,
 * excluding the target word and its wordFamily forms.
 */
export function sampleDictionaryPool(existingWords = [], targetWord = '', wordFamily = [], limit = 20) {
  if (!Array.isArray(existingWords) || existingWords.length === 0) return [];
  const forbidden = new Set(
    [targetWord, ...(Array.isArray(wordFamily) ? wordFamily : [])]
      .map(normalizeWord)
      .filter(Boolean)
  );
  const candidates = [];
  const seen = new Set();
  for (const entry of existingWords) {
    const raw = typeof entry === 'string' ? entry : (entry?.word || entry?.id || '');
    const trimmed = String(raw || '').trim();
    const key = trimmed.toLowerCase();
    if (trimmed.length < 3 || forbidden.has(key) || seen.has(key)) continue;
    seen.add(key);
    candidates.push(trimmed);
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  return candidates.slice(0, limit);
}
