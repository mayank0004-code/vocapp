'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeLookupKey,
  sanitizeTextInput,
  sanitizeDictionaryWords,
  isDeterministicSpellingAlias,
  contentHash,
  buildClozePoolKey,
  buildExercisePoolKey,
  buildHintsKey,
  containsTargetWord,
  hasForbiddenTargetLeak,
  findUsedDictionaryWords
} = require('./keys');
const { TtlLruCache } = require('./lru');
const { singleFlight, getInflightCount } = require('./singleFlight');

test('normalizeLookupKey accepts valid words and short English/Latin phrases, rejects unsafe doc IDs', () => {
  assert.equal(normalizeLookupKey('  Prudent '), 'prudent');
  assert.equal(normalizeLookupKey('well-known'), 'well-known');
  assert.equal(normalizeLookupKey("can't"), "can't");
  assert.equal(normalizeLookupKey('sine die'), 'sine die');
  assert.equal(normalizeLookupKey('  Quid   Pro Quo '), 'quid pro quo');
  assert.equal(normalizeLookupKey('ad hoc'), 'ad hoc');
  assert.equal(normalizeLookupKey('vis-à-vis'), 'vis-a-vis');
  assert.equal(normalizeLookupKey('a'), null);
  assert.equal(normalizeLookupKey('foo/bar'), null);
  assert.equal(normalizeLookupKey('../secret'), null);
  assert.equal(normalizeLookupKey('__proto__'), null);
  assert.equal(normalizeLookupKey('bad--dash'), null);
  assert.equal(normalizeLookupKey('word\nwith\nnewline'), null);
  assert.equal(normalizeLookupKey('x'.repeat(41)), null);
  assert.equal(normalizeLookupKey('this is way too many words here'), null);
});

test('containsTargetWord matches multi-word Latin phrases flexibly', () => {
  assert.equal(containsTargetWord('sine die', 'The hearing was adjourned sine die.'), true);
  assert.equal(containsTargetWord('sine die', 'The hearing was adjourned sine-die.'), true);
  assert.equal(containsTargetWord('sine die', 'The hearing was adjourned indefinitely.'), false);
  assert.equal(containsTargetWord('quid pro quo', 'It sounded like a quid pro quo arrangement.'), true);
  assert.equal(hasForbiddenTargetLeak('sine die', [], 'The judge postponed the case sine die.'), true);
  assert.equal(hasForbiddenTargetLeak('sine die', [], 'The judge postponed the case indefinitely.'), false);
});

test('isDeterministicSpellingAlias allows UK/US equivalence and blocks confusables', () => {
  assert.equal(isDeterministicSpellingAlias('colour', 'color'), true);
  assert.equal(isDeterministicSpellingAlias('analyse', 'analyze'), true);
  assert.equal(isDeterministicSpellingAlias('manoeuvre', 'maneuver'), true);
  assert.equal(isDeterministicSpellingAlias('travelled', 'traveled'), true);
  assert.equal(isDeterministicSpellingAlias('color', 'color'), false);
  // Critical safety checks against real distinct word pairs / mangled stems
  assert.equal(isDeterministicSpellingAlias('four', 'for'), false);
  assert.equal(isDeterministicSpellingAlias('your', 'yor'), false);
  assert.equal(isDeterministicSpellingAlias('hour', 'hor'), false);
  assert.equal(isDeterministicSpellingAlias('called', 'caled'), false);
  assert.equal(isDeterministicSpellingAlias('filled', 'filed'), false);
  assert.equal(isDeterministicSpellingAlias('seller', 'seler'), false);
  assert.equal(isDeterministicSpellingAlias('affect', 'effect'), false);
  assert.equal(isDeterministicSpellingAlias('desert', 'dessert'), false);
  assert.equal(isDeterministicSpellingAlias('elicit', 'illicit'), false);
  assert.equal(isDeterministicSpellingAlias('principal', 'principle'), false);
  assert.equal(isDeterministicSpellingAlias('prudently', 'prudent'), false);
});

test('sanitizeTextInput and sanitizeDictionaryWords enforce limits', () => {
  assert.equal(sanitizeTextInput('hi\u0000there  ', 20), 'hithere');
  assert.equal(sanitizeTextInput('abcdef', 3), 'abc');
  const words = sanitizeDictionaryWords(['Prudent', 'prudent', 'a', 'Candor', 'Lucid'], 'prudent', 2);
  assert.deepEqual(words, ['Candor', 'Lucid']);
});

test('key builders and contentHash are deterministic', () => {
  assert.equal(buildClozePoolKey('prudent', 3, 'workplace'), 'prudent__L3__workplace');
  assert.equal(buildExercisePoolKey('flow', 2, 3, 'resilient'), 'flow__T2__L3__resilient');
  assert.equal(buildHintsKey('resilient', 2), 'resilient__L2');
  assert.equal(contentHash('Hello   World'), contentHash('hello world'));
  assert.equal(contentHash('hello').length, 16);
});

test('hasForbiddenTargetLeak escapes regex characters and catches family forms', () => {
  assert.equal(hasForbiddenTargetLeak('prudent', ['prudence', 'prudently'], 'She acted prudently.'), true);
  assert.equal(hasForbiddenTargetLeak('prudent', ['prudence'], 'She acted carefully.'), false);
  assert.equal(hasForbiddenTargetLeak('c++', [], 'Learn C++ basics'), true);
  assert.equal(hasForbiddenTargetLeak('c++', [], 'Learn Python basics'), false);
});

test('findUsedDictionaryWords detects natural inflections from user deck', () => {
  const used = findUsedDictionaryWords(['candid', 'ephemeral', 'lucid'], 'He spoke candidly about ephemeral trends.');
  assert.deepEqual(used, ['candid', 'ephemeral']);
});

test('TtlLruCache evicts oldest entries and expires stale entries', () => {
  const cache = new TtlLruCache(2, 1000);
  cache.set('a', 1, 1000, 100);
  cache.set('b', 2, 1000, 100);
  assert.equal(cache.get('a', 200), 1); // refreshes a
  cache.set('c', 3, 1000, 300); // evicts b
  assert.equal(cache.get('b', 350), undefined);
  assert.equal(cache.get('a', 350), 1);
  assert.equal(cache.get('a', 1200), undefined); // expired
});

test('singleFlight coalesces concurrent identical calls and clears after completion', async () => {
  let runs = 0;
  const work = () => new Promise((resolve) => setTimeout(() => { runs += 1; resolve('ok'); }, 20));
  const results = await Promise.all([
    singleFlight('k1', work),
    singleFlight('k1', work),
    singleFlight('k1', work)
  ]);
  assert.deepEqual(results, ['ok', 'ok', 'ok']);
  assert.equal(runs, 1);
  assert.equal(getInflightCount(), 0);
});
