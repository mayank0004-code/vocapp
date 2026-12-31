// Smart, deterministic combo pairing for queued vocabulary words.
// Uses only metadata already present on each word doc (zero extra AI calls).

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'from', 'this', 'into', 'over', 'about',
  'when', 'what', 'which', 'their', 'there', 'they', 'have', 'been', 'will',
  'would', 'could', 'should', 'being', 'more', 'most', 'very', 'also', 'than',
  'then', 'some', 'such', 'like', 'just', 'only', 'make', 'made', 'used', 'using',
  'something', 'someone', 'anything', 'person', 'people', 'thing', 'things',
  'often', 'usually', 'manner', 'state', 'quality', 'having', 'showing', 'without',
  'between', 'after', 'before', 'during', 'through', 'under', 'while', 'where',
  'used', 'word', 'phrase', 'term', 'formal', 'informal', 'tone', 'setting'
]);

const DOMAIN_KEYWORDS = {
  legal_civic: [
    'court', 'law', 'legal', 'judge', 'trial', 'hearing', 'adjourn', 'parliament',
    'committee', 'session', 'verdict', 'statute', 'rights', 'justice', 'contract',
    'agreement', 'policy', 'government', 'civic', 'official', 'latin', 'sine die',
    'pro bono', 'de facto', 'quid pro quo', 'bona fide', 'subpoena', 'indict'
  ],
  business_finance: [
    'market', 'money', 'budget', 'invest', 'profit', 'cost', 'price', 'firm',
    'company', 'team', 'manager', 'leader', 'career', 'strategy', 'deal', 'plan',
    'risk', 'capital', 'financial', 'economic', 'economy', 'workplace', 'office',
    'deadline', 'project', 'board', 'meeting', 'client', 'negotiation', 'audit'
  ],
  communication_rhetoric: [
    'speak', 'speech', 'talk', 'write', 'writing', 'word', 'words', 'language',
    'brief', 'concise', 'clear', 'honest', 'frank', 'direct', 'persuasive',
    'argument', 'debate', 'point', 'claim', 'explain', 'summary', 'story',
    'message', 'voice', 'tone', 'expression', 'remark', 'reply', 'answer', 'direct'
  ],
  emotion_mindset: [
    'calm', 'fear', 'anxious', 'anger', 'happy', 'sad', 'hope', 'brave', 'bold',
    'patient', 'resilient', 'stubborn', 'curious', 'doubt', 'trust', 'proud',
    'shame', 'guilt', 'stress', 'mood', 'feeling', 'emotion', 'attitude', 'mind',
    'courage', 'grit', 'optimist', 'cynical', 'stoic', 'zeal', 'eager'
  ],
  conflict_power: [
    'fight', 'conflict', 'battle', 'war', 'rival', 'enemy', 'attack', 'defend',
    'crisis', 'threat', 'danger', 'pressure', 'tension', 'rebel', 'power',
    'control', 'authority', 'force', 'clash', 'dispute', 'hostile', 'fierce'
  ],
  social_manners: [
    'friend', 'family', 'social', 'polite', 'rude', 'charm', 'awkward', 'manners',
    'etiquette', 'guest', 'host', 'crowd', 'public', 'reputation', 'trust',
    'relationship', 'respect', 'embarrass', 'blunder', 'faux pas', 'grace'
  ],
  science_analysis: [
    'science', 'data', 'evidence', 'proof', 'theory', 'test', 'logic', 'reason',
    'analyze', 'analysis', 'observe', 'study', 'research', 'system', 'complex',
    'subtle', 'precise', 'accurate', 'error', 'fact', 'measure', 'pattern', 'model'
  ],
  time_change: [
    'forever', 'delay', 'postpone', 'sudden', 'gradual', 'fleeting',
    'temporary', 'permanent', 'future', 'past', 'cycle', 'shift',
    'fade', 'collapse', 'endless', 'indefinite', 'ephemeral', 'eternal',
    'adjourn', 'chronolog', 'simultaneous', 'deadline', 'duration'
  ]
};

function getWordText(w) {
  return [
    w?.word,
    w?.definition,
    w?.contextMeaning,
    w?.vibeCheck,
    w?.origin,
    Array.isArray(w?.collocations) ? w.collocations.join(' ') : ''
  ].filter(Boolean).join(' ').toLowerCase();
}

function extractDomains(wordObj) {
  const hay = getWordText(wordObj);
  const domains = new Set();
  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS)) {
    if (keywords.some((kw) => {
      if (kw.includes(' ')) return hay.includes(kw);
      const esc = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${esc}`, 'i').test(hay);
    })) {
      domains.add(domain);
    }
  }
  const pos = String(wordObj?.partOfSpeech || '').toLowerCase();
  if (pos.includes('latin') || /\blatin\b/.test(String(wordObj?.origin || '').toLowerCase())) {
    if (/\blaw|legal|court|parliament|official|formal\b/.test(hay)) {
      domains.add('legal_civic');
    }
  }
  return domains;
}

function extractContentStems(wordObj) {
  const tokens = getWordText(wordObj)
    .replace(/[^a-z\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !STOPWORDS.has(t));
  return new Set(tokens.map((t) => (t.length > 6 ? t.slice(0, 6) : t)));
}

function normalizePosBucket(wordObj) {
  const raw = String(wordObj?.partOfSpeech || '').toLowerCase();
  if (raw.includes('adj')) return 'adj';
  if (raw.includes('verb')) return 'verb';
  if (raw.includes('adv')) return 'adv';
  if (raw.includes('phrase') || raw.includes('idiom') || String(wordObj?.word || '').includes(' ')) return 'phrase';
  if (raw.includes('noun')) return 'noun';
  return 'other';
}

function isPhrase(wordObj) {
  return String(wordObj?.word || '').trim().includes(' ');
}

function getQueueStart(w) {
  return Math.max(w?.restoredAt || 0, w?.createdAt || 0) || 0;
}

/**
 * Computes a compatibility score between candidate `b` and an already-selected group.
 */
export function scoreComboCompatibility(candidate, group, oldestRank = 0) {
  const candDomains = extractDomains(candidate);
  const candStems = extractContentStems(candidate);
  const candPos = normalizePosBucket(candidate);
  const candIsPhrase = isPhrase(candidate);

  let sharedDomains = 0;
  let sharedStems = 0;
  const seenStems = new Set();
  const groupPos = new Set();
  let groupHasPhrase = false;

  for (const member of group) {
    const mDomains = extractDomains(member);
    for (const d of candDomains) {
      if (mDomains.has(d)) sharedDomains++;
    }
    const mStems = extractContentStems(member);
    for (const s of candStems) {
      if (mStems.has(s) && !seenStems.has(s)) {
        seenStems.add(s);
        sharedStems++;
      }
    }
    groupPos.add(normalizePosBucket(member));
    if (isPhrase(member)) groupHasPhrase = true;
  }

  let score = 0;
  score += Math.min(sharedDomains * 4, 8);
  score += Math.min(sharedStems * 2, 6);

  // Diverse parts of speech (e.g. noun + adj + verb) compose far more naturally.
  if (candPos !== 'other' && !groupPos.has(candPos)) {
    score += 1;
  }

  // Two multi-word idioms/Latin phrases rarely fit naturally unless they share a domain.
  if (candIsPhrase && groupHasPhrase && sharedDomains === 0) {
    score -= 3;
  }

  // Gentle bias toward draining older words first on ties.
  score += Math.max(0, 0.6 - oldestRank * 0.04);
  return { score, sharedDomains, sharedStems };
}

/**
 * Picks the best compatible 2–3 word combo from the active queue.
 * Anchors on the oldest word (unless a much better pair exists), and only adds
 * a 3rd word when it genuinely fits (score >= 2).
 */
export function pickSmartCombo(queue = [], maxCount = 3) {
  const list = Array.isArray(queue) ? queue.filter((w) => w?.word) : [];
  if (list.length <= 2) return list;

  const sorted = [...list].sort((a, b) => getQueueStart(a) - getQueueStart(b));
  const targetMax = Math.max(2, Math.min(3, maxCount));

  // Choose the strongest anchor pair among the oldest 8 words (or full queue if smaller)
  const anchorPool = sorted.slice(0, Math.min(sorted.length, 10));
  let bestPair = [sorted[0], sorted[1]];
  let bestPairScore = -Infinity;

  for (let i = 0; i < Math.min(anchorPool.length, 5); i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const { score } = scoreComboCompatibility(sorted[j], [anchorPool[i]], j);
      // Slight anchor preference for draining the oldest few words
      const adjusted = score + Math.max(0, 0.5 - i * 0.1);
      if (adjusted > bestPairScore) {
        bestPairScore = adjusted;
        bestPair = [anchorPool[i], sorted[j]];
      }
    }
  }

  const chosen = [...bestPair];
  if (targetMax < 3 || sorted.length < 3) return chosen;

  const chosenKeys = new Set(chosen.map((w) => String(w.word).toLowerCase().trim()));
  let bestThird = null;
  let bestThirdScore = -Infinity;
  let bestThirdFit = false;

  sorted.forEach((cand, idx) => {
    const key = String(cand.word).toLowerCase().trim();
    if (chosenKeys.has(key)) return;
    const { score, sharedDomains, sharedStems } = scoreComboCompatibility(cand, chosen, idx);
    if (score > bestThirdScore) {
      bestThirdScore = score;
      bestThird = cand;
      bestThirdFit = sharedDomains > 0 || sharedStems > 0;
    }
  });

  // Only bundle a 3rd word when it genuinely shares context/domain (never force an unrelated 3rd).
  if (bestThird && bestThirdFit && bestThirdScore >= 2) {
    chosen.push(bestThird);
  }
  return chosen;
}

/**
 * Generates up to `maxGroups` distinct smart combo suggestions for the picker UI.
 */
export function suggestComboGroups(queue = [], maxGroups = 3) {
  let remaining = Array.isArray(queue) ? [...queue] : [];
  const groups = [];
  for (let i = 0; i < maxGroups && remaining.length >= 2; i++) {
    const pick = pickSmartCombo(remaining, 3);
    if (pick.length < 2) break;
    const pickKeys = new Set(pick.map((w) => String(w.word).toLowerCase().trim()));
    const first = pick[0];
    const domains = [...extractDomains(first)];
    const sharedTag = pick.slice(1).reduce((acc, w) => {
      const d = extractDomains(w);
      return acc.filter((x) => d.has(x));
    }, domains)[0] || null;
    groups.push({ words: pick, sharedDomain: sharedTag });
    remaining = remaining.filter((w) => !pickKeys.has(String(w.word).toLowerCase().trim()));
  }
  return groups;
}

export const DOMAIN_LABELS = {
  legal_civic: 'Law & civic',
  business_finance: 'Work & strategy',
  communication_rhetoric: 'Speech & writing',
  emotion_mindset: 'Mindset & mood',
  conflict_power: 'Tension & power',
  social_manners: 'Social & manners',
  science_analysis: 'Logic & analysis',
  time_change: 'Time & change'
};
