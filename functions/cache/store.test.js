'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  pickFromPool,
  pickMissingSubtype,
  assembleClozeOptions
} = require('./store');
const { SAFE_LEGACY_TYPES, ALL_EXERCISE_TYPES } = require('./constants');

test('pickMissingSubtype avoids subtype starvation and respects supportedTypes', () => {
  assert.equal(
    pickMissingSubtype([{ type: 'spot-and-fix' }], { pillar: 'flow', tier: 1, supportedTypes: ALL_EXERCISE_TYPES }),
    'clause-builder'
  );
  assert.equal(
    pickMissingSubtype([{ type: 'spot-and-fix' }], { pillar: 'flow', tier: 1, supportedTypes: SAFE_LEGACY_TYPES }),
    'spot-and-fix'
  );
  assert.equal(
    pickMissingSubtype([{ type: 'tap-to-swap' }], { pillar: 'punctuation', tier: 2, supportedTypes: ALL_EXERCISE_TYPES }),
    'tap-to-punctuate'
  );
  assert.equal(
    pickMissingSubtype([{ type: 'spot-and-fix' }], { pillar: 'context', tier: 1, supportedTypes: ALL_EXERCISE_TYPES }),
    'nuance-duel'
  );
});

test('pickFromPool respects supportedTypes, habit weighting, and cap recycling', () => {
  const variants = [
    { id: 'v1', type: 'clause-builder', status: 'active', schemaVersion: 1, habitKey: 'clause-stacking' },
    { id: 'v2', type: 'spot-and-fix', status: 'active', schemaVersion: 1, habitKey: 'tense-drift' },
    { id: 'v3', type: 'spot-and-fix', status: 'active', schemaVersion: 1, habitKey: 'comma-splice' }
  ];

  // Legacy v1 caller never receives clause-builder
  const legacyRes = pickFromPool(variants, {
    seenIds: [],
    supportedTypes: SAFE_LEGACY_TYPES,
    activeHabitKeys: ['clause-stacking'],
    cap: 4,
    expectedSchemaVersion: 1
  });
  assert.notEqual(legacyRes.selected.type, 'clause-builder');

  // Habit weighting selects matching unseen item
  const habitRes = pickFromPool(variants, {
    seenIds: [],
    supportedTypes: ALL_EXERCISE_TYPES,
    activeHabitKeys: ['comma-splice'],
    cap: 4,
    expectedSchemaVersion: 1
  });
  assert.equal(habitRes.selected.id, 'v3');

  // When all seen and pool < cap, signals generate more
  const growRes = pickFromPool(variants, {
    seenIds: ['v1', 'v2', 'v3'],
    supportedTypes: ALL_EXERCISE_TYPES,
    cap: 4,
    expectedSchemaVersion: 1
  });
  assert.equal(growRes.selected, null);
  assert.equal(growRes.shouldGenerateMore, true);

  // When pool is full, recycles avoiding the most recent ID
  const fullVariants = [...variants, { id: 'v4', type: 'spot-and-fix', status: 'active', schemaVersion: 1, habitKey: '' }];
  const recycleRes = pickFromPool(fullVariants, {
    seenIds: ['v1', 'v2', 'v3', 'v4'],
    supportedTypes: ALL_EXERCISE_TYPES,
    cap: 4,
    expectedSchemaVersion: 1
  });
  assert.equal(recycleRes.shouldGenerateMore, false);
  assert.notEqual(recycleRes.selected.id, 'v4');
});

test('assembleClozeOptions returns 4 unique shuffled options including target word', () => {
  const opts = assembleClozeOptions(
    'prudent',
    ['pragmatic', 'resilient', 'meticulous', 'candor'],
    ['ephemeral', 'prudent', 'prudence', 'lucid'],
    ['prudence', 'prudently']
  );
  assert.equal(opts.length, 4);
  assert.equal(new Set(opts.map((o) => o.toLowerCase())).size, 4);
  assert.equal(opts.includes('prudent'), true);
  assert.equal(opts.includes('prudence'), false); // wordFamily excluded
});
