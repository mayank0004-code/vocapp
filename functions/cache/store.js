'use strict';

const {
  CACHE_COLLECTIONS,
  SCHEMA_VERSIONS,
  SEEN_LIMITS,
  MODEL_NAME,
  SAFE_LEGACY_TYPES
} = require('./constants');
const { contentHash, buildHintsKey, normalizeSpellingVariant } = require('./keys');
const { caches } = require('./lru');

function isActiveEntry(doc, expectedSchemaVersion) {
  if (!doc || typeof doc !== 'object') return false;
  if (doc.status && doc.status !== 'active') return false;
  if (expectedSchemaVersion && doc.schemaVersion !== expectedSchemaVersion) return false;
  return true;
}

async function getDictionaryDoc(db, cleanWord) {
  const cached = caches.dictionary.get(cleanWord);
  if (cached && isActiveEntry(cached, SCHEMA_VERSIONS.dictionary)) {
    return { doc: cached, source: 'lru' };
  }
  const snap = await db.collection(CACHE_COLLECTIONS.dictionary).doc(cleanWord).get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (!isActiveEntry(data, SCHEMA_VERSIONS.dictionary) || !Array.isArray(data.wordFamily)) {
    return null;
  }
  caches.dictionary.set(cleanWord, data);
  return { doc: data, source: 'firestore' };
}

async function setDictionaryDoc(db, FieldValue, cleanWord, entry) {
  const now = FieldValue.serverTimestamp();
  const payload = {
    ...entry,
    schemaVersion: SCHEMA_VERSIONS.dictionary,
    sourceModel: MODEL_NAME,
    status: 'active',
    flagCount: 0,
    updatedAt: now,
    createdAt: now
  };
  await db.collection(CACHE_COLLECTIONS.dictionary).doc(cleanWord).set(payload);
  caches.dictionary.set(cleanWord, { ...payload, updatedAt: Date.now(), createdAt: Date.now() });
  return payload;
}

async function getAliasDoc(db, rawKey) {
  const cached = caches.alias.get(rawKey);
  if (cached) return { doc: cached, source: 'lru' };
  const snap = await db.collection(CACHE_COLLECTIONS.aliases).doc(rawKey).get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (!isActiveEntry(data, SCHEMA_VERSIONS.alias) || !data.canonicalWord) return null;
  caches.alias.set(rawKey, data);
  return { doc: data, source: 'firestore' };
}

async function setAliasDoc(db, FieldValue, rawKey, canonicalWord, aliasType = 'uk_us') {
  const now = FieldValue.serverTimestamp();
  const payload = {
    canonicalWord,
    aliasType,
    status: 'active',
    schemaVersion: SCHEMA_VERSIONS.alias,
    updatedAt: now,
    createdAt: now
  };
  await db.collection(CACHE_COLLECTIONS.aliases).doc(rawKey).set(payload);
  caches.alias.set(rawKey, { ...payload, updatedAt: Date.now(), createdAt: Date.now() });
  return payload;
}

async function getFlashcardDoc(db, cleanWord) {
  const cached = caches.flashcard.get(cleanWord);
  if (cached && isActiveEntry(cached, SCHEMA_VERSIONS.flashcard)) {
    return { doc: cached, source: 'lru' };
  }
  const snap = await db.collection(CACHE_COLLECTIONS.flashcards).doc(cleanWord).get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (!isActiveEntry(data, SCHEMA_VERSIONS.flashcard) || !data.primary) return null;
  caches.flashcard.set(cleanWord, data);
  return { doc: data, source: 'firestore' };
}

async function setFlashcardDoc(db, FieldValue, cleanWord, entry) {
  const now = FieldValue.serverTimestamp();
  const payload = {
    ...entry,
    schemaVersion: SCHEMA_VERSIONS.flashcard,
    sourceModel: MODEL_NAME,
    status: 'active',
    flagCount: 0,
    updatedAt: now,
    createdAt: now
  };
  await db.collection(CACHE_COLLECTIONS.flashcards).doc(cleanWord).set(payload);
  caches.flashcard.set(cleanWord, { ...payload, updatedAt: Date.now(), createdAt: Date.now() });
  return payload;
}

async function getPracticeHintsDoc(db, cleanWord, level) {
  const key = buildHintsKey(cleanWord, level);
  const cached = caches.practiceHints.get(key);
  if (cached && isActiveEntry(cached, SCHEMA_VERSIONS.practiceHints) && cached.complete === true) {
    return { doc: cached, id: key, source: 'lru' };
  }
  const snap = await db.collection(CACHE_COLLECTIONS.practiceHints).doc(key).get();
  if (!snap.exists) return null;
  const data = snap.data();
  if (!isActiveEntry(data, SCHEMA_VERSIONS.practiceHints) || data.complete !== true) return null;
  caches.practiceHints.set(key, data);
  return { doc: data, id: key, source: 'firestore' };
}

async function setPracticeHintsDoc(db, FieldValue, cleanWord, level, entry, complete) {
  const key = buildHintsKey(cleanWord, level);
  const now = FieldValue.serverTimestamp();
  const payload = {
    cleanWord,
    level,
    factual: entry.factual || '',
    personal: entry.personal || '',
    question: entry.question || '',
    complete: !!complete,
    schemaVersion: SCHEMA_VERSIONS.practiceHints,
    sourceModel: MODEL_NAME,
    status: 'active',
    flagCount: 0,
    updatedAt: now,
    createdAt: now
  };
  await db.collection(CACHE_COLLECTIONS.practiceHints).doc(key).set(payload);
  if (complete) {
    caches.practiceHints.set(key, { ...payload, updatedAt: Date.now(), createdAt: Date.now() });
  }
  return payload;
}

async function listClozePool(db, poolKey, limit = 8) {
  const cached = caches.clozePool.get(poolKey);
  if (cached) return { items: cached, source: 'lru' };
  const snap = await db
    .collection(CACHE_COLLECTIONS.cloze)
    .where('poolKey', '==', poolKey)
    .where('status', '==', 'active')
    .where('schemaVersion', '==', SCHEMA_VERSIONS.cloze)
    .limit(limit)
    .get();
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  caches.clozePool.set(poolKey, items);
  return { items, source: 'firestore' };
}

async function listClozeByWordLevel(db, cleanWord, level, limit = 12) {
  const snap = await db
    .collection(CACHE_COLLECTIONS.cloze)
    .where('cleanWord', '==', cleanWord)
    .where('level', '==', level)
    .where('status', '==', 'active')
    .where('schemaVersion', '==', SCHEMA_VERSIONS.cloze)
    .limit(limit)
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function putClozeVariant(db, FieldValue, poolKey, entry) {
  const hash = contentHash(entry.question);
  const docId = `${poolKey}__${hash}`;
  const now = FieldValue.serverTimestamp();
  const payload = {
    poolKey,
    ...entry,
    contentHash: hash,
    schemaVersion: SCHEMA_VERSIONS.cloze,
    sourceModel: MODEL_NAME,
    status: 'active',
    flagCount: 0,
    updatedAt: now,
    createdAt: now
  };
  await db.collection(CACHE_COLLECTIONS.cloze).doc(docId).set(payload, { merge: true });
  caches.clozePool.delete(poolKey);
  return { id: docId, ...payload };
}

async function listExercisePool(db, poolKey, limit = 8) {
  const cached = caches.exercisePool.get(poolKey);
  if (cached) return { items: cached, source: 'lru' };
  const snap = await db
    .collection(CACHE_COLLECTIONS.exercises)
    .where('poolKey', '==', poolKey)
    .where('status', '==', 'active')
    .where('schemaVersion', '==', SCHEMA_VERSIONS.exercise)
    .limit(limit)
    .get();
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  caches.exercisePool.set(poolKey, items);
  return { items, source: 'firestore' };
}

async function putExerciseVariant(db, FieldValue, poolKey, meta, validated) {
  const hash = contentHash(validated.dedupeText);
  const docId = `${poolKey}__${hash}`;
  const now = FieldValue.serverTimestamp();
  const payload = {
    poolKey,
    pillar: meta.pillar,
    tier: meta.tier,
    level: meta.level,
    cleanWord: meta.cleanWord,
    word: meta.word,
    type: validated.type,
    habitKey: validated.habitKey || '',
    featureTag: validated.featureTag || '',
    payload: validated.payload,
    contentHash: hash,
    schemaVersion: SCHEMA_VERSIONS.exercise,
    sourceModel: MODEL_NAME,
    status: 'active',
    flagCount: 0,
    updatedAt: now,
    createdAt: now
  };
  await db.collection(CACHE_COLLECTIONS.exercises).doc(docId).set(payload, { merge: true });
  caches.exercisePool.delete(poolKey);
  return { id: docId, ...payload };
}

async function getSeenState(db, uid) {
  if (!uid) return { exerciseIds: [], clozeIds: [] };
  try {
    const snap = await db.collection('users').doc(uid).collection('cacheState').doc('seen').get();
    if (!snap.exists) return { exerciseIds: [], clozeIds: [] };
    const data = snap.data() || {};
    return {
      exerciseIds: Array.isArray(data.exerciseIds) ? data.exerciseIds : [],
      clozeIds: Array.isArray(data.clozeIds) ? data.clozeIds : []
    };
  } catch (err) {
    console.warn('getSeenState skipped:', err?.message || err);
    return { exerciseIds: [], clozeIds: [] };
  }
}

async function appendSeenId(db, FieldValue, uid, kind, id) {
  if (!uid || !id) return;
  const field = kind === 'cloze' ? 'clozeIds' : 'exerciseIds';
  const maxLen = kind === 'cloze' ? SEEN_LIMITS.clozeIds : SEEN_LIMITS.exerciseIds;
  const ref = db.collection('users').doc(uid).collection('cacheState').doc('seen');
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists && Array.isArray(snap.data()?.[field]) ? snap.data()[field] : [];
      const next = [...current.filter((x) => x !== id), id].slice(-maxLen);
      tx.set(ref, { [field]: next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    });
  } catch (err) {
    console.warn('appendSeenId skipped:', err?.message || err);
  }
}

function getEligibleExerciseTypes(pillar, tier, supportedTypes = SAFE_LEGACY_TYPES) {
  const allowed = new Set(Array.isArray(supportedTypes) && supportedTypes.length > 0 ? supportedTypes : SAFE_LEGACY_TYPES);
  let candidates = [];
  if (tier === 3) {
    candidates = ['vault-rehab'];
  } else if (tier === 4) {
    candidates = ['creative-synthesis'];
  } else if (pillar === 'context' && tier <= 2) {
    candidates = ['nuance-duel', tier === 1 ? 'spot-and-fix' : 'tap-to-swap'];
  } else if ((pillar === 'flow' || pillar === 'grammar') && tier <= 2) {
    candidates = ['clause-builder', tier === 1 ? 'spot-and-fix' : 'tap-to-swap'];
  } else if (pillar === 'punctuation' && tier <= 2) {
    candidates = ['tap-to-punctuate', tier === 1 ? 'spot-and-fix' : 'tap-to-swap'];
  } else {
    candidates = [tier === 1 ? 'spot-and-fix' : 'tap-to-swap'];
  }
  const filtered = candidates.filter((t) => allowed.has(t));
  return filtered.length > 0 ? filtered : [candidates[candidates.length - 1]];
}

function pickMissingSubtype(existingVariants, { pillar, tier, supportedTypes = SAFE_LEGACY_TYPES }) {
  const eligible = getEligibleExerciseTypes(pillar, tier, supportedTypes);
  if (eligible.length === 1) return eligible[0];
  const presentTypes = new Set((existingVariants || []).map((v) => v.type));
  const missing = eligible.filter((t) => !presentTypes.has(t));
  if (missing.length > 0) {
    return missing[0];
  }
  // All eligible types already represented — pick randomly among eligible
  return eligible[Math.floor(Math.random() * eligible.length)];
}

function pickFromPool(variants, {
  seenIds = [],
  supportedTypes = null,
  activeHabitKeys = [],
  deckWords = [],
  cap = 4,
  expectedSchemaVersion = null
} = {}) {
  const seenSet = new Set(Array.isArray(seenIds) ? seenIds : []);
  const typeSet = Array.isArray(supportedTypes) && supportedTypes.length > 0 ? new Set(supportedTypes) : null;
  const habitSet = new Set(Array.isArray(activeHabitKeys) ? activeHabitKeys : []);
  const deckSet = new Set((Array.isArray(deckWords) ? deckWords : []).map((w) => String(w || '').toLowerCase()));

  const compatible = (Array.isArray(variants) ? variants : []).filter((v) => {
    if (!isActiveEntry(v, expectedSchemaVersion)) return false;
    if (typeSet && v.type && !typeSet.has(v.type)) return false;
    return true;
  });

  if (compatible.length === 0) {
    return { selected: null, shouldGenerateMore: true, compatibleCount: 0 };
  }

  const unseen = compatible.filter((v) => !seenSet.has(v.id));
  if (unseen.length > 0) {
    // Prefer matching active habit
    let bestPool = habitSet.size > 0 ? unseen.filter((v) => v.habitKey && habitSet.has(v.habitKey)) : [];
    if (bestPool.length === 0) bestPool = unseen;
    // Prefer nuance-duel whose synonymWord is in the user's deck
    if (deckSet.size > 0) {
      const deckMatched = bestPool.filter(
        (v) => v.type === 'nuance-duel' && deckSet.has(String(v.payload?.synonymWord || '').toLowerCase())
      );
      if (deckMatched.length > 0) bestPool = deckMatched;
    }
    const pick = bestPool[Math.floor(Math.random() * bestPool.length)];
    return { selected: pick, shouldGenerateMore: false, compatibleCount: compatible.length };
  }

  // All compatible items already seen
  if (variants.length < cap) {
    return { selected: null, shouldGenerateMore: true, compatibleCount: compatible.length };
  }

  // Pool full — serve least-recently-seen (or any item other than the very last seen)
  const lastSeen = Array.isArray(seenIds) && seenIds.length > 0 ? seenIds[seenIds.length - 1] : null;
  const nonRepeat = compatible.filter((v) => v.id !== lastSeen);
  const fallbackPool = nonRepeat.length > 0 ? nonRepeat : compatible;
  const pick = fallbackPool[Math.floor(Math.random() * fallbackPool.length)];
  return { selected: pick, shouldGenerateMore: false, compatibleCount: compatible.length };
}

function assembleClozeOptions(word, levelDistractors = [], deckWords = [], wordFamily = []) {
  const targetLower = String(word || '').toLowerCase().trim();
  const forbidden = new Set([
    targetLower,
    ...(Array.isArray(wordFamily) ? wordFamily.map((f) => String(f || '').toLowerCase().trim()) : [])
  ]);
  const opts = [String(word).trim()];
  const seen = new Set([targetLower]);

  const tryPush = (candidate) => {
    if (opts.length >= 4) return;
    const clean = String(candidate || '').trim();
    const norm = normalizeSpellingVariant(clean);
    if (!clean || forbidden.has(clean.toLowerCase()) || seen.has(clean.toLowerCase()) || seen.has(norm)) return;
    seen.add(clean.toLowerCase());
    seen.add(norm);
    opts.push(clean);
  };

  // Prefer user's deck words (shuffled copy so selection varies across reviews)
  const shuffledDeck = [...(Array.isArray(deckWords) ? deckWords : [])];
  for (let i = shuffledDeck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffledDeck[i], shuffledDeck[j]] = [shuffledDeck[j], shuffledDeck[i]];
  }
  shuffledDeck.forEach(tryPush);
  (Array.isArray(levelDistractors) ? levelDistractors : []).forEach(tryPush);
  ['observe', 'enhance', 'sustain', 'clarify', 'decide', 'create'].forEach(tryPush);

  // Fisher-Yates shuffle final 4 options
  const finalOpts = opts.slice(0, 4);
  for (let i = finalOpts.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [finalOpts[i], finalOpts[j]] = [finalOpts[j], finalOpts[i]];
  }
  return finalOpts;
}

module.exports = {
  isActiveEntry,
  getDictionaryDoc,
  setDictionaryDoc,
  getAliasDoc,
  setAliasDoc,
  getFlashcardDoc,
  setFlashcardDoc,
  getPracticeHintsDoc,
  setPracticeHintsDoc,
  listClozePool,
  listClozeByWordLevel,
  putClozeVariant,
  listExercisePool,
  putExerciseVariant,
  getSeenState,
  appendSeenId,
  getEligibleExerciseTypes,
  pickMissingSubtype,
  pickFromPool,
  assembleClozeOptions
};
