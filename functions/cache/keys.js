'use strict';

const crypto = require('crypto');
const { INPUT_LIMITS } = require('./constants');

// Allows single words, hyphenated/apostrophe words, and 2–4 word English/Latin phrases (e.g. "sine die", "quid pro quo").
const LOOKUP_KEY_RE = /^[a-z][a-z' -]{0,38}[a-z]$/;
const MAX_LOOKUP_PHRASE_WORDS = 4;

const NON_OUR_VARIANTS = new Set([
  'four', 'your', 'hour', 'tour', 'pour', 'sour', 'flour', 'scour', 'dour',
  'devour', 'detour', 'contour', 'velour', 'amour', 'paramour'
]);
const UK_DOUBLE_L_STEMS = new Set([
  'travel', 'cancel', 'label', 'model', 'level', 'signal', 'tunnel', 'funnel',
  'channel', 'marshal', 'marvel', 'quarrel', 'counsel', 'jewel', 'fuel', 'duel',
  'dial', 'equal', 'pedal', 'total', 'rival', 'shovel', 'grovel', 'swivel',
  'snivel', 'libel', 'panel', 'enamel', 'bevel', 'cavil', 'chisel', 'drivel',
  'imperil', 'pencil', 'pummel', 'revel', 'stencil', 'towel', 'yodel'
]);

function stripDiacritics(text = '') {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizeSpellingVariant(text = '') {
  return stripDiacritics(text)
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/manoeuvre/g, 'maneuver')
    .replace(/manoeuvr/g, 'maneuver')
    .replace(/\b([a-z]{2,}our)\b/g, (m) => (NON_OUR_VARIANTS.has(m) ? m : m.replace(/our$/, 'or')))
    .replace(/([a-z]{2,})is(e|ed|es|ing|ation)\b/g, '$1iz$2')
    .replace(/([a-z]{2,})ys(e|ed|es|ing)\b/g, '$1yz$2')
    .replace(/([a-z]{2,})(t|b|v)re\b/g, '$1$2er')
    .replace(/\b([a-z]{2,}l)l(ed|ing|er)\b/g, (m, stem, suffix) => (UK_DOUBLE_L_STEMS.has(stem) ? `${stem}${suffix}` : m));
}

function normalizeComparableSentence(str = '') {
  return normalizeSpellingVariant(str)
    .replace(/["\u201C\u201D]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeLookupKey(raw) {
  if (typeof raw !== 'string') return null;
  if (/[\r\n\t\x00-\x1F\x7F]/.test(raw)) return null;
  const cleaned = stripDiacritics(raw)
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/ +/g, ' ');
  if (cleaned.length < INPUT_LIMITS.wordMin || cleaned.length > INPUT_LIMITS.wordMax) return null;
  if (cleaned.includes('/') || cleaned.includes('..') || cleaned.includes('__') || cleaned.includes('--')) return null;
  if (/[ -]{2,}/.test(cleaned)) return null;
  if (cleaned.split(' ').length > MAX_LOOKUP_PHRASE_WORDS) return null;
  if (!LOOKUP_KEY_RE.test(cleaned)) return null;
  return cleaned;
}

function sanitizeTextInput(raw, maxLen = 400) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeDictionaryWords(arr, excludeWord = '', maxItems = INPUT_LIMITS.dictionaryWordsMax) {
  if (!Array.isArray(arr)) return [];
  const excluded = String(excludeWord || '').trim().toLowerCase();
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const trimmed = sanitizeTextInput(item, INPUT_LIMITS.wordMax);
    const lower = trimmed.toLowerCase();
    if (lower.length < INPUT_LIMITS.wordMin || lower === excluded || seen.has(lower)) continue;
    seen.add(lower);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function isDeterministicSpellingAlias(rawKey, canonicalWord) {
  const a = normalizeLookupKey(rawKey);
  const b = normalizeLookupKey(canonicalWord);
  if (!a || !b || a === b) return false;
  return normalizeSpellingVariant(a) === normalizeSpellingVariant(b);
}

function contentHash(text) {
  return crypto
    .createHash('sha256')
    .update(String(text || '').toLowerCase().trim().replace(/\s+/g, ' '))
    .digest('hex')
    .slice(0, 16);
}

function buildClozePoolKey(cleanWord, level, domain) {
  return `${cleanWord}__L${level}__${domain}`;
}

function buildExercisePoolKey(pillar, tier, level, cleanWord) {
  return `${pillar}__T${tier}__L${level}__${cleanWord}`;
}

function buildHintsKey(cleanWord, level) {
  return `${cleanWord}__L${level}`;
}

function containsTargetWord(word, text) {
  if (!word || !text) return false;
  const target = normalizeSpellingVariant(word).trim().replace(/^[^a-z]+|[^a-z]+$/g, '');
  const haystack = normalizeSpellingVariant(text);
  if (!target) return false;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = target.includes(' ') || target.includes('-')
    ? target.split(/[\s-]+/).map(esc).join('[\\s-]+')
    : esc(target);
  if (new RegExp(`\\b${pattern}[a-z]*\\b`, 'i').test(haystack)) return true;
  if (target.includes(' ')) return false;
  if (target.length > 4 && /(en|an)t$/i.test(target)) {
    const stem = target.slice(0, -1);
    if (new RegExp(`\\b${esc(stem)}[a-z]*\\b`, 'i').test(haystack)) return true;
  }
  if (target.length > 3 && target.endsWith('e')) {
    const stem = target.slice(0, -1);
    if (new RegExp(`\\b${esc(stem)}[a-z]*\\b`, 'i').test(haystack)) return true;
  }
  if (target.length > 3 && /[^aeiou]y$/i.test(target)) {
    const stem = target.slice(0, -1);
    if (new RegExp(`\\b${esc(stem)}(y|ies|ied|ying|ier|iest|ily|is|iz)?[a-z]*\\b`, 'i').test(haystack)) return true;
  }
  if (target.length > 5 && /(ed|es|er|ly|ic|al|is|us|ive)$/i.test(target)) {
    const stem = target.slice(0, target.endsWith('ive') ? -3 : -2);
    if (new RegExp(`\\b${esc(stem)}[a-z]*\\b`, 'i').test(haystack)) return true;
  }
  return false;
}

function sanitizeHintSentence(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^["'\u201C\u201D]+|["'\u201C\u201D]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || /_{2,}/.test(cleaned)) return '';
  return cleaned;
}

function hasForbiddenTargetLeak(word, wordFamily, text) {
  if (!text) return false;
  if (containsTargetWord(word, text)) return true;
  if (!Array.isArray(wordFamily) || wordFamily.length === 0) return false;
  const haystack = normalizeSpellingVariant(text);
  return wordFamily.some((form) => {
    const clean = normalizeSpellingVariant(form).trim().replace(/^[^a-z]+|[^a-z]+$/g, '');
    if (!clean) return false;
    const esc = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${esc}\\b`, 'i').test(haystack);
  });
}

function findUsedDictionaryWords(deckPool, text) {
  if (!text || !Array.isArray(deckPool) || deckPool.length === 0) return [];
  const haystack = normalizeSpellingVariant(text);
  const found = [];
  const seen = new Set();
  for (const w of deckPool) {
    const clean = normalizeSpellingVariant(w).trim().replace(/^[^a-z]+|[^a-z]+$/g, '');
    if (!clean || seen.has(clean)) continue;
    const esc = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${esc}(?:s|es|ed|ing|d|ly)?\\b`, 'i').test(haystack)) {
      seen.add(clean);
      found.push(w);
    }
  }
  return found;
}

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

module.exports = {
  normalizeSpellingVariant,
  normalizeComparableSentence,
  normalizeLookupKey,
  sanitizeTextInput,
  sanitizeDictionaryWords,
  isDeterministicSpellingAlias,
  contentHash,
  buildClozePoolKey,
  buildExercisePoolKey,
  buildHintsKey,
  containsTargetWord,
  sanitizeHintSentence,
  hasForbiddenTargetLeak,
  findUsedDictionaryWords,
  countWords
};
