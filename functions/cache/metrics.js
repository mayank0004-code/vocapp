'use strict';

const { CACHE_COLLECTIONS, HIT_FLUSH } = require('./constants');

const pendingHits = new Map();
let pendingTotal = 0;
let lastFlushAt = Date.now();
let flushing = false;

function recordHit(collection, docId) {
  if (!collection || !docId) return;
  const key = `${collection}__${docId}`;
  pendingHits.set(key, (pendingHits.get(key) || 0) + 1);
  pendingTotal += 1;
}

async function maybeFlushHits(db, FieldValue, { force = false, now = Date.now() } = {}) {
  if (flushing || pendingTotal === 0) return false;
  const elapsed = now - lastFlushAt;
  if (!force && pendingTotal < HIT_FLUSH.minCount && elapsed < HIT_FLUSH.minIntervalMs) {
    return false;
  }

  flushing = true;
  const snapshot = new Map(pendingHits);
  pendingHits.clear();
  pendingTotal = 0;
  lastFlushAt = now;

  try {
    const batch = db.batch();
    let opCount = 0;
    for (const [key, delta] of snapshot.entries()) {
      const shard = Math.floor(Math.random() * HIT_FLUSH.shardCount);
      const ref = db.collection(CACHE_COLLECTIONS.hitShards).doc(`${key}__s${shard}`);
      batch.set(ref, { count: FieldValue.increment(delta), updatedAt: now }, { merge: true });
      opCount += 1;
      if (opCount >= 400) break; // stay safely under Firestore 500-op batch limit
    }
    if (opCount > 0) {
      await batch.commit();
    }
    return true;
  } catch (err) {
    console.warn('Cache hit flush skipped:', err?.message || err);
    return false;
  } finally {
    flushing = false;
  }
}

function getPendingHitTotal() {
  return pendingTotal;
}

function resetMetricsForTest() {
  pendingHits.clear();
  pendingTotal = 0;
  lastFlushAt = Date.now();
  flushing = false;
}

module.exports = {
  recordHit,
  maybeFlushHits,
  getPendingHitTotal,
  resetMetricsForTest
};
