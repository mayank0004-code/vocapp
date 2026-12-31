'use strict';

class TtlLruCache {
  constructor(maxSize = 500, ttlMs = 10 * 60 * 1000) {
    this.maxSize = maxSize;
    this.ttlMs = ttlMs;
    this.map = new Map();
  }

  get(key, now = Date.now()) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.map.delete(key);
      return undefined;
    }
    // Refresh recency
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs = this.ttlMs, now = Date.now()) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt: now + ttlMs });
    while (this.map.size > this.maxSize) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }
  }

  delete(key) {
    this.map.delete(key);
  }

  clear() {
    this.map.clear();
  }

  get size() {
    return this.map.size;
  }
}

const caches = {
  dictionary: new TtlLruCache(1000, 15 * 60 * 1000),
  alias: new TtlLruCache(2000, 30 * 60 * 1000),
  negative: new TtlLruCache(500, 10 * 60 * 1000),
  flashcard: new TtlLruCache(1000, 15 * 60 * 1000),
  practiceHints: new TtlLruCache(1000, 15 * 60 * 1000),
  clozePool: new TtlLruCache(400, 10 * 60 * 1000),
  exercisePool: new TtlLruCache(400, 10 * 60 * 1000),
  comboPrompts: new TtlLruCache(300, 15 * 60 * 1000)
};

function evictFromCaches(collection, key) {
  if (collection === 'dictionary_cache') caches.dictionary.delete(key);
  else if (collection === 'word_aliases') caches.alias.delete(key);
  else if (collection === 'flashcard_cache') caches.flashcard.delete(key);
  else if (collection === 'practice_hints_cache') caches.practiceHints.delete(key);
  else if (collection === 'cloze_pool') caches.clozePool.clear();
  else if (collection === 'exercise_pool') caches.exercisePool.clear();
}

module.exports = {
  TtlLruCache,
  caches,
  evictFromCaches
};
